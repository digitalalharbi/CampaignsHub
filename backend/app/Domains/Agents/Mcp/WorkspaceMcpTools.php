<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Audit\AuditLogger;
use App\Domains\Tenancy\Context\TenantContext;
use App\Models\User;
use Illuminate\Support\Facades\Cache;

/**
 * MCP-WORKSPACE-001 — a workspace's clients, projects and team managed from the conversation. Owner 2026-12-05, batch 3 of
 * «تحكم كامل من المحادثة».
 *
 * Nothing is written here. Every change is one of the product's own routes, named in the fixed list below and run in-process as
 * the person through `InternalApi`: the page's permission checks, plan limits («clients», «projects», «team_members»), validation,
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

    private const TOKEN_MINUTES = 30;

    /**
     * action => [method, route, target argument (or null), permission, fields it may carry, fixed fields added to the body].
     *
     * @var array<string, array{0: string, 1: string, 2: ?string, 3: string, 4: list<string>, 5?: array<string, mixed>}>
     */
    private const ACTIONS = [
        'create_client' => ['POST', 'client-workspaces', null, 'workspaces.create', ['name', 'mode', 'default_currency', 'create_project']],
        'update_client' => ['PATCH', 'client-workspaces/{id}', 'client_id', 'clients.update', ['name', 'mode']],
        // The client page's own archive: its projects are archived with it (PROJECT-LIFECYCLE-001 §8); the name it asks typed is
        // the one the preview read, sent by this tool, never by the conversation.
        'archive_client' => ['POST', 'app/clients/{id}/archive', 'client_id', 'clients.archive', ['reason']],
        'restore_client' => ['POST', 'app/clients/{id}/restore', 'client_id', 'clients.restore', []],
        'create_project' => ['POST', 'projects', null, 'projects.create', ['client_workspace_id', 'name', 'status']],
        'update_project' => ['PATCH', 'projects/{id}', 'project_id', 'projects.update', ['name', 'status']],
        'pause_project' => ['POST', 'projects/{id}/pause', 'project_id', 'projects.update', []],
        'resume_project' => ['POST', 'projects/{id}/resume', 'project_id', 'projects.update', []],
        'archive_project' => ['POST', 'projects/{id}/archive', 'project_id', 'projects.archive', ['unlink_accounts', 'reason']],
        'restore_project' => ['POST', 'projects/{id}/restore', 'project_id', 'projects.restore', ['relink_accounts'], ['confirm' => true]],
        'invite_member' => ['POST', 'settings/access/invitations', null, 'settings.manage', ['email', 'category', 'areas', 'sections', 'client_ids', 'reason']],
        'update_member' => ['PUT', 'settings/access/members/{id}', 'user_id', 'settings.manage', ['category', 'areas', 'sections', 'client_ids', 'reason']],
        'resend_invitation' => ['POST', 'settings/access/invitations/{id}/resend', 'invitation_id', 'settings.manage', []],
        'withdraw_invitation' => ['DELETE', 'settings/team/invitations/{id}', 'invitation_id', 'settings.manage', []],
        'switch_member' => ['POST', 'settings/team/{id}/toggle', 'user_id', 'settings.manage', []],
    ];

    /** Where the record a change targets is read for the preview; members and invitations are read from the team list. */
    private const SHOW = ['client_id' => 'client-workspaces/{id}', 'project_id' => 'projects/{id}'];

    private const MEMBER_KEYS = ['id', 'name', 'email', 'category', 'category_name_ar', 'category_name_en', 'is_owner', 'status', 'areas', 'sections', 'scope'];

    private const INVITATION_KEYS = ['id', 'email', 'category', 'category_name_ar', 'status', 'delivery_status', 'expires_at', 'areas', 'sections', 'scope'];

    public function __construct(private readonly InternalApi $api, private readonly TenantContext $tenants, private readonly AuditLogger $audit) {}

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
            self::CHANGE => collect(self::ACTIONS)->contains(fn (array $a): bool => $user->hasPermission($a[3])),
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
            return $this->refusal($res);
        }
        $rows = (array) ($res['body']['data'] ?? []);

        return ['clients' => array_values(array_map(static fn ($c): array => array_intersect_key((array) $c, array_flip(['id', 'name', 'mode', 'status', 'projects_count', 'created_at'])), $rows))];
    }

    private function team(User $user): array
    {
        $res = $this->api->call($user, 'GET', 'api/v1/settings/access');
        if ($res['status'] !== 200) {
            return $this->refusal($res);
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
        [$method, $route, $target, $permission, $fields] = $def;
        if (! $user->hasPermission($permission)) {
            return ['error' => 'This person cannot do that on the page, so it is not offered here.'];
        }

        $id = $target === null ? null : trim((string) ($args[$target] ?? ''));
        if ($target !== null && ($id === '' || ! preg_match('/^[0-9A-Za-z-]{1,64}$/', $id))) {
            return ['error' => "{$action} needs {$target}."];
        }
        $body = array_intersect_key($args, array_flip($fields));
        ksort($body);
        $uri = 'api/v1/'.str_replace('{id}', (string) $id, $route);

        $now = $target !== null && isset(self::SHOW[$target]) ? $this->current($user, str_replace('{id}', (string) $id, self::SHOW[$target])) : null;
        if (is_array($now) && isset($now['error'])) {
            return $now;
        }
        // The record as the preview read it: a token for it is refused once anything on it changed.
        $state = is_array($now) ? hash('sha256', (string) json_encode($now)) : '';
        $tenantId = (string) $this->tenants->tenantId();

        $token = trim((string) ($args['confirm_token'] ?? ''));
        if ($token === '') {
            $issued = (string) now()->getTimestamp();

            return [
                'preview' => true,
                'action' => $action,
                'will_send' => [$method => $uri, 'values' => $body],
                'record_now' => $now,
                'confirm_token' => $issued.'.'.$this->sign($tenantId, $action, $id, $body, $state, $issued),
                'note' => 'Nothing has changed. Show this to the person; call again with the same values and confirm_token once they approve.',
            ];
        }

        [$issued, $mac] = array_pad(explode('.', $token, 2), 2, '');
        if (! ctype_digit($issued) || (int) $issued < now()->subMinutes(self::TOKEN_MINUTES)->getTimestamp()) {
            return ['error' => 'This confirm_token has expired. Ask for a new preview.'];
        }
        if (! hash_equals($this->sign($tenantId, $action, $id, $body, $state, $issued), $mac)) {
            return ['error' => 'This confirm_token is for another change, or the record changed since the preview. Ask for a new preview.'];
        }

        $spent = 'mcp-workspace:'.hash('sha256', $tenantId.'|'.$token);
        $earlier = Cache::get($spent);
        if (is_array($earlier)) {
            return $earlier + ['already_done' => true];
        }

        $fixed = $def[5] ?? [];
        if ($action === 'archive_client') {
            $fixed['confirm_name'] = (string) ($now['name'] ?? '');
        }
        $res = $this->api->call($user, $method, $uri, $body + $fixed);
        if ($res['status'] < 200 || $res['status'] >= 300) {
            return $this->refusal($res);
        }

        $out = ['done' => true, 'action' => $action, 'result' => $this->slim($res['body']['data'] ?? null), 'message' => $res['body']['message'] ?? null];
        Cache::put($spent, $out, now()->addMinutes(self::TOKEN_MINUTES + 5));
        $this->audit->log(action: 'mcp.workspace.changed', entityType: 'mcp_tool', entityId: $action, after: ['action' => $action, 'target' => $id, 'fields' => array_keys($body)]);

        return $out;
    }

    /** @return array<string, mixed>|null */
    private function current(User $user, string $path): ?array
    {
        $res = $this->api->call($user, 'GET', 'api/v1/'.$path);
        if ($res['status'] === 404) {
            return ['error' => 'No such record in this workspace, or this person cannot reach it.'];
        }
        if ($res['status'] !== 200) {
            return $this->refusal($res);
        }

        return $this->slim($res['body']['data'] ?? null);
    }

    /** The fields a person reads on the page, not the whole resource. */
    private function slim(mixed $data): ?array
    {
        if (! is_array($data)) {
            return null;
        }

        return array_intersect_key($data, array_flip(['id', 'name', 'email', 'mode', 'status', 'default_currency', 'client_workspace_id', 'category', 'archived_at', 'updated_at', 'created_at', 'lifecycle']));
    }

    /** @param  array<string, mixed>  $body */
    private function sign(string $tenantId, string $action, ?string $id, array $body, string $state, string $issued): string
    {
        return hash_hmac('sha256', (string) json_encode([$tenantId, $action, $id, $body, $state, $issued]), 'mcp-workspace:'.config('app.key'));
    }

    /**
     * The page's own answer when it refused: its status, message and the fields it named, never a stack.
     *
     * @param  array{status: int, body: mixed}  $res
     * @return array<string, mixed>
     */
    private function refusal(array $res): array
    {
        $body = is_array($res['body']) ? $res['body'] : [];

        return ['error' => match (true) {
            $res['status'] === 403 => 'Refused: this person cannot do that in this workspace.',
            $res['status'] === 404 => 'No such record in this workspace, or this person cannot reach it.',
            $res['status'] === 402 => 'The workspace\'s plan limit is reached.',
            $res['status'] === 429 => 'Too many changes in a minute; try again shortly.',
            default => (string) ($body['message'] ?? 'The product could not complete this.'),
        }, 'status' => $res['status']] + (isset($body['errors']) && is_array($body['errors']) ? ['fields' => $body['errors']] : []);
    }
}
