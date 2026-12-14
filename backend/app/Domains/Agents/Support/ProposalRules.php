<?php

declare(strict_types=1);

namespace App\Domains\Agents\Support;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentExecutionMandate;
use App\Domains\Agents\Services\BudgetGuard;
use App\Domains\Agents\Services\SpendCaps;
use App\Domains\Campaigns\Management\Eligibility\DeliveryEligibility;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Projects\Models\Project;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Every rule a proposal must satisfy, as codes.
 *
 * Run twice: when the proposal is written (a failing one is stored `blocked`, visible, never queued for
 * approval) and again, against fresh state, at the moment of approval — because the world moves between
 * the two (the account may have been unbound, the budget changed by hand).
 *
 * Codes rather than sentences: the screen words them in the reader's language, and a test asserts the
 * rule that fired.
 */
final class ProposalRules
{
    /** The longest name any of the platforms accepts for a campaign, ad set or ad. */
    private const NAME_MAX = 200;

    public function __construct(private readonly AccountAssignment $assignment) {}

    /**
     * @return list<string> the codes of every rule broken; empty means the proposal may stand
     */
    public function violations(ActionProposal $p): array
    {
        $out = [];

        $action = ProposalAction::tryFrom($p->action);
        if ($action === null) {
            // Not in the vocabulary: nothing else can be judged, and nothing may run.
            return ['action_not_allowed'];
        }

        if (! in_array($p->target_type, ['campaign', 'ad_set', 'ad'], true)) {
            $out[] = 'target_type_unknown';
        }

        $account = Str::isUuid((string) $p->external_account_id) ? ExternalAccount::withoutGlobalScopes()->find($p->external_account_id) : null;
        $project = Project::withoutGlobalScopes()->find($p->project_id);

        if ($account === null || $project === null
            || (string) $account->tenant_id !== (string) $p->tenant_id
            || (string) $project->tenant_id !== (string) $p->tenant_id) {
            return [...$out, 'account_not_in_tenant'];
        }

        if ($account->provider !== $p->provider) {
            $out[] = 'provider_mismatch';
        }

        // The account must be ACTIVELY bound to THIS project — the same fence every report applies.
        if ($this->assignment->projectIdFor($account) !== (string) $p->project_id || ! $this->assignment->isActivelyAssigned($account)) {
            $out[] = 'account_not_bound_to_project';
        }

        if ($action === ProposalAction::SetDailyBudget) {
            array_push($out, ...$this->budgetViolations($p, $account, $project));
        }

        if ($action === ProposalAction::SetLifetimeBudget) {
            array_push($out, ...$this->lifetimeViolations($p, $account, $project));
        }

        // BUDGET-GUARD-001 — a stopped campaign is not started again into a budget that has nothing left.
        if ($action === ProposalAction::Resume && app(BudgetGuard::class)->blocksResume($project)) {
            $out[] = 'budget_exhausted';
        }

        // BUDGET-GUARD-002 — the proactive stop is only carried out while its reason still holds, read again here, at approval, from fresh
        // state: the budget still cannot cover another day and the campaign still delivers today. A request that no longer holds is blocked.
        if ($action === ProposalAction::Pause && (string) $p->agent_key === 'budget_guard'
            && ! app(BudgetGuard::class)->confirmsPause($project, (string) $p->target_type, (string) $p->target_external_id)) {
            $out[] = 'budget_guard_condition_cleared';
        }

        if ($action === ProposalAction::SetSpendLimit) {
            array_push($out, ...$this->spendLimitViolations($p, $account));
        }

        // DELIVERY-ELIGIBILITY-001 — one answer, in the one place every surface asks: a resume or a daily raise that could never
        // deliver (a date that has passed, a cap that is used up) is refused here, with the code that says why. Nothing here extends
        // a date or raises a cap — those stay proposals of their own.
        array_push($out, ...$this->eligibilityViolations($action, $p));

        array_push($out, ...$this->payloadViolations($action, $p));

        return array_values(array_unique($out));
    }

