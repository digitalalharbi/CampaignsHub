<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\Services\OrderSourceEvidence;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * STORE-PAYMENT-NOT-SOURCE-001 (Owner 2026-12-23 11:27) — a payment step (Tamara, Tabby, a card gateway) is where an order was paid,
 * never where the shopper came from, so it is never read as the order's source: the order falls to its coupon, or to no source.
 */
final class OrderSourcePaymentStepTest extends TestCase
{
    /** @param array<string, mixed> $attributes */
    private function read(array $attributes): array
    {
        return (new OrderSourceEvidence)->read(new CommerceOrder($attributes));
    }

    /** @return iterable<string, array{array<string, mixed>}> */
    public static function paymentSteps(): iterable
    {
        yield 'Tamara as the UTM source' => [['utm_source' => 'tamara', 'utm_medium' => 'referral']];
        yield 'Tabby as the UTM source' => [['utm_source' => 'Tabby']];
        yield 'Tamara\'s checkout as the referring site' => [['referrer_url' => 'https://checkout.tamara.co/pay/123', 'landing_url' => 'https://store.example/thanks']];
        yield 'Tabby\'s checkout as the referring site' => [['referrer_url' => 'https://checkout.tabby.ai/x', 'landing_url' => 'https://store.example/']];
        yield 'a card gateway as the referring site' => [['referrer_url' => 'https://oppwa.com/v1/checkouts', 'landing_url' => 'https://store.example/']];
        yield 'STC Pay written as a UTM source' => [['utm_source' => 'stc_pay']];
    }

    /** @param array<string, mixed> $attributes */
    #[DataProvider('paymentSteps')]
    public function test_a_payment_step_is_never_the_orders_source(array $attributes): void
    {
        $this->assertSame(['method' => 'unattributed', 'source' => null, 'medium' => null], $this->read($attributes));
    }

    public function test_an_order_paid_with_tamara_and_a_coupon_reads_as_the_coupon(): void
    {
        $this->assertSame('coupon', $this->read(['utm_source' => 'tamara', 'coupon_code' => 'RAMADAN'])['method']);
    }

    public function test_a_real_source_still_reads_as_itself(): void
    {
        $this->assertSame(['method' => 'utm_source', 'source' => 'affiliate', 'medium' => 'd-iib4h'], $this->read(['utm_source' => 'Affiliate', 'utm_medium' => 'd-iib4h']));
        $this->assertSame('referral', $this->read(['referrer_url' => 'https://bousla.sa/x', 'landing_url' => 'https://store.example/'])['method']);
        $this->assertFalse(OrderSourceEvidence::isPaymentStep('taptap.com.sa.example'));
        $this->assertFalse(OrderSourceEvidence::isPaymentStep('الرمث'));
        $this->assertTrue(OrderSourceEvidence::isPaymentStep('pay.tabby.ai'));
    }
}
