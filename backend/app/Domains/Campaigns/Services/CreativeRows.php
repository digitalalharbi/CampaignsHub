<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Services;

use App\Domains\Campaigns\Enums\CampaignObjective;
use App\Domains\Campaigns\Enums\CanonicalObjective;
use App\Domains\Campaigns\Enums\ObjectiveFamily;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Support\CreativeDemoPolicy;
use App\Domains\Campaigns\Support\CreativeKind;
use App\Domains\Campaigns\Support\Relevance;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Projects\Access\ProjectCapability;
use App\Domains\Projects\Access\ReachableProjects;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Lifecycle\LiveProjects;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Services\ClientScopeResolver;
use App\Models\User;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * §15.17, made structural — the ONE way a creative is selected and shaped, for every surface.
 *
 * ## Why this is a service and not four copies of a controller method
 *
 * The library, the dashboard's creative section, the client's executive summary and the client's
 * detailed report all answer questions about the same creatives. Each of them could have built its
 * own query — and each would then have had its own idea of what «this project's creatives in this
 * window» means. The first divergence would not announce itself: an operator would read one spend on
 * the dashboard, a client would read another in the report, and both pages would look correct.
 *
 * So the filtering, the ordering, the two-query metric fetch and the presentation live here, and the
 * controllers decide only WHICH ceiling to put in front of them:
 *
 *   - the operator's surfaces pass the signed-in user, and {@see applyReach()} applies the client
 *     ceiling their membership grants;
 *   - the client's report passes no user at all and applies the SHARE's ceiling instead, which is
 *     narrower by construction and cannot be widened by editing a URL.
 *
 * Nothing here consults `auth()` or the request. A service that reached for the current user would be
 * unusable on the one surface that has none, which is exactly the surface where a mistake is public.
 *
 * ## Two queries per page, whatever the page size
 *
 * {@see present()} fetches every figure for the whole page in one grouped query and the campaigns in
 * another. A thousand creatives cost the same as ten (§15.14). The previous window, when asked for,
 * is a third — not one per row.
 */
final class CreativeRows
{
    public function __construct(
        private readonly CreativeMetrics $metrics,
        private readonly CreativeResultAttribution $attribution,
        private readonly CreativeFatigue $fatigue,
        private readonly CreativePresenter $presenter,
    ) {}

    /**
     * The window a creative surface reads, defaulting to the last 30 days and never inverted.
     *
     * @return array{0: Carbon, 1: Carbon}
     */
    public function window(?string $from, ?string $to): array
    {
        $end = ($to !== null && trim($to) !== '') ? Carbon::parse($to) : Carbon::today();
        $start = ($from !== null && trim($from) !== '')
            ? Carbon::parse($from)
            : $end->copy()->subDays(29);

        return $start->greaterThan($end) ? [$end, $start] : [$start, $end];
    }

    /**
     * The ceiling an OPERATOR's read sits under, before a single filter is considered.
     *
     * The tenant scope is on the model; this adds the CLIENT ceiling, which the model cannot know
     * about. A manager confined to two clients must not reach a third client's creatives by asking
     * for them, and `reachableClientIds()` returns `[]` — not null — for anyone without an explicit
     * grant, so the fail-closed direction is the default rather than a special case.
     *
     * Applied to the query, never to the response: filtering rows out after fetching them is the
     * shape of leak that shows up in a total, a chart axis or a page count even when the list looks
     * right.
     */
    public function applyReach(mixed $query, ?User $user, string $capability = ProjectCapability::CAMPAIGNS_VIEW): void
    {
        /*
         * SEC-CLUSTER-2 — and the PROJECT ceiling, which the client ceiling below cannot express.
         *
         * A client scope says «this client»; it does not say which of that client's projects a person may
         * open. A member of project P1 asking the tenant-level library for `project_ids[]=P2` received P2's
         * creatives, spend and group data although `/projects/P2/creatives` refused them. The set comes from
         * `ProjectAbilities` — the same answer the project routes use — and merge/split ask for the stronger
         * `campaigns.manage`, exactly as the project route does.
         */
        app(ReachableProjects::class)->constrain($query, $user, 'project_id', $capability);
        // PROJECT-LIFECYCLE-001 — the cross-project library reads LIVE projects only (archived/deleted never aggregated).
        LiveProjects::whereProjectLive($query, 'project_id');

        $reach = app(ClientScopeResolver::class)->reachableClientIds($user);

        if ($reach === null) {
            return; // an explicit `clients.view_all` holder — never inferred from an empty scope.
        }

        $query->whereIn('project_id', function ($sub) use ($reach): void {
            $sub->select('id')->from('projects')->whereIn('client_workspace_id', $reach);
        });
    }

    /**
     * CREATIVE-DISPLAY-001 — keep the creatives with REAL activity inside [from, to].
     *
     * Real is a positive SPEND (PERIOD-SPEND-ONLY-001, Owner 2026-12-18: whatever the amount; impressions alone no longer qualify) at the creative's own grain, or at the grain of an ad that
     * carries it (not every platform reports per creative), or a `last_active_at` the platform stamped inside the window. A row of zeros is
     * a platform saying «nothing happened», and it does not make a creative active. Paused and archived creatives qualify when they delivered
     * inside the window; creatives whose only figures sit in an older period do not.
     */
    public function applyPeriodActivity(mixed $query, Carbon $from, Carbon $to): void
    {
        $query->where(function ($outer) use ($from, $to): void {
            $outer
                ->whereExists(function ($sub) use ($from, $to): void {
                    $sub->selectRaw('1')
                        ->from('creative_daily_metrics')
                        ->whereColumn('creative_daily_metrics.creative_id', 'external_creatives.id')
                        ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
                        // PERIOD-SPEND-ONLY-001 — a creative belongs to a period only if it SPENT in it, whatever the amount. Impressions or clicks on a day of zero spend are not a reason to list it; spend that could not be converted (NULL, original kept) is still spend.
                        ->where(function ($any): void {
                            $any->where('spend', '>', 0)
                                ->orWhere(fn ($withheld) => $withheld->whereNull('spend')->whereNotNull('spend_original'));
                        });
                })
                ->orWhereExists(function ($sub) use ($from, $to): void {
                    $sub->selectRaw('1')
                        ->from('external_ads')
                        ->whereColumn('external_ads.creative_id', 'external_creatives.id')
                        ->whereExists(function ($inner) use ($from, $to): void {
                            $inner->selectRaw('1')
                                ->from('entity_daily_metrics')
                                ->where('entity_type', 'ad')
                                ->whereColumn('entity_daily_metrics.entity_id', 'external_ads.id')
                                ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
                                ->where(function ($any): void {
                                    $any->where('spend', '>', 0)
                                        ->orWhere(fn ($withheld) => $withheld->whereNull('spend')->whereNotNull('spend_original'));
                                });
                        });
                })
                ->orWhereBetween('external_creatives.last_active_at', [$from->copy()->startOfDay(), $to->copy()->endOfDay()]);
        });
    }

