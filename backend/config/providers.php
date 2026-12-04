<?php

declare(strict_types=1);

use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use App\Domains\Notifications\Providers\NullEmailProvider;
use App\Domains\Notifications\Providers\NullSmsProvider;
use App\Domains\Notifications\Providers\NullWhatsAppProvider;
use App\Domains\Notifications\Providers\TwilioWhatsAppProvider;

return [
    /*
    |---------------------------------------------------------------------------
    | Delivery channel adapters
    |---------------------------------------------------------------------------
    | Each outbound channel maps to a MessageProvider implementation. The Null*
    | adapters are placeholders that never send and never report success — the
    | delivery ledger records `awaiting_provider_credentials`. Wire a real
    | provider by binding a configured class here; nothing else changes.
    */
    'channels' => [
        'email' => env('NOTIFICATION_EMAIL_PROVIDER', NullEmailProvider::class),
        /*
         * WHATSAPP-AGENT-001 — WHATSAPP_PROVIDER names the vendor: `meta` (WhatsApp Cloud API) or `twilio`. Unset keeps the
         * earlier rule, so an install that only set a Twilio sender behaves exactly as before. Either adapter still answers
         * `isConfigured() === false` until its own credentials exist, so naming a vendor never sends anything by itself.
         */
        'whatsapp' => match (strtolower((string) env('WHATSAPP_PROVIDER', ''))) {
            'meta' => MetaCloudWhatsAppProvider::class,
            'twilio' => TwilioWhatsAppProvider::class,
            default => (env('TWILIO_WHATSAPP_FROM') || env('TWILIO_WHATSAPP_MESSAGING_SERVICE_SID'))
                ? TwilioWhatsAppProvider::class
                : NullWhatsAppProvider::class,
        },
        'sms' => NullSmsProvider::class,
    ],

    // Kept explicit so a static scan proves the defaults are the honest Null adapters.
    'defaults' => [
        'email' => NullEmailProvider::class,
        'whatsapp' => NullWhatsAppProvider::class,
        'sms' => NullSmsProvider::class,
    ],
];
