<?php

declare(strict_types=1);

namespace App\Domains\Identity\Http\Controllers;

use App\Domains\Access\Services\AccessCenter;
use App\Domains\Audit\AuditLogger;
use App\Domains\Identity\Services\TwoFactorMethods;
use App\Domains\Identity\Support\WorkspaceTwoStep;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** TWO-STEP-WORKSPACE-REQUIRE-001 — the switch, and what it asks of the person reading it. */
final class WorkspaceTwoStepController extends Controller
{
    public function __construct(
        private readonly MembershipContext $memberships,
        private readonly WorkspaceTwoStep $policy,
        private readonly TwoFactorMethods $methods,
        private readonly AccessCenter $access,
    ) {}

    public function show(Request $request): JsonResponse
    {
        return ApiResponse::success($this->state($request), 'Workspace two-step requirement retrieved.');
    }

    public function update(Request $request, AuditLogger $audit): JsonResponse
    {
        $user = $request->user();
        abort_unless($this->access->isOwner($user), 403, 'Only the workspace owner can change this.');
        $required = $request->validate(['required' => ['required', 'boolean']])['required'];
        $tenant = $this->tenant();
        abort_if($tenant === null, 404);

        // Whoever switches it on must already pass it, with codes to fall back on: nobody can lock the workspace behind them.
        abort_if(
            (bool) $required && ! ($this->methods->required($user) && ! empty($user->two_factor_recovery_codes)),
            422,
            app()->getLocale() === 'ar' ? 'فعّل التحقق بخطوتين لحسابك واحفظ رموز الاسترداد أولاً.' : 'Turn on two-step verification for your own account and save the recovery codes first.',
        );

        $before = $tenant->two_factor_required_at;
        $tenant->forceFill(['two_factor_required_at' => (bool) $required ? ($before ?? now()) : null])->save();
        $audit->log(action: 'security.two_factor.workspace_requirement', entityType: 'tenant', entityId: (string) $tenant->getKey(),
            before: ['required' => $before !== null], after: ['required' => (bool) $required], userId: (int) $user->getKey());

        return ApiResponse::success($this->state($request), 'Saved.');
    }

    private function tenant(): ?Tenant
    {
        $membership = $this->memberships->membership();

        return $membership === null ? null : Tenant::query()->find($membership->tenant_id);
    }

    /** @return array<string, mixed> */
    private function state(Request $request): array
    {
        $user = $request->user();
        $membership = $this->memberships->membership();
        $tenant = $this->tenant();
        $deadline = $membership === null ? null : $this->policy->deadline($user, $membership, $tenant);

        return [
            'required' => $tenant?->two_factor_required_at !== null,
            'can_change' => $tenant !== null && $this->access->isOwner($user),
            'deadline' => $deadline?->toIso8601String(),
            'held' => $deadline !== null && ! $deadline->isFuture(),
            'grace_days' => WorkspaceTwoStep::GRACE_DAYS,
        ];
    }
}
