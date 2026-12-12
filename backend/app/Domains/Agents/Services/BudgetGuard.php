<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Metrics\Fx\FxEngine;
use App\Domains\Projects\Models\Project;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * BUDGET-GUARD-001 — what a project can still safely commit, read from the approved budget and from what its campaigns are set to spend.
 *
 * `FundingBalance` says what is approved and what is left (spend already recorded). This adds the three things that reading cannot see:
 *  - a SAFETY RESERVE the owner keeps back (a share of the approved amount, `agent_limits.safety_reserve_percent`), never to be committed;
 *  - the spend ALREADY COMMITTED forward: every active campaign's daily budget (its own, or its active ad sets' where it has none), each
 *    converted to riyals through the product's one FX engine, over the days left to the budget's planned end (at least one day);
 *  - the spend NOT YET RECORDED: platforms report a day late, so the days since the last recorded day have spent about what the
 *    campaigns are set to spend and are not in `remaining` yet.
 *
 * `available` = remaining − reserve − committed − unrecorded. A raise is refused when its extra daily budget (over the same days) does not
 * fit in what is available; a project with no approved amount to measure against (credit, performance, no budget) is not judged here, and
 * a currency without a rate is never guessed — the raise is refused instead. Lowering and pausing are never held by this.
 */
final class BudgetGuard
{
    public const DEFAULT_RESERVE_PERCENT = 5.0;

    public function __construct(private readonly FundingBalance $balance, private readonly FxEngine $fx) {}

    /**
     * @return array<string, mixed>
     */
    public function reading(Project $project, ?Carbon $today = null): array
    {
        $today ??= Carbon::today('Asia/Riyadh');
        $funding = ProjectFunding::withoutGlobalScopes()->where('project_id', $project->getKey())->whereNull('voided_at')->first();
        if ($funding === null || $funding->openEnded()) {
            return ['state' => 'no_ceiling', 'reason' => $funding === null ? 'no_budget' : 'open_ended_budget'];
        }

        $balance = $this->balance->of($funding, $today);
        $remaining = $balance['remaining'] ?? null;
        if ($remaining === null) {
            return ['state' => 'no_ceiling', 'reason' => 'remaining_unknown'];
        }

        $reservePercent = $this->reservePercent($project);
        $reserve = round((float) $balance['approved'] * $reservePercent / 100, 2);

        $daily = $this->committedDaily($project, $today);
        $end = isset($balance['period_end']) && $balance['period_end'] !== null ? Carbon::parse((string) $balance['period_end']) : null;
        $days = $end === null ? 1 : max(1, (int) $today->diffInDays($end, false) + 1);

        $lastDay = isset($balance['last_spend_day']) && $balance['last_spend_day'] !== null ? Carbon::parse((string) $balance['last_spend_day']) : null;
        // The days after the last recorded one (today included) have spent and are not in `remaining`; at least yesterday's is late.
        $unrecordedDays = $lastDay === null ? 1 : max(1, (int) $lastDay->diffInDays($today, false));

        $committed = round($daily['sar'] * $days, 2);
        $unrecorded = round($daily['sar'] * $unrecordedDays, 2);
        $available = round((float) $remaining - $reserve - $committed - $unrecorded, 2);

        return [
            'state' => $daily['unconverted'] > 0 ? 'currency_unreadable' : ($available < 0 ? 'over' : 'ok'),
            'currency' => 'SAR',
            'approved' => $balance['approved'], 'remaining' => (float) $remaining,
            'safety_reserve_percent' => $reservePercent, 'safety_reserve' => $reserve,
            'committed_daily' => $daily['sar'], 'days_counted' => $days, 'committed' => $committed,
            'unrecorded_days' => $unrecordedDays, 'unrecorded' => $unrecorded,
            'available' => $available,
            'campaigns_without_rate' => $daily['unconverted'],
        ];
    }

    /**
     * Whether a raise of a daily budget by $deltaDaily (in $currency) fits. Null = it fits or there is nothing to measure against.
     *
     * @return list<string>
     */
    public function violationsForDailyRaise(Project $project, float $deltaDaily, string $currency): array
    {
        $reading = $this->reading($project);
        if (($reading['state'] ?? null) === 'no_ceiling') {
            return [];
        }
        if (($reading['state'] ?? null) === 'currency_unreadable') {
            return ['budget_guard_currency_unreadable'];
        }
        $extra = $this->toSar($deltaDaily, $currency);
        if ($extra === null) {
            return ['budget_guard_currency_unreadable'];
        }

        return $extra * (int) $reading['days_counted'] > (float) $reading['available'] + 1e-9 ? ['above_budget_headroom'] : [];
    }

