<?php

declare(strict_types=1);

namespace App\Domains\Agents\Console;

use App\Domains\Agents\Services\ProposalService;
use App\Domains\Ops\Services\ScheduledRunRows;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

/**
 * PROPOSAL-LIFECYCLE-001 — a pending request past its window is closed as `expired` (with a log line), never left to pile up.
 * Nothing is executed and nothing is deleted.
 */
final class ExpireStaleProposals extends Command
{
    protected $signature = 'agents:expire-proposals {--now= : Treat this ISO time as now}';

    protected $description = 'Close pending agent requests whose window has passed.';

    public function handle(ProposalService $proposals): int
    {
        $now = $this->option('now') !== null ? Carbon::parse((string) $this->option('now')) : Carbon::now();
        $closed = $proposals->expireStale($now);

        app(ScheduledRunRows::class)->report($closed);
        $this->line(sprintf('  %d pending request(s) past their window closed.', $closed));

        return self::SUCCESS;
    }
}
