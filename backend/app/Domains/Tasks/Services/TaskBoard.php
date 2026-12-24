<?php

declare(strict_types=1);

namespace App\Domains\Tasks\Services;

use App\Domains\Tasks\Models\Task;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;

/**
 * OPS-V2-TASKS-SIDE-001 — the tasks page's side board of the approved design (Owner 2026-12-20, «تصور مركز العمليات», page
 * «بسيط ومتوازن», board «المهام»): where the open tasks came from, how many each person holds, and what was closed today.
 *
 * Counted over the same filtered scope as the page's counts (never the page that fitted), in three grouped reads. The source
 * is the one `TaskSources` gives each row: an alert event that recorded this task's id, else the `meta.source` the creating
 * code wrote, else «manual» — so the ring and the cards say the same thing. Nothing records WHO closed a task, so «closed
 * today» names the task and the person who held it, never a closer: a task counts as closed today when it is completed and
 * was last written today, on the Riyadh day the page is read on.
 */
final class TaskBoard
{
    /** The day the board is read on (the page's own day). */
    public const READER_TIMEZONE = 'Asia/Riyadh';

    /**
     * @param  Builder<Task>  $scope  the page's filtered query, before paging
     * @param  list<string>  $openStatuses
     * @return array{sources: array<string, int>, owners: list<array{id: int|null, name: string|null, n: int}>, closed_today: array{n: int, items: list<array{id: string, title: string, holder: string|null}>}}
     */
    public static function of(Builder $scope, array $openStatuses): array
    {
        $kind = "case when exists (select 1 from alert_events ae where ae.task_id = tasks.id and ae.tenant_id = tasks.tenant_id) then 'alert'"
            ." when jsonb_typeof(tasks.meta->'source') = 'string' then tasks.meta->>'source' else 'manual' end";

        $sources = [];
        foreach ((clone $scope)->reorder()->whereIn('tasks.status', $openStatuses)
            ->selectRaw("{$kind} as kind, count(*) as c")->groupByRaw($kind)->get() as $row) {
            $sources[(string) $row->getAttribute('kind')] = (int) $row->getAttribute('c');
        }
        arsort($sources);

        $held = (clone $scope)->reorder()->whereIn('tasks.status', $openStatuses)
            ->selectRaw('tasks.assignee_id as holder, count(*) as c')->groupBy('tasks.assignee_id')
            ->orderByDesc('c')->limit(6)->get();
        $ids = $held->pluck('holder')->filter()->map(static fn ($id): int => (int) $id)->values()->all();
        $names = $ids === [] ? collect() : User::query()->whereIn('id', $ids)->pluck('name', 'id');
        $owners = $held->map(static function ($row) use ($names): array {
            $id = $row->getAttribute('holder') === null ? null : (int) $row->getAttribute('holder');

            return ['id' => $id, 'name' => $id === null ? null : ($names[$id] ?? null), 'n' => (int) $row->getAttribute('c')];
        })->values()->all();

        $since = Carbon::now(self::READER_TIMEZONE)->startOfDay()->utc();
        $closed = (clone $scope)->reorder()->where('tasks.status', 'completed')->where('tasks.updated_at', '>=', $since);
        $n = (clone $closed)->count();
        $latest = $n === 0 ? collect() : (clone $closed)->orderByDesc('tasks.updated_at')->limit(4)->get();
        TaskSources::attach($latest);
        $items = $latest->map(static fn (Task $t): array => [
            'id' => (string) $t->getKey(),
            'title' => (string) ($t->getAttribute('said_title') ?? $t->title),
            'holder' => $t->getAttribute('assignee_name'),
        ])->values()->all();

        return ['sources' => $sources, 'owners' => $owners, 'closed_today' => ['n' => $n, 'items' => $items]];
    }
}
