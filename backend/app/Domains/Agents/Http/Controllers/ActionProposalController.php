<?php

declare(strict_types=1);

namespace App\Domains\Agents\Http\Controllers;

use App\Domains\Agents\Models\ActionLog;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Agents\Support\ProposalAction;
use App\Domains\Agents\Support\ProposalRules;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Metrics\Services\DisplayCurrencyAdapter;
use App\Domains\Projects\Models\Project;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

/**
 * AGENTS-APPROVAL-GATEWAY-001 — the approvals queue, over HTTP.
 *
 * Every route is project-scoped and answers to a project capability (the coverage test requires it);
 * the controller adds the tenant permission each decision needs. Deciding is `ProposalService`'s job —
 * this class never touches a provider and never sets a status itself.
 */
final class ActionProposalController extends Controller
{
    public function __construct(private readonly ProposalService $service, private readonly DisplayCurrencyAdapter $display) {}

    public function index(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('ai.view'), 403);

        $status = $request->query('status');

        $rows = ActionProposal::query()
            ->where('project_id', $project)
            ->when(is_string($status) && $status !== '', fn ($q) => $q->where('status', $status))
            ->latest()
            ->limit(200)
            ->get();

        // AGENTS-VERIFY-001 — the latest read-back result of the executed ones, in one query (the log itself stays out of the list).
        $verified = ActionLog::query()
            ->whereIn('proposal_id', $rows->filter(fn (ActionProposal $p): bool => $p->status === ActionProposal::EXECUTED)->map(fn (ActionProposal $p): string => (string) $p->getKey())->values()->all())
            ->whereIn('phase', ['verified', 'mismatch', 'unverifiable'])
            ->orderBy('created_at')
            ->pluck('phase', 'proposal_id');

        $targets = $this->targetNames($rows, $project);
        // APPROVALS-CONTEXT-001 — the client and the ad account a request is about, by name (one project, so one client; accounts in one query).
        $client = Project::query()->with('clientWorkspace')->findOrFail($project)->clientWorkspace?->name;
        $accounts = ExternalAccount::withoutGlobalScopes()->whereIn('id', $rows->pluck('external_account_id')->unique()->values()->all())->pluck('name', 'id');

