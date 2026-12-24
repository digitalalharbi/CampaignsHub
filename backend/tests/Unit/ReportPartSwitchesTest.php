<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Sections\ReportParts;
use App\Domains\Reports\Sections\ReportSectionRegistry;
use App\Domains\Reports\Sections\ReportSectionResolver;
use App\Domains\Reports\Sections\ReportViews;
use App\Domains\Reports\Sections\SectionContext;
use App\Domains\Reports\Sections\SectionSettings;
use Tests\TestCase;

/** REPORT-PART-SWITCHES-001 — every card of a report has a switch of its own, enforced on the document the server sends. */
final class ReportPartSwitchesTest extends TestCase
{
    /** @return array<string, mixed> */
    private function document(): array
    {
        $m = ['current' => 10.0, 'previous' => null, 'change_pct' => null];

        return [
            'ads' => [['name' => 'a']], 'ads_weakest' => [['name' => 'b']], 'ads_roster' => [['name' => 'a'], ['name' => 'b']],
            'funnel' => [['key' => 'clicks', 'reported' => true]], 'store_funnel' => ['stages' => []],
            'timeseries' => [['date' => '2026-12-01'], ['date' => '2026-12-02']],
            'store_analytics' => ['store' => [
                'sales' => ['gross' => $m, 'net' => $m], 'trend' => [['date' => '2026-12-01', 'orders' => 1, 'net' => 1.0]],
                'top_products' => [['name' => 'p']],
                'detail' => ['most_ordered' => [['name' => 'p']], 'categories' => [], 'insights' => [
                    'status_mix' => [['key' => 'done', 'orders' => 1]], 'payment_mix' => ['rows' => [1]], 'city_mix' => ['rows' => [1]],
                    'coupons' => ['orders_with_coupon' => 1], 'heatmap' => ['max' => 1],
                ]],
            ], 'site' => null],
        ];
    }

    /**
     * @param  array<string, bool>  $sections
     * @return array<string, mixed>
     */
    private function served(array $sections): array
    {
        $registry = app(ReportSectionRegistry::class);
        $settings = SectionSettings::fromArray(['sections' => ['store_analytics' => true, ...$sections]], $registry);

        return (new ReportSectionResolver($registry))->applyTo($this->document(), $settings, new SectionContext(audience: 'client', form: 'detailed', providers: [], objective: null, surface: 'live'));
    }

    public function test_a_document_nobody_touched_says_nothing_about_parts(): void
    {
        $out = $this->served([]);

        $this->assertArrayNotHasKey(ReportParts::PAYLOAD_KEY, $out);
        $this->assertSame($this->document()['store_analytics'], $out['store_analytics']);
        $this->assertNotContains('store_cities', $out['report_sections'], 'parts are not sections: the list every surface reads is unchanged');
    }

    public function test_each_card_switched_off_leaves_with_its_data_and_alone(): void
    {
        $path = ['store_status' => 'status_mix', 'store_payment' => 'payment_mix', 'store_cities' => 'city_mix', 'store_coupons' => 'coupons', 'store_when_buy' => 'heatmap'];
        foreach ($path as $part => $key) {
            $out = $this->served([$part => false]);
            $insights = $out['store_analytics']['store']['detail']['insights'];

            $this->assertSame([$part], $out[ReportParts::PAYLOAD_KEY]);
            $this->assertEmpty($insights[$key], $part);
            foreach (array_diff($path, [$key]) as $other) {
                $this->assertNotEmpty($insights[$other], "{$part} must not take {$other}");
            }
        }
        $this->assertSame([], $this->served(['content_weakest' => false])['ads_weakest']);
        $this->assertNotSame([], $this->served(['content_weakest' => false])['ads']);
        $this->assertArrayNotHasKey('store_funnel', $this->served(['store_orders_funnel' => false]));
        $this->assertNotSame([], $this->served(['store_orders_funnel' => false])['funnel']);
    }

    public function test_a_shared_figure_leaves_with_the_last_card_that_draws_it(): void
    {
        $this->assertSame(10.0, $this->served(['store_sales_detail' => false])['store_analytics']['store']['sales']['net']['current']);
        $this->assertNull($this->served(['store_sales_detail' => false, 'store_kpis' => false, 'store_headline' => false])['store_analytics']['store']['sales']['net']['current']);
        $this->assertCount(2, $this->served(['content_all' => false])['ads_roster']);
        $this->assertSame([], $this->served(['content_all' => false, 'content_table' => false, 'content_groups' => false])['ads_roster']);
    }

    public function test_a_card_follows_its_section(): void
    {
        $registry = app(ReportSectionRegistry::class);
        $settings = SectionSettings::fromArray(['sections' => ['store_analytics' => false]], $registry);
        $resolved = (new ReportSectionResolver($registry))->resolve($settings, new SectionContext(audience: 'client', form: 'detailed', providers: [], objective: null, surface: 'live'));

        $this->assertFalse($resolved->isVisible('store_cities'));
        $this->assertNotContains('store_cities', $resolved->partsOff(), 'the section says it already');
    }

    public function test_every_part_names_a_section_and_a_main_section_that_draws_it(): void
    {
        $registry = app(ReportSectionRegistry::class);
        foreach (ReportParts::definitions() as $part) {
            $this->assertNull($registry->get((string) $part->parent)->parent);
            // The summary's store strip belongs to the store tab (`BELONGS`), which is what opens and closes it.
            if (! isset(ReportViews::BELONGS[$part->parent])) {
                $this->assertContains($part->parent, ReportViews::DRAWS[$part->view], $part->key);
            }
            $this->assertTrue($part->clientDefault);
        }
    }
}
