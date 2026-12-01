<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Support\ReportPeriod;
use Carbon\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * SHARE-CARD-ROLLING-001, superseded in its label by SHARE-CARD-START-DATE-001 (Owner 2026-12-01):
 * a rolling link's card states its start date and that it moves — «1 ديسمبر 2026 – يتحدث عند كل فتح» —
 * never an end date the link has already moved past. A fixed link states both dates.
 */
final class ShareCardRollingPeriodTest extends TestCase
{
    public function test_a_fixed_link_states_its_dates(): void
    {
        $this->assertSame('4 نوفمبر – 17 نوفمبر 2026', ReportPeriod::cardLabel('fixed', null, '2026-11-04', '2026-11-17', 'ar'));
    }

    public function test_a_rolling_link_states_its_start_and_that_it_moves(): void
    {
        $today = Carbon::parse('2026-12-01');

        $this->assertSame('19 أكتوبر 2026 – يتحدث عند كل فتح', ReportPeriod::cardLabel('rolling', null, '2026-10-19', '2026-11-17', 'ar', $today));
        $this->assertSame('11 نوفمبر 2026 – يتحدث عند كل فتح', ReportPeriod::cardLabel('rolling', 'custom', '2026-11-11', '2026-11-17', 'ar', $today));
        $this->assertSame('November 11, 2026 – updates on every open', ReportPeriod::cardLabel('rolling', null, '2026-11-11', '2026-11-17', 'en', $today));
    }

    public function test_a_monthly_or_unstarted_rolling_link_starts_on_the_first_of_the_month(): void
    {
        $today = Carbon::parse('2026-12-01');

        $this->assertSame('1 ديسمبر 2026 – يتحدث عند كل فتح', ReportPeriod::cardLabel('rolling', 'monthly', '2026-11-01', '2026-11-30', 'ar', $today));
        $this->assertSame('1 ديسمبر 2026 – يتحدث عند كل فتح', ReportPeriod::cardLabel('rolling', null, null, null, 'ar', $today));
    }

    public function test_a_rolling_label_never_carries_an_end_date(): void
    {
        $label = (string) ReportPeriod::cardLabel('rolling', 'weekly', '2026-11-10', '2026-11-16', 'ar', Carbon::parse('2026-12-01'));

        $this->assertStringNotContainsString('16', $label);
    }
}
