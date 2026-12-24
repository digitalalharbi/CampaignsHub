<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Sections\ReportSectionRegistry;
use App\Domains\Reports\Sections\ReportSectionResolver;
use App\Domains\Reports\Sections\ResolvedSections;
use App\Domains\Reports\Sections\SectionContext;
use App\Domains\Reports\Sections\SectionSettings;
use PHPUnit\Framework\TestCase;

/**
 * REPORT-SECTION-MODEL-001 — one registry, one resolver, three reasons, and hidden means absent.
 */
final class ReportSectionResolverTest extends TestCase
{
    private ReportSectionRegistry $registry;

    private ReportSectionResolver $resolver;

    protected function setUp(): void
    {
        parent::setUp();
        $this->registry = new ReportSectionRegistry;
        $this->resolver = new ReportSectionResolver($this->registry);
    }

    /** A payload in which every section has something to show. */
    private function fullPayload(): array
    {
        return [
            'period' => ['from' => '2026-08-01', 'to' => '2026-08-31'],
            'currency' => 'SAR',
            'totals' => ['spend' => 1200.0, 'conversions' => 30.0],
            'deltas' => ['spend' => 0.1],
            'timeseries' => [['date' => '2026-08-01', 'spend' => 600.0], ['date' => '2026-08-02', 'spend' => 600.0]],
            'platforms' => [['provider' => 'meta', 'spend' => 700.0], ['provider' => 'snapchat', 'spend' => 500.0]],
            'accounts' => [['account_id' => 'a1', 'provider' => 'meta', 'account_name' => 'HENKA', 'spend' => 700.0]],
            'budget' => [['provider' => 'meta', 'budget' => 2000.0, 'spent' => 700.0]],
            'funnel' => [['stage' => 'impressions', 'reported' => true, 'count' => 90000]],
            'store_funnel' => null,
            /* GA4-INTEGRATION-001 — a selected property with days read; the section's availability
               predicate is «is there a measurement payload», and without one «everything on» cannot
               include it. */
            'site_measurement' => ['property' => ['id' => '111', 'name' => 'Site', 'timezone' => 'Asia/Riyadh'], 'days' => 2],
            'store_analytics' => ['not_summed' => true, 'store' => null, 'site' => null],
            'store_attribution' => ['rows' => []], 'store_customers' => ['state' => 'ready'], 'store_match' => ['state' => 'ready'], 'store_trail' => ['state' => 'ready'], 'store_trail_totals' => ['claimed' => 0], 'store_trail_platforms' => ['platforms' => []], 'store_trail_versus' => ['differences' => []], 'store_trail_products' => ['items' => []],
            // GA4-REPORT-SECTIONS-001 — each part is available where its payload is an array.
            'ga4_overview' => ['kpis' => [], 'series' => []],
            'ga4_acquisition' => ['channels' => null, 'devices' => null, 'funnel' => []],
            'ga4_platform_gap' => ['summed' => false, 'rows' => []],
            'ga4_tables' => ['tables' => []],
            'ga4_attribution' => ['platforms' => []],
            'ga4_pulse' => ['kpis' => [], 'funnel' => []],
            'ga4_classification' => ['groups' => []],
            'ga4_products' => ['table' => ['rows' => []]],
            'ga4_highlights' => ['series' => [], 'visitors' => null, 'countries' => null, 'landing_pages' => null],
            'ga4_gap_reasons' => ['reasons' => []],
            // AUDIENCE-001 — each audience part is available where its payload is an array; the spend switch where a delivery part is.
            'audience_targeting' => ['items' => []], 'audience_regions' => ['groups' => []], 'audience_cities' => ['groups' => []],
            'audience_gender' => ['groups' => []], 'audience_age' => ['groups' => []], 'audience_devices' => ['groups' => []],
            'audience_placements' => ['groups' => []], 'audience_interests' => ['groups' => []], 'audience_professional' => ['groups' => []],
            'audience_site' => ['groups' => []],
            // CONTENT-FORMAT-COMPARISON-001 — a comparison with one objective in it.
            'content_format_comparison' => ['objectives' => [['family' => 'sales', 'formats' => []]]],
            'ads' => [['name' => 'Ad', 'spend' => 300.0]],
            'ads_roster' => [['name' => 'Ad']],
            'ads_absent_reason' => null,
            'recommendations' => [['title' => 'Shift budget']],
            'objective_leaders' => ['paths' => [['path' => 'direct_sales']]],
            'objective_performance' => ['paths' => [['path' => 'direct_sales']], 'direct' => [], 'blended' => []],
        ];
    }

