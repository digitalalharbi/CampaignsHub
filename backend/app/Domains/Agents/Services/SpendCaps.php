<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentSpendCap;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Integrations\Models\ExternalAccount;
use Illuminate\Support\Collection;

/**
 * SPEND-CAPS-013 — the owner's ceilings on the budgets this product may set.
 *
 * A cap names a scope (the project, one platform, one ad account, one campaign) and a kind (the daily budgets added together, or the
 * lifetime budgets added together). A change that RAISES a budget is refused when, with the raise, the scope's total would pass the
 * cap; lowering is never refused (a total already over its cap can only come down). The total is what this product last read from the
 * platforms for the ACTIVE campaigns, counting a campaign's own budget and, where the campaign has none, its active ad sets'. A cap in
 * another currency than the account's cannot be judged, so a raise under it is refused rather than guessed.
 */
final class SpendCaps
{
    /** @return Collection<int, AgentSpendCap> */
    public function active(string $projectId): Collection
    {
        return AgentSpendCap::withoutGlobalScopes()->where('project_id', $projectId)->whereNull('revoked_at')->orderBy('scope')->orderBy('kind')->get();
    }

    /**
     * @param  'daily'|'lifetime'  $kind
     * @return list<string>
     */
    public function violations(ActionProposal $p, ExternalAccount $account, string $kind, float $new, ?float $current): array
    {
        if ($current !== null && $new <= $current) {
            return [];
        }
        $out = [];
        foreach ($this->active((string) $p->project_id)->where('kind', $kind) as $cap) {
            if (! $this->applies($cap, $p, $account)) {
                continue;
            }
            if ($cap->currency !== '' && $account->currency !== null && strcasecmp($cap->currency, (string) $account->currency) !== 0) {
                $out[] = 'spend_cap_currency_differs';

                continue;
            }
            $delta = $new - ($current ?? 0.0);
            if ($this->used($cap, $kind) + $delta > $cap->amount + 1e-9) {
                $out[] = 'above_spend_cap';
            }
        }

        return array_values(array_unique($out));
    }

    /** What the scope's budgets add up to now. @param  'daily'|'lifetime'  $kind */
    public function used(AgentSpendCap $cap, string $kind): float
    {
        $field = $kind === 'daily' ? 'daily_budget' : 'lifetime_budget';
        $campaigns = ExternalCampaign::withoutGlobalScopes()->where('project_id', $cap->project_id)->where('status', 'active');
        if ($cap->scope === 'platform' || $cap->scope === 'campaign') {
            $campaigns->where('provider', $cap->provider);
        }
        if ($cap->scope === 'account') {
            $campaigns->where('external_account_id', $cap->external_account_id);
        }
        if ($cap->scope === 'campaign') {
            $campaigns->where('external_id', $cap->target_external_id);
        }

        $sum = 0.0;
        foreach ($campaigns->get(['id', $field]) as $campaign) {
            if ($campaign->{$field} !== null) {
                $sum += (float) $campaign->{$field};

                continue;
            }
            // A campaign that holds no budget of its own spends what its active ad sets hold.
            $sum += (float) ExternalAdSet::withoutGlobalScopes()->where('external_campaign_id', $campaign->id)->where('status', 'active')->sum($field);
        }

        return round($sum, 2);
    }

    private function applies(AgentSpendCap $cap, ActionProposal $p, ExternalAccount $account): bool
    {
        return match ($cap->scope) {
            'project' => true,
            'platform' => $cap->provider === $p->provider,
            'account' => (string) $cap->external_account_id === (string) $account->getKey(),
            'campaign' => $cap->provider === $p->provider && $this->campaignOf($p) === $cap->target_external_id,
            default => false,
        };
    }

    /** The external id of the campaign the proposal's target belongs to (a campaign is its own). */
    private function campaignOf(ActionProposal $p): ?string
    {
        if ($p->target_type === 'campaign') {
            return $p->target_external_id;
        }
        $set = $p->target_type === 'ad_set'
            ? ExternalAdSet::withoutGlobalScopes()->where('project_id', $p->project_id)->where('external_id', $p->target_external_id)->first()
            : null;
        if ($set === null && $p->target_type === 'ad') {
            $ad = ExternalAd::withoutGlobalScopes()->where('project_id', $p->project_id)->where('external_id', $p->target_external_id)->first();
            $set = $ad === null ? null : ExternalAdSet::withoutGlobalScopes()->find($ad->external_ad_set_id);
        }

        return $set === null ? null : ExternalCampaign::withoutGlobalScopes()->whereKey($set->external_campaign_id)->value('external_id');
    }
}
