<?php

declare(strict_types=1);

namespace App\Domains\Access\Middleware;

use App\Domains\Access\Support\AccessSections;
use App\Domains\Access\Support\WorkspaceSections;
use App\Domains\Tenancy\Context\TenantContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * ACCESS-SECTIONS-001 — refuses every route of a section switched off for the signed-in member, on the very next
 * request after the switch (the rows are read per request; nothing is cached in the session or the token).
 *
 * Appended to the `api` group and placed in the middleware priority after `ResolveMembership`, so the tenant is
 * bound when it asks. It only ever refuses: a guest, a request with no tenant, a platform operator and a route
 * outside the seven sections pass through to the route's own checks, which stay deny-by-default.
 */
final class EnforceSectionAccess
{
    public function handle(Request $request, Closure $next): Response
    {
        $route = $request->route()?->getName();
        $tenantId = app(TenantContext::class)->tenantId();
        $user = $request->user();

        // WORKSPACE-SECTIONS-OFF-001 — a section the platform closed for the whole workspace is refused to every member of it.
        $closed = WorkspaceSections::forRoute($route);
        if ($closed !== null && $tenantId !== null && ! ($user?->is_platform_admin ?? false) && in_array($closed, WorkspaceSections::off($tenantId), true)) {
            abort(403, 'This section is closed for this workspace.');
        }

        $section = AccessSections::forRoute($route);
        if ($section === null || $tenantId === null) {
            return $next($request);
        }

        if ($user !== null && method_exists($user, 'sectionSwitchedOff') && $user->sectionSwitchedOff($section)) {
            abort(403, 'This section is not available to you.');
        }

        return $next($request);
    }
}
