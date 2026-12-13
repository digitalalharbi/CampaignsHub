<?php

declare(strict_types=1);

namespace App\Domains\Agents\Support;

use App\Domains\Campaigns\Management\Write\ReadsBackState;
use App\Domains\Campaigns\Management\Write\WriteAction;
use App\Domains\Campaigns\Management\Write\WriteAdapterRegistry;
use App\Domains\Campaigns\Management\Write\WriteLevel;
use App\Domains\Campaigns\Management\Write\WriteRefusal;

/**
 * CAPABILITIES-003 — what each platform can be asked to do, per action and per level, read from the adapters themselves.
 *
 * Nothing here is written by hand: a capability exists because the adapter does not refuse it, it is `restricted` while execution
 * is not switched on for that platform, and it is NEVER `verified` until a recorded test says so (`self::VERIFIED` is empty on purpose
 * — the Owner's reversible test per platform is what fills it). Statuses: verified · restricted · unsupported · pending_review · untested.
 */
final class CapabilityMatrix
{
    /** Platforms the product reads from; only those with a write adapter can be changed from a conversation. */
    public const PROVIDERS = ['meta', 'google', 'snapchat', 'tiktok', 'x', 'linkedin', 'openai_ads'];

    /**
     * Capabilities with a recorded real round trip, as «provider.action.level». Empty until the Owner's reversible test is done
     * for a platform; adding a line here is a claim and needs the evidence named beside it in the matrix ledger.
     *
     * @var list<string>
     */
    /** @var list<string> */
    public const VERIFIED = [];

    /** @return list<string> */
    private static function verified(): array
    {
        return self::VERIFIED;
    }

    /** The actions a conversation can ask for today (`ProposalAction`) mapped to their write action. */
    private const CONVERSATION = [
        'pause' => WriteAction::Pause, 'resume' => WriteAction::Resume, 'set_daily_budget' => WriteAction::Budget, 'set_lifetime_budget' => WriteAction::Budget, 'set_spend_limit' => WriteAction::Budget,
        'rename' => WriteAction::Rename, 'set_bid_strategy' => WriteAction::BidStrategy, 'set_schedule' => WriteAction::Schedule,
        'set_targeting' => WriteAction::Targeting, 'set_placements' => WriteAction::Placements, 'set_creative' => WriteAction::Creative,
        'create_ad_set' => WriteAction::CreateAdSet, 'create_ad' => WriteAction::CreateAd,
    ];

    public function __construct(private readonly WriteAdapterRegistry $adapters) {}

    /** @return array<string, array<string, mixed>> */
    public function all(): array
    {
        $out = [];
        foreach (self::PROVIDERS as $provider) {
            $out[$provider] = $this->forProvider($provider);
        }

        return $out;
    }

    /** @return array<string, mixed> */
    public function forProvider(string $provider): array
    {
        $gate = ExecutionGate::state($provider);
        $adapter = $this->adapters->for($provider);
        $actions = [];
        foreach (WriteAction::cases() as $action) {
            foreach (WriteLevel::cases() as $level) {
                if ($action === WriteAction::CreateAdSet && $level !== WriteLevel::Campaign) {
                    continue;
                }
                if ($action === WriteAction::CreateAd && $level !== WriteLevel::AdSet) {
                    continue;
                }
                $actions[$action->value][$level->value] = $this->cell($provider, $adapter?->refusal($level, $action), $adapter !== null, $gate['state'], $action, $level);
            }
        }

        return [
            'execution' => $gate['state'],
            'read_back' => $adapter instanceof ReadsBackState,
            'create_campaign' => $adapter === null ? 'unsupported' : ($adapter->createRefusal() === null ? ($gate['can_execute'] ? 'untested' : 'restricted') : ($adapter->createRefusal() === WriteRefusal::PROVIDER_UNSUPPORTED ? 'unsupported' : 'pending_review')),
            'actions' => $actions,
            'from_conversation' => array_keys(array_filter(self::CONVERSATION, fn (WriteAction $a): bool => $this->anyLevel($actions, $a))),
        ];
    }

    /** @return array{status: string, reason?: string} */
    private function cell(string $provider, ?string $refusal, bool $hasAdapter, string $execution, WriteAction $action, WriteLevel $level): array
    {
        if (! $hasAdapter) {
            return ['status' => 'unsupported', 'reason' => 'no_write_adapter'];
        }
        if ($refusal === WriteRefusal::PROVIDER_UNSUPPORTED) {
            return ['status' => 'unsupported', 'reason' => 'the_platform_does_not_offer_it'];
        }
        if ($refusal !== null) {
            return ['status' => 'pending_review', 'reason' => $refusal];
        }
        if (in_array("{$provider}.{$action->value}.{$level->value}", self::verified(), true)) {
            return ['status' => 'verified'];
        }

        return $execution === 'enabled' ? ['status' => 'untested'] : ['status' => 'restricted', 'reason' => 'execution_not_enabled_for_provider'];
    }

    /** @param  array<string, array<string, array{status: string}>>  $actions */
    private function anyLevel(array $actions, WriteAction $action): bool
    {
        foreach ($actions[$action->value] ?? [] as $cell) {
            if (! in_array($cell['status'], ['unsupported', 'pending_review'], true)) {
                return true;
            }
        }

        return false;
    }
}
