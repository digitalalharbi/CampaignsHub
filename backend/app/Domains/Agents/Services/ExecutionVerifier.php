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
use Illuminate\Support\Carbon;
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
            [$level, $entity] = $this->isCreation($proposal) ? $this->createdTarget($proposal) : $this->target($proposal);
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

        // ACTIONS-002 (rename, bid strategy, schedule) — a field the platform did not show is never taken as a field that matches.
        $needs = match (ProposalAction::from($proposal->action)) {
            ProposalAction::Rename => ['name'],
            ProposalAction::SetBidStrategy => ['bid_strategy'],
            ProposalAction::SetLifetimeBudget => ['lifetime_budget'],
            ProposalAction::SetSpendLimit => ['spend_limit'],
            ProposalAction::SetTargeting => ['countries'],
            ProposalAction::SetPlacements => ['placement_platforms'],
            ProposalAction::SetCreative => ['creative_external_id'],
            ProposalAction::CreateAdSet, ProposalAction::CreateAd => ['name'],
            ProposalAction::SetSchedule => array_values(array_filter([isset($expected['starts_at']) ? 'starts_at' : null, isset($expected['ends_at']) ? 'ends_at' : null])),
            default => [],
        };
        foreach ($needs as $key) {
            if (! isset($observed[$key]) || $observed[$key] === '' || ($key !== 'placement_platforms' && $observed[$key] === [])) {
                return ['result' => self::UNVERIFIABLE, 'expected' => $expected, 'observed' => $observed];
            }
        }

        $holds = match (ProposalAction::from($proposal->action)) {
            ProposalAction::Pause => $observed['status'] === 'paused',
            ProposalAction::Resume => in_array($observed['status'], ['active', 'enabled'], true),
            ProposalAction::SetDailyBudget => $observed['daily_budget'] !== null && abs($observed['daily_budget'] - (float) ($expected['daily_budget'] ?? 0)) < 0.01,
            ProposalAction::SetLifetimeBudget => abs((float) $observed['lifetime_budget'] - (float) ($expected['lifetime_budget'] ?? 0)) < 0.01,
            ProposalAction::SetSpendLimit => abs((float) $observed['spend_limit'] - (float) ($expected['spend_limit'] ?? 0)) < 0.01,
            ProposalAction::Rename => trim((string) $observed['name']) === (string) $expected['name'],
            ProposalAction::SetBidStrategy => strcasecmp((string) $observed['bid_strategy'], (string) $expected['bid_strategy']) === 0,
            ProposalAction::SetTargeting => $this->sameSet((array) $observed['countries'], (array) $expected['countries'])
                && (! isset($expected['age_min']) || ($observed['age_min'] ?? null) === $expected['age_min'])
                && (! isset($expected['age_max']) || ($observed['age_max'] ?? null) === $expected['age_max']),
            ProposalAction::SetPlacements => $this->sameSet((array) $observed['placement_platforms'], $expected['mode'] === 'custom' ? (array) $expected['platforms'] : []),
            ProposalAction::SetCreative => (string) $observed['creative_external_id'] === (string) $expected['creative_external_id'],
            // A created object is read back as itself: it exists, carries the name asked, and is PAUSED — never found active.
            ProposalAction::CreateAdSet, ProposalAction::CreateAd => trim((string) $observed['name']) === (string) $expected['name'] && in_array($observed['status'], ['paused', 'inactive'], true),
            ProposalAction::SetSchedule => $this->sameMoment($expected['starts_at'] ?? null, $observed['starts_at'] ?? null)
                && $this->sameMoment($expected['ends_at'] ?? null, $observed['ends_at'] ?? null),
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
            ProposalAction::SetLifetimeBudget => ['lifetime_budget' => (float) ($proposal->payload['lifetime_budget'] ?? 0)],
            ProposalAction::SetSpendLimit => ['spend_limit' => (float) ($proposal->payload['spend_limit'] ?? 0)],
            ProposalAction::Rename => ['name' => (string) ($proposal->payload['name'] ?? '')],
            ProposalAction::SetBidStrategy => ['bid_strategy' => (string) ($proposal->payload['strategy'] ?? '')],
            ProposalAction::SetTargeting => array_filter([
                'countries' => (array) ($proposal->payload['countries'] ?? []), 'age_min' => $proposal->payload['age_min'] ?? null, 'age_max' => $proposal->payload['age_max'] ?? null,
            ], static fn ($v) => $v !== null),
            ProposalAction::SetPlacements => ['mode' => (string) ($proposal->payload['mode'] ?? 'automatic'), 'platforms' => (array) ($proposal->payload['platforms'] ?? [])],
            ProposalAction::SetCreative => ['creative_external_id' => (string) ($proposal->payload['creative_external_id'] ?? '')],
            ProposalAction::CreateAdSet, ProposalAction::CreateAd => ['name' => (string) ($proposal->payload['name'] ?? ''), 'status' => 'paused'],
            ProposalAction::SetSchedule => array_filter([
                'starts_at' => $proposal->payload['starts_at'] ?? null,
                'ends_at' => $proposal->payload['ends_at'] ?? null,
            ], static fn ($v) => $v !== null),
        };
    }

    /** @param  array<int, mixed>  $a @param  array<int, mixed>  $b */
    private function sameSet(array $a, array $b): bool
    {
        $a = array_map(static fn ($v): string => strtolower((string) $v), $a);
        $b = array_map(static fn ($v): string => strtolower((string) $v), $b);
        sort($a);
        sort($b);

        return $a === $b;
    }

    /** Two instants are the same when they are the same second, whatever offset each was written with; an unasked side always holds. */
    private function sameMoment(mixed $asked, mixed $seen): bool
    {
        if ($asked === null) {
            return true;
        }
        try {
            return Carbon::parse((string) $asked)->getTimestamp() === Carbon::parse((string) $seen)->getTimestamp();
        } catch (Throwable) {
            return false;
        }
    }

    private function isCreation(ActionProposal $proposal): bool
    {
        return in_array($proposal->action, ['create_ad_set', 'create_ad'], true);
    }

    /**
     * CREATE-006 — the object the write CREATED, found by the id the platform answered with (kept in the executed log), inside this
     * project and provider only.
     *
     * @return array{0: WriteLevel, 1: ExternalAdSet|ExternalAd}
     */
    private function createdTarget(ActionProposal $proposal): array
    {
        $log = ActionLog::withoutGlobalScopes()->where('proposal_id', $proposal->getKey())->where('phase', 'executed')->latest()->first();
        $external = $log?->api_response['new_external_id'] ?? null;
        if (! is_string($external) || $external === '') {
            throw new \RuntimeException('created_object_unknown');
        }
        $isSet = $proposal->action === 'create_ad_set';
        $entity = ($isSet ? ExternalAdSet::withoutGlobalScopes() : ExternalAd::withoutGlobalScopes())
            ->where('project_id', $proposal->project_id)->where('provider', $proposal->provider)->where('external_id', $external)->first();
        if ($entity === null) {
            throw new \RuntimeException('created_object_not_mirrored');
        }

        return [$isSet ? WriteLevel::AdSet : WriteLevel::Ad, $entity];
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
