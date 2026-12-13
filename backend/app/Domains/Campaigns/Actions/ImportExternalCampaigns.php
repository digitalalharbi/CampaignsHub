<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Actions;

use App\Domains\Campaigns\Enums\CampaignObjective;
use App\Domains\Campaigns\Enums\CampaignStatus;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Services\CampaignObjectiveResolver;
use App\Domains\Campaigns\Services\PlatformObjectiveMap;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\SharedAccounts;
use App\Domains\Integrations\ValueObjects\SyncResult;
use App\Domains\Metrics\Services\ReportingCurrency;
use App\Domains\Metrics\Services\SourceCurrency;
use App\Domains\Projects\Concerns\ProjectScope;
use App\Domains\Tenancy\Scopes\TenantScope;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The single seam between the connector layer and stored external campaigns. Given a connector's
 * {@see SyncResult} (rows describing platform campaigns), it idempotently upserts an
 * {@see ExternalCampaign} per row, keyed by (external_account_id, external_id).
 *
 * Existing links (`unified_campaign_id`) are preserved across re-imports — only platform-owned fields
 * are refreshed. Runs under the active tenant + project scopes, so imported rows inherit them.
 *
 * ## Running it without a request (STRUCT-001)
 *
 * The scheduled sweep has no project context to inherit, so it passes one in. That is not merely
 * convenience: `external_campaigns` is unique on `(external_account_id, external_id)` across ALL
 * projects, while the project scope hides rows belonging to another project — so a scoped
 * `updateOrCreate` for an account already imported elsewhere finds nothing, tries to insert, and hits
 * the unique index. Stating the project explicitly and dropping the scopes is what makes the
 * scheduled path idempotent in the same way the wizard's path always was.
 */
final class ImportExternalCampaigns
{
    public function __construct(
        private readonly SharedAccounts $shared,
        private readonly MoveSharedCampaignHistory $moveHistory,
    ) {}

    /** Adopted without a person: by this sync, or by the scope cleanup re-filing a campaign. Their status is the platform's. */
    private const FOLLOWS_PLATFORM = ['sync', 'scope-cleanup'];

