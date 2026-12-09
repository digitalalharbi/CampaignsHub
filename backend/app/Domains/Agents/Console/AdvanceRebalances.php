<?php

declare(strict_types=1);

namespace App\Domains\Agents\Console;

use App\Domains\Agents\Models\AgentRebalancePlan;
use App\Domains\Agents\Services\RebalanceRunner;
use App\Domains\Ops\Services\ScheduledRunRows;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Console\Command;

/**
 * REBALANCE-011 — a running budget move is carried one step further: its cuts read back, then its raises asked for, then closed.
 * Nothing is started here and nothing is raised before every cut has been read back from its platform.
 */
final class AdvanceRebalances extends Command
{
    protected $signature = 'agents:advance-rebalances';

    protected $description = 'Carry running cross-platform budget moves one step further.';

    public function handle(RebalanceRunner $runner, TenantContext $tenant): int
    {
        $moved = 0;
        foreach (AgentRebalancePlan::withoutGlobalScopes()->whereIn('status', AgentRebalancePlan::LIVE)->orderBy('started_at')->limit(50)->get() as $plan) {
            $tenant->setTenantId((string) $plan->tenant_id);
            $before = $plan->status;
            $after = $runner->advance($plan)->status;
            $moved += $before === $after ? 0 : 1;
        }

        app(ScheduledRunRows::class)->report($moved);
        $this->line(sprintf('  %d budget move(s) advanced.', $moved));

        return self::SUCCESS;
    }
}
