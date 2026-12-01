<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Support\ReportPeriod;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * REPORT-ROLLING-START-001 — Owner 2026-12-01, NASEL Riwaq «ميتا 135 ليد، وين راح الباقي»: the rolling link opened on the
 * last 30 days and the campaign's first week (from 25 October) was off the page. A rolling page opens from the start its
 * share card states; a fixed, monthly or unstarted report keeps what it had.
 */
final class ReportRollingStartTest extends TestCase
{
    /** @param  array<string, mixed>  $config */
    private function report(?string $start, ?string $end, array $config): Report
    {
        $report = new Report;
        $report->forceFill(['period_start' => $start, 'period_end' => $end, 'config' => $config]);

        return $report;
    }

    public function test_a_rolling_report_opens_from_its_own_start(): void
    {
        $today = Carbon::parse('2026-12-01', 'Asia/Riyadh');

        $this->assertSame('2026-10-25', ReportPeriod::rollingStartOfReport($this->report('2026-10-25', '2026-11-02', ['live' => true]), $today));
        $this->assertSame('2026-10-25', ReportPeriod::rollingStartOfReport($this->report('2026-10-25', null, ['period_mode' => 'rolling', 'period_kind' => 'custom']), $today));
    }

    public function test_fixed_monthly_unstarted_and_future_reports_keep_their_window(): void
    {
        $today = Carbon::parse('2026-12-01', 'Asia/Riyadh');

        $this->assertNull(ReportPeriod::rollingStartOfReport($this->report('2026-10-25', '2026-11-02', []), $today));
        $this->assertNull(ReportPeriod::rollingStartOfReport($this->report('2026-10-25', '2026-11-02', ['period_mode' => 'fixed']), $today));
        $this->assertNull(ReportPeriod::rollingStartOfReport($this->report('2026-11-01', '2026-11-30', ['live' => true, 'period_kind' => 'monthly']), $today));
        $this->assertNull(ReportPeriod::rollingStartOfReport($this->report(null, null, ['live' => true]), $today));
        $this->assertNull(ReportPeriod::rollingStartOfReport($this->report('2026-12-01', null, ['live' => true]), $today));
    }
}