    /**
     * REPORT-SOURCE-ISOLATION-001 — keep the creatives that ran under one of these ad accounts. One statement of the rule, for the
     * listing filter and for the guard that reads a stored report back.
     *
     * The account is the creative's own column, else its external campaign's. A creative that names neither is admitted only through a
     * campaign one of the accounts spent on, in the creative's own project. No account evidence at all is refused.
     *
     * @param  list<string>  $accountIds  never empty: an empty axis is «no bound», which the caller decides, not this predicate
     */
    public static function whereRanUnderAccounts(mixed $query, array $accountIds): void
    {
        $query->where(function ($outer) use ($accountIds): void {
            $outer
                ->whereIn(DB::raw('COALESCE(external_creatives.external_account_id, (select src_c.external_account_id from external_campaigns as src_c where src_c.id = external_creatives.external_campaign_id))'), $accountIds)
                ->orWhere(function ($viaMetrics) use ($accountIds): void {
                    $viaMetrics
                        ->whereNull('external_creatives.external_account_id')
                        ->whereNull('external_creatives.external_campaign_id')
                        ->whereExists(function ($sub) use ($accountIds): void {
                            $sub->selectRaw('1')
                                ->from('daily_metrics as src_dm')
                                ->whereColumn('src_dm.unified_campaign_id', 'external_creatives.campaign_id')
                                ->whereColumn('src_dm.project_id', 'external_creatives.project_id')
                                ->whereIn('src_dm.external_account_id', $accountIds);
                        });
                });
        });
    }

    /**
     * The filters, from a plain array rather than a request.
     *
     * An array because the client's report supplies filters that have already been intersected with
     * the share's ceiling — they arrive as data, not as query-string input, and a method that read
     * the request directly would have quietly re-admitted the untrusted original.
     *
     * @param  array<string, mixed>  $filters
     */
    public function applyFilters(mixed $query, array $filters): void
    {
        /*
         * ACCOUNT-SCOPE-ISOLATION-001 — a creative is this project's only while the account behind
         * its campaign is selected for the project. Applied here, at the one entry every listing
         * passes through — the library, the pulse, the comparison, the client's shared section, the
         * live link's content mode and the report's ads section — so all of them read one set.
         */
        BoundAccountVisibility::applyThroughCampaign($query, 'external_creatives.external_campaign_id', 'external_creatives.project_id');

        $list = static function (string $key) use ($filters): array {
            return array_values(array_filter((array) ($filters[$key] ?? []), static fn ($v): bool => $v !== null && $v !== ''));
        };

        // Singular and plural both accepted: the older callers send `provider[]`, the library sends
        // `providers[]`. One name would have been better; breaking the older one to get it would
        // have been worse.
        $columns = [
            'provider' => 'provider', 'providers' => 'provider',
            'format' => 'format', 'formats' => 'format',
            'status' => 'status', 'statuses' => 'status',
        ];

        foreach ($columns as $param => $column) {
            if (($values = $list($param)) !== []) {
                $query->whereIn($column, $values);
            }
        }

        /*
         * CREATIVE-COVERS-COVERAGE-001 — a creative belongs to EVERY campaign one of its ads ran in.
         *
         * A creative row is one per account and creative id, so when two campaigns run ads with the same creative
         * the row's own `campaign_id` names only the campaign imported last. Production 2026-11-07, the Owner's live
         * link: all 13 Meta creatives of the project were filed under «4Aug 2026- Sales», which has no figures,
         * while their ads ran — and spent — under «4Aug 2026- Sales -KSA». The link's ceiling is the campaigns with
         * figures, so every Meta creative fell outside it and Meta vanished from the report's content (0 of 800
         * rows) while its totals stood in the same report. The ads say where the creative ran; both are read.
         */
        if (($campaignIds = $list('campaign_ids')) !== []) {
            $query->where(function ($q) use ($campaignIds): void {
                $q->whereIn('external_creatives.campaign_id', $campaignIds)
                    ->orWhereExists(function ($sub) use ($campaignIds): void {
                        $sub->selectRaw('1')
                            ->from('external_ads as ran_in')
                            ->whereColumn('ran_in.creative_id', 'external_creatives.id')
                            ->whereIn('ran_in.unified_campaign_id', $campaignIds);
                    });
            });
        }

        /*
         * ENTITY-COVERS-ADSET-001 — an ad set's content is what its ads ran, not only what names the set itself.
         *
         * A creative's own `external_ad_set_id` is the set it was imported under last, and on Snapchat it is usually empty:
         * Production 2026-12-09, a Bardisi ad set whose ads ran a picture answered no content at all, so its popup drew no
         * cover. The same two roads as `campaign_ids` above: the creative's own column, or an ad of that set that ran it.
         */
        if (($adSetIds = $list('ad_set_ids')) !== []) {
            $query->where(function ($q) use ($adSetIds): void {
                $q->whereIn('external_creatives.external_ad_set_id', $adSetIds)
                    ->orWhereExists(function ($sub) use ($adSetIds): void {
                        $sub->selectRaw('1')
                            ->from('external_ads as ran_in_set')
                            ->whereColumn('ran_in_set.creative_id', 'external_creatives.id')
                            ->whereIn('ran_in_set.external_ad_set_id', $adSetIds);
                    });
            });
        }

        if (($projectIds = $list('project_ids')) !== []) {
            $query->whereIn('project_id', $projectIds);
        }

        /*
         * REPORT-SOURCE-ISOLATION-001 — a project bound is a bound on the creative's CAMPAIGN as well.
         *
         * `project_id` above is the creative's own filing. A creative filed under this project whose campaign belongs to
         * another one is content of that other project wearing this project's label, and listing it names that project's
         * campaign on a document about this one. Refused here, at the one entry every listing passes through.
         */
        if (($projects = $list('project_ids')) !== []) {
            $query->whereNotExists(function ($sub) use ($projects): void {
                $sub->selectRaw('1')
                    ->from('unified_campaigns as src_uc')
                    ->whereColumn('src_uc.id', 'external_creatives.campaign_id')
                    ->whereNotIn('src_uc.project_id', $projects);
            });
        }

        /*
         * REPORT-SOURCE-ISOLATION-001 — the ad ACCOUNT axis, which this filter never had.
         *
         * A report whose sources name accounts was bounded to them in every figure (`MetricsAggregator::forAccounts`) and in no
         * content list: the ads section carried every creative of the project, so a client's stored report showed the work of
         * an account the operator had not chosen. The account a creative ran under is its own column, else its external
         * campaign's; a creative with neither is admitted only through a campaign the account actually spent on, in the
         * creative's own project (the identifier space the live link's ceiling is resolved in). No account evidence at all is
         * refused: deny by default, as `BoundAccountVisibility` reads the same rows.
         */
        if (($accountIds = $list('account_ids')) !== []) {
            self::whereRanUnderAccounts($query, array_map(strval(...), $accountIds));
        }

        /*
         * CREATIVE-AD-RELATION-001 — filtered THROUGH the ads, not through a column that names one.
         *
         * This read `whereIn('external_ad_id', $ids)`, and that column holds whichever ad was
         * imported last. So filtering by any of the other ads carrying a creative returned nothing,
         * and filtering by the last one returned it — with no way to tell those two apart from the
         * result. `ads()` is the real relation, so every ad that carries the creative matches.
         */
        if (($adIds = $list('ad_ids')) !== []) {
            $query->whereHas('ads', fn ($q) => $q->whereIn('external_ads.external_id', $adIds));
        }

        /*
         * Named creatives and named groups are a UNION, and every other axis is an intersection.
         *
         * An operator building a client link picks «these four creatives, plus whatever is in this
         * group». Applied as two `whereIn`s that would mean «creatives that are in the list AND in
         * the group», which is almost always nothing — a link that silently shows an empty section
         * because two controls that read as additive were implemented as restrictive. Kept in one
         * nested clause so that the union cannot leak past the other filters.
         */
        $namedCreatives = $list('creative_ids');
        $namedGroups = $list('creative_group_ids');

        if ($namedCreatives !== [] || $namedGroups !== []) {
            $query->where(function ($q) use ($namedCreatives, $namedGroups): void {
                if ($namedCreatives !== []) {
                    $q->whereIn('id', $namedCreatives);
                }
                if ($namedGroups !== []) {
                    $namedCreatives === []
                        ? $q->whereIn('creative_group_id', $namedGroups)
                        : $q->orWhereIn('creative_group_id', $namedGroups);
                }
            });
        }

        /*
         * Exclusions, which are the one axis that is a UNION rather than an intersection.
         *
         * Everything above narrows by naming what is allowed; this narrows by naming what is not.
         * They compose in the same direction — an excluded id stays excluded however the other axes
         * move — which is why it is applied last and never merged into the allow-lists above.
         */
        if (($excluded = $list('excluded_creative_ids')) !== []) {
            $query->whereNotIn('id', $excluded);
        }

        // A client is reached through its projects; `external_creatives` has no client column, and
        // adding one would be a second place for the same fact to be wrong.
        if (($clients = $list('client_ids')) !== []) {
            $query->whereIn('project_id', function ($sub) use ($clients): void {
                $sub->select('id')->from('projects')->whereIn('client_workspace_id', $clients);
            });
        }

        $search = trim((string) ($filters['search'] ?? ''));
        if ($search !== '') {
            $query->where(function ($q) use ($search): void {
                $q->where('name', 'ilike', "%{$search}%")
                    ->orWhere('headline', 'ilike', "%{$search}%")
                    ->orWhere('body', 'ilike', "%{$search}%");
            });
        }

        /*
         * Creative TYPE, not the provider's format string — and now the SAME rule the card reads.
         *
         * This claimed to use «the same `str_contains` rule `CreativePresenter::kind()` uses» and did
         * not: it matched the format column alone, while the presenter falls back to the ASSETS when
         * the format is unhelpful. A Snapchat `SNAP_AD` carrying a film was «فيديو» on its card and
         * was removed by the Video filter — the owner's «no ads match this selection» over an estate
         * full of Snapchat videos. `CreativeKind` is that rule, once, in both spellings.
         */
        if (($kinds = $list('kinds')) !== []) {
            CreativeKind::scope($query, $kinds);
        }

        /*
         * CONTENT-FILTER-TRUTH-001 — a canonical objective expands into the raw ones it covers.
         *
         * The picker offered RAW provider objectives, so «المبيعات» meant the single raw value
         * `sales` and silently excluded every `conversions`, `add_to_cart` and `purchases` campaign —
         * while offering «التحويلات» as a competing choice beside it. Analytics moved to the five
         * product objectives long ago; Content never did, so the two surfaces disagreed about what an
         * objective is.
         *
         * Raw values still pass through untouched. Other callers send them — `CreativeAnalysisController`
         * builds peer sets from a campaign's own objective — and a canonical-only reader would break
         * them for no gain.
         */
        $objectives = self::expandObjectives($list('objectives'));
        $paths = $list('paths');

        if ($paths !== []) {
            // A path is a set of objectives, so it narrows to the objectives it contains — and when
            // an objective filter is also present, to the INTERSECTION of the two. Applying them as
            // separate `whereIn`s would have widened the result the moment both were used.
            $fromPaths = [];
            foreach (CampaignObjective::cases() as $case) {
                if (in_array($this->metrics->pathFor($case->value)->value, $paths, true)) {
                    $fromPaths[] = $case->value;
                }
            }

            $objectives = $objectives === [] ? $fromPaths : array_values(array_intersect($objectives, $fromPaths));

            // Both named and nothing satisfies both: match nothing, rather than falling through to
            // «no objective filter» and answering with everything.
            if ($objectives === []) {
                $objectives = ['__none__'];
            }
        }

        if ($objectives !== []) {
            $query->whereIn('campaign_id', function ($sub) use ($objectives): void {
                $sub->select('id')->from('unified_campaigns')->whereIn('objective', $objectives);
            });
        }
    }