    /**
     * @param  string|null  $projectId  file rows under this project explicitly (queue workers have no
     *                                  request to inherit one from); null keeps the request-scoped behaviour
     * @return int number of external campaigns imported/updated
     */
    public function execute(ExternalAccount $account, SyncResult $result, ?string $projectId = null): int
    {
        if (! $result->success) {
            return 0;
        }

        $count = 0;
        $touched = [];
        $this->shared->forget();

        DB::transaction(function () use ($account, $result, $projectId, &$count, &$touched): void {
            foreach ($result->records as $row) {
                $externalId = (string) ($row['id'] ?? $row['external_id'] ?? '');
                if ($externalId === '') {
                    continue;
                }

                $query = $projectId === null
                    ? ExternalCampaign::query()
                    : ExternalCampaign::withoutGlobalScopes();

                $campaign = $query->firstOrNew([
                    'external_account_id' => $account->id,
                    'external_id' => $externalId,
                ]);

                /*
                 * The project is the account's CURRENT binding — ACCOUNT-SCOPE-ISOLATION-001.
                 *
                 * This used to be settled once, on insert, on the reasoning that re-stamping it would
                 * move a campaign somebody had bound elsewhere. That reasoning was written when the
                 * sweep could resolve a different project for an account on different days; the
                 * binding is the one source now, and the OPPOSITE failure was live: an account
                 * deselected from A and selected for B kept filling A for ever, because every lower
                 * grain — ad sets, ads, creatives, every metric row — takes its project from this
                 * campaign row and this row still said A.
                 *
                 * So a campaign is re-filed under the binding's project when they disagree. Its link
                 * to A's unified campaign is dropped, not carried: that unified campaign IS A's
                 * history and stays there with A's rows; the campaign is adopted afresh in B below.
                 * Nothing already stored is moved or deleted — the inventory names those rows as
                 * `bound_elsewhere`, and the cleanup decides them on that evidence.
                 */
                $isNew = ! $campaign->exists;

                /*
                 * SHARED-ACCOUNT-PROJECTS-001 — an account shared with other projects files each campaign under the ONE
                 * project whose scope claims it (otherwise the run's own project). Null: no project may take it (the run's
                 * project is itself only a shared one and did not pick this campaign) — the row is not written or moved.
                 */
                $target = $projectId === null
                    ? null
                    : $this->shared->projectForCampaign($account, $projectId, $externalId, isset($row['name']) ? (string) $row['name'] : $campaign->name);

                if ($projectId !== null && $target === null) {
                    continue;
                }

                $movedFrom = null;

                if ($target !== null && ($isNew || (string) $campaign->project_id !== (string) $target)) {
                    // A move between two projects that BOTH read this shared account carries the campaign's history along.
                    if (! $isNew && $campaign->project_id !== null
                        && in_array((string) $campaign->project_id, $this->shared->projectsFed($account, $projectId), true)
                        && in_array((string) $target, $this->shared->projectsFed($account, $projectId), true)) {
                        $movedFrom = (string) $campaign->project_id;
                    }

                    $campaign->tenant_id = $account->tenant_id;
                    $campaign->project_id = $target;

                    if (! $isNew) {
                        $campaign->unified_campaign_id = null;
                        $campaign->unlinked_at = null;
                    }
                }

                $campaign->fill([
                    'client_workspace_id' => $account->client_workspace_id,
                    'provider' => $account->provider,
                    'name' => (string) ($row['name'] ?? $externalId),
                    'status' => CampaignStatus::fromProvider($row['status'] ?? null)->value,
                    /*
                     * OBJECTIVE-GAPS-001 — X's campaign object carries no objective; it is lifted from
                     * the line items by `ImportExternalStructure`. A campaign sweep answering null must
                     * not wipe that between two structure sweeps.
                     */
                    'objective' => $row['objective']
                        ?? (in_array(strtolower((string) $account->provider), ['x', 'twitter'], true) ? $campaign->objective : null),
                    'daily_budget' => $row['daily_budget'] ?? null,
                    'lifetime_budget' => $row['lifetime_budget'] ?? null,
                    'currency' => $row['currency'] ?? $account->currency,
                    // CONS-I-AGE — the platform's own creation time; a sweep that does not carry it never wipes a known one.
                    'platform_created_at' => $row['platform_created_at'] ?? $campaign->platform_created_at,
                    // DELIVERY-ELIGIBILITY-001 — the campaign's own schedule is kept (it was only ever inside `raw`), so a passed end
                    // date is something the product can read. A sweep that does not carry a date never wipes a known one, and an
                    // epoch «no end date» is not a date.
                    'starts_at' => self::scheduleDate($row, 'starts_at', $campaign->starts_at),
                    'ends_at' => self::scheduleDate($row, 'ends_at', $campaign->ends_at),
                    'raw' => $row,
                    'last_synced_at' => now(),
                ])->save();

                /*
                 * CAMPAIGNS-VISIBLE-001 — a synced campaign becomes a campaign somebody can see.
                 *
                 * The Campaigns page lists `unified_campaigns`. Nothing in the sync path had ever
                 * created one: `unified_campaign_id` was only ever set by hand, by a request
                 * conversion, or by the demo seeder. So a customer completed a real first sync,
                 * `external_campaigns` filled up correctly, every metric attached correctly — and
                 * /app/campaigns was empty, with no error and nothing to press.
                 *
                 * Adopted ONE unified campaign per platform campaign, not one shared across
                 * platforms. Grouping «the same campaign on Meta and on Snapchat» is a judgement
                 * about the customer's intent that only the customer can make; inventing it here
                 * would merge two budgets under one name on the strength of a matching string. One
                 * each is the honest default, and merging afterwards is a decision they can take.
                 *
                 * Adopted when it has never been adopted AND never been unlinked — CAMPAIGNS-ADOPT-001.
                 *
                 * `unified_campaign_id === null` alone is the obvious condition and it is wrong:
                 * `CampaignLinker::unlink()` produces exactly that, so adopting on it would undo a
                 * person's decision on the next sweep, and the suggestions list — built from unlinked
                 * externals — would never have anything in it again.
                 *
                 * The first fix for that was `$isNew`, and it had a worse failure. A campaign
                 * discovered BEFORE adoption existed is never new again, so it is never adopted: on
                 * the live Snapchat account, 89 campaigns and 1,056 stored metrics with an empty
                 * Campaigns page and nothing to press. `unlinked_at` is the record the condition was
                 * missing — it says «somebody detached this on purpose», which is the only thing
                 * that had to be protected.
                 *
                 * A row is still adopted once. What happens to it after that belongs to whoever is
                 * looking at it, and now it sticks.
                 */
                if ($campaign->unified_campaign_id === null && $campaign->unlinked_at === null) {
                    $campaign->unified_campaign_id = $this->adopt($campaign, $account)->getKey();
                    $campaign->save();
                } elseif ($campaign->unified_campaign_id !== null) {
                    $this->releaseWithheldBudget($campaign, $account);
                    $this->followPlatformStatus($campaign);
                }

                if ($movedFrom !== null) {
                    $this->moveHistory->execute($campaign, $movedFrom);
                }

                /*
                 * Only a real link is worth re-deriving an objective for.
                 *
                 * Pushing unconditionally put an empty string in here for every campaign somebody had
                 * deliberately unlinked, and `whereIn` then handed Postgres `''` as a uuid — a 22P02
                 * that killed the whole import over a campaign that was correctly detached.
                 */
                if ($campaign->unified_campaign_id !== null) {
                    $touched[] = (string) $campaign->unified_campaign_id;
                }

                $count++;
            }
        });

        $this->refreshObjectives($touched);

        return $count;
    }

