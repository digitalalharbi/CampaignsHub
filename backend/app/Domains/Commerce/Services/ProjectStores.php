<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Services;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Reports\Support\ReportReadMemo;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * UNIFIED-001 — which stores belong to a PROJECT, answered once.
 *
 * ## Why this is not a column
 *
 * `external_accounts` has no `project_id`, and should not grow one: the same row type carries both ad
 * accounts and stores, and where either belongs is a DECISION recorded in `ProjectIntegrationBinding`.
 * This reads the link back from the commerce tables rather than declaring it twice and letting the two
 * disagree.
 *
 * ## COMMERCE-PROJECT-001 — what this comment used to say
 *
 * «What a store belongs to is expressed by where its data was filed — `StoreSyncer::projectIdFor()`
 * decides that on the first sweep and never re-files afterwards.» That was true, and it was the
 * defect: the first sweep decided by taking the tenant's OLDEST project, which for an agency is
 * another client's funnel, and «never re-files afterwards» is what made the accident permanent.
 *
 * A store is now assigned the way an ad account is — explicitly, through the same binding — and
 * `StoreSyncer` refuses one nobody assigned rather than choosing for them. The read below is
 * unchanged; only the sentence describing where the answer comes from was wrong.
 *
 * ## The bug this exists to close
 *
 * The funnel used to take every store in the TENANT. A tenant running two clients out of two projects
 * saw, on either project's funnel, the other client's store counted in `coverage.stores` and named by
 * `stores_without_cart_data` — a store name crossing a project boundary, and a cart-completeness verdict
 * decided by a shop the reader has nothing to do with. Orders were project-scoped the whole time, so the
 * figures were right and the provenance around them was wrong, which is the harder kind to notice.
 */
final class ProjectStores
{
    /** Every commerce table that files rows under a project, and therefore evidences the link. */
    private const COMMERCE_TABLES = [
        'commerce_products',
        'commerce_orders',
        'commerce_customers',
        'commerce_abandoned_carts',
    ];

    /**
     * The stores that have filed data under this project.
     *
     * @return Collection<int, ExternalAccount>
     */
    public function forProject(string $tenantId, string $projectId): Collection
    {
        $ids = $this->accountIdsByProject([$projectId])[$projectId] ?? [];

        if ($ids === []) {
            return collect();
        }

        return ExternalAccount::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('account_type', 'store')
            ->whereIn('id', $ids)
            ->get(['id', 'name', 'provider', 'currency', 'last_synced_at']);
    }

    /**
     * SEC-3 — the stores awaiting their first read FOR THIS PROJECT: actively bound to it, nothing filed yet.
     *
     * `unsynced()` returned every unfiled store of the tenant, so a project with no rows yet was told the
     * names of stores bound to other projects and other clients.
     *
     * @return Collection<int, ExternalAccount>
     */
    public function unsyncedFor(string $tenantId, string $projectId): Collection
    {
        // Asked once per report build: a link's reach reads the same list (FULL-REACH-LINK-001).
        $bound = array_values(array_map('strval', array_keys(ReportReadMemo::remember('active-bindings|'.$projectId, static fn (): array => BoundAccountVisibility::activeBindings($projectId)))));
        $filed = $this->filedAccountIds($projectId);

        if ($bound === []) {
            return collect();
        }

        return ExternalAccount::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('account_type', 'store')
            ->whereIn('id', $bound)
            ->when($filed !== [], fn ($q) => $q->whereNotIn('id', $filed))
            ->get(['id', 'name', 'provider', 'currency', 'last_synced_at']);
    }

    /**
     * Bulk: project id => the store ids that filed under it. One query per commerce table, never per
     * project — the client list page asks this for a whole page of clients at once.
     *
     * @param  list<string>  $projectIds
     * @return array<string, list<string>>
     */
    public function accountIdsByProject(array $projectIds): array
    {
        $projectIds = array_values(array_unique(array_filter($projectIds)));

        if ($projectIds === []) {
            return [];
        }

        // PERF-RECOVERY-001 — the funnel and the freshness note of one report build both ask which stores filed under the project.
        return ReportReadMemo::remember(
            'project-stores|'.implode(',', $projectIds),
            fn (): array => $this->readAccountIdsByProject($projectIds),
        );
    }

    /**
     * @param  list<string>  $projectIds
     * @return array<string, list<string>>
     */
    private function readAccountIdsByProject(array $projectIds): array
    {
        $out = [];

        foreach (self::COMMERCE_TABLES as $table) {
            // SEC-3 — a store the project no longer selects is not one of its stores, whatever it once filed here.
            $rows = BoundAccountVisibility::apply(DB::table($table)->whereIn('project_id', $projectIds), $table)
                ->select('project_id', 'external_account_id')
                ->distinct()
                ->get();

            foreach ($rows as $row) {
                $out[(string) $row->project_id][(string) $row->external_account_id] = true;
            }
        }

        return array_map(static fn (array $set): array => array_keys($set), $out);
    }

    /** @return list<string> every store id that has filed data under this project. */
    private function filedAccountIds(string $projectId): array
    {
        $ids = [];

        foreach (self::COMMERCE_TABLES as $table) {
            foreach (DB::table($table)->where('project_id', $projectId)->distinct()->pluck('external_account_id') as $id) {
                $ids[(string) $id] = true;
            }
        }

        return array_keys($ids);
    }
}
