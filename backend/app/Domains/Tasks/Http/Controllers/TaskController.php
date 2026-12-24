<?php

declare(strict_types=1);

namespace App\Domains\Tasks\Http\Controllers;

use App\Domains\Projects\Access\ProjectReach;
use App\Domains\Projects\Models\Project;
use App\Domains\Tasks\Models\Task;
use App\Domains\Tasks\Resources\TaskResource;
use App\Domains\Tasks\Services\TaskBoard;
use App\Domains\Tasks\Services\TaskSources;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Services\ClientScopeResolver;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Rules\UserInCurrentTenant;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class TaskController extends Controller
{
    private const STATUSES = ['backlog', 'todo', 'in_progress', 'waiting_client', 'blocked', 'review', 'completed', 'cancelled'];

    /** The statuses that mean «still somebody's problem» — the same list the page has always used. */
    private const OPEN_STATUSES = ['backlog', 'todo', 'in_progress', 'waiting_client', 'blocked', 'review'];

    public function __construct(private readonly ClientScopeResolver $scopes) {}

    public function index(Request $request): JsonResponse
    {
        abort_unless($request->user()->hasPermission('tasks.view'), 403);

        /*
         * The agency ceiling, which this list did not have (AGENCY-PERMS).
         *
         * `manager@demo-agency.local` is confined to ONE client, and the demo agency runs five —
         * yet this endpoint returned all 2105 tasks in the tenant, because tenant isolation was the
         * only filter and a client scope is a second, narrower one. Found by signing in as the
         * scoped fixture and counting, not by a test: every existing test asserted the tenant
         * boundary, which was never the boundary that leaked.
         */
        $query = $this->scopes->constrainAllowingOwn(
            Task::query()->latest(),
            $request->user(),
            ['created_by', 'assignee_id'],
        );
        // PROJECTS-RBAC-CLOSURE-001 — a task filed under a project is inside the reader's PROJECT reach too, not only their
        // client ceiling: a member of one project of a client no longer lists (or counts) the client's other projects' tasks.
        app(ProjectReach::class)->constrainRows($query, $request->user());
        foreach (['status', 'priority', 'project_id'] as $filter) {
            if ($value = $request->string($filter)->toString()) {
                $query->where($filter, $value);
            }
        }
        // SCOPE-DRIVES-PAGE-001 — a client's tasks are the ones filed under the client AND under its projects: a task an alert raises
        // names its project only.
        if ($client = $request->string('client_workspace_id')->toString()) {
            $query->where(fn ($q) => Str::isUuid($client)
                ? $q->where('client_workspace_id', $client)->orWhereIn('project_id', Project::query()->where('client_workspace_id', $client)->select('id'))
                : $q->whereRaw('1 = 0'));
        }
        if ($request->boolean('mine')) {
            $query->where('assignee_id', $request->user()->id);
        }

        /*
         * `priority` and `q` moved here from the browser, and they had to.
         *
         * The page filtered the whole table in memory, which worked only because the whole table was
         * sent. Once the response is a PAGE, a filter the server does not know about searches one
         * page and silently misses every match behind it — a search box that answers «no results»
         * about a task the workspace is holding.
         */
        if ($needle = trim($request->string('q')->toString())) {
            $like = '%'.str_replace(['%', '_'], ['\\%', '\\_'], $needle).'%';
            $query->where(function ($q) use ($like): void {
                $q->where('title', 'ilike', $like)->orWhere('description', 'ilike', $like);
            });
        }

        /*
         * TASKS-LEDGER-001 — the page is bounded, and the counts describe the LEDGER.
         *
         * This ended in `$query->get()` with no limit: the comment above cites 2,105 tasks in one
         * tenant, and every visit fetched and rendered all of them. The page then filtered that array
         * in the browser and computed «open», «overdue» and «done» from it.
         *
         * Both halves have to move together. Paginating alone would leave those three counts
         * describing whichever page arrived — the exact defect the alerts queue was fixed for, «the
         * queue counts what exists, not what fitted», reintroduced on the next screen along. So the
         * counts are taken over the whole filtered scope, in one grouped query, and travel in `meta`
         * beside the page.
         *
         * `clone` before counting: `paginate()` mutates the builder it runs on.
         */
        $counting = clone $query;

        $page = $query->paginate(min(max($request->integer('per_page', 25), 1), 100));

        /*
         * Counted on the ELOQUENT builder. `->getQuery()` returns the underlying query builder and
         * drops every global scope with it, and `Task` carries `BelongsToTenant` and
         * `BelongsToProject` — so this status breakdown counted other projects' and other tenants'
         * tasks while the page beside it showed this project's.
         *
         * Third occurrence of one line in three controllers. The campaigns ledger reported «20
         * active» for a project holding three, and the sync-run log attributed other pipelines'
         * failures to whoever was reading.
         */
        $byStatus = (clone $counting)->reorder()
            ->select('status')
            ->selectRaw('count(*) as c')
            ->groupBy('status')
            ->pluck('c', 'status');

        $open = 0;
        $done = 0;
        foreach ($byStatus as $status => $count) {
            if (in_array($status, self::OPEN_STATUSES, true)) {
                $open += (int) $count;
            } elseif ($status === 'completed') {
                $done += (int) $count;
            }
        }

        /* Overdue is the model's own rule: a due date in the past that nobody has finished. */
        $overdue = (clone $counting)->reorder()
            ->whereNotNull('due_date')
            ->whereDate('due_date', '<', now()->toDateString())
            ->whereNotIn('status', ['completed', 'cancelled'])
            ->count();

        // OPS-V2-TASKS-SIDE-001 — the side board of the approved design, over the same filtered scope as these counts.
        $board = TaskBoard::of($counting, self::OPEN_STATUSES);

        TaskSources::attach($page->items());

        return ApiResponse::success(
            TaskResource::collection($page->items()),
            'Tasks retrieved.',
            meta: [
                'total' => $page->total(),
                'per_page' => $page->perPage(),
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'counts' => ['open' => $open, 'done' => $done, 'overdue' => $overdue],
                'board' => $board,
            ],
        );
    }

    public function store(Request $request): JsonResponse
    {
        abort_unless($request->user()->hasPermission('tasks.create'), 403);

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:200'],
            'description' => ['nullable', 'string'],
            'status' => ['sometimes', Rule::in(self::STATUSES)],
            'priority' => ['sometimes', Rule::in(['low', 'normal', 'high', 'urgent'])],
            'project_id' => ['nullable', 'uuid', Rule::exists('projects', 'id')->where('tenant_id', app(TenantContext::class)->tenantId())],
            'client_workspace_id' => ['nullable', 'uuid', Rule::exists('client_workspaces', 'id')->where('tenant_id', app(TenantContext::class)->tenantId())],
            'assignee_id' => ['nullable', 'integer', new UserInCurrentTenant],
            'due_date' => ['nullable', 'date'],
            'checklist' => ['nullable', 'array'],
            // OPS-V2-TASK-REQUIRED-001 — what the task must deliver, in a few words («حد 7,750 ر.س»).
            'required_outcome' => ['nullable', 'string', 'max:120'],
        ]);

        $validated = $this->placeInReach($request->user(), $validated);
        $validated = $this->requiredIntoMeta($validated, []);

        $task = Task::create(array_merge($validated, ['created_by' => Auth::id()]));

        return ApiResponse::success(new TaskResource($task), 'Task created.', status: 201);
    }

    public function update(Request $request, Task $task): JsonResponse
    {
        abort_unless($request->user()->hasPermission('tasks.update'), 403);

        // The same ceiling the list obeys — otherwise a task hidden from the roster could still be
        // rewritten by guessing its id, which is the whole point of enforcing scope in the backend.
        abort_unless($this->scopes->canReachRow(
            $request->user(),
            $task->client_workspace_id === null ? null : (string) $task->client_workspace_id,
            (int) $task->created_by === (int) $request->user()->id || (int) $task->assignee_id === (int) $request->user()->id,
        ), 403);
        abort_unless(app(ProjectReach::class)->canReachRow($request->user(), $task->project_id === null ? null : (string) $task->project_id), 403);

        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'max:200'],
            'description' => ['nullable', 'string'],
            'status' => ['sometimes', Rule::in(self::STATUSES)],
            'priority' => ['sometimes', Rule::in(['low', 'normal', 'high', 'urgent'])],
            'assignee_id' => ['nullable', 'integer', new UserInCurrentTenant],
            'due_date' => ['nullable', 'date'],
            'checklist' => ['nullable', 'array'],
            // CLIENT-PORTAL-TASKS-001 — whether the client sees this task in their portal.
            'client_visible' => ['sometimes', 'boolean'],
            'required_outcome' => ['nullable', 'string', 'max:120'],
        ]);

        $task->update($this->requiredIntoMeta($validated, is_array($task->meta) ? $task->meta : []));

        return ApiResponse::success(new TaskResource($task), 'Task updated.');
    }

    /**
     * OPS-V2-TASK-REQUIRED-001 — «المطلوب» lives in the task's `meta` beside what the creating code already wrote there
     * (`source`, `alert_type`), so no column is added and nothing else in `meta` is touched. Sent empty, it is removed;
     * not sent, it is left as it was.
     *
     * @param  array<string, mixed>  $validated
     * @param  array<string, mixed>  $meta
     * @return array<string, mixed>
     */
    private function requiredIntoMeta(array $validated, array $meta): array
    {
        if (! array_key_exists('required_outcome', $validated)) {
            return $validated;
        }
        $required = is_string($validated['required_outcome']) ? trim($validated['required_outcome']) : '';
        unset($validated['required_outcome']);
        if ($required === '') {
            unset($meta['required']);
        } else {
            $meta['required'] = $required;
        }
        $validated['meta'] = $meta;

        return $validated;
    }

    /**
     * Where the task is filed has to be somewhere the creator reaches, and the pair has to agree.
     *
     * The ceiling is applied with the same resolver the list and update use. A project or client outside it answers
     * exactly like one that does not exist (422), so the exists-rule is no longer a probe for ids beyond the ceiling;
     * a project fixes its client, and a client that disagrees with it is refused rather than half-honoured.
     *
     * @param  array<string,mixed>  $data
     * @return array<string,mixed>
     */
    private function placeInReach(User $user, array $data): array
    {
        $projectId = $data['project_id'] ?? null;
        $clientId = $data['client_workspace_id'] ?? null;

        if ($projectId !== null) {
            $projectClient = Project::query()->whereKey($projectId)->value('client_workspace_id');
            $projectClient = $projectClient !== null ? (string) $projectClient : null;

            if ($clientId !== null && $projectClient !== $clientId) {
                throw ValidationException::withMessages(['client_workspace_id' => 'The project does not belong to this client.']);
            }
            $clientId = $projectClient;
            if ($projectClient === null) {
                // A project with no client cannot be reached through the ceiling — only an unrestricted caller files there.
                $this->refuseUnlessUnrestricted($user, 'project_id');
            }
        }

        if ($projectId !== null && ! app(ProjectReach::class)->canReachRow($user, (string) $projectId)) {
            // Another project of the same client answers exactly like one that does not exist.
            throw ValidationException::withMessages(['project_id' => 'The selected value is invalid.']);
        }

        if ($clientId !== null && ! $this->scopes->canReach($user, (string) $clientId)) {
            throw ValidationException::withMessages([$projectId !== null ? 'project_id' : 'client_workspace_id' => 'The selected value is invalid.']);
        }

        $data['client_workspace_id'] = $clientId;

        return $data;
    }

    private function refuseUnlessUnrestricted(User $user, string $field): void
    {
        if ($this->scopes->reachableClientIds($user) !== null) {
            throw ValidationException::withMessages([$field => 'The selected value is invalid.']);
        }
    }
}
