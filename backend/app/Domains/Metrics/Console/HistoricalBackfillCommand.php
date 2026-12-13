<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Console;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Metrics\Jobs\HistoricalBackfillJob;
use App\Domains\Metrics\Models\HistoricalBackfill;
use App\Domains\Metrics\Models\HistoricalBackfillWindow;
use App\Domains\Metrics\Services\HistoricalBackfillPlanner;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * HISTORY-BACKFILL-001 — plan, run, pause, resume and retry the historical read of ONE bound ad account.
 *
 * Dry run is the default: it prints the stored range, the windows it would read and what is already settled, and writes nothing.
 * `--apply` writes the plan and queues the first window on the `backfill` queue; each window then queues the next.
 * An account is chosen explicitly (`--account` with its project) so history is opened one account at a time, never by sweep.
 */
final class HistoricalBackfillCommand extends Command
{
    protected $signature = 'history:backfill
        {--account= : The bound ad account (required)}
        {--project= : The project it is bound to (required)}
        {--years= : How many years back, default from config}
        {--from= : Explicit start, YYYY-MM-DD}
        {--to= : Explicit end, YYYY-MM-DD}
        {--apply : Write the plan and queue it. Without this the command only prints.}
        {--pause : Pause the open backfill of this binding}
        {--resume : Resume the paused backfill of this binding}
        {--retry : Put this binding\'s failed windows back to pending and resume}
        {--status : Print coverage and the state of the binding\'s backfills}';

    protected $description = 'Plan or control the historical backfill of one bound ad account — dry run unless --apply.';

    public function handle(HistoricalBackfillPlanner $planner): int
    {
        $accountId = $this->option('account');
        $projectId = $this->option('project');
        if (! is_string($accountId) || $accountId === '' || ! is_string($projectId) || $projectId === '') {
            $this->error('--account and --project are both required: history is opened for one binding at a time.');

            return self::FAILURE;
        }

        $account = ExternalAccount::withoutGlobalScopes()->find($accountId);
        if ($account === null) {
            $this->error('No such account.');

            return self::FAILURE;
        }

        if ($this->option('status')) {
            return $this->status($planner, $account, $projectId);
        }
        if ($this->option('pause') || $this->option('resume') || $this->option('retry')) {
            return $this->control($account, $projectId);
        }

        $from = is_string($this->option('from')) && $this->option('from') !== '' ? Carbon::parse((string) $this->option('from')) : null;
        $to = is_string($this->option('to')) && $this->option('to') !== '' ? Carbon::parse((string) $this->option('to')) : null;
        $years = is_numeric($this->option('years')) ? (int) $this->option('years') : null;

        $plan = $planner->preview($account, $projectId, $from, $to, $years);
        if ($plan === null) {
            $this->info('Nothing older than what is stored: no backfill needed.');

            return self::SUCCESS;
        }
        $this->line(sprintf('account %s (%s)  stored first day: %s', $account->getKey(), $account->provider, $plan['stored_first'] ?? 'none'));
        $this->line(sprintf('would read %s → %s in %d windows (newest first)', $plan['from'], $plan['to'], count($plan['windows'])));

        if (! $this->option('apply')) {
            $this->warn('Dry run. Nothing written. Add --apply to plan and queue it.');

            return self::SUCCESS;
        }

        $backfill = $planner->create($account, $projectId, $from, $to, $years);
        if ($backfill === null) {
            $this->warn('Not queued: the account is not actively assigned to this project, or every window is already settled.');

            return self::FAILURE;
        }
        HistoricalBackfillJob::dispatch((string) $backfill->id);
        $this->info('Queued backfill '.$backfill->id.' on the backfill queue.');

        return self::SUCCESS;
    }

    private function status(HistoricalBackfillPlanner $planner, ExternalAccount $account, string $projectId): int
    {
        $this->line(json_encode($planner->coverage($account, $projectId), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        foreach (HistoricalBackfill::withoutGlobalScopes()->where('external_account_id', $account->getKey())->where('project_id', $projectId)->orderByDesc('created_at')->get() as $b) {
            $counts = HistoricalBackfillWindow::withoutGlobalScopes()->where('backfill_id', $b->id)->selectRaw('status, COUNT(*) AS n')->groupBy('status')->pluck('n', 'status')->all();
            $this->line(sprintf('%s  %s  %s → %s  %s', $b->id, $b->status, $b->horizon_from->toDateString(), $b->horizon_to->toDateString(), json_encode($counts)));
        }

        return self::SUCCESS;
    }

    private function control(ExternalAccount $account, string $projectId): int
    {
        $backfill = HistoricalBackfill::withoutGlobalScopes()->where('external_account_id', $account->getKey())->where('project_id', $projectId)
            ->whereIn('status', ['pending', 'running', 'paused', 'completed'])->orderByDesc('created_at')->first();
        if ($backfill === null) {
            $this->error('No backfill for this binding.');

            return self::FAILURE;
        }

        if ($this->option('pause')) {
            $backfill->forceFill(['status' => 'paused', 'paused_at' => now()])->save();
            $this->info('Paused. The window in flight finishes; no further window is queued.');

            return self::SUCCESS;
        }

        if ($this->option('retry')) {
            DB::table('historical_backfill_windows')->where('backfill_id', $backfill->id)->where('status', HistoricalBackfillWindow::FAILED)
                ->update(['status' => HistoricalBackfillWindow::PENDING, 'attempts' => 0, 'error' => null, 'updated_at' => now()]);
        }

        $backfill->forceFill(['status' => 'pending', 'paused_at' => null, 'finished_at' => null])->save();
        HistoricalBackfillJob::dispatch((string) $backfill->id);
        $this->info('Resumed and queued.');

        return self::SUCCESS;
    }
}
