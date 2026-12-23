<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Support;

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
 * same rows. Their answers change only when the data under them changes, so they are kept against a VERSION of that
 * data: the newest order, cart and customer row of the project, the newest finished ad sync of the project, the
 * newest storefront touch of the tenant, the project's bindings (which stores and accounts it reads) and the project row
 * itself (its settings), read in one statement. A sync, a webhook order or a tracker touch moves the
 * version and the next read builds again; nothing waits for a clock. The reader is part of the key (what a member may
 * see is decided before this runs and stays theirs), and so is the day (dated exchange rates).
 */
final class StoreResponseCache
{
    private const TTL_SECONDS = 1800;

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
            $this->version($tenantId, $projectId), (string) Auth::id(), now()->toDateString(),
        ]));

        /** @var T $kept */
        $kept = Cache::remember($key, self::TTL_SECONDS, $build);

        return $kept;
    }

    /** The newest change under the store answers of this project, in one statement. */
    public function version(string $tenantId, string $projectId): string
    {
        $row = DB::selectOne(
            'select (select max(updated_at) from commerce_orders where project_id = ?) as orders,
                    (select max(updated_at) from commerce_abandoned_carts where project_id = ?) as carts,
                    (select max(updated_at) from commerce_customers where project_id = ?) as customers,
                    (select max(finished_at) from metric_sync_runs where project_id = ?) as runs,
                    (select max(created_at) from store_touches where tenant_id = ?) as touches,
                    (select max(updated_at) from project_integration_bindings where project_id = ?) as bindings,
                    (select updated_at from projects where id = ?) as project',
            [$projectId, $projectId, $projectId, $projectId, $tenantId, $projectId, $projectId],
        );

        return sha1((string) json_encode($row));
    }
}
