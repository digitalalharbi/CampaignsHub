<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Agents\Services\RebalancePlanner;
use PHPUnit\Framework\TestCase;

/**
 * REBALANCE-011 — where budget should move, from what each platform bought inside one objective. Pure arithmetic over the rows
 * `listCampaigns` returns: the raises never exceed what the cuts free, only mature active campaigns take part, and platforms are
 * never compared across objectives.
 */
final class RebalancePlannerTest extends TestCase
{
    /**
     * @param  array<string, mixed>  $over
     * @return array<string, mixed>
     */
    private function campaign(string $id, string $provider, float $spend, float $conversions, float $budget, array $over = []): array
    {
        return $over + [
            'campaign_id' => $id, 'campaign_name' => $id, 'provider' => $provider, 'status' => 'active', 'objective' => 'sales',
            'spend' => $spend, 'previous_spend' => $spend, 'conversions' => $conversions,
            'on_platform' => [['provider' => $provider, 'external_account_id' => 'acc-'.$provider, 'target_external_id' => 'ext-'.$id, 'daily_budget' => $budget]],
        ];
    }

    public function test_the_costlier_platform_is_cut_and_the_cheaper_one_raised_by_no_more_than_was_freed(): void
    {
        $plan = RebalancePlanner::compute([
            $this->campaign('m1', 'meta', 100, 10, 50),     // 10 per order
            $this->campaign('t1', 'tiktok', 100, 4, 40),    // 25 per order
        ], 'USD', 20);

        $this->assertSame('ok', $plan['status']);
        $this->assertCount(1, $plan['cuts']);
        $this->assertSame(32.0, $plan['cuts'][0]['to']);
        $this->assertSame('tiktok', $plan['cuts'][0]['provider']);
        $this->assertCount(1, $plan['raises']);
        $this->assertSame(58.0, $plan['raises'][0]['to']);
        $this->assertSame(8.0, $plan['freed']);
        $this->assertLessThanOrEqual($plan['freed'], $plan['raised']);
        $this->assertLessThanOrEqual(0.0, $plan['net_daily_change']);
    }

    public function test_several_targets_share_what_was_freed_and_never_exceed_it(): void
    {
        $plan = RebalancePlanner::compute([
            $this->campaign('m1', 'meta', 60, 6, 70),
            $this->campaign('m2', 'meta', 40, 4, 70),
            $this->campaign('t1', 'tiktok', 100, 2, 33.33),
        ], 'USD', 20);

        $this->assertSame('ok', $plan['status']);
        $this->assertCount(2, $plan['raises']);
        $this->assertLessThanOrEqual($plan['freed'], round(array_sum(array_column($plan['raises'], 'delta')), 2));
        foreach ($plan['raises'] as $raise) {
            $this->assertLessThanOrEqual(round($raise['from'] * 0.2, 2), $raise['delta'], 'a raise is at most the shift percent of its own budget');
        }
    }

    public function test_a_platform_that_spent_and_bought_nothing_is_cut(): void
    {
        $plan = RebalancePlanner::compute([
            $this->campaign('m1', 'meta', 100, 10, 50),
            $this->campaign('t1', 'tiktok', 100, 0, 40),
        ], 'USD', 20);

        $this->assertSame('ok', $plan['status']);
        $this->assertSame('tiktok', $plan['cuts'][0]['provider']);
    }

    public function test_a_stopped_a_new_and_an_unclassified_campaign_never_take_part(): void
    {
        $plan = RebalancePlanner::compute([
            $this->campaign('m1', 'meta', 100, 10, 50),
            $this->campaign('t1', 'tiktok', 100, 2, 40, ['status' => 'paused']),
            $this->campaign('t2', 'tiktok', 100, 2, 40, ['previous_spend' => 0]),
            $this->campaign('t3', 'tiktok', 100, 2, 40, ['objective' => 'other']),
            $this->campaign('t4', 'tiktok', 100, 2, 40, ['on_platform' => []]),
        ], 'USD', 20);

        $this->assertSame('empty', $plan['status']);
        $this->assertSame([], $plan['cuts']);
        $this->assertSame([], $plan['raises']);
    }

