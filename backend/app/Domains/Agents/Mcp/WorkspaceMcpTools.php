<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;

/**
 * MCP-WORKSPACE-001 — a workspace's clients, projects and team managed from the conversation. Owner 2026-12-05, batch 3 of
 * «تحكم كامل من المحادثة».
 *
 * Nothing is written here. Every change is one of the product's own routes, named in the fixed list below and run in-process as
 * the person (`ConfirmedRoutes` over `InternalApi`): the page's permission checks, plan limits («clients», «projects», «team_members»), validation,
 * audit rows, invitation mail and notices run exactly as when the person presses the button. The conversation picks an action
 * from the list and fills its named fields; it can never name a route, a method or a field the list does not hold. Permanent
 * removal is not in the list: a client or a project is archived (and restored), never purged; a member is suspended, never removed.
 *
 * Every change is shown before it is made: `change_workspace` without a `confirm_token` changes nothing and answers the record as
 * it stands (where there is one), exactly what would be sent, and a token. The same call with that token sends it. The token binds
 * the workspace, the action, the target, every value and the record as the preview read it, and lasts 30 minutes, so it cannot send another
 * change, nor the same change after the record moved. A token is spent once: sending it again answers what the first send did.
 */
final class WorkspaceMcpTools
{
    public const CLIENTS = 'list_clients';

    public const TEAM = 'list_team';

    public const CHANGE = 'change_workspace';

    /**
     * action => [method, route, permission, fields it may carry, values the tool adds itself]. A route's `{name}` is the argument of
     * that name, an id.
     *
     * @var array<string, array{0: string, 1: string, 2: string, 3: list<string>, 4?: array<string, mixed>}>
     */
    private const ACTIONS = [
        'create_client' => ['POST', 'client-workspaces', 'workspaces.create', ['name', 'mode', 'default_currency', 'create_project']],
        'update_client' => ['PATCH', 'client-workspaces/{client_id}', 'clients.update', ['name', 'mode']],
        // The client page's own archive: its projects are archived with it (PROJECT-LIFECYCLE-001 §8); the name it asks typed is
        // the one the preview read, sent by this tool, never by the conversation.
        'archive_client' => ['POST', 'app/clients/{client_id}/archive', 'clients.archive', ['reason'], ['confirm_name' => '@record.name']],
        'restore_client' => ['POST', 'app/clients/{client_id}/restore', 'clients.restore', []],
        'create_project' => ['POST', 'projects', 'projects.create', ['client_workspace_id', 'name', 'status']],
        'update_project' => ['PATCH', 'projects/{project_id}', 'projects.update', ['name', 'status']],
        'pause_project' => ['POST', 'projects/{project_id}/pause', 'projects.update', []],
        'resume_project' => ['POST', 'projects/{project_id}/resume', 'projects.update', []],
        'archive_project' => ['POST', 'projects/{project_id}/archive', 'projects.archive', ['unlink_accounts', 'reason']],
        'restore_project' => ['POST', 'projects/{project_id}/restore', 'projects.restore', ['relink_accounts'], ['confirm' => true]],
        'invite_member' => ['POST', 'settings/access/invitations', 'settings.manage', ['email', 'category', 'areas', 'sections', 'client_ids', 'reason']],
        'update_member' => ['PUT', 'settings/access/members/{user_id}', 'settings.manage', ['category', 'areas', 'sections', 'client_ids', 'reason']],
        'resend_invitation' => ['POST', 'settings/access/invitations/{invitation_id}/resend', 'settings.manage', []],
        'withdraw_invitation' => ['DELETE', 'settings/team/invitations/{invitation_id}', 'settings.manage', []],
        'switch_member' => ['POST', 'settings/team/{user_id}/toggle', 'settings.manage', []],
    ];

    /** Where the record a change targets is read for the preview; members and invitations are read from the team list. */
    private const SHOW = ['client_id' => 'client-workspaces/{client_id}', 'project_id' => 'projects/{project_id}'];

    private const KEEP = ['id', 'name', 'email', 'mode', 'status', 'default_currency', 'client_workspace_id', 'category', 'archived_at', 'updated_at', 'created_at', 'lifecycle', 'is_archived', 'projects_archived'];

    private const MEMBER_KEYS = ['id', 'name', 'email', 'category', 'category_name_ar', 'category_name_en', 'is_owner', 'status', 'areas', 'sections', 'scope'];

    private const INVITATION_KEYS = ['id', 'email', 'category', 'category_name_ar', 'status', 'delivery_status', 'expires_at', 'areas', 'sections', 'scope'];

