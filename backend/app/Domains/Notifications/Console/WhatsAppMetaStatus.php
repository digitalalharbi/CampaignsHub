<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Console;

use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use App\Domains\Notifications\Support\WhatsAppTemplates;
use Illuminate\Console\Command;

/**
 * WHATSAPP-AGENT-001 — the WhatsApp number as Meta sees it, read-only.
 *
 * Which settings are present (never their values), the number's status, display name and quality rating, every `ch_*`
 * template's status in each language against the ones the product sends, and whether this app is subscribed to the
 * account's webhooks. Nothing is changed. The business number is shown by its last four digits only.
 */
final class WhatsAppMetaStatus extends Command
{
    protected $signature = 'whatsapp:meta-status';

    protected $description = 'Read-only: the WhatsApp Cloud API number, its templates and its webhook subscription (no secrets printed).';

    public function handle(): int
    {
        $wa = new MetaCloudWhatsAppProvider;

        $this->line('Settings (present / missing — values are never printed):');
        foreach ([
            'META_WA_PHONE_NUMBER_ID' => 'phone_number_id', 'META_WA_WABA_ID' => 'waba_id', 'META_WA_ACCESS_TOKEN' => 'access_token',
            'META_WA_APP_SECRET' => 'app_secret', 'META_WA_VERIFY_TOKEN' => 'verify_token', 'META_WA_DISPLAY_NUMBER' => 'display_number',
        ] as $env => $key) {
            $this->line(sprintf('  %-24s %s', $env, trim((string) config('services.meta_whatsapp.'.$key)) === '' ? 'missing' : 'present'));
        }
        $this->line('  META_WA_GRAPH_VERSION    '.(string) config('services.meta_whatsapp.graph_version'));
        $this->line('  WhatsApp adapter         '.class_basename((string) config('providers.channels.whatsapp')));

        if (! $wa->isConfigured()) {
            $this->warn('Not configured: the phone number id and the access token are both needed. Nothing was asked of Meta.');

            return self::FAILURE;
        }

        $number = $wa->read($wa->phoneNumberId(), ['fields' => 'display_phone_number,verified_name,name_status,quality_rating,code_verification_status,platform_type,status,messaging_limit_tier']);
        $this->newLine();
        $this->line('Number:');
        if (isset($number['error'])) {
            $this->error('  Meta refused the read: code '.$number['error']);
        } else {
            $digits = preg_replace('/\D+/', '', (string) ($number['display_phone_number'] ?? ''));
            $this->line('  number            …'.substr((string) $digits, -4));
            foreach (['verified_name', 'name_status', 'quality_rating', 'code_verification_status', 'platform_type', 'status', 'messaging_limit_tier'] as $f) {
                $this->line(sprintf('  %-17s %s', $f, (string) ($number[$f] ?? '-')));
            }
        }

        $failed = isset($number['error']);
        if ($wa->wabaId() === '') {
            $this->warn('META_WA_WABA_ID is missing: templates and subscription were not read.');

            return self::FAILURE;
        }

        $templates = $wa->read($wa->wabaId().'/message_templates', ['fields' => 'name,language,status,category', 'limit' => 250]);
        $this->newLine();
        $this->line('Templates (ch_*):');
        if (isset($templates['error'])) {
            $this->error('  Meta refused the read: code '.$templates['error']);
            $failed = true;
        } else {
            $seen = [];
            foreach ((array) ($templates['data'] ?? []) as $t) {
                if (str_starts_with((string) ($t['name'] ?? ''), WhatsAppTemplates::PREFIX)) {
                    $seen[$t['name'].'.'.$t['language']] = ($t['status'] ?? '-').' · '.($t['category'] ?? '-');
                }
            }
            foreach (WhatsAppTemplates::types() as $type) {
                foreach (['ar', 'en'] as $lang) {
                    $name = WhatsAppTemplates::PREFIX.$type;
                    $this->line(sprintf('  %-30s %-3s %s', $name, $lang, $seen[$name.'.'.$lang] ?? 'NOT SUBMITTED'));
                }
            }
        }

        $apps = $wa->read($wa->wabaId().'/subscribed_apps');
        $this->newLine();
        $this->line('Webhook subscription:');
        if (isset($apps['error'])) {
            $this->error('  Meta refused the read: code '.$apps['error']);
            $failed = true;
        } else {
            $list = (array) ($apps['data'] ?? []);
            $this->line($list === [] ? '  no app is subscribed — run whatsapp:meta-register' : '  subscribed apps: '.count($list).' ('.implode(', ', array_map(static fn ($a): string => (string) ($a['whatsapp_business_api_data']['name'] ?? $a['name'] ?? '?'), $list)).')');
        }

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