    /**
     * The visible campaign a synced platform campaign belongs to, created on first sight.
     *
     * Everything here is derived from what the platform actually reported. `status` is the platform's
     * own — a paused campaign that appeared as `draft` would be a claim about the customer's
     * intention rather than a fact about their account — and the budget carries the platform's
     * currency rather than being converted, because conversion belongs to the reporting layer where
     * the rate and its date are recorded beside the figure.
     */
    private function adopt(ExternalCampaign $campaign, ExternalAccount $account): UnifiedCampaign
    {
        $currency = SourceCurrency::clean($campaign->currency) ?? SourceCurrency::clean($account->currency);

        /*
         * ONE visible campaign per platform campaign — never a merge across platforms.
         *
         * Grouping «the same campaign on Meta and on Snapchat» is a judgement about the customer's
         * intent that only the customer can make. Matching on name would merge two budgets under one
         * heading on the strength of a matching string, which is worse than leaving them apart: the
         * separation is visible and fixable, a wrong merge is neither.
         *
         * Identity is therefore the EXTERNAL campaign — tenant, project, provider, account and the
         * provider's own campaign id — and it is expressed as the link on the external row, which is
         * what makes a repeated sync idempotent without any matching at all.
         */
        return UnifiedCampaign::withoutGlobalScopes()->create([
            'tenant_id' => $campaign->tenant_id ?? $account->tenant_id,
            'project_id' => $campaign->project_id,
            'client_workspace_id' => $campaign->client_workspace_id,
            'name' => $this->availableName($campaign),
            /*
             * A CANONICAL objective, or `other` — never the platform's own word.
             *
             * See `seedObjective()`. This line used to be `$campaign->objective ?? other`, which
             * wrote the provider's raw string into the column that is supposed to hold a
             * {@see CampaignObjective} value.
             */
            'objective' => $this->seedObjective($campaign),
            'status' => $campaign->status,
            /*
             * The PLATFORM's budget in the PLATFORM's currency, kept as the platform stated it.
             *
             * Not converted here: conversion belongs to the reporting layer, where the rate, its date
             * and its source are recorded beside the figure.
             *
             * MONEY-CURRENCY-NEVER-ASSUMED-001 — a budget whose currency nobody stated is WITHHELD.
             * This used to end `?? ReportingCurrency::DEFAULT`, so 5,000 of an unknown unit was adopted
             * as «5,000 USD». `budget_currency` is NOT NULL, so it still has to hold something: it
             * holds the reporting default beside a NULL amount, which claims nothing, and
             * `meta.budget_currency_unknown` says why the amount is absent. The provider's own figure
             * stays on `external_campaigns.lifetime_budget`, and `releaseWithheldBudget()` adopts it
             * the first sync after the currency becomes known.
             */
            'total_budget' => $currency === null ? null : $campaign->lifetime_budget,
            'budget_currency' => $currency ?? ReportingCurrency::DEFAULT,
            'platforms' => [$campaign->provider],
            /*
             * Marked as adopted rather than authored, and carrying what it was adopted FROM.
             *
             * A campaign the product created from a sync and one somebody typed are different things
             * — the first may be renamed on the platform tomorrow — and a screen that offers to
             * «edit» them identically should at least be able to tell them apart. The provider and
             * external id make the origin traceable without another join.
             */
            'meta' => [
                'adopted_from' => 'sync',
                'provider' => $campaign->provider,
                'external_account_id' => (string) $account->getKey(),
                'external_campaign_id' => (string) $campaign->external_id,
                ...($currency === null && $campaign->lifetime_budget !== null ? ['budget_currency_unknown' => true] : []),
            ],
        ]);
    }

