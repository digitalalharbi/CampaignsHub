<?php

declare(strict_types=1);

namespace App\Domains\Agents\Console;

use App\Domains\Agents\Services\BudgetGuard;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Ops\Services\ScheduledRunRows;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Console\Command;

/**
 * BUDGET-GUARD-001 — the proactive stop. When a project's approved budget, after the spend that is not yet recorded, no longer covers
 * ONE more day of what its campaigns that deliver today are set to spend, each active campaign gets a PAUSE request through the ordinary approval
 * path (a person, or the owner's mandate / ladder where one covers it): the platforms keep spending while the books are a day late, so
 * the pause is asked for before the money is gone, not after. Pausing is the only thing done here: nothing is raised, resumed or
 * restarted, an open request is never filed twice, and a project with no approved amount to measure against is left alone.
 */
final class ProtectBudgets extends Command
{
    protected $signature = 'agents:protect-budgets {--dry-run : Say what would be asked for, ask for nothing}';

    protected $description = 'Ask for a pause on campaigns whose approved budget no longer covers another day.';

    public function handle(BudgetGuard $guard, ProposalService $proposals, TenantContext $tenant): int
    {
        $filed = 0;
        $dry = (bool) $this->option('dry-run');
        $fundings = ProjectFunding::withoutGlobalScopes()->whereNull('voided_at')->get(['project_id', 'tenant_id', 'payment_mode']);

        foreach ($fundings as $funding) {
            if ($funding->openEnded()) {
                continue;
            }
            $tenant->setTenantId((string) $funding->tenant_id);
            $project = Project::withoutGlobalScopes()->find($funding->project_id);
            if ($project === null) {
                continue;
            }
            $reading = $guard->reading($project);
            if (! $guard->cannotCoverAnotherDay($reading)) {
                continue;
            }

            // BUDGET-GUARD-002 — only campaigns that can deliver today: an ended or not-yet-started one is not asked to pause.
            $campaigns = $guard->deliveringToday($project);
            foreach ($campaigns as $campaign) {
                $line = sprintf('  project %s campaign %s', $project->getKey(), $campaign->external_id);
                if ($dry) {
                    $this->line($line.' — would ask for a pause');

                    continue;
                }
                $proposal = $proposals->propose($project, 'budget_guard', null, [
                    'provider' => (string) $campaign->provider, 'external_account_id' => (string) $campaign->external_account_id,
                    'target_type' => 'campaign', 'target_external_id' => (string) $campaign->external_id, 'action' => 'pause',
                    'reason' => 'الميزانية المعتمدة بعد الصرف غير المسجل لا تكفي ليومٍ إضافي من إنفاق الحملات النشطة.',
                    'evidence' => ['budget_guard' => array_intersect_key($reading, array_flip(['remaining', 'safety_reserve', 'committed_daily', 'unrecorded', 'unrecorded_days', 'last_spend_day', 'campaigns_not_delivering', 'available']))],
                ]);
                $filed += $proposal->wasRecentlyCreated ? 1 : 0;
            }
        }

        app(ScheduledRunRows::class)->report($filed);
        $this->line(sprintf('  %d pause request(s) filed.', $filed));

        return self::SUCCESS;
    }
}
