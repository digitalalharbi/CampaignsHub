<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Jobs\VerifyExecutedProposalJob;
use App\Domains\Agents\Models\ActionLog;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentExecutionMandate;
use App\Domains\Agents\Support\ProposalAction;
use App\Domains\Agents\Support\ProposalRules;
use App\Domains\Agents\Support\RestorePlanner;
use App\Domains\Audit\AuditLogger;
use App\Domains\Projects\Access\ProjectAbilities;
use App\Domains\Projects\Access\ProjectCapability;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * AGENTS-APPROVAL-GATEWAY-001 — the only door to an advertising change.
 *
 * An agent (or a person) PROPOSES. A person with the right permission APPROVES or REJECTS. Only an
 * approved proposal reaches an executor, and only after every rule has been re-read against the world as
 * it is now. No code path in this product writes to an ad platform from anywhere else, and none is added
 * by a model's output: the vocabulary is closed (`ProposalAction`), the arguments are validated here, and
 * what a model «decides» outside them becomes a stored, blocked proposal.
 */
final class ProposalService
{
    public function __construct(
        private readonly ProposalRules $rules,
        private readonly AuditLogger $audit,
        private readonly ProjectAbilities $abilities,
    ) {}

    /**
     * Record a request. A duplicate of an open one is that same request, returned as it is; a request
     * that breaks a rule is stored `blocked` with its reasons so the attempt is visible, never queued.
     *
     * @param  array<string, mixed>  $input  provider, external_account_id, target_type, target_external_id, action, payload, reason, evidence
     */
    /**
     * RESTORE-005 — a request that puts back what an executed change replaced. It is an ordinary proposal: validated, waiting for
     * a person's approval, executed through the one write path and read back. Nothing is restored on its own.
     *
     * @return array{ok: true, proposal: ActionProposal}|array{ok: false, reason: string}
     */
    public function restore(Project $project, ActionProposal $executed, ?User $by): array
    {
        if ((string) $executed->project_id !== (string) $project->getKey()) {
            return ['ok' => false, 'reason' => 'not_found'];
        }
        $log = ActionLog::withoutGlobalScopes()->where('proposal_id', $executed->getKey())->where('phase', 'executed')->latest()->first();
        $before = is_array($log?->api_request['before'] ?? null) ? $log->api_request['before'] : null;
        $plan = RestorePlanner::inverse($executed, $before);
        if (! $plan['ok']) {
            return ['ok' => false, 'reason' => $plan['reason']];
        }

        $proposal = $this->propose($project, 'restore', $by, [
            'provider' => $executed->provider,
            'external_account_id' => $executed->external_account_id,
            'target_type' => $executed->target_type,
            'target_external_id' => $executed->target_external_id,
            'action' => $plan['action'],
            'payload' => $plan['payload'],
            'reason' => 'Restore: put back what change '.substr((string) $executed->getKey(), 0, 8).' replaced.',
            'evidence' => ['restores' => (string) $executed->getKey(), 'conversation_user_id' => $by?->getKey()],
            'allow_auto' => false,
        ]);

        return ['ok' => true, 'proposal' => $proposal];
    }

