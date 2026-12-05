<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Providers;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * WhatsApp over Meta's WhatsApp Cloud API — WHATSAPP-AGENT-001. Selected with `WHATSAPP_PROVIDER=meta`; Twilio is untouched.
 *
 * Every call is `POST https://graph.facebook.com/{version}/{phone-number-id}/messages` with the system user's bearer token
 * and `messaging_product: whatsapp`. What it can send:
 *
 * - a **template** (`template`: name, language, body values) — the only thing that may START a conversation;
 * - **free text** (`text`) — only inside the 24 hours after the person last wrote, which Meta enforces itself (error 131047);
 * - **reply buttons** (`buttons`, at most three) and a **list** (`list`, at most ten rows) — interactive messages, same window;
 * - **mark read**, with or without the typing indicator.
 *
 * `send()` keeps the `MessageProvider` contract for the notification dispatcher: a template payload. A template that Meta
 * says does not exist in the person's language (132001) is tried once more in the other language, because one of the two
 * may still be in review or rejected.
 *
 * ## Configured means all of it
 *
 * The phone number id and the access token. Until both exist nothing is attempted and the answer is `awaiting_credentials`.
 *
 * ## What is never logged
 *
 * The destination, the message, the token and the response body. A failure logs the HTTP status and Meta's numeric error
 * code, which is enough to look up and says nothing about a person.
 */
final class MetaCloudWhatsAppProvider implements MessageProvider
{
    private const GRAPH = 'https://graph.facebook.com';

    /** Meta: the template name does not exist in that language. */
    private const TEMPLATE_MISSING = '132001';

    public function channel(): string
    {
        return 'whatsapp';
    }

    public function isConfigured(): bool
    {
        return $this->phoneNumberId() !== '' && $this->token() !== '';
    }

    /**
     * The dispatcher's door: a template only. Free text cannot leave through here.
     *
     * @param  array<string,mixed>  $payload  `template` (name), `language` (ar|en), `variables` (numbered strings)
     */
    public function send(string $destination, array $payload): array
    {
        $name = (string) ($payload['template'] ?? '');
        $language = ($payload['language'] ?? 'ar') === 'en' ? 'en' : 'ar';

        if ($name === '') {
            return ['status' => 'failed', 'provider_message_id' => null, 'error' => 'invalid_request'];
        }

        /** @var array<array-key, string> $variables */
        $variables = (array) ($payload['variables'] ?? []);
        $result = $this->sendTemplate($destination, $name, $language, $variables);

        if ($result['status'] === 'failed' && $result['error'] === self::TEMPLATE_MISSING) {
            return $this->sendTemplate($destination, $name, $language === 'ar' ? 'en' : 'ar', $variables);
        }

        return $result;
    }

    /**
     * @param  array<array-key, string>  $variables  `{{1}}`, `{{2}}` … in order
     * @return array{status: string, provider_message_id: string|null, error: string|null}
     */
    public function sendTemplate(string $destination, string $name, string $language, array $variables): array
    {
        $parameters = array_values(array_map(static fn ($v): array => ['type' => 'text', 'text' => (string) $v], $variables));

        return $this->message($destination, [
            'type' => 'template',
            'template' => array_filter([
                'name' => $name,
                'language' => ['code' => $language],
                'components' => $parameters === [] ? null : [['type' => 'body', 'parameters' => $parameters]],
            ], static fn ($v): bool => $v !== null),
        ]);
    }

    /**
     * PHONE-CODE-WHATSAPP-001 — a one-time code through an AUTHENTICATION template with a copy-code button.
     *
     * Meta fixes the wording of these templates and takes the code twice: as the body's one value and as the button's. A
     * language the template does not have (132001) is tried once in the other language, like `send()`.
     *
     * @return array{status: string, provider_message_id: string|null, error: string|null}
     */
    public function sendAuthCode(string $destination, string $template, string $code, string $language): array
    {
        $language = $language === 'en' ? 'en' : 'ar';
        $result = $this->authMessage($destination, $template, $code, $language);

        if ($result['status'] === 'failed' && $result['error'] === self::TEMPLATE_MISSING) {
            return $this->authMessage($destination, $template, $code, $language === 'ar' ? 'en' : 'ar');
        }

        return $result;
    }

