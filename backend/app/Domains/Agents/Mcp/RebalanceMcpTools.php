<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentExecutionMandate;
use App\Domains\Agents\Models\AgentRebalancePlan;
use App\Domains\Agents\Services\RebalanceRunner;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use DomainException;

/**
 * REBALANCE-MCP-011 — a project's budgets moved between platforms by performance, from the conversation.
 *
 * `plan_rebalance` reads each platform's cost per result inside each objective and stores ONE plan: the cuts, the raises that fit
 * inside what the cuts free, and a plan_hash. It changes no platform. `run_rebalance` starts the plan the person was shown (only a
 * token made to decide, only with that plan_hash, only while the numbers still give the same plan); the cuts go first, are read
 * back from their platforms, and only then are the raises asked for. `get_rebalance` carries a running plan one step further and
 * says where it stands. Every change is an ordinary `set_daily_budget` request: inside the project's mandate it runs, outside it
 * waits for a person, and every product rule applies either way.
 */
final class RebalanceMcpTools
{
    public const PLAN = 'plan_rebalance';

    public const RUN = 'run_rebalance';

    public const GET = 'get_rebalance';

    public function __construct(private readonly RebalanceRunner $runner) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::PLAN, self::RUN, self::GET], true);
    }

    /** @return array<string, string> */
    public static function permissions(): array
    {
        return [self::PLAN => 'campaigns.budget.change', self::RUN => 'campaigns.budget.change', self::GET => 'campaigns.budget.change'];
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];
        $plan = ['type' => 'string', 'description' => 'From plan_rebalance.'];

        return [
            [
                'name' => self::PLAN,
                'description' => 'Plan moving daily budget from the platforms that cost more per result to the ones that cost less, INSIDE each objective (sales with sales, leads with leads), over the last complete days. Only active campaigns that already spent before the window take part. The raises never add up to more than the cuts free, so the project\'s total daily budget cannot rise. Changes nothing on any platform; stores the plan and answers its cuts, raises, what was left out and why, and a plan_hash. Show the whole plan to the person; run it with run_rebalance only after they approve it.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'days' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 30, 'description' => 'Complete days to judge on (default 7).'],
                    'shift_percent' => ['type' => 'number', 'minimum' => 1, 'maximum' => 50, 'description' => 'The most of one campaign\'s daily budget to cut or raise (default 20).'],
                ], 'required' => ['project_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::RUN,
                'description' => 'Start the plan the person approved: the cuts first, each read back from its platform, and only then the raises. Refused when plan_hash is not the plan\'s, when the plan is not waiting to start, when the budgets or results moved since it was made, or when another move of the project is running. Inside the project\'s mandate the changes run; without one each waits for a person. Only after the person approved that exact plan in this conversation.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project, 'plan_id' => $plan, 'plan_hash' => ['type' => 'string', 'description' => 'From plan_rebalance.']], 'required' => ['project_id', 'plan_id', 'plan_hash'], 'additionalProperties' => false],
            ],
            [
                'name' => self::GET,
                'description' => 'Where a plan stands: planned, decreasing (cuts running or being read back), raising, done, done_partial or aborted (with the reason), what was freed and raised, and each change\'s request and status. Carries a running plan one step further first.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project, 'plan_id' => $plan], 'required' => ['project_id', 'plan_id'], 'additionalProperties' => false],
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, Project $project, array $args): array
    {
        if ($name === self::PLAN) {
            $plan = $this->runner->draft($project, $user, (int) ($args['days'] ?? 7), (float) ($args['shift_percent'] ?? 20));

            return $this->view($plan, $project) + ($plan->status === AgentRebalancePlan::PLANNED ? ['next' => 'Show this plan to the person. Once they approve it, call run_rebalance with this plan_id and plan_hash.'] : []);
        }

        $plan = AgentRebalancePlan::withoutGlobalScopes()->where('project_id', $project->getKey())->find((string) ($args['plan_id'] ?? ''));
        if ($plan === null) {
            return ['error' => 'No such plan in this project. Call plan_rebalance.'];
        }
        if ($name === self::RUN) {
            try {
                $plan = $this->runner->start($plan, $user, (string) ($args['plan_hash'] ?? ''));
            } catch (DomainException $e) {
                return ['error' => $e->getMessage()];
            }

            return $this->view($plan, $project);
        }

        return $this->view($this->runner->advance($plan), $project);
    }

    /** @return array<string, mixed> */
    private function view(AgentRebalancePlan $plan, Project $project): array
    {
        $data = $plan->plan;
        $mandate = AgentExecutionMandate::activeFor((string) $project->getKey());
        $status = fn (array $items): array => array_map(static fn (array $i): array => array_intersect_key($i, array_flip(['provider', 'campaign_name', 'family', 'from', 'to', 'delta', 'reason', 'proposal_id'])) + [
            'request_status' => isset($i['proposal_id']) ? ActionProposal::withoutGlobalScopes()->whereKey($i['proposal_id'])->value('status') : null,
        ], $items);

        return [
            'plan_id' => (string) $plan->getKey(), 'status' => $plan->status, 'plan_hash' => $plan->plan_hash, 'currency' => $plan->currency,
            'days' => $plan->days, 'shift_percent' => $plan->shift_percent, 'window' => $data['window'] ?? null,
            'cuts' => $status((array) ($data['cuts'] ?? [])), 'raises' => $status((array) ($data['raises'] ?? [])),
            'freed' => $plan->freed, 'raised' => $plan->raised, 'net_daily_change' => $data['net_daily_change'] ?? null,
            'families' => $data['families'] ?? [], 'left_out' => $data['skipped'] ?? [], 'note' => $plan->note,
            'ready' => $plan->status !== AgentRebalancePlan::PLANNED || $this->runner->preflight($plan) === [],
            'blockers' => $plan->status === AgentRebalancePlan::PLANNED ? $this->runner->preflight($plan) : [],
            'mandate' => $mandate === null ? 'none: each change waits for a person to approve it' : 'in force until '.$mandate->expires_at?->toDateString(),
        ];
    }
}