    /**
     * TIKTOK-CAMPAIGN-STATUS-001 — a campaign the sync adopted keeps saying what its platform says.
     *
     * Its status was written once, at adoption, and never again: a campaign paused, ended or resumed on the platform kept the
     * word it was adopted with, and every TikTok campaign adopted while `ENABLE` was not understood kept `unknown`. A status is
     * the platform's fact (see `adopt()`), so the visible campaign follows it — but only one this action ADOPTED and that stands
     * for this one platform campaign alone. A campaign somebody authored, or several platform campaigns grouped under one,
     * carry a person's decision and are not rewritten.
     */
    private function followPlatformStatus(ExternalCampaign $campaign): void
    {
        // An answer that is not a state (undocumented, missing) never overwrites one that is.
        if ($campaign->status === null || $campaign->status === CampaignStatus::Unknown->value) {
            return;
        }

        // Tenant and project scopes lifted for a queue worker with no request; soft deletes kept — a deleted campaign is not followed.
        $unified = UnifiedCampaign::withoutGlobalScopes([TenantScope::class, ProjectScope::class])->find($campaign->unified_campaign_id);
        if ($unified === null
            || ! in_array($unified->meta['adopted_from'] ?? null, self::FOLLOWS_PLATFORM, true)
            // A status a person set (pause, activate, edit) is theirs until they hand it back.
            || ($unified->meta['status_source'] ?? null) === 'manual'
            || $unified->status === $campaign->status) {
            return;
        }

        $linked = ExternalCampaign::withoutGlobalScopes([TenantScope::class, ProjectScope::class])->where('unified_campaign_id', $unified->getKey())->count();
        if ($linked !== 1) {
            return;
        }

        $unified->forceFill(['status' => $campaign->status])->save();
    }

    /**
     * MONEY-CURRENCY-NEVER-ASSUMED-001 — adopt a budget that was withheld for want of a currency, once there is one.
     *
     * Only a campaign this action adopted AND marked is touched: a budget somebody typed, or one adopted
     * with a known currency, is never rewritten by a sync.
     */
    private function releaseWithheldBudget(ExternalCampaign $campaign, ExternalAccount $account): void
    {
        $currency = SourceCurrency::clean($campaign->currency) ?? SourceCurrency::clean($account->currency);
        if ($currency === null) {
            return;
        }

        $unified = UnifiedCampaign::withoutGlobalScopes()->find($campaign->unified_campaign_id);
        if ($unified === null) {
            return;
        }

        $meta = (array) ($unified->meta ?? []);
        if (($meta['budget_currency_unknown'] ?? false) !== true || $unified->total_budget !== null) {
            return;
        }

        unset($meta['budget_currency_unknown']);
        $unified->forceFill([
            'total_budget' => $campaign->lifetime_budget,
            'budget_currency' => $currency,
            'meta' => $meta,
        ])->save();
    }

