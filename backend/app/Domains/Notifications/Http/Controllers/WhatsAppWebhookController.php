<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Http\Controllers;

use App\Domains\Agents\Jobs\HandleWhatsAppMessageJob;
use App\Domains\Notifications\Jobs\RecordWhatsAppStatusesJob;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

/**
 * WHATSAPP-AGENT-001 — Meta's WhatsApp webhook: `/api/v1/webhooks/whatsapp/meta`.
 *
 * Public, as every provider webhook here is (a vendor's server holds no session and no CSRF token), and it trusts nothing
 * about its own request:
 *
 * - **GET** is Meta's subscription handshake. It answers the challenge only when `hub.verify_token` equals the token the
 *   operator typed in both places (`META_WA_VERIFY_TOKEN`); anything else — no token, a wrong one, none configured — is 403.
 * - **POST** must carry `X-Hub-Signature-256: sha256=<HMAC of the raw body with the app secret>`. Anything else is 401 and
 *   nothing is recorded or queued. A delivery for another phone number id is ignored.
 *
 * A valid delivery is answered 200 at once. Each new message id is written to `whatsapp_inbound_messages` (unique), and only
 * a first sighting is queued (`HandleWhatsAppMessageJob`), so Meta's retries never answer a question twice. Status
 * callbacks are queued to update the notification ledger (`RecordWhatsAppStatusesJob`). The body is never logged.
 */
final class WhatsAppWebhookController extends Controller
{
    public function verify(Request $request): Response
    {
        $configured = trim((string) config('services.meta_whatsapp.verify_token'));
        $offered = (string) $request->query('hub_verify_token', (string) $request->query('hub.verify_token', ''));
        $mode = (string) $request->query('hub_mode', (string) $request->query('hub.mode', ''));

        if ($configured === '' || $offered === '' || $mode !== 'subscribe' || ! hash_equals($configured, $offered)) {
            return response('', 403);
        }

        $challenge = (string) $request->query('hub_challenge', (string) $request->query('hub.challenge', ''));

        return response($challenge, 200)->header('Content-Type', 'text/plain');
    }

    public function receive(Request $request): Response
    {
        $secret = trim((string) config('services.meta_whatsapp.app_secret'));
        $raw = $request->getContent();
        $header = (string) $request->header('X-Hub-Signature-256', '');

        if ($secret === '' || ! str_starts_with($header, 'sha256=')
            || ! hash_equals(hash_hmac('sha256', $raw, $secret), substr($header, 7))) {
            Log::warning('WhatsApp webhook refused.', ['reason' => $secret === '' ? 'not_configured' : 'signature']);

            return response('', 401);
        }

        /** @var array<string, mixed> $payload */
        $payload = json_decode($raw, true) ?: [];
        if (($payload['object'] ?? null) !== 'whatsapp_business_account') {
            return response('', 200);
        }

        $ours = trim((string) config('services.meta_whatsapp.phone_number_id'));
        $statuses = [];
        foreach ((array) ($payload['entry'] ?? []) as $entry) {
            foreach ((array) ($entry['changes'] ?? []) as $change) {
                $value = (array) ($change['value'] ?? []);
                if (($change['field'] ?? null) !== 'messages' || ($ours !== '' && (string) ($value['metadata']['phone_number_id'] ?? '') !== $ours)) {
                    continue;
                }

                foreach ((array) ($value['messages'] ?? []) as $message) {
                    $id = (string) ($message['id'] ?? '');
                    if ($id === '' || ! is_array($message)) {
                        continue;
                    }
                    $first = DB::table('whatsapp_inbound_messages')->insertOrIgnore(['wa_message_id' => mb_substr($id, 0, 128), 'created_at' => now()]);
                    if ($first === 1) {
                        HandleWhatsAppMessageJob::dispatch($message);
                    }
                }

                foreach ((array) ($value['statuses'] ?? []) as $status) {
                    $id = (string) ($status['id'] ?? '');
                    $state = (string) ($status['status'] ?? '');
                    if ($id !== '' && in_array($state, ['sent', 'delivered', 'read', 'failed'], true)) {
                        $code = $status['errors'][0]['code'] ?? null;
                        $statuses[] = ['id' => $id, 'status' => $state, 'error' => is_scalar($code) ? (string) $code : null];
                    }
                }
            }
        }

        if ($statuses !== []) {
            RecordWhatsAppStatusesJob::dispatch($statuses);
        }

        return response('', 200);
    }
}
