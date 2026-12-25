<?php

declare(strict_types=1);

namespace App\Domains\Identity\Support;

use App\Domains\Settings\Support\WorkspaceSecurityPolicy;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Illuminate\Auth\Events\Login;
use Illuminate\Auth\SessionGuard;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * SECURITY-POLICY-ENFORCED-001 — «تنتهي الجلسة الخاملة بعد»: the workspace's idle time, enforced.
 *
 * A browser session that has been idle longer than the workspace allows is ended on its next request: this device is
 * signed out (`logoutCurrentDevice`, so a «remember me» on the person's other devices is untouched), the session is
 * invalidated, and the answer is a 401 the app already turns into its sign-in step.
 *
 * - Only a browser session is timed. A connector or API token carries no session and is never asked.
 * - The platform operator's visits are not timed (their own console keeps its own rules).
 * - A limit at or above the server's own session lifetime adds nothing: the session ends there anyway.
 * - A sign-in restored from «remember me» means the session had already lapsed, i.e. the person was idle at least the
 *   whole lifetime — longer than any shorter limit — so it is ended too.
 * - Every answered request counts as activity, as in any web app; the time is kept in the session itself.
 */
final class WorkspaceIdleTimeout
{
    public const KEY = 'workspace.last_active_at';

    public const CODE = 'session_idle_timeout';

    /**
     * A sign-in starts the clock again. The session keeps its attributes when it is regenerated at sign-in, so without
     * this a person who signs in on a browser whose last session was left idle would be signed out on the first page.
     */
    public static function started(Login $event): void
    {
        $request = request();
        if ($event->guard === 'web' && $request->hasSession()) {
            $request->session()->put(self::KEY, now()->getTimestamp());
        }
    }

    public function deny(Request $request, User $user, ?Tenant $tenant): ?JsonResponse
    {
        $web = Auth::guard('web');
        if (! $web instanceof SessionGuard || $tenant === null || $user->is_platform_admin || ! $request->hasSession() || ! $web->check() || $web->id() !== $user->getKey()) {
            return null;
        }

        $limit = WorkspaceSecurityPolicy::of($tenant)['session_timeout_minutes'];
        $session = $request->session();
        $now = now()->getTimestamp();

        if ($limit >= (int) config('session.lifetime', 120)) {
            $session->put(self::KEY, $now);

            return null;
        }

        $last = $session->get(self::KEY);
        // A closed browser drops the session cookie when sessions end on close, so «remember me» then says nothing about idleness.
        $restored = $web->viaRemember() && ! (bool) config('session.expire_on_close', false);
        $idle = $restored || (is_int($last) && $now - $last > $limit * 60);

        if (! $idle) {
            $session->put(self::KEY, $now);

            return null;
        }

        $web->logoutCurrentDevice();
        $session->invalidate();
        $session->regenerateToken();

        return response()->json([
            'success' => false,
            'code' => self::CODE,
            'message' => app()->getLocale() === 'ar'
                ? 'انتهت جلستك بعد فترة بلا نشاط، حسب سياسة مساحة العمل. سجّل الدخول من جديد.'
                : 'Your session ended after a period of inactivity, as this workspace requires. Sign in again.',
        ], 401);
    }
}
