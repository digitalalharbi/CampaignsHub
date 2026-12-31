<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Metrics\Services\MetricsAggregator;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Reports\Services\LiveReportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use ReflectionMethod;
use Tests\Concerns\BuildsFxApplyWorld;
use Tests\TestCase;

/**
 * REPORT-BUDGET-PERIOD-SPEND-001 — Owner 2027-01-01, a yearly link: Snapchat spent 44.8K and «حالة الميزانية» said 402.71, the
 * spend of the one campaign still running. Each platform states its whole spend in the period, equal to the platform table.
 */
final class ReportBudgetPeriodSpendTest extends TestCase
{
    use BuildsFxApplyWorld;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildFxApplyWorld();
        app(ProjectContext::class)->setProjectId((string) $this->project->id);
    }

    /** @return array<string, array<string, mixed>> */
    private function rows(): array
    {
        [$from, $to] = [Carbon::parse('2026-11-01'), Carbon::parse('2026-11-30')];
        $engine = app(MetricsAggregator::class)->forProjects([(string) $this->project->id]);
        $read = new ReflectionMethod(LiveReportService::class, 'budgetRows');

        return array_column($read->invoke(app(LiveReportService::class), $engine, $from, $to, 'USD', $engine->byProvider($from, $to)), null, 'provider');
    }

    public function test_a_stopped_campaign_counts_in_the_period_spend_and_never_in_the_active_limit(): void
    {
        $account = $this->adAccount('USD', 'snapchat');
        [, $running] = $this->campaign($account, 'Running');
        $running->update(['lifetime_budget' => 439.57, 'currency' => 'USD']);
        [, $stopped] = $this->campaign($account, 'Stopped');
        $stopped->update(['lifetime_budget' => 5000, 'currency' => 'USD', 'status' => 'paused']);
        $this->moneyRow($account, $running, 402.71, '2026-11-10');
        $this->moneyRow($account, $stopped, 4400.0, '2026-11-02');

        $row = $this->rows()['snapchat'];

        $this->assertSame([4802.71, 'USD'], [$row['period_spent'], $row['period_spent_currency']]);
        $this->assertSame([439.57, 402.71, 36.86], [$row['budget'], $row['spent'], $row['remaining']]);
    }

    public function test_the_cards_add_up_to_the_reports_total_with_the_most_spend_first(): void
    {
        $snap = $this->adAccount('USD', 'snapchat');
        [, $capped] = $this->campaign($snap, 'Capped');
        $capped->update(['lifetime_budget' => 700, 'currency' => 'USD']);
        $this->moneyRow($snap, $capped, 50.0, '2026-11-10');
        $meta = $this->adAccount('USD', 'meta');
        [, $open] = $this->campaign($meta, 'No plan');
        $this->moneyRow($meta, $open, 90.0, '2026-11-10');

        $rows = $this->rows();

        $this->assertSame(['meta', 'snapchat'], array_keys($rows));
        $this->assertSame(140.0, array_sum(array_column($rows, 'period_spent')));
        $this->assertSame(0.0, $rows['meta']['budget']);
    }

    /** No platform holds a limit or a plan: there is no budget to state, so no block. */
    public function test_without_any_limit_there_is_still_no_block(): void
    {
        $meta = $this->adAccount('USD', 'meta');
        [, $open] = $this->campaign($meta, 'No plan');
        $this->moneyRow($meta, $open, 90.0, '2026-11-10');

        $this->assertSame([], array_filter($this->rows(), static fn (array $r): bool => isset($r['period_spent']) || (float) $r['budget'] > 0));
    }
}