        return ApiResponse::success([
            'proposals' => $rows->map(fn (ActionProposal $p): array => array_merge($this->shape($p, $p->status === ActionProposal::PENDING ? ($targets[(string) $p->getKey()]['daily_budget'] ?? null) : null), [
                'verification' => $verified[(string) $p->getKey()] ?? null,
                'target' => isset($targets[(string) $p->getKey()]) ? array_diff_key($targets[(string) $p->getKey()], ['daily_budget' => true]) : null,
                'client' => is_string($client) ? $client : null,
                'account' => $accounts[(string) $p->external_account_id] ?? null,
            ]))->values()->all(),
            'limits' => app(ProposalRules::class)->limitsFor(Project::query()->findOrFail($project)),
        ], 'Proposals.');
    }

    /** A person may put a change forward too; it waits for somebody else to approve it. */
    public function store(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user() !== null, 403);

        $data = $request->validate([
            'provider' => ['required', 'string', 'max:40'],
            'external_account_id' => ['required', 'uuid'],
            'target_type' => ['required', Rule::in(['campaign', 'ad_set', 'ad'])],
            'target_external_id' => ['required', 'string', 'max:120'],
            'action' => ['required', Rule::in(ProposalAction::values())],
            'payload' => ['nullable', 'array'],
            'payload.daily_budget' => ['nullable', 'numeric'],
            'payload.name' => ['nullable', 'string', 'max:200'],
            'payload.strategy' => ['nullable', 'string', 'max:60'],
            'payload.bid_amount' => ['nullable', 'numeric'],
            'payload.starts_at' => ['nullable', 'string', 'max:40'],
            'payload.ends_at' => ['nullable', 'string', 'max:40'],
            'payload.countries' => ['nullable', 'array', 'max:50'],
            'payload.countries.*' => ['string', 'size:2'],
            'payload.age_min' => ['nullable', 'integer'],
            'payload.age_max' => ['nullable', 'integer'],
            'payload.genders' => ['nullable', 'string', 'max:10'],
            'payload.mode' => ['nullable', 'string', 'max:10'],
            'payload.platforms' => ['nullable', 'array', 'max:20'],
            'payload.platforms.*' => ['string', 'max:40'],
            'payload.creative_external_id' => ['nullable', 'string', 'max:120'],
            'payload.optimization_goal' => ['nullable', 'string', 'max:60'],
            'payload.page_id' => ['nullable', 'string', 'max:60'],
            'reason' => ['required', 'string', 'max:1000'],
        ]);
        // Asking for a change needs the AI permission (a request from the Agent Center) or the permission the
        // change itself needs (BUDGET-LIMITS-ACTIONS-001: a pause asked from a spend limit). Asking still
        // changes nothing; approving needs another person.
        $user = $request->user();
        abort_unless($user->hasPermission('ai.use') || $user->hasPermission(ProposalAction::from($data['action'])->permission()), 403);

        $proposal = $this->service->propose(Project::query()->findOrFail($project), 'person', $request->user(), $data);

        return ApiResponse::success($this->shape($proposal), 'Proposal recorded.', status: 201);
    }

    public function approve(Request $request, string $project, string $proposal): JsonResponse
    {
        $row = $this->find($project, $proposal);
        $data = $request->validate(['note' => ['nullable', 'string', 'max:500']]);

        return ApiResponse::success($this->shape($this->service->approve($row, $request->user(), $data['note'] ?? null)), 'Decision recorded.');
    }

    public function reject(Request $request, string $project, string $proposal): JsonResponse
    {
        $row = $this->find($project, $proposal);
        $data = $request->validate(['note' => ['nullable', 'string', 'max:500']]);

        return ApiResponse::success($this->shape($this->service->reject($row, $request->user(), $data['note'] ?? null)), 'Decision recorded.');
    }

    /**
     * POST agent-proposals/bulk — AGENTS-ASSISTANT-001: decide up to 20 at once. Each id is looked up IN THIS PROJECT and decided one
     * by one through the same gateway (rules re-read, permissions checked, executor only after an approval); one refusal never stops
     * the others and every outcome is returned per item. The screen shows each item's exact change before this is called.
     */
    public function bulk(Request $request, string $project): JsonResponse
    {
        $data = $request->validate([
            'decision' => ['required', Rule::in(['approve', 'reject'])],
            'ids' => ['required', 'array', 'min:1', 'max:20'],
            'ids.*' => ['uuid', 'distinct'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $rows = ActionProposal::query()->where('project_id', $project)->whereIn('id', $data['ids'])->get()->keyBy(fn (ActionProposal $p): string => (string) $p->getKey());
        $results = [];
        foreach ($data['ids'] as $id) {
            $row = $rows->get($id);
            if ($row === null) {
                $results[] = ['id' => $id, 'ok' => false, 'error' => 'not_found'];

                continue;
            }
            try {
                $decided = $data['decision'] === 'approve'
                    ? $this->service->approve($row, $request->user(), $data['note'] ?? null)
                    : $this->service->reject($row, $request->user(), $data['note'] ?? null);
                $results[] = ['id' => $id, 'ok' => true, 'status' => $decided->status];
            } catch (HttpExceptionInterface $e) {
                $results[] = ['id' => $id, 'ok' => false, 'error' => $e->getStatusCode() === 403 ? 'forbidden' : 'not_pending'];
            }
        }

        return ApiResponse::success(['results' => $results], 'Decisions recorded.');
    }

    /** PATCH agent-proposals/{proposal} — edit the amount of a pending daily-budget proposal; it still waits for an approval. */
    public function amend(Request $request, string $project, string $proposal): JsonResponse
    {
        $row = $this->find($project, $proposal);
        $data = $request->validate(['daily_budget' => ['required', 'numeric', 'gt:0'], 'note' => ['nullable', 'string', 'max:500']]);

        return ApiResponse::success($this->shape($this->service->amend($row, $request->user(), (float) $data['daily_budget'], $data['note'] ?? null)), 'Proposal edited.');
    }

    private function find(string $project, string $proposal): ActionProposal
    {
        return ActionProposal::query()->where('project_id', $project)->findOrFail($proposal);
    }

    /**
     * APPROVALS-TARGET-NAMES-001 — the campaign, ad group or ad a request is about, by NAME, with the campaign (and ad group) it sits
     * in, so the approvals page says «Box Winners · إعلان story-18» instead of a platform id. Read from the mirror of the platform
     * (never a live call), three queries for the whole list; a target the mirror no longer holds is null and the page falls back to the id.
     *
     * @param  Collection<int, ActionProposal>  $rows
     * @return array<string, array{name: string, status: ?string, campaign: ?string, ad_set: ?string, daily_budget: ?float}>
     */
    private function targetNames(Collection $rows, string $project): array
    {
        $ids = static fn (string $type): array => $rows->where('target_type', $type)->pluck('target_external_id')->unique()->values()->all();

        $campaigns = ExternalCampaign::withoutGlobalScopes()->where('project_id', $project)->whereIn('external_id', $ids('campaign'))->get(['provider', 'external_id', 'name', 'status', 'daily_budget']);
        $adSets = ExternalAdSet::withoutGlobalScopes()->where('project_id', $project)->whereIn('external_id', $ids('ad_set'))->get(['provider', 'external_id', 'name', 'status', 'external_campaign_id', 'daily_budget']);
        $ads = ExternalAd::withoutGlobalScopes()->where('project_id', $project)->whereIn('external_id', $ids('ad'))->get(['provider', 'external_id', 'name', 'status', 'external_ad_set_id', 'external_campaign_id']);

        $parentCampaigns = ExternalCampaign::withoutGlobalScopes()->where('project_id', $project)
            ->whereIn('id', $adSets->pluck('external_campaign_id')->merge($ads->pluck('external_campaign_id'))->unique()->values()->all())->pluck('name', 'id');
        $parentAdSets = ExternalAdSet::withoutGlobalScopes()->where('project_id', $project)->whereIn('id', $ads->pluck('external_ad_set_id')->unique()->values()->all())->pluck('name', 'id');

        $out = [];
        foreach ($rows as $p) {
            $key = $p->provider.'|'.$p->target_external_id;
            $found = match ($p->target_type) {
                'campaign' => $campaigns->first(fn ($e): bool => $e->provider.'|'.$e->external_id === $key),
                'ad_set' => $adSets->first(fn ($e): bool => $e->provider.'|'.$e->external_id === $key),
                'ad' => $ads->first(fn ($e): bool => $e->provider.'|'.$e->external_id === $key),
                default => null,
            };
            if ($found === null) {
                continue;
            }
            $out[(string) $p->getKey()] = [
                'name' => (string) $found->name,
                'status' => is_string($found->status) ? $found->status : null,
                'campaign' => $p->target_type === 'campaign' ? null : ($parentCampaigns[$found->external_campaign_id] ?? null),
                'ad_set' => $p->target_type === 'ad' ? ($parentAdSets[$found->external_ad_set_id] ?? null) : null,
                'daily_budget' => $p->target_type !== 'ad' && is_numeric($found->daily_budget ?? null) ? (float) $found->daily_budget : null,
            ];
        }

        return $out;
    }

    /**
     * @param  float|null  $mirrorBudget  the synced budget now, for a waiting request whose «before» was never kept
     * @return array<string, mixed>
     */
    private function shape(ActionProposal $p, ?float $mirrorBudget = null): array
    {
        $before = is_numeric($p->evidence['current_daily_budget'] ?? null) ? (float) $p->evidence['current_daily_budget'] : $mirrorBudget;

        return [
            'id' => (string) $p->getKey(),
            'agent' => $p->agent_key,
            'provider' => $p->provider,
            'external_account_id' => $p->external_account_id,
            'target_type' => $p->target_type,
            'target_external_id' => $p->target_external_id,
            'action' => $p->action,
            'payload' => $p->payload,
            // The budget when it was asked, for the «before → after» preview; nothing else of the evidence leaves the server.
            'current_daily_budget' => $before,
            'currency' => $p->currency,
            // CONS-I-APPROVAL — the same budget figures in the currency the reader reads (the platform's own stay above, untouched).
            'display' => $this->displayBudget($p, $before),
            'reason' => $p->reason,
            'status' => $p->status,
            'violations' => $p->violations ?? [],
            'decided_at' => $p->decided_at?->toIso8601String(),
            'decision_note' => $p->decision_note,
            'expires_at' => $p->expires_at?->toIso8601String(),
            'executed_at' => $p->executed_at?->toIso8601String(),
            'created_at' => $p->created_at?->toIso8601String(),
            // AGENTS-VERIFY-001 — what the platform shows after the change ran: verified | mismatch | unverifiable, or null while still to be read.
            'verification' => $p->relationLoaded('log') ? $this->verification($p->log) : null,
            'log' => $p->relationLoaded('log') ? $p->log->map(fn ($l): array => ['phase' => $l->phase, 'note' => $l->note, 'at' => $l->created_at?->toIso8601String()])->all() : null,
        ];
    }

    /**
     * A daily-budget request «36 €» is a platform figure; the reader sees it converted, with the original kept beside it.
     * A request with no rate (or no known currency) carries `daily_budget: null` and a reason — never a number in the wrong unit.
     *
     * @return array<string, mixed>|null
     */
    private function displayBudget(ActionProposal $p, ?float $before = null): ?array
    {
        if ($p->action !== 'set_daily_budget') {
            return null;
        }
        $convert = fn (mixed $v): ?array => is_numeric($v)
            ? $this->display->toDisplay((string) $p->tenant_id, (string) $p->project_id, (float) $v, $p->currency)
            : null;
        $after = $convert($p->payload['daily_budget'] ?? null);
        $before = $convert($before);
        $any = $after ?? $before;

        return [
            'currency' => $any['currency'] ?? $this->display->displayCurrency((string) $p->project_id),
            'daily_budget' => $after['amount'] ?? null,
            'current_daily_budget' => $before['amount'] ?? null,
            'converted' => ($any['converted'] ?? false) === true,
            'source_currency' => $any['source_currency'] ?? null,
            'reason' => $any['reason'] ?? null,
            // FX-APPLY-001 — the FxConversion of each figure (rendered only by formatConversion; withheld → «—» + rates link).
            'conversion' => $after['conversion'] ?? null,
            'current_conversion' => $before['conversion'] ?? null,
            'stale' => ($any['stale'] ?? false) === true,
        ];
    }

    /** @param  Collection<int, ActionLog>  $log */
    private function verification($log): ?string
    {
        $row = $log->last(static fn ($l): bool => in_array($l->phase, ['verified', 'mismatch', 'unverifiable'], true));

        return $row === null ? null : (string) $row->phase;
    }
}
