<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Models\User;

/**
 * MCP-PLATFORM-CONSOLE-001 — the platform console's own pages, from the conversation, for the platform owner's connection only.
 *
 * Reads are the console's GET routes; every change is one of its own routes, previewed and sent once through `ConfirmedRoutes`
 * (the route's `platform` middleware, validation, throttle and audit all run). Not offered: secrets and keys, payment collection,
 * and anything that deletes for good.
 */
final class PlatformMcpTools
{
    public const READ = 'platform_read';

    public const CHANGE = 'change_platform';

    /** @var array<string, string> resource => console GET route (a {name} is the argument of that name) */
    private const RESOURCES = [
        'overview' => 'admin/overview', 'tenants' => 'admin/tenants', 'tenant' => 'admin/tenants/{tenant_id}',
        'subscription' => 'admin/tenants/{tenant_id}/subscription', 'limits' => 'admin/tenants/{tenant_id}/limits',
        'tenant_addons' => 'admin/tenants/{tenant_id}/addons', 'tenant_capabilities' => 'admin/tenants/{tenant_id}/capabilities',
        'tenant_credits' => 'admin/tenants/{tenant_id}/credits', 'capabilities' => 'admin/capabilities', 'plan_capabilities' => 'admin/plans/capabilities',
        'addons' => 'admin/addons', 'tax' => 'admin/tax', 'usage_meters' => 'admin/usage/meters', 'plan_migration' => 'admin/plan-migration',
        'platform_alerts' => 'admin/platform-alerts', 'scheduled_work' => 'admin/scheduled-work', 'sync_dead_letters' => 'admin/sync-dead-letters',
        'email_deliveries' => 'admin/email/deliveries', 'mail_controls' => 'admin/mail-controls', 'service_requests' => 'admin/service-requests',
        'registrations' => 'admin/registrations', 'review_accounts' => 'admin/review-accounts', 'auth_code_switches' => 'admin/auth-code-switches',
    ];

    /** @var array<string, array{0: string, 1: string, 2: string, 3: list<string>}> action => [method, route, permission, fields] */
    private const ACTIONS = [
        'tenant_status' => ['PATCH', 'admin/tenants/{tenant_id}/status', 'platform.admin', ['status', 'reason']],
        'subscription' => ['POST', 'admin/tenants/{tenant_id}/subscription', 'platform.admin', ['action', 'reason', 'plan_code', 'interval', 'ends_on', 'discount_percent', 'confirm_complimentary']],
        'set_limit' => ['PUT', 'admin/tenants/{tenant_id}/limits/{metric}', 'platform.admin', ['limit', 'reason']],
        'platform_capability' => ['PUT', 'admin/capabilities/{module}', 'platform.admin', ['enabled', 'reason']],
        'tenant_capability' => ['PUT', 'admin/tenants/{tenant_id}/capabilities/{module}', 'platform.admin', ['enabled', 'reason']],
        'plan_capability' => ['PUT', 'admin/plans/{plan}/capabilities/{module}', 'platform.admin', ['enabled', 'reason']],
        'update_addon' => ['PATCH', 'admin/addons/{addon}', 'platform.admin', ['is_active', 'price', 'reason']],
        'redrive_sync' => ['POST', 'admin/sync-dead-letters/{run}/redrive', 'platform.admin', []],
        'platform_alert' => ['PATCH', 'admin/platform-alerts/{id}', 'platform.admin', ['status', 'note']],
        'mail_controls' => ['PUT', 'admin/mail-controls', 'platform.admin', ['paused', 'reason']],
        'service_request' => ['PATCH', 'admin/service-requests/{id}', 'platform.admin', ['status', 'note']],
    ];

    private const KEEP = ['id', 'name', 'slug', 'status', 'plan', 'plan_code', 'state', 'enabled', 'is_active', 'limit', 'used', 'metric', 'module', 'interval', 'ends_on', 'severity', 'title', 'provider', 'error', 'updated_at', 'created_at', 'paused', 'reason'];

    public function __construct(private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return $name === self::READ || $name === self::CHANGE;
    }

    public static function allows(User $user, string $tool): bool
    {
        return self::handles($tool) && ConfineMcpTokens::isPlatformToken($user);
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $ids = ['tenant_id' => ['type' => 'string'], 'metric' => ['type' => 'string'], 'module' => ['type' => 'string'], 'plan' => ['type' => 'string'], 'addon' => ['type' => 'string'], 'run' => ['type' => 'string'], 'id' => ['type' => 'string']];

        return [
            ['name' => self::READ, 'description' => 'Platform console reading (platform owner only): '.implode(', ', array_keys(self::RESOURCES)).'. Pass tenant_id for the per-workspace ones. Changes nothing. Pass any workspace_id from list_workspaces (the connection pins one per call).', 'inputSchema' => ['type' => 'object', 'properties' => ['resource' => ['type' => 'string', 'enum' => array_keys(self::RESOURCES)]] + $ids, 'required' => ['resource'], 'additionalProperties' => false]],
            ['name' => self::CHANGE, 'description' => 'Platform console change (platform owner only): '.implode(', ', array_keys(self::ACTIONS)).'. Preview first without confirm_token (changes nothing), then with it once the person approves that exact change. Secrets, payment collection and permanent deletion are not offered.', 'inputSchema' => ['type' => 'object', 'properties' => ['action' => ['type' => 'string', 'enum' => array_keys(self::ACTIONS)], 'status' => ['type' => 'string'], 'reason' => ['type' => 'string'], 'note' => ['type' => 'string'], 'plan_code' => ['type' => 'string'], 'interval' => ['type' => 'string'], 'ends_on' => ['type' => 'string'], 'discount_percent' => ['type' => 'integer'], 'confirm_complimentary' => ['type' => 'boolean'], 'limit' => ['type' => 'integer'], 'enabled' => ['type' => 'boolean'], 'is_active' => ['type' => 'boolean'], 'price' => ['type' => 'number'], 'paused' => ['type' => 'boolean'], 'confirm_token' => ['type' => 'string']] + $ids, 'required' => ['action'], 'additionalProperties' => false]],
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
                return ['error' => 'action must be one of: '.implode(', ', array_keys(self::ACTIONS)).'.'];
            }

            return $this->routes->run($user, 'platform', $action, $def, null, self::KEEP, $args);
        }
        $route = self::RESOURCES[(string) ($args['resource'] ?? '')] ?? null;
        if ($route === null) {
            return ['error' => 'resource must be one of: '.implode(', ', array_keys(self::RESOURCES)).'.'];
        }
        $uri = preg_replace_callback('/\{([a-z_]+)\}/', static fn (array $m): string => preg_match('/^[0-9A-Za-z-]{1,64}$/', (string) ($args[$m[1]] ?? '')) === 1 ? (string) $args[$m[1]] : '', $route);
        if (str_contains((string) $uri, '//') || str_ends_with((string) $uri, '/')) {
            return ['error' => 'This resource needs tenant_id.'];
        }
        $res = $this->api->call($user, 'GET', 'api/v1/'.$uri);
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }

        return ['data' => $res['body']['data'] ?? $res['body']];
    }
}
