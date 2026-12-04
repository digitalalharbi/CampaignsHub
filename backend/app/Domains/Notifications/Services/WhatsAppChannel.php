<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Services;

use App\Domains\Notifications\Models\AppNotification;
use App\Domains\Notifications\Providers\MessageProvider;
use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use App\Domains\Notifications\Providers\ProviderRegistry;
use App\Domains\Notifications\Support\NotificationChannelPolicy;
use App\Domains\Notifications\Support\WhatsAppTemplates;
use App\Models\User;
use Illuminate\Support\Facades\RateLimiter;

/**
 * The WhatsApp half of one notification — NOTIFICATION-CHANNELS-001. Prepared, not activated.
 *
 * Owner, 2026-11-06: «لاحقًا على الواتساب». Everything that decides whether a message may go is here and
 * tested; the one thing missing is credentials, and while they are missing the answer is
 * `awaiting_credentials` and no connection is opened.
 *
 * ## The refusals, in the order they are asked, and why that order
 *
 * 1. `not_offered` — the policy says this type never goes to WhatsApp. A stored switch cannot override it.
 * 2. `no_number` — the person has given no WhatsApp number.
 * 3. `no_opt_in` — a number without a PROVED opt-in. Business-initiated WhatsApp needs consent.
 * 4. `opted_out` — they withdrew, or replied STOP, after opting in. Consent is a state, not an event.
 * 5. `suppressed_client_audience` — it names a campaign or an amount and their membership withholds money.
 * 6. `awaiting_credentials` — no provider reports configured.
 * 7. `suppressed_by_quiet_hours` — the same window email honours.
 * 8. `template_missing` — no approved template for this type in the person's language. Never free text. Meta addresses a
 *    template by name and language (`ch_<type>`), Twilio by a configured Content SID.
 * 9. `suppressed_empty` — a notice with neither a title nor a detail; an empty message is never sent.
 * 10. `rate_limited` — at most `PER_HOUR` WhatsApp messages to one person an hour; the rest stay in the bell.
 *
 * Consent is checked BEFORE credentials so that, the day credentials arrive, the ledger already says
 * which people were never reachable and why — rather than every row turning from one refusal into
 * another.
 *
 * The state written is the ledger's vocabulary (`notification_deliveries.status`): `sent` only when the
 * vendor accepted the message, `retrying`/`failed` otherwise.
 */
final class WhatsAppChannel
{
    /** WhatsApp messages to one person in an hour, across every type. */
    public const PER_HOUR = 10;

    private ?string $lastMessageId = null;

    public function __construct(
        private readonly ProviderRegistry $providers,
        private readonly SpendAudience $audience,
    ) {}

    public function deliver(AppNotification $notification, int $userId, string $type, bool $inQuietHours, ?string $projectId): string
    {
        $this->lastMessageId = null;
        $policy = NotificationChannelPolicy::for($type);

        if ($policy === null || $policy['whatsapp'] !== 'planned') {
            return 'not_offered';
        }

        $user = User::query()->find($userId);

        if ($user === null || trim((string) $user->whatsapp_number) === '') {
            return 'no_number';
        }

        if ($user->whatsapp_opt_in_at === null) {
            return 'no_opt_in';
        }

        if ($user->whatsapp_opted_out_at !== null && $user->whatsapp_opted_out_at >= $user->whatsapp_opt_in_at) {
            return 'opted_out';
        }

        if ($policy['spend_bearing'] && ! $this->audience->mayReceive($user, $projectId)) {
            return 'suppressed_client_audience';
        }

        $provider = $this->providers->for('whatsapp');

        if (! $provider->isConfigured()) {
            return 'awaiting_credentials';
        }

        if ($inQuietHours) {
            return 'suppressed_by_quiet_hours';
        }

        $template = WhatsAppTemplates::for($type);
        $locale = in_array($user->locale, ['ar', 'en'], true) ? (string) $user->locale : 'ar';
        $reference = $template === null ? null : $this->reference($provider, $template['name'], $locale);

        if ($reference === null) {
            return 'template_missing';
        }

        $values = [
            'title' => (string) ($locale === 'ar' && filled($notification->title_ar) ? $notification->title_ar : $notification->title),
            'detail' => (string) ($locale === 'ar' && filled($notification->message_ar) ? $notification->message_ar : ($notification->message ?? $notification->title)),
        ];

        // WHATSAPP-AGENT-001 — a notice with nothing to say is not sent (an empty digest, a title-less post).
        if (trim($values['title']) === '' && trim($values['detail']) === '') {
            return 'suppressed_empty';
        }

        $key = 'whatsapp:'.$userId;

        if (RateLimiter::tooManyAttempts($key, self::PER_HOUR)) {
            return 'rate_limited';
        }

        RateLimiter::hit($key, 3600);

        $result = $provider->send((string) $user->whatsapp_number, $reference + ['variables' => WhatsAppTemplates::variables($values)]);
        $this->lastMessageId = $result['status'] === 'sent' && is_string($result['provider_message_id'] ?? null) ? $result['provider_message_id'] : null;

        return in_array($result['status'], ['sent', 'failed', 'retrying', 'awaiting_credentials'], true) ? $result['status'] : 'failed';
    }

    /**
     * The vendor's id of the message the last `deliver()` sent, so the ledger row can be matched to Meta's status
     * callbacks (delivered, read, failed). Null when nothing was sent.
     */
    public function lastMessageId(): ?string
    {
        return $this->lastMessageId;
    }

    /**
     * How the vendor addresses the template: Meta by name and language, Twilio by the Content SID configured for it.
     *
     * @return array<string, string>|null
     */
    private function reference(MessageProvider $provider, string $name, string $locale): ?array
    {
        if ($provider instanceof MetaCloudWhatsAppProvider) {
            return ['template' => $name, 'language' => $locale];
        }

        $sid = WhatsAppTemplates::contentSid($name, $locale);

        return $sid === null ? null : ['content_sid' => $sid];
    }
}
