<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Jobs;

use App\Domains\Commerce\Services\StoreSyncer;
use App\Domains\Commerce\Services\StoreSyncQueue;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationSyncRun;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

/**
 * COMMERCE-001 — one queued job per store per window. Ids only, so a retry reads current state.
 */
final class SyncStoreJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 3;

    /**
     * STORE-SYNC-BOUNDED-001 — under the worker's 900 s, and a timeout fails the run with its reason instead of retrying
     * the same read into the same wall while the run reads «running».
     */
    public int $timeout = 870;

    public bool $failOnTimeout = true;

    public int $uniqueFor = 3600;

    /**
     * @return list<int>
     */
    public function backoff(): array
    {
        return [60, 300];
    }

    /**
     * The window is part of the key, so a backfill of last quarter does not queue behind the hourly
     * sweep and a re-sync of the SAME window is refused as the duplicate it is.
     */
    public function uniqueId(): string
    {
        return "sync-store:{$this->storeId}:{$this->from}:{$this->to}";
    }

    /** @param array<string,mixed> $meta */
    public function __construct(
        private readonly string $storeId,
        private readonly string $from,
        private readonly string $to,
        private readonly array $meta = [],
    ) {
        // PERF-SYNC-ISOLATION-001 — provider syncs run on their own, serialised queue, never beside a user's request.
        $this->onQueue('sync');
    }

    public function handle(StoreSyncer $syncer, TenantContext $tenant, AccountAssignment $assignment): void
    {
        $store = ExternalAccount::withoutGlobalScopes()->find($this->storeId);

        if ($store === null) {
            return; // deleted between enqueue and run
        }

        /*
         * RUNTIME-100 §29 — the worker re-proves its scope, exactly as the ad-platform workers do.
         *
         * The sweep decided this store was assigned when it queued the job. Queues are not
         * instantaneous and retries can be hours late, so by now the merchant may have detached it or
         * the authorisation may have been revoked. Filtering only at enqueue means detaching stops
         * the NEXT sweep and does nothing about the jobs already in the queue — which then read a
         * merchant's orders after they asked us to stop.
         *
         * Returning silently is right: this is not a failure to record, it is work that is no longer
         * authorised.
         */
        if (! $assignment->isActivelyAssigned($store)) {
            // SALLA-SYNC-RUN-001 — the queued row says why nothing was read, instead of staying «queued».
            $this->closeRun('awaiting_assignment', 'This store is not assigned to a project, so nothing was read. Assign it to a project, then sync.');

            return;
        }

        $tenant->setTenantId($store->tenant_id);

        /*
         * STORE-SYNC-BOUNDED-001 — Production 2026-12-22: Karam Alnakhil's 22-day read ran past the worker's 900 s timeout,
         * was killed and retried, and its run stayed «running» while no order landed. A job now reads the newest week of its
         * window and hands the rest, older, to a job of its own that reads orders only (products, customers and carts are
         * not windowed by the platform, so the newest week has already read them). The chain stops at the window's start.
         */
        /*
         * STORE-SYNC-CHAIN-ROBUST-001 — Production 2026-12-22 15:29–16:06: the newest week landed (1,054 records), then the next
         * week's job was started three times and never closed its run, and since the next piece was queued only after a success,
         * every older day stayed unread. An older piece now reads ONE day (a busy store's day is a few hundred orders and their
         * details, well inside the timeout), the next piece is queued even when this one fails, so one failed day never stops
         * the days behind it, and every piece carries its own run row, so a failure is closed with its reason instead of «running».
         */
        $ordersOnly = (bool) ($this->meta['orders_only'] ?? false);
        $pieces = StoreSyncQueue::windows(
            Carbon::parse($this->from),
            Carbon::parse($this->to)->endOfDay(),
            $ordersOnly ? 1 : StoreSyncQueue::CHUNK_DAYS,
        );
        [$start, $end] = $pieces[0];

        try {
            $syncer->sync($store, $start, $end, $this->meta);
        } finally {
            if (count($pieces) > 1) {
                $rest = $this->meta;
                unset($rest['run_id'], $rest['continues']);
                $run = new IntegrationSyncRun;
                $run->forceFill([
                    'tenant_id' => $store->tenant_id,
                    'provider_connection_id' => $store->provider_connection_id,
                    'type' => 'commerce',
                    'status' => 'queued',
                    'started_at' => Carbon::now(),
                ])->save();

                self::dispatch(
                    $this->storeId,
                    $this->from,
                    $start->copy()->subDay()->toDateString(),
                    $rest + ['orders_only' => true, 'run_id' => (string) $run->getKey()],
                );
            }
        }
    }

    /** A job that exhausted its attempts closes its queued run as failed, with the reason. */
    public function failed(\Throwable $e): void
    {
        $this->closeRun('failed', $e->getMessage());
    }

    private function closeRun(string $status, string $error): void
    {
        $runId = $this->meta['run_id'] ?? null;
        if (! is_string($runId)) {
            return;
        }

        IntegrationSyncRun::withoutGlobalScopes()->whereKey($runId)->whereIn('status', ['queued', 'running'])->update([
            'status' => $status,
            'error' => ProviderErrorText::forStorage($error),
            'finished_at' => Carbon::now(),
        ]);
    }
}
