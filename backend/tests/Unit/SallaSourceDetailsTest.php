<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Commerce\Providers\SallaConnector;
use App\Domains\Commerce\ValueObjects\Attribution;
use ReflectionMethod;
use Tests\TestCase;

/**
 * STORE-SALLA-SOURCE-001 (Owner 2026-12-15) — «احتاج ان يكون هذا القيمة الحقيقية لمزامنة الطلبات ومصادرها». Salla states an order's
 * origin in `source_details`; `source` is the channel as a plain string. Before this, only an array `source` was read, so every
 * Salla order whose origin sat in `source_details` landed with no source.
 */
final class SallaSourceDetailsTest extends TestCase
{
    private function read(array $row): Attribution
    {
        $m = new ReflectionMethod(SallaConnector::class, 'attributionOf');

        return $m->invoke(app(SallaConnector::class), $row);
    }

    public function test_the_utm_salla_wrote_in_source_details_is_read(): void
    {
        $a = $this->read(['source' => 'store', 'source_details' => ['type' => 'utm', 'value' => 'snapchat', 'utm_source' => 'snapchat', 'utm_medium' => 'paid', 'utm_campaign' => 'winter', 'utm_term' => '', 'utm_content' => '']]);

        $this->assertSame('snapchat', $a->source);
        $this->assertSame('paid', $a->medium);
        $this->assertSame('winter', $a->campaign);
        $this->assertNull($a->term, 'an empty field is not a value');
    }

    public function test_a_referral_host_becomes_the_referrer_and_a_coupon_type_its_code(): void
    {
        $ref = $this->read(['source' => 'store', 'source_details' => ['type' => 'referral', 'value' => 'tiktok.com']]);
        $this->assertSame('https://tiktok.com', $ref->referrer);
        $this->assertNull($ref->source, 'a referral is not turned into a UTM');

        $coupon = $this->read(['source' => 'store', 'source_details' => ['type' => 'coupon', 'value' => 'freedelivery']]);
        $this->assertNotNull($coupon->couponCode);
    }

    public function test_a_direct_order_stays_without_a_source(): void
    {
        $a = $this->read(['source' => 'store', 'source_details' => ['type' => 'direct', 'value' => null, 'utm_source' => '']]);

        $this->assertNull($a->source);
        $this->assertNull($a->referrer);
        $this->assertNull($a->couponCode);
    }
}
