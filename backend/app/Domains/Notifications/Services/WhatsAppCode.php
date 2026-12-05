<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Services;

use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use App\Domains\Notifications\Providers\ProviderRegistry;
use App\Domains\Notifications\Providers\TwilioWhatsAppProvider;
use App\Domains\Notifications\Support\WhatsAppTemplates;

/**
 * PHONE-CODE-WHATSAPP-001 — one way for a one-time code to leave over WhatsApp, whichever vendor carries WhatsApp.
 *
 * Every verification that offers the WhatsApp channel (the number on an account, the notifications opt-in, a client's
 * sign-in) sends through here, so «available» and «sent» mean the same thing on every screen:
 *
 * - **Meta (Cloud API):** the AUTHENTICATION template `ch_auth_code` with a copy-code button. Meta fixes its wording, and
 *   the channel counts as available only once Meta reports the template APPROVED.
 * - **Twilio:** the Content SID configured for `ch_whatsapp_otp`, as before.
 *
 * Nothing else counts. A configured vendor with no approved template is not a channel: the screen must not offer a code
 * that nobody will receive.
 */
final class WhatsAppCode
{
    /** Meta's authentication template: body and copy-code button, both carrying the code. */
    public const META_TEMPLATE = 'ch_auth_code';

    /** Twilio's Content template for the same purpose (a Content SID per language in configuration). */
    public const TWILIO_TEMPLATE = 'ch_whatsapp_otp';

    public function __construct(private readonly ProviderRegistry $providers) {}

    public function available(): bool
    {
        $provider = $this->providers->for('whatsapp');

        if (! $provider->isConfigured()) {
            return false;
        }

        if ($provider instanceof MetaCloudWhatsAppProvider) {
            return $provider->templateApproved(self::META_TEMPLATE);
        }

        if ($provider instanceof TwilioWhatsAppProvider) {
            return WhatsAppTemplates::contentSid(self::TWILIO_TEMPLATE, 'ar') !== null
                || WhatsAppTemplates::contentSid(self::TWILIO_TEMPLATE, 'en') !== null;
        }

        return false;
    }

    /**
     * Sends the code and answers the delivery state stored on the verification: `sent`, `failed`, `template_missing` or
     * `awaiting_provider_credentials`. `sent` means the vendor accepted the message, nothing more.
     */
    public function send(string $e164, string $code, string $locale): string
    {
        $provider = $this->providers->for('whatsapp');
        $locale = $locale === 'en' ? 'en' : 'ar';

        if (! $provider->isConfigured()) {
            return 'awaiting_provider_credentials';
        }

        if ($provider instanceof MetaCloudWhatsAppProvider) {
            return self::state($provider->sendAuthCode($e164, self::META_TEMPLATE, $code, $locale));
        }

        $sid = WhatsAppTemplates::contentSid(self::TWILIO_TEMPLATE, $locale)
            ?? WhatsAppTemplates::contentSid(self::TWILIO_TEMPLATE, $locale === 'ar' ? 'en' : 'ar');

        if ($sid === null) {
            return 'template_missing';
        }

        return self::state($provider->send($e164, ['content_sid' => $sid, 'variables' => ['1' => $code]]));
    }

    /** @param  array{status?: string, error?: string|null}  $result */
    private static function state(array $result): string
    {
        $status = (string) ($result['status'] ?? 'failed');

        return match (true) {
            $status === 'sent', $status === 'queued', $status === 'delivered' => 'sent',
            $status === 'awaiting_credentials' => 'awaiting_provider_credentials',
            ($result['error'] ?? null) === '132001' => 'template_missing',
            default => 'failed',
        };
    }
}
