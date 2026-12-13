<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Agents\Support\ProposalRules;
use App\Domains\Campaigns\Enums\ObjectiveFamily;
use App\Domains\Campaigns\Support\ObjectiveResult;
use App\Domains\Projects\Models\Project;

/**
 * REBALANCE-011 — where a project's daily budget should move, read from what each platform bought. Reading only.
 *
 * - Platforms are compared INSIDE one objective family, on that family's own result (orders for sales, leads for leads, visits for
 *   traffic…), never on ROAS alone and never across families: money bought for sales never moves to an awareness campaign, so each
 *   family conserves its own total and so does the project.
 * - Only campaigns that are active, delivered in the window AND already spent in the window before it (so not still learning)
 *   take part. A stopped or ended campaign is never a source and never a target.
 * - A platform is cut only when it cost at least `MIN_GAP` times the best platform's cost per result, or spent and bought nothing,
 *   and only when it spent at least `MIN_SPEND`. The best platform must have bought at least `MIN_RESULTS`, or nobody is raised.
 * - Each cut is `shift_percent` of that campaign's own daily budget. The raises add up to NO MORE than the cuts free (rounded down),
 *   each raise at most `shift_percent` of its own budget; what cannot be placed is simply not spent.
 * - The figures are one currency or there is no plan: a window that mixes currencies answers «currency_not_single».
 *
 * Not final only so a test can stand in for the data it reads; nothing extends it in the product.
 */
class RebalancePlanner
{
    public const MIN_SPEND = 20.0;

    public const MIN_RESULTS = 5.0;

    public const MIN_GAP = 1.25;

    public const MAX_SHIFT = 50.0;

    public function __construct(private readonly AgentReadTools $reads) {}

    /** @return array<string, mixed> */
    public function plan(Project $project, int $days = 7, float $shiftPercent = 20.0): array
    {
        // REBALANCE-012 — a cut must be restorable: putting a budget cut by s back is a raise of s/(1-s), and a raise may not pass the
        // project's own limit. So s is held to cap/(100+cap), and a project that allows no raise cannot be rebalanced at all.
        $cap = app(ProposalRules::class)->limitsFor($project)['max_increase_percent'];
        if ($cap <= 0) {
            return self::refused('increase_limit_is_zero');
        }
        $shiftPercent = min($shiftPercent, $cap / (100 + $cap) * 100);
        $listing = $this->reads->listCampaigns($project, $days, withTotals: false);
        $currency = $listing['currency'] ?? null;
        if (! is_string($currency) || $currency === '') {
            return self::refused('currency_not_single') + ['window' => $listing['window'] ?? null];
        }

        // BUDGET-GUARD-001 — the plan never raises the project's daily total (the raises are held to what the cuts free), so it cannot
        // spend past the approved budget by itself; the reading says what that budget can carry now, so a plan over an exhausted budget
        // is seen as such before it starts, and each raise is still judged by the guard when it is asked for.
        return self::compute((array) ($listing['campaigns'] ?? []), $currency, $shiftPercent)
            + ['window' => $listing['window'] ?? null, 'budget_guard' => app(BudgetGuard::class)->reading($project)];
    }

    /**
     * @param  list<array<string, mixed>>  $campaigns  rows as `AgentReadTools::listCampaigns` returns them
     * @return array<string, mixed>
     */
    public static function compute(array $campaigns, string $currency, float $shiftPercent): array
    {
        $shift = max(1.0, min($shiftPercent, self::MAX_SHIFT)) / 100;
        $byFamily = [];
        foreach ($campaigns as $c) {
            $family = ObjectiveResult::familyOf(isset($c['objective']) ? (string) $c['objective'] : null);
            $row = self::eligible($c, $family);
            if ($row !== null) {
                $byFamily[$family->value][] = $row;
            }
        }

        $cuts = [];
        $raises = [];
        $skipped = [];
        $families = [];
        foreach ($byFamily as $family => $rows) {
            $out = self::family((string) $family, $rows, $shift);
            if (isset($out['skipped'])) {
                $skipped[$family] = $out['skipped'];

                continue;
            }
            $cuts = [...$cuts, ...$out['cuts']];
            $raises = [...$raises, ...$out['raises']];
            $families[$family] = $out['summary'];
        }

        $freed = round(array_sum(array_column($cuts, 'delta')), 2);
        $raised = round(array_sum(array_column($raises, 'delta')), 2);

        return [
            'status' => $cuts === [] || $raises === [] ? 'empty' : 'ok',
            'currency' => $currency,
            'shift_percent' => round($shift * 100, 2),
            'cuts' => $cuts,
            'raises' => $raises,
            'freed' => $freed,
            'raised' => $raised,
            // Conservation, stated: the raises never exceed what the cuts free, so the project's daily total cannot rise.
            'net_daily_change' => round($raised - $freed, 2),
            'families' => $families,
            'skipped' => $skipped,
            'plan_hash' => self::hash($cuts, $raises),
        ];
    }