    public function propose(Project $project, string $agentKey, ?User $by, array $input): ActionProposal
    {
        $payload = $this->cleanPayload((array) ($input['payload'] ?? []));
        $key = $this->idempotencyKey($project, $input, $payload);

        $existing = ActionProposal::withoutGlobalScopes()
            ->where('tenant_id', $project->tenant_id)
            ->where('idempotency_key', $key)
            ->whereIn('status', ActionProposal::OPEN)
            ->first();

        if ($existing !== null) {
            return $existing;
        }

        $proposal = new ActionProposal;
        $proposal->forceFill([
            'tenant_id' => $project->tenant_id,
            'project_id' => $project->getKey(),
            'client_workspace_id' => $project->client_workspace_id,
            'agent_key' => $agentKey,
            'provider' => (string) ($input['provider'] ?? ''),
            'external_account_id' => (string) ($input['external_account_id'] ?? ''),
            'target_type' => (string) ($input['target_type'] ?? ''),
            'target_external_id' => (string) ($input['target_external_id'] ?? ''),
            'action' => (string) ($input['action'] ?? ''),
            'payload' => $payload === [] ? null : $payload,
            'currency' => $this->currencyOf($project, (string) ($input['external_account_id'] ?? '')),
            'reason' => (string) ($input['reason'] ?? ''),
            'evidence' => isset($input['evidence']) && is_array($input['evidence']) ? $input['evidence'] : null,
            'status' => ActionProposal::PENDING,
            'idempotency_key' => $key,
            'requested_by' => $by?->getKey(),
            'expires_at' => Carbon::now()->addHours((int) config('agents.proposal_ttl_hours', 72)),
        ])->save();

        $violations = $this->rules->violations($proposal);

        if ($violations !== []) {
            $proposal->forceFill(['status' => ActionProposal::BLOCKED, 'violations' => $violations])->save();
            $this->record($proposal, 'blocked', $by, note: implode(', ', $violations));
        } else {
            $this->record($proposal, 'proposed', $by, note: $proposal->reason);
            $this->supersedeOlder($proposal);
            if ($proposal->action === 'set_daily_budget') {
                // What the budget was when asked, kept so the ladder can tell a decrease from a raise later.
                $proposal->forceFill(['evidence' => [...(array) $proposal->evidence, 'current_daily_budget' => $this->rules->currentDailyBudget($proposal)]])->save();
            }
        }

        $this->audit->log(
            action: 'agents.proposal.'.($violations === [] ? 'created' : 'blocked'),
            entityType: ActionProposal::class,
            entityId: (string) $proposal->getKey(),
            after: ['agent' => $agentKey, 'action' => $proposal->action, 'status' => $proposal->status],
        );

        // MANDATE-009 — a project's owner may have authorised this kind of change in advance; inside that mandate no one presses «approve».
        if ($proposal->status === ActionProposal::PENDING && ($input['allow_auto'] ?? true) === true) {
            $mandated = $this->runUnderMandate($proposal);
            if ($mandated->status !== ActionProposal::PENDING) {
                return $mandated;
            }
        }

        // AUTO-RULES-001 — a rule in «recommend» mode asks for a person whatever the ladder allows.
        if ($proposal->status === ActionProposal::PENDING && $by === null && ($input['allow_auto'] ?? true) === true) {
            // RULES-DIRECT-001 — a rule its owner set to «auto» is that owner's standing decision for the classes that only reduce spend.
            if (isset($input['direct_by']) && $input['direct_by'] !== '') {
                $direct = $this->runDirect($proposal, $input['direct_by']);
                if ($direct->status !== ActionProposal::PENDING) {
                    return $direct;
                }
            }

            return $this->runIfGranted($proposal);
        }

        return $proposal;
    }

    /**
     * MANDATE-009 — carry out a proposal that falls inside the project's active execution mandate, in the name of the person who
     * granted it. The granter must still hold every permission an approval needs (so a demoted owner's mandate does nothing), the
     * mandate's action list, platforms and daily count apply, and every rule in `ProposalRules` is read again by `approve()`. Nothing
     * here widens what a change may do; it only stands in for the person who would approve it. Anything outside it waits for a person.
     */
    private function runUnderMandate(ActionProposal $proposal): ActionProposal
    {
        $mandate = AgentExecutionMandate::activeFor((string) $proposal->project_id);
        if ($mandate === null || ! $mandate->covers((string) $proposal->action, (string) $proposal->provider)) {
            return $proposal;
        }
        if ($mandate->usedToday() >= $mandate->max_ops_per_day) {
            $this->record($proposal, 'mandate_cap_reached', null, note: 'max_ops_per_day');

            return $proposal;
        }
        $owner = User::query()->find($mandate->granted_by);
        if ($owner === null) {
            return $proposal;
        }

        try {
            return $this->approve($proposal, $owner, 'auto: mandate '.$mandate->getKey(), mandated: true);
        } catch (HttpException) {
            // The granter no longer holds a permission, or the proposal moved on: it waits for a person.
            return $proposal->fresh() ?? $proposal;
        }
    }

