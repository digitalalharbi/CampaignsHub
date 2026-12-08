<?php

declare(strict_types=1);

namespace App\Domains\Automation\Services;

use App\Domains\Automation\Models\AutomationRule;
use App\Domains\Automation\Support\CampaignAge;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Support\ObjectiveResult;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Support\AdPlatforms;

/**
 * The objects a rule may judge: the project's platform objects at the rule's level, on accounts actively
 * bound to the project, narrowed by the rule's scope. Nothing outside the project can be reached — the
 * project is the rule's, never the request's.
 */
final class RuleTargets
{
    /** @return list<array{id: string, level: string, provider: string, external_account_id: ?string, external_id: string, name: ?string, status: ?string, daily_budget: ?float, budget_source: ?string, budget_children: list<array{id: string, external_id: string, name: ?string, daily_budget: float, currency: ?string}>, currency: ?string, started_at: ?string, campaign_id: ?string}> */
    public function for(AutomationRule $rule): array
    {
        $scope = (array) ($rule->scope ?? []);
        // Advertising accounts actively bound to the project — never a store, analytics property or pixel.
        $accounts = ExternalAccount::withoutGlobalScopes()->whereIn('id', BoundAccountVisibility::activeAccountIds((string) $rule->project_id) ?: ['00000000-0000-0000-0000-000000000000'])
            ->where('account_type', 'ad_account')->pluck('id')->map(fn ($v) => (string) $v)->all();
        if (! empty($scope['account_ids'])) {
            $accounts = array_values(array_intersect($accounts, array_map('strval', (array) $scope['account_ids'])));
        }
        $platforms = array_map(static fn ($p): string => AdPlatforms::canonical((string) $p), (array) ($scope['platforms'] ?? []));

        $campaigns = ExternalCampaign::withoutGlobalScopes()->where('project_id', $rule->project_id)
            ->whereIn('external_account_id', $accounts ?: ['00000000-0000-0000-0000-000000000000'])
            ->when($platforms !== [], fn ($q) => $q->whereIn('provider', $platforms))
            ->when(! empty($scope['campaign_ids']), fn ($q) => $q->whereIn('id', (array) $scope['campaign_ids']))
            ->get();

        /*
         * RULES-OBJECTIVE-SCOPE-001 — a rule scoped to objective families judges only the campaigns bought for them, and so
         * only their ad sets and ads. «Orders = 0» is a verdict on a sales campaign, never on a traffic or awareness one
         * (Production 2026-12-08: the same rule read a traffic campaign's 21,257 clicks as «no results»). An objective nobody
         * classified is the family `unknown` and is reached only when the rule names it.
         */
        $objectives = array_values(array_filter(array_map('strval', (array) ($scope['objectives'] ?? []))));
        if ($objectives !== []) {
            $campaigns = $campaigns->filter(static fn (ExternalCampaign $c): bool => in_array(ObjectiveResult::familyOf($c->objective)->value, $objectives, true))->values();
        }

        if ($rule->level === 'campaign') {
            $setBudgets = $this->activeAdSetBudgets($rule, $campaigns->modelKeys());

            return $campaigns->map(fn (ExternalCampaign $c): array => $this->row('campaign', $c, (string) $c->getKey(), null, $setBudgets[(string) $c->getKey()] ?? []))->all();
        }

        $campaignIds = $campaigns->modelKeys();
        $sets = ExternalAdSet::withoutGlobalScopes()->where('project_id', $rule->project_id)->whereIn('external_campaign_id', $campaignIds ?: ['00000000-0000-0000-0000-000000000000'])
            ->when(! empty($scope['ad_set_ids']), fn ($q) => $q->whereIn('id', (array) $scope['ad_set_ids']))
            ->get();
        $accountOf = $campaigns->keyBy(fn ($c) => (string) $c->getKey());

        if ($rule->level === 'ad_set') {
            return $sets->map(fn (ExternalAdSet $s): array => $this->row('ad_set', $s, (string) $s->external_campaign_id, $accountOf[(string) $s->external_campaign_id] ?? null))->all();
        }

        return ExternalAd::withoutGlobalScopes()->where('project_id', $rule->project_id)->whereIn('external_ad_set_id', $sets->modelKeys() ?: ['00000000-0000-0000-0000-000000000000'])
            ->when(! empty($scope['ad_ids']), fn ($q) => $q->whereIn('id', (array) $scope['ad_ids']))
            ->get()
            ->map(fn (ExternalAd $a): array => $this->row('ad', $a, (string) $a->external_campaign_id, $accountOf[(string) $a->external_campaign_id] ?? null))->all();
    }

