<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Notifications\Mail\StoreWelcomeMail;
use Tests\TestCase;

/**
 * SALLA-WELCOME-MAIL-002 — the welcome message reads as its own message: the store's name, one button that carries the
 * install's claim (never the OAuth door), what the app gives, what happens next, and the plain scope line.
 */
final class StoreWelcomeMailTest extends TestCase
{
    private const URL = 'https://api.campaignshub.io/api/v1/salla/activate?c=abc123';

    public function test_the_arabic_welcome_carries_the_claim_link_and_says_what_it_never_touches(): void
    {
        $html = (new StoreWelcomeMail('متجر النخبة', self::URL, 'ar'))->render();

        $this->assertStringContainsString('متجر النخبة', $html);
        $this->assertStringContainsString('salla/activate?c=abc123', $html);
        $this->assertStringNotContainsString('salla/open', $html);
        $this->assertStringContainsString('الرابط صالح 7 أيام ويعمل مرة واحدة', $html);
        $this->assertStringContainsString('للعرض والتحليل فقط', $html);
        $this->assertStringContainsString('ماذا يحدث بعد الضغط', $html);
        $this->assertStringContainsString('تفعيل الحساب', $html);
    }

    public function test_the_english_welcome_has_the_same_parts(): void
    {
        $html = (new StoreWelcomeMail('Elite Store', self::URL, 'en'))->render();

        $this->assertStringContainsString('Elite Store', $html);
        $this->assertStringContainsString('salla/activate?c=abc123', $html);
        $this->assertStringContainsString('Display and analytics only', $html);
        $this->assertStringContainsString('What happens after you press it', $html);
        $this->assertStringContainsString('Activate account', $html);
    }
}