    /**
     * RULES-DIRECT-001 — the person who saved a rule in «auto» mode decided, in advance, that its pauses and budget cuts go ahead.
     * Only the two classes that reduce spend run this way; a resume or a raise always waits for a person. The approval is made in
     * that person's name, so they must still hold the permissions an approval needs, and every gateway rule still applies.
     */
    private function runDirect(ActionProposal $proposal, int|string $userId): ActionProposal
    {
        if (app(TrustLadder::class)->classOf($proposal) === null) {
            return $proposal;
        }
        $owner = User::query()->find($userId);
        if ($owner === null) {
            return $proposal;
        }

        try {
            return $this->approve($proposal, $owner, 'auto: rule set to execute directly');
        } catch (HttpException) {
            return $proposal->fresh() ?? $proposal;
        }
    }

    /**
     * AGENTS-AUTONOMY-001 — an AGENT's proposal in a class an owner granted, on a project whose record is
     * still eligible, is approved in that owner's name with a note saying so; everything else waits. The
     * owner must still hold the permissions an approval needs at that moment.
     */
    private function runIfGranted(ActionProposal $proposal): ActionProposal
    {
        $ladder = app(TrustLadder::class);
        $class = $ladder->classOf($proposal);
        $project = Project::withoutGlobalScopes()->find($proposal->project_id);
        if ($class === null || $project === null) {
            return $proposal;
        }

        $grant = $ladder->activeGrant($project, $class);
        $owner = $grant !== null ? User::query()->find($grant->granted_by) : null;
        if ($grant === null || $owner === null || ! $ladder->measure($project, $class)['eligible']) {
            return $proposal;
        }

        try {
            return $this->approve($proposal, $owner, 'auto: trust ladder');
        } catch (HttpException) {
            // The owner no longer holds the permission, or the proposal moved on: it waits for a person.
            return $proposal->fresh() ?? $proposal;
        }
    }

    /**
     * Approve and carry out. The returned proposal says what happened: `executed`, `failed`, or `blocked`
     * (a rule no longer holds, or no executor is enabled for this provider).
     */
    public function approve(ActionProposal $proposal, User $by, ?string $note = null, bool $mandated = false): ActionProposal
    {
        $this->authorise($proposal, $by, false, $mandated);

        // Expiry is recorded OUTSIDE the transaction below: an exception inside it would roll the record back.
        $this->expireIfStale($proposal, $by);

        // BUDGET-GUARD-001 — two budget changes of one project are carried out one after the other, so each is judged against what the
        // other already changed; otherwise two raises approved together would each fit the headroom and together pass it.
        $serialise = in_array($proposal->action, ['set_daily_budget', 'set_lifetime_budget', 'set_spend_limit'], true);

        return $this->serially($serialise ? (string) $proposal->project_id : null, fn (): ActionProposal => DB::transaction(function () use ($proposal, $by, $note): ActionProposal {
            // Locked, so two approvers cannot both carry the same proposal out.
            $row = ActionProposal::withoutGlobalScopes()->whereKey($proposal->getKey())->lockForUpdate()->firstOrFail();

            if ($row->status !== ActionProposal::PENDING) {
                throw new HttpException(409, 'This proposal is no longer waiting for a decision.');
            }

            // The decision is recorded before anything is attempted, so it survives whatever follows.
            $row->forceFill(['status' => ActionProposal::APPROVED, 'decided_by' => $by->getKey(), 'decided_at' => Carbon::now(), 'decision_note' => $note])->save();
            $this->record($row, 'approved', $by, note: $note);

            // The world may have moved since the proposal was written.
            $violations = $this->rules->violations($row);
            if ($violations !== []) {
                return $this->block($row, $by, $violations);
            }

            $executor = $this->executorFor($row);
            if ($executor === null) {
                return $this->block($row, $by, ['execution_not_enabled_for_provider']);
            }

            $row->forceFill(['status' => ActionProposal::EXECUTING])->save();
            $this->record($row, 'executing', $by);

            try {
                $result = $executor->execute($row);
            } catch (Throwable $e) {
                $row->forceFill(['status' => ActionProposal::FAILED])->save();
                $this->record($row, 'failed', $by, response: ['error' => mb_substr($e->getMessage(), 0, 500)]);

                return $row;
            }

            $row->forceFill(['status' => ActionProposal::EXECUTED, 'executed_at' => Carbon::now()])->save();
            $this->record($row, 'executed', $by, $result['request'] ?? null, $result['response'] ?? null);
            $this->audit->log(action: 'agents.proposal.executed', entityType: ActionProposal::class, entityId: (string) $row->getKey(), after: ['action' => $row->action]);
            // AGENTS-VERIFY-001 — read the platform back; after the commit, so a free worker never looks before the row is saved.
            VerifyExecutedProposalJob::dispatch((string) $row->getKey())->delay(now()->addMinutes(2))->afterCommit();

            return $row;
        }));
    }

