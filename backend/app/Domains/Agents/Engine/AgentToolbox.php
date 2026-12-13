<?php

declare(strict_types=1);

namespace App\Domains\Agents\Engine;

use App\Domains\Agents\Models\ClientAgentRule;
use App\Domains\Agents\Services\AgentReadTools;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Agents\Support\ExecutionGate;
use App\Domains\Agents\Support\ProposalAction;
use App\Domains\Agents\Support\ProposalRules;
use App\Domains\Automation\Services\AgentRuleTools;
use App\Domains\Campaigns\Launch\JourneyPlanner;
use App\Domains\Campaigns\Launch\LaunchPlan;
use App\Domains\Campaigns\Launch\LaunchPlanService;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Commerce\Services\StoreFunnelService;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/**
 * AGENTS-ENGINE-001 — the tools an agent may call, and the ONLY code that runs when it calls one.
 *
 * The project is never taken from the model: it is the thread's, passed in by the engine, so a tool call
 * cannot reach another project however its arguments are written. Arguments are validated here; a call
 * that fails validation returns an error result the model can read, and runs nothing.
 */
final class AgentToolbox
{
    public function __construct(
        private readonly AgentReadTools $read,
        private readonly ProposalService $proposals,
        private readonly AgentRuleTools $rules,
        private readonly LaunchPlanService $launch,
    ) {}