    public function test_platforms_are_never_compared_across_objectives(): void
    {
        $plan = RebalancePlanner::compute([
            $this->campaign('m1', 'meta', 100, 10, 50),                                                   // sales on meta
            $this->campaign('t1', 'tiktok', 100, 0, 40, ['objective' => 'awareness', 'impressions' => 9000]), // awareness on tiktok
        ], 'USD', 20);

        $this->assertSame('empty', $plan['status']);
        $this->assertArrayHasKey('sales', $plan['skipped']);
        $this->assertArrayHasKey('awareness', $plan['skipped']);
    }

    public function test_nobody_is_raised_without_a_credible_winner(): void
    {
        $plan = RebalancePlanner::compute([
            $this->campaign('m1', 'meta', 100, 3, 50),
            $this->campaign('t1', 'tiktok', 100, 1, 40),
        ], 'USD', 20);

        $this->assertSame('empty', $plan['status']);
        $this->assertSame('no_platform_with_enough_results', $plan['skipped']['sales']);
    }

    public function test_a_platform_close_to_the_best_is_left_alone(): void
    {
        $plan = RebalancePlanner::compute([
            $this->campaign('m1', 'meta', 100, 10, 50),     // 10
            $this->campaign('t1', 'tiktok', 100, 9, 40),    // 11.1: under 25% worse
        ], 'USD', 20);

        $this->assertSame('empty', $plan['status']);
        $this->assertSame('no_platform_clearly_worse_than_the_best', $plan['skipped']['sales']);
    }

    public function test_a_cut_never_takes_a_budget_below_one_and_the_shift_is_capped(): void
    {
        $plan = RebalancePlanner::compute([
            $this->campaign('m1', 'meta', 100, 10, 50),
            $this->campaign('t1', 'tiktok', 100, 0, 1.2),
        ], 'USD', 90);

        $this->assertSame(50.0, $plan['shift_percent']);
        $this->assertGreaterThanOrEqual(1.0, $plan['cuts'][0]['to'] ?? 1.0);
    }

    /** REBALANCE-012 — a cut is rounded up to the cent, so putting it back never needs a raise bigger than the raise limit. */
    public function test_a_cut_can_always_be_put_back_within_the_raise_limit(): void
    {
        $shift = 20 / 120 * 100;   // the largest cut a 20% raise limit can undo
        $plan = RebalancePlanner::compute([
            $this->campaign('m1', 'meta', 100, 10, 50),
            $this->campaign('t1', 'tiktok', 100, 2, 100),
            $this->campaign('t2', 'tiktok', 100, 2, 37.77),
        ], 'USD', $shift);

        $this->assertNotSame([], $plan['cuts']);
        foreach ($plan['cuts'] as $cut) {
            $this->assertLessThanOrEqual(20.0 + 1e-6, ($cut['from'] / $cut['to'] - 1) * 100, $cut['from'].' → '.$cut['to']);
        }
    }

    public function test_the_fingerprint_follows_the_budgets_and_nothing_else(): void
    {
        $rows = [$this->campaign('m1', 'meta', 100, 10, 50), $this->campaign('t1', 'tiktok', 100, 4, 40)];
        $a = RebalancePlanner::compute($rows, 'USD', 20);
        $b = RebalancePlanner::compute($rows, 'USD', 20);
        $c = RebalancePlanner::compute([$this->campaign('m1', 'meta', 100, 10, 50), $this->campaign('t1', 'tiktok', 100, 4, 44)], 'USD', 20);

        $this->assertSame($a['plan_hash'], $b['plan_hash']);
        $this->assertNotSame($a['plan_hash'], $c['plan_hash']);
    }
}
