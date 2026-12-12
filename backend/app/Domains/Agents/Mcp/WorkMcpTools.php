<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;

/**
 * MCP-WORK-001 — tasks and short links made and changed from the conversation (ChatGPT / Claude parity, owner 2026-12-12).
 *
 * Nothing is written here: each action is one of the product's own routes from the fixed list, previewed first and sent once
 * with the preview's token (`ConfirmedRoutes`), so the page's permissions, modules, validation, audit and
 * notices answer exactly as when the person presses the button. No deletion is in the list.
 */
final class WorkMcpTools
{
    public const CHANGE = 'change_work';

    /**
     * action => [method, route, permission, fields it may carry].
     *
     * @var array<string, array{0: string, 1: string, 2: string, 3: list<string>}>
     */
    private const ACTIONS = [
        'create_task' => ['POST', 'tasks', 'tasks.create', ['title', 'description', 'status', 'priority', 'project_id', 'client_workspace_id', 'assignee_id', 'due_date']],
        'update_task' => ['PATCH', 'tasks/{task_id}', 'tasks.update', ['title', 'description', 'status', 'priority', 'assignee_id', 'due_date', 'client_visible']],
        'create_short_link' => ['POST', 'short-links', 'campaigns.view', ['kind', 'value', 'message', 'mode', 'slug', 'expires_at', 'utm']],
        'update_short_link' => ['PATCH', 'short-links/{link_id}', 'campaigns.view', ['message', 'mode', 'expires_at']],
        'disable_short_link' => ['POST', 'short-links/{link_id}/disable', 'campaigns.view', []],
        'enable_short_link' => ['POST', 'short-links/{link_id}/enable', 'campaigns.view', []],
    ];

    private const KEEP = ['id', 'title', 'status', 'priority', 'due_date', 'project_id', 'assignee_id', 'client_visible', 'kind', 'slug', 'short_url', 'url', 'destination', 'mode', 'message', 'is_active', 'expires_at'];

    public function __construct(private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return $name === self::CHANGE;
    }

    public static function allows(User $user): bool
    {
        return collect(self::ACTIONS)->contains(fn (array $a): bool => $user->hasPermission($a[2]));
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $string = ['type' => 'string'];

        return [[
            'name' => self::CHANGE,
            'description' => 'Create or change a task, or a short link (a tracked link or a WhatsApp link), through the product\'s own page logic: create_task, update_task (including client_visible: whether the client sees it in their portal), create_short_link, update_short_link, disable_short_link, enable_short_link. Nothing is deleted. Call it first WITHOUT confirm_token: that changes nothing and answers exactly what would be sent and a confirm_token. Show that to the person; once they approve, call again with the same values and the token.',
            'inputSchema' => ['type' => 'object', 'properties' => [
                'action' => ['type' => 'string', 'enum' => array_keys(self::ACTIONS)],
                'task_id' => ['type' => 'string', 'description' => 'For update_task.'],
                'link_id' => ['type' => 'string', 'description' => 'For the short link changes: from get_tracking.'],
                'title' => $string, 'description' => $string,
                'status' => ['type' => 'string', 'description' => 'A task\'s state, e.g. todo, in_progress, completed.'],
                'priority' => ['type' => 'string', 'enum' => ['low', 'normal', 'high', 'urgent']],
                'project_id' => ['type' => 'string', 'description' => 'create_task: from list_projects.'],
                'client_workspace_id' => ['type' => 'string', 'description' => 'create_task: from list_clients.'],
                'assignee_id' => ['type' => 'integer'],
                'due_date' => ['type' => 'string', 'description' => 'YYYY-MM-DD.'],
                'client_visible' => ['type' => 'boolean'],
                'kind' => ['type' => 'string', 'enum' => ['link', 'whatsapp']],
                'value' => ['type' => 'string', 'description' => 'create_short_link: the address, or the WhatsApp number.'],
                'message' => ['type' => 'string', 'description' => 'WhatsApp: the message waiting in the composer.'],
                'mode' => ['type' => 'string', 'enum' => ['redirect', 'landing']],
                'slug' => $string,
                'expires_at' => ['type' => 'string', 'description' => 'A date and time.'],
                'utm' => ['type' => 'object'],
                'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
            ], 'required' => ['action'], 'additionalProperties' => false],
        ]];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, array $args): array
    {
        $action = (string) ($args['action'] ?? '');
        $def = self::ACTIONS[$action] ?? null;
        if ($def === null) {
            return ['error' => 'Unknown action. One of: '.implode(', ', array_keys(self::ACTIONS)).'.'];
        }
        if (isset($args['client_visible']) && is_string($args['client_visible'])) {
            $args['client_visible'] = strtolower($args['client_visible']) === 'true';
        }
        // A short link's state is read from the library for the preview.
        $show = str_contains($def[1], '{link_id}') ? ['short-links', 'link_id'] : null;

        return $this->routes->run($user, 'work', $action, $def, $show, self::KEEP, $args);
    }
}
