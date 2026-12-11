<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;

/**
 * MCP-INTEGRATIONS-001 — the integrations centre from the conversation: what is connected, which clients need an action, and a sync.
 *
 * Reading is one of three GETs of the page's own routes (the connection board, the per-client overview, one project's links); the
 * provider sign-in's personal fields (the login email) are never returned. A sync is one of two routes in the fixed list below,
 * previewed and sent once through `ConfirmedRoutes`, so the route's own checks answer as on the page. Nothing here connects,
 * revokes or removes a source: those need the platform's own consent screen, which is the person's act.
 */
final class IntegrationMcpTools
{
    public const GET = 'get_integrations';

    public const CHANGE = 'change_integration';

    private const VIEWS = ['connections', 'clients', 'project'];

    /** @var array<string, array{0: string, 1: string, 2: string, 3: list<string>}> */
    private const ACTIONS = [
        'sync_connector' => ['POST', 'integrations/{key}/sync', 'integrations.view', []],
        'sync_account' => ['POST', 'projects/{project_id}/integrations/bindings/{binding_id}/sync', 'integrations.manage', []],
    ];

    /** Fields of a connection row that name a person rather than a source. */
    private const PERSONAL = ['provider_account', 'token', 'token_encrypted', 'password', 'password_hash'];

    public function __construct(private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::GET, self::CHANGE], true);
    }

    public static function allows(User $user, string $tool): bool
    {
        return match ($tool) {
            self::GET => $user->hasPermission('integrations.view'),
            self::CHANGE => $user->hasPermission('integrations.view'),
            default => false,
        };
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $obj = static fn (array $props, array $required) => ['type' => 'object', 'properties' => $props, 'required' => $required, 'additionalProperties' => false];

        return [
            [
                'name' => self::GET,
                'description' => 'The workspace\'s integrations. view=connections (default): every authorisation with its platform, name, the client it is filed under, its connection and sync state and the platforms that can still be connected. view=clients: each client with its sources, platforms and what needs an action (a failed sync, lost access, never synced). view=project: one project\'s own links (needs project_id). Read only; connecting or removing a source is done on the page.',
                'inputSchema' => $obj([
                    'view' => ['type' => 'string', 'enum' => self::VIEWS],
                    'project_id' => ['type' => 'string', 'description' => 'view=project: from list_projects.'],
                ], []),
            ],
            [
                'name' => self::CHANGE,
                'description' => 'Run a sync now. sync_connector reads the platform for one connector (key from get_integrations\' platform); sync_account reads one account linked to a project (project_id and binding_id from get_integrations view=project). A sync only reads from the platform and stores what it returns. Call it first WITHOUT confirm_token: that changes nothing and answers exactly what would be sent and a confirm_token. Show it to the person; once they approve, call again with the same values and the token.',
                'inputSchema' => $obj([
                    'action' => ['type' => 'string', 'enum' => array_keys(self::ACTIONS)],
                    'key' => ['type' => 'string', 'description' => 'sync_connector: the platform\'s key, as get_integrations names it.'],
                    'project_id' => ['type' => 'string', 'description' => 'sync_account: from list_projects.'],
                    'binding_id' => ['type' => 'string', 'description' => 'sync_account: the account link\'s id from get_integrations view=project.'],
                    'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
                ], ['action']),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        if ($name === self::CHANGE) {
            $action = (string) ($args['action'] ?? '');
            $def = self::ACTIONS[$action] ?? null;
            if ($def === null) {
                return ['error' => 'Unknown action. One of: '.implode(', ', array_keys(self::ACTIONS)).'.'];
            }

            if ($action === 'sync_account' && (string) ($args['binding_id'] ?? '') === '') {

                return ['error' => 'sync_account needs binding_id.'];

            }

            return $this->routes->run($user, 'integration', $action, $def, null, [], $args);
        }

        $view = (string) ($args['view'] ?? 'connections');
        if (! in_array($view, self::VIEWS, true)) {
            return ['error' => 'view is one of: '.implode(', ', self::VIEWS).'.'];
        }

        if ($view === 'project') {
            if (preg_match('/^[0-9A-Za-z-]{1,64}$/', (string) ($args['project_id'] ?? '')) !== 1) {
                return ['error' => 'view=project needs project_id.'];
            }
            $res = $this->api->call($user, 'GET', 'api/v1/projects/'.$args['project_id'].'/integrations');
        } else {
            $res = $this->api->call($user, 'GET', $view === 'clients' ? 'api/v1/integrations/clients-overview' : 'api/v1/integrations/hub');
        }
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }

        return ['view' => $view, 'data' => self::withoutPersonal($res['body']['data'] ?? null)];
    }

    /** Drops the fields that name a person or hold a secret, at any depth of what the page returned. */
    private static function withoutPersonal(mixed $data): mixed
    {
        if (! is_array($data)) {
            return $data;
        }
        $out = [];
        foreach ($data as $key => $value) {
            if (is_string($key) && in_array($key, self::PERSONAL, true)) {
                continue;
            }
            $out[$key] = self::withoutPersonal($value);
        }

        return $out;
    }
}