    /** @param  list<array<string, mixed>>  $cuts @param  list<array<string, mixed>>  $raises */
    public static function hash(array $cuts, array $raises): string
    {
        $canon = static fn (array $items): array => array_map(static fn (array $i): array => [
            'provider' => $i['provider'], 'account' => $i['external_account_id'], 'target' => $i['target_external_id'], 'from' => $i['from'], 'to' => $i['to'],
        ], $items);

        return hash('sha256', (string) json_encode(['cuts' => $canon($cuts), 'raises' => $canon($raises)], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }

    /** @return array<string, mixed> */
    public static function refused(string $reason): array
    {
        return ['status' => 'refused', 'reason' => $reason, 'cuts' => [], 'raises' => [], 'freed' => 0.0, 'raised' => 0.0, 'net_daily_change' => 0.0, 'families' => [], 'skipped' => [], 'plan_hash' => self::hash([], [])];
    }

    /**
     * One campaign as the planner reads it, or null when it must not take part.
     *
     * @param  array<string, mixed>  $c
     * @return array<string, mixed>|null
     */
    private static function eligible(array $c, ObjectiveFamily $family): ?array
    {
        if ($family === ObjectiveFamily::Unknown || ($c['status'] ?? null) !== 'active') {
            return null;
        }
        $spend = is_numeric($c['spend'] ?? null) ? (float) $c['spend'] : 0.0;
        if ($spend <= 0 || (float) ($c['previous_spend'] ?? 0) <= 0) {
            return null;
        }
        $provider = (string) ($c['provider'] ?? '');
        $on = null;
        foreach ((array) ($c['on_platform'] ?? []) as $p) {
            // DELIVERY-ELIGIBILITY-001 — a campaign that cannot deliver (date passed, cap used up) neither gives nor receives budget.
            if (is_array($p) && ($p['deliverable'] ?? null) === 'no') {
                continue;
            }
            if (is_array($p) && ($p['provider'] ?? null) === $provider && is_numeric($p['daily_budget'] ?? null) && (float) $p['daily_budget'] > 0) {
                $on = $p;
                break;
            }
        }
        if ($on === null) {
            return null;
        }
        $r = ObjectiveResult::resolve($family, $c + ['spend' => $spend]);
        if ($r['result'] === null) {
            return null;
        }

        return [
            'campaign_id' => (string) ($c['campaign_id'] ?? ''), 'name' => (string) ($c['campaign_name'] ?? ''), 'provider' => $provider,
            'external_account_id' => (string) $on['external_account_id'], 'target_external_id' => (string) $on['target_external_id'],
            'budget' => (float) $on['daily_budget'], 'spend' => $spend, 'result' => (float) $r['result'], 'result_key' => $r['result_key'],
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    private static function family(string $family, array $rows, float $shift): array
    {
        // One unit or no comparison: landing page views on one campaign and clicks on another are not the same result.
        if (count(array_unique(array_column($rows, 'result_key'))) > 1) {
            return ['skipped' => 'mixed_result_units'];
        }
        $stats = [];
        foreach ($rows as $r) {
            $p = (string) $r['provider'];
            $stats[$p] = ['spend' => ($stats[$p]['spend'] ?? 0.0) + $r['spend'], 'result' => ($stats[$p]['result'] ?? 0.0) + $r['result']];
        }
        $stats = array_filter($stats, static fn (array $s): bool => $s['spend'] >= self::MIN_SPEND);
        if (count($stats) < 2) {
            return ['skipped' => 'fewer_than_two_platforms_with_enough_spend'];
        }
        foreach ($stats as $p => $s) {
            $stats[$p]['cost_per_result'] = $s['result'] > 0 ? $s['spend'] / $s['result'] : null;
        }

        $best = null;
        foreach ($stats as $p => $s) {
            if ($s['result'] >= self::MIN_RESULTS && ($best === null || $s['cost_per_result'] < $stats[$best]['cost_per_result'])) {
                $best = $p;
            }
        }
        if ($best === null) {
            return ['skipped' => 'no_platform_with_enough_results'];
        }
        $bestCost = (float) $stats[$best]['cost_per_result'];
        $weak = array_keys(array_filter($stats, static fn (array $s, string $p): bool => $p !== $best && ($s['cost_per_result'] === null || $s['cost_per_result'] >= $bestCost * self::MIN_GAP), ARRAY_FILTER_USE_BOTH));
        if ($weak === []) {
            return ['skipped' => 'no_platform_clearly_worse_than_the_best'];
        }

        $cuts = [];
        foreach ($rows as $r) {
            if (! in_array($r['provider'], $weak, true)) {
                continue;
            }
            // Rounded UP to the cent: the cut is never more than the shift, so putting it back is never more than the raise limit.
            $to = max(1.0, ceil(round($r['budget'] * (1 - $shift) * 100, 6)) / 100);
            if ($r['budget'] - $to < 0.01) {
                continue;
            }
            $cuts[] = self::item('cut', $family, $r, $to, $stats[$r['provider']]['cost_per_result'], $bestCost, $best);
        }
        $freed = round(array_sum(array_column($cuts, 'delta')), 2);

        $targets = array_values(array_filter($rows, static fn (array $r): bool => $r['provider'] === $best && $r['result'] > 0));
        $weights = array_sum(array_column($targets, 'result'));
        $raises = [];
        if ($freed > 0 && $weights > 0) {
            foreach ($targets as $r) {
                $room = round($r['budget'] * $shift, 2);
                // Rounded DOWN to the cent: the raises can only ever add up to less than what was freed.
                $add = min($room, floor($freed * ($r['result'] / $weights) * 100) / 100);
                if ($add < 0.01) {
                    continue;
                }
                $raises[] = self::item('raise', $family, $r, round($r['budget'] + $add, 2), $bestCost, $bestCost, $best);
            }
        }
        if ($cuts === [] || $raises === []) {
            return ['skipped' => 'nothing_to_move'];
        }

        return [
            'cuts' => $cuts, 'raises' => $raises,
            'summary' => ['best_platform' => $best, 'weak_platforms' => $weak, 'cost_per_result' => array_map(static fn (array $s): ?float => $s['cost_per_result'] === null ? null : round($s['cost_per_result'], 2), $stats)],
        ];
    }

    /**
     * @param  array<string, mixed>  $r
     * @return array<string, mixed>
     */
    private static function item(string $phase, string $family, array $r, float $to, ?float $platformCost, float $bestCost, string $best): array
    {
        return [
            'phase' => $phase, 'family' => $family, 'provider' => $r['provider'], 'external_account_id' => $r['external_account_id'],
            'target_external_id' => $r['target_external_id'], 'campaign_id' => $r['campaign_id'], 'campaign_name' => $r['name'],
            'from' => round($r['budget'], 2), 'to' => $to, 'delta' => round(abs($to - $r['budget']), 2),
            'reason' => $phase === 'cut'
                ? sprintf('%s costs %s per result against %s on %s (%s result)', $r['provider'], $platformCost === null ? 'no result' : number_format($platformCost, 2), number_format($bestCost, 2), $best, $family)
                : sprintf('%s is the cheapest per result (%s) in %s', $r['provider'], number_format($bestCost, 2), $family),
        ];
    }
}
