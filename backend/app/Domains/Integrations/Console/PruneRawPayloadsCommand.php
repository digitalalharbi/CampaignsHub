<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Console;

use App\Domains\Integrations\Models\IntegrationRawPayload;
use App\Domains\Ops\Services\ScheduledRunRows;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

/**
 * INTEG-RAW-001 — retention, so the audit trail does not become the database.
 *
 * Raw payloads are the biggest thing a sync writes and the least often read. Kept for ever they grow
 * without bound; deleted immediately they answer none of the questions they exist for. Ninety days is
 * the window in which somebody actually disputes a figure or notices a mapping bug.
 *
 * RAW-RETENTION-30-001 (Owner decision 2026-11-19): thirty days. Ninety days of Snapchat and TikTok
 * responses had grown the table to 4.9 GB (two thirds of the database) on a host with an 80%-full
 * disk. Thirty days still covers every window `integrations:diagnose` reads (it looks back 29 days).
 *
 * Deleted in batches rather than one statement, because a single delete over months of payloads takes
 * a lock long enough to be noticed by everything else using the table.
 */
final class PruneRawPayloadsCommand extends Command
{
    protected $signature = 'integrations:prune-raw {--days=30 : Keep payloads newer than this}';

    protected $description = 'Delete retained platform payloads older than the retention window.';

    public function handle(): int
    {
        $cutoff = Carbon::now()->subDays(max(1, (int) $this->option('days')));
        $deleted = 0;

        do {
            /*
             * RAW-PRUNE-INDEX-WALK-001 — oldest first, so the batch is read off the `fetched_at` index.
             *
             * Without an order the planner took «any 1000 rows older than the cutoff» as a sequential scan with a limit: on
             * Production each batch read took 5.4 s on average (2026-12-03, five batches) over a 4.7 GB table whose old rows
             * are a thin slice of it. Ordered by the indexed column the first 1000 entries of the index are the answer.
             */
            $batch = IntegrationRawPayload::withoutGlobalScopes()
                ->where('fetched_at', '<', $cutoff)
                ->orderBy('fetched_at')
                ->limit(1000)
                ->pluck('id');

            if ($batch->isEmpty()) {
                break;
            }

            $deleted += IntegrationRawPayload::withoutGlobalScopes()->whereIn('id', $batch)->delete();
        } while (true);

        /*
         * AUTOMATION-FIRST-OPERATIONS-001 — the count the ledger is supposed to hold.
         *
         * The payloads deleted — the only rows a prune touches.
         *
         * The number was already computed and already printed to a terminal nobody is watching at
         * 04:00, while `scheduled_runs.rows_affected` stayed null — so the ops page could say the run
         * SUCCEEDED without being able to say whether it did anything.
         */
        app(ScheduledRunRows::class)->report($deleted);

        $this->info("Pruned {$deleted} raw payload(s) older than {$cutoff->toDateString()}.");

        return self::SUCCESS;
    }
}
