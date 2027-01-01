<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Funding\Models\FundingMonthSummary;
use App\Domains\Funding\Models\ProjectFunding;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * FIN-LOOP-001 part 3 — one month of a project budget, in one shape for the live view, the fixed
 * summary and the export: what was there at the start, what was added (each amount with its date,
 * reference and who added it), what was spent and on which platform, and what was left at the end.
 *
 * A closed month is stored once (`freeze`) and read back unchanged; the current month is computed
 * live and says so (`fixed: false`).
 */
final class FundingMonth
{
    public function __construct(private readonly FundingSpendRefresher $refresher) {}

    /** @return array<string, mixed> */
    public function figures(ProjectFunding $funding, string $month): array
    {
        $start = Carbon::createFromFormat('Y-m-d', $month.'-01')->startOfDay();
        $end = $start->copy()->endOfMonth()->startOfDay();
        $project = $funding->project_id;
        // FUNDING-WINDOW-ONCE-001 — the budget's window, read once for the month's three reads of its rows.
        $countsFrom = $this->refresher->countsFrom($funding);
        $countsTo = $this->refresher->countsTo($funding);

        $approvedBefore = (float) DB::table('funding_payments')->where('project_id', $project)->where('paid_on', '<', $start->toDateString())->sum('amount_sar');
        $spentBefore = $this->spentBefore($funding, $countsFrom, $countsTo, $start);

        $added = DB::table('funding_payments as p')->leftJoin('users as u', 'u.id', '=', 'p.created_by')
            ->where('p.project_id', $project)->whereBetween('p.paid_on', [$start->toDateString(), $end->toDateString()])
            ->orderBy('p.paid_on')->orderBy('p.created_at')
            ->get(['p.paid_on', 'p.kind', 'p.amount', 'p.currency', 'p.amount_sar', 'p.reference', 'p.note', 'p.reason', 'u.name as added_by', 'p.created_at'])
            ->map(static fn ($r): array => [
                'date' => Carbon::parse((string) $r->paid_on)->toDateString(), 'kind' => (string) $r->kind,
                'amount' => (float) $r->amount, 'currency' => (string) $r->currency, 'amount_sar' => (float) $r->amount_sar,
                'reference' => $r->reference, 'note' => $r->note, 'reason' => $r->reason, 'added_by' => $r->added_by,
                'added_at' => Carbon::parse((string) $r->created_at)->toIso8601String(),
            ])->all();

        $spendInMonth = $this->refresher->spendRowsWithin($funding, $countsFrom, $countsTo)
            ->whereBetween('spend_date', [$start->toDateString(), $end->toDateString()]);
        $byPlatform = (clone $spendInMonth)->whereNotNull('amount_sar')->selectRaw('provider, SUM(amount_sar) AS spent')
            ->groupBy('provider')->orderByDesc('spent')->get()
            ->map(static fn ($r): array => ['provider' => (string) $r->provider, 'spent' => round((float) $r->spent, 2)])->all();
        // BUDGET-PDF-PLATFORMS-001 — each platform's month in its own currency, beside its SAR figure.
        $own = (clone $spendInMonth)->selectRaw('provider, original_currency AS currency, SUM(original_amount) AS amount')->groupBy('provider', 'original_currency')->get()
            ->groupBy('provider')->map(static fn ($g): array => $g->map(static fn ($r): array => ['currency' => (string) ($r->currency ?? ''), 'amount' => round((float) $r->amount, 2)])->values()->all())->all();
        $byPlatform = array_map(static fn (array $p): array => $p + ['own' => $own[$p['provider']] ?? []], $byPlatform);
        // FUNDING-SAR-PRECISION-001 — the month's spend is the sum of the platform figures it shows, so a row always adds up.
        $spent = round(array_sum(array_column($byPlatform, 'spent')), 2);
        $withoutRate = (int) (clone $spendInMonth)->whereNull('amount_sar')->where('original_amount', '>', 0)->count();
        $addedTotal = array_sum(array_column($added, 'amount_sar'));
        $prepaid = $funding->payment_method === 'prepaid';

        return [
            'month' => $month,
            'from' => $start->toDateString(),
            'to' => $end->toDateString(),
            'payment_method' => $funding->payment_method,
            'currency' => 'SAR',
            'period_start' => $countsFrom?->toDateString(),
            'period_end' => $this->refresher->plannedEnd($funding)?->toDateString(),
            'remaining_start' => $prepaid ? round($approvedBefore - $spentBefore, 2) : null,
            'added' => round($addedTotal, 2),
            'spent' => round($spent, 2),
            'remaining_end' => $prepaid ? round($approvedBefore + $addedTotal - $spentBefore - $spent, 2) : null,
            'approved_total' => round($approvedBefore + $addedTotal, 2),
            'by_platform' => $byPlatform,
            'movements' => $added,
            'spend_without_rate' => $withoutRate,
        ];
    }

