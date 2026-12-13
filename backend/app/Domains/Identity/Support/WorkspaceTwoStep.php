<?php

declare(strict_types=1);

namespace App\Domains\Identity\Support;

use App\Domains\Identity\Services\TwoFactorMethods;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * TWO-STEP-WORKSPACE-REQUIRE-001 — a workspace may require two-step verification of its members.
 *
 * Judged on every request, not at sign-in: a session, a remember cookie, a token or a workspace switch never passes sign-in
 * again. It never signs anybody out. A member with no method has {@see GRACE_DAYS} days from the later of the switch and
 * their joining; after that this workspace answers only the routes needed to enrol, sign out or move to another workspace.
 * Platform staff are never held, so a workspace can always be recovered. The client portal's contact-code token is not a
 * member and is not covered.
 */
final class WorkspaceTwoStep
{
    public const GRACE_DAYS = 7;

    public const CODE = 'two_step_enrolment_required';

    public function __construct(private readonly TwoFactorMethods $methods) {}

    /** The moment this member is held, or null when the workspace asks nothing of them. */
    public function deadline(User $user, Membership $membership, ?Tenant $tenant): ?Carbon
    {
        if ($tenant === null || $tenant->two_factor_required_at === null || $user->is_platform_admin || $this->methods->required($user)) {
            return null;
        }
        $from = Carbon::parse($tenant->two_factor_required_at);
        $joined = Membership::query()->whereKey($membership->getKey())->value('created_at');
        if ($joined !== null && Carbon::parse($joined)->greaterThan($from)) {
            $from = Carbon::parse($joined);
        }

        return $from->addDays(self::GRACE_DAYS);
    }

    /** What the banner needs, or null when this person is asked for nothing here.
     *
     * @return array{deadline:string, held:bool}|null
     */
    public function notice(?User $user, Tenant $tenant): ?array
    {
        if ($user === null || $tenant->two_factor_required_at === null) {
            return null;
        }
        $membership = Membership::query()->where('user_id', $user->getKey())->where('tenant_id', $tenant->getKey())->first();
        $deadline = $membership === null ? null : $this->deadline($user, $membership, $tenant);

        return $deadline === null ? null : ['deadline' => $deadline->toIso8601String(), 'held' => ! $deadline->isFuture()];
    }

    public function deny(Request $request, User $user, Membership $membership, ?Tenant $tenant): ?JsonResponse
    {
        if ($this->open($request)) {
            return null;
        }
        $deadline = $this->deadline($user, $membership, $tenant);
        if ($deadline === null || $deadline->isFuture()) {
            return null;
        }

        return response()->json([
            'success' => false,
            'code' => self::CODE,
            'message' => app()->getLocale() === 'ar'
                ? 'مساحة العمل تطلب التحقق بخطوتين. فعّله من صفحة الأمان لتتابع.'
                : 'This workspace requires two-step verification. Turn it on from the security page to continue.',
        ], 403);
    }

    /** Enrolling, reading who you are, switching workspace and signing out stay reachable. */
    private function open(Request $request): bool
    {
        return $request->is('api/v1/me', 'api/v1/me/access', 'api/v1/me/sessions*', 'api/v1/bootstrap', 'api/v1/me/two-factor', 'api/v1/me/two-factor/*', 'api/v1/auth/*');
    }
}
