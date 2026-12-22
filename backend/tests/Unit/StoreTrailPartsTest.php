<?php

declare(strict_types=1);

namespace Tests\Unit;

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

        foreach (StoreIntelligenceSections::TRAIL_PARTS as $key) {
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
}