    /** @param  callable(): ActionProposal  $run */
    private function serially(?string $projectId, callable $run): ActionProposal
    {
        if ($projectId === null) {
            return $run();
        }

        try {
            return Cache::lock('agents:budget-guard:'.$projectId, 120)->block(20, $run);
        } catch (LockTimeoutException) {
            throw new HttpException(409, 'Another budget change on this project is being carried out; try again in a moment.');
        }
    }

    /**
     * PROPOSAL-LIFECYCLE-001 — a request nobody decided inside its window is closed, not left pending for ever.
     *
     * Production 2026-12-08: 54 requests stood pending, some days past `expires_at`, because the only place that ever read the
     * expiry was the moment somebody pressed «موافقة». Nothing is deleted and nothing is executed: the row keeps its history and
     * gains one `expired` log line. A request already approved, executing or decided is never touched.
     */
    public function expireStale(?Carbon $now = null): int
    {
        $now ??= Carbon::now();
        $closed = 0;

        ActionProposal::withoutGlobalScopes()
            ->where('status', ActionProposal::PENDING)
            ->whereNotNull('expires_at')
            ->where('expires_at', '<=', $now)
            ->chunkById(200, function ($rows) use (&$closed): void {
                foreach ($rows as $row) {
                    DB::transaction(function () use ($row, &$closed): void {
                        $fresh = ActionProposal::withoutGlobalScopes()->lockForUpdate()->find($row->getKey());
                        if ($fresh === null || $fresh->status !== ActionProposal::PENDING) {
                            return;
                        }
                        $fresh->forceFill(['status' => ActionProposal::EXPIRED])->save();
                        $this->record($fresh, 'expired', null, note: 'Not decided within its window.');
                        $closed++;
                    });
                }
            });

        return $closed;
    }

    /**
     * PROPOSAL-LIFECYCLE-001 — the newest automatic request for an object and an action is the current one.
     *
     * A rule that fires again with a new figure used to leave the earlier request pending beside it (the figure is part of the
     * request's key), so one object collected a request a day. Only automatic requests (nobody's name on them) are replaced, only
     * while still pending, and only by a request that passed the rules; a person's own request is never replaced by a machine's.
     */
    private function supersedeOlder(ActionProposal $new): void
    {
        if ($new->requested_by !== null) {
            return;
        }

        $older = ActionProposal::withoutGlobalScopes()
            ->where('tenant_id', $new->tenant_id)
            ->where('project_id', $new->project_id)
            ->where('provider', $new->provider)
            ->where('external_account_id', $new->external_account_id)
            ->where('target_type', $new->target_type)
            ->where('target_external_id', $new->target_external_id)
            ->where('action', $new->action)
            ->where('status', ActionProposal::PENDING)
            ->whereNull('requested_by')
            ->where('id', '!=', $new->getKey())
            ->get();

        foreach ($older as $row) {
            $row->forceFill(['status' => ActionProposal::EXPIRED])->save();
            $this->record($row, 'expired', null, note: 'Replaced by a newer request for the same object: '.$new->getKey());
        }
    }

