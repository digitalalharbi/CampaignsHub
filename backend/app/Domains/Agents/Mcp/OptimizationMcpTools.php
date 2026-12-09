<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Models\AgentRebalancePlan;
use App\Domains\Agents\Services\SpendCaps;
use App\Domains\Projects\Models\Project;
use App\Models\User;

/**
 * OPTIMIZE-014 — one command for a whole project: «review every platform, move the budgets by performance, and apply the project's own
 * rules», planned first, then run once the person approved the plan.
 *
 * It is not a second engine. The budget move is `RebalanceRunner` (cuts read back first, raises after), and the rules are the
 * project's own automation rules run through their own «run now» route, each in the mode its owner gave it (monitor, recommend or
 * auto), so every change still goes through the one approval road, the mandate, the spend caps and the read-back. Planning changes
 * nothing on a platform; running needs a token made to decide and the plan's `plan_hash`.
 */
final class OptimizationMcpTools
{
    public const PLAN = 'plan_optimization';

    public const RUN = 'run_optimization';

    private const MAX_RULES = 20;

    public function __construct(private readonly RebalanceMcpTools $rebalance, private readonly InternalApi $api, private readonly SpendCaps $caps) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::PLAN, self::RUN], true);
    }

    /** @return array<string, string> */
    public static function permissions(): array
    {
        return [self::PLAN => 'campaigns.budget.change', self::RUN => 'campaigns.budget.change'];
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];

        return [
            [
                'name' => self::PLAN,
                'description' => 'Plan the optimisation of a whole project in one go: the budget move between platforms by cost per result inside each objective (cuts first, raises only within what is freed), what each ENABLED automation rule would do now (a dry run), the owner\'s spend caps and whether a mandate lets the changes run without asking again. Changes nothing on any platform. Show the whole plan to the person; run it with run_optimization only after they approve it.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'days' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 30, 'description' => 'Complete days to judge on (default 7).'],
                    'shift_percent' => ['type' => 'number', 'minimum' => 1, 'maximum' => 50, 'description' => 'The most of one campaign\'s daily budget to cut or raise (default 20).'],
                ], 'required' => ['project_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::RUN,
                'description' => 'Run the optimisation the person approved: start its budget move (refused when plan_hash is not the plan\'s, the numbers moved, a platform will not execute or another move is running) and run the project\'s enabled automation rules now. Each change is an ordinary request: inside the project\'s mandate it runs and is read back, otherwise it waits for a person. Only after the person approved that exact plan in this conversation.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project, 'plan_id' => ['type' => 'string', 'description' => 'The budget move\'s plan_id from plan_optimization.'],
                    'plan_hash' => ['type' => 'string', 'description' => 'From plan_optimization.'],
                    'with_rules' => ['type' => 'boolean', 'description' => 'Also run the enabled rules (default true).'],
                ], 'required' => ['project_id', 'plan_id', 'plan_hash'], 'additionalProperties' => false],
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, Project $project, array $args): array
    {
        $base = 'api/v1/projects/'.$project->getKey().'/automation/rules';

        if ($name === self::PLAN) {
            $move = $this->rebalance->run($user, RebalanceMcpTools::PLAN, $project, $args);
            $rules = [];
            foreach (array_slice($this->enabledRules($user, $base), 0, self::MAX_RULES) as $rule) {
                $res = $this->api->call($user, 'POST', $base.'/'.$rule['id'].'/dry-run');
                $results = $res['status'] === 200 ? (array) ($res['body']['data']['results'] ?? []) : [];
                $rules[] = [
                    'rule_id' => $rule['id'], 'name' => $rule['name'], 'mode' => $rule['mode'], 'level' => $rule['level'],
                    'would_match' => count(array_filter($results, static fn (array $r): bool => ($r['matched'] ?? false) === true)),
                    'examples' => array_slice(array_map(static fn (array $r): array => array_intersect_key($r, array_flip(['provider', 'name', 'level', 'status', 'before', 'after'])), array_values(array_filter($results, static fn (array $r): bool => ($r['matched'] ?? false) === true))), 0, 5),
                    'error' => $res['status'] === 200 ? null : 'The dry run was refused ('.$res['status'].').',
                ];
            }

            return [
                'budget_move' => $move, 'rules' => $rules,
                'spend_caps' => $this->caps->active((string) $project->getKey())->map(static fn ($c): array => ['scope' => $c->scope, 'kind' => $c->kind, 'provider' => $c->provider, 'amount' => $c->amount, 'currency' => $c->currency])->values()->all(),
                'next' => 'Show this plan to the person. Once they approve it, call run_optimization with the budget move\'s plan_id and plan_hash.',
            ];
        }

        $steps = [];
        $move = $this->rebalance->run($user, RebalanceMcpTools::RUN, $project, ['plan_id' => $args['plan_id'] ?? '', 'plan_hash' => $args['plan_hash'] ?? '']);
        if (isset($move['error'])) {
            // A plan that cannot start is not the end of the optimisation only when it was an EMPTY one: nothing to move, the rules still run.
            $plan = AgentRebalancePlan::withoutGlobalScopes()->where('project_id', $project->getKey())->find((string) ($args['plan_id'] ?? ''));
            if ($plan === null || $plan->status !== AgentRebalancePlan::EMPTY) {
                return ['error' => $move['error'], 'steps' => []];
            }
            $steps[] = ['step' => 'budget_move', 'result' => 'nothing to move: '.($plan->note ?? 'no platform is clearly worse than the best')];
        } else {
            $steps[] = ['step' => 'budget_move', 'status' => $move['status'], 'plan_id' => $move['plan_id']];
        }

        if (($args['with_rules'] ?? true) !== false) {
            foreach (array_slice($this->enabledRules($user, $base), 0, self::MAX_RULES) as $rule) {
                $res = $this->api->call($user, 'POST', $base.'/'.$rule['id'].'/run');
                $run = $res['status'] === 200 ? (array) ($res['body']['data'] ?? []) : [];
                $steps[] = ['step' => 'rule', 'rule_id' => $rule['id'], 'name' => $rule['name'], 'mode' => $rule['mode']]
                    + ($res['status'] === 200
                        ? array_intersect_key($run, array_flip(['status', 'evaluated', 'matched', 'acted', 'skipped', 'failed', 'error']))
                        : ['error' => 'The rule was not run ('.$res['status'].').']);
            }
        }

        return ['steps' => $steps, 'note' => 'The budget move continues on its own: the cuts are read back first and the raises follow. Ask get_rebalance for where it stands.'];
    }

    /** @return list<array<string, mixed>> */
    private function enabledRules(User $user, string $base): array
    {
        $res = $this->api->call($user, 'GET', $base);
        if ($res['status'] !== 200) {
            return [];
        }

        return array_values(array_filter((array) ($res['body']['data']['rules'] ?? []), static fn (array $r): bool => ($r['enabled'] ?? false) === true));
    }
}
