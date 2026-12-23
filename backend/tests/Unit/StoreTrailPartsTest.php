<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Commerce\Services\StoreOrderTrail;
use App\Domains\Reports\Measurement\StoreIntelligenceSections;
use App\Domains\Reports\Sections\ReportSectionRegistry;
use App\Domains\Reports\Sections\ReportViews;
use Tests\TestCase;

/**
 * STORE-TRAIL-PARTS-001 (Owner 2026-12-22 23:20) — the source board's parts that name platforms are report sections of their own under it,
 * off on a client-facing report until switched on, and a hidden part leaves the payload because it is its own key.
 */
final class StoreTrailPartsTest extends TestCase
{
    /** @return array<string, mixed> */
    private function trail(): array
    {
        return [
            'state' => 'ready', 'orders' => 100, 'currency' => 'SAR',
            'tiers' => ['confirmed' => ['orders' => 40, 'revenue' => 4000], 'partial' => ['orders' => 20, 'revenue' => 2000], 'contested' => ['orders' => 0, 'revenue' => 0], 'unknown' => ['orders' => 40, 'revenue' => 4000]],
            'platforms' => [['platform' => 'snapchat', 'orders' => 45, 'revenue' => 4500, 'confirmed' => 30, 'partial' => 15], ['platform' => 'meta', 'orders' => 15, 'revenue' => 1500, 'confirmed' => 10, 'partial' => 5]],
            'differences' => [['platform' => 'snapchat', 'claimed' => 80, 'store' => 45, 'gap' => 35, 'reasons' => [], 'unexplained' => 35]],
            'windows' => [['provider' => 'snapchat', 'window' => '1d_click_1d_view', 'source' => 'requested']],
            'others' => [['key' => 'coupon', 'kind' => 'coupon', 'label' => 'coupon', 'orders' => 10, 'revenue' => 1000]],
            'previous' => ['orders' => 80, 'platforms' => [['platform' => 'snapchat', 'orders' => 30, 'revenue' => null], ['platform' => 'meta', 'orders' => 10, 'revenue' => null]], 'others' => 5, 'unknown' => 35],
        ];
    }

    public function test_the_trail_keeps_the_stores_totals_and_each_platform_naming_part_moves_to_its_own_key(): void
    {
        $out = StoreIntelligenceSections::splitTrail(['store_trail' => $this->trail()]);

        $this->assertArrayNotHasKey('platforms', $out['store_trail']);
        $this->assertArrayNotHasKey('differences', $out['store_trail']);
        $this->assertArrayNotHasKey('windows', $out['store_trail']);
        $this->assertArrayNotHasKey('platforms', $out['store_trail']['previous']);
        $this->assertSame(40, $out['store_trail']['previous']['ads']);
        $this->assertSame(100, $out['store_trail']['orders']);
        $this->assertSame(40, $out['store_trail']['tiers']['confirmed']['orders']);

        $this->assertSame('snapchat', $out['store_trail_platforms']['platforms'][0]['platform']);
        $this->assertCount(2, $out['store_trail_platforms']['previous']);
        $this->assertSame(80, $out['store_trail_versus']['differences'][0]['claimed']);
        $this->assertSame('1d_click_1d_view', $out['store_trail_versus']['windows'][0]['window']);

        // Idempotent: a payload already split passes through unchanged.
        $this->assertSame($out, StoreIntelligenceSections::splitTrail($out));
    }

    public function test_hiding_revenue_reaches_the_orders_by_platform_too(): void
    {
        $out = StoreIntelligenceSections::withoutMoney(StoreIntelligenceSections::splitTrail(['store_trail' => $this->trail()]));

        $this->assertNull($out['store_trail_platforms']['platforms'][0]['revenue']);
        $this->assertNull($out['store_trail']['tiers']['confirmed']['revenue']);
    }

    public function test_both_parts_are_store_sections_off_on_a_client_report_and_on_internally(): void
    {
        $registry = app(ReportSectionRegistry::class);

        foreach (['store_trail_platforms', 'store_trail_versus', 'store_trail_products'] as $key) {
            $section = $registry->get($key);
            $this->assertNotNull($section, $key);
            $this->assertSame('store', $section->view);
            $this->assertFalse($section->defaultFor('client'), "{$key} is off on a client report until switched on");
            $this->assertTrue($section->defaultFor('internal'));
            $this->assertSame([$key], $section->payloadKeys);
            $this->assertContains($key, StoreIntelligenceSections::KEYS);
            $this->assertContains($key, ReportViews::DRAWS['store']);
        }
    }

