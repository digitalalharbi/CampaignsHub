<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Console;

use App\Domains\Commerce\Jobs\WarmStoreAnswerJob;
use App\Domains\Commerce\Support\StoreResponseCache;
use App\Domains\Ops\Services\ScheduledRunRows;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * STORE-WARM-001 — the analytics store windows read in the last three days are kept built ahead, so a reader's first open of
 * the day — «آخر 7 أيام» after midnight, the month so far — is served from a kept copy instead of building for 4–7 s.
 *
 * Every ten minutes it queues a build for each noted window whose kept copy is missing or older than fifteen minutes, so a
 * copy never ages past the half hour a reader is served from (StoreResponseCache::STALE_SECONDS). Builds run on the niced
 * `live-refresh` worker, one per answer. Does nothing while the store cache is off. Only projects that still exist are warmed.
 */
final class WarmStoreAnswersCommand extends Command
{
    /** A kept copy younger than this is left as it is. */
    public const WARM_AFTER_SECONDS = 900;

    protected $signature = 'store:warm-answers';

    protected $description = 'Queue a build for every analytics store window read in the last three days whose kept copy is missing or about to age out.';

    public function handle(StoreResponseCache $cache): int
    {
        if (! (bool) config('commerce.response_cache.enabled')) {
            $this->info('store cache off: nothing to warm');

            return self::SUCCESS;
        }

        $read = $cache->readProjects();
        $live = $read === [] ? [] : DB::table('projects')->whereIn('id', array_keys($read))->whereNull('deleted_at')->pluck('tenant_id', 'id')->all();

        $out = ['projects' => 0, 'windows' => 0, 'queued' => 0, 'fresh' => 0];
        foreach ($read as $projectId => $tenantId) {
            if (($live[$projectId] ?? null) !== $tenantId) {
                continue;
            }
            $out['projects']++;
            foreach ($cache->readWindows($projectId) as $w) {
                $out['windows']++;
                if (! $cache->due($w['endpoint'], $tenantId, $projectId, $w['from'], $w['to'], $w['params'], self::WARM_AFTER_SECONDS)) {
                    $out['fresh']++;

                    continue;
                }
                WarmStoreAnswerJob::dispatch($tenantId, $projectId, $w['endpoint'], $w['from']->toDateString(), $w['to']->toDateString(), $w['params']);
                $out['queued']++;
            }
        }

        app(ScheduledRunRows::class)->report($out['queued']);
        $this->info(sprintf('projects %d · windows %d · queued %d · already fresh %d', $out['projects'], $out['windows'], $out['queued'], $out['fresh']));

        return self::SUCCESS;
    }
}
