<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Support\AccountTwins;
use App\Domains\Funding\Support\BudgetFx;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Spend\SpendDay;
use App\Domains\Metrics\Spend\SpendLedger;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * FIN-LOOP-001 — copies a project's real daily spend into `funding_spend_days`, one row per account per day.
 *
 * The source is the synced `daily_metrics` spend of the project's SELECTED accounts only (the same
 * deny-by-default rule every figure in the product follows). Within one account and day a campaign is
 * counted once even if a provider stored it under several attribution windows.
 *
 * The write is an upsert on (project, account, day): running this after every sync, after a reconnect,
 * or twice in a row leaves exactly one row per key with the latest figure — never a second deduction
 * (F07). A row is never removed when an account is later deselected: that money was spent — except the day its TWIN (the same
 * platform account reached through another connection) writes here, which is the same money (TWIN-SPEND-ONCE-001).
 */
final class FundingSpendRefresher
{
    public function __construct(private readonly BudgetFx $fx) {}

    public function refresh(ProjectFunding $funding): int
    {
        $from = $this->countsFrom($funding);
        if ($from === null) {
            return 0;
        }
        $to = $this->countsTo($funding);

        /*
         * PROJECT-LIFECYCLE-001 rule 9 — the rows are THE spend definition every total reads ({@see SpendLedger::accountDays()}):
         * a row's own original figure and currency, one figure per campaign and day, the selected accounts only, estimated and
         * modeled rows left out. Two currencies on one account-day are converted separately and never added as if one.
         */
        $parts = collect(SpendLedger::accountDays([(string) $funding->project_id], $from, $to));

        /*
         * TWIN-SPEND-ONCE-001 — one platform account-day is ONE row, whatever connection it was read through. The identities cover
         * the rows this read returns and every account already stored for the project, so a twin that is no longer selected (the
         * connection the account was reached through before a re-link) is recognised too.
         */
        $stored = DB::table('funding_spend_days')->where('project_id', $funding->project_id)
            ->distinct()->pluck('external_account_id')->map(static fn ($id): string => (string) $id)->all();
        $keys = AccountTwins::keys([...$parts->map(static fn (SpendDay $r): string => $r->accountId)->all(), ...$stored]);
        $parts = $this->oneTwinPerDay($parts, $keys)
            ->groupBy(static fn (SpendDay $r): string => $r->accountId.'|'.$r->date);

        $now = now();
        $rows = [];
        foreach ($parts as $group) {
            $first = $group->first();
            $date = Carbon::parse($first->date);
            $sar = 0.0;
            $rate = null;
            $missing = false;

            foreach ($group as $part) {
                $cur = $part->currency !== null ? strtoupper((string) $part->currency) : null;
                $rate = $cur === null ? null : $this->fx->rate($cur, 'SAR', $date);
                if ($rate === null) {
                    $missing = true;

                    continue;
                }
                $sar += $part->amount * $rate['rate'];
            }

            $single = $group->count() === 1;
            $rows[] = [
                'id' => (string) Str::uuid(),
                'tenant_id' => $funding->tenant_id,
                'project_id' => $funding->project_id,
                'external_account_id' => $first->accountId,
                'provider' => $first->provider,
                'spend_date' => $date->toDateString(),
                // One currency: the source figure as it was. Several: the SAR total, with no single source currency to claim.
                'original_amount' => round($single ? $first->amount : $sar, 6),
                'original_currency' => $single && $first->currency !== null ? strtoupper((string) $first->currency) : ($single ? null : 'SAR'),
                // FUNDING-SAR-PRECISION-001 — kept to 6 places: a day rounded to the halala and then added drifted from «the
                // account's month × the rate» (0.53 ر.س over November 2026). Totals are rounded once, where they are shown.
                'amount_sar' => $missing ? null : round($sar, 6),
                'rate' => $single && ! $missing ? $rate['rate'] : null,
                'rate_date' => $single && ! $missing ? $rate['rate_date'] : null,
                'rate_source' => $missing ? null : ($single ? $rate['source'] : 'mixed'),
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        /*
         * TWIN-SPEND-ONCE-001 — a day written here under one row of a platform account REPLACES the same day stored under its twin:
         * the twin's figure for that day is the same money, read through another connection. A twin's day that nothing writes here
         * (25–31 October on NASEL: the new connection was read from 1 November) is kept — it is real spend, and the only copy of it.
         */
        $twinsOf = [];
        foreach ($keys as $id => $key) {
            $twinsOf[$key][] = $id;
        }
        $superseded = [];
        foreach ($rows as $row) {
            $account = $row['external_account_id'];
            foreach ($twinsOf[$keys[$account] ?? 'row:'.$account] ?? [] as $twin) {
                if ($twin !== $account) {
                    $superseded[$twin][$row['spend_date']] = true;
                }
            }
        }

        DB::transaction(static function () use ($funding, $rows, $superseded): void {
            foreach ($superseded as $twin => $days) {
                foreach (array_chunk(array_keys($days), 500) as $chunk) {
                    DB::table('funding_spend_days')->where('project_id', $funding->project_id)
                        ->where('external_account_id', $twin)->whereIn('spend_date', $chunk)->delete();
                }
            }
            foreach (array_chunk($rows, 500) as $chunk) {
                DB::table('funding_spend_days')->upsert(
                    $chunk,
                    ['project_id', 'external_account_id', 'spend_date'],
                    ['provider', 'original_amount', 'original_currency', 'amount_sar', 'rate', 'rate_date', 'rate_source', 'updated_at'],
                );
            }
        });

        return count($rows);
    }

    /**
     * TWIN-SPEND-ONCE-001 — when two rows of one platform account are both selected and both read the same day, that day is the
     * account's once: the row read from its platform most recently is kept (then the smaller id, so the choice never flips).
     *
     * @param  Collection<int, SpendDay>  $parts
     * @param  array<string, string>  $keys  account row id => identity
     * @return Collection<int, SpendDay>
     */
    private function oneTwinPerDay(Collection $parts, array $keys): Collection
    {
        $accountsByDay = [];
        foreach ($parts as $p) {
            $accountsByDay[($keys[$p->accountId] ?? 'row:'.$p->accountId).'|'.$p->date][$p->accountId] = true;
        }
        $contested = array_filter($accountsByDay, static fn (array $accounts): bool => count($accounts) > 1);
        if ($contested === []) {
            return $parts;
        }

        $synced = AccountTwins::syncedAt(array_merge(...array_map('array_keys', array_values($contested))));
        $winner = [];
        foreach ($contested as $day => $accounts) {
            $ids = array_keys($accounts);
            usort($ids, static fn (string $a, string $b): int => [($synced[$b] ?? ''), $a] <=> [($synced[$a] ?? ''), $b]);
            $winner[$day] = $ids[0];
        }

        return $parts->filter(static function (SpendDay $p) use ($keys, $winner): bool {
            $day = ($keys[$p->accountId] ?? 'row:'.$p->accountId).'|'.$p->date;

            return ! isset($winner[$day]) || $winner[$day] === $p->accountId;
        })->values();
    }

    /**
     * The first day whose spend counts: the period's stated start; else the first day of REAL spend of the project's
     * selected accounts — so a campaign that ran for a week before the budget was typed in is counted from its first
     * day (BUDGET-PERIOD-001) — and, for a project with no spend yet, the first approved amount's date.
     */
    public function countsFrom(ProjectFunding $funding): ?Carbon
    {
        if ($funding->starts_on !== null) {
            return Carbon::parse($funding->starts_on->toDateString());
        }

        $firstSpend = self::firstRealSpend((string) $funding->project_id);
        // HISTORY-FLOOR-001 — an open budget never counts spend that a historical backfill stored from before it was first counted.
        $firstSpend = ProjectHistoryFloor::clamp(
            $firstSpend,
            app(ProjectHistoryFloor::class)->forProjects([(string) $funding->project_id])[(string) $funding->project_id] ?? null,
        );

        $firstPaid = DB::table('funding_payments')->where('project_id', $funding->project_id)->min('paid_on');

        $days = array_filter([$firstSpend, $firstPaid], static fn ($d): bool => $d !== null);

        return $days === [] ? null : Carbon::parse((string) min(array_map(static fn ($d): string => Carbon::parse((string) $d)->toDateString(), $days)));
    }

    /**
     * The first day of REAL spend over ALL of the project's selected accounts, before any floor. The one answer for a budget with
     * no stated start, and for the floor a historical backfill writes (HISTORY-FLOOR-PROJECT-001): the floor belongs to the
     * project, so it is read from the project and never from the one account being backfilled.
     *
     * @param  string|null  $storedBefore  only rows first stored by this moment
     */
    public static function firstRealSpend(string $projectId, ?string $storedBefore = null): ?string
    {
        $spend = DB::table('daily_metrics')
            ->when($storedBefore !== null, static fn ($q) => $q->where('daily_metrics.created_at', '<=', $storedBefore))
            ->where('daily_metrics.project_id', $projectId)
            ->where('daily_metrics.metric_key', 'spend')
            ->whereNotIn('daily_metrics.source_type', ['estimated', 'modeled'])
            // PROJECT-LIFECYCLE-001 §7 — the first day of REAL spend, converted or not: a day withheld for want of a rate is still
            // spend, so an open-ended budget counts from it (and names it as excluded) instead of silently starting later.
            ->whereRaw('COALESCE(daily_metrics.original_amount, daily_metrics.value) > 0');
        BoundAccountVisibility::apply($spend, 'daily_metrics');
        $first = $spend->min('daily_metrics.metric_date');

        return $first === null ? null : substr((string) $first, 0, 10);
    }

    /** The last day whose spend counts; null while the period is open. */
    /**
     * BUDGET-STRICT-SPEND-001 — Owner 2026-12-01: «إذا الحملات مستمرة يستمر المتبقي إلى الماينس». The last day whose spend
     * counts is ALWAYS today: a budget's stated end is a planned end ({@see plannedEnd()}), shown and warned about, and it
     * never excludes money that was really spent after it. Before this, a budget whose period ended on the 30th stopped
     * counting December's spend while its campaigns kept running, and its remaining stood still.
     */
    public function countsTo(ProjectFunding $funding): Carbon
    {
        return Carbon::today('Asia/Riyadh')->startOfDay();
    }

    /**
     * The budget's planned last day (null = open). Display and the «انتهت الفترة المخططة والصرف مستمر» notice only.
     *
     * BUDGET-END-SUPERSEDED-001 — Owner 2026-12-03 (Fursato): finance added money after the planned end of 30 November, the
     * campaigns went on spending on it, and the budget still read «انتهت الفترة المخططة» and mailed everyone to confirm with
     * the client. Money added after the planned end IS the client's approval to go on, so a passed end that such an amount
     * came after is no longer an end: the budget reads open until a new period is set. Every surface reads this one method
     * (budgets page, project figures, month view, digests, the conversation tools, the notice), so none of them can disagree.
     */
    public function plannedEnd(ProjectFunding $funding): ?Carbon
    {
        if ($funding->ends_on === null) {
            return null;
        }
        $end = $funding->ends_on->toDateString();
        if ($end < Carbon::today('Asia/Riyadh')->toDateString() && $this->continuedAfter($funding, $end)) {
            return null;
        }

        return Carbon::parse($end);
    }

    /**
     * True when money was added to the budget after its stated end: a top-up (or an upward correction) recorded or dated after
     * `$end`, written after the last entry that set the period, and neither undone nor itself an undo. An entry that sets a
     * new period (the first amount, or a correction of the period) starts the count again, so a period stated later wins.
     */
    public function continuedAfter(ProjectFunding $funding, string $end): bool
    {
        $entries = FundingPayment::query()->where('project_id', $funding->project_id)->orderBy('seq')
            ->get(['id', 'kind', 'amount_sar', 'paid_on', 'created_at', 'reverses_id', 'meta']);
        $undone = $entries->pluck('reverses_id')->filter()->flip();
        $continued = false;
        foreach ($entries as $e) {
            if ($e->reverses_id !== null || isset($undone[$e->id])) {
                continue;
            }
            $meta = (array) ($e->meta ?? []);
            $setsPeriod = in_array($e->kind, ['initial', 'void'], true)
                || (isset($meta['period_after']) && ($meta['period_before'] ?? null) != $meta['period_after']);
            if ($setsPeriod) {
                $continued = false;

                continue;
            }
            $moneyIn = $e->kind === 'top_up' || ($e->kind === 'adjustment' && (float) $e->amount_sar > 0);
            if (! $moneyIn) {
                continue;
            }
            $recorded = $e->created_at?->copy()->setTimezone('Asia/Riyadh')->toDateString();
            $dated = $e->paid_on?->toDateString();
            if (($recorded !== null && $recorded > $end) || ($dated !== null && $dated > $end)) {
                $continued = true;
            }
        }

        return $continued;
    }

    /**
     * The spend rows that belong to this budget: its project, inside its period. The one definition every figure
     * (remaining, the monthly summary, the line chart, the export) reads, so none of them can disagree.
     */
    public function spendRows(ProjectFunding $funding): Builder
    {
        return $this->spendRowsWithin($funding, $this->countsFrom($funding), $this->countsTo($funding));
    }

    /**
     * FUNDING-WINDOW-ONCE-001 — the same rows, for a reader that already holds the budget's window.
     *
     * `countsFrom()` is two statements (the first day of real spend, the first approved amount). `spendRows()` asked them
     * again on every call, and one balance asks for its rows nine times: of the 52 statements a budget cost on the board,
     * 24 were those two, repeated. A reader that makes several reads of one budget in a row reads the window once and
     * passes it here; the rows are the ones `spendRows()` returns for that window.
     */
    public function spendRowsWithin(ProjectFunding $funding, ?Carbon $from, Carbon $to): Builder
    {
        return DB::table('funding_spend_days')->where('project_id', $funding->project_id)
            ->when($from !== null, static fn ($q) => $q->where('spend_date', '>=', $from->toDateString()), static fn ($q) => $q->whereRaw('false'))
            ->where('spend_date', '<=', $to->toDateString());
    }
}