    /**
     * STORE-ADS-TOTALS-001 (Owner 2026-12-23 10:15) — every ad platform's count added up against the store is a part of its own, ON on a
     * client's report (it names no platform's figure), and it stays when the two platform parts are hidden.
     */
    public function test_the_ads_totals_are_their_own_part_on_by_default_and_carry_no_platforms_figure(): void
    {
        $section = app(ReportSectionRegistry::class)->get('store_trail_totals');
        $this->assertNotNull($section);
        $this->assertTrue($section->defaultFor('client'));
        $this->assertSame(['store_trail_totals'], $section->payloadKeys);
        $this->assertContains('store_trail_totals', StoreIntelligenceSections::TRAIL_PARTS);
        $this->assertContains('store_trail_totals', ReportViews::DRAWS['store']);

        // A trail saved before the totals existed gets them from its own parts.
        $out = StoreIntelligenceSections::splitTrail(['store_trail' => $this->trail()]);
        $totals = $out['store_trail_totals'];
        $this->assertSame(['snapchat', 'meta'], $totals['platforms']);
        // Snapchat counts 80 against 45 in the store: 45 confirmed, the 35 beyond within the 40 unlinked orders → indirect. Meta counts
        // nothing of its own here, so its 15 in the store are confirmed as the store holds them.
        $this->assertSame(80.0, $totals['claimed']);
        $this->assertSame(60, $totals['store']);
        $this->assertSame(60.0, $totals['confirmed']);
        $this->assertSame(35.0, $totals['indirect']);
        $this->assertSame(0.0, $totals['unconfirmed']);
        $this->assertSame(0.0, $totals['more']);
        $this->assertArrayNotHasKey('ads', $out['store_trail']);
        foreach (['orders', 'revenue', 'campaigns'] as $leak) {
            $this->assertArrayNotHasKey($leak, $totals);
        }
        $this->assertSame($out, StoreIntelligenceSections::splitTrail($out));
    }

    /**
     * STORE-ADS-PRODUCTS-001 (Owner 2026-12-23 11:28) — what the orders from ads bought is a part of its own: it leaves the trail for its
     * own key, a hidden part is absent, and a link hiding revenue reads no line total. A snapshot saved before it gets none made up.
     */
    public function test_the_products_from_ads_are_their_own_part_and_lose_their_money_with_revenue_hidden(): void
    {
        $trail = $this->trail() + ['products' => ['orders' => 60, 'with_items' => 58, 'count' => 2, 'items' => [
            ['key' => 'p1', 'name' => 'معمول', 'image_url' => null, 'orders' => 30, 'quantity' => 41.0, 'revenue' => 3200.5, 'by' => ['snapchat' => 25, 'meta' => 5]],
        ], 'platforms' => ['snapchat' => [['key' => 'p1', 'name' => 'معمول', 'image_url' => null, 'orders' => 25]]]]];

        $out = StoreIntelligenceSections::splitTrail(['store_trail' => $trail]);
        $this->assertArrayNotHasKey('products', $out['store_trail']);
        $this->assertSame(3200.5, $out['store_trail_products']['items'][0]['revenue']);
        $this->assertSame(['snapchat' => 25, 'meta' => 5], $out['store_trail_products']['items'][0]['by']);
        $this->assertSame($out, StoreIntelligenceSections::splitTrail($out));

        $this->assertNull(StoreIntelligenceSections::withoutMoney($out)['store_trail_products']['items'][0]['revenue']);
        $this->assertNull(StoreIntelligenceSections::trailWithoutMoney($trail)['products']['items'][0]['revenue']);

        $this->assertArrayNotHasKey('store_trail_products', StoreIntelligenceSections::splitTrail(['store_trail' => $this->trail()]));
    }

    /** The trail's own totals are used as built, and the store's excess claims beyond its unlinked orders are unconfirmed, shared out. */
    public function test_claims_beyond_every_unlinked_order_are_unconfirmed_and_the_store_confirming_more_is_said(): void
    {
        $totals = StoreOrderTrail::adsAgainstStore(
            [['platform' => 'snapchat', 'orders' => 10], ['platform' => 'google', 'orders' => 30]],
            [['platform' => 'snapchat', 'claimed' => 50], ['platform' => 'google', 'claimed' => 20], ['platform' => 'tiktok', 'claimed' => 30]],
            20,
        );
        // Excess: snapchat 40, tiktok 30 (google counts 10 fewer than the store holds); 70 against 20 unlinked → 20 × 40/70 ≈ 11, 20 × 30/70 ≈ 9.
        $this->assertSame(100.0, $totals['claimed']);
        $this->assertSame(30.0, $totals['confirmed']);
        $this->assertSame(20.0, $totals['indirect']);
        $this->assertSame(50.0, $totals['unconfirmed']);
        $this->assertSame(10.0, $totals['more']);
        $this->assertSame(['snapchat', 'tiktok', 'google'], $totals['platforms']);
    }
}