    /**
     * One entry per selectable objective, with how many rows it reaches in the scope given.
     *
     * @return list<array{key: string, count: int}>
     */
    private static function objectiveFacets(Builder $scope): array
    {
        $counts = [];

        foreach (CanonicalObjective::selectable() as $canonical) {
            $counts[] = [
                'key' => $canonical->value,
                'count' => (clone $scope)
                    ->whereIn('campaign_id', function ($sub) use ($canonical): void {
                        $sub->select('id')->from('unified_campaigns')
                            ->whereIn('objective', $canonical->rawObjectives());
                    })
                    ->count(),
            ];
        }

        return $counts;
    }

    /**
     * One entry per creative shape, with how many rows it reaches in the scope given.
     *
     * The vocabulary is closed — `CreativeKind::ALL` — rather than distinct over what happens to be
     * synced: a filter that cannot NAME a shape hides every ad of it, and an operator would conclude
     * the account has no collection ads rather than that the picker has no word for them. The COUNT
     * is what says whether anything is behind each one.
     *
     * @return list<array{key: string, count: int}>
     */
    private static function kindFacets(Builder $scope): array
    {
        return array_map(
            static fn (string $kind): array => [
                'key' => $kind,
                'count' => (clone $scope)->where(fn ($q) => CreativeKind::scope($q, [$kind]))->count(),
            ],
            CreativeKind::FILTERABLE,
        );
    }

    /**
     * Canonical objectives become the raw values they cover; raw values are left alone.
     *
     * @param  list<string>  $objectives
     * @return list<string>
     */
    public static function expandObjectives(array $objectives): array
    {
        if ($objectives === []) {
            return [];
        }

        $out = [];

        foreach ($objectives as $value) {
            $canonical = CanonicalObjective::tryFrom((string) $value);

            /*
             * `Unknown` is a canonical case but not a selectable one, and expanding it here would let
             * a hand-written query reach every unclassified campaign through a word the picker never
             * offers. It is left to fall through as a raw value, which matches nothing.
             */
            if ($canonical !== null && in_array($canonical, CanonicalObjective::selectable(), true)) {
                foreach ($canonical->rawObjectives() as $raw) {
                    $out[] = $raw;
                }

                continue;
            }

            $out[] = (string) $value;
        }

        return array_values(array_unique($out));
    }

