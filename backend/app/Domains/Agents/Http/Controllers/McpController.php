<?php

declare(strict_types=1);

namespace App\Domains\Agents\Http\Controllers;

use App\Domains\Agents\Engine\AgentToolbox;
use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Domains\Agents\Mcp\ActionMcpTools;
use App\Domains\Agents\Mcp\AgencyMcpTools;
use App\Domains\Agents\Mcp\AnalyticsMcpTools;
use App\Domains\Agents\Mcp\BudgetMcpTools;
use App\Domains\Agents\Mcp\ExportMcpTools;
use App\Domains\Agents\Mcp\FinanceMcpTools;
use App\Domains\Agents\Mcp\FollowupMcpTools;
use App\Domains\Agents\Mcp\GoogleKeywordMcpTools;
use App\Domains\Agents\Mcp\GoogleSearchMcpTools;
use App\Domains\Agents\Mcp\IntegrationMcpTools;
use App\Domains\Agents\Mcp\LaunchMcpTools;
use App\Domains\Agents\Mcp\MandateMcpTools;
use App\Domains\Agents\Mcp\OperationsMcpTools;
use App\Domains\Agents\Mcp\OptimizationMcpTools;
use App\Domains\Agents\Mcp\ProposalMcpTools;
use App\Domains\Agents\Mcp\RebalanceMcpTools;
use App\Domains\Agents\Mcp\ReportMcpTools;
use App\Domains\Agents\Mcp\RuleMcpTools;
use App\Domains\Agents\Mcp\SpendCapMcpTools;
use App\Domains\Agents\Mcp\TrackingMcpTools;
use App\Domains\Agents\Mcp\WorkMcpTools;
use App\Domains\Agents\Mcp\WorkspaceMcpTools;
use App\Domains\Audit\AuditLogger;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Funding\Services\FundingSpendRefresher;
use App\Domains\Funding\Services\FundingWhere;
use App\Domains\Funding\Services\ProjectBudgetReader;
use App\Domains\Identity\Services\TwoFactorMethods;
use App\Domains\Platform\Support\SupportAccess;
use App\Domains\Projects\Access\ProjectAbilities;
use App\Domains\Projects\Access\ProjectCapability;
use App\Domains\Projects\Middleware\WithholdMoneyForMember;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Laravel\Sanctum\PersonalAccessToken;

/**
 * MCP-SERVER-001 — CampaignsHub as an MCP server (Model Context Protocol, Streamable HTTP, JSON responses).
 *
 * One endpoint, `POST /api/v1/mcp`, speaking JSON-RPC 2.0: `initialize`, `ping`, `tools/list`, `tools/call`; notifications are
 * acknowledged with 202. Authentication is the person's own access token (`Authorization: Bearer …`, created under «ربط
 * الذكاء الاصطناعي»), so Claude, Gemini or ChatGPT act AS that person: the same workspace, the same client ceiling, the same
 * permissions and the same tools the in-app assistant has — nothing more. Every project-level tool names a `project_id`
 * and is refused unless the person can see that project. Reads change nothing; `propose_change` only queues a proposal that a
 * person approves inside CampaignsHub.
 *
 * MCP-LAUNCH-001 — a whole campaign is drafted and published from the conversation (`LaunchMcpTools`, the wizard's own service),
 * and several changes are proposed and decided in one go (`propose_changes`, `decide_proposals`), each still through the one
 * approval gateway. Publishing and deciding are offered only to a token made to decide.
 */
final class McpController extends Controller
{
    private const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

    /** The in-app assistant's tools that are offered over MCP. */
    private const TOOLS = ['list_campaigns', 'get_history', 'compare_targets', 'get_store_sales', 'list_creatives', 'get_rules', 'list_automation_rules', 'propose_change'];

    /**
     * MCP-SCOPE-002 — Owner 2026-11-18: every member gets their own assistant, and it reaches only what their role opens.
     * A tool is listed and answered only for whoever holds its permission; nothing is offered to be refused afterwards.
     */
    private const PERMISSION = [
        'list_campaigns' => 'campaigns.view',
        'get_history' => 'campaigns.view',
        'compare_targets' => 'campaigns.view',
        'get_rules' => 'campaigns.view',
        'get_store_sales' => 'analytics.view',
        'list_creatives' => 'content.view',
        'list_automation_rules' => 'automations.view',
        'propose_change' => 'ai.use',
        'get_budget' => 'budget.view',
        'get_budget_breakdown' => 'budget.view',
        // MCP-DECIDE-001 — reading the requests is a read; deciding one needs the token's own `mcp:decide` as well.
        ProposalMcpTools::LIST => 'ai.view',
        ProposalMcpTools::CAPABILITIES => 'ai.view',
        ProposalMcpTools::RESTORE => 'ai.use',
        ProposalMcpTools::DECIDE => 'ai.use',
        // MCP-RULES-001 — managing rules needs the token's own `mcp:rules` as well; the rule's own checks run again inside.
        RuleMcpTools::SAVE => 'automations.view',
        RuleMcpTools::SWITCH => 'automations.view',
        // MCP-LAUNCH-001 — several changes at once: each one still a proposal, each decision still the gateway's.
        self::PROPOSE_MANY => 'ai.use',
        ProposalMcpTools::DECIDE_MANY => 'ai.use',
        ProposalMcpTools::PREVIEW_PLAN => 'ai.view',
        ProposalMcpTools::APPROVE_PLAN => 'ai.use',
    ];

    /** MCP-LAUNCH-001 — up to this many changes proposed in one call (a budget spread over several campaigns). */
    private const PROPOSE_MANY = 'propose_changes';

    private const MANY_MAX = 20;

    /** MCP-ANALYTICS-001 — the tools a read-only token may not hold: they queue or decide a change. */
    /** MCP-CATALOG-001 — what this connection is offered, what it is not, and why; listed for every token. */
    private const CATALOG = 'get_tool_catalog';

    /** Set only while the catalogue counts every tool, so the ones this token cannot see can be named. */
    private bool $listAll = false;