    /**
     * Whether a raise of a lifetime cap by $delta (in $currency) fits in what is available after what is already committed.
     *
     * @return list<string>
     */
    public function violationsForLifetimeRaise(Project $project, float $delta, string $currency): array
    {
        $reading = $this->reading($project);
        if (($reading['state'] ?? null) === 'no_ceiling') {
            return [];
        }
        if (($reading['state'] ?? null) === 'currency_unreadable') {
            return ['budget_guard_currency_unreadable'];
        }
        $extra = $this->toSar($delta, $currency);
        if ($extra === null) {
            return ['budget_guard_currency_unreadable'];
        }

        return $extra > (float) $reading['available'] + 1e-9 ? ['above_budget_headroom'] : [];
    }

    /**
     * Whether what is left, after the spend not yet recorded, no longer covers one more day of what the campaigns are set to spend.
     * The reserve is NOT counted here: it is kept back from new commitments, it is not a reason to stop what already runs.
     *
     * @param  array<string, mixed>  $reading
     */
    public function cannotCoverAnotherDay(array $reading): bool
    {
        if (! isset($reading['remaining'], $reading['committed_daily'], $reading['unrecorded'])) {
            return false;
        }
        if ((float) $reading['committed_daily'] <= 0) {
            return false;
        }

        return (float) $reading['remaining'] - (float) $reading['unrecorded'] < (float) $reading['committed_daily'] - 1e-9;
    }

    /** A resume is refused while the budget cannot cover another day (a stopped campaign is never restarted into an empty budget). */
    public function blocksResume(Project $project): bool
    {
        $reading = $this->reading($project);
        if (in_array($reading['state'] ?? null, ['no_ceiling'], true)) {
            return false;
        }

        return (float) $reading['remaining'] - (float) $reading['unrecorded'] <= 0.0;
    }

    public function reservePercent(Project $project): float
    {
        $own = ((array) (((array) $project->meta)['agent_limits'] ?? []))['safety_reserve_percent'] ?? null;
        $base = config('agents.limits.safety_reserve_percent', self::DEFAULT_RESERVE_PERCENT);
        $value = is_numeric($own) ? (float) $own : (is_numeric($base) ? (float) $base : self::DEFAULT_RESERVE_PERCENT);

        return max(0.0, min(50.0, $value));
    }

    /** The daily budgets of every active campaign, in riyals. @return array{sar: float, unconverted: int} */
    private function committedDaily(Project $project, Carbon $today): array
    {
        $sar = 0.0;
        $unconverted = 0;
        $campaigns = ExternalCampaign::withoutGlobalScopes()->where('project_id', $project->getKey())->where('status', 'active')->get(['id', 'daily_budget', 'currency']);
        foreach ($campaigns as $campaign) {
            if ($campaign->daily_budget !== null) {
                $own = $this->toSar((float) $campaign->daily_budget, (string) ($campaign->currency ?? 'SAR'), $today);
                $own === null ? $unconverted++ : $sar += $own;

                continue;
            }
            // A campaign with no budget of its own spends what its active ad sets are set to.
            foreach (ExternalAdSet::withoutGlobalScopes()->where('external_campaign_id', $campaign->id)->where('status', 'active')->whereNotNull('daily_budget')->get(['daily_budget', 'currency']) as $set) {
                $value = $this->toSar((float) $set->daily_budget, (string) ($set->currency ?? $campaign->currency ?? 'SAR'), $today);
                $value === null ? $unconverted++ : $sar += $value;
            }
        }

        return ['sar' => round($sar, 2), 'unconverted' => $unconverted];
    }

    private function toSar(float $amount, string $currency, ?Carbon $date = null): ?float
    {
        $currency = strtoupper(trim($currency)) ?: 'SAR';
        if ($currency === 'SAR') {
            return $amount;
        }
        try {
            $c = $this->fx->convert($amount, $currency, 'SAR', ($date ?? Carbon::today('Asia/Riyadh'))->toDateString());
        } catch (Throwable) {
            return null;
        }

        return $c->withheld || $c->converted === null ? null : (float) $c->converted;
    }
}