    private function expireIfStale(ActionProposal $proposal, User $by): void
    {
        $fresh = ActionProposal::withoutGlobalScopes()->find($proposal->getKey());

        if ($fresh !== null && $fresh->status === ActionProposal::PENDING && $fresh->expires_at !== null && $fresh->expires_at->isPast()) {
            $fresh->forceFill(['status' => ActionProposal::EXPIRED])->save();
            $this->record($fresh, 'expired', $by);

            throw new HttpException(409, 'This proposal expired before it was approved.');
        }
    }

    /**
     * AGENTS-ASSISTANT-001 — a person edits the AMOUNT of a pending daily-budget proposal before deciding it («تعديل» on the card).
     *
     * Only a pending `set_daily_budget` changes, only its amount, only by someone who could approve it; every rule is read again on
     * the new amount (a breach blocks it, visibly). Nothing is executed: the edited proposal still waits for an approval, and the log
     * keeps the amount before and after and who changed it.
     */
    public function amend(ActionProposal $proposal, User $by, float $dailyBudget, ?string $note = null): ActionProposal
    {
        $this->authorise($proposal, $by);

        return DB::transaction(function () use ($proposal, $by, $dailyBudget, $note): ActionProposal {
            $row = ActionProposal::withoutGlobalScopes()->whereKey($proposal->getKey())->lockForUpdate()->firstOrFail();
            if ($row->status !== ActionProposal::PENDING) {
                throw new HttpException(409, 'This proposal is no longer waiting for a decision.');
            }
            if ($row->action !== ProposalAction::SetDailyBudget->value) {
                throw new HttpException(422, 'Only a daily budget amount can be edited.');
            }
            $before = $row->payload['daily_budget'] ?? null;
            $payload = $this->cleanPayload(['daily_budget' => $dailyBudget]);
            $row->forceFill([
                'payload' => $payload,
                'evidence' => [...(array) $row->evidence, 'amended_by' => $by->getKey(), 'amended_from' => $before],
            ])->save();
            $this->record($row, 'amended', $by, note: trim(sprintf('daily_budget %s -> %s %s', (string) $before, (string) $payload['daily_budget'], (string) $note)));

            $violations = $this->rules->violations($row);
            if ($violations !== []) {
                return $this->block($row, $by, $violations);
            }
            $this->audit->log(action: 'agents.proposal.amended', entityType: ActionProposal::class, entityId: (string) $row->getKey(), before: ['daily_budget' => $before], after: ['daily_budget' => $payload['daily_budget']]);

            return $row;
        });
    }

    public function reject(ActionProposal $proposal, User $by, ?string $note = null): ActionProposal
    {
        $this->authorise($proposal, $by, forReject: true);

        if ($proposal->status !== ActionProposal::PENDING) {
            throw new HttpException(409, 'This proposal is no longer waiting for a decision.');
        }

        $proposal->forceFill(['status' => ActionProposal::REJECTED, 'decided_by' => $by->getKey(), 'decided_at' => Carbon::now(), 'decision_note' => $note])->save();
        $this->record($proposal, 'rejected', $by, note: $note);
        $this->audit->log(action: 'agents.proposal.rejected', entityType: ActionProposal::class, entityId: (string) $proposal->getKey());

        return $proposal;
    }

