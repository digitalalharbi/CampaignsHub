<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Agents\Models\ActionLog;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentRebalancePlan;
use App\Domains\Agents\Support\ExecutionGate;
use App\Domains\Audit\AuditLogger;
use App\Domains\Campaigns\Management\Write\ReadsBackState;
use App\Domains\Campaigns\Management\Write\WriteAdapterRegistry;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use DomainException;
use Illuminate\Support\Carbon;

/**
 * REBALANCE-011 — carries a stored plan out in the only order that keeps the project's money whole:
 *
 *   1. the cuts, each an ordinary `set_daily_budget` request (the mandate, or a person, decides it; every product rule applies);
 *   2. each executed cut READ BACK from its platform (`ExecutionVerifier`, through the verdict it records in the request's log);
 *   3. only then the raises, no larger in total than the cuts that were verified, each again an ordinary request.
 *
 * A cut that is blocked, fails, is rejected, expires, reads back differently or cannot be read back ends the plan before any raise
 * exists: the project's daily total can only have gone down, never up. A raise that is blocked leaves its money unspent. Nothing
 * here talks to a platform: it asks `ProposalService`, the one road, and reads what the road recorded.
 */
final class RebalanceRunner
{
    /** How long an executed cut may wait for its read-back before the plan stops (the verifier looks again after 2 and 7 minutes). */
    public const VERIFY_WAIT_MINUTES = 20;

    private const BAD = [ActionProposal::BLOCKED, ActionProposal::FAILED, ActionProposal::REJECTED, ActionProposal::EXPIRED];

    public function __construct(
        private readonly RebalancePlanner $planner,
        private readonly ProposalService $proposals,
        private readonly AuditLogger $audit,
        private readonly AgentRebalanceNotices $notices,
        private readonly WriteAdapterRegistry $adapters,
    ) {}

    public function draft(Project $project, ?User $by, int $days = 7, float $shiftPercent = 20.0): AgentRebalancePlan
    {
        $days = max(1, min($days, 30));
        $plan = $this->planner->plan($project, $days, $shiftPercent);

        return AgentRebalancePlan::withoutGlobalScopes()->create([
            'tenant_id' => $project->tenant_id, 'project_id' => $project->getKey(), 'created_by' => $by?->getKey(),
            'status' => ($plan['status'] ?? '') === 'ok' ? AgentRebalancePlan::PLANNED : AgentRebalancePlan::EMPTY,
            'days' => $days, 'shift_percent' => (float) ($plan['shift_percent'] ?? $shiftPercent), 'currency' => $plan['currency'] ?? null,
            'plan_hash' => (string) $plan['plan_hash'], 'freed' => (float) $plan['freed'], 'raised' => 0,
            'plan' => array_intersect_key($plan, array_flip(['cuts', 'raises', 'families', 'skipped', 'window', 'freed', 'raised', 'net_daily_change', 'reason'])),
            'note' => isset($plan['reason']) ? (string) $plan['reason'] : null,
        ]);
    }

    /**
     * Starts the plan the person was shown. Refused when it is not the stored plan, not planned any more, no longer what the numbers say,
     * or another plan of the project is still running.
     */
    public function start(AgentRebalancePlan $plan, ?User $by, string $hash): AgentRebalancePlan
    {
        if ($plan->status !== AgentRebalancePlan::PLANNED) {
            throw new DomainException('This plan is '.$plan->status.'; only a planned one can be started.');
        }
        if (! hash_equals($plan->plan_hash, $hash)) {
            throw new DomainException('The plan changed since you saw it. Ask for a new plan.');
        }
        $project = Project::withoutGlobalScopes()->findOrFail($plan->project_id);
        $fresh = $this->planner->plan($project, $plan->days, $plan->shift_percent);
        if (! hash_equals((string) ($fresh['plan_hash'] ?? ''), $plan->plan_hash)) {
            throw new DomainException('The budgets or the results moved since this plan was made. Ask for a new plan.');
        }
        // REBALANCE-012 — every platform the plan touches must be able to carry a change out AND be read back, BEFORE the first cut:
        // a cut on a platform whose raise cannot follow would only leave a budget lower.
        $blockers = $this->preflight($plan);
        if ($blockers !== []) {
            throw new DomainException('Not ready: '.implode('; ', $blockers).'.');
        }
        $running = AgentRebalancePlan::withoutGlobalScopes()->where('project_id', $plan->project_id)->whereIn('status', AgentRebalancePlan::LIVE)->exists();
        if ($running) {
            throw new DomainException('Another budget move of this project is still running.');
        }

        $data = $plan->plan;
        foreach ($data['cuts'] as $i => $cut) {
            $data['cuts'][$i]['proposal_id'] = (string) $this->ask($project, $by, $plan, $cut)->getKey();
        }
        $plan->forceFill(['status' => AgentRebalancePlan::DECREASING, 'plan' => $data, 'started_at' => Carbon::now()])->save();
        $this->audit->log(action: 'agents.rebalance.started', entityType: AgentRebalancePlan::class, entityId: (string) $plan->getKey(), after: [
            'cuts' => count($data['cuts']), 'raises' => count($data['raises']), 'freed' => $plan->freed,
        ]);

        return $this->advance($plan);
    }

