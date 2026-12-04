<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Notifications\Services\NotificationDispatcher;
use App\Domains\Projects\Lifecycle\LifecycleNotices;
use App\Domains\Projects\Models\Project;

/**
 * AGENTS-VERIFY-001 — the one notice of the read-back: an executed change the platform still does not show after the last re-read.
 *
 * Workspace owners only, in the bell; a verified or unverifiable change says nothing (the proposal's log carries it). Deduped per
 * proposal, so a retried job never posts twice.
 */
final class AgentVerifyNotices
{
    public function __construct(private readonly NotificationDispatcher $dispatcher, private readonly LifecycleNotices $owners) {}

    public function mismatch(ActionProposal $proposal): int
    {
        $project = Project::withoutGlobalScopes()->find($proposal->project_id);
        if ($project === null) {
            return 0;
        }
        $what = $proposal->action.' · '.$proposal->provider.' '.$proposal->target_type.' '.$proposal->target_external_id;
        $sent = 0;
        foreach ($this->owners->ownerIds((string) $proposal->tenant_id) as $userId) {
            $n = $this->dispatcher->dispatch([
                'tenant_id' => (string) $proposal->tenant_id,
                'user_id' => $userId,
                'client_workspace_id' => $project->client_workspace_id,
                'project_id' => (string) $project->getKey(),
                'type' => 'agents.mismatch',
                'severity' => 'warning',
                'title' => 'An executed change is not showing on the platform',
                'title_ar' => 'تغيير نُفّذ ولا تظهر نتيجته على المنصة',
                'message' => "The platform answered the change with success, but reading it back three times shows something else: {$what}. Check it on the platform.",
                'message_ar' => "ردّت المنصة على التغيير بالنجاح، لكن قراءته بعد ذلك ثلاث مرات تُظهر غير ذلك: {$what}. راجعه على المنصة.",
                'source' => 'agents',
                'entity_type' => 'action_proposal',
                'entity_id' => (string) $proposal->getKey(),
                'dedup_extra' => 'agents.mismatch:'.$proposal->getKey(),
            ]);
            $sent += $n === null ? 0 : 1;
        }

        return $sent;
    }
}
