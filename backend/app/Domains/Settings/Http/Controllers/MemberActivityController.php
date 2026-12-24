<?php

declare(strict_types=1);

namespace App\Domains\Settings\Http\Controllers;

use App\Domains\Settings\Services\MemberActivity;
use App\Domains\Tenancy\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * MEMBER-ACTIVITY-001 — GET /api/v1/settings/access/activity: each active member's last sign-in (when, country and city, device
 * class), sign-ins and working days in the last 30 days, last action and the areas they worked in, read from this workspace's own
 * audit trail (`MemberActivity`). For workspace managers (`settings.manage`), like the access center beside it. No address and no
 * browser string leave.
 */
final class MemberActivityController extends Controller
{
    public function __invoke(Request $request, TenantContext $tenants, MemberActivity $activity): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('settings.manage') === true, 403);
        abort_unless($tenants->hasTenant(), 403);
        $tenantId = (string) $tenants->tenantId();

        $people = DB::table('memberships')->join('users', 'users.id', '=', 'memberships.user_id')
            ->where('memberships.tenant_id', $tenantId)->where('memberships.status', 'active')
            ->distinct()->pluck('users.uuid', 'users.id')->map(fn ($u) => (string) $u)->all();

        return ApiResponse::success($activity->for($tenantId, $people), 'Activity retrieved.');
    }
}
