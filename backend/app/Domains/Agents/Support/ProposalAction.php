<?php

declare(strict_types=1);

namespace App\Domains\Agents\Support;

/**
 * The CLOSED vocabulary of things an agent may ask for.
 *
 * An action that is not a case here cannot be proposed, whatever a model says. The vocabulary grows one
 * case at a time, each with its own validated payload (`ProposalRules`), its own permission, its write-path
 * mapping (`CampaignWriteExecutor`) and its read-back (`ExecutionVerifier`) — never a second road to a platform.
 *
 * MCP-ACTIONS-002 (Owner, 2026-12-08, replacing the earlier «pause, resume, budget only» limit): rename, bid
 * strategy and schedule join, then (MCP-ACTIONS-004) targeting, placements and creative binding. Still not cases, each for a later batch
 * of its own: archive and delete. MCP-CREATE-006 adds create_ad_set (on a campaign) and create_ad (on an ad set, bound to an existing creative):
 * the new object is always created PAUSED by the adapters, never active.
 *
 * MCP-LIFETIME-008 (Owner, 2026-12-09): set_lifetime_budget — the platform's own lifetime cap (Snapchat's campaign `lifetime_spend_cap`,
 * TikTok's total budget, an ad set's lifetime budget where the platform keeps one). It rides the same road as every other budget
 * change: validated, a person's approval, the one write path, read back. It is never autonomous and never counted as lowering spend.
 */
enum ProposalAction: string
{
    case Pause = 'pause';
    case Resume = 'resume';
    case SetDailyBudget = 'set_daily_budget';
    case SetLifetimeBudget = 'set_lifetime_budget';
    /** Meta's campaign spending limit (`spend_cap`): a cap kept on the campaign beside, and independent of, its budget. */
    case SetSpendLimit = 'set_spend_limit';
    case Rename = 'rename';
    case SetBidStrategy = 'set_bid_strategy';
    case SetSchedule = 'set_schedule';
    case SetTargeting = 'set_targeting';
    case SetPlacements = 'set_placements';
    case SetCreative = 'set_creative';
    case CreateAdSet = 'create_ad_set';
    case CreateAd = 'create_ad';

    /** @return list<string> */
    public static function values(): array
    {
        return array_map(static fn (self $a): string => $a->value, self::cases());
    }

    /** The tenant permission a person needs, on top of the project capability, to approve this action. */
    public function permission(): string
    {
        return match ($this) {
            self::Pause, self::Resume => 'campaigns.pause',
            self::SetDailyBudget, self::SetLifetimeBudget, self::SetSpendLimit => 'campaigns.budget.change',
            self::Rename, self::SetBidStrategy, self::SetSchedule, self::SetTargeting, self::SetPlacements, self::SetCreative, self::CreateAdSet => 'campaigns.update',
            self::CreateAd => 'campaigns.create',
        };
    }

    /**
     * Whether the action can only lower or stop spend — the ones that are never capped. A bid strategy or a longer
     * schedule can raise spend, so none of the new actions qualifies: each waits for a person.
     */
    public function lowersSpend(): bool
    {
        return $this === self::Pause;
    }
}
