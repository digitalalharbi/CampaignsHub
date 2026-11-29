<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Support;

use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Services\ClientScopeResolver;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * NOTIFY-REACH-GATE-001 — Owner 2026-11-29: «الاشعارات وكل شيء احتاج عزل 100% وفق صلاحيات كل عضو فقط».
 *
 * Every producer of a notification is meant to choose its recipients inside their reach (DigestScope, FundingNotifier,
 * AlertRuleRecipients…), but the one door every notification passes — `NotificationDispatcher::dispatch` — did not check
 * it again. A producer that named the wrong person would have put another client's project in his bell and his inbox.
 *
 * This is that door's own check, the same ceiling the pages apply (`ProjectReach`): the person must hold an active
 * membership of the workspace; a membership naming projects reaches only those; one naming clients reaches only their
 * projects; an agency member with neither reaches a client only with `clients.view_all`, as its owner, or as a member of
 * the client's team. A notification that names no project and no client is a workspace notice and passes.
 * Fail closed: a notification about a project or client reaches nobody without an active membership.
 */
final class NotificationReach
{
    public function allows(int $userId, string $tenantId, ?string $projectId, ?string $clientId): bool
    {
        $user = User::query()->find($userId);
        if ($user === null) {
            return false;
        }
        if ($user->is_platform_admin === true) {
            return true;
        }
        // A workspace notice names no project and no client: nothing of another client can leak through it.
        if ($projectId === null && $clientId === null) {
            return true;
        }

        $membership = Membership::query()->with('scopes')
            ->where('user_id', $userId)->where('tenant_id', $tenantId)->where('status', 'active')
            ->orderByRaw("CASE WHEN portal = 'agency' THEN 0 ELSE 1 END")->first();
        if ($membership === null) {
            return false;
        }

        // The workspace's owner reaches every project of it — the membership that owns the workspace, or the owner preset.
        if ((string) $membership->role === 'owner' || $user->hasRole(WorkspaceRolePresets::OWNER)) {
            return $projectId === null || Project::withoutGlobalScopes()->where('id', $projectId)->where('tenant_id', $tenantId)->exists();
        }

        if ($projectId !== null) {
            $owner = Project::withoutGlobalScopes()->where('id', $projectId)->where('tenant_id', $tenantId)->value('client_workspace_id');
            if ($owner === null && ! Project::withoutGlobalScopes()->where('id', $projectId)->where('tenant_id', $tenantId)->exists()) {
                return false; // a project of another workspace, or none
            }
            $clientId = $owner !== null ? (string) $owner : $clientId;

            $projects = $membership->projectScopeIds();
            if ($projects !== [] && ! in_array($projectId, $projects, true)) {
                return false;
            }
        }

        $named = $membership->clientScopeIds();
        if ($named !== []) {
            return $clientId !== null && in_array($clientId, $named, true);
        }
        if ($membership->projectScopeIds() !== []) {
            return true;
        }
        if ($membership->portal !== Portal::Agency || $clientId === null) {
            return true; // an advertiser's own workspace, or a project with no client
        }
        if ($user->hasPermission(ClientScopeResolver::ALL_CLIENTS)) {
            return true;
        }

        return DB::table('client_workspaces')->where('id', $clientId)->where('owner_id', $userId)->exists()
            || DB::table('client_workspace_user')->where('client_workspace_id', $clientId)->where('user_id', $userId)->exists();
    }
}
