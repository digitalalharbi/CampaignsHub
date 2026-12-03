<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Services;

use App\Domains\Integrations\Models\ProjectIntegrationBinding;

/**
 * SHARED-ACCOUNT-FRESHNESS-001 (Owner 2026-12-03) — which accounts each project reads as SHARED, read once per request.
 *
 * A shared account ({@see SharedAccounts}) is fetched ONCE, under its home project, so every sync run it has carries the
 * home project's id. A reader that asks «was this project's platform read, and when» by the run's project id finds
 * nothing for the shared project: its client link printed «the figures do not include TikTok» over TikTok's own figures
 * and withheld the period comparison as «the previous period is incomplete». This names the accounts whose runs answer
 * for a shared project — by account, so no other account of the home project ever does.
 *
 * One read per tenant per request (or queued job): the readers that need it run many times in an alert sweep, and a
 * lookup each would grow the sweep's statements with its projects. Bound `scoped`, and every binding write forgets it
 * ({@see ProjectIntegrationBinding::booted()}), so a read after a write is never stale.
 */
final class SharedAccountIndex
{
    /** @var array<string, array<string, list<string>>> tenant id => project id => external account ids */
    private array $byTenant = [];

    /**
     * @param  list<string>  $projectIds
     * @return array<string, list<string>> project id => the accounts it reads as SHARED (projects with none are absent)
     */
    public function forProjects(string $tenantId, array $projectIds): array
    {
        if ($tenantId === '' || $projectIds === []) {
            return [];
        }

        $all = $this->byTenant[$tenantId] ??= $this->load($tenantId);

        return $all === [] ? [] : array_intersect_key($all, array_flip(array_map(strval(...), $projectIds)));
    }

    /**
     * Every account these projects read as shared, as one flat list.
     *
     * @param  list<string>  $projectIds
     * @return list<string>
     */
    public function accountIds(string $tenantId, array $projectIds): array
    {
        $byProject = $this->forProjects($tenantId, $projectIds);

        return $byProject === [] ? [] : array_values(array_unique(array_merge(...array_values($byProject))));
    }

    public function forget(): void
    {
        $this->byTenant = [];
    }

    /** @return array<string, list<string>> */
    private function load(string $tenantId): array
    {
        $out = [];

        ProjectIntegrationBinding::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->whereNotNull('settings')
            ->get(['project_id', 'external_account_id', 'settings'])
            ->each(static function (ProjectIntegrationBinding $binding) use (&$out): void {
                if (SharedAccounts::isShared($binding)) {
                    $out[(string) $binding->project_id][] = (string) $binding->external_account_id;
                }
            });

        return array_map(static fn (array $ids): array => array_values(array_unique($ids)), $out);
    }
}
