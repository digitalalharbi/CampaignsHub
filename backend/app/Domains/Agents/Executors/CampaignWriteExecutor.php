<?php

declare(strict_types=1);

namespace App\Domains\Agents\Executors;

use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Support\ProposalAction;
use App\Domains\Agents\Support\RestorePlanner;
use App\Domains\Campaigns\Management\Write\CampaignWriteService;
use App\Domains\Campaigns\Management\Write\WriteAction;
use App\Domains\Campaigns\Management\Write\WriteLevel;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Models\User;
use RuntimeException;

/**
 * AGENTS-EXEC-META-001 / AGENTS-EXEC-GOOGLE-001 — an approved proposal is carried out by the SAME write
 * path a person uses on the campaign page, as the person who approved it.
 *
 * Nothing new can reach a platform from here: `CampaignWriteService::perform` applies the approver's
 * permissions, the provider's registered capability for that level and action, the project's bound-account
 * visibility and the demo-row refusal, then sends through the connector's own token and mirrors what the
 * platform confirmed. A refusal there is a failure here, with the refusal's own words.
 *
 * Which providers it may carry is configuration (`agents.execute_providers`), not code: a provider is
 * listed only once its grant includes write access.
 *
 * AUTO-RULES-AD-EXEC-001 — an ad is a target like a campaign or an ad group: a rule that turns off a losing ad, or a
 * person who asks for it, reaches that ad on the platform through the same write path (every adapter carries
 * pause/resume at the ad level). A budget never addresses an ad; the rules refuse it before this is reached.
 */
final class CampaignWriteExecutor implements ProposalExecutor
{
    public function __construct(private readonly CampaignWriteService $writes) {}

    public function supports(ActionProposal $proposal): bool
    {
        return in_array($proposal->provider, (array) config('agents.execute_providers', []), true)
            && in_array($proposal->target_type, ['campaign', 'ad_set', 'ad'], true);
    }

    public function execute(ActionProposal $proposal): array
    {
        $approver = User::query()->find($proposal->decided_by);
        if ($approver === null) {
            throw new RuntimeException('approver_missing');
        }

        [$level, $entity] = $this->target($proposal);
        $campaign = UnifiedCampaign::withoutGlobalScopes()->where('project_id', $proposal->project_id)->find($entity->unified_campaign_id);
        if ($campaign === null) {
            throw new RuntimeException('target_not_linked_to_a_campaign');
        }

        [$action, $input] = match (ProposalAction::from($proposal->action)) {
            ProposalAction::Pause => [WriteAction::Pause, []],
            ProposalAction::Resume => [WriteAction::Resume, []],
            ProposalAction::SetDailyBudget => [WriteAction::Budget, ['daily_budget' => (float) ($proposal->payload['daily_budget'] ?? 0)]],
            ProposalAction::SetLifetimeBudget => [WriteAction::Budget, ['lifetime_budget' => (float) ($proposal->payload['lifetime_budget'] ?? 0)]],
            ProposalAction::SetSpendLimit => [WriteAction::Budget, ['spend_cap' => (float) ($proposal->payload['spend_limit'] ?? 0)]],
            ProposalAction::Rename => [WriteAction::Rename, ['name' => (string) ($proposal->payload['name'] ?? '')]],
            ProposalAction::SetBidStrategy => [WriteAction::BidStrategy, array_filter([
                'strategy' => (string) ($proposal->payload['strategy'] ?? ''),
                'bid_amount' => isset($proposal->payload['bid_amount']) ? (float) $proposal->payload['bid_amount'] : null,
            ], static fn ($v) => $v !== null)],
            ProposalAction::SetTargeting => [WriteAction::Targeting, array_filter([
                'countries' => (array) ($proposal->payload['countries'] ?? []),
                'age_min' => $proposal->payload['age_min'] ?? null,
                'age_max' => $proposal->payload['age_max'] ?? null,
                'genders' => $proposal->payload['genders'] ?? null,
            ], static fn ($v) => $v !== null)],
            ProposalAction::SetPlacements => [WriteAction::Placements, [
                'mode' => (string) ($proposal->payload['mode'] ?? 'automatic'),
                'platforms' => (array) ($proposal->payload['platforms'] ?? []),
            ]],
            ProposalAction::SetCreative => [WriteAction::Creative, ['creative_external_id' => (string) ($proposal->payload['creative_external_id'] ?? '')]],
            ProposalAction::CreateAdSet => [WriteAction::CreateAdSet, array_filter(array_intersect_key((array) $proposal->payload, array_flip(['name', 'optimization_goal', 'countries', 'daily_budget', 'bid_amount', 'starts_at', 'page_id'])), static fn ($v) => $v !== null)],
            ProposalAction::CreateAd => [WriteAction::CreateAd, array_filter(array_intersect_key((array) $proposal->payload, array_flip(['name', 'creative_external_id'])), static fn ($v) => $v !== null)],
            ProposalAction::SetSchedule => [WriteAction::Schedule, array_filter([
                'starts_at' => $proposal->payload['starts_at'] ?? null,
                'ends_at' => $proposal->payload['ends_at'] ?? null,
            ], static fn ($v) => $v !== null)],
        };

        // MCP-RESTORE-005 — what is about to be replaced, kept in this change's own log so it can be put back.
        $before = RestorePlanner::capture($entity, ProposalAction::from($proposal->action));

        $result = $this->writes->perform($approver, (string) $proposal->project_id, $campaign, $level, (string) $entity->getKey(), $action, $input);
        $request = ['level' => $level->value, 'action' => $action->value, 'external_id' => $proposal->target_external_id, 'input' => $input, 'before' => $before];

        if (($result['body']['ok'] ?? false) !== true) {
            // The write path's own refusal (no_permission, provider_unsupported, provider_refused …).
            throw new RuntimeException((string) ($result['body']['refusal'] ?? 'write_refused').': '.mb_substr((string) ($result['body']['message'] ?? ''), 0, 300));
        }

        return ['request' => $request, 'response' => array_intersect_key($result['body'], array_flip(['ok', 'mirror', 'request_id', 'new_external_id', 'child_id']))];
    }

    /** @return array{0: WriteLevel, 1: ExternalCampaign|ExternalAdSet|ExternalAd} */
    private function target(ActionProposal $proposal): array
    {
        $level = match ($proposal->target_type) {
            'campaign' => WriteLevel::Campaign,
            'ad_set' => WriteLevel::AdSet,
            'ad' => WriteLevel::Ad,
            default => throw new RuntimeException('target_type_unknown'),
        };
        $query = match ($level) {
            WriteLevel::Campaign => ExternalCampaign::withoutGlobalScopes(),
            WriteLevel::AdSet => ExternalAdSet::withoutGlobalScopes(),
            WriteLevel::Ad => ExternalAd::withoutGlobalScopes(),
        };
        $entity = $query->where('project_id', $proposal->project_id)
            ->where('provider', $proposal->provider)
            ->where('external_id', $proposal->target_external_id)
            ->first();

        if ($entity === null) {
            throw new RuntimeException('target_not_found');
        }

        return [$level, $entity];
    }
}