    /**
     * CAMPAIGN-NAME-PLATFORM-ONLY-001 (Owner, 2026-11-21) — the visible name is the platform's name, nothing appended.
     *
     * This used to append the platform's campaign id («Spot Pro · 03682f53-…») whenever the project already
     * held the name, because `unified_campaigns` was unique on `(project_id, name)`. The Owner rejected an id
     * in any campaign name. The constraint is gone (migration 2026_11_26_100000) and identity was never the
     * name: it is the link on the external row, so two platform campaigns sharing a name stay two campaigns.
     */
    /**
     * OBJECTIVE-NORMALIZATION-002 — the canonical column may only ever hold a canonical value.
     *
     * This line used to be `$campaign->objective ?? CampaignObjective::Other->value`: the platform's
     * OWN string, written straight into the column that is supposed to hold a {@see CampaignObjective}
     * case. The comment beside it argued the value was only a starting point, because
     * `CampaignObjectiveResolver` runs immediately afterwards and re-derives it.
     *
     * That argument holds only while the resolver can classify. It bails when the platform's word is
     * not in `PlatformObjectiveMap` — which is exactly the case where the raw string got written —
     * so the unrecognised value was not a starting point at all. It was the final state.
     *
     * Production shows what that costs. Every campaign on this account carries `SALES`, Snapchat's
     * own word, in the canonical column; `CampaignObjective::tryFrom('SALES')` fails; every creative
     * therefore resolves to `ObjectiveFamily::Unknown`, and objective-aware KPI selection has been
     * silently off for the whole account.
     *
     * The raw value is not lost. `objective_platform_value` is where the platform's own word belongs,
     * and `CampaignObjectiveResolver` writes it there whether or not it could classify — including,
     * deliberately, when it could not.
     */
    private function seedObjective(ExternalCampaign $campaign): string
    {
        // `app()` rather than a constructor, matching how this action already reaches
        // `CampaignObjectiveResolver` a few lines below.
        $resolved = app(PlatformObjectiveMap::class)->resolve(
            (string) $campaign->provider,
            $campaign->objective,
        );

        return ($resolved ?? CampaignObjective::Other)->value;
    }

    private function availableName(ExternalCampaign $campaign): string
    {
        return mb_substr((string) $campaign->name, 0, 160);
    }

    /**
     * Re-derive the objective of every unified campaign this import touched (REPORT-OBJECTIVE-002).
     *
     * Outside the transaction on purpose: adopting an objective writes an audit row, and a sweep that
     * rolled back for an unrelated reason should not take the trail of what it decided with it.
     *
     * A platform can change a campaign's objective after it has been running — an advertiser
     * switching a campaign from traffic to sales mid-month is ordinary — and until this ran, the
     * classification was whatever it had been at first import. The resolver refuses to touch a
     * `manual` objective, so a person's correction survives every sweep.
     *
     * @param  list<string>  $unifiedCampaignIds
     */
    private function refreshObjectives(array $unifiedCampaignIds): void
    {
        if ($unifiedCampaignIds === []) {
            return;
        }

        $resolver = app(CampaignObjectiveResolver::class);

        UnifiedCampaign::withoutGlobalScopes()
            ->whereIn('id', array_unique($unifiedCampaignIds))
            ->each(fn (UnifiedCampaign $campaign) => $resolver->sync($campaign));
    }

    /**
     * @param  array<string, mixed>  $row
     */
    private static function scheduleDate(array $row, string $key, mixed $known): mixed
    {
        if (! array_key_exists($key, $row)) {
            return $known;
        }
        $value = $row[$key];
        if ($value === null || $value === '') {
            return $known;
        }
        try {
            $at = Carbon::parse((string) $value);
        } catch (Throwable) {
            return $known;
        }

        return $at->year < 2000 ? null : $at;
    }
}