    /**
     * @return list<string>
     */
    private function eligibilityViolations(ProposalAction $action, ActionProposal $p): array
    {
        if (! in_array($action, [ProposalAction::Resume, ProposalAction::SetDailyBudget], true)) {
            return [];
        }

        $eligibility = app(DeliveryEligibility::class);
        $campaignId = $eligibility->campaignIdOf((string) $p->project_id, (string) $p->external_account_id, (string) $p->target_type, (string) $p->target_external_id);
        $answer = $campaignId === null ? null : $eligibility->forCampaign($campaignId);
        // A mirror that has not been read recently proves nothing: it is a warning on the answer, never a reason to refuse.
        if ($answer === null || (bool) ($answer['evidence']['stale'] ?? true)) {
            return [];
        }

        $codes = DeliveryEligibility::hardBlockers($answer);
        if ($p->target_type !== 'campaign') {
            // An ad set or an ad is judged on what is above it; whether its siblings exist is not its resume's to fix or break.
            $codes = array_values(array_diff($codes, ['no_deliverable_ad_set']));
        }
        $prefix = $action === ProposalAction::Resume ? 'resume_blocked_by_' : 'raise_blocked_by_';

        return array_map(static fn (string $c): string => $prefix.$c, $codes);
    }

    /**
     * MCP-ACTIONS-002 — the shape of each new action's payload, judged before anything reaches a platform. Whether THIS platform
     * offers the action at THIS level is the write path's to say (`provider_unsupported`, with its own words) and `ExecutionGate`
     * shows it before approval; what is checked here is only what no platform could accept.
     *
     * @return list<string>
     */
    private function payloadViolations(ProposalAction $action, ActionProposal $p): array
    {
        $payload = (array) $p->payload;

        switch ($action) {
            case ProposalAction::Rename:
                $name = $payload['name'] ?? null;

                return is_string($name) && trim($name) !== '' && mb_strlen($name) <= self::NAME_MAX ? [] : ['name_invalid'];

            case ProposalAction::SetBidStrategy:
                $out = [];
                if ($p->target_type === 'ad') {
                    $out[] = 'action_target_not_supported';
                }
                $strategy = $payload['strategy'] ?? null;
                if (! is_string($strategy) || $strategy === '' || preg_match('/^[A-Za-z0-9_\-]{1,60}$/', $strategy) !== 1) {
                    $out[] = 'strategy_invalid';
                }
                if (array_key_exists('bid_amount', $payload) && (! is_numeric($payload['bid_amount']) || (float) $payload['bid_amount'] <= 0)) {
                    $out[] = 'bid_amount_invalid';
                }

                return $out;

            case ProposalAction::SetSchedule:
                $out = [];
                if ($p->target_type === 'ad') {
                    $out[] = 'action_target_not_supported';
                }
                $starts = $this->moment($payload['starts_at'] ?? null);
                $ends = $this->moment($payload['ends_at'] ?? null);
                $given = isset($payload['starts_at']) || isset($payload['ends_at']);
                if (! $given
                    || (isset($payload['starts_at']) && $starts === null)
                    || (isset($payload['ends_at']) && $ends === null)
                    || ($starts !== null && $ends !== null && $ends->lessThanOrEqualTo($starts))
                    || ($ends !== null && $ends->isPast())) {
                    $out[] = 'schedule_invalid';
                }

                return $out;

            case ProposalAction::SetTargeting:
                $out = $p->target_type === 'ad_set' ? [] : ['action_target_not_supported'];
                $countries = $payload['countries'] ?? null;
                if (! is_array($countries) || $countries === [] || count($countries) > 50 || array_filter($countries, static fn ($c): bool => ! is_string($c) || preg_match('/^[A-Z]{2}$/', $c) !== 1) !== []) {
                    $out[] = 'countries_invalid';
                }
                $min = $payload['age_min'] ?? 18;
                $max = $payload['age_max'] ?? 65;
                if (! is_int($min) || ! is_int($max) || $min < 13 || $max > 65 || $min > $max) {
                    $out[] = 'age_invalid';
                }
                if (isset($payload['genders']) && ! in_array($payload['genders'], ['all', 'male', 'female'], true)) {
                    $out[] = 'genders_invalid';
                }

                return $out;

            case ProposalAction::SetPlacements:
                $out = $p->target_type === 'ad_set' ? [] : ['action_target_not_supported'];
                $mode = $payload['mode'] ?? 'automatic';
                $platforms = $payload['platforms'] ?? [];
                if (! in_array($mode, ['automatic', 'custom'], true)
                    || ($mode === 'custom' && (! is_array($platforms) || $platforms === [] || array_filter($platforms, static fn ($v): bool => ! is_string($v) || preg_match('/^[a-z_]{2,40}$/', $v) !== 1) !== []))) {
                    $out[] = 'placements_invalid';
                }

                return $out;

            case ProposalAction::SetCreative:
                $out = $p->target_type === 'ad' ? [] : ['action_target_not_supported'];
                $id = $payload['creative_external_id'] ?? null;
                if (! is_string($id) || $id === '' || preg_match('/^[A-Za-z0-9_\-:.]{1,120}$/', $id) !== 1) {
                    $out[] = 'creative_invalid';
                }

                return $out;

            case ProposalAction::CreateAdSet:
                $out = $p->target_type === 'campaign' ? [] : ['action_target_not_supported'];
                $name = $payload['name'] ?? null;
                if (! is_string($name) || trim($name) === '' || mb_strlen($name) > self::NAME_MAX) {
                    $out[] = 'name_invalid';
                }
                $countries = $payload['countries'] ?? [];
                $google = $p->provider === 'google';
                if ($google ? $countries !== [] : (! is_array($countries) || $countries === [] || count($countries) > 25 || array_filter($countries, static fn ($c): bool => ! is_string($c) || preg_match('/^[A-Z]{2}$/', $c) !== 1) !== [])) {
                    $out[] = 'countries_invalid';
                }
                if (isset($payload['daily_budget']) && (! is_numeric($payload['daily_budget']) || (float) $payload['daily_budget'] <= 0)) {
                    $out[] = 'budget_invalid';
                }
                if (isset($payload['bid_amount']) && (! is_numeric($payload['bid_amount']) || (float) $payload['bid_amount'] <= 0)) {
                    $out[] = 'bid_amount_invalid';
                }
                if (isset($payload['optimization_goal']) && preg_match('/^[A-Za-z0-9_]{1,60}$/', (string) $payload['optimization_goal']) !== 1) {
                    $out[] = 'goal_invalid';
                }
                if (isset($payload['starts_at']) && $this->moment($payload['starts_at']) === null) {
                    $out[] = 'schedule_invalid';
                }

                return $out;

            case ProposalAction::CreateAd:
                $out = $p->target_type === 'ad_set' ? [] : ['action_target_not_supported'];
                $name = $payload['name'] ?? null;
                if (! is_string($name) || trim($name) === '' || mb_strlen($name) > self::NAME_MAX) {
                    $out[] = 'name_invalid';
                }
                $id = $payload['creative_external_id'] ?? null;
                if (! is_string($id) || $id === '' || preg_match('/^[A-Za-z0-9_\\-:.]{1,120}$/', $id) !== 1) {
                    $out[] = 'creative_invalid';
                }
                // Google (a search ad) and TikTok (video, text and landing page) need more than an existing creative: not asked from a conversation yet.
                if (in_array($p->provider, ['google', 'tiktok'], true)) {
                    $out[] = 'create_ad_needs_more_for_provider';
                }

                return $out;

            default:
                return [];
        }
    }

