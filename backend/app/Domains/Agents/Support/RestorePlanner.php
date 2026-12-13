<?php

declare(strict_types=1);

namespace App\Domains\Agents\Support;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\ExternalCreative;
use Illuminate\Database\Eloquent\Model;

/**
 * MCP-RESTORE-005 — what a change replaced, kept when it is carried out, and the request that puts it back.
 *
 * `capture` reads the mirror (CampaignsHub's last synced copy of the entity) just before the write and stores only the fields
 * the action touches, in the executed proposal's own log. `inverse` turns that into an ordinary request — the SAME validated,
 * approved, executed and read-back road as any other change; a restore is never a shortcut around the gateway. When the old value
 * was not known (never synced, or a field the platform cannot clear again, such as an end date that did not exist), the answer is
 * «not restorable» with the reason, never a guess.
 */
final class RestorePlanner
{
    /** @return array<string, mixed> */
    public static function capture(Model $entity, ProposalAction $action): array
    {
        $get = static fn (string $key): mixed => $entity->getAttribute($key);
        $before = match ($action) {
            ProposalAction::Pause, ProposalAction::Resume => ['status' => $get('status')],
            ProposalAction::SetDailyBudget => ['daily_budget' => $get('daily_budget')],
            ProposalAction::SetLifetimeBudget => ['lifetime_budget' => $get('lifetime_budget')],
            // The mirror keeps no spending limit, so what it was is not known and the change is not restorable by itself.
            ProposalAction::SetSpendLimit => [],
            ProposalAction::Rename => ['name' => $get('name')],
            ProposalAction::SetBidStrategy => ['bid_strategy' => $get('bid_strategy')],
            ProposalAction::SetSchedule => ['starts_at' => $get('starts_at'), 'ends_at' => $get('ends_at')],
            ProposalAction::SetTargeting, ProposalAction::SetPlacements => ['targeting' => $get('targeting')],
            ProposalAction::SetCreative => ['creative_external_id' => self::creativeExternalId($get('creative_id'))],
            // A creation replaces nothing: its undo is a pause or a removal of the NEW object, which is a separate decision.
            ProposalAction::CreateAdSet, ProposalAction::CreateAd => [],
        };

        return array_map(static fn ($v) => $v instanceof \DateTimeInterface ? $v->format('c') : $v, $before);
    }

    /**
     * @return array{ok: true, action: string, payload: array<string, mixed>}|array{ok: false, reason: string}
     */
    public static function inverse(ActionProposal $executed, ?array $before): array
    {
        if ($executed->status !== ActionProposal::EXECUTED || $before === null) {
            return ['ok' => false, 'reason' => 'not_executed_or_no_snapshot'];
        }
        $b = $before;
        $make = static fn (string $action, array $payload = []): array => ['ok' => true, 'action' => $action, 'payload' => $payload];

        switch ($executed->action) {
            case 'pause':
            case 'resume':
                $was = strtolower((string) ($b['status'] ?? ''));

                return match (true) {
                    in_array($was, ['active', 'enabled'], true) => $make('resume'),
                    $was === 'paused' => $make('pause'),
                    default => ['ok' => false, 'reason' => 'previous_status_unknown'],
                };

            case 'set_daily_budget':
                return is_numeric($b['daily_budget'] ?? null) && (float) $b['daily_budget'] > 0
                    ? $make('set_daily_budget', ['daily_budget' => (float) $b['daily_budget']])
                    : ['ok' => false, 'reason' => 'previous_budget_unknown'];

            case 'set_lifetime_budget':
                return is_numeric($b['lifetime_budget'] ?? null) && (float) $b['lifetime_budget'] > 0
                    ? $make('set_lifetime_budget', ['lifetime_budget' => (float) $b['lifetime_budget']])
                    : ['ok' => false, 'reason' => 'previous_budget_unknown'];

            case 'set_spend_limit':
                return ['ok' => false, 'reason' => 'previous_spend_limit_unknown'];

            case 'rename':
                return is_string($b['name'] ?? null) && trim($b['name']) !== ''
                    ? $make('rename', ['name' => $b['name']])
                    : ['ok' => false, 'reason' => 'previous_name_unknown'];

            case 'set_bid_strategy':
                return is_string($b['bid_strategy'] ?? null) && $b['bid_strategy'] !== ''
                    ? $make('set_bid_strategy', ['strategy' => $b['bid_strategy']])
                    : ['ok' => false, 'reason' => 'previous_strategy_unknown'];

            case 'set_schedule':
                // A platform cannot be told «no end date» through this road, so a date that did not exist is not restorable.
                $payload = array_filter(['starts_at' => $b['starts_at'] ?? null, 'ends_at' => $b['ends_at'] ?? null], static fn ($v) => is_string($v) && $v !== '');
                $touched = array_keys((array) $executed->payload);

                return $payload !== [] && array_diff(array_intersect($touched, ['starts_at', 'ends_at']), array_keys($payload)) === []
                    ? $make('set_schedule', array_intersect_key($payload, array_flip($touched)))
                    : ['ok' => false, 'reason' => 'previous_schedule_unknown_or_unset'];

            case 'set_targeting':
                $t = (array) ($b['targeting'] ?? []);
                $countries = is_array($t['countries'] ?? null) ? $t['countries'] : [];
                if ($countries === []) {
                    return ['ok' => false, 'reason' => 'previous_targeting_unknown'];
                }
                $payload = ['countries' => $countries];
                if (is_string($t['age'] ?? null) && preg_match('/^(\d{2})-(\d{2})$/', $t['age'], $m) === 1) {
                    $payload += ['age_min' => (int) $m[1], 'age_max' => (int) $m[2]];
                }
                if (in_array($t['genders'] ?? null, ['all', 'male', 'female'], true)) {
                    $payload['genders'] = $t['genders'];
                }

                return $make('set_targeting', $payload);

            case 'set_placements':
                $t = (array) ($b['targeting'] ?? []);
                if (! isset($t['placement_config'])) {
                    return ['ok' => false, 'reason' => 'previous_placements_unknown'];
                }

                return $t['placement_config'] === 'custom' && is_array($t['placements'] ?? null) && $t['placements'] !== []
                    ? $make('set_placements', ['mode' => 'custom', 'platforms' => $t['placements']])
                    : $make('set_placements', ['mode' => 'automatic']);

            case 'set_creative':
                return is_string($b['creative_external_id'] ?? null) && $b['creative_external_id'] !== ''
                    ? $make('set_creative', ['creative_external_id' => $b['creative_external_id']])
                    : ['ok' => false, 'reason' => 'previous_creative_unknown'];
        }

        return ['ok' => false, 'reason' => 'action_not_restorable'];
    }

    private static function creativeExternalId(mixed $localId): ?string
    {
        if (! is_string($localId) || $localId === '') {
            return null;
        }
        $id = ExternalCreative::withoutGlobalScopes()->whereKey($localId)->value('external_creative_id');

        return is_string($id) ? $id : null;
    }

    /** Which mirror models can be read (kept so a future level is a conscious addition). */
    public static function models(): array
    {
        return [ExternalCampaign::class, ExternalAdSet::class, ExternalAd::class];
    }
}
