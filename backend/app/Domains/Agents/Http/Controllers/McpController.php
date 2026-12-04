<?php

declare(strict_types=1);

namespace App\Domains\Agents\Http\Controllers;

use App\Domains\Agents\Engine\AgentToolbox;
use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Domains\Agents\Mcp\AnalyticsMcpTools;
use App\Domains\Agents\Mcp\ProposalMcpTools;
use App\Domains\Agents\Mcp\RuleMcpTools;
use App\Domains\Audit\AuditLogger;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Funding\Services\FundingSpendRefresher;
use App\Domains\Funding\Services\FundingWhere;
use App\Domains\Funding\Services\ProjectBudgetReader;
use App\Domains\Projects\Access\ProjectAbilities;
use App\Domains\Projects\Access\ProjectCapability;
use App\Domains\Projects\Middleware\WithholdMoneyForMember;
use App\Domains\Projects\Models\Project;
use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\RateLimiter;

/**
 * MCP-SERVER-001 — CampaignsHub as an MCP server (Model Context Protocol, Streamable HTTP, JSON responses).
 *
 * One endpoint, `POST /api/v1/mcp`, speaking JSON-RPC 2.0: `initialize`, `ping`, `tools/list`, `tools/call`; notifications are
 * acknowledged with 202. Authentication is the person's own access token (`Authorization: Bearer …`, created under «ربط
 * الذكاء الاصطناعي»), so Claude, Gemini or ChatGPT act AS that person: the same workspace, the same client ceiling, the same
 * permissions and the same tools the in-app assistant has — nothing more. Every project-level tool names a `project_id`
 * and is refused unless the person can see that project. Reads change nothing; `propose_change` only queues a proposal that a
 * person approves inside CampaignsHub.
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
        ProposalMcpTools::DECIDE => 'ai.use',
        // MCP-RULES-001 — managing rules needs the token's own `mcp:rules` as well; the rule's own checks run again inside.
        RuleMcpTools::SAVE => 'automations.view',
        RuleMcpTools::SWITCH => 'automations.view',
    ];

    /** MCP-ANALYTICS-001 — the tools a read-only token may not hold: they queue or decide a change. */
    private const WRITE_TOOLS = ['propose_change', ProposalMcpTools::DECIDE, RuleMcpTools::SAVE, RuleMcpTools::SWITCH];

    /** Analytics readings per token per minute — each one runs the board's own queries on a small server. */
    private const ANALYTICS_PER_MINUTE = 30;

    /** MCP-DISCLAIMER-001 — the figures are live readings, not accounts: said with every answer, in both languages. */
    private const DISCLAIMER = 'تنبيه: الأرقام لحظية من منصات الإعلان كما زامنها كامبينز هب، وقد تتغير أو تختلف عن فواتير المنصات وتقاريرها النهائية؛ ليست مستندًا محاسبيًا. Note: live figures from the ad platforms as synced; they may change and differ from platform invoices and final reports. Not an accounting document.';

    public function __construct(private readonly AgentToolbox $toolbox, private readonly ProjectAbilities $abilities, private readonly AnalyticsMcpTools $analytics, private readonly AuditLogger $audit, private readonly ProposalMcpTools $proposalTools, private readonly RuleMcpTools $ruleTools) {}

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
                'serverInfo' => ['name' => 'campaignshub', 'title' => 'CampaignsHub', 'version' => '1.0.0'],
                'instructions' => 'CampaignsHub: every paid campaign of the person\'s workspace in one place. Call list_projects first, then pass a project_id to the other tools. Figures come from the ad platforms as synced; the analytics_* tools give the same numbers as the Analytics board, each with its source and period (status not_available_yet means the section is not built yet, never a zero). Nothing here changes a campaign by itself — a read-only token has no way to; propose_change, offered only to tokens that were made with it, only queues a proposal; list_proposals shows what waits and what became of each; decide_proposal, offered only to tokens made to decide, approves or rejects ONE proposal as this person and only when the person has asked for that decision in the conversation after seeing the exact change; save_rule and set_rule_enabled, offered only to tokens made to manage rules, create, change and switch automation rules as this person, only after the person has seen the full rule. Answer in the language the person writes in. End every answer that states a figure with the notice that comes with the tool result, as it is.',
            ]),
            'ping' => $this->result($id, []),
            'tools/list' => $this->result($id, ['tools' => $this->tools($user)]),
            'tools/call' => $this->result($id, $this->call($user, (string) ($params['name'] ?? ''), is_array($params['arguments'] ?? null) ? $params['arguments'] : [])),
            default => $this->error($id, -32601, 'Method not found'),
        };
    }

    /** @return list<array<string, mixed>> */
    private function tools(User $user): array
    {
        $tools = [[
            'name' => 'list_projects',
            'description' => 'The projects (client accounts) this person can see in CampaignsHub, with their client. Call it first: every other tool needs a project_id.',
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

    private function permits(User $user, string $tool): bool
    {
        $key = self::PERMISSION[$tool] ?? AnalyticsMcpTools::permission($tool);
        if ($key === null || ! $user->hasPermission($key)) {
            return false;
        }

        // MCP-DECIDE-001 — deciding needs the token's own opt-in, on top of the person's permission.
        if ($tool === ProposalMcpTools::DECIDE && ! ConfineMcpTokens::canDecide($user)) {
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

        if ((! in_array($name, self::TOOLS, true) && ! in_array($name, ['get_budget', 'get_budget_breakdown'], true) && ! AnalyticsMcpTools::handles($name) && ! ProposalMcpTools::handles($name) && ! RuleMcpTools::handles($name)) || ! $this->permits($user, $name)) {
            return $this->text(['error' => "Unknown tool {$name}."], true);
        }

        // Who read what, when — the token's id and the tool's name; never the arguments' values or the answer.
        $this->audit->log(action: 'mcp.tool.called', entityType: 'mcp_tool', entityId: $name, after: ['token_id' => ConfineMcpTokens::tokenId($user), 'tool' => $name, 'read_only' => ConfineMcpTokens::isReadOnly($user)]);

        if (AnalyticsMcpTools::handles($name)) {
            return $this->analytics($user, $name, $arguments);
        }

        $projectId = (string) ($arguments['project_id'] ?? '');
        $project = $projectId === '' ? null : Project::query()->find($projectId);
        // A budget is read on the money a person may see; everything else on the campaigns they may see.
        $needs = in_array($name, ['get_budget', 'get_budget_breakdown'], true) ? ProjectCapability::MONEY_VIEW : ProjectCapability::CAMPAIGNS_VIEW;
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
        if (ProposalMcpTools::handles($name)) {
            $out = $this->proposalTools->run($user, $name, $project, $arguments, $money);
            $isError = isset($out['error']);

            return $this->text($money || $isError ? $out : WithholdMoneyForMember::strip($out), $isError);
        }
        if (! $money && $name === 'propose_change' && ($arguments['action'] ?? null) === 'set_daily_budget') {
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
        $content = [['type' => 'text', 'text' => (string) json_encode($value, JSON_UNESCAPED_UNICODE)]];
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
