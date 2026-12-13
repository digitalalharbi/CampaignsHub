<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Services;

use App\Domains\Funding\Services\ProjectHistoryFloor;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Metrics\Models\HistoricalBackfill;
use App\Domains\Metrics\Models\HistoricalBackfillWindow;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * HISTORY-BACKFILL-001 — turns «read this account's history» into dated windows, and says how much of it is covered.
 *
 * The target range is [horizon, the day before the first stored day]: the periodic sync owns everything from the first stored
 * day onward, so a backfill never re-reads (and never double-counts) what is already held. The newest windows run first, so
 * the history nearest today appears first.
 */
final class HistoricalBackfillPlanner
{
    public function __construct(private readonly AccountAssignment $assignment) {}

    /** The furthest day this provider is asked for: the configured years, tightened by a documented provider ceiling. */
    public function horizonFrom(string $provider, Carbon $today, ?int $years = null): Carbon
    {
        $years = max(1, min($years ?? (int) config('integrations.historical.years', 4), 10));
        $from = $today->copy()->subYears($years)->startOfDay();

        $months = (int) config("integrations.historical.horizon_months.{$provider}", 0);
        if ($months > 0) {
            $from = $from->max($today->copy()->subMonths($months)->addDay()->startOfDay());
        }

        return $from;
    }

    /** First and last stored day for the binding, through the one visibility rule; null when nothing is stored. */
    public function stored(ExternalAccount $account, string $projectId): array
    {
        $q = BoundAccountVisibility::apply(DB::table('daily_metrics'), 'daily_metrics')
            ->where('daily_metrics.project_id', $projectId)
            ->where('daily_metrics.external_account_id', $account->getKey());

        $first = (clone $q)->min('daily_metrics.metric_date');
        $last = (clone $q)->max('daily_metrics.metric_date');

        return [$first === null ? null : substr((string) $first, 0, 10), $last === null ? null : substr((string) $last, 0, 10)];
    }

    /**
     * What a backfill of this binding would read, without writing anything.
     *
     * @return array{from: string, to: string, windows: list<array{0: string, 1: string}>, stored_first: ?string}|null null when there is nothing older to read
     */
    public function preview(ExternalAccount $account, string $projectId, ?Carbon $from = null, ?Carbon $to = null, ?int $years = null): ?array
    {
        $today = Carbon::today('Asia/Riyadh');
        [$storedFirst] = $this->stored($account, $projectId);

        $start = ($from ?? $this->horizonFrom((string) $account->provider, $today, $years))->copy()->startOfDay();
        $end = ($to ?? ($storedFirst !== null ? Carbon::parse($storedFirst)->subDay() : $today->copy()->subDay()))->copy()->startOfDay();
        if ($storedFirst !== null && $to === null) {
            $end = $end->min(Carbon::parse($storedFirst)->subDay());
        }

        if ($start->gt($end)) {
            return null;
        }

        $size = max(1, min((int) config('integrations.historical.window_days', 30), 90));
        $windows = [];
        // Newest first; each window is calendar-aligned to its end so a re-plan produces the same ranges.
        for ($cursor = $end->copy(); $cursor->gte($start);) {
            $wFrom = $cursor->copy()->subDays($size - 1)->max($start);
            $windows[] = [$wFrom->toDateString(), $cursor->toDateString()];
            $cursor = $wFrom->copy()->subDay();
        }

        return ['from' => $start->toDateString(), 'to' => $end->toDateString(), 'windows' => $windows, 'stored_first' => $storedFirst];
    }