    /**
     * Ordering, including by a figure the row does not carry.
     *
     * Sorting by spend cannot be done on `external_creatives` — the figures live in
     * `creative_daily_metrics` and belong to the requested window. Done in PHP it would sort only the
     * page, which looks identical on page one and is wrong everywhere after it. A joined aggregate
     * over the SAME window keeps the sort and the pagination talking about the same numbers.
     */
    /**
     * CONTENT-OBJECTIVE-SORT-001 — which metric an objective is judged on.
     *
     * The owner's rule: «the automatic filter should be most orders if the objective is sales, most
     * clicks if it is engagement, most impressions if it is awareness, and so on for every objective».
     * Spend is the right order for «where is the money» and the wrong one for «what worked» — an
     * awareness campaign that spent most is not the creative that was SEEN most.
     *
     * Read from `ObjectiveFamily::headlineMetrics()` rather than from a table written here.
     * That list already answers «which number is the verdict for this family», ordered
     * most-important-first with `spend` leading every one because it is always the question, so the
     * leading RESULT is the second entry — which is how `ObjectivePerformance` already reads it.
     * A second objective→metric map is precisely the drift this codebase keeps writing guards against.
     *
     * The name is then resolved to something `creative_daily_metrics` can actually hold: `orders` is
     * `conversions` at this grain, as `CreativeMetrics` itself resolves it. A family whose result
     * lives only at AD grain — `leads`, `installs` — has nothing to sort by here and falls back to
     * spend, because an order by a column that does not exist is an order by nothing.
     */
    public function objectiveSortMetric(?string $objective): string
    {
        /*
         * A caller may name either a FAMILY («sales») or a platform objective
         * («OUTCOME_SALES»), because the library's filter carries one and a campaign row the other.
         * Both resolve through the canonical pair rather than through a list written here.
         */
        $family = ObjectiveFamily::tryFrom((string) $objective)
            ?? CampaignObjective::tryFrom((string) $objective)?->family()
            ?? ObjectiveFamily::Unknown;

        /*
         * An objective nobody stated is ordered by SPEND, not by whatever `Unknown`'s list happens to
         * lead with. The rule here is «the metric this objective is judged on», and an unknown
         * objective is judged on nothing — so the order falls back to the one figure that is always
         * the question, which is what `headlineMetrics()`' own docblock says spend is.
         */
        if ($family === ObjectiveFamily::Unknown) {
            return 'spend';
        }

        $leading = $family->headlineMetrics()[1] ?? 'spend';

        /* `orders` is `conversions` one grain down — the same resolution `CreativeMetrics` makes. */
        $leading = $leading === 'orders' ? 'conversions' : $leading;

        /*
         * OBJECTIVE-RESULT-001 — a traffic campaign now LEADS with landing page views, and its result
         * is visits where they were measured, else clicks. A library ORDER is one key for every ad,
         * and at the ad grain landing page views are reported for some platforms only — ordering by
         * them would sink every ad of a platform that never sends them as if it had none. Clicks are
         * the unit every traffic ad shares, so the library keeps ordering by them.
         */
        if ($leading === 'landing_page_views') {
            $leading = 'clicks';
        }

        return in_array($leading, self::SORTABLE, true) ? $leading : 'spend';
    }

    public function applySort(mixed $query, ?string $sort, Carbon $from, Carbon $to, ?string $objective = null): mixed
    {
        $sort = (string) $sort;

        /*
         * `auto` is the objective's own metric, and everything else about the order is unchanged:
         * measured first, then the result, then spend to break its ties, then the running state.
         */
        if ($sort === 'auto') {
            return $this->applyMeasuredFirst($query, $this->objectiveSortMetric($objective), $from, $to, runningFirst: true);
        }

        /*
         * The project whose creatives are being ranked, for the demo policy below.
         *
         * Read from the active project context rather than threaded through every caller: this
         * method is reached from the library, the picker and the report builder, and the question is
         * about the scope they all share.
         */
        $projectId = app(ProjectContext::class)->projectId();
        $metric = self::SORTABLE;

        /*
         * CONTENT-OBJECTIVE-SORT-001 — a RATE is not a sum, and the owner asked for one by name.
         *
         * «Engagement rate» is the one metric in his list that no column holds. It is computed over
         * the WINDOW's totals — `SUM(engagements) / SUM(impressions)` — rather than as an average of
         * daily rates, because averaging days weights a day with ten impressions the same as one with
         * ten thousand, and a creative that served once at 100% would lead the library.
         *
         * No impressions is no RATE, never a zero one: a zero would read as «nobody engaged» about a
         * creative nobody was shown. `NULLIF` makes the division null and `NULLS LAST` puts it where
         * an unknown belongs, which is the same treatment every other unmeasured figure gets here.
         */
        if ($sort === 'engagement_rate') {
            $projectId = app(ProjectContext::class)->projectId();

            $rates = DB::table('creative_daily_metrics')
                ->select('creative_id')
                ->selectRaw('SUM(engagements)::numeric / NULLIF(SUM(impressions), 0) AS sort_total')
                ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
                ->where(fn ($q) => app(CreativeDemoPolicy::class)->applyToProject($q, 'creative_daily_metrics', $projectId))
                ->groupBy('creative_id');

            return $query
                ->leftJoinSub($rates, 'sorted', 'sorted.creative_id', '=', 'external_creatives.id')
                ->select('external_creatives.*')
                ->orderByRaw('sorted.sort_total DESC NULLS LAST')
                ->orderBy('external_creatives.name')
                ->orderBy('external_creatives.id');
        }

        /*
         * CONTENT-MEASURED-FIRST-001 — an explicit metric sort obeys the same rule the automatic one
         * does, and for the same reason.
         *
         * This used to be its own ordering: `SUM(metric) DESC NULLS LAST` then `id`. Observed on a
         * real library, ordering by `engagements` where no creative had any made every total null, so
         * every row tied and fell to `id` — and three creatives with NO figures of any kind came out
         * above ones that had spent thousands, in an order a UUID decided. That is the owner's
         * original complaint arriving through a different door.
         *
         * One ordering serves all three now — `relevance`, `auto` and an explicitly chosen metric —
         * so they cannot drift into disagreeing about what «measured» means, and a metric the window
         * is silent about falls to spend rather than to an identifier.
         */
        if (in_array($sort, $metric, true)) {
            return $this->applyMeasuredFirst($query, $sort, $from, $to);
        }

        return match ($sort) {
            'name' => $query->orderBy('name')->orderBy('id'),
            /*
             * CONTENT-MEASURED-FIRST-001 / ENTITY-RELEVANCE-ORDERING-001 — what the window MEASURED,
             * then what spent most, then what is running, then a key that cannot move.
             *
             * ## The running-state used to come first, and that was the defect the owner found
             *
             * A creative that had not delivered in over a year, with no metric row of any kind in the
             * window, sits in the «idle» bucket — and idle outranks «stopped», so it was placed above
             * a paused creative that had actually spent 2,704.50 in the same window. Measured on a
             * real library: position 3 «Old untouched active», nothing at all; position 4 «Bundle
             * Carousel», 2,704.50 across 6,010 impressions.
             *
             * On a page whose purpose is putting budget where it performs, that tells an operator the
             * thing nothing is known about matters more than the thing the money went to. It also
             * reads as a DATA fault rather than an ordering one: dead content at the top of a
             * performance list makes a reader stop trusting the figures beside it.
             *
             * So measurement leads. A creative the window holds a figure for ranks above one it holds
             * nothing for, whatever either status says; within the measured, spend decides descending,
             * because continuous management moves budget toward what performs and spend order is
             * therefore performance order; within the unmeasured — everything we cannot rank — the
             * previous reading applies unchanged.
             *
             * A reported ZERO is measurement. «The platform told us this spent nothing» and «the
             * platform told us nothing» are different facts, and `measured` counts ROWS rather than
             * money so the first keeps its place ahead of the second.
             *
             * The library's default was `last_active_at DESC`, which is recency and not relevance:
             * a paused campaign's creative that delivered yesterday sorted above a serving creative
             * whose last figure was three days old, so the first thing an operator saw was work they
             * could do nothing about. This is the same three-state reading the campaigns workspace
             * uses, expressed in SQL because this listing is paged by the database — ordering one page
             * in the browser would reorder that page and misstate the listing.
             *
             * The two constants come from `Relevance`, which a guard holds equal to the TypeScript
             * rule. The spend tiebreak reuses the metric join above rather than a second query, and
             * the id is last for the reason every ordering here ends with it: ties repeat and skip
             * rows across pages.
             */
            'relevance' => $this->applyMeasuredFirst($query, 'spend', $from, $to, runningFirst: true),
            'oldest' => $query->orderBy('first_seen_at')->orderBy('id'),
            /*
             * SNAP-CREATIVE-METRICS-LIVE-001 — NULLS LAST, and it is not a refinement.
             *
             * PostgreSQL sorts NULLs FIRST under `DESC`. `last_active_at` is null for every creative
             * that has never delivered, so the moment `UpsertCreativeDailyMetrics` began writing the
             * column, the default order would have opened the library on the creatives with no
             * delivery and pushed the ones that ran below them — the same empty first page, arrived
             * at by the opposite route.
             */
            default => $query
                ->orderByRaw('external_creatives.last_active_at DESC NULLS LAST')
                ->orderByRaw('external_creatives.last_synced_at DESC NULLS LAST')
                /*
                 * ENTITY-RELEVANCE-ORDERING-001 — the tie is the NORMAL case, so break it readably.
                 *
                 * Both keys above are facts about delivery and about syncing, and a freshly
                 * connected account has neither: `last_active_at` is null for everything that has
                 * never delivered, and `last_synced_at` is identical across everything one sync
                 * batch wrote in one run. So the whole first page tied and fell through to `id` —
                 * a UUID, which is deterministic and meaningless. The library opened in an order
                 * nobody could predict, follow, or scan for a creative they knew the name of.
                 *
                 * The name goes BEFORE `id` rather than instead of it. Two creatives can share a
                 * name and on this product routinely do — one film uploaded to two platforms
                 * carries one name — so the name alone is not a stable sort, and an ordering with
                 * ties repeats and skips rows across pages.
                 */
                ->orderBy('external_creatives.name')
                ->orderBy('external_creatives.id'),
        };
    }