    /**
     * BUDGET-PERIOD-CARD-001 — what was spent before a month began, by the SAME rule as a month's own spend: each earlier month,
     * each platform, rounded once (FUNDING-SAR-PRECISION-001), then added. A month's «carried in» is therefore exactly the
     * remaining the previous month left at its end — to the halala — instead of a raw sum that could sit a few halalas away from it.
     */
    private function spentBefore(ProjectFunding $funding, ?Carbon $from, Carbon $to, Carbon $start): float
    {
        $rows = $this->refresher->spendRowsWithin($funding, $from, $to)->where('spend_date', '<', $start->toDateString())->whereNotNull('amount_sar')
            ->selectRaw("to_char(spend_date, 'YYYY-MM') AS m, provider, SUM(amount_sar) AS s")
            ->groupByRaw("to_char(spend_date, 'YYYY-MM')")->groupBy('provider')->get();

        return round((float) array_sum($rows->map(static fn ($r): float => round((float) $r->s, 2))->all()), 2);
    }

    /**
     * BUDGET-MODES-001 — «المستحق للفوترة» of a credit budget: the spend of each month of its period, in SAR, oldest first,
     * with each platform's part. A month is `closed` once it is over (the current one is still running). Spend with no dated
     * rate is never read as zero: the month says how many days are `unconverted`, and its figure is then a floor.
     * Nothing is invoiced here and nothing moves: these are the figures finance invoices from.
     *
     * @return list<array{month: string, from: string, to: string, closed: bool, spent: float, unconverted_days: int, last_spend_day: string|null, by_platform: list<array{provider: string, spent: float}>}>
     */
    public function invoiceMonths(ProjectFunding $funding, ?Carbon $today = null): array
    {
        $today = Carbon::parse(($today ?? Carbon::today('Asia/Riyadh'))->toDateString());
        $rows = $this->refresher->spendRows($funding)
            ->selectRaw("to_char(spend_date, 'YYYY-MM') AS m, provider, COALESCE(SUM(amount_sar), 0) AS spent")
            ->selectRaw('SUM(CASE WHEN amount_sar IS NULL AND original_amount > 0 THEN 1 ELSE 0 END) AS unconverted')
            ->selectRaw('MAX(spend_date) AS last_day')
            ->groupByRaw("to_char(spend_date, 'YYYY-MM')")->groupBy('provider')->get();

        $months = [];
        foreach ($rows->groupBy('m') as $month => $group) {
            $start = Carbon::createFromFormat('Y-m-d', $month.'-01')->startOfDay();
            $platforms = $group->map(static fn ($r): array => ['provider' => (string) $r->provider, 'spent' => round((float) $r->spent, 2)])
                ->sortByDesc('spent')->values()->all();
            $months[(string) $month] = [
                'month' => (string) $month,
                'from' => $start->toDateString(),
                'to' => $start->copy()->endOfMonth()->toDateString(),
                'closed' => $start->copy()->endOfMonth()->startOfDay()->lt($today),
                'spent' => round((float) $group->sum('spent'), 2),
                'unconverted_days' => (int) $group->sum('unconverted'),
                'last_spend_day' => Carbon::parse((string) $group->max('last_day'))->toDateString(),
                'by_platform' => $platforms,
            ];
        }
        ksort($months);

        return array_values($months);
    }

