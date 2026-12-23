<?php

declare(strict_types=1);

namespace App\Domains\Reports\Console;

use App\Domains\Ops\Services\ScheduledRunRows;
use App\Domains\Reports\Services\LiveReportWarmer;
use Illuminate\Console\Command;

/**
 * REPORT-LINK-INSTANT-001 — the live links clients read keep their answer built ahead ({@see LiveReportWarmer}). Every five
 * minutes; does nothing while `REPORTS_LIVE_CACHE_ENABLED` is off.
 */
final class WarmLiveReportsCommand extends Command
{
    protected $signature = 'reports:warm-live-links';

    protected $description = 'Queue a refresh for every live link answer a client asked in the last three days and that is missing or about to age out.';

    public function handle(LiveReportWarmer $warmer): int
    {
        $out = $warmer->warm();
        app(ScheduledRunRows::class)->report($out['queued']);
        $this->info(sprintf('links %d · questions %d · queued %d · already fresh %d · skipped %d', $out['links'], $out['questions'], $out['queued'], $out['fresh'], $out['skipped']));

        return self::SUCCESS;
    }
}