    /**
     * Shape a page of creatives with their figures — TWO queries for the whole page, never per row.
     *
     * @return list<array<string, mixed>>
     */
    /**
     * ANALYTICS-FILTER-TRUTH-001 — which of these creatives carry a given fatigue verdict.
     *
     * The library's health filter is the one filter that cannot be expressed in SQL: the verdict is
     * an ASSESSMENT over two windows, not a stored column, and `CreativeAnalysisController` used to
     * reach for the only option that looked available — paginate, present the page, then filter the
     * array. That narrowed a page rather than the library: a matching creative anywhere past the
     * first twenty-four was invisible, `total` became the count of what survived one page, and «no
     * results» and «none on this page» became the same sentence.
     *
     * The assessment does not need the models, only the figures, so the whole candidate scope can be
     * judged from the SAME two grouped queries `present()` already makes — one for the window and
     * one for the window before it — whatever the scope's size. Two queries for thirty creatives and
     * two for three thousand; the expensive part, building the cards, then runs on one page of them.
     *
     * The order of `$ids` is preserved, because it is the reader's chosen sort and the pagination
     * that follows is a slice of this answer.
     *
     * @param  list<string>  $ids  every candidate, in the order the reader asked for
     * @return list<string> those whose verdict is `$status`, in that same order
     */
    public function idsWithFatigueStatus(array $ids, Carbon $from, Carbon $to, string $status): array
    {
        if ($ids === []) {
            return [];
        }

        $figures = $this->metrics->forCreatives($ids, $from, $to);

        /* The comparison window, computed exactly as `present()` computes it — one rule, not two. */
        $days = $from->diffInDays($to) + 1;
        $prevTo = $from->copy()->subDay();
        $previous = $this->metrics->forCreatives($ids, $prevTo->copy()->subDays($days - 1), $prevTo);

        $matching = [];

        foreach ($ids as $id) {
            $verdict = $this->fatigue->assess($figures[$id] ?? ['active_days' => 0], $previous[$id] ?? null);

            if (($verdict['status'] ?? null) === $status) {
                $matching[] = $id;
            }
        }

        return $matching;
    }

    /**
     * The same creatives, as a TABLE ROW rather than a card — REPORT-CREATIVE-TRUTH-001 §D.
     *
     * ## Why this exists beside `present()`
     *
     * A presented row carries a preview envelope, the platform's ad objects, a headline-metric
     * layout and a delivery fact. Every one of those is drawn by a card and none of them by a table
     * of names and figures — and a report's roster is stored in a snapshot, parsed on every open and
     * carried into a PDF. Presenting four thousand creatives to render four thousand table rows is
     * how a bound came to exist on the one list a reader is owed in full.
     *
     * So this reads the SAME figures through the SAME service — `CreativeMetrics::forCreatives`, one
     * query for the whole set, the identical money-truth projection — and shapes nine fields. A
     * second metrics pipeline is exactly what the requirement forbids, and this is not one: it is
     * the same numbers with the decoration left off.
     *
     * ## What it deliberately does not carry
     *
     * No preview, so nothing here can leak a signed URL into a stored document that outlives it. No
     * campaign name, which a client report must not print. No `ads`, which is internal ids end to
     * end. The ranked lists above the roster keep all of it, because that is the section where the
     * picture is the point.
     *
     * @param  Collection<int, ExternalCreative>  $creatives
     * @return list<array<string, mixed>>
     */
    public function lean(mixed $creatives, Carbon $from, Carbon $to, bool $withPreview = false): array
    {
        $ids = array_map('strval', $creatives->modelKeys());

        if ($ids === []) {
            return [];
        }

        $figures = $this->metrics->forCreatives($ids, $from, $to);

        $campaigns = UnifiedCampaign::query()
            ->whereIn('id', $creatives->pluck('campaign_id')->filter()->unique()->values()->all())
            ->get(['id', 'objective'])
            ->keyBy('id');

        $out = [];

        foreach ($creatives as $creative) {
            $id = (string) $creative->getKey();
            $objective = $creative->campaign_id === null ? null : $campaigns->get($creative->campaign_id)?->objective;

            $out[] = [
                'id' => $id,
                /* The client-facing name where one is set — the same resolution `card()` makes. */
                'name' => (string) ($creative->client_display_name ?: $creative->name),
                'provider' => $creative->provider,
                'format' => $creative->format,
                'objective' => $objective,
                'metrics' => $figures[$id] ?? null,
            ];

            /*
             * REPORT-CREATIVE-MEDIA-001 — the media, only where it is not being STORED.
             *
             * The paragraph above explains why this list carries no preview: a snapshot outlives a
             * signed URL and must not carry a credential into a client's document. That reasoning
             * is about STORING one, and the live link stores nothing — it is built on every open.
             *
             * Resolving it here rather than afterwards avoids loading every creative a SECOND time:
             * they are already in hand at this point, and attaching the media after the fact
             * re-queried and re-hydrated all of them — 1,539 rows on the owner's own report, every
             * open.
             *
             * On the sixty-creative seed nothing here is measurable: 701ms with no media, 770ms
             * attaching it afterwards, 778ms doing it in the builder, against a within-run spread
             * of 60-70ms. So this is a removed redundancy and NOT a speed-up — sixty rows cannot
             * show one either way, and the first draft of this comment claimed a per-creative cost
             * that the numbers do not support.
             */
            if ($withPreview) {
                $out[count($out) - 1]['preview'] = $this->presenter->preview($creative);
            }
        }

        return $out;
    }