    /**
     * Whether Meta reports this template APPROVED in at least one language. Held ten minutes when it is, two when it is not
     * (so an approval shows up soon), and never held when Meta could not be asked.
     */
    public function templateApproved(string $name): bool
    {
        if (! $this->isConfigured() || $this->wabaId() === '') {
            return false;
        }

        $key = 'meta_wa:template_approved:'.sha1($this->wabaId().'|'.$name);
        $held = Cache::get($key);
        if (is_bool($held)) {
            return $held;
        }

        $answer = $this->read($this->wabaId().'/message_templates', ['name' => $name, 'fields' => 'name,status,language', 'limit' => 20]);
        if (isset($answer['error'])) {
            return false;
        }

        $approved = false;
        foreach ((array) ($answer['data'] ?? []) as $row) {
            if (is_array($row) && ($row['name'] ?? null) === $name && strtoupper((string) ($row['status'] ?? '')) === 'APPROVED') {
                $approved = true;
                break;
            }
        }

        Cache::put($key, $approved, $approved ? 600 : 120);

        return $approved;
    }

    /** @return array{status: string, provider_message_id: string|null, error: string|null} */
    private function authMessage(string $destination, string $template, string $code, string $language): array
    {
        return $this->message($destination, [
            'type' => 'template',
            'template' => [
                'name' => $template,
                'language' => ['code' => $language],
                'components' => [
                    ['type' => 'body', 'parameters' => [['type' => 'text', 'text' => $code]]],
                    ['type' => 'button', 'sub_type' => 'url', 'index' => '0', 'parameters' => [['type' => 'text', 'text' => $code]]],
                ],
            ],
        ]);
    }

    /** @return array{status: string, provider_message_id: string|null, error: string|null} */
    public function sendText(string $destination, string $text): array
    {
        return $this->message($destination, ['type' => 'text', 'text' => ['body' => mb_substr($text, 0, 4096), 'preview_url' => true]]);
    }

    /**
     * Up to three reply buttons under a body. Titles are cut to Meta's 20 characters.
     *
     * @param  list<array{id: string, title: string}>  $buttons
     * @return array{status: string, provider_message_id: string|null, error: string|null}
     */
    public function sendButtons(string $destination, string $body, array $buttons): array
    {
        return $this->message($destination, ['type' => 'interactive', 'interactive' => [
            'type' => 'button',
            'body' => ['text' => mb_substr($body, 0, 1024)],
            'action' => ['buttons' => array_map(static fn (array $b): array => [
                'type' => 'reply', 'reply' => ['id' => mb_substr($b['id'], 0, 256), 'title' => mb_substr($b['title'], 0, 20)],
            ], array_slice($buttons, 0, 3))],
        ]]);
    }

    /**
     * One list of at most ten rows. Titles are cut to 24 characters and descriptions to 72, as Meta requires.
     *
     * @param  list<array{id: string, title: string, description?: string|null}>  $rows
     * @return array{status: string, provider_message_id: string|null, error: string|null}
     */
    public function sendList(string $destination, string $body, string $button, array $rows): array
    {
        return $this->message($destination, ['type' => 'interactive', 'interactive' => [
            'type' => 'list',
            'body' => ['text' => mb_substr($body, 0, 1024)],
            'action' => [
                'button' => mb_substr($button, 0, 20),
                'sections' => [['rows' => array_map(static fn (array $r): array => array_filter([
                    'id' => mb_substr($r['id'], 0, 200),
                    'title' => mb_substr($r['title'], 0, 24),
                    'description' => isset($r['description']) && $r['description'] !== '' ? mb_substr((string) $r['description'], 0, 72) : null,
                ], static fn ($v): bool => $v !== null), array_slice($rows, 0, 10))]],
            ],
        ]]);
    }

    /** Marks a received message read; with `$typing` the person also sees «يكتب…» until the reply goes out (or 25 seconds). */
    public function markRead(string $messageId, bool $typing = false): bool
    {
        if (! $this->isConfigured() || $messageId === '') {
            return false;
        }

        $body = ['messaging_product' => 'whatsapp', 'status' => 'read', 'message_id' => $messageId];
        if ($typing) {
            $body['typing_indicator'] = ['type' => 'text'];
        }

        try {
            return $this->client()->post($this->url($this->phoneNumberId().'/messages'), $body)->successful();
        } catch (ConnectionException) {
            return false;
        }
    }

    /**
     * A received media file (a voice note, an image), read with the same token: Meta answers the media id with a short-lived
     * address, which is then fetched with the bearer. Null when it cannot be read or is larger than `$maxBytes`.
     *
     * @return array{bytes: string, mime: string}|null
     */
    public function media(string $mediaId, int $maxBytes = 16_000_000): ?array
    {
        if (! $this->isConfigured() || $mediaId === '') {
            return null;
        }

        try {
            $meta = $this->client()->get($this->url($mediaId));
            $url = (string) $meta->json('url');
            if (! $meta->successful() || $url === '' || (int) $meta->json('file_size', 0) > $maxBytes) {
                return null;
            }
            $file = $this->client()->get($url);
        } catch (ConnectionException) {
            return null;
        }

        return $file->successful() && strlen($file->body()) <= $maxBytes
            ? ['bytes' => $file->body(), 'mime' => (string) ($meta->json('mime_type') ?? $file->header('Content-Type'))]
            : null;
    }