    private function moment(mixed $value): ?Carbon
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }
        try {
            return Carbon::parse($value);
        } catch (\Throwable) {
            return null;
        }
    }

    /** @return list<string> */
    private function budgetViolations(ActionProposal $p, ExternalAccount $account, Project $project): array
    {
        if (! in_array($p->target_type, ['campaign', 'ad_set'], true)) {
            return ['budget_target_not_supported'];
        }

        $new = $p->payload['daily_budget'] ?? null;
        if (! is_numeric($new) || (float) $new <= 0) {
            // A zero budget is a pause by another name; it must be asked for as one.
            return ['budget_invalid'];
        }
        $new = (float) $new;

        $row = $p->target_type === 'campaign'
            ? ExternalCampaign::withoutGlobalScopes()
                ->where('project_id', $p->project_id)->where('external_account_id', $account->getKey())
                ->where('external_id', $p->target_external_id)->first()
            : ExternalAdSet::withoutGlobalScopes()
                ->where('project_id', $p->project_id)->where('external_id', $p->target_external_id)->first();

        if ($row === null) {
            return ['target_not_found'];
        }

        $limits = $this->limitsFor($project);
        $out = [];

        // SPEND-CAP-KIND-001 — a TikTok object on a TOTAL budget is not given a daily amount by mistake.
        if ((string) $account->provider === 'tiktok' && $row->lifetime_budget !== null) {
            return ['budget_type_conflict'];
        }

        $current = $row->daily_budget === null ? null : (float) $row->daily_budget;

        if ($current !== null && $new > $current) {
            if ($current <= 0 || (($new - $current) / $current) * 100 > $limits['max_increase_percent'] + 1e-9) {
                $out[] = 'increase_exceeds_cap';
            }
        } elseif ($current === null) {
            // A raise cannot be judged against a budget nobody knows; a lowering is safe either way.
            $out[] = 'current_budget_unknown';
        }

        if ($limits['daily_budget_ceiling'] !== null && $new > $limits['daily_budget_ceiling'] + 1e-9
            && ($current === null || $new > $current)) {
            $out[] = 'above_daily_ceiling';
        }
        // SPEND-CAPS-013 — the owner's ceilings on the budgets added together.
        $out = [...$out, ...app(SpendCaps::class)->violations($p, $account, 'daily', $new, $current)];

        // BUDGET-GUARD-001 — and what the approved budget can still carry, after the reserve, what is committed and what is not yet recorded.
        if ($current !== null && $new > $current) {
            $out = [...$out, ...app(BudgetGuard::class)->violationsForDailyRaise($project, $new - $current, (string) ($row->currency ?? $account->currency ?? 'SAR'))];
        }

        return array_values(array_unique($out));
    }

    /**
     * MCP-LIFETIME-008 — a lifetime cap is judged like a daily budget, on its own figure: a positive amount on a campaign or an ad
     * set, a raise only over a cap this product has read (never against an unknown one) and never past the project's raise limit.
     * Lowering is always allowed here; the platform itself refuses a cap below what is already spent, and that refusal is the
     * write path's to report. Whether THIS platform keeps a lifetime cap at THIS level is also the write path's to say.
     *
     * @return list<string>
     */
    private function lifetimeViolations(ActionProposal $p, ExternalAccount $account, Project $project): array
    {
        if (! in_array($p->target_type, ['campaign', 'ad_set'], true)) {
            return ['budget_target_not_supported'];
        }

        $new = $p->payload['lifetime_budget'] ?? null;
        if (! is_numeric($new) || (float) $new <= 0) {
            return ['budget_invalid'];
        }
        $new = (float) $new;

        $row = $p->target_type === 'campaign'
            ? ExternalCampaign::withoutGlobalScopes()
                ->where('project_id', $p->project_id)->where('external_account_id', $account->getKey())
                ->where('external_id', $p->target_external_id)->first()
            : ExternalAdSet::withoutGlobalScopes()
                ->where('project_id', $p->project_id)->where('external_id', $p->target_external_id)->first();

        if ($row === null) {
            return ['target_not_found'];
        }

        $limits = $this->limitsFor($project);
        $current = $row->lifetime_budget === null ? null : (float) $row->lifetime_budget;

        // SPEND-CAP-KIND-001 — a TikTok object on a DAILY budget is not given a total amount by mistake.
        if ((string) $account->provider === 'tiktok' && $row->daily_budget !== null) {
            return ['budget_type_conflict'];
        }

        if ($current === null) {
            // SPEND-CAP-STATE-001 — «no cap» is not «cap unreadable». A row this product has read from the platform (it carries a
            // sync time) that holds no lifetime figure has no cap: a first cap only restricts, so it is judged against the owner's
            // ceilings like any other. Only a row never read from the platform stays unknown, and a raise stays refused there.
            if ($row->last_synced_at === null) {
                return ['current_budget_unknown'];
            }

            // BUDGET-GUARD-002 — a first cap only restricts: where the object's daily budget is known it adds no exposure and is not held for headroom.
            return [...app(SpendCaps::class)->violations($p, $account, 'lifetime', $new, null), ...app(BudgetGuard::class)->violationsForFirstLifetimeCap($project, $row, $new, (string) ($row->currency ?? $account->currency ?? 'SAR'))];
        }

        if ($new > $current && ($current <= 0 || (($new - $current) / $current) * 100 > $limits['max_increase_percent'] + 1e-9)) {
            return ['increase_exceeds_cap'];
        }

        // SPEND-CAPS-013 — the owner's ceilings on the lifetime budgets added together.
        return [...app(SpendCaps::class)->violations($p, $account, 'lifetime', $new, $current), ...($new > $current ? app(BudgetGuard::class)->violationsForLifetimeRaise($project, $new - $current, (string) ($row->currency ?? $account->currency ?? 'SAR')) : [])];
    }

    /**
     * SPEND-LIMIT-META-001 — Meta's campaign spending limit (`spend_cap`) is a cap on a CAMPAIGN, kept beside its budget and never a
     * form of it. It exists only on Meta campaigns, takes a positive amount, and only restricts what the campaign can spend, so it
     * needs no read of an earlier figure; a platform refuses one below what is already spent and that refusal is the write path's.
     *
     * @return list<string>
     */
    private function spendLimitViolations(ActionProposal $p, ExternalAccount $account): array
    {
        $out = [];
        if ((string) $account->provider !== 'meta') {
            $out[] = 'spend_limit_provider_unsupported';
        }
        if ($p->target_type !== 'campaign') {
            $out[] = 'budget_target_not_supported';
        }
        $new = $p->payload['spend_limit'] ?? null;
        if (! is_numeric($new) || (float) $new <= 0) {
            $out[] = 'budget_invalid';
        }

        return $out;
    }

    /** The target's daily budget as this product last read it, or null when unknown (AGENTS-AUTONOMY-001). */
    public function currentDailyBudget(ActionProposal $p): ?float
    {
        $row = $p->target_type === 'campaign'
            ? ExternalCampaign::withoutGlobalScopes()->where('project_id', $p->project_id)->where('external_account_id', $p->external_account_id)->where('external_id', $p->target_external_id)->first()
            : ExternalAdSet::withoutGlobalScopes()->where('project_id', $p->project_id)->where('external_id', $p->target_external_id)->first();

        return $row?->daily_budget === null ? null : (float) $row->daily_budget;
    }

    /** @return array{max_increase_percent: float, daily_budget_ceiling: float|null, safety_reserve_percent: float} */
    public function limitsFor(Project $project): array
    {
        $own = (array) (((array) $project->meta)['agent_limits'] ?? []);
        $base = (array) config('agents.limits');

        $percent = $own['max_increase_percent'] ?? $base['max_increase_percent'] ?? 20.0;
        // MANDATE-009 — while the owner's mandate is active, the raise limit it names is the project's limit.
        $mandate = AgentExecutionMandate::activeFor((string) $project->getKey());
        if ($mandate !== null && $mandate->max_increase_percent !== null) {
            $percent = $mandate->max_increase_percent;
        }
        $ceiling = $own['daily_budget_ceiling'] ?? $base['daily_budget_ceiling'] ?? null;

        return [
            'max_increase_percent' => max(0.0, (float) $percent),
            'daily_budget_ceiling' => is_numeric($ceiling) ? (float) $ceiling : null,
            'safety_reserve_percent' => app(BudgetGuard::class)->reservePercent($project),
        ];
    }
}