    private function settings(array $sections = []): SectionSettings
    {
        return SectionSettings::fromArray(['sections' => $sections], $this->registry);
    }

    private function resolve(array $sections, ?array $payload, string $audience = 'client', string $form = 'detailed'): ResolvedSections
    {
        return $this->resolver->resolve($this->settings($sections), new SectionContext(audience: $audience, form: $form, payload: $payload));
    }

    public function test_the_registry_covers_the_sections_in_reading_order(): void
    {
        $this->assertSame([
            'kpis', 'trends', 'platform_comparison', 'budget_pacing', 'funnel', 'content_performance', 'content_format_comparison', 'content_groups',
            'site_measurement', 'store_analytics', 'store_attribution', 'store_customers', 'store_match', 'store_trail', 'store_trail_totals', 'store_trail_platforms', 'store_trail_versus', 'store_trail_products', 'ga4_overview', 'ga4_acquisition', 'ga4_platform_gap', 'ga4_tables', 'ga4_attribution', 'ga4_attribution_platforms', 'ga4_attribution_versus', 'ga4_pulse', 'ga4_classification', 'ga4_products', 'ga4_highlights', 'ga4_gap_reasons', 'audience_targeting', 'audience_regions', 'audience_cities', 'audience_gender', 'audience_age', 'audience_devices', 'audience_placements', 'audience_interests', 'audience_professional', 'audience_site', 'audience_spend', 'recommendations', 'detailed_tables', 'daily_records', 'account_breakdown', 'objective_breakdown', 'advanced_segmentation',
        ], $this->registry->sectionKeys());
    }

    public function test_a_client_report_starts_without_detailed_tables_or_advanced_segmentation(): void
    {
        $resolved = $this->resolve([], $this->fullPayload());

        $this->assertSame(ReportSectionResolver::DISABLED_BY_OPERATOR, $resolved->reasonFor('detailed_tables'));
        $this->assertSame(ReportSectionResolver::DISABLED_BY_OPERATOR, $resolved->reasonFor('advanced_segmentation'));
        $this->assertTrue($resolved->isVisible('kpis'));
        $this->assertTrue($resolved->isVisible('platform_comparison'));
    }

    public function test_an_internal_report_starts_with_everything_on(): void
    {
        $resolved = $this->resolve([], $this->fullPayload(), audience: 'internal');

        $this->assertSame($this->registry->sectionKeys(), $resolved->visible());
    }

    public function test_disabled_by_operator_removes_the_sections_keys_from_the_payload(): void
    {
        $payload = $this->fullPayload();
        $resolved = $this->resolve(['budget_pacing' => false], $payload);

        $this->assertSame(ReportSectionResolver::DISABLED_BY_OPERATOR, $resolved->reasonFor('budget_pacing'));

        $out = $resolved->apply($payload);
        $this->assertArrayNotHasKey('budget', $out, 'A hidden section is absent, not sent empty.');
        $this->assertNotContains('budget_pacing', $out[ResolvedSections::PAYLOAD_KEY]);
    }

    public function test_unsupported_by_objective_is_its_own_reason(): void
    {
        $payload = ['ads' => [], 'ads_roster' => [], 'ads_absent_reason' => 'no_rankable_metric_for_this_objective'] + $this->fullPayload();
        $resolved = $this->resolve([], $payload);

        $this->assertSame(ReportSectionResolver::UNSUPPORTED, $resolved->reasonFor('content_performance'));
        $out = $resolved->apply($payload);
        $this->assertArrayNotHasKey('ads', $out);
        $this->assertArrayNotHasKey('ads_absent_reason', $out);
    }

