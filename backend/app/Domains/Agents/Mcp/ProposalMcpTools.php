<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Domains\Agents\Models\ActionLog;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Services\ChangePlanService;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Agents\Support\CapabilityMatrix;
use App\Domains\Agents\Support\ExecutionGate;
use App\Domains\Audit\AuditLogger;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

/**
 * MCP-DECIDE-001 — the rest of the cycle in one conversation: the requests that wait, and a person's decision on them.
 *
 * `list_proposals` reads what is pending and what happened to what was decided (executed, failed with the platform's words,
 * blocked with the rule that fired). `decide_proposal` approves or rejects ONE proposal through `ProposalService` — the same
 * door as the approvals page: the person's project capability and the change's own permission, no approving one's own
 * request, every rule read again, the executor only after an approval, the decision logged and audited.
 *
 * Deciding is offered only to a token made with the explicit `mcp:decide` ability («السماح بالاعتماد من المحادثة» on
 * the token page). A read-only token, a token made only to propose, and every OAuth connection never list it.
 */
final class ProposalMcpTools
{
    public const LIST = 'list_proposals';

    /** MCP-CAPABILITIES-003 — what each platform can be asked to do, read from the adapters (a read; changes nothing). */
    public const CAPABILITIES = 'get_capabilities';

    /** MCP-RESTORE-005 — a request that puts back what an executed change replaced; it still waits for a person. */
    public const RESTORE = 'restore_change';

    public const PREVIEW_PLAN = 'preview_change_plan';

    public const APPROVE_PLAN = 'approve_change_plan';

    public const DECIDE = 'decide_proposal';

    /** MCP-LAUNCH-001 — several decisions in one call: a budget spread over campaigns is approved once, each item on its own. */
    public const DECIDE_MANY = 'decide_proposals';

    private const MANY_MAX = 20;

    private const STATUSES = ['pending', 'approved', 'executing', 'executed', 'failed', 'rejected', 'blocked', 'expired'];