    /**
     * Write the plan. Idempotent: an open backfill for the same binding is returned as it is; windows already settled by an
     * earlier backfill (done, empty, unavailable) are not planned again, which is how a gap is filled without re-reading the rest.
     */
    public function create(ExternalAccount $account, string $projectId, ?Carbon $from = null, ?Carbon $to = null, ?int $years = null, ?int $by = null): ?HistoricalBackfill
    {
        if (! $this->assignment->isActivelyAssignedTo($account, $projectId)) {
            return null;
        }

        $open = HistoricalBackfill::withoutGlobalScopes()
            ->where('external_account_id', $account->getKey())->where('project_id', $projectId)
            ->whereIn('status', ['pending', 'running', 'paused'])->first();
        if ($open !== null) {
            return $open;
        }

        $plan = $this->preview($account, $projectId, $from, $to, $years);
        if ($plan === null) {
            return null;
        }

        return DB::transaction(function () use ($account, $projectId, $plan, $by): ?HistoricalBackfill {
            $settled = HistoricalBackfillWindow::withoutGlobalScopes()
                ->join('historical_backfills', 'historical_backfills.id', '=', 'historical_backfill_windows.backfill_id')
                ->where('historical_backfills.external_account_id', $account->getKey())
                ->where('historical_backfills.project_id', $projectId)
                ->whereIn('historical_backfill_windows.status', [HistoricalBackfillWindow::DONE, HistoricalBackfillWindow::EMPTY, HistoricalBackfillWindow::UNAVAILABLE])
                ->get(['historical_backfill_windows.window_from', 'historical_backfill_windows.window_to']);

            $todo = array_values(array_filter($plan['windows'], static function (array $w) use ($settled): bool {
                foreach ($settled as $s) {
                    if ($s->window_from->toDateString() <= $w[0] && $s->window_to->toDateString() >= $w[1]) {
                        return false;
                    }
                }

                return true;
            }));
            if ($todo === []) {
                return null;
            }

            // The project's budgets count from where they always counted: older days fetched now are history, not new spend.
            app(ProjectHistoryFloor::class)->ensure((string) $account->tenant_id, $projectId, $plan['stored_first'] ?? Carbon::today('Asia/Riyadh')->toDateString());

            $backfill = HistoricalBackfill::withoutGlobalScopes()->create([
                'tenant_id' => $account->tenant_id, 'project_id' => $projectId, 'external_account_id' => $account->getKey(),
                'provider' => $account->provider, 'status' => 'pending', 'horizon_from' => $plan['from'], 'horizon_to' => $plan['to'],
                'requested_by' => $by, 'meta' => ['stored_first_at_plan' => $plan['stored_first']],
            ]);
            foreach ($todo as [$f, $t]) {
                HistoricalBackfillWindow::withoutGlobalScopes()->create([
                    'tenant_id' => $account->tenant_id, 'backfill_id' => $backfill->id, 'window_from' => $f, 'window_to' => $t,
                ]);
            }

            return $backfill;
        });
    }

    /**
     * Coverage of one binding: first and last available day, how much of the asked range was read, and how much the provider
     * could not give. «unavailable» is reported apart and is NEVER counted as read or as zero.
     *
     * @return array<string, mixed>
     */
    public function coverage(ExternalAccount $account, string $projectId): array
    {
        [$first, $last] = $this->stored($account, $projectId);

        $rows = HistoricalBackfillWindow::withoutGlobalScopes()
            ->join('historical_backfills', 'historical_backfills.id', '=', 'historical_backfill_windows.backfill_id')
            ->where('historical_backfills.external_account_id', $account->getKey())
            ->where('historical_backfills.project_id', $projectId)
            ->get(['historical_backfill_windows.window_from', 'historical_backfill_windows.window_to', 'historical_backfill_windows.status']);

        $days = ['done' => 0, 'empty' => 0, 'unavailable' => 0, 'failed' => 0, 'pending' => 0, 'running' => 0];
        foreach ($rows as $w) {
            $days[$w->status] = ($days[$w->status] ?? 0) + (int) $w->window_from->diffInDays($w->window_to) + 1;
        }
        $asked = array_sum($days);
        $read = $days['done'] + $days['empty'];
        $askable = $asked - $days['unavailable'];

        return [
            'first_available_date' => $first,
            'last_available_date' => $last,
            'days' => $days,
            'completeness_pct' => $askable > 0 ? round(100 * $read / $askable, 1) : null,
            'unavailable_days' => $days['unavailable'],
        ];
    }
}
