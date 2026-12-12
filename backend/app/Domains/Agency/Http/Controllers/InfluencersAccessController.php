<?php

declare(strict_types=1);

namespace App\Domains\Agency\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Platform\Support\WorkspaceOwners;
use App\Domains\Tenancy\Actions\GrantMembership;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\DTOs\MembershipGrant;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

/**
 * INFL-ACCESS-001 (Owner, 2026-12-12) — a workspace owner opens the influencers section for their OWN account.
 *
 * No path gave an existing member a second portal: adding somebody refuses a person already in the workspace. This grants
 * nothing to anybody else and nothing the owner does not already hold — permissions come from their role, unchanged.
 */
final class InfluencersAccessController extends Controller
{
    public function __invoke(Request $request, TenantContext $tenants, GrantMembership $grants, AuditLogger $audit): JsonResponse
    {
        abort_unless(Portal::Influencers->isEnabled(), 404);

        /** @var User $user */
        $user = $request->user();
        $tenantId = (string) $tenants->tenantId();

        $isOwner = DB::table('role_user')->join('roles', 'roles.id', '=', 'role_user.role_id')
            ->where('role_user.user_id', $user->getKey())
            ->where('roles.tenant_id', $tenantId)->where('roles.slug', WorkspaceOwners::OWNER)
            ->exists();
        abort_unless($isOwner, 403, 'Only the workspace owner can open this section.');

        $held = Membership::query()->where('tenant_id', $tenantId)->where('user_id', $user->getKey())
            ->where('portal', Portal::Influencers->value)->first();

        // A membership somebody suspended stays suspended: this button opens a door, it does not undo a decision.
        abort_if($held !== null && $held->status !== 'active', 403, 'Your access to this section is suspended.');

        if ($held === null) {
            $membership = $grants->execute(new MembershipGrant(
                user: $user,
                tenant: Tenant::query()->findOrFail($tenantId),
                portal: Portal::Influencers,
                role: WorkspaceOwners::OWNER,
                grantedBy: $user,
                enrolNotifications: false,
            ));

            // Signing in keeps landing where it did.
            if ($membership->is_default) {
                $membership->forceFill(['is_default' => false])->save();
            }

            $audit->log(
                action: 'agency.influencers_access.opened',
                entityType: Membership::class,
                entityId: (string) $membership->getKey(),
                after: ['portal' => Portal::Influencers->value],
                userId: (int) $user->getKey(),
                tenantId: $tenantId,
            );
        }

        return ApiResponse::success(['open' => true]);
    }
}
