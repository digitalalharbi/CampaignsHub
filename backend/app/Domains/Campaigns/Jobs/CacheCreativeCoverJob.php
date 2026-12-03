<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Jobs;

use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Services\CoverCache;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * TIKTOK-MEDIA-002 — one creative's cover, fetched off the request path.
 *
 * COVER-JOB-AFTER-COMMIT-001 — handed to the queue only once the write that asked for it has committed. The structure import
 * dispatches this from inside its transaction; a free worker took the job before the commit, read the row as it was before the
 * pass (the earlier cover still marked fresh, or no row at all), did nothing, and the cover waited for the hourly backfill.
 * Production 2026-12-03: a Meta pass read 38 full-size stills at 15:14 UTC and the covers were still the 64px ones at 15:30.
 */
final class CacheCreativeCoverJob implements ShouldQueueAfterCommit
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 2;

    public int $timeout = 60;

    public function __construct(public readonly string $creativeId) {}

    /**
     * A cover that could not be fetched is usually a CDN link that has just expired or a platform
     * that throttled us; a minute later is a different request, the same second is the same refusal.
     *
     * @return list<int>
     */
    public function backoff(): array
    {
        return [60];
    }

    public function handle(CoverCache $covers): void
    {
        $creative = ExternalCreative::withoutGlobalScopes()->find($this->creativeId);
        if ($creative !== null && CoverCache::wanted($creative)) {
            $covers->capture($creative);
        }
    }
}