    /**
     * What stops this plan from running safely, said before anything runs: a platform CampaignsHub cannot write to or has not switched
     * on, or one whose changes it cannot read back. Empty = ready.
     *
     * @return list<string>
     */
    public function preflight(AgentRebalancePlan $plan): array
    {
        $providers = array_values(array_unique(array_map(
            static fn (array $i): string => (string) $i['provider'],
            [...(array) ($plan->plan['cuts'] ?? []), ...(array) ($plan->plan['raises'] ?? [])],
        )));
        $out = [];
        foreach ($providers as $provider) {
            $gate = ExecutionGate::state($provider);
            if (! $gate['can_execute']) {
                $out[] = $provider.' is not switched on for execution ('.$gate['state'].')';

                continue;
            }
            if (! $this->adapters->for($provider) instanceof ReadsBackState) {
                $out[] = $provider.' cannot be read back, so a cut could not be verified';
            }
        }

        return $out;
    }

    /** Moves a running plan as far as what has happened allows; never past an unverified cut. */
    public function advance(AgentRebalancePlan $plan): AgentRebalancePlan
    {
        $plan->refresh();
        if ($plan->status === AgentRebalancePlan::DECREASING) {
            return $this->afterCuts($plan);
        }
        if ($plan->status === AgentRebalancePlan::RAISING) {
            return $this->afterRaises($plan);
        }

        return $plan;
    }

    private function afterCuts(AgentRebalancePlan $plan): AgentRebalancePlan
    {
        $data = $plan->plan;
        $rows = $this->proposalsOf($data['cuts']);
        foreach ($rows as $row) {
            if (in_array($row->status, self::BAD, true)) {
                return $this->abort($plan, 'cut_'.$row->status);
            }
        }
        foreach ($rows as $row) {
            if ($row->status !== ActionProposal::EXECUTED) {
                return $plan;   // still waiting for a decision or for the platform
            }
        }
        foreach ($rows as $row) {
            $verdict = ActionLog::withoutGlobalScopes()->where('proposal_id', $row->getKey())
                ->whereIn('phase', [ExecutionVerifier::VERIFIED, ExecutionVerifier::MISMATCH, ExecutionVerifier::UNVERIFIABLE])
                ->latest('created_at')->value('phase');
            if ($verdict === null) {
                if ($row->executed_at !== null && $row->executed_at->lt(Carbon::now()->subMinutes(self::VERIFY_WAIT_MINUTES))) {
                    return $this->abort($plan, 'verification_stalled');
                }

                return $plan;   // the read-back has not answered yet
            }
            if ($verdict !== ExecutionVerifier::VERIFIED) {
                return $this->abort($plan, 'cut_'.$verdict);
            }
        }

        // Every cut is read back from its platform. What may be raised is what those cuts freed, no more.
        $freed = round(array_sum(array_map(static fn (array $c): float => (float) $c['from'] - (float) $c['to'], $data['cuts'])), 2);
        $wanted = array_sum(array_map(static fn (array $r): float => (float) $r['to'] - (float) $r['from'], $data['raises']));
        $factor = $wanted > $freed && $wanted > 0 ? $freed / $wanted : 1.0;
        $project = Project::withoutGlobalScopes()->findOrFail($plan->project_id);
        $by = $plan->created_by === null ? null : User::query()->find($plan->created_by);
        foreach ($data['raises'] as $i => $raise) {
            $add = floor(((float) $raise['to'] - (float) $raise['from']) * $factor * 100) / 100;
            if ($add < 0.01) {
                $data['raises'][$i]['proposal_id'] = null;

                continue;
            }
            $raise['to'] = round((float) $raise['from'] + $add, 2);
            $data['raises'][$i]['to'] = $raise['to'];
            $data['raises'][$i]['proposal_id'] = (string) $this->ask($project, $by, $plan, $raise)->getKey();
        }
        $plan->forceFill(['status' => AgentRebalancePlan::RAISING, 'plan' => $data, 'freed' => $freed])->save();

        return $this->afterRaises($plan);
    }

