<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Console;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Metrics\Jobs\HistoricalBackfillJob;
use App\Domains\Metrics\Services\HistoricalBackfillPlanner;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

/**
 * HISTORY-YEAR-001 (Owner 2026-12-31: a report over the whole of 2026 for every client) — the same history read as
 * `history:backfill`, planned for every ad account that actively feeds a running project.
 *
 * Dry run is the default. By default only the days BEFORE what each account already holds are read; `--full` reads every day of
 * the period again, which is what closes a gap in the middle and brings late attribution up to date. One worker reads them, a
 * window of each account in turn, on the history queue: the periodic sync is not delayed.
 */
final class HistoricalBackfillAllCommand extends Command
{
    protected $signature = 'history:backfill-all
        {--from= : First day, YYYY-MM-DD (required)}
        {--to= : Last day, YYYY-MM-DD; only with --full, default yesterday}
        {--tenant= : One workspace only}
        {--full : Read every day of the period, also those already stored}
        {--apply : Write the plans and queue them. Without this the command only prints.}';

    protected $description = 'Plan the historical backfill of every bound ad account from a given day — dry run unless --apply.';

    public function handle(HistoricalBackfillPlanner $planner, AccountAssignment $assignment): int
    {
        $from = $this->day('from');
        if ($from === null) {
            $this->error('--from is required, as YYYY-MM-DD.');

            return self::FAILURE;
        }
        $to = $this->day('to') ?? Carbon::yesterday('Asia/Riyadh');
        $full = (bool) $this->option('full');
        $tenant = $this->option('tenant');

        $accounts = $assignment->scopeToAssigned(ExternalAccount::withoutGlobalScopes()->where('account_type', 'ad_account'))
            ->when(is_string($tenant) && $tenant !== '', static fn ($q) => $q->where('tenant_id', $tenant))
            ->orderBy('provider')->orderBy('id')->get();

        $planned = 0;
        $windows = 0;
        foreach ($accounts as $account) {
            $project = $assignment->projectIdFor($account);
            if ($project === null || ! $assignment->isActivelyAssignedTo($account, $project)) {
                continue;
            }

            $plan = $planner->preview($account, $project, $from, $full ? $to : null);
            if ($plan === null) {
                $this->line(sprintf('  %-11s %s  nothing older to read', $account->provider, $account->getKey()));

                continue;
            }
            $this->line(sprintf('  %-11s %s  %s → %s  %d window(s)', $account->provider, $account->getKey(), $plan['from'], $plan['to'], count($plan['windows'])));
            $planned++;
            $windows += count($plan['windows']);

            if (! $this->option('apply')) {
                continue;
            }

            if ($full) {
                $asked = $planner->request($account, $project, $from, $to);
                if ($asked !== null && $asked['dispatch']) {
                    HistoricalBackfillJob::dispatch((string) $asked['backfill']->id);
                }
            } elseif (($backfill = $planner->create($account, $project, $from)) !== null && $backfill->wasRecentlyCreated) {
                HistoricalBackfillJob::dispatch((string) $backfill->id);
            }
        }

        $this->info(sprintf('%d account(s), %d window(s) of %d bound.', $planned, $windows, $accounts->count()));
        if (! $this->option('apply')) {
            $this->warn('Dry run. Nothing written. Add --apply to plan and queue them.');
        }

        return self::SUCCESS;
    }

    private function day(string $option): ?Carbon
    {
        $value = $this->option($option);

        return is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1 ? Carbon::parse($value) : null;
    }
}
