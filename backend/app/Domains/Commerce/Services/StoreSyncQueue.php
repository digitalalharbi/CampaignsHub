<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Services;

use App\Domains\Commerce\Console\SyncStoresCommand;
use App\Domains\Commerce\Jobs\SyncStoreJob;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationSyncRun;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\Services\AccountAssignment;
use Illuminate\Support\Carbon;

/**
 * Queue one store read the way the store page's button does — a `queued` run row first, then the job.
 *
 * The row is what makes the card say «queued → running → success / failed» instead of nothing: the job
 * carries the run id and closes it. One place, because the sync button and a fresh assignment both need
 * the same two steps, and a second copy is how one of them ends up without the row.
 */
final class StoreSyncQueue
{
    /**
     * The window a first read covers, in days — the most {@see queue()} allows, so a store linked today opens
     * with six months of sales instead of three (STORE-LATEST-DATA-001). Products are read whole whatever the window.
     */
    public const BACKFILL_DAYS = 180;

    /** The hourly sweep's window ({@see SyncStoresCommand}): an order settles within it. */
    public const SWEEP_DAYS = 14;

    public function queue(ExternalAccount $store, int $days, string $source): IntegrationSyncRun
    {
        $from = Carbon::now()->subDays(max(1, min($days, 180)))->startOfDay();

        $run = new IntegrationSyncRun;
        $run->forceFill([
            'tenant_id' => $store->tenant_id,
            'provider_connection_id' => $store->provider_connection_id,
            'type' => 'commerce',
            'status' => 'queued',
            'started_at' => Carbon::now(),
        ])->save();

        SyncStoreJob::dispatch(
            (string) $store->getKey(),
            $from->toDateString(),
            Carbon::now()->endOfDay()->toDateString(),
            ['source' => $source, 'run_id' => (string) $run->getKey()],
        );

        return $run;
    }

    /** Days one store job reads (STORE-SYNC-BOUNDED-001): a busy store's week fits one worker's timeout. */
    public const CHUNK_DAYS = 7;

    /**
     * The window cut into weeks, newest first; the last piece may be shorter.
     *
     * @return list<array{0: Carbon, 1: Carbon}>
     */
    public static function windows(Carbon $from, Carbon $to, int $days = self::CHUNK_DAYS): array
    {
        $out = [];
        $end = $to->copy();
        $first = $from->copy()->startOfDay();

        while ($end->gte($first) && count($out) < 60) {
            $start = $end->copy()->subDays(max(1, $days) - 1)->startOfDay();
            if ($start->lt($first)) {
                $start = $first->copy();
            }
            $out[] = [$start, $end->copy()];
            $end = $start->copy()->subDay()->endOfDay();
        }

        return $out;
    }

    /**
     * STORE-RELINK-SYNC-001 — a new consent reads the stores this connection already feeds, at once.
     *
     * Production, 2026-12-10: Zid was reconnected from the store card at 09:36 Riyadh and the connection went back to
     * `connected`, but nothing was read: the cards kept the last failed run («أعِد الربط») beside a «زامن» button until the
     * hourly sweep. A reconnect is the moment the person is looking at the card, so every active store the connection already
     * feeds a project is queued here, the way the button queues it.
     *
     * The window starts a day before the store's last good read (fourteen days at least, the sweep's own window, at most
     * {@see BACKFILL_DAYS}), so the days the authorisation was refused are read back rather than skipped. A store discovered
     * by this consent and not yet assigned is inventory, and is not read: its first read is the assignment's.
     *
     * @return int how many stores were queued
     */
    public function queueAssigned(ProviderConnection $connection, string $source): int
    {
        if ($connection->status !== 'connected') {
            return 0;
        }

        $stores = ExternalAccount::withoutGlobalScopes()
            ->where('provider_connection_id', $connection->getKey())
            ->where('account_type', 'store')
            ->where('status', 'active')
            ->tap(fn ($q) => app(AccountAssignment::class)->scopeToAssigned($q))
            ->orderBy('id')
            ->get();

        foreach ($stores as $store) {
            $since = $store->last_synced_at === null ? null : Carbon::parse($store->last_synced_at);
            $gap = $since === null ? self::BACKFILL_DAYS : (int) floor(abs($since->diffInDays(Carbon::now()))) + 1;

            $this->queue($store, max(self::SWEEP_DAYS, min($gap, self::BACKFILL_DAYS)), $source);
        }

        return $stores->count();
    }
}
