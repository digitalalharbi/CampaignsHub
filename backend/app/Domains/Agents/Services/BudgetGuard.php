<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Campaigns\Management\Eligibility\DeliveryEligibility;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Metrics\Fx\FxEngine;
use App\Domains\Projects\Models\Project;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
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
 * `available` = remaining − reserve − committed − unrecorded. Every day is counted ONCE: today (and the days to the planned end) sit in
 * `committed`; `unrecorded` is only the days strictly BEFORE today that the books do not hold yet. Only campaigns that can deliver in a
 * window count in it — an ended or not-yet-started campaign reserves nothing for the days it is not running (BUDGET-GUARD-002).
 * BUDGET-GUARD-003 — a campaign's exposure is bounded by what it can still spend, not only by its daily budget: a campaign the delivery
 * check says cannot deliver (ended, exhausted, inactive account) reserves nothing, and one with a money cap (a lifetime budget on it or on
 * all its ad sets) reserves at most the room that cap has left. A capped campaign can never spend past its cap, so it is not a reason to
 * stop the others.
 * A raise is refused when its extra daily budget (over the same days) does not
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

        $todayDay = $today->copy()->setTimezone('Asia/Riyadh')->startOfDay();
        $end = ! empty($balance['period_end']) ? $this->riyadhDay((string) $balance['period_end']) : null;
        // The horizon is the planned end, and never earlier than today (a budget past its end still spends today).
        $horizon = ($end === null || $end->lt($todayDay)) ? $todayDay : $end;
        $days = (int) $todayDay->diffInDays($horizon) + 1;
        $daily = $this->committedDaily($project, $todayDay, $horizon);

        $lastDay = ! empty($balance['last_spend_day']) ? $this->riyadhDay((string) $balance['last_spend_day']) : null;
        // BUDGET-GUARD-002 — `remaining` already holds every day up to the last recorded one, and today sits in `committed`; what the books
        // do not hold is the days strictly between the two. A stale sync makes that gap longer, so it makes the reading more careful, never
        // less. With no recorded day at all, one day is assumed late (yesterday).
        $unrecordedDays = $lastDay === null ? 1 : max(0, (int) $lastDay->diffInDays($todayDay, false) - 1);

        $committed = $daily['window_sar'];
        $unrecorded = round($daily['sar'] * $unrecordedDays, 2);
        $available = round((float) $remaining - $reserve - $committed - $unrecorded, 2);

        return [
            'state' => $daily['unconverted'] > 0 ? 'currency_unreadable' : ($available < 0 ? 'over' : 'ok'),
            'currency' => 'SAR',
            'approved' => $balance['approved'], 'remaining' => (float) $remaining,
            'safety_reserve_percent' => $reservePercent, 'safety_reserve' => $reserve,
            'committed_daily' => $daily['sar'], 'days_counted' => $days, 'committed' => $committed,
            'unrecorded_days' => $unrecordedDays, 'unrecorded' => $unrecorded,
            'last_spend_day' => $lastDay?->toDateString(),
            'available' => $available,
            'campaigns_without_rate' => $daily['unconverted'],
            'campaigns_not_delivering' => $daily['excluded'],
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
     * Whether what is left, after the days the books do not hold, no longer covers today AND one more day of what the campaigns that deliver
     * today are set to spend. The reserve is NOT counted here: it is kept back from new commitments, it is not a reason to stop what already runs.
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

        return (float) $reading['remaining'] - (float) $reading['unrecorded'] < 2 * (float) $reading['committed_daily'] - 1e-9;
    }

    /** A resume is refused while the budget cannot cover today (a stopped campaign is never restarted into an empty budget). */
    public function blocksResume(Project $project): bool
    {
        $reading = $this->reading($project);
        if (in_array($reading['state'] ?? null, ['no_ceiling'], true)) {
            return false;
        }

        return (float) $reading['remaining'] - (float) $reading['unrecorded'] - (float) ($reading['committed_daily'] ?? 0.0) <= 0.0;
    }

    /**
     * The active campaigns that can deliver today: status active AND today inside their own schedule. An ended campaign that a platform
     * still reads as «active», or one that starts later, is not asked to pause and does not hold budget for today.
     *
     * @return Collection<int, ExternalCampaign>
     */
    public function deliveringToday(Project $project, ?Carbon $today = null): Collection
    {
        $day = ($today ?? Carbon::today('Asia/Riyadh'))->copy()->setTimezone('Asia/Riyadh')->startOfDay();

        $active = $this->activeCampaigns($project);
        $answers = $this->eligibility($active);

        return $active->filter(fn (ExternalCampaign $c): bool => ! $this->blocked($answers[(string) $c->id] ?? null) && $this->overlapDays($c->starts_at, $c->ends_at, $day, $day) > 0)->values();
    }

    /**
     * The delivery check's answer for each active campaign (keyed by campaign id). A campaign it says cannot deliver (an ended schedule, an
     * exhausted cap, an inactive account) holds no budget; one it cannot judge («unknown») is kept — an unknown is never read as safe.
     *
     * @param  Collection<int, ExternalCampaign>  $campaigns
     * @return array<string, array<string, mixed>>
     */
    private function eligibility(Collection $campaigns): array
    {
        if ($campaigns->isEmpty()) {
            return [];
        }
        try {
            return app(DeliveryEligibility::class)->forCampaigns($campaigns->pluck('id')->map(static fn ($id): string => (string) $id)->all());
        } catch (Throwable) {
            return [];
        }
    }

    /**
     * Whether the delivery check names a blocker no change of budget can lift (an ended schedule, a used-up cap, an inactive account).
     * A campaign that simply starts later is not blocked: its days still count from its start, as before.
     *
     * @param  array<string, mixed>|null  $answer
     */
    private function blocked(?array $answer): bool
    {
        return $answer !== null && DeliveryEligibility::hardBlockers($answer) !== [];
    }

    /**
     * What a campaign can still add before its own money cap (a lifetime budget or a spending limit) stops it, in riyals; null where nothing
     * money-shaped bounds it or the cap cannot be converted (a cap we cannot convert is not a number we can add).
     *
     * @param  array<string, mixed>|null  $answer
     */
    private function capRoomSar(?array $answer, ExternalCampaign $campaign, Carbon $today): ?float
    {
        $left = $answer['room']['remaining'] ?? null;
        if ($left === null || ! is_numeric($left)) {
            return null;
        }
        $sar = $this->toSar(max(0.0, (float) $left), (string) (($answer['limits']['currency'] ?? null) ?: ($campaign->currency ?? 'SAR')), $today);

        return $sar === null ? null : max(0.0, $sar);
    }

    /**
     * The pause request of the proactive stop is only carried out while its reason still holds, read again at the moment of approval:
     * the budget still cannot cover another day AND that campaign still delivers today.
     */
    public function confirmsPause(Project $project, string $targetType, string $externalId): bool
    {
        if ($targetType !== 'campaign') {
            return true;
        }
        $reading = $this->reading($project);
        if (! $this->cannotCoverAnotherDay($reading)) {
            return false;
        }

        return $this->deliveringToday($project)->contains(fn (ExternalCampaign $c): bool => (string) $c->external_id === $externalId);
    }

    /**
     * A FIRST lifetime cap on an object that has none. Where the object's own daily budget is known, its worst case is already bounded by
     * that budget over the days left, and a cap can only lower it — so it adds no exposure and is never held for headroom. Where the daily
     * budget is not known, the exposure cannot be shown to shrink, so the cap is judged at its face value as before (an unknown is not zero).
     * The owner's ceilings (`SpendCaps`) and the platform's own refusal below what is already spent stay as they were.
     *
     * @return list<string>
     */
    public function violationsForFirstLifetimeCap(Project $project, ExternalCampaign|ExternalAdSet $row, float $cap, string $currency): array
    {
        if ($this->dailyExposureKnown($row)) {
            return [];
        }

        return $this->violationsForLifetimeRaise($project, $cap, $currency);
    }

    private function dailyExposureKnown(ExternalCampaign|ExternalAdSet $row): bool
    {
        if ($row->daily_budget !== null && (float) $row->daily_budget > 0) {
            return true;
        }
        if ($row instanceof ExternalAdSet) {
            return false;
        }

        return ExternalAdSet::withoutGlobalScopes()->where('external_campaign_id', $row->id)->where('status', 'active')->where('daily_budget', '>', 0)->exists();
    }

    public function reservePercent(Project $project): float
    {
        $own = ((array) (((array) $project->meta)['agent_limits'] ?? []))['safety_reserve_percent'] ?? null;
        $base = config('agents.limits.safety_reserve_percent', self::DEFAULT_RESERVE_PERCENT);
        $value = is_numeric($own) ? (float) $own : (is_numeric($base) ? (float) $base : self::DEFAULT_RESERVE_PERCENT);

        return max(0.0, min(50.0, $value));
    }

    /** @return Collection<int, ExternalCampaign> */
    private function activeCampaigns(Project $project): Collection
    {
        return ExternalCampaign::withoutGlobalScopes()->where('project_id', $project->getKey())->where('status', 'active')->get();
    }

    /**
     * The daily budgets of the active campaigns, in riyals, each over the days it can really run:
     *  - `sar`: what is set to spend TODAY (campaigns whose schedule includes today);
     *  - `window_sar`: the same, each campaign's daily over the days it is scheduled between today and the horizon (a campaign that
     *    starts later counts only from its start, one that ends earlier only to its end);
     *  - `excluded`: campaigns with a daily budget that have no scheduled day in the window at all.
     *
     * @return array{sar: float, window_sar: float, unconverted: int, excluded: int}
     */
    private function committedDaily(Project $project, Carbon $today, Carbon $horizon): array
    {
        $todaySar = 0.0;
        $windowSar = 0.0;
        $unconverted = 0;
        $excluded = 0;
        $active = $this->activeCampaigns($project);
        $answers = $this->eligibility($active);
        foreach ($active as $campaign) {
            if ($this->blocked($answers[(string) $campaign->id] ?? null)) {
                $excluded++;

                continue;
            }
            $campaignToday = 0.0;
            $campaignWindow = 0.0;
            $items = [];
            if ($campaign->daily_budget !== null) {
                $items[] = [(float) $campaign->daily_budget, (string) ($campaign->currency ?? 'SAR'), $campaign->starts_at, $campaign->ends_at];
            } else {
                // A campaign with no budget of its own spends what its active ad sets are set to, inside both schedules.
                foreach (ExternalAdSet::withoutGlobalScopes()->where('external_campaign_id', $campaign->id)->where('status', 'active')->whereNotNull('daily_budget')->get(['daily_budget', 'currency', 'starts_at', 'ends_at']) as $set) {
                    $items[] = [
                        (float) $set->daily_budget, (string) ($set->currency ?? $campaign->currency ?? 'SAR'),
                        $this->later($campaign->starts_at, $set->starts_at), $this->earlier($campaign->ends_at, $set->ends_at),
                    ];
                }
            }
            foreach ($items as [$amount, $currency, $starts, $ends]) {
                $windowDays = $this->overlapDays($starts, $ends, $today, $horizon);
                if ($windowDays === 0) {
                    $excluded++;

                    continue;
                }
                $sar = $this->toSar($amount, $currency, $today);
                if ($sar === null) {
                    $unconverted++;

                    continue;
                }
                $campaignToday += $sar * $this->overlapDays($starts, $ends, $today, $today);
                $campaignWindow += $sar * $windowDays;
            }
            // BUDGET-GUARD-003 — a money cap is a ceiling on what this campaign can still spend, whatever its daily budgets add up to.
            $room = $this->capRoomSar($answers[(string) $campaign->id] ?? null, $campaign, $today);
            if ($room !== null) {
                $campaignWindow = min($campaignWindow, $room);
                $campaignToday = min($campaignToday, $room);
            }
            $todaySar += $campaignToday;
            $windowSar += $campaignWindow;
        }

        return ['sar' => round($todaySar, 2), 'window_sar' => round($windowSar, 2), 'unconverted' => $unconverted, 'excluded' => $excluded];
    }

    /** Whole days of [$from, $to] (both Riyadh days) that fall inside a schedule; an open end of the schedule never narrows it. */
    private function overlapDays(?CarbonInterface $starts, ?CarbonInterface $ends, Carbon $from, Carbon $to): int
    {
        $s = $starts === null ? $from : $starts->copy()->setTimezone('Asia/Riyadh')->startOfDay();
        $e = $ends === null ? $to : $ends->copy()->setTimezone('Asia/Riyadh')->startOfDay();
        $first = $s->gt($from) ? $s : $from;
        $last = $e->lt($to) ? $e : $to;

        return $last->lt($first) ? 0 : (int) $first->diffInDays($last) + 1;
    }

    private function later(?CarbonInterface $a, ?CarbonInterface $b): ?CarbonInterface
    {
        return $a === null ? $b : ($b === null || $a->gt($b) ? $a : $b);
    }

    private function earlier(?CarbonInterface $a, ?CarbonInterface $b): ?CarbonInterface
    {
        return $a === null ? $b : ($b === null || $a->lt($b) ? $a : $b);
    }

    private function riyadhDay(string $date): Carbon
    {
        return Carbon::createFromFormat('Y-m-d', substr($date, 0, 10), 'Asia/Riyadh')->startOfDay();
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