    /**
     * A read-only GET against the Graph API for the status command. Answers the decoded body, or `error` with Meta's code.
     *
     * @param  array<string, string|int>  $query
     * @return array<string, mixed>
     */
    public function read(string $path, array $query = []): array
    {
        try {
            $response = $this->client()->get($this->url($path), $query);
        } catch (ConnectionException) {
            return ['error' => 'connection'];
        }

        return $response->successful() ? (array) $response->json() : ['error' => $this->code($response), 'http_status' => $response->status()];
    }

    /**
     * A POST for the register command (`/register`, `/subscribed_apps`).
     *
     * @param  array<string, mixed>  $body
     * @return array{ok: bool, error: string|null, http_status: int|null}
     */
    public function write(string $path, array $body = []): array
    {
        try {
            $response = $this->client()->post($this->url($path), $body);
        } catch (ConnectionException) {
            return ['ok' => false, 'error' => 'connection', 'http_status' => null];
        }

        return ['ok' => $response->successful(), 'error' => $response->successful() ? null : $this->code($response), 'http_status' => $response->status()];
    }

    public function phoneNumberId(): string
    {
        return trim((string) config('services.meta_whatsapp.phone_number_id'));
    }

    public function wabaId(): string
    {
        return trim((string) config('services.meta_whatsapp.waba_id'));
    }

    /** The business's own number as people dial it (digits only), for the «اربط واتساب» link. */
    public static function displayNumber(): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) config('services.meta_whatsapp.display_number'));

        return is_string($digits) && strlen($digits) >= 8 ? $digits : null;
    }

    /**
     * @param  array<string, mixed>  $message
     * @return array{status: string, provider_message_id: string|null, error: string|null}
     */
    private function message(string $destination, array $message): array
    {
        if (! $this->isConfigured()) {
            return ['status' => 'awaiting_credentials', 'provider_message_id' => null, 'error' => null];
        }

        if (preg_match('/^\+[1-9]\d{6,14}$/', $destination) !== 1) {
            return ['status' => 'failed', 'provider_message_id' => null, 'error' => 'invalid_request'];
        }

        $body = ['messaging_product' => 'whatsapp', 'recipient_type' => 'individual', 'to' => ltrim($destination, '+')] + $message;

        try {
            $response = $this->client()->post($this->url($this->phoneNumberId().'/messages'), $body);
        } catch (ConnectionException) {
            Log::warning('Meta WhatsApp request failed.', ['http_status' => null, 'provider_code' => 'connection']);

            return ['status' => 'retrying', 'provider_message_id' => null, 'error' => 'connection'];
        }

        if ($response->successful()) {
            $id = $response->json('messages.0.id');

            return ['status' => 'sent', 'provider_message_id' => is_string($id) ? $id : null, 'error' => null];
        }

        $code = $this->code($response);
        Log::warning('Meta WhatsApp request failed.', ['http_status' => $response->status(), 'provider_code' => $code]);

        // 429, 5xx and Meta's throttling codes are the vendor's to recover from; any other 4xx is this request's own fault.
        $transient = $response->status() === 429 || $response->status() >= 500 || in_array($code, ['4', '80007', '130429', '131048', '131056'], true);

        return ['status' => $transient ? 'retrying' : 'failed', 'provider_message_id' => null, 'error' => $code];
    }

    private function code(Response $response): string
    {
        $code = $response->json('error.code');

        return is_int($code) || (is_string($code) && preg_match('/^\d{1,8}$/', $code) === 1) ? (string) $code : 'unknown';
    }

    private function client(): PendingRequest
    {
        $timeout = (int) config('services.meta_whatsapp.timeout', 10);

        return Http::withToken($this->token())->acceptJson()->asJson()->connectTimeout(min(5, $timeout))->timeout($timeout);
    }

    private function url(string $path): string
    {
        if (str_starts_with($path, 'https://')) {
            return $path;
        }

        $version = trim((string) config('services.meta_whatsapp.graph_version', 'v27.0'));

        return self::GRAPH.'/'.($version === '' ? 'v27.0' : $version).'/'.ltrim($path, '/');
    }

    private function token(): string
    {
        return trim((string) config('services.meta_whatsapp.access_token'));
    }
}
