<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Models\AgentSpendCap;
use App\Models\User;

/**
 * SPEND-CAPS-MCP-013 — the owner's ceilings on a project's budgets, read, set and lifted from the conversation.
 *
 * A cap changes nothing on a platform: it makes the approval path refuse a raise that would pass it. `get_spend_caps` lists each cap
 * with what its scope uses now. `change_spend_cap` sets or lifts one through the cap routes, previewed first and sent once with the
 * preview's token; only a token made to decide holds it.
 */
final class SpendCapMcpTools
{
    public const GET = 'get_spend_caps';

    public const CHANGE = 'change_spend_cap';

    private const LIST = 'projects/{project_id}/spend-caps';

    /** @var array<string, array{0: string, 1: string, 2: string, 3: list<string>}> */
    private const ACTIONS = [
        'set' => ['PUT', self::LIST, 'campaigns.budget.change', ['scope', 'kind', 'provider', 'external_account_id', 'target_external_id', 'amount', 'currency', 'note']],
        'lift' => ['DELETE', self::LIST.'/{cap_id}', 'campaigns.budget.change', []],
    ];

    public function __construct(private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::GET, self::CHANGE], true);
    }

    public static function allows(User $user, string $tool): bool
    {
        return match ($tool) {
            self::GET => $user->hasPermission('campaigns.view'),
            self::CHANGE => $user->hasPermission('campaigns.budget.change'),
            default => false,
        };
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];
        $obj = static fn (array $props, array $required) => ['type' => 'object', 'properties' => $props, 'required' => $required, 'additionalProperties' => false];

        return [
            ['name' => self::GET, 'description' => 'The owner\'s spend caps on a project: each with its scope (project, platform, ad account, campaign), kind (daily budgets added together, or lifetime budgets added together), amount, currency and what that scope uses now.', 'inputSchema' => $obj(['project_id' => $project], ['project_id'])],
            [
                'name' => self::CHANGE,
                'description' => 'Set or lift a spend cap. A cap makes the approval path refuse any raise of a budget that would take its scope past the amount (lowering is never refused). A new cap replaces the active one of the same scope and kind. Call it first WITHOUT confirm_token: that changes nothing and answers the caps in force, exactly what would be sent, and a confirm_token. Show it to the person; once they approve, call again with the same values and the token.',
                'inputSchema' => $obj([
                    'project_id' => $project,
                    'action' => ['type' => 'string', 'enum' => array_keys(self::ACTIONS)],
                    'scope' => ['type' => 'string', 'enum' => AgentSpendCap::SCOPES, 'description' => 'set: what the cap covers.'],
                    'kind' => ['type' => 'string', 'enum' => AgentSpendCap::KINDS, 'description' => 'set: daily budgets added together, or lifetime budgets added together.'],
                    'provider' => ['type' => 'string', 'description' => 'set, scope platform or campaign: the platform.'],
                    'external_account_id' => ['type' => 'string', 'description' => 'set, scope account: the ad account id from the project.'],
                    'target_external_id' => ['type' => 'string', 'description' => 'set, scope campaign: the campaign\'s platform id.'],
                    'amount' => ['type' => 'number', 'exclusiveMinimum' => 0, 'description' => 'set: the ceiling, in the currency given.'],
                    'currency' => ['type' => 'string', 'description' => 'set: three letters; it must be the ad accounts\' own currency or a raise cannot be judged.'],
                    'note' => ['type' => 'string'],
                    'cap_id' => ['type' => 'string', 'description' => 'lift: the cap\'s id from get_spend_caps.'],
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

            return $this->routes->run($user, 'spend_cap', $action, $def, [self::LIST], ['caps'], $args);
        }

        if (preg_match('/^[0-9A-Za-z-]{1,64}$/', (string) ($args['project_id'] ?? '')) !== 1) {
            return ['error' => 'get_spend_caps needs project_id.'];
        }
        $res = $this->api->call($user, 'GET', 'api/v1/projects/'.$args['project_id'].'/spend-caps');
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }

        return ConfirmedRoutes::slim($res['body']['data'] ?? null, ['caps', 'scopes', 'kinds', 'budget_guard']) ?? [];
    }
}
