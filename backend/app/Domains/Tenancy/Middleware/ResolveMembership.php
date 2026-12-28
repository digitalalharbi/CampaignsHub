<?php

declare(strict_types=1);

namespace App\Domains\Tenancy\Middleware;

use App\Domains\Access\Support\WorkspaceSections;
use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Domains\Identity\Support\WorkspaceIdleTimeout;
use App\Domains\Identity\Support\WorkspaceTwoStep;
use App\Domains\Platform\Support\SupportAccess;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Domains\Tenancy\Services\MembershipSelector;
use App\Domains\Tenancy\Services\PortalResolver;
use App\Domains\Tenancy\Support\ReviewAccess;
use App\Domains\Tenancy\Support\WorkspaceAssertion;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Establishes the active membership, and derives the tenant scope FROM IT (ADR 0002).
 *
 * This replaces reading `users.tenant_id`, which could only ever describe one tenant per person and
 * therefore could not express an agency operator who is also a client elsewhere. The tenant a request
 * is confined to is now a property of the membership in play, not of the user record.
 *
 * The membership comes from exactly two places, in order:
 *   1. the one the user switched into, re-verified against the database every request;
 *   2. otherwise their default.
 *
 * Neither can be supplied by the client. A user with no membership gets no tenant scope at all —
 * fail-closed — so every tenant-scoped query returns nothing rather than silently falling back to
 * some other tenant's data.
 */
final class ResolveMembership
{
    public function __construct(
        private readonly MembershipContext $memberships,
        private readonly TenantContext $tenants,
        private readonly MembershipSelector $selector,
        private readonly PortalResolver $resolver,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        // WORKSPACE-SECTIONS-OFF-001 — the closed sections are read once per request, never carried into the next one.
        WorkspaceSections::forget();
        $user = $request->user();

        if ($user === null) {
            return $next($request);
        }

        // Platform staff legitimately operate across tenants and hold no membership. Identified by
        // the flag alone — pairing it with `tenant_id === null` would make the legacy column part of
        // an authorisation decision again.
        if ($user->is_platform_admin) {
            /*
             * MCP-PLATFORM-SCOPE-001 — the platform owner's connector token reaches no tenant on its own: no membership, no
             * platform scope, so every scoped query returns nothing. The MCP server pins each call to the workspace it names.
             */
            if (ConfineMcpTokens::isPlatformToken($user)) {
                return $next($request);
            }

            /*
             * SUPERADMIN-SUPPORT-ACCESS-001 — a live support visit pins this request to ONE tenant, as a member would be, through a
             * membership that exists only for the request; its read-only rules run before any controller. No visit: platform scope,
             * exactly as before.
             */
            $support = app(SupportAccess::class);
            $visit = $support->liveFor($request, $user);

            if ($visit !== null) {
                $this->memberships->set($support->membershipFor($visit, $user));
                $this->tenants->setTenantId($visit->tenant_id);

                return $support->deny($request, $user, $visit) ?? $next($request);
            }

            $this->tenants->enterPlatformScope();

            return $next($request);
        }

        // The last of the three only ever carries a refusal: see `endedReviewMembership`.
        // MCP-SCOPE-001 — a connector token approved in one workspace answers from that workspace and no other. A pin that no
        // longer names a usable membership of this person resolves to nothing, and nothing is the fail-closed branch below.
        $pinned = ConfineMcpTokens::pinnedMembership($user);
        $membership = $pinned !== null
            ? $this->selector->own($user, $pinned)
            : ($this->selector->selected($request, $user)
                ?? $this->resolver->resolve($user)
                ?? $this->resolver->endedReviewMembership($user));

        if ($membership !== null) {
            // A tab drawn for one workspace must not be answered from another (ENSURE-PORTAL-SESSION-001).
            if (WorkspaceAssertion::refuses($request, $membership)) {
                return WorkspaceAssertion::refusal();
            }

            $this->memberships->set($membership);
            $this->tenants->setTenantId($membership->tenant_id);

            // SALLA-REVIEW-001 — a review workspace is restricted, rate-limited, audited and expires.
            // The tenant is read in full here: the relation on a resolved membership may carry only a few columns.
            $tenant = Tenant::query()->find($membership->tenant_id);
            $denied = app(ReviewAccess::class)->deny($request, $user, $tenant)
                // SECURITY-POLICY-ENFORCED-001 — an idle browser session is ended before anything else is asked of it.
                ?? app(WorkspaceIdleTimeout::class)->deny($request, $user, $tenant)
                ?? app(WorkspaceTwoStep::class)->deny($request, $user, $membership, $tenant);
            if ($denied !== null) {
                return $denied;
            }

            return $next($request);
        }

        /*
         * No membership, no scope. FAIL-CLOSED, deliberately.
         *
         * `users.tenant_id` is NOT consulted here. It used to be, as a compatibility bridge, and that
         * bridge is gone: every user-creation path now provisions a membership (guaranteed by the
         * model hook on User), so a user reaching this point genuinely belongs nowhere. Falling back
         * to the column would hand them a tenant the membership layer never granted — the exact
         * coupling ADR 0002 removes.
         *
         * They keep no tenant scope at all, so every scoped query returns nothing rather than
         * quietly returning someone else's rows, and `EnsurePortal` refuses them every portal.
         */
        return $next($request);
    }

    /**
     * Tear the request's scope down once the response has been sent.
     *
     * Both contexts are bound `scoped`, which is enough for Octane (it forgets scoped instances
     * between requests) but says nothing about a long-lived container that handles two requests
     * without one — a queue worker, or a test process issuing several calls. Clearing them here makes
     * the lifetime explicit and identical everywhere: scope belongs to a request and dies with it.
     *
     * Without this, the *previous* request's tenant would still be set when a request arrives that
     * resolves no membership — and its queries would silently run against that tenant's data.
     */
    public function terminate(Request $request, Response $response): void
    {
        $this->memberships->forget();
        $this->tenants->forget();
    }
}
