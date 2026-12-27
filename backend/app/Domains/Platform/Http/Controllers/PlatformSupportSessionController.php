<?php

declare(strict_types=1);

namespace App\Domains\Platform\Http\Controllers;

use App\Domains\Identity\Services\TwoFactorMethods;
use App\Domains\Platform\Support\SupportAccess;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

/**
 * SUPERADMIN-SUPPORT-ACCESS-001 — start and end a support visit from the tenants page.
 *
 * Starting needs a reason and the operator's own password again — no tenant password is ever asked for or used. The visit is
 * bound to THIS browser's session: another device holding the same admin account does not inherit it.
 *
 * PLATFORM-OWNER-ACCESS-001 — `mode: full` enters as the workspace's owner for 8 hours. It is refused unless the account answers
 * sign-in with an authenticator app, and needs the password once per 8 hours in this browser: switching between workspaces inside
 * that window does not ask again. The reason is optional there (the owner entering his own platform), and still recorded.
 */
final class PlatformSupportSessionController extends Controller
{
    public function __construct(
        private readonly SupportAccess $support,
        private readonly TenantContext $tenants,
        private readonly TwoFactorMethods $twoFactor,
    ) {}

    /** POST /api/v1/admin/tenants/{tenant}/support-session */
    public function start(Request $request, string $tenant): JsonResponse
    {
        $full = $request->input('mode') === SupportAccess::MODE_FULL;

        $data = $request->validate([
            'mode' => ['sometimes', 'string', 'in:read,full'],
            'reason' => $full ? ['nullable', 'string', 'max:500'] : ['required', 'string', 'min:5', 'max:500'],
            'current_password' => [$full ? 'nullable' : 'required', 'string'],
        ]);

        /** @var User $admin */
        $admin = $request->user();

        abort_unless($request->hasSession(), 409, 'Support access needs a browser session.');

        if ($full && ! ($this->twoFactor->required($admin) && in_array('totp', $this->twoFactor->active($admin), true))) {
            return ApiResponse::error(
                'Full access to workspaces needs an authenticator app on your sign-in. Turn it on in your account security first.',
                ['two_step' => ['two_step_required']],
                [],
                422,
            );
        }

        $password = (string) ($data['current_password'] ?? '');
        $confirmedAt = $request->session()->get(SupportAccess::CONFIRM_KEY);
        $stillConfirmed = $full && is_int($confirmedAt) && $confirmedAt > Carbon::now()->subHours(SupportAccess::FULL_HOURS)->getTimestamp();

        if ($password === '' && ! $stillConfirmed) {
            throw ValidationException::withMessages(['current_password' => __('Confirm with your password.')]);
        }
        if ($password !== '' && ! Hash::check($password, (string) $admin->password)) {
            throw ValidationException::withMessages(['current_password' => __('The current password is incorrect.')]);
        }
        if ($full && $password !== '') {
            $request->session()->put(SupportAccess::CONFIRM_KEY, Carbon::now()->getTimestamp());
        }

        $this->tenants->enterPlatformScope();
        $model = Tenant::query()->findOrFail($tenant);

        $current = $request->session()->get(SupportAccess::SESSION_KEY);
        $reason = trim((string) ($data['reason'] ?? ''));
        $visit = $this->support->start(
            $admin,
            $model,
            $reason !== '' ? $reason : 'دخول مالك المنصة',
            $request->ip(),
            is_string($current) ? $current : null,
            $full ? SupportAccess::MODE_FULL : SupportAccess::MODE_READ,
        );
        $request->session()->put(SupportAccess::SESSION_KEY, $visit->id);

        return ApiResponse::success([
            'support_session_id' => $visit->id,
            'tenant' => ['id' => (string) $model->getKey(), 'name' => $model->name],
            'mode' => $visit->mode,
            'expires_at' => $visit->expires_at->toIso8601String(),
            'landing_path' => ($model->account_type === 'agency' ? Portal::Agency : Portal::App)->landingPath(),
        ], 'Support access started.');
    }

    /** DELETE /api/v1/admin/support-session — back to the console. */
    public function end(Request $request): JsonResponse
    {
        /** @var User $admin */
        $admin = $request->user();

        // This browser's visit only; the same admin's visit in another browser is its own and ends there.
        if ($request->hasSession()) {
            $current = $request->session()->get(SupportAccess::SESSION_KEY);
            $this->support->endVisit($admin, is_string($current) ? $current : null);
            $request->session()->forget(SupportAccess::SESSION_KEY);
        }

        return ApiResponse::success(['ended' => true, 'return_path' => '/admin/workspaces'], 'Support access ended.');
    }
}