    private const WRITE_TOOLS = ['propose_change', self::PROPOSE_MANY, ProposalMcpTools::RESTORE, ProposalMcpTools::DECIDE, ProposalMcpTools::DECIDE_MANY, ProposalMcpTools::APPROVE_PLAN, RuleMcpTools::SAVE, RuleMcpTools::SWITCH, LaunchMcpTools::DRAFT, LaunchMcpTools::PUBLISH, BudgetMcpTools::CHANGE, WorkspaceMcpTools::CHANGE, ReportMcpTools::CHANGE, MandateMcpTools::CHANGE, RebalanceMcpTools::PLAN, RebalanceMcpTools::RUN, SpendCapMcpTools::CHANGE, IntegrationMcpTools::SYNC, FollowupMcpTools::CHANGE, OptimizationMcpTools::PLAN, OptimizationMcpTools::RUN, WorkMcpTools::CHANGE, GoogleKeywordMcpTools::CHANGE];

    /** Analytics readings per token per minute — each one runs the board's own queries on a small server. */
    private const ANALYTICS_PER_MINUTE = 30;

    /** MCP-DISCLAIMER-001 — the figures are live readings, not accounts: said with every answer, in both languages. */
    private const DISCLAIMER = 'تنبيه: الأرقام لحظية من منصات الإعلان كما زامنها كامبينز هب، وقد تتغير أو تختلف عن فواتير المنصات وتقاريرها النهائية؛ ليست مستندًا محاسبيًا. Note: live figures from the ad platforms as synced; they may change and differ from platform invoices and final reports. Not an accounting document.';

    /** MCP-PLATFORM-SCOPE-001 — the one tool a platform-owner connection starts from. */
    private const LIST_WORKSPACES = 'list_workspaces';

    private const PLATFORM_INSTRUCTIONS = 'PLATFORM OWNER CONNECTION: this token reaches every workspace on the platform, one at a time. Call list_workspaces first, then pass workspace_id on every other tool call (and project_id where asked). Each call acts inside that workspace as its owner and is recorded in the platform\'s own trail, not the workspace\'s. Read freely. Change campaigns only through propose_change or propose_changes, then decide_proposal or decide_proposals after the person approves those exact changes in this conversation. Launch a new campaign with get_launch_options, draft_launch_plan and, once the person approves the plan and its daily spend, publish_launch_plan. Change a project\'s budget with change_budget: first without confirm_token (a preview that changes nothing), then with it once the person approves. Manage clients, projects and the team with list_clients, list_team and change_workspace, the same way: a preview first, then the confirm_token once the person approves. Manage reports and client links with list_reports, list_report_links, get_report_link, get_report_options and change_report, the same way. Secrets, payments and permanent deletion are not offered here. ';

    public function __construct(private readonly AgentToolbox $toolbox, private readonly ProjectAbilities $abilities, private readonly AnalyticsMcpTools $analytics, private readonly AuditLogger $audit, private readonly ProposalMcpTools $proposalTools, private readonly RuleMcpTools $ruleTools, private readonly LaunchMcpTools $launchTools, private readonly BudgetMcpTools $budgetTools, private readonly WorkspaceMcpTools $workspaceTools, private readonly ReportMcpTools $reportTools, private readonly MandateMcpTools $mandateTools, private readonly RebalanceMcpTools $rebalanceTools, private readonly OptimizationMcpTools $optimizationTools, private readonly SpendCapMcpTools $spendCapTools, private readonly IntegrationMcpTools $integrationTools, private readonly FollowupMcpTools $followupTools, private readonly OperationsMcpTools $operationsTools, private readonly FinanceMcpTools $financeTools, private readonly ExportMcpTools $exportTools, private readonly AgencyMcpTools $agencyTools, private readonly TrackingMcpTools $trackingTools, private readonly GoogleSearchMcpTools $googleSearchTools, private readonly GoogleKeywordMcpTools $googleKeywordTools, private readonly MembershipContext $memberships, private readonly TenantContext $tenants, private readonly SupportAccess $support, private readonly TwoFactorMethods $twoFactor, private readonly WorkMcpTools $workTools, private readonly ActionMcpTools $actionTools) {}

    /** GET is not offered: this server sends no stream of its own. */
    public function stream(): Response
    {
        return response('', 405, ['Allow' => 'POST']);
    }

    public function handle(Request $request): JsonResponse|Response
    {
        $user = $request->user();
        abort_unless($user instanceof User, 401);

        $body = $request->json()->all();
        if ($body === []) {
            return response()->json($this->error(null, -32700, 'Parse error'), 400);
        }

        // A batch (older clients) is answered as a batch; notifications inside it get no entry.
        if (array_is_list($body)) {
            $out = array_values(array_filter(array_map(fn ($m) => is_array($m) ? $this->one($m, $user) : $this->error(null, -32600, 'Invalid Request'), $body)));

            return $out === [] ? response('', 202) : response()->json($out);
        }

        $reply = $this->one($body, $user);

        return $reply === null ? response('', 202) : response()->json($reply);
    }