    /**
     * @param  list<string>  $names
     * @return list<array{name: string, description: string, input_schema: array<string, mixed>}>
     */
    public function specs(array $names): array
    {
        $all = [
            'list_campaigns' => ['The project over the last N days: project_totals, previous_totals and change_pct for the whole project, by_platform totals, then each campaign with spend, results, cost per result, ROAS and the previous period. For a question about the project, answer from project_totals and by_platform; never add campaigns up yourself.', ['days' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 90]], []],
            'get_history' => ['Daily figures of one campaign over the last N days.', ['campaign_id' => ['type' => 'string'], 'days' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 90]], ['campaign_id']],
            // MCP-STORE-001 — the store (Salla, Zid, Shopify) beside the ads, in one answer: what the ads cost and what the shop sold.
            'get_store_sales' => ['The project\'s store sales (Salla, Zid, Shopify) beside its ad spend over the last N days, in the reporting currency: revenue, orders, new customers, refunds, spend, true ROAS, and the split by platform, campaign and product. has_store false when no store is connected.', ['days' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 90]], []],
            'compare_targets' => ['Every campaign judged against the client\'s own targets (on_target, off_target, not_judged, no_figure).', ['days' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 90]], []],
            'list_creatives' => ['The project\'s ads as the content library shows them, most-spent first, with each ad\'s copy, figures and fatigue verdict (fatigued, watch, stable, insufficient_data).', ['days' => ['type' => 'integer', 'minimum' => 7, 'maximum' => 90]], []],
            'get_rules' => ['The client\'s goals, decision rules, special days, forbidden words and the approval limits.', [], []],
            'propose_change' => ['Put forward ONE change for a person to approve: pause or resume a campaign, ad set or single ad; set_daily_budget (`daily_budget`) or set_lifetime_budget (`lifetime_budget`, the total cap held on the platform) on a campaign or ad set (an ad has no budget); set_spend_limit (`spend_limit`) sets the spending limit of a Meta CAMPAIGN, a cap kept apart from its budget (campaigns on Meta only); rename any of the three (`name`); set_bid_strategy (`strategy`, optional `bid_amount`) or set_schedule (`starts_at` / `ends_at`, ISO 8601) on a campaign or ad set; set_targeting (`countries` as 2-letter codes, optional `age_min`, `age_max`, `genders` all/male/female) and set_placements (`mode` automatic/custom, `platforms`) on an ad set; set_creative (`creative_external_id`) on an ad; create_ad_set (`name`, `optimization_goal`, `countries` except Google, optional `daily_budget`, `bid_amount`, `starts_at`, `page_id`) on a campaign and create_ad (`name`, `creative_external_id`, Meta and Snapchat only) on an ad set — created PAUSED, never active. Each waits for a person\'s approval. It does not change anything by itself.', [
                'provider' => ['type' => 'string'], 'external_account_id' => ['type' => 'string', 'description' => 'Needed only when the project has more than one account on that platform (see get_rules).'], 'target_type' => ['type' => 'string', 'enum' => ['campaign', 'ad_set', 'ad']],
                'target_external_id' => ['type' => 'string'], 'action' => ['type' => 'string', 'enum' => ProposalAction::values()],
                'daily_budget' => ['type' => 'number'], 'lifetime_budget' => ['type' => 'number'], 'spend_limit' => ['type' => 'number'], 'name' => ['type' => 'string'], 'strategy' => ['type' => 'string'], 'bid_amount' => ['type' => 'number'],
                'starts_at' => ['type' => 'string'], 'ends_at' => ['type' => 'string'],
                'countries' => ['type' => 'array', 'items' => ['type' => 'string']], 'age_min' => ['type' => 'integer'], 'age_max' => ['type' => 'integer'], 'genders' => ['type' => 'string', 'enum' => ['all', 'male', 'female']],
                'mode' => ['type' => 'string', 'enum' => ['automatic', 'custom']], 'platforms' => ['type' => 'array', 'items' => ['type' => 'string']], 'creative_external_id' => ['type' => 'string'], 'optimization_goal' => ['type' => 'string'], 'page_id' => ['type' => 'string'], 'reason' => ['type' => 'string'],
            ], ['provider', 'target_external_id', 'action', 'reason']],
            // AUTO-RULES-AGENTS-009 — the agents work on the Automated Rules, not beside them.
            'list_automation_rules' => ['The project\'s Automated Rules: each rule\'s conditions, action, mode (monitor, recommend, auto), schedule, whether it is on, and its last result.', [], []],
            'explain_rule_run' => ['Why a rule did what it did: its last three runs and, for the latest, every target with the figures the rule read, what it did (notified, proposed, executed, skipped, failed) and why.', ['rule_id' => ['type' => 'string']], ['rule_id']],
            'draft_automation_rule' => ['Save a NEW rule as a draft for a person to review. It is always saved switched off and in Monitor Only; a person decides whether to switch it on and in which mode. Use the metrics, operators (gt, gte, lt, lte, eq), windows (1, 3, 7, 14, 30 days) and actions (notify, pause, resume, budget_increase, budget_decrease, bid_adjust) the platform supports.', [
                'name' => ['type' => 'string'], 'level' => ['type' => 'string', 'enum' => ['campaign', 'ad_set', 'ad']], 'logic' => ['type' => 'string', 'enum' => ['all', 'any']],
                'conditions' => ['type' => 'array', 'items' => ['type' => 'object', 'properties' => ['metric' => ['type' => 'string'], 'operator' => ['type' => 'string'], 'window_days' => ['type' => 'integer'], 'value' => ['type' => ['number', 'string']]], 'required' => ['metric', 'operator', 'window_days', 'value']]],
                'action' => ['type' => 'object', 'properties' => ['type' => ['type' => 'string'], 'percent' => ['type' => 'number']], 'required' => ['type']],
                'min_spend' => ['type' => 'number'], 'cooldown_hours' => ['type' => 'integer'],
                'scope' => ['type' => 'object', 'properties' => ['platforms' => ['type' => 'array', 'items' => ['type' => 'string']]]],
            ], ['name', 'conditions', 'action']],
            // LAUNCH-CHAT-001 — the chat edits the SAME LaunchPlan the launch wizard opens. A draft sends nothing.
            'launch_strategy' => ['For a business goal (sales, leads, awareness, traffic), the objective each of this project\'s ad accounts has earned from what it was seen to measure: stage, objective, the event to optimise for, what measurement is still missing and what evidence moves it forward. Read-only; it saves and changes nothing.', ['goal' => ['type' => 'string', 'enum' => JourneyPlanner::GOALS]], ['goal']],
            'draft_launch_plan' => ['Create or update a DRAFT launch plan for a person to review in the launch wizard (the same plan the wizard edits; nothing is lost either way). It is ALWAYS a draft that creates nothing on any platform and never runs campaigns: a person reviews it, approves the daily spend and publishes. Pass plan_id to change an existing draft; fields you omit are kept. Budgets are daily, in each account\'s currency; budget.mode is manual or assisted.', [
                'plan_id' => ['type' => 'string'], 'name' => ['type' => 'string'], 'business_goal' => ['type' => 'string', 'enum' => JourneyPlanner::GOALS],
                'objective' => ['type' => 'string'], 'objectives' => ['type' => 'object', 'description' => 'provider => that platform\'s objective token (see launch_strategy)'],
                'accounts' => ['type' => 'array', 'items' => ['type' => 'object', 'properties' => ['external_account_id' => ['type' => 'string'], 'daily_budget' => ['type' => 'number']], 'required' => ['external_account_id']]],
                'budget' => ['type' => 'object', 'properties' => ['mode' => ['type' => 'string', 'enum' => ['manual', 'assisted']], 'total' => ['type' => 'number'], 'currency' => ['type' => 'string'], 'shares' => ['type' => 'object']]],
                'ad_set' => ['type' => 'object'], 'ad' => ['type' => 'object'], 'tracking' => ['type' => 'object', 'properties' => ['url' => ['type' => 'string'], 'utm_source' => ['type' => 'string'], 'utm_medium' => ['type' => 'string'], 'utm_campaign' => ['type' => 'string']]],
            ], ['name', 'accounts']],
            'ask_agent' => ['Ask a specialist agent (analyst, campaign, creative, reports) a question and get its answer.', [
                'agent' => ['type' => 'string', 'enum' => ['analyst', 'campaign', 'creative', 'reports']], 'question' => ['type' => 'string'],
            ], ['agent', 'question']],
        ];

        $out = [];
        foreach ($names as $name) {
            if (! isset($all[$name])) {
                continue;
            }
            [$description, $properties, $required] = $all[$name];
            $out[] = ['name' => $name, 'description' => $description, 'input_schema' => [
                'type' => 'object', 'properties' => (object) $properties, 'required' => $required, 'additionalProperties' => false,
            ]];
        }

        return $out;
    }

    /**
     * Run one call. Returns the JSON text handed back to the model and whether it succeeded.
     *
     * @param  list<string>  $allowed  the role's tools — anything else is refused, whatever the model asked
     * @param  array<string, mixed>  $input
     * @param  (callable(string, string): string)|null  $askAgent
     * @return array{content: string, ok: bool}
     */
    public function call(Project $project, ?User $user, string $agentKey, array $allowed, string $name, array $input, ?callable $askAgent = null): array
    {
        if (! in_array($name, $allowed, true)) {
            return $this->error("The tool {$name} is not available to this agent.");
        }
        if (isset($input['_invalid_arguments'])) {
            // A provider returned arguments that were not valid JSON; nothing is run on a guess.
            return $this->error('The arguments of this call were not valid JSON. Call the tool again with valid arguments.');
        }

        try {
            $result = match ($name) {
                'list_campaigns' => $this->read->listCampaigns($project, $this->days($input)),
                'get_history' => $this->history($project, $input),
                'get_store_sales' => $this->storeSales($project, $input),
                'compare_targets' => $this->read->compareTargets($project, $this->days($input)),
                'get_rules' => $this->rules($project),
                'list_creatives' => $this->read->listCreatives($project, max(7, $this->days($input + ['days' => 14]))),
                'propose_change' => $this->propose($project, $user, $agentKey, $input),
                'list_automation_rules' => $this->rules->list($project),
                'explain_rule_run' => $this->rules->explain($project, (string) ($input['rule_id'] ?? '')),
                'draft_automation_rule' => $this->rules->draft($project, $user, $agentKey, $input),
                'launch_strategy' => $this->launchStrategy($project, $user, $input),
                'draft_launch_plan' => $this->draftLaunchPlan($project, $user, $input),
                'ask_agent' => ['answer' => $askAgent === null ? 'Delegation is not available here.' : $askAgent((string) ($input['agent'] ?? ''), (string) ($input['question'] ?? ''))],
                default => throw new InvalidArgumentException('Unknown tool.'),
            };
        } catch (HttpExceptionInterface|InvalidArgumentException $e) {
            // Our own refusals are worded for the model; anything else is a fault and stays in the logs.
            return $this->error(mb_substr($e->getMessage(), 0, 300));
        } catch (ValidationException $e) {
            // A draft that is not a valid rule: the builder's own messages, so the model can correct it.
            return $this->error(mb_substr(implode(' ', $e->validator->errors()->all()), 0, 600));
        } catch (Throwable $e) {
            report($e);

            return $this->error('The tool failed. Do not retry the same call.');
        }

        return ['content' => (string) json_encode($result, JSON_UNESCAPED_UNICODE), 'ok' => true];
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    private function launchStrategy(Project $project, ?User $user, array $input): array
    {
        if ($user === null || ! $user->hasPermission('campaigns.view')) {
            throw new InvalidArgumentException('Reading the launch strategy needs the campaigns.view permission.');
        }
        $goal = (string) ($input['goal'] ?? '');
        if (! in_array($goal, JourneyPlanner::GOALS, true)) {
            throw new InvalidArgumentException('goal must be one of: '.implode(', ', JourneyPlanner::GOALS).'.');
        }

        return $this->launch->strategy($user, (string) $project->getKey(), $goal);
    }

    /**
     * The chat's way into the one LaunchPlan. It can only ever SAVE A DRAFT: `launch` is forced false, automation is refused, and
     * nothing here reaches a platform — publishing stays a person's act, with the spend approval the wizard asks for.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    private function draftLaunchPlan(Project $project, ?User $user, array $input): array
    {
        if ($user === null || ! $user->hasPermission('campaigns.create')) {
            throw new InvalidArgumentException('Drafting a launch plan needs the campaigns.create permission.');
        }
        $plan = null;
        if (isset($input['plan_id'])) {
            $plan = LaunchPlan::query()->where('project_id', $project->getKey())->find((string) $input['plan_id']);
            if ($plan === null) {
                throw new InvalidArgumentException('That launch plan does not exist in this project.');
            }
        }
        $data = array_intersect_key($input, array_flip(['name', 'business_goal', 'objective', 'objectives', 'accounts', 'budget', 'ad_set', 'ad', 'tracking']));
        if (($data['budget']['mode'] ?? null) === 'automated') {
            throw new InvalidArgumentException('Authorised automation needs an authorisation a person grants; draft it as manual or assisted.');
        }
        if ($plan !== null) {
            $data = array_replace((array) $plan->spec, $data);
        }
        $data['launch'] = false;
        $saved = $this->launch->prepare($user, $project, $data, $plan);
        $problems = [];
        foreach ($this->launch->review($user, (string) $project->getKey(), $saved) as $row) {
            if ($row['problems'] !== []) {
                $problems[] = ['account_id' => $row['account_id'], 'provider' => $row['provider'], 'problems' => $row['problems']];
            }
        }

        return [
            'plan_id' => (string) $saved->getKey(),
            'status' => $saved->status,
            'runs_campaigns' => false,
            'problems' => $problems,
            'next' => 'A person opens this plan in the launch wizard, reviews it, approves the daily spend and publishes. Nothing has been created on any platform.',
        ];
    }

    /**
     * MCP-STORE-001 — the same funnel the dashboard's store block reads (one source, §15.17), trimmed to what a conversation needs.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    private function storeSales(Project $project, array $input): array
    {
        $days = $this->days($input + ['days' => 30]);
        $funnel = app(StoreFunnelService::class)->build((string) $project->tenant_id, (string) $project->getKey(), now()->subDays($days - 1)->startOfDay(), now()->endOfDay());
        $comparisons = is_array($funnel['comparisons'] ?? null) ? $funnel['comparisons'] : [];
        $top = static fn (mixed $rows): array => is_array($rows) ? array_slice($rows, 0, 20) : [];
        $coverage = is_array($funnel['coverage'] ?? null) ? $funnel['coverage'] : [];
        $hasStore = is_array($coverage['stores'] ?? null) && $coverage['stores'] !== [];

        return [
            'has_store' => $hasStore,
            'note' => $hasStore ? null : 'No store (Salla, Zid, Shopify) is connected to this project yet; connect one under Integrations to see sales beside spend.',
            'window' => $funnel['window'] ?? null,
            'totals' => $funnel['totals'] ?? null,
            'derived' => $funnel['derived'] ?? null,
            'by_platform' => $top($comparisons['platforms'] ?? null),
            'by_campaign' => $top($comparisons['campaigns'] ?? null),
            'by_product' => $top($comparisons['products'] ?? null),
            'coverage' => $coverage,
        ];
    }

    /** @param array<string, mixed> $input */
    private function days(array $input): int
    {
        return isset($input['days']) && is_numeric($input['days']) ? max(1, min((int) $input['days'], 90)) : 7;
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    private function history(Project $project, array $input): array
    {
        $id = (string) ($input['campaign_id'] ?? '');
        // The campaign must be this project's — checked here, not trusted.
        abort_unless(Str::isUuid($id), 422, 'campaign_id must be an id returned by list_campaigns.');
        abort_unless(UnifiedCampaign::query()->where('project_id', $project->getKey())->whereKey($id)->exists(), 422, 'That campaign is not in this project.');

        return $this->read->getHistory($project, $id, $this->days($input));
    }

    /** @return array<string, mixed> */
    private function rules(Project $project): array
    {
        return [
            'rules' => ClientAgentRule::query()->where('project_id', $project->getKey())->get(['platform', 'kpi', 'direction', 'target_value', 'min_spend_to_judge', 'special_days', 'forbidden_words', 'notes'])->toArray(),
            'limits' => app(ProposalRules::class)->limitsFor($project),
            'accounts' => ExternalAccount::query()
                ->whereIn('id', ProjectIntegrationBinding::query()->where('project_id', $project->getKey())->where('is_active', true)->select('external_account_id'))
                ->get(['id', 'provider', 'name', 'currency'])->toArray(),
        ];
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    private function propose(Project $project, ?User $user, string $agentKey, array $input): array
    {
        // The AGENT is the requester (no person is), so the person who was talking to it may approve it;
        // who asked the agent is kept as evidence. The self-approval rule is about a person approving their
        // own hand-written request.
        $provider = (string) ($input['provider'] ?? '');
        $account = (string) ($input['external_account_id'] ?? '');
        if ($account === '') {
            // A project with ONE account on that platform needs no id from the model; more than one must be named.
            $bound = ProjectIntegrationBinding::query()->where('project_id', $project->getKey())->where('provider', $provider)
                ->where('is_active', true)->pluck('external_account_id');
            $account = $bound->count() === 1 ? (string) $bound->first() : '';
        }

        $proposal = $this->proposals->propose($project, $agentKey, null, [
            'provider' => $provider,
            'external_account_id' => $account,
            'target_type' => (string) ($input['target_type'] ?? 'campaign'),
            'target_external_id' => (string) ($input['target_external_id'] ?? ''),
            'action' => (string) ($input['action'] ?? ''),
            'payload' => array_intersect_key($input, array_flip(['daily_budget', 'lifetime_budget', 'spend_limit', 'spend_cap', 'name', 'strategy', 'bid_amount', 'starts_at', 'ends_at', 'countries', 'age_min', 'age_max', 'genders', 'mode', 'platforms', 'creative_external_id', 'optimization_goal', 'page_id'])),
            'reason' => mb_substr((string) ($input['reason'] ?? ''), 0, 1000),
            'evidence' => ['conversation_user_id' => $user?->getKey()],
            // AGENTS-ASSISTANT-001 — a change asked for in a CONVERSATION always waits for a person, whatever an owner granted the
            // ladder: only a scheduled routine (no person in the loop) is ever eligible for the owner's standing grant.
            'allow_auto' => $user === null,
        ]);

        $execution = ExecutionGate::state($provider);

        return [
            'proposal_id' => (string) $proposal->getKey(),
            'status' => $proposal->status,
            'violations' => $proposal->violations ?? [],
            // OPS-CONTROL-EXEC-VISIBLE-001 — said now, so an approval is never a surprise.
            'execution' => $execution,
            'note' => $proposal->status === 'pending'
                ? 'Waiting for a person to approve. Nothing has changed yet.'.($execution['can_execute'] ? '' : ' '.$execution['note'])
                : 'Stopped by a rule. Nothing has changed.',
        ];
    }

    /** @return array{content: string, ok: bool} */
    private function error(string $message): array
    {
        return ['content' => (string) json_encode(['error' => $message], JSON_UNESCAPED_UNICODE), 'ok' => false];
    }
}