    public function __construct(private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::CLIENTS, self::TEAM, self::CHANGE], true);
    }

    /** Listed for a person who may do it on the page; a change is listed when at least one of its actions is theirs. */
    public static function allows(User $user, string $tool): bool
    {
        return match ($tool) {
            self::CLIENTS => $user->hasPermission('workspaces.view') || $user->hasPermission('clients.view'),
            self::TEAM => $user->hasPermission('settings.manage'),
            self::CHANGE => collect(self::ACTIONS)->contains(fn (array $a): bool => $user->hasPermission($a[2])),
            default => false,
        };
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $string = ['type' => 'string'];

        return [
            [
                'name' => self::CLIENTS,
                'description' => 'The workspace\'s clients (an agency\'s roster) with their id, mode and state. Projects are read with list_projects.',
                'inputSchema' => ['type' => 'object', 'properties' => (object) [], 'additionalProperties' => false],
            ],
            [
                'name' => self::TEAM,
                'description' => 'The workspace\'s team: members (id, name, email, category, state, areas, sections, client scope), pending invitations, the categories that can be given and the client ids a member can be scoped to.',
                'inputSchema' => ['type' => 'object', 'properties' => (object) [], 'additionalProperties' => false],
            ],
            [
                'name' => self::CHANGE,
                'description' => 'Change one thing in the workspace through the product\'s own page logic: create, edit, archive or restore a client; create, edit, pause, resume, archive or restore a project; invite a member, edit a member\'s category, areas, sections and clients, resend or withdraw an invitation, suspend or reactivate a member (switch_member). Nothing is ever deleted for good. Call it first WITHOUT confirm_token: that changes nothing and answers the record as it is, exactly what would be sent, and a confirm_token. Show that to the person; once they approve, call again with the same values and the token. Plan limits, permissions and validation answer as on the page.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'action' => ['type' => 'string', 'enum' => array_keys(self::ACTIONS)],
                    'client_id' => ['type' => 'string', 'description' => 'For update/archive/restore_client: from list_clients.'],
                    'project_id' => ['type' => 'string', 'description' => 'For update/pause/resume/archive/restore_project: from list_projects.'],
                    'user_id' => ['type' => 'string', 'description' => 'For update_member and switch_member: a member id from list_team.'],
                    'invitation_id' => ['type' => 'string', 'description' => 'For resend_invitation and withdraw_invitation: from list_team.'],
                    'name' => $string,
                    'mode' => ['type' => 'string', 'enum' => ['managed', 'collaborative', 'self_service'], 'description' => 'A client\'s mode: managed (the agency runs it), collaborative, self_service.'],
                    'default_currency' => ['type' => 'string', 'description' => 'Three letters, e.g. SAR.'],
                    'create_project' => ['type' => 'boolean', 'description' => 'create_client: also open its first project.'],
                    'client_workspace_id' => ['type' => 'string', 'description' => 'create_project: the client it belongs to, from list_clients.'],
                    'status' => ['type' => 'string', 'description' => 'A project\'s state, e.g. active or paused.'],
                    'email' => $string,
                    'category' => ['type' => 'string', 'description' => 'A category slug from list_team.'],
                    'areas' => ['type' => 'object', 'description' => 'area => level, as list_team names them.'],
                    'sections' => ['type' => 'object', 'description' => 'section => true/false, as list_team names them.'],
                    'client_ids' => ['type' => 'array', 'items' => $string, 'description' => 'The clients a member reaches; empty for every client the category allows.'],
                    'unlink_accounts' => ['type' => 'boolean'],
                    'relink_accounts' => ['type' => 'boolean'],
                    'reason' => $string,
                    'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
                ], 'required' => ['action'], 'additionalProperties' => false],
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        return match ($name) {
            self::CLIENTS => $this->clients($user),
            self::TEAM => $this->team($user),
            default => $this->change($user, $args),
        };
    }

    private function clients(User $user): array
    {
        $res = $this->api->call($user, 'GET', 'api/v1/client-workspaces');
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }
        $rows = (array) ($res['body']['data'] ?? []);

        return ['clients' => array_values(array_map(static fn ($c): array => array_intersect_key((array) $c, array_flip(['id', 'name', 'mode', 'status', 'projects_count', 'created_at'])), $rows))];
    }

    private function team(User $user): array
    {
        $res = $this->api->call($user, 'GET', 'api/v1/settings/access');
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }
        $d = (array) ($res['body']['data'] ?? []);
        $pick = static fn (array $rows, array $keys): array => array_values(array_map(static fn ($r): array => array_intersect_key((array) $r, array_flip($keys)), $rows));

        return [
            'members' => $pick((array) ($d['members'] ?? []), self::MEMBER_KEYS),
            'invitations' => $pick((array) ($d['invitations'] ?? []), self::INVITATION_KEYS),
            'categories' => $pick((array) ($d['categories'] ?? []), ['slug', 'name_ar', 'name_en', 'preset']),
            'areas' => $d['areas'] ?? [],
            'sections' => $d['sections'] ?? [],
            'clients' => $d['clients'] ?? [],
        ];
    }

    /** @param  array<string, mixed>  $args */
    private function change(User $user, array $args): array
    {
        $action = (string) ($args['action'] ?? '');
        $def = self::ACTIONS[$action] ?? null;
        if ($def === null) {
            return ['error' => 'Unknown action. One of: '.implode(', ', array_keys(self::ACTIONS)).'.'];
        }
        // The record the action names is read for the preview; the one named argument in its route says which.
        $show = null;
        foreach (self::SHOW as $arg => $route) {
            if (str_contains($def[1], '{'.$arg.'}')) {
                $show = [$route];
            }
        }

        return $this->routes->run($user, 'workspace', $action, $def, $show, self::KEEP, $args);
    }
}