    /**
     * @param  array<mixed>  $message
     * @return array<string, mixed>|null null for a notification
     */
    private function one(array $message, User $user): ?array
    {
        $id = $message['id'] ?? null;
        $method = is_string($message['method'] ?? null) ? $message['method'] : '';
        $params = is_array($message['params'] ?? null) ? $message['params'] : [];

        if (! array_key_exists('id', $message)) {
            return null;
        }

        return match ($method) {
            'initialize' => $this->result($id, [
                'protocolVersion' => in_array($params['protocolVersion'] ?? null, self::PROTOCOLS, true) ? $params['protocolVersion'] : self::PROTOCOLS[0],
                'capabilities' => ['tools' => ['listChanged' => false]],
                'serverInfo' => ['name' => 'campaignshub', 'title' => 'CampaignsHub', 'version' => '1.0.0+'.$this->offeredVersion($user)],
                'instructions' => $this->connectionNote($user).(ConfineMcpTokens::isPlatformToken($user) ? self::PLATFORM_INSTRUCTIONS : '').'CampaignsHub: every paid campaign of the person\'s workspace in one place. Call list_projects first, then pass a project_id to the other tools. Figures come from the ad platforms as synced; the analytics_* tools give the same numbers as the Analytics board, each with its source and period (status not_available_yet means the section is not built yet, never a zero). Nothing here changes a campaign by itself — a read-only token has no way to; propose_change, offered only to tokens that were made with it, only queues a proposal; list_proposals shows what waits and what became of each; decide_proposal, offered only to tokens made to decide, approves or rejects ONE proposal as this person and only when the person has asked for that decision in the conversation after seeing the exact change; save_rule and set_rule_enabled, offered only to tokens made to manage rules, create, change and switch automation rules as this person, only after the person has seen the full rule; propose_changes and decide_proposals do the same for several changes at once (a budget spread over campaigns); draft_launch_plan saves a launch plan without sending anything, and publish_launch_plan, offered only to tokens made to decide, sends it to the platforms after the person approved the plan and its spend; change_budget, offered only to tokens made to decide, records a budget change as finance does, always previewed first and recorded only with the preview\'s confirm_token after the person approved it. get_export_file gives the product\'s own export files (the budgets statements as PDF, Excel or CSV, reports, invoices, tables) as a link: give that file and never rebuild it. Answer in the language the person writes in. End every answer that states a figure with the notice that comes with the tool result, as it is.',
            ]),
            'ping' => $this->result($id, []),
            'tools/list' => $this->result($id, ['tools' => ConfineMcpTokens::isPlatformToken($user) ? $this->platformTools($this->tools($user)) : $this->tools($user)]),
            'tools/call' => $this->result($id, $this->call($user, (string) ($params['name'] ?? ''), is_array($params['arguments'] ?? null) ? $params['arguments'] : [])),
            default => $this->error($id, -32601, 'Method not found'),
        };
    }

    /** @return list<string> the tool names this connection is offered, exactly as `tools/list` answers them */
    private function offeredNames(User $user): array
    {
        $tools = ConfineMcpTokens::isPlatformToken($user) ? $this->platformTools($this->tools($user)) : $this->tools($user);
        $names = array_column($tools, 'name');
        sort($names);

        return $names;
    }

    /** MCP-DISCOVERY-001 — a version that changes whenever the offered list changes, so a client that re-initialises can tell. */
    private function offeredVersion(User $user): string
    {
        return substr(sha1(implode(',', $this->offeredNames($user))), 0, 8);
    }

    /** MCP-DISCOVERY-001 — what this connection is offered, said where the client reads it, so a stale list is visible. */
    private function connectionNote(User $user): string
    {
        return 'This connection lists '.count($this->offeredNames($user)).' tools (list version '.$this->offeredVersion($user).'). A client keeps the list it fetched when the connector was added: if yours shows fewer, refresh or re-add the connector, and call get_tool_catalog to see why any tool is not offered. ';
    }

    /** @return list<array<string, mixed>> */
    private function tools(User $user): array
    {
        $tools = [[
            'name' => 'list_projects',
            'description' => 'The projects (client accounts) this person can see in CampaignsHub, with their client. Call it first: every other tool needs a project_id.',
            'inputSchema' => ['type' => 'object', 'properties' => (object) [], 'additionalProperties' => false],
        ], [
            'name' => self::CATALOG,
            'description' => 'What this connection can do: its token tier (read only, can propose, can decide, can manage rules), how many tools it is offered, the tools it is NOT offered with the reason for each (the token was made read only or without the decide or rules opt-in, or the person lacks the permission or the section), and a short version id of the offered list. Call it when the tools you see are fewer than expected: Claude and ChatGPT keep the list from when the connector was added, so after the token or the product changes, refresh or re-add the connector. Read only.',
            'inputSchema' => ['type' => 'object', 'properties' => (object) [], 'additionalProperties' => false],
        ]];

        foreach ($this->toolbox->specs(self::TOOLS) as $spec) {
            if (! $this->permits($user, (string) $spec['name'])) {
                continue;
            }
            $schema = $spec['input_schema'];
            $properties = ['project_id' => ['type' => 'string', 'description' => 'From list_projects.']] + (array) $schema['properties'];
            $tools[] = [
                'name' => $spec['name'],
                'description' => $spec['description'],
                'inputSchema' => ['type' => 'object', 'properties' => $properties, 'required' => ['project_id', ...(array) $schema['required']], 'additionalProperties' => false],
            ];
        }

        foreach (AnalyticsMcpTools::specs() as $spec) {
            if ($this->permits($user, (string) $spec['name'])) {
                $tools[] = $spec;
            }
        }

        foreach (ProposalMcpTools::specs() as $spec) {
            if ($this->permits($user, (string) $spec['name'])) {
                $tools[] = $spec;
            }
        }

        foreach (RuleMcpTools::specs() as $spec) {
            if ($this->permits($user, (string) $spec['name'])) {
                $tools[] = $spec;
            }
        }

        foreach ([...LaunchMcpTools::specs(), $this->proposeManySpec(), ...BudgetMcpTools::specs(), ...WorkspaceMcpTools::specs(), ...ReportMcpTools::specs(), ...MandateMcpTools::specs(), ...RebalanceMcpTools::specs(), ...SpendCapMcpTools::specs(), ...IntegrationMcpTools::specs(), ...FollowupMcpTools::specs(), ...OperationsMcpTools::specs(), ...FinanceMcpTools::specs(), ...ExportMcpTools::specs(), ...AgencyMcpTools::specs(), ...TrackingMcpTools::specs(), ...GoogleSearchMcpTools::specs(), ...GoogleKeywordMcpTools::specs(), ...OptimizationMcpTools::specs(), ...WorkMcpTools::specs(), ...ActionMcpTools::specs()] as $spec) {
            if ($this->permits($user, (string) $spec['name'])) {
                $tools[] = $spec;
            }
        }

        if ($this->permits($user, 'get_budget')) {
            $tools[] = [
                'name' => 'get_budget',
                'description' => 'The project\'s approved budget in SAR: approved, spent, remaining and the projected spend by the end of its period. has_budget is false when none is set.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => ['type' => 'string', 'description' => 'From list_projects.']], 'required' => ['project_id'], 'additionalProperties' => false],
            ];
        }
        // BUDGET-WHERE-001 — the same breakdown the budgets page and the strict notices show: read-only, never estimated.
        if ($this->permits($user, 'get_budget_breakdown')) {
            $tools[] = [
                'name' => 'get_budget_breakdown',
                'description' => 'Where a project\'s budget money is going now, in SAR: remaining (may be negative), status (ok/low/margin/over), whether campaigns still spend, the tolerance, the part of an overspend due to the exchange rate, and per platform → account → campaign: yesterday\'s and today\'s spend, lifetime cap left or «no cap», top ad set and ad, and the most it can still spend (null = no ceiling). Includes the time the spend was last read. Answer only from these fields; if a figure is absent, say so.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => ['type' => 'string', 'description' => 'From list_projects.']], 'required' => ['project_id'], 'additionalProperties' => false],
            ];
        }

        return $tools;
    }