    public function test_data_unavailable_is_its_own_reason(): void
    {
        $payload = ['budget' => [['provider' => 'meta', 'budget' => 0.0]]] + $this->fullPayload();
        $resolved = $this->resolve([], $payload);

        $this->assertSame(ReportSectionResolver::DATA_UNAVAILABLE, $resolved->reasonFor('budget_pacing'));
        $this->assertArrayNotHasKey('budget', $resolved->apply($payload));
    }

    public function test_the_operator_reason_wins_over_evidence(): void
    {
        $payload = ['budget' => []] + $this->fullPayload();

        $this->assertSame(ReportSectionResolver::DISABLED_BY_OPERATOR, $this->resolve(['budget_pacing' => false], $payload)->reasonFor('budget_pacing'));
    }

    public function test_a_key_two_sections_share_stays_while_either_is_visible(): void
    {
        $payload = $this->fullPayload();

        // detailed_tables is off by default for a client; the comparison still owns `platforms`.
        $out = $this->resolve([], $payload)->apply($payload);
        $this->assertArrayHasKey('platforms', $out);

        $out = $this->resolve(['platform_comparison' => false], $payload)->apply($payload);
        $this->assertArrayNotHasKey('platforms', $out);

        $out = $this->resolve(['platform_comparison' => false, 'detailed_tables' => true], $payload)->apply($payload);
        $this->assertArrayHasKey('platforms', $out);
    }

    public function test_keys_no_section_owns_are_never_touched(): void
    {
        $payload = $this->fullPayload();
        $off = array_fill_keys($this->registry->keys(), false);

        $out = $this->resolve($off, $payload)->apply($payload);

        $this->assertSame($payload['period'], $out['period']);
        $this->assertSame('SAR', $out['currency']);
        $this->assertSame([], $out[ResolvedSections::PAYLOAD_KEY]);
    }

    public function test_an_executive_summary_does_not_contain_the_funnel(): void
    {
        $resolved = $this->resolve(['funnel' => true], $this->fullPayload(), form: 'executive_summary');

        $this->assertSame(ReportSectionResolver::DISABLED_BY_OPERATOR, $resolved->reasonFor('funnel'));
    }

    public function test_without_figures_availability_is_not_judged(): void
    {
        $resolved = $this->resolve([], null);

        $this->assertFalse($resolved->availabilityJudged);
        $this->assertTrue($resolved->isVisible('budget_pacing'));
        $this->assertSame(ReportSectionResolver::DISABLED_BY_OPERATOR, $resolved->reasonFor('detailed_tables'));
    }

    public function test_a_registered_predicate_can_only_take_a_section_away(): void
    {
        $this->registry->supportWhen('funnel', 'needs_a_store', static fn (SectionContext $c): bool => false);
        $resolved = $this->resolve([], $this->fullPayload());

        $this->assertSame(ReportSectionResolver::UNSUPPORTED, $resolved->reasonFor('funnel'));
        $entry = array_values(array_filter($resolved->toArray(), static fn (array $e): bool => $e['key'] === 'funnel'))[0];
        $this->assertSame('needs_a_store', $entry['because']);
    }

    public function test_stored_choices_for_unknown_sections_are_dropped(): void
    {
        $settings = SectionSettings::fromArray(['sections' => ['kpis' => false, 'gone' => true, 'trends' => 'yes']], $this->registry);

        $this->assertSame(['sections' => ['kpis' => false]], $settings->toArray());
    }

    public function test_the_deck_and_the_outline_lose_what_the_report_does_not_carry(): void
    {
        $payload = $this->fullPayload() + [
            'slides' => [
                ['type' => 'cover'], ['type' => 'budget'], ['type' => 'objective_performance'], ['type' => 'platform_comparison'],
            ],
            'outline' => [
                ['key' => 'executive_summary', 'present' => true],
                ['key' => 'platforms', 'present' => true],
                ['key' => 'objectives', 'present' => true],
            ],
        ];

        $out = $this->resolve(['platform_comparison' => false], $payload)->apply($payload);

        $this->assertSame(['cover', 'budget'], array_column($out['slides'], 'type'));
        $this->assertSame(['executive_summary'], array_column($out['outline'], 'key'));
    }
}
