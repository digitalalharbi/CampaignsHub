<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;

/**
 * MCP-FOLLOWUP-001 — what needs the person today, from the conversation: the morning brief and the follow-up tasks, and a task
 * snoozed or closed.
 *
 * `get_followup` reads the follow-up page's own answers (`/followup/brief`, `/followup/tasks`, `/followup/tasks/{id}`): the same
 * brief the home page draws, the same open, snoozed and done lists with their counts, one task with its history. It adds no figure of
 * its own. `change_followup` snoozes or closes ONE task through the page's own routes, previewed first and sent once with the preview's
 * token; only a token made to decide holds it. Reassigning and rerouting stay on the page. The routes answer exactly as on the page:
 * the portal gate, the plan key, and the member's own reach of projects.
 */
final class FollowupMcpTools
{
    public const GET = 'get_followup';

    public const CHANGE = 'change_followup';

    private const VIEWS = ['brief', 'tasks', 'task'];

    private const STATUSES = ['open', 'snoozed', 'done', 'all'];

    private const ACTIONS = ['snooze', 'close'];

    private const PRESETS = ['1h', 'tomorrow', 'next_week'];

    private const ID = '/^[0-9A-Za-z-]{1,64}$/';

    /** What a person reads of a task on the page, not its internal parameters. */
    private const TASK_KEEP = ['id', 'title', 'reason', 'status', 'project_id', 'project_name', 'due_on', 'snoozed_until', 'assigned_name', 'opened_at', 'closed_at', 'closed_how'];

    public function __construct(private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::GET, self::CHANGE], true);
    }

    public static function allows(User $user, string $tool): bool
    {
        return self::handles($tool) && $user->hasPermission('notifications.view');
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        return [
            [
                'name' => self::GET,
                'description' => 'What needs the person today. view=brief (default): the morning brief, as the home page shows it (optionally for a date, YYYY-MM-DD, or narrowed with project_id). view=tasks: the follow-up tasks with counts (status open by default; mine=true for those assigned to the person; project_id to narrow). view=task: one task with its history (needs task_id from view=tasks). Read only.',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'view' => ['type' => 'string', 'enum' => self::VIEWS],
                        'status' => ['type' => 'string', 'enum' => self::STATUSES, 'description' => 'view=tasks only.'],
                        'mine' => ['type' => 'boolean', 'description' => 'view=tasks: only tasks assigned to the person.'],
                        'project_id' => ['type' => 'string', 'description' => 'From list_projects.'],
                        'date' => ['type' => 'string', 'description' => 'view=brief: a day (YYYY-MM-DD); the latest brief when missing.'],
                        'task_id' => ['type' => 'string', 'description' => 'view=task: from view=tasks.'],
                    ],
                    'required' => [],
                    'additionalProperties' => false,
                ],
            ],
            [
                'name' => self::CHANGE,
                'description' => 'Snooze or close ONE follow-up task, as the buttons on the page do. action=snooze needs preset (1h, tomorrow, next_week); action=close takes an optional why. Call it first WITHOUT confirm_token: that changes nothing and answers the task as it stands, exactly what would be sent and a confirm_token. Show it to the person; once they approve, call again with the same values and the token.',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'action' => ['type' => 'string', 'enum' => self::ACTIONS],
                        'task_id' => ['type' => 'string', 'description' => 'From get_followup view=tasks.'],
                        'preset' => ['type' => 'string', 'enum' => self::PRESETS, 'description' => 'action=snooze.'],
                        'why' => ['type' => 'string', 'description' => 'action=close: a short reason (kept in the task history).'],
                        'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
                    ],
                    'required' => ['action', 'task_id'],
                    'additionalProperties' => false,
                ],
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        return $name === self::CHANGE ? $this->change($user, $args) : $this->read($user, $args);
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function read(User $user, array $args): array
    {
        $view = (string) ($args['view'] ?? 'brief');
        if (! in_array($view, self::VIEWS, true)) {
            return ['error' => 'view is one of: '.implode(', ', self::VIEWS).'.'];
        }
        $project = (string) ($args['project_id'] ?? '');
        if ($project !== '' && preg_match(self::ID, $project) !== 1) {
            return ['error' => 'project_id is not an id from list_projects.'];
        }

        if ($view === 'task') {
            $id = (string) ($args['task_id'] ?? '');
            if (preg_match(self::ID, $id) !== 1) {
                return ['error' => 'view=task needs task_id.'];
            }
            $res = $this->api->call($user, 'GET', 'api/v1/followup/tasks/'.$id);

            return $res['status'] === 200 ? ['view' => $view, 'task' => $this->slimTask($res['body']['data'] ?? []) + ['history' => $res['body']['data']['history'] ?? []]] : ConfirmedRoutes::refusal($res);
        }

        if ($view === 'tasks') {
            $status = (string) ($args['status'] ?? 'open');
            if (! in_array($status, self::STATUSES, true)) {
                return ['error' => 'status is one of: '.implode(', ', self::STATUSES).'.'];
            }
            $query = ['status' => $status] + ($project !== '' ? ['project_id' => $project] : []) + (filter_var($args['mine'] ?? false, FILTER_VALIDATE_BOOLEAN) ? ['mine' => 1] : []);
            $res = $this->api->call($user, 'GET', 'api/v1/followup/tasks', $query);
            if ($res['status'] !== 200) {
                return ConfirmedRoutes::refusal($res);
            }
            $rows = array_values(array_filter((array) ($res['body']['data'] ?? []), 'is_array'));

            return ['view' => $view, 'counts' => $res['body']['meta']['counts'] ?? null, 'tasks' => array_map(fn (array $t): array => $this->slimTask($t), $rows)];
        }

        $date = (string) ($args['date'] ?? '');
        if ($date !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) {
            return ['error' => 'date is a day, YYYY-MM-DD.'];
        }
        $query = ($date !== '' ? ['date' => $date] : []) + ($project !== '' ? ['project' => $project] : []);
        $res = $this->api->call($user, 'GET', 'api/v1/followup/brief', $query);
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }

        return ['view' => $view, 'brief' => $res['body']['data'] ?? null];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function change(User $user, array $args): array
    {
        $action = (string) ($args['action'] ?? '');
        if (! in_array($action, self::ACTIONS, true)) {
            return ['error' => 'action is one of: '.implode(', ', self::ACTIONS).'.'];
        }
        if ($action === 'snooze' && ! in_array((string) ($args['preset'] ?? ''), self::PRESETS, true)) {
            return ['error' => 'snooze needs preset: '.implode(', ', self::PRESETS).'.'];
        }
        $def = $action === 'snooze'
            ? ['POST', 'followup/tasks/{task_id}/snooze', 'notifications.view', ['preset']]
            : ['POST', 'followup/tasks/{task_id}/close', 'notifications.view', ['why']];

        return $this->routes->run($user, 'followup', $action, $def, ['followup/tasks/{task_id}'], self::TASK_KEEP, $args);
    }

    /**
     * @param  array<string, mixed>  $task
     * @return array<string, mixed>
     */
    private function slimTask(array $task): array
    {
        return array_intersect_key($task, array_flip(self::TASK_KEEP));
    }
}
