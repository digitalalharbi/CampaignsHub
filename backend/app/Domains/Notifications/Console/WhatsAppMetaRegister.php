<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Console;

use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use Illuminate\Console\Command;

/**
 * WHATSAPP-AGENT-001 — registers the number for the Cloud API and subscribes this app to the account's webhooks.
 *
 * The six-digit PIN (two-step verification) is typed at a hidden prompt; it is sent to Meta once and never printed, logged or
 * stored. Safe to run again: registering an already registered number with the same PIN changes nothing, and the subscription
 * is skipped when the app is already subscribed.
 */
final class WhatsAppMetaRegister extends Command
{
    protected $signature = 'whatsapp:meta-register {--subscribe-only : Only subscribe the app to the account\'s webhooks}';

    protected $description = 'Register the WhatsApp number with a PIN (hidden prompt) and subscribe this app to its webhooks. Idempotent.';

    public function handle(): int
    {
        $wa = new MetaCloudWhatsAppProvider;
        if (! $wa->isConfigured() || $wa->wabaId() === '') {
            $this->error('META_WA_PHONE_NUMBER_ID, META_WA_WABA_ID and META_WA_ACCESS_TOKEN are needed. Nothing was sent.');

            return self::FAILURE;
        }

        if (! $this->option('subscribe-only')) {
            $pin = (string) $this->secret('Six-digit PIN for the number (hidden)');
            if (preg_match('/^\d{6}$/', $pin) !== 1) {
                $this->error('The PIN is six digits. Nothing was sent.');

                return self::FAILURE;
            }

            $registered = $wa->write($wa->phoneNumberId().'/register', ['messaging_product' => 'whatsapp', 'pin' => $pin]);
            unset($pin);
            if (! $registered['ok']) {
                $this->error('Meta refused the registration: code '.($registered['error'] ?? '?').' (HTTP '.($registered['http_status'] ?? '-').').');

                return self::FAILURE;
            }
            $this->info('Number registered.');
        }

        $apps = $wa->read($wa->wabaId().'/subscribed_apps');
        if (! isset($apps['error']) && (array) ($apps['data'] ?? []) !== []) {
            $this->info('This account already has a subscribed app. Nothing more to do.');

            return self::SUCCESS;
        }

        $subscribed = $wa->write($wa->wabaId().'/subscribed_apps');
        if (! $subscribed['ok']) {
            $this->error('Meta refused the subscription: code '.($subscribed['error'] ?? '?').'.');

            return self::FAILURE;
        }
        $this->info('App subscribed to the account\'s webhooks.');

        return self::SUCCESS;
    }
}