    /**
     * BUDGET-MONTH-STATEMENT-001 — Owner 2026-12-01: a month is «مبدئي» for 5 days after it ends, then «معتمد» and fixed. A later
     * restatement by a platform shows as a difference in the next month's figures; the fixed month is never reopened.
     * (It was 15 days.) Days after a month ends before it is fixed. Providers restate recent days (the sync re-reads 14),
     * and an account in a western timezone is still inside the last day when Riyadh is not; fixing on
     * the 1st would keep a figure the next month's live start no longer agrees with.
     */
    public const SETTLE_DAYS = 5;

    /**
     * Stores a CLOSED, SETTLED month once. Returns false when it was already stored, the month has not
     * settled yet, or part of its spend still has no rate (it is tried again the next day).
     */
    public function freeze(ProjectFunding $funding, string $month, ?Carbon $today = null): bool
    {
        $today = Carbon::parse(($today ?? Carbon::today('Asia/Riyadh'))->toDateString());
        if (Carbon::createFromFormat('Y-m-d', $month.'-01')->endOfMonth()->startOfDay()->addDays(self::SETTLE_DAYS)->gte($today)) {
            return false;
        }

        $this->refresher->refresh($funding);
        $figures = $this->figures($funding, $month);
        if ($figures['spend_without_rate'] > 0) {
            return false;
        }

        return DB::table('funding_month_summaries')->insertOrIgnore([
            'id' => (string) Str::uuid(), 'tenant_id' => $funding->tenant_id, 'project_id' => $funding->project_id,
            'month' => $month, 'figures' => json_encode($figures, JSON_UNESCAPED_UNICODE), 'created_at' => now(),
        ]) === 1;
    }

    /** The stored summary when the month is closed and fixed, else the live figures of the month. */
    public function read(ProjectFunding $funding, string $month): array
    {
        $fixed = FundingMonthSummary::query()->where('project_id', $funding->project_id)->where('month', $month)->first();

        // BUDGET-MONTH-STATEMENT-001 — the day a closed month becomes «معتمد» (until then it is «مبدئي»).
        $settles = Carbon::createFromFormat('Y-m-d', $month.'-01')->endOfMonth()->startOfDay()->addDays(self::SETTLE_DAYS + 1)->toDateString();

        // FUNDING-MONTH-RESTATE-001 — a proven correction is stored beside the fixed month and read in its place, and says so.
        $restated = $fixed === null ? null : DB::table('funding_month_restatements')
            ->where('project_id', $funding->project_id)->where('month', $month)->whereNull('reverted_at')->first(['figures', 'created_at']);
        if ($restated !== null) {
            return (array) json_decode((string) $restated->figures, true) + ['fixed' => true, 'fixed_at' => $fixed->created_at->toIso8601String(), 'settles_on' => $settles,
                'restated_at' => Carbon::parse((string) $restated->created_at)->toIso8601String()];
        }

        return $fixed !== null
            ? $fixed->figures + ['fixed' => true, 'fixed_at' => $fixed->created_at->toIso8601String(), 'settles_on' => $settles]
            : $this->figures($funding, $month) + ['fixed' => false, 'fixed_at' => null, 'settles_on' => $settles];
    }

    /**
     * The months a project has figures for, newest first: from its first counted day to this month.
     *
     * @return list<string>
     */
    public function months(ProjectFunding $funding, ?Carbon $today = null): array
    {
        $from = $this->refresher->countsFrom($funding);
        if ($from === null) {
            return [];
        }
        $today = Carbon::parse(($today ?? Carbon::today('Asia/Riyadh'))->toDateString());
        $months = [];
        for ($m = $today->copy()->startOfMonth(); $m->gte($from->copy()->startOfMonth()) && count($months) < 36; $m->subMonth()) {
            $months[] = $m->format('Y-m');
        }

        return $months;
    }
}
