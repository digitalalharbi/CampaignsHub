<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Models\ProjectFunding;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * BUDGET-PERIOD-CARD-001 — one budget's card, read through ONE period.
 *
 * The board rows already read the month the page is on (`FundingMonth`); the card that opens over a row used to read the
 * budget's whole life, so a card opened on November showed December's money beside November's row. This is the one place the
 * card's figures come from: the period is chosen once (`YYYY-MM`, or `all` for the cumulative total), and every part of the
 * card — the month's budget, the carried-in balance, what was added, the spend, what is left, the share used, each platform's
 * part, the daily line, the ledger entries, the run-out day — is read from that same date range and the same rows, so no
 * part can disagree with another and no amount is counted in two places.
 *
 *  - A month's figures are `FundingMonth::read` (live while it runs, fixed once it settles).
 *  - `all` is the budget from its first counted day to today: nothing carried in, every amount added, every riyal spent,
 *    what is left now — the figures `FundingBalance::of` has always answered.
 *  - The run-out day is a statement about NOW, so only the running month carries one.
 */
final class FundingPeriodReader
{
    /** The cumulative total: the budget from its first counted day to today. */
    public const ALL = 'all';

    public function __construct(
        private readonly FundingMonth $months,
        private readonly FundingBalance $balance,
        private readonly FundingSpendRefresher $refresher,
    ) {}