    /**
     * CONS-I-BUDGET — a campaign with no budget of its own may carry it on its ad sets (budget set below the campaign:
     * Snapchat ad squads, Meta ad-set budgets, TikTok ad-group budgets). The daily budget of the campaign is then what
     * its ACTIVE ad sets add up to; with none stated it stays null.
     *
     * AUTO-RULES-SQUAD-BUDGET-001 — each of those ad sets is named too, so a budget action on the campaign can be asked
     * of the ad sets that actually hold the money.
     *
     * @param  list<string>  $campaignIds
     * @return array<string, list<array{id: string, external_id: string, name: ?string, daily_budget: float, currency: ?string}>>
     */
    private function activeAdSetBudgets(AutomationRule $rule, array $campaignIds): array
    {
        if ($campaignIds === []) {
            return [];
        }
        $out = [];
        foreach (ExternalAdSet::withoutGlobalScopes()->where('project_id', $rule->project_id)->whereIn('external_campaign_id', $campaignIds)
            ->where('status', 'active')->where('daily_budget', '>', 0)->orderBy('external_id')
            ->get(['id', 'external_campaign_id', 'external_id', 'name', 'daily_budget', 'currency']) as $set) {
            $out[(string) $set->external_campaign_id][] = [
                'id' => (string) $set->getKey(), 'external_id' => (string) $set->external_id, 'name' => $set->name,
                'daily_budget' => (float) $set->daily_budget, 'currency' => $set->currency,
            ];
        }

        return $out;
    }

    /** @param  list<array{id: string, external_id: string, name: ?string, daily_budget: float, currency: ?string}>  $children */
    private function row(string $level, mixed $m, string $campaignId, ?ExternalCampaign $parent = null, array $children = []): array
    {
        $parent ??= $m instanceof ExternalCampaign ? $m : null;
        $own = isset($m->daily_budget) && (float) $m->daily_budget > 0 ? (float) $m->daily_budget : null;
        $adSetBudgets = array_sum(array_column($children, 'daily_budget'));
        $budget = $own ?? ($adSetBudgets > 0 ? (float) $adSetBudgets : null);

        return [
            'id' => (string) $m->getKey(), 'level' => $level, 'provider' => AdPlatforms::canonical((string) $m->provider),
            'external_account_id' => $parent?->external_account_id !== null ? (string) $parent->external_account_id : null,
            'external_id' => (string) $m->external_id, 'name' => $m->name, 'status' => $m->status,
            'daily_budget' => $budget,
            // Where the budget was read: the object itself, or the sum of its ad sets (read-only: a change is asked of the ad sets, not the campaign).
            'budget_source' => $budget === null ? null : ($own !== null ? 'self' : 'ad_sets'),
            'budget_children' => $own === null ? $children : [],
            'currency' => $m->currency ?? $parent?->currency, 'campaign_id' => $campaignId,
            // RULES-OBJECTIVE-RESULT-001 — what the CAMPAIGN was bought for (its ad sets and ads share it).
            'objective' => $parent?->objective !== null ? (string) $parent->objective : null,
            // CONS-I-AGE — the CAMPAIGN's creation date on the platform (an ad set or ad is as old as its campaign); null when unknown, never the first-sync date.
            'started_at' => CampaignAge::createdAt($parent)?->toIso8601String(),
        ];
    }
}
