<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\Campaigns\Enums\CampaignObjective;
use App\Domains\Campaigns\Models\CreativeGroup;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Services\CreativeFatigue;
use App\Domains\Campaigns\Services\CreativeFunnel;
use App\Domains\Campaigns\Services\CreativeInsights;
use App\Domains\Campaigns\Services\CreativeMetrics;
use App\Domains\Campaigns\Services\CreativeMetricsAvailability;
use App\Domains\Campaigns\Services\CreativePresenter;
use App\Domains\Campaigns\Services\CreativePulse;
use App\Domains\Campaigns\Services\CreativeRows;
use App\Domains\Campaigns\Support\PresentationAudience;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Services\ContentFormatComparison;
use App\Domains\Metrics\Services\ContentIntelligence;
use App\Domains\Metrics\Services\CreativeFormatIntelligence;
use App\Domains\Projects\Access\ProjectCapability;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * §15 — the creative as a unit of analysis, over HTTP.
 *
 * ## One source, three surfaces
 *
 * The library, the detail view and the comparison all read `CreativeMetrics`, which reads
 * `creative_daily_metrics`. The dashboard's creative cards and the client report's creative section
 * read the same service. §15.17 makes that architectural: «أي صفحة مستقلة تستخدم مصدرًا مختلفًا عن
 * Unified Data Pipeline تعتبر خللًا معماريًا» — so there is no second aggregation anywhere, and a
 * figure that moves on one surface moves on all of them.
 *
 * ## Every list is bounded before it is read
 *
 * A project with a thousand creatives must not become a thousand metric queries. The list pages, the
 * metrics for the whole page are fetched in ONE grouped query, and the campaign names in another —
 * two queries regardless of page size, which is the N+1 rule §15.14 asks for stated as an invariant
 * rather than as an intention.
 */
final class CreativeAnalysisController extends Controller
{
    private const PER_PAGE_MAX = 60;

    /**
     * How many same-path creatives one detail page's findings are compared against.
     *
     * Bounded because the page must open in the same time for a project with 40 creatives and one
     * with 4,000, and a median stops moving long before the hundredth row. The response reports both
     * the number used and whether the cap bit, so «compared against 120 of them» never renders as
     * «compared against all of them».
     */
    private const INSIGHT_PEERS = 120;

    public function __construct(
        private readonly CreativeMetrics $metrics,
        private readonly CreativeFatigue $fatigue,
        private readonly CreativePresenter $presenter,
        private readonly CreativeRows $rows,
    ) {
        // The operator's own content surfaces: a connection problem may be named here, never to a client.
        app(PresentationAudience::class)->forOperator();
    }

    /**
     * The library (§15.2): every creative the caller may reach, filtered, with objective-aware figures.
     *
     * `$project` is the PINNED entry — `/projects/{id}/creatives`, used by the report and campaign
     * surfaces that already know which project they are about. Called without one, from
     * `/creatives`, the library spans the caller's whole reach so that the Client and Project
     * filters §15.2 asks for have something to filter; the ceiling is then the membership's, not the
     * URL's, which is the only version of this that cannot be widened by editing an address.
     */
    public function index(Request $request, ?string $project = null): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.view'), 403);

        [$from, $to] = $this->window($request);

        $query = ExternalCreative::query();

        if ($project !== null) {
            $query->where('project_id', $project);
        }

        $this->applyReach($query, $request);
        $this->applyFilters($query, $request);

        $perPage = min((int) $request->integer('per_page', 24) ?: 24, self::PER_PAGE_MAX);
        $page = max((int) $request->integer('page', 1), 1);

        $sorted = $this->applySort($query, $request, $from, $to);
        $health = $request->string('health')->toString();

        if ($health === '') {
            $total = (clone $query)->count();

            /*
             * CONTENT-KPI-TOTALS-001 — the ids the FILTER matched, read BEFORE the page is taken.
             *
             * A strip totalled over the twenty-four cards a page happens to hold would describe one
             * screen while sitting above a library of thousands — the same «the page as the whole»
             * defect `total` was fixed for one line up.
             *
             * And the order of these two lines is the fix, not a preference: a query builder is
             * MUTABLE, and `$sorted` is `$query`. Cloning after `forPage()` has run clones the limit
             * with it, so the «whole library» ids were the page's three — which is exactly what this
             * was written to prevent, arrived at by writing it the other way round first.
             */
            $scopeIds = (clone $query)->pluck('external_creatives.id')->map(static fn (mixed $id): string => (string) $id)->all();

            $creatives = $sorted->forPage($page, $perPage)->get();
        } else {
            /*
             * ANALYTICS-FILTER-TRUTH-001 — the health filter narrows the LIBRARY, before the page.
             *
             * The verdict is an assessment over two windows rather than a stored column, so it
             * cannot be a `where`. That is why this used to paginate first and filter the resulting
             * array — which narrowed twenty-four rows and called the answer a library: a matching
             * creative anywhere past page one was invisible, `total` became the count of what
             * survived one page, and «no results» read the same as «none on this page».
             *
             * The scope is judged whole instead. `idsWithFatigueStatus()` assesses every candidate
             * from the same two grouped queries `present()` already makes — two for thirty creatives
             * and two for three thousand, never one per row — and the ids come back in the reader's
             * chosen order, so the pagination below is a slice of the FILTERED set and `total` is
             * its real size. Only the page that survives is then presented, which is where the cost
             * of building a card actually lives.
             */
            $candidates = $sorted->pluck('external_creatives.id')->map(static fn (mixed $id): string => (string) $id)->all();
            $matching = $this->rows->idsWithFatigueStatus($candidates, $from, $to, $health);

            $total = count($matching);
            /* The health-filtered set is already the answer — the totals describe exactly it. */
            $scopeIds = $matching;
            $pageIds = array_slice($matching, ($page - 1) * $perPage, $perPage);

            /*
             * Re-read in the order the filter answered in — `whereIn` promises no order at all, and
             * a page that silently re-sorted itself would undo the reader's own choice of sort.
             */
            $position = array_flip($pageIds);
            $creatives = $pageIds === []
                ? ExternalCreative::query()->whereRaw('1 = 0')->get()
                : ExternalCreative::query()->whereIn('id', $pageIds)->get()
                    ->sortBy(static fn (ExternalCreative $c): int => $position[(string) $c->getKey()] ?? PHP_INT_MAX)
                    ->values();
        }

        $rows = $this->present($creatives, $from, $to, withFatigue: true);

