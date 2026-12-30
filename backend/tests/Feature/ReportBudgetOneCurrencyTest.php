<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Metrics\Services\MetricsAggregator;
use App\Domains\Projects\Context\ProjectContext;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\Concerns\BuildsFxApplyWorld;
use Tests\TestCase;

/**
 * REPORT-BUDGET-ONE-CURRENCY-001 — Owner 2026-12-30, a live link: a 10,000 riyal cap beside a spend of 291, which was dollars
 * printed as riyals, with the share, the bar and the remaining all missing. The spend and its limit are stated in one unit.
 * The riyal is pegged (3.75), so no rate is recorded here; the pound has none, which is the refused case.
 */
final class ReportBudgetOneCurrencyTest extends TestCase
{
    use BuildsFxApplyWorld;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildFxApplyWorld();
        app(ProjectContext::class)->setProjectId((string) $this->project->id);
    }

    /** @return array<string, mixed> */
    private function cap(): array
    {
        [$from, $to] = [Carbon::parse('2026-11-01'), Carbon::parse('2026-11-30')];

        return app(MetricsAggregator::class)->forProjects([(string) $this->project->id])
            ->platformLifetimeCaps($from, $to, Carbon::now(), 'USD')[0];
    }

    /** @return array<string, mixed> */
    private function plan(?string $unit): array
    {
        return app(MetricsAggregator::class)->forProjects([(string) $this->project->id])
            ->budgetPacingByProvider(Carbon::parse('2026-11-01'), Carbon::parse('2026-11-30'), Carbon::now(), $unit)[0];
    }

    public function test_a_riyal_limit_reads_the_spend_the_platform_billed_in_riyals(): void
    {
        $account = $this->adAccount('SAR', 'snapchat');
        [, $campaign] = $this->campaign($account, 'Sales');
        $campaign->update(['lifetime_budget' => 10000, 'currency' => 'SAR']);
        $this->moneyRow($account, $campaign, 600.53, '2026-11-09');
        $this->moneyRow($account, $campaign, 490.00, '2026-11-10');

        $row = $this->cap();

        $this->assertSame(1090.53, $row['spent']);
        $this->assertSame('SAR', $row['spent_currency']);
        $this->assertSame('SAR', $row['budget_currency']);
        $this->assertSame(8909.47, $row['remaining']);
        $this->assertSame(0.1091, $row['consumed_pct']);
    }

    /** The platform's API may bill in dollars while the cap is held in riyals: each day at that day's rate. */
    public function test_a_spend_billed_in_another_currency_is_converted_to_the_limit(): void
    {
        $account = $this->adAccount('USD', 'snapchat');
        [, $campaign] = $this->campaign($account, 'Sales');
        $campaign->update(['lifetime_budget' => 10000, 'currency' => 'SAR']);
        $this->moneyRow($account, $campaign, 290.80, '2026-11-09');

        $row = $this->cap();

        $this->assertSame(1090.5, $row['spent']);
        $this->assertSame('SAR', $row['spent_currency']);
        $this->assertSame(8909.5, $row['remaining']);
    }

    /** A campaign that names no currency is read from its ad account, never assumed. */
    public function test_a_limit_with_no_currency_of_its_own_is_in_its_accounts(): void
    {
        $account = $this->adAccount('SAR', 'snapchat');
        [, $campaign] = $this->campaign($account, 'Sales');
        $campaign->update(['lifetime_budget' => 1000]);
        $this->moneyRow($account, $campaign, 250.0, '2026-11-09');

        $this->assertSame(['SAR', 250.0, 750.0], [$this->cap()['budget_currency'], $this->cap()['spent'], $this->cap()['remaining']]);
    }

    /** No rate: the spend keeps its own unit and its own label, and nothing is computed across the two. */
    public function test_with_no_rate_the_spend_is_never_labelled_as_the_limits_currency(): void
    {
        $account = $this->adAccount('USD', 'snapchat');
        [, $campaign] = $this->campaign($account, 'Sales');
        $campaign->update(['lifetime_budget' => 10000, 'currency' => 'GBP']);
        $this->moneyRow($account, $campaign, 290.80, '2026-11-09');

        $row = $this->cap();

        $this->assertSame([290.8, 'USD', 'GBP'], [$row['spent'], $row['spent_currency'], $row['budget_currency']]);
        $this->assertNull($row['remaining']);
        $this->assertNull($row['consumed_pct']);
        $this->assertSame('currency_mismatch', $row['pacing_basis']);
    }

    /** Two accounts of one platform in two currencies: the caps are never added raw. */
    public function test_caps_in_two_currencies_are_brought_to_one_before_they_are_added(): void
    {
        foreach ([['SAR', 3750.0, 375.0], ['USD', 1000.0, 50.0]] as [$currency, $limit, $spend]) {
            $account = $this->adAccount($currency, 'snapchat');
            [, $campaign] = $this->campaign($account, 'Sales '.$currency);
            $campaign->update(['lifetime_budget' => $limit, 'currency' => $currency]);
            $this->moneyRow($account, $campaign, $spend, '2026-11-09');
        }

        $row = $this->cap();

        $this->assertSame([2000.0, 'USD', 150.0, 'USD', 1850.0], [$row['budget'], $row['budget_currency'], $row['spent'], $row['spent_currency'], $row['remaining']]);
    }

    /** A plan typed here in riyals over a dollar spend: one unit in the link, one in the saved report, untouched elsewhere. */
    public function test_a_plan_row_is_one_unit_in_the_client_reports_only(): void
    {
        $account = $this->adAccount('SAR', 'snapchat');
        [, $campaign] = $this->campaign($account, 'Sales', 3750.0);
        $this->moneyRow($account, $campaign, 937.5, '2026-11-09');

        $link = $this->plan('plan');
        $saved = $this->plan('spend');
        $stored = $this->plan(null);

        $this->assertSame([3750.0, 'SAR', 937.5, 'SAR', 2812.5, 0.25], [$link['budget'], $link['budget_currency'], $link['spent'], $link['spent_currency'], $link['remaining'], $link['consumed_pct']]);
        $this->assertSame([1000.0, 'USD', 250.0, 'USD', 750.0, 0.25], [$saved['budget'], $saved['budget_currency'], $saved['spent'], $saved['spent_currency'], $saved['remaining'], $saved['consumed_pct']]);
        $this->assertSame([3750.0, 'SAR', 250.0, 'USD', null, 'currency_mismatch'], [$stored['budget'], $stored['budget_currency'], $stored['spent'], $stored['spent_currency'], $stored['remaining'], $stored['pacing_basis']]);
    }
}