    public static function valid(mixed $period): bool
    {
        return $period === self::ALL || (is_string($period) && preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $period) === 1);
    }

    /**
     * @param  array<string, mixed>|null  $balance  the budget's own reading, when the caller already holds it
     * @return array<string, mixed>
     */
    public function read(ProjectFunding $funding, string $period, ?array $balance = null, ?string $latestUndoable = null, ?Carbon $today = null): array
    {
        $today = Carbon::parse(($today ?? Carbon::today('Asia/Riyadh'))->toDateString());
        $balance ??= $this->balance->of($funding, $today);
        $all = $period === self::ALL;
        $prepaid = $funding->payment_method === 'prepaid' && ! $funding->openEnded();
        $usdRate = isset($balance['usd_rate']) ? (float) $balance['usd_rate'] : null;

        if ($all) {
            $from = (string) ($balance['period_start'] ?? $today->toDateString());
            $to = $today->toDateString();
            $carried = $prepaid ? 0.0 : null;
            $added = (float) $balance['approved'];
            $spent = (float) $balance['spent'];
            $remaining = $balance['remaining'] === null ? null : (float) $balance['remaining'];
            $platforms = array_map(static fn (array $p): array => [
                'provider' => (string) $p['provider'], 'spent' => (float) $p['spent'], 'own' => $p['own'] ?? [],
                'unconverted' => $p['unconverted'] ?? [], 'unconverted_days' => (int) ($p['unconverted_days'] ?? 0),
            ], $balance['by_platform']);
            $withoutRate = (int) $balance['spend_without_rate'];
            $fixed = false;
            $settles = null;
        } else {
            $m = $this->months->read($funding, $period);
            $from = (string) $m['from'];
            $to = (string) $m['to'];
            // A credit or performance budget has no balance to carry or to leave: it keeps the month's spend only.
            $carried = ($m['remaining_start'] === null || $funding->openEnded()) ? null : (float) $m['remaining_start'];
            $added = (float) $m['added'];
            $spent = (float) $m['spent'];
            $remaining = ($m['remaining_end'] === null || $funding->openEnded()) ? null : (float) $m['remaining_end'];
            $platforms = $this->platformsOf($funding, $m['by_platform'], $from, $to);
            $withoutRate = (int) ($m['spend_without_rate'] ?? 0);
            $fixed = (bool) ($m['fixed'] ?? false);
            $settles = $m['settles_on'] ?? null;
        }

        $budget = $prepaid && $carried !== null ? round($carried + $added, 2) : ($all ? ($balance['ceiling'] ?? null) : null);
        $current = ! $all && $period === $today->format('Y-m');

        // The run-out day answers «when does what is left end at today's pace»: a statement about now, so only the running month has it.
        $now = $current && $prepaid && $remaining !== null && $remaining > 0;

        return [
            'key' => $period,
            'kind' => $all ? 'all' : 'month',
            'from' => $from,
            'to' => $to,
            'current' => $current,
            'closed' => ! $all && $to < $today->toDateString(),
            'future' => ! $all && $from > $today->toDateString(),
            'fixed' => $fixed,
            'settles_on' => $settles,
            'carried_in' => $carried,
            'added' => round($added, 2),
            'budget' => $budget === null ? null : round((float) $budget, 2),
            'spent' => round($spent, 2),
            'remaining' => $remaining,
            'used_ratio' => ($budget !== null && (float) $budget > 0) ? round($spent / (float) $budget, 4) : null,
            'by_platform' => $this->withUsd($platforms, $usdRate),
            'series' => $all ? $this->balance->series($funding, $today) : $this->monthSeries($funding, $from, $to, $carried, $spent, $remaining, $today),
            'history' => $this->history($funding, $all ? null : $from, $all ? null : $to, $latestUndoable),
            'run_out_date' => $now ? ($balance['run_out_date'] ?? null) : null,
            'pace_3d' => $now ? ($balance['pace_3d'] ?? null) : null,
            'pace_per_day' => $now ? ($balance['pace_per_day'] ?? null) : null,
            'days_left' => $now ? ($balance['days_left'] ?? null) : null,
            'spend_without_rate' => $withoutRate,
            'complete' => $withoutRate === 0,
        ];
    }

    /**
     * The ledger, newest first — every entry of the budget, or only those dated inside [from, to]. ONE mapping for the card's
     * whole-life list and a period's list, so an entry reads the same wherever it is drawn. `reversed` and `can_undo` are always
     * decided over the whole ledger: an undo written in December still strikes the November entry it reverses.
     *
     * @return list<array<string, mixed>>
     */
    public function history(ProjectFunding $funding, ?string $from, ?string $to, ?string $latestUndoable): array
    {
        $project = (string) $funding->project_id;
        $reversed = FundingPayment::query()->where('project_id', $project)->whereNotNull('reverses_id')->pluck('reverses_id')->flip();
        $entries = FundingPayment::query()->with('author:id,name')->where('project_id', $project)
            ->when($from !== null && $to !== null, static fn ($q) => $q->whereBetween('paid_on', [$from, $to]))
            ->orderByDesc('seq')->get();

        return $entries->map(static fn (FundingPayment $p): array => [
            'id' => $p->id, 'kind' => $p->kind, 'amount' => (float) $p->amount, 'currency' => $p->currency,
            'amount_sar' => (float) $p->amount_sar, 'paid_on' => $p->paid_on->toDateString(), 'reference' => $p->reference,
            'note' => $p->note, 'reason' => $p->reason, 'reverses_id' => $p->reverses_id,
            'reversed' => $reversed->has($p->id), 'can_undo' => $p->id === $latestUndoable,
            'remaining_before' => $p->remaining_before === null ? null : (float) $p->remaining_before,
            'remaining_after' => $p->remaining_after === null ? null : (float) $p->remaining_after,
            'added_by' => $p->author?->name, 'added_at' => $p->created_at->toIso8601String(),
            'plan_before' => $p->meta['plan_before'] ?? null, 'plan_after' => $p->meta['plan_after'] ?? null,
            // BUDGET-CARRY-001 — a renewal that moved the period says so: the new end and what was carried into it.
            'period_after' => $p->meta['period_after']['end'] ?? null, 'carried' => isset($p->meta['carried']) ? (float) $p->meta['carried'] : null,
            // FIN-WALLET-001 — every deposit says where it came from: a payment in the system, or a manual entry with its reference.
            'source' => in_array($p->kind, ['initial', 'top_up'], true) ? ($p->meta['source'] ?? ['type' => 'manual', 'reference' => $p->reference]) : null,
        ])->values()->all();
    }

    /**
     * A month's platforms: the month's own figure per platform (`FundingMonth`), with each platform's own-currency amounts and
     * the days that have no dated rate, read from the same rows over the same dates.
     *
     * @param  list<array<string, mixed>>  $figures
     * @return list<array<string, mixed>>
     */
    private function platformsOf(ProjectFunding $funding, array $figures, string $from, string $to): array
    {
        $rows = $this->refresher->spendRowsWithin($funding, $this->refresher->countsFrom($funding), $this->refresher->countsTo($funding))
            ->whereBetween('spend_date', [$from, $to])
            ->selectRaw('provider, original_currency AS currency, SUM(original_amount) AS amount')
            ->selectRaw('COUNT(*) FILTER (WHERE amount_sar IS NULL AND original_amount > 0) AS unconverted')
            ->selectRaw('SUM(original_amount) FILTER (WHERE amount_sar IS NULL AND original_amount > 0) AS unconverted_amount')
            ->groupBy('provider', 'original_currency')->get();

        $own = [];
        $unconverted = [];
        $days = [];
        foreach ($rows as $r) {
            $provider = (string) $r->provider;
            $own[$provider][] = ['currency' => (string) ($r->currency ?? ''), 'amount' => round((float) $r->amount, 2)];
            if ((int) $r->unconverted > 0) {
                $unconverted[$provider][] = ['currency' => (string) ($r->currency ?? ''), 'amount' => round((float) $r->unconverted_amount, 2)];
                $days[$provider] = ($days[$provider] ?? 0) + (int) $r->unconverted;
            }
        }

        return array_map(static fn (array $p): array => [
            'provider' => (string) $p['provider'], 'spent' => (float) $p['spent'],
            'own' => $own[$p['provider']] ?? [], 'unconverted' => $unconverted[$p['provider']] ?? [],
            'unconverted_days' => $days[$p['provider']] ?? 0,
        ], $figures);
    }

    /**
     * A platform's own figure in USD, ONE rule for every period: what the platform itself reported in USD when that is all it
     * reported and every day of it has a dated rate; otherwise the SAR figure over today's USD→SAR rate; with neither, nothing —
     * never a guessed figure.
     *
     * @param  list<array<string, mixed>>  $platforms
     * @return list<array<string, mixed>>
     */
    private function withUsd(array $platforms, ?float $usdRate): array
    {
        return array_map(static function (array $p) use ($usdRate): array {
            $own = $p['own'] ?? [];
            $onlyUsd = count($own) === 1 && ($own[0]['currency'] ?? '') === 'USD' && ($p['unconverted_days'] ?? 0) === 0;
            $usd = $onlyUsd ? (float) $own[0]['amount'] : (($usdRate === null || $usdRate <= 0) ? null : round((float) $p['spent'] / $usdRate, 2));

            return $p + ['spent_usd' => $usd === null ? null : round($usd, 2)];
        }, $platforms);
    }

    /**
     * The day-by-day line of one month: it starts from what was carried in, steps up on the day an amount is added and slopes
     * down with the spend. Its last point is the headline (`spent`, `remaining`), so the line and the figures cannot differ.
     *
     * @return list<array{date: string, approved: float, spent: float, remaining: float|null, added: float}>
     */
    private function monthSeries(ProjectFunding $funding, string $from, string $to, ?float $carried, float $spent, ?float $remaining, Carbon $today): array
    {
        $start = Carbon::parse($from);
        $end = Carbon::parse(min($to, $today->toDateString()));
        if ($end->lt($start)) {
            return [];
        }

        $added = DB::table('funding_payments')->where('project_id', $funding->project_id)->whereBetween('paid_on', [$from, $to])
            ->selectRaw('paid_on, SUM(amount_sar) AS a')->groupBy('paid_on')->pluck('a', 'paid_on')
            ->mapWithKeys(static fn ($v, $k): array => [Carbon::parse((string) $k)->toDateString() => (float) $v])->all();
        $spentBy = $this->refresher->spendRowsWithin($funding, $this->refresher->countsFrom($funding), $this->refresher->countsTo($funding))
            ->whereBetween('spend_date', [$from, $to])
            ->selectRaw('spend_date, SUM(amount_sar) AS s')->groupBy('spend_date')->pluck('s', 'spend_date')
            ->mapWithKeys(static fn ($v, $k): array => [Carbon::parse((string) $k)->toDateString() => (float) $v])->all();

        $approved = $carried ?? 0.0;
        $cumulative = 0.0;
        $points = [];
        for ($d = $start->copy(); $d->lte($end); $d->addDay()) {
            $key = $d->toDateString();
            $approved += $added[$key] ?? 0.0;
            $cumulative += $spentBy[$key] ?? 0.0;
            $points[] = ['date' => $key, 'approved' => round($approved, 2), 'spent' => round($cumulative, 2),
                'remaining' => $carried === null ? null : round($approved - $cumulative, 2), 'added' => round($added[$key] ?? 0.0, 2)];
        }
        $last = array_key_last($points);
        $points[$last]['spent'] = round($spent, 2);
        $points[$last]['remaining'] = $remaining;

        return $points;
    }
}