    public function present(mixed $creatives, Carbon $from, Carbon $to, bool $withFatigue, bool $withPrevious = false): array
    {
        $ids = array_map('strval', $creatives->modelKeys());
        if ($ids === []) {
            return [];
        }

        $figures = $this->metrics->forCreatives($ids, $from, $to);

        $previous = [];
        if ($withFatigue || $withPrevious) {
            $days = $from->diffInDays($to) + 1;
            $prevTo = $from->copy()->subDay();
            $previous = $this->metrics->forCreatives($ids, $prevTo->copy()->subDays($days - 1), $prevTo);
        }

        $campaigns = UnifiedCampaign::query()
            ->whereIn('id', $creatives->pluck('campaign_id')->filter()->unique()->values()->all())
            ->get(['id', 'name', 'objective'])
            ->keyBy('id');

        $accounts = $this->accountsFor($creatives);

        /*
         * CREATIVE-PRESENTER-ADS-BACKEND-001 — one query for every creative's ads, not one each.
         *
         * `card()` now reads `$creative->ads`, and this loop calls it once per row. Left to lazy
         * loading that is a query per creative: `CreativePulseApiTest` caught it immediately —
         * «two hundred creatives cost the same queries as two» is exactly the guard for this, and
         * two hundred creatives had become two hundred extra round trips.
         *
         * `loadMissing` rather than `load`: the caller may already have eager-loaded the relation,
         * and re-loading it would throw the saving away for a second identical query.
         */
        $creatives->loadMissing('ads');

        /*
         * CONTENT-AD-DELIVERED-001 — did this creative's AD run, even though the creative has no
         * figures of its own?
         *
         * Production has 35 creatives in exactly that state: the platform reports the ad and never
         * names the creative. Without this the card falls to «لم يعمل خلال هذه الفترة», which is a
         * false statement about a creative that was live — and false in the expensive direction,
         * because an operator reads it and leaves a running creative alone.
         *
         * One query for the page, not one per row. It answers a question about the AD and is
         * reported as such: no ad figure is copied onto the creative, and nothing here reaches the
         * KPI grid. It only decides WHICH SENTENCE an empty card gets.
         */
        $adDelivered = array_fill_keys(
            DB::table('external_ads')
                ->whereIn('creative_id', $ids)
                ->whereIn('id', function ($sub) use ($from, $to): void {
                    $sub->select('entity_id')
                        ->from('entity_daily_metrics')
                        ->where('entity_type', 'ad')
                        ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()]);
                })
                ->distinct()
                ->pluck('creative_id')
                ->map(static fn (mixed $v): string => (string) $v)
                ->all(),
            true,
        );

        /*
         * CREATIVE-GRAIN-TRUTH-001 — which campaigns' results never reached creative grain.
         *
         * One query for the page. A campaign that reported sales while every creative under it
         * reports zero did not break the attribution down, and the zero is the platform saying «not
         * at this grain». Publishing it as a result is what put «الطلبات 0» under a campaign
         * reading 5x.
         *
         * Nothing is allocated downward here — see the service. This only decides whether the
         * question can be answered, and where it cannot the row says so instead of printing a zero.
         */
        $unattributed = $this->attribution->unattributedCampaigns(
            $creatives->pluck('campaign_id')->filter()->unique()->map(static fn (mixed $v): string => (string) $v)->values()->all(),
            $from,
            $to,
        );

        $out = [];
        foreach ($creatives as $creative) {
            $id = (string) $creative->getKey();
            $campaign = $creative->campaign_id === null ? null : $campaigns->get($creative->campaign_id);
            $objective = $campaign?->objective;
            $resultsNotAttributable = $creative->campaign_id !== null && isset($unattributed[(string) $creative->campaign_id]);

            $row = $this->presenter->card($creative, $campaign);
            /*
             * CONTENT-BROWSER-PARITY-001 — WHICH ad account ran this, named on the row.
             *
             * A project reads more than one account, and «which of ours was this on» is a question
             * the library could not answer: the column did not exist, so two creatives with the same
             * name under two accounts were indistinguishable. It is also the axis
             * ACCOUNT-SCOPE-ISOLATION-001 is about, and a reader who cannot see it cannot check the
             * isolation they are being promised.
             *
             * Null where the creative carries no external campaign, which is real: a creative can be
             * imported before its campaign is linked.
             */
            $row['ad_account'] = $creative->external_campaign_id === null
                ? null
                : ($accounts[(string) $creative->external_campaign_id] ?? null);
            $row['objective'] = $objective;
            $row['path'] = $this->metrics->pathFor($objective)->value;
            /*
             * CONTENT-KPI-AVAILABILITY-001 — the row's OWN figures decide which of the family's
             * metrics the card promises. A sales creative whose platform reports no revenue at
             * creative grain is not helped by a cell reserved for revenue.
             */
            $row['headline_metrics'] = $this->metrics->headline($objective, $figures[$id] ?? null, $resultsNotAttributable);
            $row['metrics'] = $figures[$id] ?? null;
            /*
             * Stated on the row rather than inferred from an absence: a surface has to tell «the
             * platform does not break this down» apart from «this metric is not part of the
             * objective», and only one of those is worth a sentence to the reader.
             */
            $row['results_not_attributable'] = $resultsNotAttributable;
            // A fact about the AD, named as one — see CONTENT-AD-DELIVERED-001.
            $row['ad_delivered'] = isset($adDelivered[$id]);

            if ($withFatigue) {
                $row['fatigue'] = $this->fatigue->assess($figures[$id] ?? ['active_days' => 0], $previous[$id] ?? null);
            }

            /*
             * The previous period's figures, on the row, for the dashboard and the report only.
             *
             * «Fastest growing» is a comparison, and the comparison has to be made where the two
             * periods are both in hand. The library does not carry this — a page of 24 cards would
             * double its payload for a figure no card shows.
             */
            if ($withPrevious) {
                $row['previous'] = $previous[$id] ?? null;
            }

            $out[] = $row;
        }

        return $out;
    }

    /**
     * The external ids of every ad reachable from these creatives — CREATIVE-AD-RELATION-001.
     *
     * Read from `external_ads` through the real relation rather than from
     * `external_creatives.external_ad_id`, which holds one ad per creative and so offered a list
     * that was really a count of creatives: 1,451 values on the live Snapchat account where 5,706
     * ads exist, with every ad but the last of each creative unselectable.
     *
     * @param  Closure(): Builder  $base  a fresh bounded query, same contract as `filterOptions`
     * @return list<array{value:string,label:string}> the ad ids to filter by, each with the name a person reads
     */
    private function adExternalIds(Closure $base): array
    {
        $creativeIds = $base()->distinct()->pluck('id')->all();

        if ($creativeIds === []) {
            return [];
        }

        /*
         * CREATIVE-FRONTEND-ADS-001 — an ad filter that offers ids is not a control.
         *
         * This returned bare `external_id` strings and the select rendered them as their own
         * labels, so narrowing the library by ad meant choosing between a column of provider ids
         * that say nothing about which ad they are. The NAME is what somebody recognises; the id is
         * what the filter must send, and both fit in one option.
         *
         * The id remains the value, deliberately: names are not unique and a name is not an
         * address. An ad the platform left unnamed falls back to its id rather than to an empty row.
         */
        return ExternalAd::query()
            ->whereIn('creative_id', $creativeIds)
            ->orderBy('external_id')
            ->get(['external_id', 'name'])
            ->unique('external_id')
            ->map(static fn (ExternalAd $ad): array => [
                'value' => (string) $ad->external_id,
                'label' => $ad->name !== null && $ad->name !== ''
                    ? (string) $ad->name
                    : (string) $ad->external_id,
            ])
            ->values()
            ->all();
    }

    /**
     * What the filter controls may offer — derived from the rows in reach, never from a fixed list.
     *
     * A select populated from an enum offers platforms this project has never run and campaigns it
     * does not have: every one of those is a control that returns an empty list, which reads as «no
     * data» rather than «nothing was ever going to match». The two exceptions are deliberate —
     * marketing paths and fatigue states are a closed vocabulary this system defines, not a
     * reflection of what happens to be synced, and an operator needs to see «Fatigued» in the list to
     * know the concept exists even in a week when nothing is.
     *
     * @param  Closure(): Builder  $base  a FRESH bounded query each call — the options are read with
     *                                    several independent aggregates, and reusing one builder
     *                                    would accumulate their clauses onto each other.
     * @return array<string, mixed>
     */
    public function filterOptions(Closure $base, array $active = [], bool $withAds = true): array
    {
        /*
         * CONTENT-FILTER-TRUTH-001 — an axis is counted under the OTHER filters, never its own.
         *
         * «Never show a selectable option that is known to have zero matching rows without clearly
         * disabling or stating it.» A count that included the axis's own filter would read 0 for every
         * choice the reader has not made, which is the opposite of useful; excluding it answers the
         * question a picker is actually asked — «if I chose this instead, what would I get».
         */
        $scoped = function (string $without) use ($base, $active) {
            $q = $base();
            $this->applyFilters($q, array_diff_key($active, [$without => null]));

            return $q;
        };
        $distinct = static fn (string $column): array => $base()
            ->whereNotNull($column)
            ->distinct()->orderBy($column)->pluck($column)->map(static fn ($v): string => (string) $v)->all();

        $campaignIds = $base()->whereNotNull('campaign_id')->distinct()->pluck('campaign_id')->all();

        $campaigns = $campaignIds === [] ? collect() : UnifiedCampaign::query()
            ->whereIn('id', $campaignIds)->orderBy('name')->get(['id', 'name', 'objective']);

        $projectIds = $base()->distinct()->pluck('project_id')->all();

        $projects = $projectIds === [] ? collect() : DB::table('projects')
            ->whereIn('id', $projectIds)->orderBy('name')
            ->get(['id', 'name', 'client_workspace_id']);

        $clients = $projects->pluck('client_workspace_id')->filter()->unique()->values()->all();

        return [
            'providers' => $distinct('provider'),
            'formats' => $distinct('format'),
            'statuses' => $distinct('status'),
            /*
             * The shapes the UI groups by, in the same vocabulary `CreativePresenter::kind()` uses.
             *
             * CONTENT-PREVIEW-SHAPES-001 added collection and catalog. Listing them here is not
             * cosmetic: a filter that cannot name a shape is a filter that hides every ad of it, and
             * an operator would conclude the account has no collection ads rather than that the
             * picker has no word for them.
             */
            'kinds' => self::kindFacets($scoped('kinds')),
            'campaigns' => $campaigns->map(static fn ($c): array => [
                'id' => (string) $c->id, 'name' => $c->name, 'objective' => $c->objective,
            ])->all(),
            'ad_sets' => $distinct('external_ad_set_id'),
            /*
             * CREATIVE-AD-RELATION-001 — the ads themselves, not `distinct('external_ad_id')`.
             *
             * That column carries one ad per creative, so the option list was really a count of
             * CREATIVES wearing an ad's name: on the live Snapchat account it offered 1,451 values
             * where 5,706 ads exist, and every ad but the last of each creative was unselectable.
             */
            /*
             * CONTENT-LIBRARY-LIGHT-001 (Owner 2026-12-01, «مكتبة المحتوى ثقيلة بالتحميل») — measured on Production: this
             * list was 3,427 ads and 310 KB of a 547 KB page of 25 creatives, read again on every page turn. A caller that
             * does not need the ad picker (no campaign or ad set chosen) asks without it and gets an empty list.
             */
            'ads' => $withAds ? $this->adExternalIds($base) : [],
            /*
             * The five PRODUCT objectives, each with what it can actually reach — never the raw
             * provider values.
             *
             * This was `distinct('objective')`, so the picker offered whatever the platforms happened
             * to write: «التحويلات» stood beside «المبيعات» as though a reader had to choose between
             * a conversion and a sale. Raw objectives are an internal normalisation fact; the
             * vocabulary a person filters by is the one Analytics already uses.
             */
            'objectives' => self::objectiveFacets($scoped('objectives')),
            /*
             * «المسار التسويقي» is GONE from this surface — ANALYTICS-OBJECTIVE-SYSTEM-001.
             *
             * It was a second primary control over the same server axis: it never filtered anything
             * itself, it expanded into objectives and sent them on the objective filter. A reader was
             * asked one question twice and could be shown «التحويل والمبيعات» and «المبيعات» at once,
             * as if they were alternatives. The key is absent rather than empty, so a control built
             * from it cannot render at all.
             */
            'projects' => $projects->map(static fn ($p): array => [
                'id' => (string) $p->id, 'name' => $p->name,
                'client_id' => $p->client_workspace_id === null ? null : (string) $p->client_workspace_id,
            ])->values()->all(),
            'clients' => $clients === [] ? [] : DB::table('client_workspaces')
                ->whereIn('id', $clients)->orderBy('name')->get(['id', 'name'])
                ->map(static fn ($c): array => ['id' => (string) $c->id, 'name' => $c->name])->all(),
            'health' => [
                CreativeFatigue::IMPROVING, CreativeFatigue::STABLE, CreativeFatigue::WATCH,
                CreativeFatigue::FATIGUED, CreativeFatigue::INSUFFICIENT,
            ],
        ];
    }

    /**
     * The metrics a creative listing may be ordered by — every one a column this grain holds.
     *
     * `conversions` is what the product calls «orders» at this grain; `engagements`, `reach`,
     * `video_views`, `purchases` and `landing_page_views` were already written on every row and had
     * no way of being asked for, which is the owner's «add filters by clicks, impressions,
     * engagement rate or orders» in the places it could be answered honestly.
     *
     * @var list<string>
     */
    private const SORTABLE = [
        'spend', 'impressions', 'clicks', 'conversions', 'revenue',
        'engagements', 'reach', 'video_views', 'purchases', 'landing_page_views',
    ];

    /**
     * CONTENT-MEASURED-FIRST-001 — the one ordering, with the deciding metric handed in.
     *
     * `relevance` and `auto` are the same rule reading a different column, so they are the same code
     * reading a different column: measured first, then the metric that decides this objective, then
     * spend to break its ties, then what is running, then a name a reader can scan.
     *
     * Why measurement leads is recorded where the owner found it: a creative with no figure of any
     * kind in the window sat in the «idle» bucket and outranked a paused creative that had spent
     * 2,704.50 in the same window, because the status bucket used to come first. On a page whose
     * purpose is putting budget where it performs, that says the thing nothing is known about matters
     * more than the thing the money went to — and it reads as a data fault rather than an ordering
     * one, which is what makes a reader stop trusting the figures beside it.
     *
     * `measured_rows` counts ROWS, not money: «the platform told us this spent nothing» and «the
     * platform told us nothing» are different facts, and `SUM()` cannot tell them apart.
     *
     * @param  string  $metric  a key from {@see SORTABLE}; the caller resolves the objective
     */
    private function applyMeasuredFirst(
        mixed $query,
        string $metric,
        Carbon $from,
        Carbon $to,
        bool $runningFirst = false,
    ): mixed {
        $metric = in_array($metric, self::SORTABLE, true) ? $metric : 'spend';
        $projectId = app(ProjectContext::class)->projectId();

        $totals = DB::table('creative_daily_metrics')
            ->select('creative_id')
            ->selectRaw('SUM('.$metric.') AS sort_total')
            /* Spend breaks the result's ties, so the order is total rather than arbitrary. */
            ->selectRaw('SUM(spend) AS sort_spend')
            ->selectRaw('COUNT(*) AS measured_rows')
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
            /* Relevance is a figure, and seeded figures are not this customer's. */
            ->where(fn ($q) => app(CreativeDemoPolicy::class)->applyToProject($q, 'creative_daily_metrics', $projectId))
            ->groupBy('creative_id');

        return $query
            ->leftJoinSub($totals, 'sorted', 'sorted.creative_id', '=', 'external_creatives.id')
            ->select('external_creatives.*')
            ->orderByRaw('CASE WHEN COALESCE(sorted.measured_rows, 0) > 0 THEN 0 ELSE 1 END')
            /*
             * CONTENT-BROWSER-PARITY-001 — what is RUNNING leads what has stopped, above the metric.
             *
             * The owner: «يجب أن تكون المحتويات التي لا تعمل أن تبقى آخر المحتويات». This clause
             * already existed and sat FOURTH, below the metric and below spend — which in practice
             * meant it almost never fired, because a metric and a spend rarely tie. So a paused
             * creative with the period's highest spend led a page whose reader can do nothing about
             * it, and the instruction looked unimplemented because, in effect, it was.
             *
             * ## This does NOT revert CONTENT-MEASURED-FIRST-001, and the distinction is the point
             *
             * That row is about MEASUREMENT against silence: a creative with no figure of any kind
             * outranked a paused creative that had spent 2,704.50, and the owner read that as a data
             * fault. Measurement still leads, on the line above — so the paused 2,704.50 creative
             * still outranks everything unmeasured, which is exactly what he asked for then. What
             * changes is the order WITHIN the measured, where «running» now outranks «spent more».
             *
             * ## And it is not a new judgement either
             *
             * The campaigns workspace settled the same question first, and `relevanceOf`'s own
             * docblock records it: «a finished campaign that outspent every running one used to lead
             * the operational list, so the first thing an operator saw was a campaign they could do
             * nothing about». Serving first, then by spend. One product decision, now read the same
             * way at the creative rung rather than a second answer to it.
             *
             * The three buckets are the three `relevanceOf` returns — serving, idle, stopped — from
             * the same two constants, so the SQL and the TypeScript cannot drift (`Relevance`).
             *
             * ## And ONLY for the default order — `$runningFirst`
             *
             * A reader who explicitly picks «sort by spend» has asked for spend, and a delivery
             * state that outranked their choice would be the product overruling them. The
             * constitution says «DEFAULT order puts active content first», and that word is the
             * whole of this flag: `auto` and `relevance` opt in, an explicitly chosen metric does
             * not. `CreativeLibraryApiTest` caught this within a minute of the first version —
             * `Dear`, which had spent 9,000 but was five days quiet, lost its own spend sort to a
             * serving creative that had spent 10.
             */
            ->when($runningFirst, fn ($q) => $q->orderByRaw(
                'CASE WHEN external_creatives.status IN ('.implode(', ', array_fill(0, count(Relevance::NOT_RUNNING), '?')).') THEN 2'
                .' WHEN external_creatives.last_active_at >= ? THEN 0 ELSE 1 END',
                [...Relevance::NOT_RUNNING, $to->copy()->subDays(Relevance::SERVING_WITHIN_DAYS)->toDateString()],
            ))
            ->orderByRaw('sorted.sort_total DESC NULLS LAST')
            ->orderByRaw('sorted.sort_spend DESC NULLS LAST')
            /*
             * The same clause again, as the TIEBREAK, for an explicitly chosen metric.
             *
             * It has always been here and it stays: where two creatives tie on the metric a reader
             * named, what is running is the better answer. What it must not do is OUTRANK the metric
             * they asked for — see the note above.
             */
            ->when(! $runningFirst, fn ($q) => $q->orderByRaw(
                'CASE WHEN external_creatives.status IN ('.implode(', ', array_fill(0, count(Relevance::NOT_RUNNING), '?')).') THEN 2'
                .' WHEN external_creatives.last_active_at >= ? THEN 0 ELSE 1 END',
                [...Relevance::NOT_RUNNING, $to->copy()->subDays(Relevance::SERVING_WITHIN_DAYS)->toDateString()],
            ))
            /*
             * ENTITY-RELEVANCE-ORDERING-001 — the same tie, in the order the library actually opens on.
             *
             * A freshly connected account answers none of the keys above: nothing has delivered, so
             * every creative is in one status bucket with a null total, and the whole first page tied
             * and fell to `id` — deterministic and meaningless, with no order for a reader scanning
             * for a creative whose name they know.
             */
            ->orderBy('external_creatives.name')
            ->orderBy('external_creatives.id');
    }

    /**
     * The ad account behind each creative's campaign — one query for the page, never one per row.
     *
     * Two hops, because that is the shape of the data: a creative names its EXTERNAL campaign, and
     * the external campaign names the account. The unified campaign cannot answer it — it is the
     * cross-platform merge of several external ones and deliberately has no single account.
     *
     * Keyed by `external_campaign_id`, which is what the creative holds.
     *
     * @param  \Illuminate\Support\Collection<int, ExternalCreative>  $creatives
     * @return array<string, array{id: string, name: string}>
     */
    private function accountsFor(mixed $creatives): array
    {
        $campaignIds = $creatives->pluck('external_campaign_id')->filter()->unique()->values()->all();

        if ($campaignIds === []) {
            return [];
        }

        /** @var array<int, object{external_campaign_id: string, account_id: ?string, account_name: ?string}> $rows */
        $rows = DB::table('external_campaigns')
            ->leftJoin('external_accounts', 'external_accounts.id', '=', 'external_campaigns.external_account_id')
            /*
             * The tenant predicate is written out because `DB::table()` carries no global scope —
             * the same rule `CreativeResultAttribution` had to learn. A raw builder joining two
             * tenant-owned tables with neither one stated is a cross-tenant read waiting to happen.
             */
            ->where('external_campaigns.tenant_id', app(TenantContext::class)->tenantId())
            ->whereIn('external_campaigns.id', $campaignIds)
            ->select([
                'external_campaigns.id as external_campaign_id',
                'external_accounts.id as account_id',
                'external_accounts.name as account_name',
            ])
            ->get()
            ->all();

        $out = [];

        foreach ($rows as $row) {
            if ($row->account_id === null) {
                continue; // a campaign whose account row is gone — absent, not a blank name
            }

            $out[(string) $row->external_campaign_id] = [
                'id' => (string) $row->account_id,
                /*
                 * The platform's own name, or the id where it sent none. «Unnamed account» would be
                 * our word for their omission, and the id is the thing an operator can actually look
                 * up on the platform.
                 */
                'name' => ($row->account_name ?? '') !== '' ? (string) $row->account_name : (string) $row->account_id,
            ];
        }

        return $out;
    }

    /** A bare creative query — the model's own tenant scope and nothing else yet. */
    public function query(): Builder
    {
        return ExternalCreative::query();
    }
}
