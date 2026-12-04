<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Agents\Models\ActionLog;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Support\ProposalAction;
use App\Domains\Campaigns\Management\Write\CampaignWriteService;
use App\Domains\Campaigns\Management\Write\WriteLevel;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use Throwable;

/**
 * AGENTS-VERIFY-001 — an executed proposal is checked against the platform itself.
 *
 * `executed` only says the platform answered the write with success. This reads the entity back afterwards and compares it with what
 * was asked: a pause must read paused, a resume active, a daily budget the amount requested. The result is one of
 *   `verified`     the platform shows the change;
 *   `mismatch`     the platform shows something else (a change that did not hold, or was undone);
 *   `unverifiable` this provider cannot be read back yet, or the platform gave no usable answer — never counted as verified;
 *   `error`        the read itself failed (retried by the caller).
 */
final class ExecutionVerifier
{
    public const VERIFIED = 'verified';

    public const MISMATCH = 'mismatch';

    public const UNVERIFIABLE = 'unverifiable';

    public const ERROR = 'error';

    public function __construct(private readonly CampaignWriteService $writes) {}

    /** Reads and compares; records nothing. @return array{result: string, expected: array<string, mixed>, observed: array<string, mixed>|null} */
    public function check(ActionProposal $proposal): array
    {
        $expected = $this->expected($proposal);

        try {
            [$level, $entity] = $this->target($proposal);
            $campaign = UnifiedCampaign::withoutGlobalScopes()->where('project_id', $proposal->project_id)->find($entity->unified_campaign_id);
            if ($campaign === null) {
                return ['result' => self::UNVERIFIABLE, 'expected' => $expected, 'observed' => null];
            }
            $read = $this->writes->readBack($campaign, $level, (string) $entity->getKey());
        } catch (Throwable $e) {
            report($e);

            return ['result' => self::ERROR, 'expected' => $expected, 'observed' => null];
        }

        if (! $read['supported'] || $read['state'] === null) {
            return ['result' => $read['supported'] ? self::ERROR : self::UNVERIFIABLE, 'expected' => $expected, 'observed' => null];
        }

        $observed = $read['state'];
        $holds = match (ProposalAction::from($proposal->action)) {
            ProposalAction::Pause => $observed['status'] === 'paused',
            ProposalAction::Resume => in_array($observed['status'], ['active', 'enabled'], true),
            ProposalAction::SetDailyBudget => $observed['daily_budget'] !== null && abs($observed['daily_budget'] - (float) ($expected['daily_budget'] ?? 0)) < 0.01,
        };

        return ['result' => $holds ? self::VERIFIED : self::MISMATCH, 'expected' => $expected, 'observed' => $observed];
    }

    /** Appends the outcome to the proposal's log — the one record, read by the same views. */
    public function record(ActionProposal $proposal, string $result, array $expected, ?array $observed): void
    {
        ActionLog::withoutGlobalScopes()->create([
            'tenant_id' => $proposal->tenant_id, 'proposal_id' => $proposal->getKey(), 'phase' => $result,
            'actor_id' => null, 'api_request' => ['expected' => $expected], 'api_response' => ['observed' => $observed],
            'note' => 'read back from the platform',
        ]);
    }

    /** @return array<string, mixed> */
    private function expected(ActionProposal $proposal): array
    {
        return match (ProposalAction::from($proposal->action)) {
            ProposalAction::Pause => ['status' => 'paused'],
            ProposalAction::Resume => ['status' => 'active'],
            ProposalAction::SetDailyBudget => ['daily_budget' => (float) ($proposal->payload['daily_budget'] ?? 0)],
        };
    }

    /** @return array{0: WriteLevel, 1: ExternalCampaign|ExternalAdSet|ExternalAd} */
    private function target(ActionProposal $proposal): array
    {
        [$level, $query] = match ($proposal->target_type) {
            'campaign' => [WriteLevel::Campaign, ExternalCampaign::withoutGlobalScopes()],
            'ad_set' => [WriteLevel::AdSet, ExternalAdSet::withoutGlobalScopes()],
            'ad' => [WriteLevel::Ad, ExternalAd::withoutGlobalScopes()],
            default => throw new \RuntimeException('target_type_unknown'),
        };
        $entity = $query->where('project_id', $proposal->project_id)->where('provider', $proposal->provider)->where('external_id', $proposal->target_external_id)->first();
        if ($entity === null) {
            throw new \RuntimeException('target_not_found');
        }

        return [$level, $entity];
    }
}
