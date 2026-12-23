<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Services;

use Illuminate\Contracts\Database\Query\Builder as BuilderContract;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACCOUNT-SCOPE-ISOLATION-001 — the one rule for which stored rows a project may SHOW.
 *
 * ## The Owner's observation, and the ruling it produced
 *
 * «Campaigns/data from accounts other than the exact selected account being mixed into results.» A
 * project's selected accounts are its ACTIVE rows in `project_integration_bindings`. Every write path
 * honours that set; no reader did — every surface narrowed by tenant and project alone, so a row filed
 * under a project stayed in its totals for ever: after the operator deselected the account, after the
 * account was re-bound to another project, after a sync that predates assignment filed it there.
 *
 * The ruling: a row is visible in a project only while its account is ACTIVELY bound to that project.
 * Deselected history is never deleted — it is legitimate and it reappears the moment the account is
 * re-selected — but it is not this project's figure while the operator has said it is not.
 *
 * ## One rule, one predicate, applied per ROW
 *
 * The predicate is written against the row's OWN `project_id`, not against an ambient project, so it
 * holds in a single-project read and in a multi-project one alike (the client rollups, the alert
 * sweep, the digest). Two readings of it:
 *
 *   - visible: an ACTIVE binding exists for (this row's account, this row's project)
 *   - hidden: everything else — a binding to this project that is now inactive (deselected), an active binding to a DIFFERENT project
 *     (re-bound, and the rows belong to that project's totals), and an account that holds no binding at all. Those last rows are stored
 *     and inventoried by `integrations:scope-audit`, and selecting the account makes them readable; see UNBOUND_ROWS_VISIBLE
 *
 * Seeded and demo worlds get no exception. They select their accounts, as an operator does: `DemoAccountSelection`.
 *
 * ## A row with no account
 *
 * «No account» is not «a deselected account», and it is not one answer either. It is decided by what the row IS, not here:
 *
 *   - `daily_metrics`, `external_campaigns` and the commerce tables declare the column NOT NULL, so the case does not exist for them.
 *   - A lead typed in by a person was never read from a platform: `LeadVisibility::boundToItsProject` keeps it, in its own words.
 *   - A row hanging off no campaign keeps its visibility in `applyThroughCampaign` below: it never named an account to deselect.
 *   - An `entity_daily_metrics` row resolves through its campaign in `applyToEntityMetrics`.
 *   - `metric_sync_runs` and `external_creatives` go through `apply` and a NULL there stays hidden. Every product writer names the account
 *     (`AccountMetricsSyncer::sync`, `ImportExternalStructure`); what is left is a demo creative or history. A sync run with no account
 *     vouches for no account's freshness, and `apply` guards the creatives a launch may send to a platform: one with no account cannot
 *     be shown to belong to the account it would be sent to. The library still lists such a creative, through `applyThroughCampaign`.
 *
 * So `apply` has no NULL branch: adding one would make the one thing this predicate cannot authorise the one thing it always shows.
 *
 * ## Where the account is
 *
 * `daily_metrics`, `entity_daily_metrics`, `external_campaigns` and the commerce tables carry
 * `external_account_id`. Ad sets, ads, creatives and creative metrics carry none and resolve through
 * `external_campaigns`; the second method walks that join. An `entity_daily_metrics` row whose own
 * column is null is resolved through its campaign the same way.
 *
 * `BoundAccountVisibilityTest` holds the rule with two accounts on one connection, and a source guard
 * holds that every reader of those tables asks THIS class rather than restating the predicate.
 */
final class BoundAccountVisibility
{
    /**
     * Whether a row whose account holds NO binding record anywhere is shown.
     *
     * Decided by the Production inventory, not assumed. Such rows are either history filed before
     * assignment existed — legitimate, and hiding them would hide the evidence the cleanup decides on
     * — or a leak with no binding to catch it. `integrations:scope-audit` counts them as `unbound`
     * per project, provider and month; this is the one line to flip once that count has been read,
     * and `BoundAccountVisibilityTest` pins whichever reading is in force.
     *
     * READ on 2026-11-02 from the Production inventory (run 41493369348): exactly one such account exists — a Snapchat account of the
     * same tenant, 2026-08/09 history under one project, last synced 2026-09-23, never bound. The Owner's rule is deny by default along
     * Tenant -> Workspace -> Project -> Authorised Account, so a row with no binding is stored and inventoried, not read. Selecting the
     * account makes it readable again. Nothing is moved or removed.
     */
    public const UNBOUND_ROWS_VISIBLE = false;

    /**
     * Narrow a query on a table that carries `external_account_id` and `project_id` itself.
     *
     * @template T of BuilderContract
     *
     * @param  T  $query
     * @param  string  $table  the alias the columns are read from, e.g. `daily_metrics` or `m`
     * @return T
     */
    public static function apply(BuilderContract $query, string $table): BuilderContract
    {
        return $query->where(function ($q) use ($table): void {
            $account = "{$table}.external_account_id";
            $project = "{$table}.project_id";

            $q->whereExists(fn (Builder $b) => self::activeBinding($b, $account, $project))
                ->when(self::UNBOUND_ROWS_VISIBLE, fn ($w) => $w->orWhere(fn ($u) => $u->whereNotExists(fn (Builder $b) => self::anyBinding($b, $account))->whereNotExists(fn (Builder $b) => self::superseded($b, $account))));
        });
    }

    /**
     * Narrow a query on a table whose account is known only through `external_campaigns`.
     *
     * @template T of BuilderContract
     *
     * @param  T  $query
     * @param  string  $campaignColumn  the column naming `external_campaigns.id`, e.g. `t.external_campaign_id`
     * @param  string  $projectColumn  the row's own project column, e.g. `t.project_id`
     * @return T
     */
    public static function applyThroughCampaign(BuilderContract $query, string $campaignColumn, string $projectColumn): BuilderContract
    {
        return $query->where(function ($q) use ($campaignColumn, $projectColumn): void {
            $account = "(select c.external_account_id from external_campaigns c where c.id = {$campaignColumn})";

            $q->whereExists(fn (Builder $b) => self::activeBinding($b, $account, $projectColumn))
                ->when(self::UNBOUND_ROWS_VISIBLE, fn ($w) => $w->orWhere(fn ($u) => $u->whereNotExists(fn (Builder $b) => self::anyBinding($b, $account))->whereNotExists(fn (Builder $b) => self::superseded($b, $account))))
                /*
                 * A row that hangs off no campaign at all — an estimated demo creative, a row whose
                 * campaign was removed — resolves to no account, and no account is not a deselected
                 * account. It stays visible; the inventory reports it as `none`.
                 */
                ->orWhereRaw("{$campaignColumn} is null");
        });
    }

    /**
     * {@see applyThroughCampaign()} for a query that has already INNER-joined `external_campaigns`.
     *
     * The same rule over the same row: the join means the account is the joined campaign's own, and a row hanging off no campaign
     * cannot reach this predicate. Reading the column directly lets Postgres plan a semi-join. The correlated lookup it replaces
     * ran once per row of the whole metrics table (Production: 19,384 loops, 97 k buffers, to answer for 327 rows).
     *
     * @template T of BuilderContract
     *
     * @param  T  $query
     * @param  string  $campaignTable  the alias `external_campaigns` was inner-joined under
     * @param  string  $projectColumn  the row's own project column, e.g. `t.project_id`
     * @return T
     */
    public static function applyThroughJoinedCampaign(BuilderContract $query, string $campaignTable, string $projectColumn): BuilderContract
    {
        return $query->where(function ($q) use ($campaignTable, $projectColumn): void {
            $account = "{$campaignTable}.external_account_id";

            $q->whereExists(fn (Builder $b) => self::activeBinding($b, $account, $projectColumn))
                ->when(self::UNBOUND_ROWS_VISIBLE, fn ($w) => $w->orWhere(fn ($u) => $u->whereNotExists(fn (Builder $b) => self::anyBinding($b, $account))->whereNotExists(fn (Builder $b) => self::superseded($b, $account))));
        });
    }

    /**
     * Narrow a query on `unified_campaigns` to the campaigns this project may NAME.
     *
     * A unified campaign has no account of its own: it is the roll-up of external campaigns (and of metric rows) that do. It is
     * visible when it has no account link at all (a campaign nothing has synced into yet is nobody's but the project's), or when at
     * least one of its links is a visible one. A campaign whose every link belongs to a deselected account is that account's, and
     * its name is not the project's to show — a figure-less picker would otherwise list it.
     *
     * @template T of BuilderContract
     *
     * @param  T  $query
     * @param  string  $idColumn  the column naming `unified_campaigns.id`, e.g. `unified_campaigns.id` or `id`
     * @return T
     */
    public static function unifiedCampaigns(BuilderContract $query, string $idColumn = 'unified_campaigns.id'): BuilderContract
    {
        return $query->where(function ($q) use ($idColumn): void {
            $q->whereNotExists(fn (Builder $b) => $b->selectRaw('1')->from('external_campaigns as uvc')->whereColumn('uvc.unified_campaign_id', $idColumn))
                ->whereNotExists(fn (Builder $b) => $b->selectRaw('1')->from('daily_metrics as uvm')->whereColumn('uvm.unified_campaign_id', $idColumn))
                ->orWhereExists(fn (Builder $b) => $b->selectRaw('1')->from('external_campaigns as vc')
                    ->whereColumn('vc.unified_campaign_id', $idColumn)
                    ->tap(fn (Builder $w) => self::apply($w, 'vc')))
                ->orWhereExists(fn (Builder $b) => $b->selectRaw('1')->from('daily_metrics as vm')
                    ->whereColumn('vm.unified_campaign_id', $idColumn)
                    ->tap(fn (Builder $w) => self::apply($w, 'vm')));
        });
    }

    /**
     * Narrow a query on `entity_daily_metrics`, whose own account column is nullable and falls back to
     * the campaign the row names.
     *
     * @template T of BuilderContract
     *
     * @param  T  $query
     * @return T
     */
    public static function applyToEntityMetrics(BuilderContract $query, string $table): BuilderContract
    {
        return $query->where(function ($q) use ($table): void {
            $account = "COALESCE({$table}.external_account_id, (select c.external_account_id from external_campaigns c where c.id = {$table}.external_campaign_id))";
            $project = "{$table}.project_id";

            $q->whereExists(fn (Builder $b) => self::activeBinding($b, $account, $project))
                ->when(self::UNBOUND_ROWS_VISIBLE, fn ($w) => $w->orWhere(fn ($u) => $u->whereNotExists(fn (Builder $b) => self::anyBinding($b, $account))->whereNotExists(fn (Builder $b) => self::superseded($b, $account))));
        });
    }

    /** The set of account ids a project may currently show — for callers that hold a list rather than a query. */
    public static function activeAccountIds(string $projectId): array
    {
        return DB::table('project_integration_bindings')
            ->where('project_id', $projectId)
            ->where('is_active', true)
            ->distinct()
            ->pluck('external_account_id')
            ->map(static fn (mixed $id): string => (string) $id)
            ->values()
            ->all();
    }

    /**
     * The project's active bindings, account id => provider — what {@see activeAccountIds()} reads, with the provider beside each id so a
     * caller can tell an ad account from a store or a website without a second read (FULL-REACH-LINK-001).
     *
     * @return array<string, string>
     */
    public static function activeBindings(string $projectId): array
    {
        $out = [];
        foreach (DB::table('project_integration_bindings')
            ->where('project_id', $projectId)
            ->where('is_active', true)
            ->distinct()
            ->get(['external_account_id', 'provider']) as $row) {
            $out[(string) $row->external_account_id] = (string) $row->provider;
        }

        return $out;
    }

    private static function activeBinding(Builder $b, string $accountExpression, string $projectExpression): void
    {
        $b->selectRaw('1')
            ->from('project_integration_bindings as bav')
            ->whereRaw("bav.external_account_id = {$accountExpression}")
            ->whereRaw("bav.project_id = {$projectExpression}")
            ->where('bav.is_active', true);
    }

    /**
     * META-SAAS-APP-001 — an account row retired by a move between Meta apps. Its own rows never show: the account they belong to is now
     * read through the row it was folded into, and showing both would count one account twice.
     */
    private static function superseded(Builder $b, string $accountExpression): void
    {
        $b->selectRaw('1')
            ->from('external_accounts as bav_sup')
            ->whereRaw("bav_sup.id = {$accountExpression}")
            ->where('bav_sup.status', 'superseded');
    }

    private static function anyBinding(Builder $b, string $accountExpression): void
    {
        $b->selectRaw('1')
            ->from('project_integration_bindings as bav')
            ->whereRaw("bav.external_account_id = {$accountExpression}");
    }
}
