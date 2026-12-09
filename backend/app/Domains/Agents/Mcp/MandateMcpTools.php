<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Support\CapabilityMatrix;
use App\Domains\Agents\Support\ProposalAction;
use App\Models\User;

/**
 * MANDATE-MCP-010 — the owner's standing authorisation (MANDATE-009) read, granted and revoked from the conversation.
 *
 * Nothing is written here. A grant or a revoke is one of the two routes in the fixed list below, previewed and sent once through
 * `ConfirmedRoutes`, so the route's own checks answer as on the page: `ai.manage`, each listed action's own permission, the 90-day
 * ceiling and the audit row. Only a token made to decide holds `change_mandate`; a read-only or proposing token neither lists it
 * nor can name it. Granting is the owner's act: the preview names the actions, platforms, expiry, daily count and raise limit the
 * conversation is about to put in force, and the token only works for exactly those values.
 */
final class MandateMcpTools
{
    public const GET = 'get_mandate';

    public const CHANGE = 'change_mandate';

    private const ROUTE = 'projects/{project_id}/agent-mandate';

    /** @var array<string, array{0: string, 1: string, 2: string, 3: list<string>}> */
    private const ACTIONS = [
        'grant' => ['PUT', self::ROUTE, 'ai.manage', ['actions', 'providers', 'days', 'max_ops_per_day', 'max_increase_percent', 'note', 'continuous', 'continuous_every_days']],
        'revoke' => ['DELETE', self::ROUTE, 'ai.manage', []],
    ];

    private const KEEP = ['active', 'actions', 'max_days', 'execution'];

    public function __construct(private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::GET, self::CHANGE], true);
    }

    public static function allows(User $user, string $tool): bool
    {
        return match ($tool) {
            self::GET => $user->hasPermission('ai.view'),
            self::CHANGE => $user->hasPermission('ai.manage'),
            default => false,
        };
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];
        $obj = static fn (array $props, array $required) => ['type' => 'object', 'properties' => $props, 'required' => $required, 'additionalProperties' => false];

        return [
            ['name' => self::GET, 'description' => 'The project\'s standing execution mandate: what it lets the system do without asking again, on which platforms, until when, how many changes today, and which platforms will actually carry a change out. Null when none is in force.', 'inputSchema' => $obj(['project_id' => $project], ['project_id'])],
            [
                'name' => self::CHANGE,
                'description' => 'Grant or revoke the project\'s standing execution mandate. A mandate is the owner\'s approval given in advance: inside it a pending change runs at once in the owner\'s name, still bounded by its actions, platforms, expiry (at most 90 days), daily count, raise limit and every product rule, and read back from the platform. Call it first WITHOUT confirm_token: that changes nothing and answers what is in force now, exactly what would be sent, and a confirm_token. Show that to the person; once they approve, call again with the same values and the token. A new grant replaces the old one; revoke ends it at once.',
                'inputSchema' => $obj([
                    'project_id' => $project,
                    'action' => ['type' => 'string', 'enum' => array_keys(self::ACTIONS)],
                    'actions' => ['type' => 'array', 'items' => ['type' => 'string', 'enum' => ProposalAction::values()], 'description' => 'grant: what the mandate covers (required).'],
                    'providers' => ['type' => 'array', 'items' => ['type' => 'string', 'enum' => CapabilityMatrix::PROVIDERS], 'description' => 'grant: limit it to these platforms; absent = every platform that can execute.'],
                    'days' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 90, 'description' => 'grant: how long it lasts (required).'],
                    'max_ops_per_day' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 1000, 'description' => 'grant: changes it may run in a day (required).'],
                    'max_increase_percent' => ['type' => 'number', 'minimum' => 1, 'maximum' => 100, 'description' => 'grant: the largest raise of a budget it may run; absent = the project\'s own limit.'],
                    'note' => ['type' => 'string'],
                    'continuous' => ['type' => 'boolean', 'description' => 'grant: let the system keep the project\'s budgets balanced on its own (needs set_daily_budget in actions).'],
                    'continuous_every_days' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 14, 'description' => 'grant, continuous: how many days between two budget moves (default 3), so a change has time to show its effect.'],
                    'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
                ], ['project_id', 'action']),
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

            return $this->routes->run($user, 'mandate', $action, $def, [self::ROUTE], self::KEEP, $args);
        }

        if (preg_match('/^[0-9A-Za-z-]{1,64}$/', (string) ($args['project_id'] ?? '')) !== 1) {
            return ['error' => 'get_mandate needs project_id.'];
        }
        $res = $this->api->call($user, 'GET', 'api/v1/projects/'.$args['project_id'].'/agent-mandate');
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }

        return ConfirmedRoutes::slim($res['body']['data'] ?? null, self::KEEP) ?? [];
    }
}
