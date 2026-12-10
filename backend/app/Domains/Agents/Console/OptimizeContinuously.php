<?php

declare(strict_types=1);

namespace App\Domains\Agents\Console;

use App\Domains\Agents\Models\AgentExecutionMandate;
use App\Domains\Agents\Models\AgentRebalancePlan;
use App\Domains\Agents\Services\RebalanceRunner;
use App\Domains\Ops\Services\ScheduledRunRows;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Models\User;
use DomainException;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * CONTINUOUS-015 — the cycle: analyse, move, read back, wait, measure again. For every project whose active mandate asks for it
 * (`continuous`, and it covers `set_daily_budget`), once the last move is `continuous_every_days` old and none is running, the budget
 * move is planned on the days already complete and started in the name of whoever granted the mandate. Every change in it is an
 * ordinary request: the mandate's limits, the owner's spend caps and the read-back all apply, and a move that cannot start (a platform
 * that will not execute, numbers that moved, nothing worth moving) is recorded and tried again at the next interval, never forced.
 */
final class OptimizeContinuously extends Command
{
    protected $signature = 'agents:optimize-continuously';

    protected $description = 'Plan and start a budget move for projects whose mandate keeps them balanced on its own.';

    public function handle(RebalanceRunner $runner, TenantContext $tenant): int
    {
        $started = 0;
        $mandates = AgentExecutionMandate::withoutGlobalScopes()->where('continuous', true)->whereNull('revoked_at')->where('expires_at', '>', Carbon::now())->get();
        foreach ($mandates as $mandate) {
            if (! in_array('set_daily_budget', (array) $mandate->actions, true) || AgentExecutionMandate::activeFor((string) $mandate->project_id)?->getKey() !== $mandate->getKey()) {
                continue;
            }
            $tenant->setTenantId((string) $mandate->tenant_id);
            $project = Project::withoutGlobalScopes()->find($mandate->project_id);
            $by = User::query()->find($mandate->granted_by);
            if ($project === null || $by === null || $this->notDue((string) $project->getKey(), (int) $mandate->continuous_every_days)) {
                continue;
            }
            try {
                $plan = $runner->draft($project, $by);
                if ($plan->status === AgentRebalancePlan::PLANNED) {
                    $runner->start($plan, $by, $plan->plan_hash);
                    $started++;
                }
            } catch (DomainException $e) {
                // Recorded on the plan row that was drafted (it stays «planned»), tried again at the next interval.
                AgentRebalancePlan::withoutGlobalScopes()->where('project_id', $project->getKey())->where('status', AgentRebalancePlan::PLANNED)->latest('created_at')->limit(1)->update(['note' => 'not_started: '.mb_substr($e->getMessage(), 0, 200)]);
            } catch (Throwable $e) {
                report($e);
            }
        }

        app(ScheduledRunRows::class)->report($started);
        $this->line(sprintf('  %d budget move(s) started.', $started));

        return self::SUCCESS;
    }

    /** A move is running, or the last one was drafted less than `$days` days ago. */
    private function notDue(string $projectId, int $days): bool
    {
        $last = AgentRebalancePlan::withoutGlobalScopes()->where('project_id', $projectId)->latest('created_at')->first();
        if ($last === null) {
            return false;
        }

        return in_array($last->status, AgentRebalancePlan::LIVE, true) || $last->created_at->gt(Carbon::now()->subDays(max(1, $days)));
    }
}
