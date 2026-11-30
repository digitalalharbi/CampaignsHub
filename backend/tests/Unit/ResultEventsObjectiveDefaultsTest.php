<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Campaigns\Enums\LeadDestination;
use App\Domains\Reports\Support\ReportObjectives;
use App\Domains\Reports\Support\ResultEvents;
use PHPUnit\Framework\TestCase;

/**
 * REPORT-OBJECTIVE-DEFAULTS-001 (Owner 2026-11-30) — a leads report reads like the NASEL link without configuring events first.
 *
 * The defect: the Tamayoz link (Snapchat, objective «العملاء المحتملون») read «العملاء المحتملون: غير متاح», ranked its content by clicks and
 * headed the platforms with clicks, while the campaigns page counted 133 native form leads (68 + 49 + 16) for the same campaigns and period —
 * because Results existed only where a project or a link had configured events, and nothing had.
 */
final class ResultEventsObjectiveDefaultsTest extends TestCase
{
    /** @return array<string, mixed> */
    private function row(string $campaign, string $name, string $provider, array $figures, array $reported): array
    {
        return ['campaign_id' => $campaign, 'campaign_name' => $name, 'provider' => $provider, 'spend' => 100.0, 'spend_withheld_rows' => 0, 'reported' => $reported] + $figures;
    }

    public function test_without_an_objective_nothing_is_configured_exactly_as_before(): void
    {
        $this->assertFalse(ResultEvents::forProject(null, 'result_events', null)->configured());
        $this->assertFalse(ResultEvents::forProject(null, 'lead_events', null, ['sales'])->configured(), 'only leads implies default events');
        $this->assertFalse(ResultEvents::hasObjectiveDefaults(['traffic', 'sales']));
    }

    public function test_a_leads_report_counts_each_platforms_native_form_leads_as_native(): void
    {
        $leads = ResultEvents::forProject(null, 'lead_events', null, ['leads']);
        $this->assertTrue($leads->configured());

        $rows = [
            // The Tamayoz shape: Snapchat campaigns named «… ــ LeadForm», no stated destination.
            $this->row('makkah', '10Nov 2026 ــ Tamayoz Land Makkah ــ LeadForm', 'snapchat', ['form_leads' => 68, 'conversions' => 3], ['form_leads' => true, 'conversions' => true]),
            $this->row('offices', '10Nov 2026 ــ Tamayoz Offices ــ LeadForm', 'snapchat', ['form_leads' => 49], ['form_leads' => true]),
            $this->row('taif', '22Nov 2026 ــ Tamayoz Land Taif ــ LeadForm', 'snapchat', ['form_leads' => 16], ['form_leads' => true]),
        ];
        $out = $leads->leadBreakdown($rows, []);

        $this->assertSame(133.0, $out['native']);
        $this->assertSame(133.0, $out['native_by_platform']['snapchat']);
        $this->assertSame(133.0, $out['total']);
        $this->assertNull($out['landing'], 'no landing-page campaign, so no landing figure — never a zero');
    }

    public function test_a_native_form_metric_with_no_stated_path_is_still_a_native_result(): void
    {
        $out = ResultEvents::forProject(null, 'lead_events', null, ['leads'])
            ->leadBreakdown([$this->row('c1', 'Spring campaign', 'meta', ['form_leads' => 12], ['form_leads' => true])], []);

        $this->assertSame(12.0, $out['native']);
    }

    public function test_landing_page_campaigns_stay_apart_and_google_counts_its_conversions(): void
    {
        $leads = ResultEvents::forProject(null, 'lead_events', null, ['leads']);
        $rows = [
            $this->row('form', 'A ــ LeadForm', 'tiktok', ['form_leads' => 20, 'conversions' => 40], ['form_leads' => true, 'conversions' => true]),
            $this->row('page', 'B ــ LandingPage', 'tiktok', ['conversions' => 7, 'form_leads' => 0], ['conversions' => true, 'form_leads' => true]),
            $this->row('g', 'Search', 'google', ['conversions' => 5], ['conversions' => true]),
        ];
        $out = $leads->leadBreakdown($rows, ['page' => LeadDestination::Website]);

        $this->assertSame(20.0, $out['native']);
        $this->assertSame(7.0, $out['landing']);
        $this->assertSame(32.0, $out['total']);
    }

    public function test_the_projects_own_mapping_always_wins_over_the_objective(): void
    {
        $events = ResultEvents::forProject(null, 'result_events', ['snapchat' => ['all' => 'clicks']], ['leads']);

        $this->assertSame(['snapchat' => ['all' => 'clicks']], $events->toArray());
    }

    public function test_the_live_cards_follow_the_objective(): void
    {
        $this->assertSame(['spend', 'impressions', 'clicks', 'native_leads'], ReportObjectives::liveKpis(['leads']));
        $this->assertSame(['spend', 'clicks', 'purchases', 'revenue', 'roas'], ReportObjectives::liveKpis(['sales']));
        $this->assertSame(['spend', 'impressions', 'clicks', 'native_leads', 'ctr'], ReportObjectives::liveKpis(['leads', 'traffic']));
    }
}