    /**
     * MCP-CATALOG-001 — the honest answer to «why do I see only N tools»: the token's tier decides what is listed, and the client
     * keeps what it was shown when the connector was added.
     *
     * @return array<string, mixed>
     */
    private function catalog(User $user): array
    {
        $names = static fn (array $tools): array => array_values(array_diff(array_column($tools, 'name'), [self::CATALOG]));
        $offered = $names($this->tools($user));
        $this->listAll = true;
        try {
            $all = $names($this->tools($user));
        } finally {
            $this->listAll = false;
        }
        $readOnly = ConfineMcpTokens::isReadOnly($user);
        $decide = ConfineMcpTokens::canDecide($user);
        $rules = ConfineMcpTokens::canManageRules($user);
        $hidden = [];
        foreach (array_values(array_diff($all, $offered)) as $tool) {
            $hidden[] = ['tool' => $tool, 'reason' => match (true) {
                $readOnly && in_array($tool, self::WRITE_TOOLS, true) => 'the token was made read only',
                in_array($tool, self::WRITE_TOOLS, true) && ! $decide && ! $rules => 'the token was made without the decide or rules opt-in',
                RuleMcpTools::handles($tool) => 'the token was made without the rules opt-in',
                default => 'this person lacks the permission or the section for it',
            }];
        }
        sort($offered);

        return [
            'token' => ['read_only' => $readOnly, 'can_decide' => $decide, 'can_manage_rules' => $rules, 'platform_owner' => ConfineMcpTokens::isPlatformToken($user)],
            'offered_count' => count($offered),
            'offered' => $offered,
            'not_offered_count' => count($hidden),
            'not_offered' => $hidden,
            'catalogue_version' => substr(sha1(implode(',', $offered)), 0, 12),
            // MCP-COVERAGE-001 — the page actions `run_action` can run, counted from the route table, with why the rest are not offered.
            'page_actions' => $this->actionTools->coverage(),
            'note' => 'The list a client shows is the one it fetched when the connector was added. After a token or product change, refresh the connector or add it again; a different token tier is made on the MCP connection page.',
        ];
    }

    /**
     * MCP-SUMMARY-001 — what one saved connection is offered, for the «ربط MCP» page: the tools it lists, how many it does not,
     * and why, in keys the page words. Read only; it answers as that token would, for this person, and never changes it.
     *
     * @return array{tools_offered: int, tools_not_offered: int, restrictions: list<array{key: string, count: int}>, catalogue_version: string}|null
     */
    public function connectionSummary(User $user, PersonalAccessToken $token): ?array
    {
        if (in_array(ConfineMcpTokens::PLATFORM, (array) $token->abilities, true)) {
            return null;
        }
        try {
            $probe = clone $user;
            $probe->withAccessToken($token);
            $catalog = $this->catalog($probe);
        } catch (\Throwable) {
            return null;
        }
        $keys = [
            'the token was made read only' => 'read_only',
            'the token was made without the decide or rules opt-in' => 'no_decide',
            'the token was made without the rules opt-in' => 'no_rules',
            'this person lacks the permission or the section for it' => 'no_permission',
        ];
        $count = [];
        foreach ((array) $catalog['not_offered'] as $row) {
            $key = $keys[(string) $row['reason']] ?? 'other';
            $count[$key] = ($count[$key] ?? 0) + 1;
        }
        $restrictions = [];
        foreach ($count as $key => $n) {
            $restrictions[] = ['key' => (string) $key, 'count' => $n];
        }

        return ['tools_offered' => (int) $catalog['offered_count'], 'tools_not_offered' => (int) $catalog['not_offered_count'], 'restrictions' => $restrictions, 'catalogue_version' => (string) $catalog['catalogue_version']];
    }

    /**
     * MCP-PLATFORM-SCOPE-001 — the platform owner's catalogue: `list_workspaces` first, then every tool he may use with a
     * required `workspace_id`, so no call can act without naming the one workspace it acts in.
     *
     * @param  list<array<string, mixed>>  $tools
     * @return list<array<string, mixed>>
     */
    private function platformTools(array $tools): array
    {
        $out = [[
            'name' => self::LIST_WORKSPACES,
            'description' => 'Every workspace on the platform (agencies and advertisers) with its id, name, type and state. Call it first: every other tool needs a workspace_id from here.',
            'inputSchema' => ['type' => 'object', 'properties' => ['search' => ['type' => 'string', 'description' => 'Part of a workspace name or address, to narrow the list.']], 'additionalProperties' => false],
        ]];
        foreach ($tools as $tool) {
            $schema = (array) $tool['inputSchema'];
            $schema['properties'] = ['workspace_id' => ['type' => 'string', 'description' => 'From list_workspaces: the workspace this call acts in.']] + (array) ($schema['properties'] ?? []);
            $schema['required'] = array_values(array_unique(['workspace_id', ...(array) ($schema['required'] ?? [])]));
            $tool['inputSchema'] = $schema;
            $out[] = $tool;
        }

        return $out;
    }