    /**
     * Who may decide. Two things must both be true — the person can manage this project's campaigns, and
     * holds the tenant permission for THIS kind of change — and nobody approves their own request.
     */
    private function authorise(ActionProposal $proposal, User $by, bool $forReject = false, bool $mandated = false): void
    {
        if (! $this->abilities->allows($by, (string) $proposal->project_id, ProjectCapability::CAMPAIGNS_MANAGE)) {
            throw new HttpException(403, 'You cannot decide proposals for this project.');
        }

        if (! $forReject) {
            $action = ProposalAction::tryFrom($proposal->action);

            if ($action === null || ! $by->hasPermission($action->permission())) {
                throw new HttpException(403, 'You do not hold the permission this change needs.');
            }

            // Raising spend is also a budget decision.
            if (in_array($action, [ProposalAction::SetDailyBudget, ProposalAction::SetLifetimeBudget, ProposalAction::SetSpendLimit], true)
                && ! $this->abilities->allows($by, (string) $proposal->project_id, ProjectCapability::BUDGET_MANAGE)) {
                throw new HttpException(403, 'You cannot change this project’s budget.');
            }

            // Four eyes: a request is not approved by whoever made it — except under that person's own mandate, which IS their earlier, recorded approval.
            if (! $mandated && $proposal->requested_by !== null && (int) $proposal->requested_by === (int) $by->getKey()) {
                throw new HttpException(403, 'A change must be approved by someone other than the person who asked for it.');
            }
        }
    }

    /** @param  list<string>  $violations */
    private function block(ActionProposal $row, User $by, array $violations): ActionProposal
    {
        $row->forceFill(['status' => ActionProposal::BLOCKED, 'violations' => $violations])->save();
        $this->record($row, 'blocked', $by, note: implode(', ', $violations));

        return $row;
    }

    private function executorFor(ActionProposal $proposal): ?ProposalExecutor
    {
        foreach ((array) config('agents.executors', []) as $class) {
            $executor = app($class);

            if ($executor instanceof ProposalExecutor && $executor->supports($proposal)) {
                return $executor;
            }
        }

        return null;
    }

    /**
     * @param  array<string, mixed>|null  $request
     * @param  array<string, mixed>|null  $response
     */
    private function record(ActionProposal $p, string $phase, ?User $by, ?array $request = null, ?array $response = null, ?string $note = null): void
    {
        ActionLog::withoutGlobalScopes()->create([
            'tenant_id' => $p->tenant_id, 'proposal_id' => $p->getKey(), 'phase' => $phase,
            'actor_id' => $by?->getKey(), 'api_request' => $request, 'api_response' => $response, 'note' => $note,
        ]);
    }

    /** «1,000.50», «١٢٠٠» and «500 SAR» read as the number they say; anything else comes back unchanged to be refused. */
    private function plainNumber(string $value): string
    {
        $v = strtr(trim($value), ['٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4', '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9', '٫' => '.', '٬' => ',']);
        $v = str_replace([',', ' '], '', $v);
        $v = preg_replace('/^[A-Za-z$﷼]{1,4}|[A-Za-z$﷼]{1,4}$/u', '', $v) ?? $v;

        return is_numeric($v) ? $v : $value;
    }