    private function afterRaises(AgentRebalancePlan $plan): AgentRebalancePlan
    {
        $data = $plan->plan;
        $asked = array_values(array_filter($data['raises'], static fn (array $r): bool => ($r['proposal_id'] ?? null) !== null));
        $rows = $this->proposalsOf($asked);
        foreach ($rows as $row) {
            if (in_array($row->status, ActionProposal::OPEN, true)) {
                return $plan;
            }
        }
        $done = 0.0;
        $all = $rows !== [];
        foreach ($asked as $raise) {
            $row = collect($rows)->first(fn (ActionProposal $p): bool => (string) $p->getKey() === $raise['proposal_id']);
            if ($row?->status === ActionProposal::EXECUTED) {
                $done += (float) $raise['to'] - (float) $raise['from'];
            } else {
                $all = false;
            }
        }
        $plan->forceFill([
            'status' => $all && count($asked) === count($data['raises']) ? AgentRebalancePlan::DONE : AgentRebalancePlan::DONE_PARTIAL,
            'raised' => round($done, 2), 'finished_at' => Carbon::now(),
        ])->save();
        $this->audit->log(action: 'agents.rebalance.finished', entityType: AgentRebalancePlan::class, entityId: (string) $plan->getKey(), after: ['status' => $plan->status, 'freed' => $plan->freed, 'raised' => $plan->raised]);
        if ($plan->status === AgentRebalancePlan::DONE_PARTIAL) {
            $this->notices->partial($plan);
        }

        return $plan;
    }

    private function abort(AgentRebalancePlan $plan, string $reason): AgentRebalancePlan
    {
        // A cut that already ran is not left lowered with nothing raised: a request to put it back is filed (it runs inside the mandate,
        // otherwise it waits for a person), and the workspace owners are told what happened and what was asked.
        $data = $plan->plan;
        $project = Project::withoutGlobalScopes()->find($plan->project_id);
        $by = $plan->created_by === null ? null : User::query()->find($plan->created_by);
        $restored = 0;
        foreach ((array) ($data['cuts'] ?? []) as $i => $cut) {
            $row = isset($cut['proposal_id']) ? ActionProposal::withoutGlobalScopes()->find($cut['proposal_id']) : null;
            // A cut still waiting for a person is withdrawn: approved later it would lower a budget for a move that no longer exists.
            if ($row !== null && in_array($row->status, [ActionProposal::PENDING, ActionProposal::APPROVED], true)) {
                $row->forceFill(['status' => ActionProposal::REJECTED, 'decided_at' => Carbon::now(), 'decision_note' => 'The budget move it belonged to stopped ('.$reason.')'])->save();

                continue;
            }
            if ($project === null || $row === null || $row->status !== ActionProposal::EXECUTED) {
                continue;
            }
            $back = ['phase' => 'restore', 'from' => $cut['to'], 'to' => $cut['from'], 'reason' => 'Put back: the budget move «'.$reason.'» stopped after this cut'] + $cut;
            $data['cuts'][$i]['restore_proposal_id'] = (string) $this->ask($project, $by, $plan, $back)->getKey();
            $restored++;
        }
        $plan->forceFill(['status' => AgentRebalancePlan::ABORTED, 'note' => $reason, 'plan' => $data, 'finished_at' => Carbon::now()])->save();
        $this->audit->log(action: 'agents.rebalance.aborted', entityType: AgentRebalancePlan::class, entityId: (string) $plan->getKey(), after: ['reason' => $reason, 'restore_requests' => $restored]);
        $this->notices->stopped($plan, $reason, $restored);

        return $plan;
    }

    /** @param  array<string, mixed>  $item */
    private function ask(Project $project, ?User $by, AgentRebalancePlan $plan, array $item): ActionProposal
    {
        return $this->proposals->propose($project, 'rebalance', $by, [
            'provider' => (string) $item['provider'], 'external_account_id' => (string) $item['external_account_id'],
            'target_type' => 'campaign', 'target_external_id' => (string) $item['target_external_id'],
            'action' => 'set_daily_budget', 'payload' => ['daily_budget' => (float) $item['to']],
            'reason' => (string) $item['reason'],
            'evidence' => ['rebalance_plan' => (string) $plan->getKey(), 'phase' => (string) $item['phase'], 'family' => (string) $item['family'], 'from' => (float) $item['from']],
            'allow_auto' => true,
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $items
     * @return list<ActionProposal>
     */
    private function proposalsOf(array $items): array
    {
        $ids = array_values(array_filter(array_map(static fn (array $i): ?string => isset($i['proposal_id']) ? (string) $i['proposal_id'] : null, $items)));

        return $ids === [] ? [] : ActionProposal::withoutGlobalScopes()->whereIn('id', $ids)->get()->all();
    }
}
