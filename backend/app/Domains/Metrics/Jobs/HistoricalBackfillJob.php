<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Jobs;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Domains\Integrations\Support\ProviderRateBudget;
use App\Domains\Metrics\Enums\SyncRunStatus;
use App\Domains\Metrics\Models\HistoricalBackfill;
use App\Domains\Metrics\Models\HistoricalBackfillWindow;
use App\Domains\Metrics\Services\AccountMetricsSyncer;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\MaxAttemptsExceededException;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Queue\SerializesModels;
use Illuminate\Queue\TimeoutExceededException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * HISTORY-BACKFILL-001 — reads ONE window of a backfill through the ordinary sync, then queues the next.
 *
 * One window at a time per account, on the `backfill` queue, so history never waits for or delays the periodic sync. It reuses
 * `AccountMetricsSyncer` (chunked, idempotent upsert on account/campaign/date/metric — a re-read never duplicates), re-proves the
 * account is still actively assigned to THIS project before every fetch, and honours the provider's rate budget by deferring.
 *
 * Meta `source=backfill` and NOT `first_sync`: a historical window must never be judged as «the first data has arrived».
 */
final class HistoricalBackfillJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    /** How long one delivery may hold the backfill: the history worker's own timeout. */
    private const LOCK_SECONDS = 900;

    public int $tries = 8;

    public int $maxExceptions = 3;

    /** HISTORY-YEAR-001 — a window that outlives its worker does so again: it is not repeated whole, `failed()` splits it. */
    public bool $failOnTimeout = true;

    public function __construct(public readonly string $backfillId)
    {
        $this->onQueue((string) config('integrations.historical.queue', 'backfill'));
    }

    /**
     * One delivery at a time per backfill. Not `ShouldBeUnique`: a job queues its own successor, and a held unique lock would drop it.
     *
     * @return list<object>
     */
    public function middleware(): array
    {
        return [(new WithoutOverlapping('history-backfill:'.$this->backfillId))->dontRelease()->expireAfter(self::LOCK_SECONDS)];
    }

    /** @return list<int> */
    public function backoff(): array
    {
        return [60, 300];
    }

    public function handle(AccountMetricsSyncer $syncer, TenantContext $tenant, AccountAssignment $assignment): void
    {
        $backfill = HistoricalBackfill::withoutGlobalScopes()->find($this->backfillId);
        if ($backfill === null || in_array($backfill->status, ['paused', 'completed', 'cancelled'], true)) {
            return;
        }

        $account = ExternalAccount::withoutGlobalScopes()->find($backfill->external_account_id);
        $projectId = (string) $backfill->project_id;
        if ($account === null || ! $assignment->isActivelyAssignedTo($account, $projectId)) {
            // Work that is no longer authorised: stop, and say so on the plan. Nothing is fetched.
            $backfill->forceFill(['status' => 'paused', 'paused_at' => now(), 'meta' => [...(array) $backfill->meta, 'paused_reason' => 'account_not_actively_assigned']])->save();

            return;
        }

        $tenant->setTenantId((string) $account->tenant_id);

        $window = HistoricalBackfillWindow::withoutGlobalScopes()
            ->where('backfill_id', $backfill->id)->whereIn('status', [HistoricalBackfillWindow::PENDING, HistoricalBackfillWindow::RUNNING])
            ->orderByDesc('window_to')->first();

        if ($window === null) {
            $this->finish($backfill, $account, $projectId);

            return;
        }

        $budget = app(ProviderRateBudget::class);
        $connectionId = (string) $account->provider_connection_id;
        $budget->beginJob($connectionId);
        $deferred = $budget->delayFor((string) $account->provider, $connectionId);
        if ($deferred !== null) {
            $this->release($deferred);

            return;
        }

        $backfill->forceFill(['status' => 'running', 'started_at' => $backfill->started_at ?? now()])->save();
        $window->forceFill(['status' => HistoricalBackfillWindow::RUNNING, 'attempts' => $window->attempts + 1])->save();

        $run = $budget->enforcing(fn () => $syncer->sync(
            $account,
            Carbon::parse($window->window_from->toDateString()),
            Carbon::parse($window->window_to->toDateString()),
            ['source' => 'backfill', 'backfill' => true, 'history_backfill_id' => (string) $backfill->id],
        ));

        $status = (string) $run->status;
        $error = $run->error !== null ? mb_substr((string) $run->error, 0, 500) : null;

        if ($status === SyncRunStatus::Failed->value) {
            $transient = $budget->failureKind($connectionId);
            if ($transient !== null) {
                // A rate limit or an outage is not an answer about the history: put the window back and wait.
                $window->forceFill(['status' => HistoricalBackfillWindow::PENDING, 'attempts' => max(0, $window->attempts - 1), 'error' => $error])->save();
                $this->release($budget->delayFor((string) $account->provider, $connectionId) ?? 300);

                return;
            }
            if ($this->refusesThatFarBack($error)) {
                $this->markUnavailableFrom($backfill, $window, $error);
            } else {
                $final = $window->attempts >= (int) config('integrations.historical.max_attempts', 3);
                $window->forceFill([
                    'status' => $final ? HistoricalBackfillWindow::FAILED : HistoricalBackfillWindow::PENDING,
                    'error' => $error, 'metric_sync_run_id' => $run->id, 'finished_at' => $final ? now() : null,
                ])->save();
            }
        } else {
            $rows = (int) $run->metrics_upserted;
            $window->forceFill([
                // A successful answer with nothing in it is a confirmed zero; any stored row makes it «done».
                'status' => $rows > 0 ? HistoricalBackfillWindow::DONE : HistoricalBackfillWindow::EMPTY,
                'rows_found' => $rows, 'metric_sync_run_id' => $run->id, 'error' => null, 'finished_at' => now(),
            ])->save();
        }

        self::dispatch((string) $backfill->id)->delay(now()->addSeconds(5));
    }

    /**
     * HISTORY-YEAR-001 — the queue gave up on this delivery: the plan goes on.
     *
     * The window that was being read is split in two when it can be (a busy account's month may not fit a worker's fifteen
     * minutes) and marked failed when it cannot; then the next window is queued. Without this a killed worker left the backfill
     * «running» for ever with nobody reading it.
     */
    public function failed(?Throwable $exception): void
    {
        $backfill = HistoricalBackfill::withoutGlobalScopes()->find($this->backfillId);
        if ($backfill === null || in_array($backfill->status, ['paused', 'completed', 'cancelled'], true)) {
            return;
        }

        $error = mb_substr('The read did not finish: '.(ProviderErrorText::forStorage($exception?->getMessage()) ?? 'the worker stopped it.'), 0, 500);
        $window = HistoricalBackfillWindow::withoutGlobalScopes()->where('backfill_id', $backfill->id)
            ->where('status', HistoricalBackfillWindow::RUNNING)->orderByDesc('window_to')->first();

        if ($window !== null) {
            $days = (int) $window->window_from->diffInDays($window->window_to) + 1;
            $tooLong = $exception === null || $exception instanceof TimeoutExceededException || $exception instanceof MaxAttemptsExceededException;
            if ($tooLong && $days > 1) {
                $first = $window->window_from->copy();
                $middle = $first->copy()->addDays(intdiv($days, 2) - 1);
                // The row moves before its first half is written: one backfill holds one window per start day.
                $window->forceFill(['window_from' => $middle->copy()->addDay()->toDateString(), 'status' => HistoricalBackfillWindow::PENDING, 'attempts' => 0, 'error' => $error])->save();
                HistoricalBackfillWindow::withoutGlobalScopes()->create([
                    'tenant_id' => $window->tenant_id, 'backfill_id' => $backfill->id,
                    'window_from' => $first->toDateString(), 'window_to' => $middle->toDateString(),
                ]);
            } else {
                $window->forceFill(['status' => HistoricalBackfillWindow::FAILED, 'error' => $error, 'finished_at' => now()])->save();
            }
        }

        // Past the overlap lock the dead delivery may still hold, or the successor would be dropped as its twin.
        self::dispatch((string) $backfill->id)->delay(now()->addSeconds(self::LOCK_SECONDS + 30));
    }

    /** A provider that rejects the start date as too old is saying «not available», which is not «zero». */
    private function refusesThatFarBack(?string $error): bool
    {
        return $error !== null && preg_match('/(too old|retention|out of range|date range|beyond|37 months|maximum.*(days|months|years)|start.?date.*(invalid|before)|invalid.*(start|since|date))/i', $error) === 1;
    }

    /** Every window from this one back is out of the provider's reach, so none of them is asked again. */
    private function markUnavailableFrom(HistoricalBackfill $backfill, HistoricalBackfillWindow $window, ?string $error): void
    {
        HistoricalBackfillWindow::withoutGlobalScopes()
            ->where('backfill_id', $backfill->id)
            ->whereIn('status', [HistoricalBackfillWindow::PENDING, HistoricalBackfillWindow::RUNNING])
            ->where('window_to', '<=', $window->window_to->toDateString())
            ->update(['status' => HistoricalBackfillWindow::UNAVAILABLE, 'error' => $error, 'finished_at' => now(), 'updated_at' => now()]);
    }

    private function finish(HistoricalBackfill $backfill, ExternalAccount $account, string $projectId): void
    {
        $range = DB::table('daily_metrics')
            ->where('project_id', $projectId)->where('external_account_id', $account->getKey())
            ->selectRaw('MIN(metric_date) AS a, MAX(metric_date) AS b')->first();

        $failed = HistoricalBackfillWindow::withoutGlobalScopes()->where('backfill_id', $backfill->id)->where('status', HistoricalBackfillWindow::FAILED)->count();

        $backfill->forceFill([
            'status' => 'completed', 'finished_at' => now(),
            'first_available_date' => $range?->a !== null ? substr((string) $range->a, 0, 10) : null,
            'last_available_date' => $range?->b !== null ? substr((string) $range->b, 0, 10) : null,
            'meta' => [...(array) $backfill->meta, 'failed_windows' => $failed],
        ])->save();
    }
}