    /**
     * Keep only scalar, expected keys: a model's free-form extras never reach a rule or an executor.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    private function cleanPayload(array $payload): array
    {
        $out = [];
        // SPEND-LIMIT-META-001 follow-up — a client that names the platform's own field (`spend_cap`) or sends «1,000» or Arabic-Indic
        // digits asked for the same thing; it must not read as «no amount» (`budget_invalid`). A value that is still not a number stays
        // refused by `ProposalRules`.
        if (! isset($payload['spend_limit']) && isset($payload['spend_cap'])) {
            $payload['spend_limit'] = $payload['spend_cap'];
        }
        foreach (['daily_budget', 'lifetime_budget', 'spend_limit'] as $money) {
            if (isset($payload[$money]) && is_string($payload[$money])) {
                $payload[$money] = $this->plainNumber($payload[$money]);
            }
        }
        if (isset($payload['daily_budget']) && is_numeric($payload['daily_budget'])) {
            $out['daily_budget'] = round((float) $payload['daily_budget'], 4);
        }
        // LIFETIME-CAP-008 — the platform's lifetime cap, kept as a number; a wrong one is judged (and refused) by `ProposalRules`.
        if (isset($payload['spend_limit']) && is_numeric($payload['spend_limit'])) {
            $out['spend_limit'] = round((float) $payload['spend_limit'], 4);
        }
        if (isset($payload['lifetime_budget']) && is_numeric($payload['lifetime_budget'])) {
            $out['lifetime_budget'] = round((float) $payload['lifetime_budget'], 4);
        }

        // ACTIONS-002 (rename, bid strategy, schedule) — kept as given (trimmed), judged by `ProposalRules`: a value that is wrong is refused there with its code,
        // never silently dropped here, so a request that asks for a rename to nothing cannot turn into a proposal that asks for nothing.
        foreach (['name', 'strategy', 'starts_at', 'ends_at'] as $key) {
            if (isset($payload[$key]) && is_string($payload[$key])) {
                $out[$key] = trim($payload[$key]);
            }
        }
        if (isset($payload['countries']) && is_array($payload['countries'])) {
            $out['countries'] = array_values(array_unique(array_map(static fn ($c): string => strtoupper(trim((string) $c)), $payload['countries'])));
        }
        if (isset($payload['platforms']) && is_array($payload['platforms'])) {
            $out['platforms'] = array_values(array_unique(array_map(static fn ($c): string => strtolower(trim((string) $c)), $payload['platforms'])));
        }
        foreach (['genders', 'mode', 'creative_external_id', 'optimization_goal', 'page_id'] as $key) {
            if (isset($payload[$key]) && is_string($payload[$key])) {
                $out[$key] = trim($payload[$key]);
            }
        }
        foreach (['age_min', 'age_max'] as $key) {
            if (isset($payload[$key]) && is_numeric($payload[$key])) {
                $out[$key] = (int) $payload[$key];
            }
        }
        if (array_key_exists('bid_amount', $payload) && $payload['bid_amount'] !== null) {
            $out['bid_amount'] = is_numeric($payload['bid_amount']) ? round((float) $payload['bid_amount'], 4) : (string) $payload['bid_amount'];
        }

        return $out;
    }

    /**
     * One request, one key: the same change to the same object by the same amount while it is still
     * open is the same proposal, so a routine that fires twice asks once.
     *
     * @param  array<string, mixed>  $input
     * @param  array<string, mixed>  $payload
     */
    private function idempotencyKey(Project $project, array $input, array $payload): string
    {
        ksort($payload);

        return hash('sha256', implode('|', [
            $project->tenant_id, $project->getKey(), $input['provider'] ?? '', $input['external_account_id'] ?? '',
            $input['target_type'] ?? '', $input['target_external_id'] ?? '', $input['action'] ?? '', json_encode($payload),
        ]));
    }

    /**
     * The currency of an account — only one this project actually holds (same tenant, actively bound).
     *
     * Read by id alone this answered for ANY account in the database and the proposal returned it, so a caller who knew a foreign
     * account's id learned that it exists and what it is denominated in. The rules block such a proposal afterwards; the read must not
     * have happened first.
     */
    private function currencyOf(Project $project, string $accountId): ?string
    {
        if ($accountId === '' || ! Str::isUuid($accountId)) {
            return null;
        }

        $currency = DB::table('external_accounts')
            ->where('id', $accountId)
            ->where('tenant_id', $project->tenant_id)
            ->whereExists(fn ($b) => $b->selectRaw('1')->from('project_integration_bindings as pib')
                ->whereColumn('pib.external_account_id', 'external_accounts.id')
                ->where('pib.project_id', $project->getKey())
                ->where('pib.is_active', true))
            ->value('currency');

        return is_string($currency) && $currency !== '' ? $currency : null;
    }
}
