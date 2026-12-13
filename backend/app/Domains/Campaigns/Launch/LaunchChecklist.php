<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Launch;

use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\ClientWorkspaces\Models\ContentApproval;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\AccountHealth;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use Illuminate\Support\Str;

/**
 * OPS-4-LAUNCH-READINESS-001 — one answer per thing a launch needs: goal, account, budget, content, tracking, approval.
 *
 * Derived from what the review, the spend summary and the synced results already hold. It informs and never decides:
 * publishing is still refused by `review[].problems` alone. What cannot be known says `unknown`, never `blocked`.
 */
final class LaunchChecklist
{
    public const READY = 'ready';

    public const WARNING = 'warning';

    public const BLOCKED = 'blocked';

    public const UNKNOWN = 'unknown';

    public function __construct(private readonly AccountHealth $health, private readonly LaunchReadiness $evidence) {}

    /**
     * @param  list<array<string,mixed>>  $review  LaunchPlanService::review
     * @param  array<string,mixed>  $spend  LaunchPlanService::spend
     * @return list<array{key:string, status:string, reason:?string}>
     */
    public function for(LaunchPlan $plan, array $review, array $spend): array
    {
        return [
            $this->goal($plan, $review),
            $this->account($plan, $review),
            $this->budget($spend),
            $this->content($plan, $review),
            $this->tracking($plan, $review),
            $this->approval($plan),
        ];
    }

    /** @return array{key:string, status:string, reason:?string} */
    private function row(string $key, string $status, ?string $reason = null): array
    {
        return ['key' => $key, 'status' => $status, 'reason' => $reason];
    }

    /**
     * @param  list<array<string,mixed>>  $review
     * @return array{key:string, status:string, reason:?string}
     */
    private function goal(LaunchPlan $plan, array $review): array
    {
        foreach ($review as $row) {
            if (in_array('invalid_objective', $row['problems'], true)) {
                return $this->row('goal', self::BLOCKED, 'invalid_objective');
            }
        }

        return empty($plan->spec['business_goal']) ? $this->row('goal', self::WARNING, 'goal_not_chosen') : $this->row('goal', self::READY);
    }

    /**
     * @param  list<array<string,mixed>>  $review
     * @return array{key:string, status:string, reason:?string}
     */
    private function account(LaunchPlan $plan, array $review): array
    {
        if ($review === []) {
            return $this->row('account', self::BLOCKED, 'no_account');
        }
        foreach ($review as $row) {
            foreach ($row['problems'] as $problem) {
                if ($problem !== 'invalid_objective' && $problem !== 'automation_requires_authorisation' && ! str_starts_with($problem, 'ad:') && ! str_starts_with($problem, 'ad_set:')) {
                    return $this->row('account', self::BLOCKED, $problem);
                }
            }
        }
        $accounts = ExternalAccount::withoutGlobalScopes()->where('tenant_id', $plan->tenant_id)->whereIn('id', array_column($review, 'account_id'))->get();
        foreach ($accounts as $account) {
            $state = $this->health->for($account);
            if (in_array($state, AccountHealth::NEEDS_ATTENTION, true)) {
                return $this->row('account', self::WARNING, $state);
            }
        }

        return $this->row('account', self::READY);
    }

    /**
     * @param  array<string,mixed>  $spend
     * @return array{key:string, status:string, reason:?string}
     */
    private function budget(array $spend): array
    {
        $lines = (array) ($spend['lines'] ?? []);
        $unset = $lines === [] || array_filter($lines, static fn (array $l): bool => $l['daily_budget'] === null) !== [];

        return $unset && ($spend['ad_set_daily_budget'] ?? null) === null ? $this->row('budget', self::WARNING, 'daily_budget_missing') : $this->row('budget', self::READY);
    }

    /**
     * @param  list<array<string,mixed>>  $review
     * @return array{key:string, status:string, reason:?string}
     */
    private function content(LaunchPlan $plan, array $review): array
    {
        if (! isset($plan->spec['ad'])) {
            return $this->row('content', self::WARNING, 'no_ad');
        }
        foreach ($review as $row) {
            foreach ($row['problems'] as $problem) {
                if (str_starts_with($problem, 'ad:')) {
                    return $this->row('content', self::BLOCKED, 'ad_incomplete');
                }
            }
        }

        return $this->row('content', self::READY);
    }

    /**
     * Ready only when every account has been SEEN to report at least one conversion event in the window.
     *
     * @param  list<array<string,mixed>>  $review
     * @return array{key:string, status:string, reason:?string}
     */
    private function tracking(LaunchPlan $plan, array $review): array
    {
        $accounts = array_map(static fn (array $r): array => ['id' => (string) $r['account_id'], 'provider' => $r['provider']], $review);
        if ($accounts === []) {
            return $this->row('tracking', self::UNKNOWN, 'no_account');
        }
        $seen = $this->evidence->forAccounts((string) $plan->tenant_id, (string) $plan->project_id, $accounts)['accounts'];
        foreach ($seen as $account) {
            $observed = array_filter($account['events'], static fn (array $e): bool => $e['observed'] > 0);
            if ($observed === []) {
                return $this->row('tracking', self::UNKNOWN, 'no_event_seen');
            }
        }

        return $this->row('tracking', self::READY);
    }

    /**
     * The client's answer on the creatives this plan would run. A creative nobody was asked about stays `unknown`.
     *
     * @return array{key:string, status:string, reason:?string}
     */
    private function approval(LaunchPlan $plan): array
    {
        $ids = array_values(array_filter((array) ($plan->spec['ad']['creative_id'] ?? [])));
        $creatives = $ids === [] ? [] : BoundAccountVisibility::apply(ExternalCreative::query(), 'external_creatives')->where('project_id', $plan->project_id)->whereIn('id', array_filter($ids, Str::isUuid(...)))->pluck('id')->all();
        if ($creatives === []) {
            return $this->row('approval', self::UNKNOWN, 'not_requested');
        }
        // The newest request per creative is the one that stands.
        $latest = ContentApproval::query()->where('project_id', $plan->project_id)->whereIn('creative_id', $creatives)
            ->where('status', '!=', 'withdrawn')->orderBy('created_at')->pluck('status', 'creative_id');
        foreach (['changes_requested', 'pending'] as $open) {
            if ($latest->contains($open)) {
                return $this->row('approval', self::WARNING, $open);
            }
        }

        return $latest->count() === count($creatives) ? $this->row('approval', self::READY) : $this->row('approval', self::UNKNOWN, 'not_requested');
    }
}
