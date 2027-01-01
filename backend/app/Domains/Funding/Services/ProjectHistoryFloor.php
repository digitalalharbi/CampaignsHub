<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use Illuminate\Support\Facades\DB;

/**
 * HISTORY-FLOOR-001 — the earliest day a budget WITHOUT a stated start may count from.
 *
 * Written once per project, by the historical backfill, before it stores anything older than what the project already held.
 * Read by the two places that derive «the first day of real spend» for an open budget. No floor row means no change at all.
 */
final class ProjectHistoryFloor
{
    /**
     * Record the floor for a project if it has none. Never moves an existing floor: a second backfill must not move it again.
     */
    public function ensure(string $tenantId, string $projectId, string $floorDate): void
    {
        DB::table('project_history_floors')->insertOrIgnore([
            'project_id' => $projectId,
            'tenant_id' => $tenantId,
            'floor_date' => $floorDate,
            'reason' => 'historical_backfill',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * HISTORY-FLOOR-PROJECT-001 — what the floor should have been: the first day of real spend, over all the project's selected
     * accounts, among the rows that were already stored when the floor was written. `created_at` is set once, when a row is first
     * stored (an upsert never moves it), so days the backfill fetched afterwards are not in it.
     *
     * @return array{floor: string, should_be: ?string, written_at: string}|null null when the project has no floor
     */
    public function evidence(string $projectId): ?array
    {
        $row = DB::table('project_history_floors')->where('project_id', $projectId)->first(['floor_date', 'created_at']);
        if ($row === null) {
            return null;
        }

        return [
            'floor' => substr((string) $row->floor_date, 0, 10),
            'should_be' => FundingSpendRefresher::firstRealSpend($projectId, (string) $row->created_at),
            'written_at' => (string) $row->created_at,
        ];
    }

    /** Moves one project's floor, only from the value the caller saw. The caller writes the audit row. */
    public function move(string $projectId, string $from, string $to): bool
    {
        return DB::table('project_history_floors')->where('project_id', $projectId)->whereDate('floor_date', $from)
            ->update(['floor_date' => $to, 'updated_at' => now()]) === 1;
    }

    /** @param list<string> $projectIds @return array<string, string> project id => Y-m-d */
    public function forProjects(array $projectIds): array
    {
        if ($projectIds === []) {
            return [];
        }

        return DB::table('project_history_floors')->whereIn('project_id', $projectIds)
            ->pluck('floor_date', 'project_id')
            ->map(static fn ($d): string => substr((string) $d, 0, 10))
            ->all();
    }

    /** A first-spend day pushed forward to the floor when it lies before it; null stays null. */
    public static function clamp(?string $firstSpend, ?string $floor): ?string
    {
        if ($firstSpend === null || $floor === null) {
            return $firstSpend;
        }

        $first = substr($firstSpend, 0, 10);

        return $first < $floor ? $floor : $first;
    }
}
