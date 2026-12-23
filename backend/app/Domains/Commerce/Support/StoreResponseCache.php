<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Support;

use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Domains\Tenancy\Context\TenantContext;
use Carbon\CarbonInterface;
use Closure;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * STORE-RESPONSE-CACHE-001 (Owner 2026-12-23 22:36, «التقارير والنظام بطيء جدا»).
 *
 * Production, the analytics store tab of one project over 21 days: `commerce/orders` 8.8 s, `commerce/trail` 7.9 s,
 * `commerce/funnel` 6.7 s, `commerce/depth` 5.8 s — every open, every reader, the same window read again from the
 * same rows.
 *
 * First version (#1974) keyed the answer on the newest order, cart, customer, sync and storefront touch. Read on Production after
 * deploy it never hit: a live store's tracker records touches and its webhooks update orders every few seconds, so that version
 * moved between two reads, and the maxima themselves were read over the project's whole history. So an answer is now fresh for five minutes,
 * shared by every read of the same window by the same reader, and keyed on what changes WHICH rows are read — the project's
 * bindings and the project row — so a newly bound store or a changed setting is never answered from before it. A figure is at
 * most five minutes behind the store, as a live link is at most two (REPORT-LINK-INSTANT-001); the store's own sync is hourly.
 * The reader is part of the key (what a member may see is decided before this runs and stays theirs).
 *
 * And an answer past its slot is still served at once, for up to half an hour, while a fresh one is built after the response
 * (`Cache::flexible`, as the home board does, DASH-INSTANT-001): the reader never waits for a rebuild once the period has been
 * read. That late build runs with the request's own tenant, membership, project and reader put back, and taken down again.
 */
final class StoreResponseCache
{
    /** An answer is fresh for five minutes, and served while it is rebuilt for up to half an hour. */
    private const FRESH_SECONDS = 300;

    private const STALE_SECONDS = 1800;

    /**
     * @template T
     *
     * @param  array<string, mixed>  $params
     * @param  Closure(): T  $build
     * @return T
     */
    public function remember(string $endpoint, string $tenantId, string $projectId, CarbonInterface $from, CarbonInterface $to, array $params, Closure $build): mixed
    {
        if (! (bool) config('commerce.response_cache.enabled')) {
            return $build();
        }

        $key = 'store-response:'.sha1((string) json_encode([
            $endpoint, $tenantId, $projectId, $from->format('Y-m-d\TH:i:sP'), $to->format('Y-m-d\TH:i:sP'), $params,
            $this->version($projectId), (string) Auth::id(),
        ]));

        $tenants = app(TenantContext::class);
        $memberships = app(MembershipContext::class);
        $projects = app(ProjectContext::class);
        $membership = $memberships->membership();
        $reader = Auth::user();
        $scoped = function () use ($build, $tenantId, $projectId, $membership, $reader, $tenants, $memberships, $projects): mixed {
            if ($tenants->tenantId() === $tenantId && $projects->projectId() === $projectId) {
                return $build();
            }
            $tenants->setTenantId($tenantId);
            $projects->setProjectId($projectId);
            if ($membership !== null) {
                $memberships->set($membership);
            }
            if ($reader !== null && Auth::user() === null) {
                Auth::setUser($reader);
            }
            try {
                return $build();
            } finally {
                $memberships->forget();
                $projects->forget();
                $tenants->forget();
            }
        };

        /** @var T $kept */
        $kept = Cache::flexible($key, [self::FRESH_SECONDS, self::STALE_SECONDS], $scoped);

        return $kept;
    }

    /** What decides which rows an answer reads: the project's bindings and the project row. One indexed statement. */
    public function version(string $projectId): string
    {
        $row = DB::selectOne(
            'select (select max(updated_at) from project_integration_bindings where project_id = ?) as bindings,
                    (select updated_at from projects where id = ?) as project',
            [$projectId, $projectId],
        );

        return sha1((string) json_encode($row));
    }
}