        return ApiResponse::success([
            'creatives' => $rows,
            'page' => $page,
            'per_page' => $perPage,
            /*
             * The size of the FILTERED library, never of the page.
             *
             * This read `count($rows)` under a health filter, which is the number of rows on the
             * page being returned — so the pager could not compute a second page and the reader was
             * told the library held what one screen happened to show.
             */
            'total' => $total,
            /*
             * CONTENT-KPI-TOTALS-001 — the headline figures for the filtered library.
             *
             * `null` when the scope reported nothing, so the strip says «not reported» rather than
             * drawing a row of zeros over an account that has never sent a figure.
             */
            'totals' => app(CreativeMetrics::class)->totalsFor($scopeIds, $from, $to),
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            /*
             * CREATIVE-MONEY-TRUTH-001 — what the money on these cards is IN.
             *
             * `formatMetric` defaulted its currency to «SAR», and this page's spend cell omitted the
             * argument, so every card printed a Saudi label over whatever the account actually spent.
             * Stating it here is what lets the card render the truth instead of a default.
             */
            'currency' => $this->reachCurrency($creatives),
            /*
             * CONTENT-STATE-SEMANTICS-001 — why an empty card is empty, per provider.
             *
             * Without this the page can only say «لا توجد بيانات», which is simultaneously the
             * message for a creative that did not run, a provider that has no creative-level
             * reporting at all, and a fetch that failed. Read from the sync run rather than
             * inferred from an absent value: an empty metrics object looks identical in all three.
             */
            'metrics_availability' => app(CreativeMetricsAvailability::class)->forCreatives($creatives),
            /*
             * CONTENT-OBJECTIVE-SORT-001 — the order, stated.
             *
             * An order a reader cannot account for is indistinguishable from a bug, and this unit
             * exists because an order nobody could account for made the owner doubt the figures. So
             * the automatic sort says which metric it ranked by and which objective it read that from
             * — and `objective: null` is the honest answer when the filter named none or several,
             * where the order falls back to spend.
             */
            'sort' => [
                'applied' => $request->string('sort')->toString() ?: 'auto',
                'metric' => $this->rows->objectiveSortMetric($this->sortObjective($request)),
                'objective' => $this->sortObjective($request),
            ],
            'filters' => $this->filterOptions($request, $project),
        ], 'Creative library.');
    }

    /**
     * ANALYTICS-DIFFERENTIATION-001 — «what kind of content earns its money here», not «which ad won».
     *
     * ## Why this is not part of `index()`
     *
     * The library is PAGED. A format comparison computed from a page is a comparison of twenty-four
     * assets that happen to sort highest, presented as a statement about the account — and it would
     * change every time the reader turned a page, which is the signature of a figure that is not
     * measuring what it claims to. This reads the whole filtered set, deliberately, and says so in
     * `creatives_read`.
     *
     * The scope is the SAME reach, the SAME filters and the SAME window as `index()`, for the reason
     * given on `pulse()`: a reading built on its own query is one that can contradict the table it
     * sits above.
     *
     * Only `id` and `format` are drawn from the creatives table — the reading needs no name, no
     * media and no preview, and this is the surface where the set is deliberately unbounded.
     */
    public function contentIntelligence(Request $request, ?string $project = null): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.view'), 403);

        [$from, $to] = $this->window($request);

        $query = ExternalCreative::query();

        if ($project !== null) {
            $query->where('project_id', $project);
        }

        $this->applyReach($query, $request);
        $this->applyFilters($query, $request);

        // Read ONCE: `reachCurrency` takes the same models, so a second `get()` here would walk the
        // whole filtered set twice to learn something the first pass already carries.
        $models = $query->get(['id', 'format', 'project_id']);

        $creatives = $models
            ->map(static fn ($c): array => ['id' => (string) $c->id, 'format' => $c->format])
            ->all();

        $figures = $this->metrics->forCreatives(array_column($creatives, 'id'), $from, $to);

        /*
         * `objective` chooses the metric the comparison is DECIDED on. It must never narrow the set:
         * `applyFilters` forwards the PLURAL `objectives`, and this singular is deliberately absent
         * from that list — adding it there would filter the creatives down to one objective and then
         * announce that objective's format as the winner, which is a tautology.
         */
        $objective = $request->string('objective')->toString() ?: null;

        return ApiResponse::success([
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'creatives_read' => count($creatives),
            'currency' => $this->reachCurrency($models),
            'by_format' => app(ContentIntelligence::class)->byFormat($creatives, $figures, $objective),
        ], 'Content intelligence.');
    }

    /**
     * CREATIVE-FORMAT-INTELLIGENCE-001 — the canonical format answer for one stated scope.
     *
     * `contentIntelligence()` above answers the LIBRARY's question: whatever the operator has
     * filtered to, compared on one objective they may name. That is right for the library and wrong
     * everywhere else, because the filters are the screen's state rather than a scope anybody can
     * reproduce — a dashboard, a campaign page and a client's report reading it would each get their
     * own answer about the same advertiser.
     *
     * This takes the scope explicitly — project, optionally ONE ad account, optionally one campaign,
     * and a period — and returns the comparison SPLIT by objective family with its evidence base
     * beside it. Every surface reads this, so the numbers cannot differ between them; only how much
     * of the answer each one draws.
     *
     * The service owns no arithmetic: the figures are `CreativeMetrics` and the verdict is
     * `ContentIntelligence::byFormat()`, which already holds the comparison rules.
     */
    public function formatIntelligence(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.view'), 403);

        [$from, $to] = $this->window($request);

        $account = $request->string('external_account_id')->toString() ?: null;
        $campaign = $request->string('campaign_id')->toString() ?: null;

        return ApiResponse::success(
            app(CreativeFormatIntelligence::class)->forScope($project, $from, $to, $account, $campaign),
            'Creative format intelligence.',
        );
    }

    /**
     * CONTENT-FORMAT-COMPARISON-001 — «مقارنة أنواع المحتوى» for Analytics: one comparison per objective family, the
     * format from the platform's token only, figures from the canonical creative reader, the verdict from the one
     * ranker. The operator's own reading: spend and cost are shown (an internal view), and the report part cuts them
     * for a client through {@see ContentFormatComparison::forAudience()}.
     */
    public function formatComparison(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.view'), 403);

        [$from, $to] = $this->window($request);

        $account = $request->string('external_account_id')->toString() ?: null;
        $campaign = $request->string('campaign_id')->toString() ?: null;
        $providers = array_values(array_filter((array) $request->input('providers', []), 'is_string'));
        $campaigns = array_values(array_filter((array) $request->input('campaign_ids', []), 'is_string'));
        $ceiling = $providers === [] && $campaigns === [] ? null : array_filter(['providers' => $providers, 'campaign_ids' => $campaigns]);

        return ApiResponse::success(
            app(ContentFormatComparison::class)->forScope($project, $from, $to, $account, $campaign, $ceiling),
            'Content format comparison.',
        );
    }

    /**
     * The dashboard's creative section (§15.11) — the same creatives the library lists, read as an answer.
     *
     * It takes the SAME query as `index()`: the same reach, the same filters, the same window. That
     * is the whole design. A dashboard section built on its own query is a section that can disagree
     * with the page it links into — the operator clicks «best video», lands on the library, and finds
     * a different video at the top. Here, changing a filter changes both because there is one query
     * and one aggregation behind them.
     *
     * Query count does not grow with the number of creatives: the rows are fetched once, this window
     * and the previous one are two grouped queries, and the campaigns are a third. A project with a
     * thousand creatives costs the same four queries as one with ten (§15.14).
     */
    public function pulse(Request $request, CreativePulse $pulse, CreativeInsights $insights, ?string $project = null): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.view'), 403);

        [$from, $to] = $this->window($request);

        $query = ExternalCreative::query();

        if ($project !== null) {
            $query->where('project_id', $project);
        }

        $this->applyReach($query, $request);
        $this->applyFilters($query, $request);

        $creatives = $query->get();
        $rows = $this->present($creatives, $from, $to, withFatigue: true, withPrevious: true);

        return ApiResponse::success(
            $pulse->build($rows, $from, $to) + [
                /*
                 * CREATIVE-MONEY-TRUTH-001 — what these figures are IN, so nothing has to assume.
                 *
                 * This section hard-coded «SAR» in its formatter. On production, where the account
                 * spends USD and no USD→SAR rate exists, that printed a USD number under a Saudi
                 * label — a wrong figure wearing the right one's clothes, which is worse than the
                 * withheld zero this product already fixed once.
                 */
                'currency' => $this->reachCurrency($creatives),
                /*
                 * The same options the library's filter bar is built from.
                 *
                 * The section carries its own controls on a dashboard that has none of its own — and
                 * a control populated from an enum would offer platforms this account has never run,
                 * which is a filter that returns nothing and reads as «no data». Derived from the
                 * rows in reach, exactly as the library's are.
                 */
                'filters' => $this->filterOptions($request, $project),
                /*
                 * §15.10 — the same rows, read as findings rather than as rankings.
                 *
                 * Built from the array the section is already holding, so an insight can never cite
                 * a figure the cards beside it disagree with. Empty is a legitimate answer: an
                 * account where nothing moved materially has nothing to be told.
                 */
                'insights' => $insights->build($rows, $from, $to),
            ],
            'Creative pulse.',
        );
    }

    /**
     * One creative, in depth, pinned to a project — `/projects/{project}/creatives/{creative}`.
     */
    public function show(
        Request $request,
        CreativeInsights $insights,
        CreativeFunnel $funnel,
        string $project,
        string $creative,
    ): JsonResponse {
        return $this->creativeDetail($request, $insights, $funnel, $creative, $project);
    }

    /**
     * The same creative, addressed across the caller's whole reach — `/creatives/{creative}`.
     *
     * This is what the Creative Details PAGE opens (§15.6). The library spans projects and a card
     * does not carry a project id, so a page that needed one could only be reached by first asking
     * which project a creative belongs to — and an address the reader cannot construct is not a deep
     * link. The ceiling here is the MEMBERSHIP's, which is the only version of this that cannot be
     * widened by editing the URL.
     */
    public function detail(
        Request $request,
        CreativeInsights $insights,
        CreativeFunnel $funnel,
        string $creative,
    ): JsonResponse {
        return $this->creativeDetail($request, $insights, $funnel, $creative, null);
    }

    /**
     * One creative, in depth: its asset, its figures, its funnel, its trend, its findings, and how it
     * did per platform and per campaign (§15.6).
     *
     * ## Reach is applied to the LOOKUP, not checked after it
     *
     * The creative is fetched through the same bounded query the library uses, so a creative outside
     * the caller's clients is not found rather than found-and-refused. That is why the answer is 404:
     * a 403 would confirm the id exists and is merely someone else's, which is the fact the ceiling
     * is there to withhold. It also means there is no second check to forget — cross-tenant,
     * cross-client and cross-project all fail at the same line, for the same reason.
     */
    private function creativeDetail(
        Request $request,
        CreativeInsights $insights,
        CreativeFunnel $funnel,
        string $creative,
        ?string $project,
    ): JsonResponse {
        abort_unless($request->user()?->hasPermission('campaigns.view'), 403);

        $query = ExternalCreative::query()->whereKey($creative)->tap(fn ($q) => BoundAccountVisibility::applyThroughCampaign($q, 'external_creatives.external_campaign_id', 'external_creatives.project_id'));

        if ($project !== null) {
            $query->where('project_id', $project);
        }

        $this->applyReach($query, $request);

        $model = $query->first();
        abort_if($model === null, 404, 'Creative not found.');

        [$from, $to] = $this->window($request);

        $days = $from->diffInDays($to) + 1;
        $prevTo = $from->copy()->subDay();
        $prevFrom = $prevTo->copy()->subDays($days - 1);

        $id = (string) $model->getKey();
        $current = $this->metrics->forCreatives([$id], $from, $to)[$id] ?? null;
        $previous = $this->metrics->forCreatives([$id], $prevFrom, $prevTo)[$id] ?? null;

        $campaign = $model->campaign_id === null ? null : UnifiedCampaign::query()->find($model->campaign_id);
        $objective = $campaign?->objective;

        /*
         * The siblings a creative is judged against.
         *
         * Only creatives on the SAME marketing path, because «this one is below the project average»
         * is a useful sentence only when the average is of content doing the same job. Averaging an
         * awareness video's CPM into a sales benchmark produces a comparison nobody should act on.
         */
        $peers = $this->peerAverages((string) $model->project_id, $objective, $from, $to, exclude: $id, provider: (string) $model->provider);

        $trend = $this->trend($id, $from, $to);
        $findings = $this->findingsFor($request, $insights, $model, $objective, $from, $to);

        return ApiResponse::success([
            'creative' => $this->presenter->detail($model, $campaign),
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'days' => $days],
            'previous_period' => ['from' => $prevFrom->toDateString(), 'to' => $prevTo->toDateString()],
            'metrics' => $current,
            'previous' => $previous,
            // The detail page is looking at ONE creative's window, so `$current` is exactly the
            // availability this creative has (CONTENT-KPI-AVAILABILITY-001).
            'headline_metrics' => $this->metrics->headline($objective, $current),
            'path' => $this->metrics->pathFor($objective)->value,
            'fatigue' => $this->fatigue->assess($current ?? ['active_days' => 0], $previous),
            // The funnel is a reshaping of `metrics` above — same figures, no second query, and only
            // the steps this platform actually reported (§15.6).
            'funnel' => $funnel->build($current),
            /*
             * CONTENT-VIDEO-RETENTION-001 — a second, different question about the same impression.
             *
             * Not folded into `funnel`: that one is a person's path from seeing to buying, and
             * putting «50% watched» between «clicks» and «landing page views» would say somebody
             * watched half a video after clicking through it. An image creative gets no stages, so
             * the surface renders nothing rather than an empty chart.
             */
            'video_retention' => $funnel->video($current),
            'trend' => $trend,
            // Rolled up from the daily rows already in hand, so the two charts cannot disagree.
            'weekly' => $this->weekly($trend),
            'by_platform' => $this->byPlatform($model, $from, $to),
            'by_campaign' => $this->byCampaign($model, $from, $to),
            'peers' => $peers,
            'group' => $this->groupShape($model),
            'insights' => $findings,
            /*
             * REPORT-OBJECTIVE-005 and §15.15 — what these figures ARE, beside them.
             *
             * A creative's numbers are what the ad platform reported about its own delivery, inside
             * the platform's own attribution window. Fixed rather than computed: a field that
             * sometimes said «store confirmed» because a join happened to succeed would be worse than
             * no field at all.
             */
            'attribution' => [
                'source' => 'platform_reported',
                'note_ar' => 'الأرقام كما أبلغت عنها المنصة الإعلانية نفسها، ضمن نافذة العزو المعتمدة لديها.',
                'note_en' => 'Figures as the ad platform reported them, inside its own attribution window.',
            ],
        ] + $this->projectContext($model), 'Creative analysis.');
    }

    /**
     * Two or more creatives, side by side (§15.7).
     *
     * The response deliberately carries no overall «winner». When the selection spans marketing
     * paths, `comparable` is false and the reason travels with it; the per-metric winners are
     * reported either way, because «best CTR» is a real answer even between an awareness video and a
     * sales image, while «better creative» is not.
     */
    public function compare(Request $request, ?string $project = null): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.view'), 403);

        $data = $request->validate([
            'creative_ids' => ['required', 'array', 'min:2', 'max:6'],
            'creative_ids.*' => ['string'],
        ]);

        [$from, $to] = $this->window($request);

        $query = ExternalCreative::query()->whereIn('id', $data['creative_ids']);

        if ($project !== null) {
            $query->where('project_id', $project);
        }

        // The ceiling applies to the ids the CALLER supplied, which is the whole point: a comparison
        // is the one place a list of ids arrives straight from the browser, so an id outside the
        // caller's clients has to be dropped here rather than trusted because it was asked for.
        $this->applyReach($query, $request);

        $creatives = $query->get();

        abort_if($creatives->count() < 2, 422, 'At least two reachable creatives are needed to compare.');

        $rows = $this->present($creatives, $from, $to, withFatigue: false);

        $objectives = array_values(array_unique(array_map(
            static fn (array $r): ?string => $r['objective'],
            $rows,
        )));

        $verdict = count($objectives) <= 1
            ? ['comparable' => true, 'reason' => null, 'reason_ar' => null]
            : $this->metrics->comparable($objectives[0], $objectives[1]);

        return ApiResponse::success([
            'creatives' => $rows,
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'comparable' => $verdict['comparable'],
            'reason' => $verdict['reason'],
            'reason_ar' => $verdict['reason_ar'],
            'winners' => $this->winners($rows),
            /*
             * CREATIVE-MONEY-TRUTH-001 — and here it carries a second meaning.
             *
             * A comparison is the one place a caller supplies the ids, so two creatives from
             * projects reporting in DIFFERENT currencies can end up side by side. `reachCurrency`
             * returns null then, and the table refuses each money figure rather than presenting
             * two incomparable amounts as though one had beaten the other.
             */
            'currency' => $this->reachCurrency($creatives),
        ], 'Creative comparison.');
    }

    /**
     * Group creatives as one asset across platforms, or split a group apart (§15.8).
     *
     * A group created here is `manual` or `confirmed` — a person's judgement. Automatic grouping by
     * file hash happens in the sync, and a person confirming one is what turns it into `confirmed`.
     */
    public function group(Request $request, AuditLogger $audit, string $project): JsonResponse
    {
        $creatives = $this->mergeCandidates($request, ExternalCreative::query()->where('project_id', $project));

        return $this->mergeCreatives($request, $audit, $creatives, $project);
    }

    /**
     * The same merge, addressed across the caller's whole reach — `POST /creatives/group` (§15.13).
     *
     * The library spans projects and a card carries no project id, so the page that lists creatives
     * cannot construct the pinned address above. The project is DERIVED from the creatives instead,
     * and a selection spanning two of them is refused: a group is the same asset on more than one
     * platform, and two projects are two clients' books. Merging across them would put one client's
     * spend inside another's roll-up, which no later split undoes in a report already sent.
     */
    public function merge(Request $request, AuditLogger $audit): JsonResponse
    {
        $creatives = $this->mergeCandidates($request, ExternalCreative::query());

        $projects = $creatives->pluck('project_id')->map(static fn ($id): string => (string) $id)->unique();
        abort_if($projects->count() > 1, 422, 'Creatives from two different projects cannot be one asset.');

        return $this->mergeCreatives($request, $audit, $creatives, (string) $projects->first());
    }

    /** Split a creative out of its group — the undo §15.8 requires for a wrong automatic match. */
    public function ungroup(Request $request, AuditLogger $audit, string $project, string $creative): JsonResponse
    {
        return $this->splitCreative(
            $request,
            $audit,
            ExternalCreative::query()->where('project_id', $project),
            $creative,
        );
    }

    /** The same split, across the caller's reach — `DELETE /creatives/{creative}/group` (§15.13). */
    public function split(Request $request, AuditLogger $audit, string $creative): JsonResponse
    {
        return $this->splitCreative($request, $audit, ExternalCreative::query(), $creative);
    }

    /**
     * Every group the caller may reach, with the roll-up each one actually supports (§15.13).
     *
     * The members are read through `CreativeRows` — the library's own selection — so a group's figures
     * are the sum of the rows the library shows, and cannot drift from them. `CreativeMetrics::aggregate`
     * does the summing, which is why an average like frequency is impression-weighted here rather than
     * meaned into a number that describes nobody.
     */
    public function groups(Request $request): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.view'), 403);

        [$from, $to] = $this->window($request);

        $bounded = ExternalCreative::query()->whereNotNull('creative_group_id')->tap(fn ($q) => BoundAccountVisibility::applyThroughCampaign($q, 'external_creatives.external_campaign_id', 'external_creatives.project_id'));
        $this->applyReach($bounded, $request);
        // SCOPE-DRIVES-PAGE-001 — the client or project chosen on the bar, through the library's own filters.
        $this->rows->applyFilters($bounded, $request->only(['project_ids', 'client_ids']));

        $groupIds = (clone $bounded)->distinct()->pluck('creative_group_id')
            ->filter()->map(static fn ($id): string => (string) $id)->values();

        $total = $groupIds->count();
        $perPage = min((int) $request->integer('per_page', 24) ?: 24, self::PER_PAGE_MAX);
        $page = max((int) $request->integer('page', 1), 1);

        $groups = CreativeGroup::query()->whereIn('id', $groupIds->all())
            ->orderBy('name')->orderBy('id')
            ->forPage($page, $perPage)->get();

        // One members query and one presentation for the whole page — a per-group lookup would make
        // this page's cost grow with the number of groups on it (§15.14).
        $members = (clone $bounded)->whereIn('creative_group_id', $groups->modelKeys())->get();
        $rows = $this->present($members, $from, $to, withFatigue: true, withPrevious: true);
        $byGroup = $this->rowsByGroup($members, $rows);

        return ApiResponse::success([
            'groups' => $groups->map(fn (CreativeGroup $g): array => $this->groupSummary($g, $byGroup[(string) $g->getKey()] ?? []))->all(),
            'page' => $page,
            'per_page' => $perPage,
            'total' => $total,
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            // The same statement the library makes — a group's money is no more self-describing.
            'currency' => $this->reachCurrency($members),
        ], 'Creative groups.');
    }

    /**
     * One group: its roll-up, its members, its per-platform split, its provenance and its audit trail.
     *
     * Reach is applied to the MEMBER query and the group is derived from what survived, so a group
     * belonging to another client is not found rather than found-and-refused — 404 for the same reason
     * a creative outside the ceiling gives 404.
     */
    public function groupShow(Request $request, string $group): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.view'), 403);

        [$from, $to] = $this->window($request);

        $bounded = ExternalCreative::query()->where('creative_group_id', $group)->tap(fn ($q) => BoundAccountVisibility::applyThroughCampaign($q, 'external_creatives.external_campaign_id', 'external_creatives.project_id'));
        $this->applyReach($bounded, $request);
        $members = $bounded->get();

        abort_if($members->isEmpty(), 404, 'Creative group not found.');

        $model = CreativeGroup::query()->find($group);
        abort_if($model === null, 404, 'Creative group not found.');

        $rows = $this->present($members, $from, $to, withFatigue: true, withPrevious: true);

        return ApiResponse::success(
            $this->groupSummary($model, $rows) + [
                'members' => $rows,
                'by_platform' => $this->groupByPlatform($rows),
                'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
                // A group spans platforms and can span projects — see `reachCurrency`.
                'currency' => $this->reachCurrency($members),
                'audit' => $this->groupAudit($model),
            ],
            'Creative group.',
        );
    }

    // ---- internals ----------------------------------------------------------------------------

    /*
     * The six methods below are one-line delegations to {@see CreativeRows}, which is where the
     * query, the ordering, the two-query metric fetch and the presentation actually live.
     *
     * They moved out of this controller when the client's report needed the SAME selection with a
     * different ceiling — the share's, not the signed-in user's. Copying them would have created a
     * second definition of «this project's creatives in this window», and the first time the two
     * drifted, the operator's dashboard and the client's report would both have looked correct while
     * disagreeing about the same creative. The wrappers stay so the call sites above read as they
     * did; they hold no logic.
     */

    /** @return array{0: Carbon, 1: Carbon} */
    private function window(Request $request): array
    {
        return $this->rows->window(
            $request->filled('from') ? $request->string('from')->toString() : null,
            $request->filled('to') ? $request->string('to')->toString() : null,
        );
    }

    private function applyReach(mixed $query, Request $request, string $capability = ProjectCapability::CAMPAIGNS_VIEW): void
    {
        $this->rows->applyReach($query, $request->user(), $capability);
    }

    private function applyFilters(mixed $query, Request $request): void
    {
        /*
         * Only the axes an OPERATOR may narrow by.
         *
         * `CreativeRows` also understands `creative_ids`, `creative_group_ids` and
         * `excluded_creative_ids`, because a shared link is built out of exactly those. They are not
         * forwarded from the query string here: on this surface they would be a filter nothing in
         * the UI sets, and enumerating what a request may contain is cheaper to keep right than
         * remembering what it may not.
         *
         * CONTENT-FORMAT-COMPARISON-001 — `creative_ids` IS set by the UI now: the format comparison's drill-down asks
         * the library for the cards of one page of a format's creatives. It only ever narrows, and the reach above it
         * still decides what this reader may see, so an id from another project returns nothing.
         */
        $this->rows->applyFilters($query, $request->only([
            'creative_ids',
            'provider', 'providers', 'format', 'formats', 'status', 'statuses',
            'campaign_ids', 'ad_set_ids', 'ad_ids', 'project_ids', 'client_ids',
            'search', 'kinds', 'objectives', 'paths',
        ]));
    }

    private function applySort(mixed $query, Request $request, Carbon $from, Carbon $to): mixed
    {
        return $this->rows->applySort(
            $query,
            $request->string('sort')->toString(),
            $from,
            $to,
            $this->sortObjective($request),
        );
    }

    /**
     * CONTENT-OBJECTIVE-SORT-001 — which objective the automatic order reads.
     *
     * The filter may name several, and «the objective» is only answerable when it names ONE. Picking
     * a winner among three would order the library by a goal two thirds of it was never bought for,
     * and announcing that order as «by orders» would be a claim about the whole library made from a
     * third of it.
     *
     * So: exactly one named objective decides; anything else leaves it unanswered and the order falls
     * back to spend, which is the figure that is always the question.
     */
    private function sortObjective(Request $request): ?string
    {
        $objectives = array_values(array_filter(
            (array) $request->input('objectives', []),
            static fn (mixed $o): bool => is_string($o) && trim($o) !== '',
        ));

        return count($objectives) === 1 ? (string) $objectives[0] : null;
    }

    /**
     * @param  Collection<int, ExternalCreative>  $creatives
     * @return list<array<string, mixed>>
     */
    private function present(mixed $creatives, Carbon $from, Carbon $to, bool $withFatigue, bool $withPrevious = false): array
    {
        return $this->rows->present($creatives, $from, $to, $withFatigue, $withPrevious);
    }

    /** Daily figures for the trend chart — one query, ordered, no gaps invented. */
    private function trend(string $creativeId, Carbon $from, Carbon $to): array
    {
        $days = $this->creativeGrainTrend($creativeId, $from, $to);

        // META-CONTENT-MEDIA-001 — a creative reported only at the ad grain has its days there.
        if ($days !== []) {
            return $days;
        }

        return array_map(static fn (array $r): array => [
            'date' => (string) $r['bucket'],
            'spend' => $r['spend'],
            'impressions' => $r['impressions'],
            'clicks' => $r['clicks'],
            'conversions' => $r['conversions'],
            'revenue' => $r['revenue'],
            'video_views' => $r['video_views'],
            'video_p100' => null,
            'frequency' => null,
        ], $this->metrics->adGrainSeries($creativeId, $from, $to));
    }

    private function creativeGrainTrend(string $creativeId, Carbon $from, Carbon $to): array
    {
        return DB::table('creative_daily_metrics')
            ->where('creative_id', $creativeId)
            ->tap(fn ($q) => BoundAccountVisibility::applyThroughCampaign($q, '(select cr.external_campaign_id from external_creatives cr where cr.id = creative_daily_metrics.creative_id)', 'creative_daily_metrics.project_id'))
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
            ->orderBy('metric_date')
            ->get([
                'metric_date', 'spend', 'impressions', 'clicks', 'conversions', 'revenue',
                'video_views', 'video_p100', 'frequency',
            ])
            ->map(static fn ($r): array => [
                'date' => (string) $r->metric_date,
                'spend' => (float) $r->spend,
                'impressions' => (float) $r->impressions,
                'clicks' => (float) $r->clicks,
                'conversions' => (float) $r->conversions,
                'revenue' => (float) $r->revenue,
                // Nulls survive the mapping: a day the platform reported no video data is not a day
                // of zero views.
                'video_views' => $r->video_views === null ? null : (float) $r->video_views,
                'video_p100' => $r->video_p100 === null ? null : (float) $r->video_p100,
                'frequency' => $r->frequency === null ? null : (float) $r->frequency,
            ])->all();
    }

    /**
     * The same asset's figures per platform — meaningful only for a grouped creative.
     *
     * A lone creative belongs to one platform by definition, so this returns its own row and the UI
     * shows no comparison rather than a chart of one bar.
     */
    private function byPlatform(ExternalCreative $creative, Carbon $from, Carbon $to): array
    {
        $siblings = $creative->creative_group_id === null
            ? ExternalCreative::query()->whereKey($creative->getKey())->get()
            : ExternalCreative::query()->where('creative_group_id', $creative->creative_group_id)->get();

        $figures = $this->metrics->forCreatives(array_map('strval', $siblings->modelKeys()), $from, $to);

        return $siblings->map(fn (ExternalCreative $c): array => [
            'creative_id' => (string) $c->getKey(),
            'provider' => $c->provider,
            'metrics' => $figures[(string) $c->getKey()] ?? null,
            // Platform-reported, always — a creative's figures come from the ad platform, and only a
            // store-confirmed order can claim otherwise (REPORT-OBJECTIVE-005).
            'source' => 'platform_reported',
        ])->all();
    }

    /** How this creative did in each campaign that ran it. */
    private function byCampaign(ExternalCreative $creative, Carbon $from, Carbon $to): array
    {
        $rows = DB::table('creative_daily_metrics')
            ->where('creative_id', $creative->getKey())
            ->tap(fn ($q) => BoundAccountVisibility::applyThroughCampaign($q, '(select cr.external_campaign_id from external_creatives cr where cr.id = creative_daily_metrics.creative_id)', 'creative_daily_metrics.project_id'))
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
            ->groupBy('campaign_id')
            ->select('campaign_id')
            ->selectRaw('SUM(spend) spend, SUM(impressions) impressions, SUM(clicks) clicks, SUM(conversions) conversions, SUM(revenue) revenue')
            // DATA-INTEGRITY — a campaign is listed under this content only if it spent in the period (the same rule as every list).
            ->havingRaw('COALESCE(SUM(spend), 0) > 0')
            ->get();

        // META-CONTENT-MEDIA-001 — no creative-grain rows: the split is read from the ad grain.
        if ($rows->isEmpty()) {
            $rows = collect($this->metrics->adGrainSeries((string) $creative->getKey(), $from, $to, 'campaign'))
                ->map(static fn (array $r): object => (object) (['campaign_id' => $r['bucket']] + $r))
                ->filter(static fn (object $r): bool => (float) ($r->spend ?? 0) > 0)
                ->values();
        }

        $names = UnifiedCampaign::query()
            ->whereIn('id', $rows->pluck('campaign_id')->filter()->all())
            ->pluck('name', 'id');

        return $rows->map(static fn ($r): array => [
            'campaign_id' => $r->campaign_id === null ? null : (string) $r->campaign_id,
            'campaign_name' => $r->campaign_id === null ? null : ($names[$r->campaign_id] ?? null),
            'spend' => (float) $r->spend,
            'impressions' => (float) $r->impressions,
            'clicks' => (float) $r->clicks,
            'conversions' => (float) $r->conversions,
            'revenue' => (float) $r->revenue,
        ])->all();
    }

    /**
     * §15.10's findings, for ONE creative — the same engine the dashboard section runs.
     *
     * ## Why it is handed peers rather than one row
     *
     * Ten of the fifteen rules compare a creative to ITSELF in the previous window and would fire on
     * a single row. The other five — «scaling opportunity», «strong hook, weak completion», and the
     * rest — compare it to the median of content doing the same job, and on a one-row set that median
     * IS the creative, so every one of them would silently never fire. The detail page would then be
     * quietly missing a third of the analysis while looking complete.
     *
     * So the peer set is fetched and the whole set is assessed, exactly as `pulse()` does, and the
     * items for this creative are kept. Nothing is recomputed: same service, same thresholds, same
     * medians — an insight here says what the same insight says on the dashboard.
     *
     * The peer set is capped, and the response SAYS it was capped and against how many. A comparison
     * silently taken against the top 120 spenders reads as a comparison against everything.
     *
     * @return array<string, mixed>
     */
    private function findingsFor(
        Request $request,
        CreativeInsights $insights,
        ExternalCreative $model,
        ?string $objective,
        Carbon $from,
        Carbon $to,
    ): array {
        $path = $this->metrics->pathFor($objective)->value;

        $peers = ExternalCreative::query()->where('project_id', $model->project_id);
        $this->applyReach($peers, $request);
        $this->rows->applyFilters($peers, ['paths' => [$path]]);

        // Highest spend first, so the cap keeps the creatives a median should actually be taken
        // against — and so the same request twice returns the same set.
        $set = $this->rows->applySort($peers, 'spend', $from, $to)->limit(self::INSIGHT_PEERS)->get();

        /*
         * The subject itself, if the cap or the path filter left it out.
         *
         * A creative whose campaign carries no objective is not matched by a path filter at all, and
         * one below the top of the spend list falls off the end — either way the page would show no
         * findings for the creative it is about, which reads as «nothing to report» rather than as
         * «it was not looked at».
         */
        if (! $set->contains(static fn (ExternalCreative $c): bool => $c->is($model))) {
            $set->push($model);
        }

        $rows = $this->present($set, $from, $to, withFatigue: true, withPrevious: true);
        $built = $insights->build($rows, $from, $to);

        $id = (string) $model->getKey();
        $mine = array_values(array_filter(
            $built['items'] ?? [],
            static fn (array $item): bool => ($item['creative_id'] ?? null) === $id,
        ));

        return [
            'items' => $mine,
            'total' => count($mine),
            'evidence' => $built['evidence'] ?? null,
            'period' => $built['period'] ?? null,
            'previous_period' => $built['previous_period'] ?? null,
            'compared_against' => [
                'path' => $path,
                'creatives' => count($rows),
                // «هذه المقارنة ضد أعلى 120 إنفاقًا» is a different claim from «ضد كل المحتويات»,
                // and a reader cannot tell which they are looking at unless it is stated.
                'capped' => $set->count() >= self::INSIGHT_PEERS,
                'cap' => self::INSIGHT_PEERS,
            ],
        ];
    }

    /**
     * The daily rows already in hand, rolled up by week — no second query and no second aggregation.
     *
     * Weeks run from the FIRST day of the window rather than from a calendar Monday, so the first
     * bucket is never a two-day stub that reads as a collapse in delivery. A key nobody reported on
     * any day of a week stays null: summing nulls into 0 here would undo the care `CreativeMetrics`
     * took to keep «not provided» apart from «none».
     *
     * @param  list<array<string, mixed>>  $trend
     * @return list<array<string, mixed>>
     */
    private function weekly(array $trend): array
    {
        if ($trend === []) {
            return [];
        }

        $keys = ['spend', 'impressions', 'clicks', 'conversions', 'revenue', 'video_views', 'video_p100'];
        $start = Carbon::parse((string) $trend[0]['date']);
        $buckets = [];

        foreach ($trend as $day) {
            $date = Carbon::parse((string) $day['date']);
            $index = intdiv((int) $start->diffInDays($date), 7);

            if (! isset($buckets[$index])) {
                $buckets[$index] = [
                    'week' => $index + 1,
                    'from' => $date->toDateString(),
                    'to' => $date->toDateString(),
                    'days' => 0,
                ] + array_fill_keys($keys, null);
            }

            $buckets[$index]['to'] = $date->toDateString();
            $buckets[$index]['days']++;

            foreach ($keys as $key) {
                if (! is_numeric($day[$key] ?? null)) {
                    continue;
                }

                $buckets[$index][$key] = ($buckets[$index][$key] ?? 0.0) + (float) $day[$key];
            }
        }

        ksort($buckets);

        return array_values($buckets);
    }

    /**
     * The currency and timezone these figures were normalised INTO, and whether they are demo.
     *
     * Read from `daily_metrics`, which is where the pipeline records what it converted to — not from
     * a config default, which would confidently print «SAR» for a project reporting in AED. Null when
     * the project has no daily rows yet, and the page says «not provided» rather than guessing.
     *
     * @return array<string, mixed>
     */
    /**
     * The one currency these creatives are reported in, or null when there is no single answer.
     *
     * Read from what the pipeline RECORDED converting to, never from a config default — a default
     * would confidently print «SAR» for a project reporting in AED. The agency view spans projects,
     * and two projects reporting in different currencies have no shared currency to name: null then,
     * and the reader says «conversion unavailable» rather than picking one.
     *
     * @param  Collection<int, ExternalCreative>  $creatives
     */
    private function reachCurrency(mixed $creatives): ?string
    {
        $projectIds = $creatives->pluck('project_id')->filter()->unique()->values()->all();

        if ($projectIds === []) {
            return null;
        }

        $currencies = DB::table('daily_metrics')
            ->whereIn('project_id', $projectIds)
            ->whereNotNull('project_currency')
            ->distinct()
            ->pluck('project_currency')
            ->all();

        return count($currencies) === 1 ? (string) $currencies[0] : null;
    }

    private function projectContext(ExternalCreative $model): array
    {
        $row = DB::table('daily_metrics')
            ->where('project_id', $model->project_id)
            ->whereNotNull('project_currency')
            ->orderByDesc('metric_date')
            ->first(['project_currency', 'project_timezone']);

        return [
            'currency' => $row?->project_currency === null ? null : (string) $row->project_currency,
            'timezone' => $row?->project_timezone === null ? null : (string) $row->project_timezone,
            'project_id' => (string) $model->project_id,
        ];
    }

    /**
     * The average of creatives doing the SAME job, so «below average» means something.
     *
     * @return array<string, float|null>|null
     */
    private function peerAverages(string $project, ?string $objective, Carbon $from, Carbon $to, string $exclude, ?string $provider = null): ?array
    {
        $path = $this->metrics->pathFor($objective);

        /*
         * On this creative's path, and only on it.
         *
         * This used to select every creative in the project whose campaign existed — the objective
         * was never consulted, despite the paragraph above saying it was. So an awareness video's CPM
         * was benchmarked against an average that included sales images, and the page said «above
         * average» about a comparison nobody should act on. The subquery now carries the objectives
         * the path contains, which is the same rule `CreativeRows` applies to the `paths` filter.
         */
        $objectives = array_values(array_filter(
            array_map(static fn (CampaignObjective $case): string => $case->value, CampaignObjective::cases()),
            fn (string $value): bool => $this->metrics->pathFor($value)->value === $path->value,
        ));

        $peerIds = ExternalCreative::query()
            ->where('project_id', $project)
            ->tap(fn ($q) => BoundAccountVisibility::applyThroughCampaign($q, 'external_creatives.external_campaign_id', 'external_creatives.project_id'))
            ->whereKeyNot($exclude)
            /*
             * CONTENT-PEER-SAME-PLATFORM-001 — Owner 2026-11-19: a TikTok video was benchmarked against a sales path
             * that held Snapchat ads returning 35×, so it read «49% below the path» against no peer of its own kind. The
             * report compares content inside its platform and objective (`contentWhy`); this page now does too.
             */
            ->when($provider !== null && $provider !== '', fn ($q) => $q->where('provider', $provider))
            ->whereIn('campaign_id', function ($sub) use ($objectives): void {
                $sub->select('id')->from('unified_campaigns')->whereIn('objective', $objectives);
            })
            ->pluck('id')->map(fn ($id): string => (string) $id)->all();

        if ($peerIds === []) {
            return null;
        }

        $figures = $this->metrics->forCreatives($peerIds, $from, $to);
        if ($figures === []) {
            return null;
        }

        /*
         * CONTENT-PEER-POOLED-001 — Owner 2026-11-19, «تحقق من البيانات 100%».
         *
         * The path's figure was the plain mean of every peer's own ratio. A peer with 40 impressions and 3 clicks
         * weighed as much as one with 500,000, so on a real sales path the «average» read ROAS 13.65× and CTR 1.73%
         * against a creative at 6.44× and 0.50% — a comparison nobody could act on. The path's figure is now the
         * path's own ratio: pooled sums over the same peers (`totalsFor`, the rule CROSS-PLATFORM-ATTRIBUTION-DEPTH-001
         * holds everywhere else: never a mean of ratios).
         */
        $pooled = $this->metrics->aggregate(array_values($figures)) ?? [];

        $out = ['count' => count($figures), 'path' => $path->value, 'provider' => $provider];
        foreach (['ctr', 'cpc', 'cpm', 'cpa', 'roas', 'view_rate', 'completion_rate'] as $key) {
            $v = $pooled[$key] ?? null;
            $out[$key] = is_numeric($v) ? round((float) $v, 4) : null;
        }

        return $out;
    }

    /**
     * Per-metric winners — never an overall one (§15.7).
     *
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, array{creative_id: string, value: float}>
     */
    private function winners(array $rows): array
    {
        // metric => higher is better
        $axes = [
            'impressions' => true, 'reach' => true, 'ctr' => true, 'cpc' => false, 'cpm' => false,
            'cpa' => false, 'roas' => true, 'conversion_rate' => true,
            'view_rate' => true, 'completion_rate' => true, 'video_avg_watch_seconds' => true,
        ];

        $out = [];
        foreach ($axes as $metric => $higherWins) {
            $best = null;
            foreach ($rows as $row) {
                $value = $row['metrics'][$metric] ?? null;
                if (! is_numeric($value)) {
                    continue;
                }
                if ($best === null || ($higherWins ? $value > $best['value'] : $value < $best['value'])) {
                    $best = ['creative_id' => $row['id'], 'value' => (float) $value];
                }
            }
            if ($best !== null) {
                $out[$metric] = $best;
            }
        }

        return $out;
    }

    /**
     * The creatives a merge may actually touch, under the caller's ceiling.
     *
     * `campaigns.link` — the permission that already means «say two platform records are one thing».
     * Grouping creatives across platforms is the same judgement one level down, and inventing a
     * `campaigns.manage` key nobody grants would have made this unreachable for every existing role.
     *
     * The reach is applied to the SELECTION, not checked after it, so an id the caller may not see is
     * dropped on the way in rather than merged because it was asked for. A list of ids arriving
     * straight from a browser is exactly the shape that gets trusted by accident.
     *
     * @return Collection<int, ExternalCreative>
     */
    private function mergeCandidates(Request $request, mixed $scope): Collection
    {
        abort_unless($request->user()?->hasPermission('campaigns.link'), 403);

        $data = $request->validate([
            'creative_ids' => ['required', 'array', 'min:2'],
            'creative_ids.*' => ['string'],
            'name' => ['nullable', 'string', 'max:200'],
        ]);

        // SEC-CLUSTER-2 — changing a group needs the project's manage capability, as the project route requires.
        $this->applyReach($scope, $request, ProjectCapability::CAMPAIGNS_MANAGE);
        // ACCOUNT-SCOPE-ISOLATION-001 — a creative the reader cannot see (its account is deselected) cannot be grouped.
        BoundAccountVisibility::applyThroughCampaign($scope, 'external_creatives.external_campaign_id', 'external_creatives.project_id');

        $creatives = $scope->whereIn('id', $data['creative_ids'])->get();

        abort_if($creatives->count() < 2, 422, 'At least two creatives you can reach are needed to group.');

        return $creatives;
    }

    /**
     * Put a selection into one group — `manual`, because a person said so.
     *
     * Automatic grouping by file hash happens in the sync; a person confirming one is what turns it
     * into `confirmed`. A creative that was already in another group MOVES, and any group left holding
     * fewer than two members is dissolved — the same rule the split applies, because a group of one is
     * a badge that promises company nobody is keeping.
     *
     * @param  Collection<int, ExternalCreative>  $creatives
     */
    private function mergeCreatives(Request $request, AuditLogger $audit, Collection $creatives, string $project): JsonResponse
    {
        $vacated = $creatives->pluck('creative_group_id')->filter()
            ->map(static fn ($id): string => (string) $id)->unique()->values();

        $name = $request->string('name')->toString();

        /*
         * The DISPLAYED name, not the raw one.
         *
         * `CreativePresenter::card()` shows `client_display_name ?: name`, so falling back to `name`
         * here produced a group called «Creative 0 — video» sitting directly above two members both
         * labelled «Hero Video» — one asset apparently named two different things on the same screen.
         */
        $first = $creatives->first();

        $group = CreativeGroup::create([
            'project_id' => $project,
            'name' => $name !== '' ? $name : ($first->client_display_name ?: $first->name),
            'method' => 'manual',
            'confirmed_by' => $request->user()->id,
            'confirmed_at' => Carbon::now(),
        ]);

        ExternalCreative::query()->whereIn('id', $creatives->modelKeys())
            ->update(['creative_group_id' => $group->getKey()]);

        $dissolved = [];
        foreach ($vacated as $old) {
            if ($this->dissolveIfAlone($old)) {
                $dissolved[] = $old;
            }
        }

        $audit->log(
            action: 'creative.group.created',
            entityType: CreativeGroup::class,
            entityId: (string) $group->getKey(),
            after: [
                'creatives' => $creatives->modelKeys(),
                'method' => 'manual',
                'groups_dissolved' => $dissolved,
            ],
        );

        return ApiResponse::success([
            'id' => (string) $group->getKey(),
            'name' => $group->name,
            'method' => $group->method,
            'creative_ids' => array_map('strval', $creatives->modelKeys()),
        ], 'Creatives grouped.', status: 201);
    }

    private function splitCreative(Request $request, AuditLogger $audit, mixed $scope, string $creative): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.link'), 403);

        $this->applyReach($scope, $request, ProjectCapability::CAMPAIGNS_MANAGE);
        BoundAccountVisibility::applyThroughCampaign($scope, 'external_creatives.external_campaign_id', 'external_creatives.project_id');

        $model = $scope->whereKey($creative)->first();
        abort_if($model === null, 404, 'Creative not found.');

        $groupId = $model->creative_group_id === null ? null : (string) $model->creative_group_id;

        abort_if($groupId === null, 422, 'This creative is not grouped.');

        $model->forceFill(['creative_group_id' => null])->save();

        $dissolved = $this->dissolveIfAlone($groupId);

        $audit->log(
            action: 'creative.group.split',
            entityType: CreativeGroup::class,
            entityId: $groupId,
            after: ['creative_id' => (string) $model->getKey(), 'group_dissolved' => $dissolved],
        );

        return ApiResponse::success([
            'creative_id' => (string) $model->getKey(),
            'group_dissolved' => $dissolved,
        ], 'Creative split from its group.');
    }

    /**
     * A group of one is not a group.
     *
     * Counted WITHOUT the caller's reach on purpose: whether a group still has company is a fact about
     * the group, not about who is looking. Counting only the members this caller can see would dissolve
     * a live cross-client grouping because the person doing the split could see one half of it.
     */
    private function dissolveIfAlone(string $groupId): bool
    {
        if (ExternalCreative::query()->where('creative_group_id', $groupId)->count() >= 2) {
            return false;
        }

        ExternalCreative::query()->where('creative_group_id', $groupId)->update(['creative_group_id' => null]);
        CreativeGroup::query()->whereKey($groupId)->delete();

        return true;
    }

    /**
     * @param  Collection<int, ExternalCreative>  $members
     * @param  array<int, array<string, mixed>>  $rows
     * @return array<string, array<int, array<string, mixed>>>
     */
    private function rowsByGroup(Collection $members, array $rows): array
    {
        $groupOf = [];
        foreach ($members as $member) {
            $groupOf[(string) $member->getKey()] = (string) $member->creative_group_id;
        }

        $out = [];
        foreach ($rows as $row) {
            $group = $groupOf[(string) ($row['id'] ?? '')] ?? null;
            if ($group !== null) {
                $out[$group][] = $row;
            }
        }

        return $out;
    }

    /**
     * One group, read as a unit — and honest about when it cannot be read as one.
     *
     * Spend and impressions add across platforms. CPA and ROAS do not add across OBJECTIVES: an
     * awareness cut and a sales cut of the same film are the same asset and are not the same question,
     * and a single blended figure over both is the mixing §14 forbids. So when the members disagree
     * about the objective, this says so and offers NO headline set — the per-platform table below it
     * is the answer, not a number that averages two questions.
     *
     * @param  array<int, array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    private function groupSummary(CreativeGroup $group, array $rows): array
    {
        $objectives = array_values(array_unique(array_filter(
            array_map(static fn (array $r): ?string => $r['objective'] ?? null, $rows),
            static fn (?string $o): bool => $o !== null && $o !== '',
        )));
        $paths = array_values(array_unique(array_map(static fn (array $r): string => (string) ($r['path'] ?? ''), $rows)));

        // Aggregated once: the group's headline now depends on what the group can actually answer,
        // and computing it twice would let the payload and the selection drift apart.
        $groupFigures = $this->metrics->aggregate(array_map(
            static fn (array $r): mixed => $r['metrics'] ?? null,
            $rows,
        ));
        $shared = count($objectives) === 1 ? $objectives[0] : null;
        $mixed = count($objectives) > 1 || count($paths) > 1;

        return [
            'id' => (string) $group->getKey(),
            'name' => $group->name,
            'method' => $group->method,
            'confirmed' => $group->isConfirmed(),
            'confirmed_at' => $group->confirmed_at?->toIso8601String(),
            'project_id' => (string) $group->project_id,
            'creative_count' => count($rows),
            'providers' => array_values(array_unique(array_map(
                static fn (array $r): string => (string) ($r['provider'] ?? ''),
                $rows,
            ))),
            'objectives' => $objectives,
            'paths' => $paths,
            'objective' => $shared,
            'mixed_objectives' => $mixed,
            'headline_metrics' => $mixed ? [] : $this->metrics->headline($shared, $groupFigures),
            'metrics' => $groupFigures,
            'mixed_reason_ar' => $mixed
                ? 'أعضاء هذه المجموعة لا يشتركون في هدف واحد، فلا يُعلن رقم موحّد للتكلفة أو العائد.'
                : null,
            'mixed_reason_en' => $mixed
                ? 'The members of this group do not share one objective, so no single cost or return figure is stated.'
                : null,
        ];
    }

    /**
     * The group per platform (§15.13) — two ads on one platform roll up into that platform's line.
     *
     * The same `aggregate()` the group total uses, applied one level down, so the platform lines add
     * back to the total by construction rather than by both being computed correctly.
     *
     * @param  array<int, array<string, mixed>>  $rows
     * @return array<int, array<string, mixed>>
     */
    private function groupByPlatform(array $rows): array
    {
        $buckets = [];
        foreach ($rows as $row) {
            $buckets[(string) ($row['provider'] ?? 'unknown')][] = $row;
        }
        ksort($buckets);

        $out = [];
        foreach ($buckets as $provider => $group) {
            $out[] = [
                'provider' => $provider,
                'creative_count' => count($group),
                'creative_ids' => array_map(static fn (array $r): string => (string) ($r['id'] ?? ''), $group),
                'metrics' => $this->metrics->aggregate(array_map(
                    static fn (array $r): mixed => $r['metrics'] ?? null,
                    $group,
                )),
            ];
        }

        return $out;
    }

    /**
     * Who merged or split this group, and when (§15.13).
     *
     * Read by entity id from the append-only log rather than kept on the group row, so a split that
     * dissolved a group still has its record — the trail has to outlive the thing it is about, or the
     * only history is of decisions that were never reversed.
     *
     * @return array<int, array<string, mixed>>
     */
    private function groupAudit(CreativeGroup $group): array
    {
        $entries = AuditLog::query()
            ->where('entity_type', CreativeGroup::class)
            ->where('entity_id', (string) $group->getKey())
            ->when($group->tenant_id !== null, fn ($q) => $q->where('tenant_id', $group->tenant_id))
            ->orderByDesc('created_at')
            ->limit(50)
            ->get(['id', 'action', 'user_id', 'after', 'created_at']);

        $actors = User::query()
            ->whereIn('id', $entries->pluck('user_id')->filter()->unique()->all())
            ->pluck('name', 'id');

        return $entries->map(static fn (AuditLog $entry): array => [
            'id' => (string) $entry->getKey(),
            'action' => $entry->action,
            'at' => $entry->created_at?->toIso8601String(),
            'actor' => $entry->user_id === null ? null : ($actors[$entry->user_id] ?? null),
            'creative_ids' => array_map('strval', (array) ($entry->after['creatives'] ?? array_filter([$entry->after['creative_id'] ?? null]))),
            'group_dissolved' => (bool) ($entry->after['group_dissolved'] ?? false),
        ])->all();
    }

    /** @return array<string, mixed>|null */
    private function groupShape(ExternalCreative $creative): ?array
    {
        if ($creative->creative_group_id === null) {
            return null;
        }

        $group = CreativeGroup::query()->find($creative->creative_group_id);
        if ($group === null) {
            return null;
        }

        return [
            'id' => (string) $group->getKey(),
            'name' => $group->name,
            'method' => $group->method,
            'confirmed' => $group->isConfirmed(),
            'members' => ExternalCreative::query()
                ->where('creative_group_id', $group->getKey())
                ->tap(fn ($q) => BoundAccountVisibility::applyThroughCampaign($q, 'external_creatives.external_campaign_id', 'external_creatives.project_id'))
                ->get(['id', 'provider', 'name'])
                ->map(static fn (ExternalCreative $c): array => [
                    'id' => (string) $c->getKey(),
                    'provider' => $c->provider,
                    'name' => $c->name,
                ])->all(),
        ];
    }

    /** The values the filters can actually take for THIS project, under THIS caller's reach. */
    private function filterOptions(Request $request, ?string $project): array
    {
        return $this->rows->filterOptions(
            function () use ($request, $project) {
                $q = ExternalCreative::query()->tap(fn ($q) => BoundAccountVisibility::applyThroughCampaign($q, 'external_creatives.external_campaign_id', 'external_creatives.project_id'));
                if ($project !== null) {
                    $q->where('project_id', $project);
                }
                $this->applyReach($q, $request);

                return $q;
            },
            /*
             * CONTENT-FILTER-TRUTH-001 — the options describe the CURRENT scope, not the project.
             *
             * «Snapchat selected → Objective choices/counts must describe Snapchat rows in scope.»
             * Each axis is counted with the other filters applied and its own excluded, which is the
             * question a picker is really asked: «if I chose this instead, what would I get».
             */
            $request->only([
                'provider', 'providers', 'format', 'formats', 'status', 'statuses',
                'campaign_ids', 'ad_set_ids', 'ad_ids', 'project_ids', 'client_ids',
                'search', 'kinds', 'objectives',
            ]),
            /*
             * CONTENT-LIBRARY-LIGHT-001 — the ad picker's options travel only when the scope is narrowed to a campaign
             * or an ad set (or an ad is already chosen), or when the caller asks for them (`facet_ads=1`). Unnarrowed, a
             * flat list of thousands of ads is neither usable nor cheap.
             */
            $request->boolean('facet_ads')
                || $request->filled('campaign_ids') || $request->filled('ad_set_ids') || $request->filled('ad_ids'),
        );
    }
}