    public function __construct(private readonly ProposalService $proposals, private readonly AuditLogger $audit, private readonly ChangePlanService $plans) {}

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];

        return [
            [
                'name' => self::PREVIEW_PLAN,
                'description' => 'Read several pending change requests (up to '.ChangePlanService::MAX.') as ONE plan: every change, the total budget it adds and removes, anything that cannot be part of it, and a plan_hash. Changes nothing. Show the person the whole plan, then approve it with approve_change_plan and this plan_hash.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project, 'proposal_ids' => ['type' => 'array', 'items' => ['type' => 'string'], 'maxItems' => ChangePlanService::MAX]], 'required' => ['project_id', 'proposal_ids'], 'additionalProperties' => false],
            ],
            [
                'name' => self::APPROVE_PLAN,
                'description' => 'Approve the plan the person was shown, as this person: only when plan_hash still matches what preview_change_plan returned (an amended budget, a changed target or a request added, removed or already decided makes it refuse, and nothing runs). One plan runs at a time per project; each change is carried out through the same checks as decide_proposal. Only after the person approved that exact plan in this conversation.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'proposal_ids' => ['type' => 'array', 'items' => ['type' => 'string'], 'maxItems' => ChangePlanService::MAX],
                    'plan_hash' => ['type' => 'string', 'description' => 'From preview_change_plan.'],
                    'note' => ['type' => 'string'],
                ], 'required' => ['project_id', 'proposal_ids', 'plan_hash'], 'additionalProperties' => false],
            ],
            [
                'name' => self::RESTORE,
                'description' => 'Put forward the request that PUTS BACK what an executed change replaced (the old name, budget, bid strategy, dates, targeting, placements, creative, or the opposite of a pause or resume). It only files a request: a person approves it like any other change, it is carried out on the platform and read back. Says why when the old value is not known.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project, 'proposal_id' => ['type' => 'string', 'description' => 'The executed change to undo, from list_proposals.']], 'required' => ['project_id', 'proposal_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::CAPABILITIES,
                'description' => 'What each ad platform can be asked to do from here, per action (pause, resume, budget, rename, bid strategy, schedule, targeting, placements, creative, creating ad sets and ads) and per level (campaign, ad set, ad): verified, restricted (the platform has it but execution is not switched on), unsupported (the platform does not offer it or has no write connection), pending_review (not built yet) or untested (built, switched on, no recorded test). Also whether a change is read back, and which actions can be asked for in a conversation. Read it before promising a change.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project, 'provider' => ['type' => 'string', 'enum' => CapabilityMatrix::PROVIDERS, 'description' => 'Only this platform. Leave out for all.']], 'required' => ['project_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::LIST,
                'description' => 'The change requests of a project (pause, resume, daily budget) and what became of them: pending ones wait for a person; executed ones were carried out on the platform; failed ones carry the platform\'s own refusal; blocked ones name the rule that stopped them. Newest first.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'status' => ['type' => 'string', 'enum' => self::STATUSES, 'description' => 'Only this status. Leave out for all.'],
                ], 'required' => ['project_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::DECIDE,
                'description' => 'Approve or reject ONE pending change request, as this person. Approving carries the change out on the ad platform at once, through the same checks as the approvals page; the answer says whether the platform confirmed it. Only decide what the person has explicitly asked you to decide in this conversation, after showing them the exact change.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'proposal_id' => ['type' => 'string', 'description' => 'From list_proposals or propose_change.'],
                    'decision' => ['type' => 'string', 'enum' => ['approve', 'reject']],
                    'note' => ['type' => 'string', 'description' => 'Why, in the person\'s words. Kept in the decision log.'],
                ], 'required' => ['project_id', 'proposal_id', 'decision'], 'additionalProperties' => false],
            ],
            [
                'name' => self::DECIDE_MANY,
                'description' => 'Approve or reject SEVERAL pending change requests at once (up to '.self::MANY_MAX.'), as this person — e.g. the requests propose_changes returned. Each one goes through the same checks as decide_proposal and is carried out on its own; the answer says, for each, whether the platform confirmed it. Only what the person has explicitly approved as a whole in this conversation, after seeing every change.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'proposal_ids' => ['type' => 'array', 'items' => ['type' => 'string'], 'maxItems' => self::MANY_MAX, 'description' => 'From propose_changes or list_proposals.'],
                    'decision' => ['type' => 'string', 'enum' => ['approve', 'reject']],
                    'note' => ['type' => 'string', 'description' => 'Why, in the person\'s words. Kept in each decision log.'],
                ], 'required' => ['project_id', 'proposal_ids', 'decision'], 'additionalProperties' => false],
            ],
        ];
    }

    public static function handles(string $name): bool
    {
        return $name === self::LIST || $name === self::PREVIEW_PLAN || $name === self::APPROVE_PLAN || $name === self::CAPABILITIES || $name === self::RESTORE || $name === self::DECIDE || $name === self::DECIDE_MANY;
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, Project $project, array $arguments, bool $money): array
    {
        return match ($name) {
            self::CAPABILITIES => $this->capabilities($arguments),
            self::PREVIEW_PLAN => $this->previewPlan($project, $arguments, $money),
            self::APPROVE_PLAN => $this->approvePlan($user, $project, $arguments, $money),
            self::RESTORE => $this->restore($user, $project, $arguments, $money),
            self::LIST => $this->list($project, $arguments, $money),
            self::DECIDE_MANY => $this->decideMany($user, $project, $arguments, $money),
            default => $this->decide($user, $project, $arguments, $money),
        };
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function restore(User $user, Project $project, array $arguments, bool $money): array
    {
        $row = ActionProposal::query()->where('project_id', $project->getKey())->whereKey((string) ($arguments['proposal_id'] ?? ''))->first();
        if ($row === null) {
            return ['error' => 'No such change in this project.'];
        }
        if (in_array($row->action, ['set_daily_budget', 'set_lifetime_budget', 'set_spend_limit'], true) && ! $money) {
            return ['error' => 'Budgets are withheld for this person on this project.'];
        }
        $out = $this->proposals->restore($project, $row, $user);
        if (! $out['ok']) {
            return ['restorable' => false, 'reason' => $out['reason'], 'note' => 'Nothing was filed: the previous value is not known well enough to put back.'];
        }

        return ['restorable' => true, 'restore_request' => $this->shape($out['proposal'], $money), 'note' => 'Filed as a request. Nothing is restored until a person approves it.'];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function capabilities(array $arguments): array
    {
        $matrix = app(CapabilityMatrix::class);
        $provider = is_string($arguments['provider'] ?? null) ? $arguments['provider'] : null;
        if ($provider !== null && ! in_array($provider, CapabilityMatrix::PROVIDERS, true)) {
            return ['error' => 'Unknown platform.'];
        }

        return ['platforms' => $provider === null ? $matrix->all() : [$provider => $matrix->forProvider($provider)], 'note' => 'Statuses are read from the platform connections themselves. verified needs a recorded real test; none is recorded yet.'];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function decideMany(User $user, Project $project, array $arguments, bool $money): array
    {
        $ids = is_array($arguments['proposal_ids'] ?? null) ? array_values(array_unique(array_filter($arguments['proposal_ids'], 'is_string'))) : [];
        if ($ids === [] || count($ids) > self::MANY_MAX) {
            return ['error' => 'proposal_ids must hold 1 to '.self::MANY_MAX.' ids.'];
        }
        $results = [];
        foreach ($ids as $id) {
            // One at a time through the single decision: one refusal never stops the rest, and each carries its own outcome.
            $results[] = ['proposal_id' => $id] + $this->decide($user, $project, ['proposal_id' => $id] + array_intersect_key($arguments, array_flip(['decision', 'note'])), $money);
        }

        return ['decision' => (string) ($arguments['decision'] ?? ''), 'results' => $results];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function list(Project $project, array $arguments, bool $money): array
    {
        $status = is_string($arguments['status'] ?? null) && in_array($arguments['status'], self::STATUSES, true) ? $arguments['status'] : null;
        $rows = ActionProposal::query()->where('project_id', $project->getKey())
            ->when($status !== null, fn ($q) => $q->where('status', $status))
            ->with('log')->latest()->limit(50)->get();

        return ['project' => $project->name, 'proposals' => $rows->map(fn (ActionProposal $p): array => $this->shape($p, $money))->values()->all()];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function decide(User $user, Project $project, array $arguments, bool $money): array
    {
        $decision = (string) ($arguments['decision'] ?? '');
        if (! in_array($decision, ['approve', 'reject'], true)) {
            return ['error' => 'decision must be approve or reject.'];
        }
        $row = ActionProposal::query()->where('project_id', $project->getKey())->find((string) ($arguments['proposal_id'] ?? ''));
        if ($row === null) {
            return ['error' => 'No such proposal in this project. Call list_proposals.'];
        }
        if (! $money && in_array($row->action, ['set_daily_budget', 'set_lifetime_budget', 'set_spend_limit'], true)) {
            return ['error' => 'Budgets are withheld for this person on this project.'];
        }

        $token = $user->currentAccessToken();
        $via = 'MCP'.($token instanceof PersonalAccessToken ? ' · '.substr((string) $token->name, strlen('mcp:')) : '');
        $note = trim($via.(is_string($arguments['note'] ?? null) && trim($arguments['note']) !== '' ? ' — '.mb_substr(trim($arguments['note']), 0, 400) : ''));

        try {
            $after = $decision === 'approve' ? $this->proposals->approve($row, $user, $note) : $this->proposals->reject($row, $user, $note);
        } catch (HttpExceptionInterface $e) {
            // The gateway's own refusal (no permission, own request, no longer pending, expired), in its words.
            return ['error' => $e->getMessage() !== '' ? $e->getMessage() : 'The decision was refused.'];
        }

        $this->audit->log(action: 'mcp.proposal.decided', entityType: ActionProposal::class, entityId: (string) $after->getKey(), after: [
            'decision' => $decision, 'status' => $after->status, 'token_id' => ConfineMcpTokens::tokenId($user),
        ]);
        $after->load('log');

        return ['decision' => $decision, 'outcome' => $this->outcome($after), 'proposal' => $this->shape($after, $money)];
    }

    private function outcome(ActionProposal $p): string
    {
        return match ($p->status) {
            ActionProposal::EXECUTED => 'Carried out: the platform confirmed the change (see proposal.platform_answer).',
            ActionProposal::FAILED => 'Not carried out: the platform refused it (see proposal.platform_error). Nothing changed on the platform.',
            ActionProposal::BLOCKED => 'Not carried out: a rule stopped it (see proposal.violations). Nothing was sent to the platform.',
            ActionProposal::REJECTED => 'Rejected. Nothing was sent to the platform.',
            default => 'Recorded as '.$p->status.'.',
        };
    }

    /** @return array<string, mixed> */
    private function shape(ActionProposal $p, bool $money): array
    {
        $log = $p->relationLoaded('log') ? $p->log : collect();
        $executed = $log->first(static fn (ActionLog $l): bool => $l->phase === 'executed');
        $failed = $log->first(static fn (ActionLog $l): bool => $l->phase === 'failed');

        return [
            'proposal_id' => (string) $p->getKey(),
            'status' => $p->status,
            'provider' => $p->provider,
            'target_type' => $p->target_type,
            'execution' => ExecutionGate::state($p->provider),
            'target_external_id' => $p->target_external_id,
            'action' => $p->action,
            'daily_budget' => $money ? ($p->payload['daily_budget'] ?? null) : null,
            'lifetime_budget' => $money ? ($p->payload['lifetime_budget'] ?? null) : null,
            'current_daily_budget' => $money ? ($p->evidence['current_daily_budget'] ?? null) : null,
            'currency' => $money ? $p->currency : null,
            'reason' => $p->reason,
            'violations' => $p->violations ?? [],
            'created_at' => $p->created_at?->toIso8601String(),
            'expires_at' => $p->expires_at?->toIso8601String(),
            'decided_at' => $p->decided_at?->toIso8601String(),
            'decision_note' => $p->decision_note,
            'executed_at' => $p->executed_at?->toIso8601String(),
            // What the platform said, never more than the write path kept: the mirrored change and its request id.
            'platform_answer' => $executed !== null ? array_intersect_key((array) $executed->api_response, array_flip(['ok', 'mirror', 'request_id'])) : null,
            'platform_error' => $failed !== null ? mb_substr((string) (((array) $failed->api_response)['error'] ?? ''), 0, 300) : null,
            // AGENTS-VERIFY-001 — what the platform shows afterwards: verified | mismatch | unverifiable, or null while it is still to be read.
            'verification' => $this->verification($log, $money),
            'log' => $log->map(static fn (ActionLog $l): array => ['phase' => $l->phase, 'at' => $l->created_at?->toIso8601String()])->values()->all(),
        ];
    }

    /**
     * @param  Collection<int, ActionLog>  $log
     * @return array{state: string, observed: array<string, mixed>|null, at: string|null}|null
     */
    private function verification($log, bool $money): ?array
    {
        $row = $log->last(static fn (ActionLog $l): bool => in_array($l->phase, ['verified', 'mismatch', 'unverifiable'], true));
        if ($row === null) {
            return null;
        }
        $observed = ((array) $row->api_response)['observed'] ?? null;
        if (is_array($observed) && ! $money) {
            unset($observed['daily_budget'], $observed['lifetime_budget']);
        }

        return ['state' => (string) $row->phase, 'observed' => is_array($observed) ? $observed : null, 'at' => $row->created_at?->toIso8601String()];
    }

    /** @param array<string, mixed> $arguments @return list<string>|null */
    private function planIds(array $arguments): ?array
    {
        $ids = is_array($arguments['proposal_ids'] ?? null) ? array_values(array_unique(array_filter($arguments['proposal_ids'], 'is_string'))) : [];

        return $ids === [] || count($ids) > ChangePlanService::MAX ? null : $ids;
    }

    /** @param array<string, mixed> $arguments @return array<string, mixed> */
    private function previewPlan(Project $project, array $arguments, bool $money): array
    {
        $ids = $this->planIds($arguments);
        if ($ids === null) {
            return ['error' => 'proposal_ids must hold 1 to '.ChangePlanService::MAX.' ids.'];
        }
        $plan = $this->plans->preview($project, $ids);
        if (! $money) {
            // Budgets are withheld for this person: no figure, no budget request inside a plan they cannot read in full.
            foreach ($plan['items'] as $i) {
                if (in_array($i['action'], ['set_daily_budget', 'set_lifetime_budget', 'set_spend_limit', 'create_ad_set'], true)) {
                    return ['error' => 'Budgets are withheld for this person on this project.'];
                }
            }
        }

        return $plan;
    }

    /** @param array<string, mixed> $arguments @return array<string, mixed> */
    private function approvePlan(User $user, Project $project, array $arguments, bool $money): array
    {
        $ids = $this->planIds($arguments);
        $hash = (string) ($arguments['plan_hash'] ?? '');
        if ($ids === null || $hash === '') {
            return ['error' => 'proposal_ids (1 to '.ChangePlanService::MAX.') and plan_hash are required.'];
        }
        $preview = $this->previewPlan($project, ['proposal_ids' => $ids], $money);
        if (isset($preview['error'])) {
            return $preview;
        }
        // One plan at a time per project: a second approval of the same plan, or an overlapping one, waits and then finds it no longer pending.
        $lock = Cache::lock('agents:plan:'.$project->getKey(), 120);
        if (! $lock->get()) {
            return ['error' => 'Another plan is being carried out on this project. Try again in a moment.'];
        }
        try {
            if (! $this->plans->matches($project, $ids, $hash)) {
                return ['error' => 'The plan changed since it was shown (a change was amended, decided, added or removed). Nothing was carried out. Call preview_change_plan again and show the person the new plan.'];
            }
            $results = [];
            foreach ($ids as $id) {
                $results[] = ['proposal_id' => $id] + $this->decide($user, $project, ['proposal_id' => $id, 'decision' => 'approve', 'note' => $arguments['note'] ?? null], $money);
            }
        } finally {
            $lock->release();
        }
        $this->audit->log(action: 'mcp.plan.approved', entityType: Project::class, entityId: (string) $project->getKey(), after: ['plan_hash' => $hash, 'count' => count($ids), 'token_id' => ConfineMcpTokens::tokenId($user)]);

        return ['plan_hash' => $hash, 'results' => $results];
    }
}