    /**
     * MCP-PLATFORM-SCOPE-001 — every call of the platform owner is answered from exactly one workspace: the one it names.
     * The request reached here with no tenant at all (ResolveMembership); this pins it to that workspace through a membership
     * that is never saved, for this call only. Returns a refusal when the call cannot be pinned.
     *
     * @param  array<string, mixed>  $arguments
     * @return array{content: list<array{type: string, text: string}>, isError: bool}|null
     */
    private function pinPlatformCall(User $user, array &$arguments): ?array
    {
        $this->memberships->forget();
        $this->tenants->forget();
        if (! in_array('totp', $this->twoFactor->active($user), true)) {
            return $this->text(['error' => 'This platform connection needs the authenticator app on the owner\'s account. Turn it back on in account security, then connect again.'], true);
        }
        $tenantId = (string) ($arguments['workspace_id'] ?? '');
        unset($arguments['workspace_id']);
        $tenant = Str::isUuid($tenantId) ? Tenant::query()->find($tenantId) : null;
        if (! $tenant instanceof Tenant) {
            return $this->text(['error' => 'Unknown workspace. Call list_workspaces and pass one of its workspace_id values.'], true);
        }
        $this->memberships->set($this->support->ownerMembership($tenant, $user));
        $this->tenants->setTenantId((string) $tenant->getKey());

        return null;
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array{content: list<array{type: string, text: string}>, isError: bool}
     */
    private function listWorkspaces(User $user, array $arguments): array
    {
        $this->memberships->forget();
        $this->tenants->forget();
        if (! in_array('totp', $this->twoFactor->active($user), true)) {
            return $this->text(['error' => 'This platform connection needs the authenticator app on the owner\'s account. Turn it back on in account security, then connect again.'], true);
        }
        $search = trim((string) ($arguments['search'] ?? ''));
        $rows = Tenant::query()
            ->when($search !== '', fn ($q) => $q->where(fn ($w) => $w->where('name', 'ilike', '%'.$search.'%')->orWhere('slug', 'ilike', '%'.$search.'%')))
            ->orderBy('name')->limit(300)->get(['id', 'name', 'slug', 'account_type', 'status'])
            ->map(static fn (Tenant $t): array => ['workspace_id' => (string) $t->getKey(), 'name' => $t->name, 'address' => $t->slug, 'type' => $t->account_type, 'status' => $t->status])
            ->values()->all();
        $this->audit->log(action: 'mcp.platform.workspaces_listed', entityType: 'mcp_tool', entityId: self::LIST_WORKSPACES, after: ['token_id' => ConfineMcpTokens::tokenId($user), 'count' => count($rows)]);

        return $this->text(['workspaces' => $rows]);
    }

    private function permits(User $user, string $tool): bool
    {
        if ($this->listAll) {
            return true;
        }

        // MCP-WORKSPACE-001 / MCP-REPORTS-001 — clients, projects, team, reports and links: listed when the person may do at least one
        // of them on the page.
        if (MandateMcpTools::handles($tool) || SpendCapMcpTools::handles($tool) || IntegrationMcpTools::handles($tool) || FollowupMcpTools::handles($tool) || OperationsMcpTools::handles($tool) || FinanceMcpTools::handles($tool) || ExportMcpTools::handles($tool) || AgencyMcpTools::handles($tool) || TrackingMcpTools::handles($tool) || GoogleSearchMcpTools::handles($tool) || GoogleKeywordMcpTools::handles($tool)) {
            // MANDATE-MCP-010 / SPEND-CAPS-MCP-013 — the standing authorisation: listed for a person who may read or manage it on the page.
            // MCP-INTEGRATIONS-001 — what is connected and a sync: listed for a person who may open the integrations page.
            // MCP-FOLLOWUP-001 — the brief and the follow-up tasks: listed for a member who has the notification centre.
            // MCP-OPERATIONS-001 — the lead pipeline and the weekly delivery, read only: listed for a person who may open those pages.
            $allowed = match (true) {
                MandateMcpTools::handles($tool) => MandateMcpTools::allows($user, $tool),
                SpendCapMcpTools::handles($tool) => SpendCapMcpTools::allows($user, $tool),
                FollowupMcpTools::handles($tool) => FollowupMcpTools::allows($user, $tool),
                OperationsMcpTools::handles($tool) => OperationsMcpTools::allows($user, $tool),
                FinanceMcpTools::handles($tool) => FinanceMcpTools::allows($user, $tool),
                ExportMcpTools::handles($tool) => ExportMcpTools::allows($user, $tool),
                AgencyMcpTools::handles($tool) => AgencyMcpTools::allows($user, $tool),
                TrackingMcpTools::handles($tool) => TrackingMcpTools::allows($user, $tool),
                GoogleSearchMcpTools::handles($tool) => GoogleSearchMcpTools::allows($user, $tool),
                GoogleKeywordMcpTools::handles($tool) => GoogleKeywordMcpTools::allows($user, $tool),
                default => IntegrationMcpTools::allows($user, $tool),
            };
            if (! $allowed) {
                return false;
            }
        } elseif (ActionMcpTools::handles($tool)) {
            // MCP-FULL-001 — listed for everyone: each route it runs asks the person's permission itself.
        } elseif (WorkMcpTools::handles($tool)) {
            // MCP-WORK-001 — tasks and short links: listed for a person who may do one of them on the page.
            if (! WorkMcpTools::allows($user)) {
                return false;
            }
        } elseif (WorkspaceMcpTools::handles($tool) || ReportMcpTools::handles($tool)) {
            if (! (WorkspaceMcpTools::handles($tool) ? WorkspaceMcpTools::allows($user, $tool) : ReportMcpTools::allows($user, $tool))) {
                return false;
            }
        } else {
            $key = self::PERMISSION[$tool] ?? LaunchMcpTools::permissions()[$tool] ?? BudgetMcpTools::permissions()[$tool] ?? RebalanceMcpTools::permissions()[$tool] ?? OptimizationMcpTools::permissions()[$tool] ?? AnalyticsMcpTools::permission($tool);
            if ($key === null || ! $user->hasPermission($key)) {
                return false;
            }
        }

        // MCP-DECIDE-001 — deciding needs the token's own opt-in, on top of the person's permission. MCP-LAUNCH-001 — so does
        // deciding several at once, and publishing a launch plan: it spends money on the platforms.
        // MCP-BUDGETS-001 — and changing a budget, which finance would otherwise do on the budgets page.
        // MCP-WORKSPACE-001 — and changing a workspace's clients, projects or team; MCP-REPORTS-001 — or its reports and client links.
        if (in_array($tool, [ProposalMcpTools::DECIDE, ProposalMcpTools::DECIDE_MANY, ProposalMcpTools::APPROVE_PLAN, LaunchMcpTools::PUBLISH, BudgetMcpTools::CHANGE, WorkspaceMcpTools::CHANGE, ReportMcpTools::CHANGE, MandateMcpTools::CHANGE, RebalanceMcpTools::RUN, SpendCapMcpTools::CHANGE, IntegrationMcpTools::SYNC, FollowupMcpTools::CHANGE, OptimizationMcpTools::RUN, WorkMcpTools::CHANGE, GoogleKeywordMcpTools::CHANGE], true) && ! ConfineMcpTokens::canDecide($user)) {
            return false;
        }

        if (RuleMcpTools::handles($tool) && ! ConfineMcpTokens::canManageRules($user)) {
            return false;
        }

        // A read-only token holds no tool that proposes anything: not listed, and refused if named.
        return ! (ConfineMcpTokens::isReadOnly($user) && in_array($tool, self::WRITE_TOOLS, true));
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array{content: list<array{type: string, text: string}>, isError: bool}
     */
    private function call(User $user, string $name, array $arguments): array
    {
        if ($name === self::CATALOG) {
            return $this->text($this->catalog($user));
        }

        $platform = ConfineMcpTokens::isPlatformToken($user);
        if ($platform) {
            if ($name === self::LIST_WORKSPACES) {
                return $this->listWorkspaces($user, $arguments);
            }
            $refused = $this->pinPlatformCall($user, $arguments);
            if ($refused !== null) {
                return $refused;
            }
        }

        if ($name === 'list_projects') {
            $rows = Project::query()->with('clientWorkspace:id,name')->orderBy('name')->limit(500)->get(['id', 'name', 'client_workspace_id', 'status'])
                ->filter(function (Project $p) use ($user): bool {
                    $caps = $this->abilities->for($user, (string) $p->getKey());

                    return in_array(ProjectCapability::CAMPAIGNS_VIEW, $caps, true) || in_array(ProjectCapability::MONEY_VIEW, $caps, true);
                })
                ->map(fn (Project $p): array => ['project_id' => (string) $p->getKey(), 'name' => $p->name, 'client' => $p->clientWorkspace?->name, 'status' => $p->status])
                ->values()->all();

            return $this->text(['projects' => $rows]);
        }

        if ((! in_array($name, [...self::TOOLS, self::PROPOSE_MANY], true) && ! in_array($name, ['get_budget', 'get_budget_breakdown'], true) && ! AnalyticsMcpTools::handles($name) && ! ProposalMcpTools::handles($name) && ! RuleMcpTools::handles($name) && ! LaunchMcpTools::handles($name) && ! BudgetMcpTools::handles($name) && ! WorkspaceMcpTools::handles($name) && ! ReportMcpTools::handles($name) && ! MandateMcpTools::handles($name) && ! RebalanceMcpTools::handles($name) && ! SpendCapMcpTools::handles($name) && ! IntegrationMcpTools::handles($name) && ! FollowupMcpTools::handles($name) && ! OperationsMcpTools::handles($name) && ! FinanceMcpTools::handles($name) && ! ExportMcpTools::handles($name) && ! AgencyMcpTools::handles($name) && ! TrackingMcpTools::handles($name) && ! GoogleSearchMcpTools::handles($name) && ! GoogleKeywordMcpTools::handles($name) && ! OptimizationMcpTools::handles($name) && ! WorkMcpTools::handles($name) && ! ActionMcpTools::handles($name)) || ! $this->permits($user, $name)) {
            return $this->text(['error' => "Unknown tool {$name}."], true);
        }

        // Who read what, when — the token's id and the tool's name; never the arguments' values or the answer.
        $this->audit->log(action: 'mcp.tool.called', entityType: 'mcp_tool', entityId: $name, after: ['token_id' => ConfineMcpTokens::tokenId($user), 'tool' => $name, 'read_only' => ConfineMcpTokens::isReadOnly($user)] + ($platform ? ['platform_owner' => true] : []));

        if (AnalyticsMcpTools::handles($name)) {
            return $this->analytics($user, $name, $arguments);
        }

        // MCP-FULL-001 — any of the person's own page actions; a change needs a token made to decide.
        if (ActionMcpTools::handles($name)) {
            $out = $this->actionTools->run($user, $name, $arguments, ConfineMcpTokens::canDecide($user));

            return $this->text($out, isset($out['error']));
        }
        // MCP-WORK-001 — tasks and short links, through their own routes.
        if (WorkMcpTools::handles($name)) {
            $out = $this->workTools->run($user, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MCP-WORKSPACE-001 — workspace-level: no project, every change through the product's own routes.
        if (WorkspaceMcpTools::handles($name)) {
            $out = $this->workspaceTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MCP-REPORTS-001 — the report pages' own routes; the project in the route is checked by the route's own middleware.
        if (ReportMcpTools::handles($name)) {
            $out = $this->reportTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MANDATE-MCP-010 — the standing authorisation's own route; the project in it is checked by the route's own middleware.
        if (MandateMcpTools::handles($name)) {
            $out = $this->mandateTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MCP-INTEGRATIONS-001 — what is connected, and one account's sync, through the integrations page's own routes.
        if (IntegrationMcpTools::handles($name)) {
            $out = $this->integrationTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MCP-FOLLOWUP-001 — the brief and the follow-up tasks, and one task snoozed or closed, through the page's own routes.
        if (FollowupMcpTools::handles($name)) {
            $out = $this->followupTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MCP-OPERATIONS-001 — the lead pipeline and the weekly delivery, read only, through the pages' own routes.
        if (OperationsMcpTools::handles($name)) {
            $out = $this->operationsTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MCP-EXPORT-001 — the product's own export files, through the page's export routes, as a half-hour link.
        if (ExportMcpTools::handles($name)) {
            $out = $this->exportTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MCP-FINANCE-001 — the agency's own money, read only, through the finance pages' own routes.
        if (FinanceMcpTools::handles($name)) {
            $out = $this->financeTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MCP-TRACKING-001 — smart links and tracking, read only, through the pages' own routes.
        if (GoogleKeywordMcpTools::handles($name)) {
            $out = $this->googleKeywordTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        if (GoogleSearchMcpTools::handles($name)) {
            $out = $this->googleSearchTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        if (TrackingMcpTools::handles($name)) {
            $out = $this->trackingTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // MCP-AGENCY-001 — the agency's picture and the content studio, read only, through the pages' own routes.
        if (AgencyMcpTools::handles($name)) {
            $out = $this->agencyTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }
        // SPEND-CAPS-MCP-013 — the owner's ceilings, through their own routes.
        if (SpendCapMcpTools::handles($name)) {
            $out = $this->spendCapTools->run($user, $name, $arguments);

            return $this->text($out, isset($out['error']));
        }

        $projectId = (string) ($arguments['project_id'] ?? '');
        $project = $projectId === '' ? null : Project::query()->find($projectId);
        // A budget is read on the money a person may see; everything else on the campaigns they may see.
        $needs = in_array($name, ['get_budget', 'get_budget_breakdown'], true) || BudgetMcpTools::handles($name) || RebalanceMcpTools::handles($name) || OptimizationMcpTools::handles($name) ? ProjectCapability::MONEY_VIEW : ProjectCapability::CAMPAIGNS_VIEW;
        if ($project === null || ! in_array($needs, $this->abilities->for($user, (string) $project->getKey()), true)) {
            return $this->text(['error' => 'Unknown project, or this person cannot see it. Call list_projects.'], true);
        }

        if ($name === 'get_budget') {
            $b = app(ProjectBudgetReader::class)->forProject((string) $project->getKey(), Carbon::now('Asia/Riyadh')->startOfDay());
            $has = ($b['has_budget'] ?? false) === true;

            return $this->text(['project' => $project->name, 'currency' => 'SAR', 'has_budget' => $has] + ($has ? [
                'approved' => $b['approved'] ?? null, 'spent' => $b['spent'] ?? null, 'remaining' => $b['remaining'] ?? null,
                'projected' => $b['projected'] ?? null, 'period_start' => $b['period_start'] ?? null, 'period_end' => $b['period_end'] ?? null,
            ] : []));
        }

        if ($name === 'get_budget_breakdown') {
            $funding = ProjectFunding::query()->where('project_id', $project->getKey())->whereNull('voided_at')->first();
            $where = app(FundingWhere::class)->of((string) $project->getKey());
            if ($funding === null) {
                return $this->text(['project' => $project->name, 'currency' => 'SAR', 'has_budget' => false, 'where' => $where]);
            }
            app(FundingSpendRefresher::class)->refresh($funding);
            $b = app(FundingBalance::class)->of($funding);

            return $this->text(['project' => $project->name, 'currency' => 'SAR', 'has_budget' => true] + array_intersect_key($b, array_flip([
                'status', 'remaining', 'spent', 'approved', 'tolerance', 'running', 'over_running', 'spent_yesterday', 'spent_today', 'fx_part', 'last_spend_day', 'run_out_date', 'period_end',
            ])) + ['freshness' => $b['freshness'] ?? null, 'where' => $where]);
        }

        unset($arguments['project_id']);
        // MCP-SCOPE-001 — a membership that withholds money on this project gets the answer without it, exactly as the app does.
        $money = $this->abilities->allows($user, (string) $project->getKey(), ProjectCapability::MONEY_VIEW);
        if (RuleMcpTools::handles($name)) {
            $out = $this->ruleTools->run($user, $name, $project, $arguments);

            return $this->text($out, isset($out['error']));
        }
        if (BudgetMcpTools::handles($name)) {
            // MCP-BUDGETS-001 — a budget is money: a membership that withholds it on this project neither reads nor changes it.
            if (! $money) {
                return $this->text(['error' => 'Budgets are withheld for this person on this project.'], true);
            }
            $out = $this->budgetTools->run($user, $name, $project, $arguments);

            return $this->text($out, isset($out['error']));
        }
        if (OptimizationMcpTools::handles($name)) {
            // OPTIMIZE-014 — one command for the whole project; money again, so a membership that withholds it neither plans nor runs.
            if (! $money) {
                return $this->text(['error' => 'Budgets are withheld for this person on this project.'], true);
            }
            $out = $this->optimizationTools->run($user, $name, $project, $arguments);

            return $this->text($out, isset($out['error']));
        }
        if (RebalanceMcpTools::handles($name)) {
            // REBALANCE-MCP-011 — moving budget between platforms is money: a membership that withholds it neither plans nor runs one.
            if (! $money) {
                return $this->text(['error' => 'Budgets are withheld for this person on this project.'], true);
            }
            $out = $this->rebalanceTools->run($user, $name, $project, $arguments);

            return $this->text($out, isset($out['error']));
        }
        if (LaunchMcpTools::handles($name)) {
            // A launch commits money: a membership that withholds money on this project neither drafts nor publishes one.
            if (! $money && LaunchMcpTools::commitsMoney($name)) {
                return $this->text(['error' => 'Budgets are withheld for this person on this project.'], true);
            }
            $out = $this->launchTools->run($user, $name, $project, $arguments);
            $isError = isset($out['error']);

            return $this->text($money || $isError ? $out : WithholdMoneyForMember::strip($out), $isError);
        }
        if ($name === self::PROPOSE_MANY) {
            return $this->proposeMany($user, $project, $arguments, $money);
        }
        if (ProposalMcpTools::handles($name)) {
            $out = $this->proposalTools->run($user, $name, $project, $arguments, $money);
            $isError = isset($out['error']);

            return $this->text($money || $isError ? $out : WithholdMoneyForMember::strip($out), $isError);
        }
        if (! $money && $name === 'propose_change' && in_array($arguments['action'] ?? null, ['set_daily_budget', 'set_lifetime_budget', 'set_spend_limit'], true)) {
            return $this->text(['error' => 'Budgets are withheld for this person on this project.'], true);
        }
        $out = $this->toolbox->call($project, $user, 'assistant', self::TOOLS, $name, $arguments);
        $text = $out['content'];
        if (! $money) {
            $decoded = json_decode($text, true);
            $text = is_array($decoded) ? (string) json_encode(WithholdMoneyForMember::strip($decoded), JSON_UNESCAPED_UNICODE) : $text;
        }

        return ['content' => [['type' => 'text', 'text' => $text], ['type' => 'text', 'text' => self::DISCLAIMER]], 'isError' => ! $out['ok']];
    }

    /** @return array<string, mixed> */
    private function proposeManySpec(): array
    {
        $single = collect($this->toolbox->specs(['propose_change']))->first();
        $item = (array) ($single['input_schema'] ?? []);

        return [
            'name' => self::PROPOSE_MANY,
            'description' => 'Put forward SEVERAL changes at once (up to '.self::MANY_MAX.'), e.g. a budget spread over several campaigns or pausing a set of ads: each item is exactly what propose_change takes, and each becomes its own request with its own checks. Nothing changes by itself; decide them together with decide_proposals once the person approves the whole set.',
            'inputSchema' => ['type' => 'object', 'properties' => [
                'project_id' => ['type' => 'string', 'description' => 'From list_projects.'],
                'changes' => ['type' => 'array', 'maxItems' => self::MANY_MAX, 'items' => ['type' => 'object', 'properties' => (array) ($item['properties'] ?? []), 'required' => (array) ($item['required'] ?? [])]],
            ], 'required' => ['project_id', 'changes'], 'additionalProperties' => false],
        ];
    }

    /**
     * MCP-LAUNCH-001 — several requests in one call, each through the assistant's own `propose_change` (the same gateway, the
     * same rules, the same audit), answered item by item; one refused item never stops the others.
     *
     * @param  array<string, mixed>  $arguments
     * @return array{content: list<array{type: string, text: string}>, isError: bool}
     */
    private function proposeMany(User $user, Project $project, array $arguments, bool $money): array
    {
        $changes = is_array($arguments['changes'] ?? null) ? array_values($arguments['changes']) : [];
        if ($changes === [] || count($changes) > self::MANY_MAX) {
            return $this->text(['error' => 'changes must hold 1 to '.self::MANY_MAX.' items.'], true);
        }
        $results = [];
        foreach ($changes as $i => $change) {
            if (! is_array($change)) {
                $results[] = ['index' => $i, 'error' => 'Each change is an object, as propose_change takes it.'];

                continue;
            }
            if (! $money && in_array($change['action'] ?? null, ['set_daily_budget', 'set_lifetime_budget', 'set_spend_limit'], true)) {
                $results[] = ['index' => $i, 'error' => 'Budgets are withheld for this person on this project.'];

                continue;
            }
            $out = $this->toolbox->call($project, $user, 'assistant', self::TOOLS, 'propose_change', $change);
            $decoded = json_decode($out['content'], true);
            $results[] = ['index' => $i] + (is_array($decoded) ? $decoded : ['error' => $out['content']]);
        }
        $pending = array_values(array_filter(array_map(static fn (array $r): ?string => ($r['status'] ?? null) === 'pending' ? (string) $r['proposal_id'] : null, $results)));

        return $this->text(['results' => $results, 'pending_proposal_ids' => $pending, 'note' => 'Nothing has changed yet. Decide the pending ones with decide_proposals after the person approves them.']);
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array{content: list<array{type: string, text: string}>, isError: bool}
     */
    private function analytics(User $user, string $name, array $arguments): array
    {
        $key = 'mcp-analytics:'.(ConfineMcpTokens::tokenId($user) ?: 'u'.$user->getKey());
        if (! RateLimiter::attempt($key, self::ANALYTICS_PER_MINUTE, static fn (): bool => true, 60)) {
            return $this->text(['error' => 'Too many readings. Wait a minute and ask again.'], true);
        }

        $project = null;
        if (AnalyticsMcpTools::CATALOG[$name]['project']) {
            $projectId = (string) ($arguments['project_id'] ?? '');
            $project = $projectId === '' ? null : Project::query()->find($projectId);
            // Reach is the app's own: a project the person cannot see, or from another workspace, is the same refusal.
            if ($project === null || ! in_array(ProjectCapability::CAMPAIGNS_VIEW, $this->abilities->for($user, (string) $project->getKey()), true)) {
                return $this->text(['error' => 'Unknown project, or this person cannot see it. Call list_projects.'], true);
            }
        }

        $out = $this->analytics->run($user, $name, $project, $arguments);
        $isError = isset($out['error']);
        // The board's own money rule: a membership that withholds money gets the answer without it.
        if (! $isError && $project !== null && ! $this->abilities->allows($user, (string) $project->getKey(), ProjectCapability::MONEY_VIEW)) {
            $out = WithholdMoneyForMember::strip($out);
        }

        return $this->text($out, $isError);
    }

    /**
     * @param  array<string, mixed>  $value
     * @return array{content: list<array{type: string, text: string}>, isError: bool}
     */
    private function text(array $value, bool $error = false): array
    {
        $content = [['type' => 'text', 'text' => (string) json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]];
        if (! $error) {
            $content[] = ['type' => 'text', 'text' => self::DISCLAIMER];
        }

        return ['content' => $content, 'isError' => $error];
    }

    /** @return array<string, mixed> */
    private function result(mixed $id, array $result): array
    {
        return ['jsonrpc' => '2.0', 'id' => $id, 'result' => (object) $result];
    }

    /** @return array<string, mixed> */
    private function error(mixed $id, int $code, string $message): array
    {
        return ['jsonrpc' => '2.0', 'id' => $id, 'error' => ['code' => $code, 'message' => $message]];
    }
}
