<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Console;

use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use App\Domains\Notifications\Services\WhatsAppCode;
use Illuminate\Console\Command;

/**
 * PHONE-CODE-WHATSAPP-001 — submits the verification-code template (`ch_auth_code`) to Meta, in Arabic and English.
 *
 * Category AUTHENTICATION: Meta fixes the wording («… هو رمز التحقق الخاص بك»), adds the «لا تشارك هذا الرمز» line, a
 * footer naming the code's lifetime, and a copy-code button. A language Meta already holds is left alone, so running it
 * again changes nothing. `--dry-run` prints what would be sent and sends nothing.
 */
final class WhatsAppMetaAuthTemplate extends Command
{
    protected $signature = 'whatsapp:meta-auth-template {--dry-run : Print what would be submitted; send nothing}';

    protected $description = 'Submit the WhatsApp verification-code template (ch_auth_code, ar + en) to Meta. Idempotent.';

    /** Matches `requests.verification.code_ttl_minutes`: the footer must not promise longer than the code lives. */
    private const MINUTES = 10;

    public function handle(): int
    {
        $wa = new MetaCloudWhatsAppProvider;
        if (! $wa->isConfigured() || $wa->wabaId() === '') {
            $this->error('META_WA_PHONE_NUMBER_ID, META_WA_WABA_ID and META_WA_ACCESS_TOKEN are needed. Nothing was sent.');

            return self::FAILURE;
        }

        $existing = $wa->read($wa->wabaId().'/message_templates', ['name' => WhatsAppCode::META_TEMPLATE, 'fields' => 'name,status,language', 'limit' => 20]);
        if (isset($existing['error'])) {
            $this->error('Meta refused the template list: code '.$existing['error'].'. Nothing was sent.');

            return self::FAILURE;
        }

        $held = [];
        foreach ((array) ($existing['data'] ?? []) as $row) {
            if (is_array($row) && ($row['name'] ?? null) === WhatsAppCode::META_TEMPLATE) {
                $held[(string) ($row['language'] ?? '')] = (string) ($row['status'] ?? '');
            }
        }

        $minutes = min(self::MINUTES, max(1, (int) config('requests.verification.code_ttl_minutes', self::MINUTES)));
        $failed = false;

        foreach (['ar' => 'نسخ الرمز', 'en' => 'Copy code'] as $language => $button) {
            if (isset($held[$language])) {
                $this->info("{$language}: already at Meta ({$held[$language]}). Left as it is.");

                continue;
            }

            $body = [
                'name' => WhatsAppCode::META_TEMPLATE,
                'language' => $language,
                'category' => 'AUTHENTICATION',
                'message_send_ttl_seconds' => $minutes * 60,
                'components' => [
                    ['type' => 'BODY', 'add_security_recommendation' => true],
                    ['type' => 'FOOTER', 'code_expiration_minutes' => $minutes],
                    ['type' => 'BUTTONS', 'buttons' => [['type' => 'OTP', 'otp_type' => 'COPY_CODE', 'text' => $button]]],
                ],
            ];

            if ($this->option('dry-run')) {
                $this->line("{$language}: would submit ".json_encode($body, JSON_UNESCAPED_UNICODE));

                continue;
            }

            $sent = $wa->write($wa->wabaId().'/message_templates', $body);
            if ($sent['ok']) {
                $this->info("{$language}: submitted. Meta reviews authentication templates, usually within minutes.");
            } else {
                $failed = true;
                $this->error("{$language}: Meta refused it: code ".($sent['error'] ?? '?').' (HTTP '.($sent['http_status'] ?? '-').').');
            }
        }

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
