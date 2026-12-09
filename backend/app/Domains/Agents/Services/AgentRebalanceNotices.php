<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Agents\Models\AgentRebalancePlan;
use App\Domains\Notifications\Services\NotificationDispatcher;
use App\Domains\Projects\Lifecycle\LifecycleNotices;
use App\Domains\Projects\Models\Project;

/**
 * REBALANCE-012 — the one notice of a budget move that did not finish as planned: it stopped after cutting, or it finished with money
 * freed and not raised. Workspace owners, in the bell; deduped per plan and outcome so a repeated pass never posts twice. A budget
 * that stays lower than it was is never left silent.
 */
final class AgentRebalanceNotices
{
    public function __construct(private readonly NotificationDispatcher $dispatcher, private readonly LifecycleNotices $owners) {}

    /** @param  int  $restored  how many executed cuts a request to put back was filed for */
    public function stopped(AgentRebalancePlan $plan, string $reason, int $restored): int
    {
        $project = Project::withoutGlobalScopes()->find($plan->project_id);
        if ($project === null) {
            return 0;
        }
        $cuts = count((array) ($plan->plan['cuts'] ?? []));
        $sent = 0;
        foreach ($this->owners->ownerIds((string) $plan->tenant_id) as $userId) {
            $n = $this->dispatcher->dispatch([
                'tenant_id' => (string) $plan->tenant_id, 'user_id' => $userId, 'client_workspace_id' => $project->client_workspace_id,
                'project_id' => (string) $project->getKey(), 'type' => 'agents.rebalance_stopped', 'severity' => 'warning',
                'title' => 'A budget move between platforms stopped',
                'title_ar' => 'توقفت عملية نقل الميزانية بين المنصات',
                'message' => "The move stopped ({$reason}). {$cuts} cut(s) were planned; {$restored} request(s) to put the budgets back were filed. Check the budgets on the platforms.",
                'message_ar' => "توقفت العملية ({$reason}). كان مخططًا {$cuts} تخفيض، وقُدّم {$restored} طلب لإرجاع الميزانيات. راجع الميزانيات على المنصات.",
                'source' => 'agents', 'entity_type' => 'agent_rebalance_plan', 'entity_id' => (string) $plan->getKey(),
                'dedup_extra' => 'agents.rebalance_stopped:'.$plan->getKey(),
            ]);
            $sent += $n === null ? 0 : 1;
        }

        return $sent;
    }

    /** Finished, but part of what the cuts freed was not raised: the project spends less than approved, never more. */
    public function partial(AgentRebalancePlan $plan): int
    {
        $project = Project::withoutGlobalScopes()->find($plan->project_id);
        if ($project === null) {
            return 0;
        }
        $gap = number_format(max(0.0, $plan->freed - $plan->raised), 2, '.', '');
        $sent = 0;
        foreach ($this->owners->ownerIds((string) $plan->tenant_id) as $userId) {
            $n = $this->dispatcher->dispatch([
                'tenant_id' => (string) $plan->tenant_id, 'user_id' => $userId, 'client_workspace_id' => $project->client_workspace_id,
                'project_id' => (string) $project->getKey(), 'type' => 'agents.rebalance_stopped', 'severity' => 'warning',
                'title' => 'A budget move finished with money not raised',
                'title_ar' => 'انتهت عملية نقل الميزانية وبقي مبلغ لم يُضف',
                'message' => "The cuts ran and were read back, but part of the raises did not run: {$gap} of daily budget was freed and not placed. The project spends less than approved, never more.",
                'message_ar' => "نُفّذت التخفيضات وتُحقق منها، لكن جزءًا من الزيادات لم يُنفَّذ: {$gap} من الميزانية اليومية حُرّرت ولم تُوزَّع. المشروع يصرف أقل من المعتمد، لا أكثر.",
                'source' => 'agents', 'entity_type' => 'agent_rebalance_plan', 'entity_id' => (string) $plan->getKey(),
                'dedup_extra' => 'agents.rebalance_partial:'.$plan->getKey(),
            ]);
            $sent += $n === null ? 0 : 1;
        }

        return $sent;
    }
}
