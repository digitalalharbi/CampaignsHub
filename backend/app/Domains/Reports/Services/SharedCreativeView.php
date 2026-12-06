<?php

declare(strict_types=1);

namespace App\Domains\Reports\Services;

use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Services\CreativeFatigue;
use App\Domains\Campaigns\Services\CreativeFunnel;
use App\Domains\Campaigns\Services\CreativeInsights;
use App\Domains\Campaigns\Services\CreativeMetrics;
use App\Domains\Campaigns\Services\CreativePresenter;
use App\Domains\Campaigns\Services\CreativePulse;
use App\Domains\Campaigns\Services\CreativeRows;
use App\Domains\Campaigns\Support\CreativeDemoPolicy;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Support\AccountCampaignCeiling;
use App\Domains\Reports\Support\ChosenFigures;
use App\Domains\Reports\Support\ContentCopy;
use App\Domains\Reports\Support\CreativeVisibility;
use App\Domains\Reports\Support\GenericNames;
use App\Domains\Reports\Support\PreviousComparison;
use App\Domains\Reports\Support\ReportCoverage;
use App\Domains\Reports\Support\ReportScope;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * §15.12 — the content sections of a client's report, on the library's own selection.
 *
 * ## There is no user on this request
 *
 * Every other creative surface is protected by the signed-in operator's membership. This one is
 * reachable with nothing but a token, so the ceiling comes from the SHARE row — written by an
 * authenticated operator when the link was made — and is entered explicitly: the tenant, the
 * project, the campaigns, the platforms, the named creatives and groups, the exclusions, the
 * objectives, the paths and the window.
 *
 * Everything the reader sends is INTERSECTED with that ceiling by {@see narrow()}. There is no path
 * through this class by which a query string widens anything. That matters more here than anywhere
 * else in the product: a mistake on an operator's page is visible to one company, and a mistake here
 * is visible to whoever was sent the link.
 *
 * ## It is the same selection the operator sees
 *
 * The rows come from {@see CreativeRows}, the rankings from {@see CreativePulse} and the findings
 * from {@see CreativeInsights} — the same three the dashboard uses, over the same figures. §15.12
 * forbids a second aggregation for the report, and the way to obey that is not to be careful; it is
 * to have no query of one's own. What this class adds is a ceiling and a redaction, and nothing that
 * computes a number.
 *
 * ## Redaction happens on the way out, at one place per shape
 *
 * A hidden figure is removed from the PAYLOAD, not hidden by the page. The distinction is the whole
 * feature: a client who opens the network tab must not find the spend their agency chose not to
 * show them, and an export must not carry it either.
 */
final class SharedCreativeView
{
    /** What a reader may narrow by. Anything else in the query string is ignored, not honoured. */
    private const NARROWABLE = ['from', 'to', 'providers', 'campaign_ids', 'objectives', 'paths', 'kinds', 'search', 'sort', 'page', 'per_page'];

    private const PER_PAGE_MAX = 48;

    /** @var array<string, array<string, mixed>> one resolution per link per request — `ceiling()` is asked several times a page */
    private array $ceilings = [];

    public function __construct(
        private readonly CreativeRows $rows,
        private readonly CreativePulse $pulse,
        private readonly CreativeInsights $insights,
        private readonly CreativePresenter $presenter,
        private readonly CreativeMetrics $metrics,
        private readonly CreativeFatigue $fatigue,
        private readonly CreativeFunnel $funnel,
        private readonly TenantContext $tenants,
        private readonly ProjectContext $projects,
    ) {}

    /**
     * The creative library, inside the link's ceiling — the DETAILED report's section.
     *
     * @param  array<string, mixed>  $requested
     * @return array<string, mixed>
     */
    public function library(ReportShare $share, array $requested): array
    {
        $visibility = $share->creativeVisibility();
        $applied = $this->enter($share, $requested);

        [$from, $to] = [Carbon::parse($applied['from']), Carbon::parse($applied['to'])];

        $query = $this->bounded($share, $applied);

        $perPage = min(max((int) ($requested['per_page'] ?? 24), 1), self::PER_PAGE_MAX);
        $page = max((int) ($requested['page'] ?? 1), 1);
        $total = (clone $query)->count();

        /*
         * REPORT-FILTERS-FUNCTIONAL-001 — a list cannot be ordered by a figure the link withholds.
         *
         * `sort=spend` on a link that hides spend returned the creatives in order of their spend: the amounts were gone and their
         * ranking was not. A sort the reader may not see the figure of falls back to the default order.
         */
        $sort = (string) ($applied['sort'] ?? '');
        if ($visibility->hides($sort) || $this->chosenHides($share, $sort)) {
            $sort = '';
        }

        $creatives = $this->rows->applySort($query, $sort, $from, $to)
            ->forPage($page, $perPage)
            ->get();

        $rows = $this->withoutComparison($share, $this->rows->present($creatives, $from, $to, withFatigue: true, withPrevious: true));

        return [
            'creatives' => array_map(fn (array $row): array => $this->redactRow($row, $visibility), $rows),
            'page' => $page,
            'per_page' => $perPage,
            'total' => $total,
            'period' => ['from' => $applied['from'], 'to' => $applied['to']],
            'applied' => self::clientApplied($applied),
            'available' => $this->available($share),
            'permissions' => $visibility->toArray(),
            'hidden' => $this->hiddenCount($share),
        ];
    }

    /**
     * The rankings, the states and the findings — the EXECUTIVE summary's section.
     *
     * Every creative inside the ceiling is read, not a page of them: a «best video» computed from the
     * first twenty-four rows is a best video of a page, and the reader has no way to know that.
     *
     * @param  array<string, mixed>  $requested
     * @return array<string, mixed>
     */
    public function summary(ReportShare $share, array $requested): array
    {
        $visibility = $share->creativeVisibility();
        $applied = $this->enter($share, $requested);

        [$from, $to] = [Carbon::parse($applied['from']), Carbon::parse($applied['to'])];

        /*
         * REPORT-FILTERS-FUNCTIONAL-001 — the pulse and the findings read each row's `previous`. With the comparison off the rows carry none,
         * so «fastest growing», «declining» and every against-itself finding are empty by construction, not by filtering their result.
         */
        $rows = $this->withoutComparison($share, $this->rows->present(
            $this->bounded($share, $applied)->get(),
            $from,
            $to,
            withFatigue: true,
            withPrevious: true,
        ));

        // REPORT-MOVERS-VISIBLE-METRIC-001 — movers on a figure this link withholds would read «معدل العائد» with no change beside it.
        $payload = $this->pulse->build($rows, $from, $to, static fn (string $metric): bool => $visibility->hides($metric));

        if ($visibility->insights) {
            $payload['insights'] = $this->redactInsights($this->insights->build($rows, $from, $to), $visibility);
        }

        if (! $share->sectionVisibility()->previous_comparison) {
            unset($payload['previous_period']);
            if (is_array($payload['insights'] ?? null)) {
                unset($payload['insights']['previous_period']);
                $payload['insights']['items'] = array_map(static function ($item) {
                    unset($item['previous_period']);

                    return $item;
                }, (array) ($payload['insights']['items'] ?? []));
            }
        }

        // SHARE-COPY-LEAK-001 review — the summary's money companions at every depth, not only where a section was named.
        return self::withoutMoneyCompanions($this->redactSummary($payload, $visibility), $visibility) + [
            'applied' => self::clientApplied($applied),
            'available' => $this->available($share),
            'permissions' => $visibility->toArray(),
        ];
    }

    /**
     * One creative, in depth — refused for anything the link does not carry.
     *
     * The refusal is the point of the method. A creative excluded from a link must not open by URL,
     * by id, by group id, or by any other address; so the lookup runs through the SAME bounded query
     * the list does rather than fetching by primary key and checking afterwards. A check after the
     * fetch is a check somebody removes.
     *
     * @param  array<string, mixed>  $requested
     * @return array<string, mixed>|null null when this link may not show this creative
     */
    public function detail(ReportShare $share, string $creativeId, array $requested): ?array
    {
        $visibility = $share->creativeVisibility();

        if (! $visibility->creatives) {
            return null;
        }

        $applied = $this->enter($share, $requested);
        [$from, $to] = [Carbon::parse($applied['from']), Carbon::parse($applied['to'])];

        $model = $this->bounded($share, $applied)->whereKey($creativeId)->first();

        if ($model === null) {
            return null;
        }

        $days = $from->diffInDays($to) + 1;
        $prevTo = $from->copy()->subDay();
        $prevFrom = $prevTo->copy()->subDays($days - 1);

        $id = (string) $model->getKey();
        $current = $this->metrics->forCreatives([$id], $from, $to)[$id] ?? null;
        $previous = $this->metrics->forCreatives([$id], $prevFrom, $prevTo)[$id] ?? null;

        $campaign = $model->campaign_id === null ? null : UnifiedCampaign::query()->find($model->campaign_id);
        $objective = $campaign?->objective;

        $detail = $this->presenter->detail($model, $campaign);
        $detail['objective'] = $objective;
        $detail['path'] = $this->metrics->pathFor($objective)->value;
        /*
         * The creative's OWN figures decide which metrics headline it — not the family alone.
         *
         * `headline()` takes the figures as a second argument and every Content-side caller passes
         * them (`CreativeRows`, `CreativeAnalysisController`); this one did not. With no figures the
         * service answers a different question in BOTH directions: it strikes the ad-grain results a
         * creative may legitimately have — `leads`, `installs`, `sign_ups` and the costs derived from
         * them — and it keeps metrics this creative never reported, because the answerability filter
         * is skipped. So the client's report and the operator's content card, looking at one creative
         * over one window, disagreed about what it should be judged on: the report headlined figures
         * that were blank and omitted the ones that were real.
         *
         * `$current` is this creative's figures for exactly this window, resolved two lines above.
         */
        $detail['headline_metrics'] = $this->metrics->headline($objective, $current);
        $detail['metrics'] = $current;
        $detail['previous'] = $previous;
        $detail['fatigue'] = $this->fatigue->assess($current ?? ['active_days' => 0], $previous);
        $comparing = $share->sectionVisibility()->previous_comparison;
        if (! $comparing) {
            $detail = PreviousComparison::stripCreativeRow($detail);
        }

        return self::withoutMoneyCompanions([
            'creative' => $this->redactRow($detail, $visibility),
            'period' => ['from' => $applied['from'], 'to' => $applied['to'], 'days' => $days],
            ...($comparing ? ['previous_period' => ['from' => $prevFrom->toDateString(), 'to' => $prevTo->toDateString()]] : []),
            // The same reshaping of the same figures the operator's page shows — with the per-stage
            // cost removed when the link withholds spend, since a cost per step IS spend divided.
            'funnel' => $this->redactFunnel($this->funnel->build($current), $visibility),
            'trend' => $this->trend($id, $from, $to, $visibility),
            'by_platform' => $this->byPlatform($share, $model, $from, $to, $visibility),
            /*
             * CLIENT-REPORT-ENTITY-BOUNDARY-001 — «how this creative did in each campaign» is gone.
             *
             * The block was a campaign roster with figures beside it: every campaign that ran this
             * ad, by internal name and id, on the link an agency sends a merchant. Unlike the tables
             * elsewhere it cannot be folded to platforms — a creative belongs to one provider, so a
             * platform split of it is one row — and there is no client question the roster answered
             * that the creative's own totals above do not.
             */
            'by_campaign' => [],
            /*
             * REPORT-OBJECTIVE-005 — where every one of these figures came from.
             *
             * A creative's numbers are what the ad platform reported about its own delivery. Only a
             * store-confirmed order can claim otherwise, and none of these are that, so the label is
             * fixed rather than computed — a field that sometimes said «store confirmed» because a
             * join happened to succeed would be worse than no field at all.
             */
            'attribution' => [
                'source' => 'platform_reported',
                'note_ar' => 'الأرقام كما أبلغت عنها المنصة الإعلانية نفسها، ضمن نافذة العزو المعتمدة لديها.',
                'note_en' => 'Figures as the ad platform reported them, inside its own attribution window.',
            ],
            'permissions' => $visibility->toArray(),
        ], $visibility);
    }

    /**
     * Two or more creatives side by side, and never an overall winner across marketing paths.
     *
     * @param  list<string>  $ids
     * @param  array<string, mixed>  $requested
     * @return array<string, mixed>|null null when comparison is not permitted on this link
     */
    public function compare(ReportShare $share, array $ids, array $requested): ?array
    {
        $visibility = $share->creativeVisibility();

        if (! $visibility->creatives || ! $visibility->comparison) {
            return null;
        }

        $applied = $this->enter($share, $requested);
        [$from, $to] = [Carbon::parse($applied['from']), Carbon::parse($applied['to'])];

        // Bounded first, THEN filtered to what was asked for: an id outside the ceiling drops out
        // here rather than being trusted because the reader named it.
        $creatives = $this->bounded($share, $applied)->whereIn('id', $ids)->get();

        if ($creatives->count() < 2) {
            return null;
        }

        $rows = $this->withoutComparison($share, $this->rows->present($creatives, $from, $to, withFatigue: false, withPrevious: true));

        $objectives = array_values(array_unique(array_map(
            static fn (array $r): ?string => $r['objective'],
            $rows,
        )));

        $verdict = count($objectives) <= 1
            ? ['comparable' => true, 'reason' => null, 'reason_ar' => null]
            : $this->metrics->comparable($objectives[0], $objectives[1]);

        return [
            'creatives' => array_map(fn (array $row): array => $this->redactRow($row, $visibility), $rows),
            'period' => ['from' => $applied['from'], 'to' => $applied['to']],
            'comparable' => $verdict['comparable'],
            'reason' => $verdict['reason'],
            'reason_ar' => $verdict['reason_ar'],
            'permissions' => $visibility->toArray(),
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function withoutComparison(ReportShare $share, array $rows): array
    {
        return $share->sectionVisibility()->previous_comparison ? $rows : array_map(PreviousComparison::stripCreativeRow(...), $rows);
    }

    /** An order by a KPI the link did not choose ranks by a figure it does not carry. */
    private function chosenHides(ReportShare $share, string $sort): bool
    {
        $report = $sort === '' ? null : Report::withoutGlobalScopes()->find($share->report_id);

        return $report !== null && ChosenFigures::for($report, $share)->hidesMetric($sort);
    }

    // ---- the ceiling --------------------------------------------------------------------------

    /**
     * Enter the share's tenant and project, and work out what this request actually resolves to.
     *
     * The two happen together because neither is safe alone: entering a tenant without narrowing the
     * request would leave the query open inside it, and narrowing without entering would run against
     * whatever context the process happened to be holding.
     *
     * @param  array<string, mixed>  $requested
     * @return array<string, mixed>
     */
    private function enter(ReportShare $share, array $requested): array
    {
        $ceiling = $this->ceiling($share);

        $this->tenants->setTenantId((string) $share->tenant_id);
        /*
         * A ceiling with no project sets the IMPOSSIBLE id, never the empty string.
         *
         * The explicit filter uses that sentinel already — «an empty value matches NOTHING rather
         * than everything» — but the ambient project context was set to the raw value, and the global
         * `ProjectScope` then added a second condition binding `''` to a uuid column. Postgres refuses
         * it, so the endpoint answered 500 rather than an empty page: `invalid input syntax for type
         * uuid: ""`. Shares carrying no scope at all are not hypothetical — `DemoAccountsSeeder`
         * creates them, and so does any link minted before the scope existed.
         *
         * Fail-closed and fail-QUIET: the same «matches nothing» the filter means, expressed in the
         * one place that was saying it differently.
         */
        $this->projects->setProjectId($ceiling['project_id'] === '' ? ReportScope::IMPOSSIBLE : $ceiling['project_id']);

        $requested = array_intersect_key($requested, array_flip(self::NARROWABLE));

        $earliest = Carbon::parse($ceiling['earliest'])->startOfDay();
        $latest = Carbon::parse($ceiling['latest'])->startOfDay();

        $from = $this->clamp($requested['from'] ?? null, $earliest, $latest, $earliest);
        $to = $this->clamp($requested['to'] ?? null, $earliest, $latest, $latest);
        if ($from->greaterThan($to)) {
            [$from, $to] = [$to, $from];
        }

        return [
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'providers' => $this->narrow($requested['providers'] ?? null, $ceiling['providers']),
            'campaign_ids' => AccountCampaignCeiling::campaigns(
                $this->narrow($requested['campaign_ids'] ?? null, $ceiling['campaign_ids']),
                $ceiling['account_ids'],
                $ceiling['project_id'],
            ),
            'objectives' => $this->narrow($requested['objectives'] ?? null, $ceiling['objectives']),
            'paths' => $this->narrow($requested['paths'] ?? null, $ceiling['paths']),
            // Creative TYPE is not a ceiling axis — it is a way of reading the same content, and an
            // operator who shared a video has shared it whether or not the reader ticks «video».
            'kinds' => array_values(array_filter((array) ($requested['kinds'] ?? []))),
            'search' => trim((string) ($requested['search'] ?? '')),
            'sort' => (string) ($requested['sort'] ?? ''),
        ];
    }

    /**
     * The query every read here starts from — the ceiling, then the reader's narrowing.
     *
     * The named creatives, the named groups and the exclusions are applied from the SHARE and are
     * never taken from `$applied`, because there is no client-facing control for them. A bound the
     * reader cannot set is a bound a tampered URL cannot loosen either.
     *
     * @param  array<string, mixed>  $applied
     */
    private function bounded(ReportShare $share, array $applied, bool $ignoreExclusions = false): Builder
    {
        $ceiling = $this->ceiling($share);

        $query = ExternalCreative::query();

        /*
         * The project bound, applied even though the tenant scope is already on the model.
         *
         * A ceiling with no project is a link to a whole tenant's content, so an empty value here
         * matches NOTHING rather than everything — the same choice `LiveReportService` makes, for
         * the same reason: a visibly empty link gets reported, and a silently wide one does not.
         */
        $query->where('project_id', $ceiling['project_id'] === '' ? ReportScope::IMPOSSIBLE : $ceiling['project_id']);

        /*
         * CREATIVE-DISPLAY-001 — the link's display policy, enforced at the ONE query every listing and every direct read starts from.
         * A creative the policy leaves out is therefore absent from the library, the summary, the comparison AND its own address.
         * The window is the report's: the reader's narrowing, clamped inside the ceiling.
         */
        $display = $share->creativeDisplay();
        if ($display?->filtersByPeriod()) {
            $window = $this->activityWindow($ceiling, $applied);
            $this->rows->applyPeriodActivity($query, $window[0], $window[1]);
        }

        /*
         * REPORT-FILTERS-FUNCTIONAL-001 — the campaign bound is the ceiling's whenever the caller brings none, and never «no bound».
         *
         * `available()` builds its filter options with an empty campaign list, which read as «every campaign of the project»: a link
         * over two campaigns offered the platforms and objectives of all of them. And a ceiling that names no campaign and no
         * account — what a report with nothing in its period leaves behind — listed the whole project's content. Both resolve here,
         * to the ceiling's campaigns inside its accounts, or to the impossible id.
         */
        $campaigns = $applied['campaign_ids'] !== []
            ? $applied['campaign_ids']
            : AccountCampaignCeiling::campaigns($ceiling['campaign_ids'], $ceiling['account_ids'], $ceiling['project_id']);

        $this->rows->applyFilters($query, [
            'providers' => $applied['providers'],
            'campaign_ids' => $campaigns === [] ? [ReportScope::IMPOSSIBLE] : $campaigns,
            // The account axis itself, as the live lists of the same link apply it (REPORT-SOURCE-ISOLATION-001): one link, one set.
            'account_ids' => $ceiling['account_ids'],
            'objectives' => $applied['objectives'],
            'paths' => $applied['paths'],
            'kinds' => $applied['kinds'],
            // Applied below, over what this link may show (see `searchWithin()`).
            'search' => '',
            'creative_ids' => $ceiling['creative_ids'],
            'creative_group_ids' => $ceiling['creative_group_ids'],
            'excluded_creative_ids' => $ignoreExclusions ? [] : $ceiling['excluded_creative_ids'],
        ]);

        $this->searchWithin($query, $share, (string) ($applied['search'] ?? ''));

        return $query;
    }

    /**
     * REPORT-FILTERS-FUNCTIONAL-001 — a reader searches what the link shows them, and nothing it withholds.
     *
     * The library's search matched the name, the headline and the ad copy, whatever the link showed. On a link that withholds
     * the headline or the copy, a search that finds a creative says the withheld text contains the word, one guess at a time;
     * on a link that shows content under generic labels, the same is true of the name. Each column is searched only while the
     * link shows it, and a search with nothing left to look in finds nothing.
     */
    private function searchWithin(Builder $query, ReportShare $share, string $search): void
    {
        $search = trim($search);
        if ($search === '') {
            return;
        }

        $visibility = $share->creativeVisibility();
        $columns = array_keys(array_filter([
            'name' => ! GenericNames::for(null, $share)->chose('content'),
            'headline' => $visibility->headline,
            'body' => $visibility->adCopy,
        ]));

        if ($columns === []) {
            $query->whereRaw('1 = 0');

            return;
        }

        $query->where(function ($q) use ($columns, $search): void {
            foreach ($columns as $column) {
                $q->orWhere('external_creatives.'.$column, 'ilike', "%{$search}%");
            }
        });
    }

    /**
     * The days a creative must have been active in to be listed under the `activity` policy.
     *
     * @param  array<string, mixed>  $ceiling
     * @param  array<string, mixed>  $applied
     * @return array{0: Carbon, 1: Carbon}
     */
    private function activityWindow(array $ceiling, array $applied): array
    {
        $today = Carbon::now()->startOfDay();
        $from = Carbon::parse((string) ($applied['from'] ?? $ceiling['earliest']))->startOfDay();
        $to = Carbon::parse((string) ($applied['to'] ?? $ceiling['latest']))->startOfDay();

        return [$from, $to->greaterThan($today) ? $today : $to];
    }

    /**
     * REPORT-OWNER-CONTROLS-ALL-001 — how many creatives inside this link's ceiling its Owner took off it.
     *
     * Counted against the same ceiling WITHOUT the exclusions, so an id from another project or tenant
     * counts for nothing. A file or page that omits content its totals still include says so with this.
     */
    public function hiddenCount(ReportShare $share): int
    {
        $excluded = $this->ceiling($share)['excluded_creative_ids'];
        if ($excluded === []) {
            return 0;
        }

        return $this->bounded($share, $this->enter($share, []), ignoreExclusions: true)
            ->whereIn('external_creatives.id', $excluded)
            ->count();
    }

    /**
     * The ceiling, normalised, read defensively.
     *
     * This is JSON written by an earlier version of the app, so a missing key must degrade to
     * «nothing» wherever a value would otherwise widen — and to «no bound» only where an empty axis
     * genuinely means the operator declined to narrow it.
     *
     * @return array<string, mixed>
     */
    private function ceiling(ReportShare $share): array
    {
        $key = (string) $share->getKey();

        return $this->ceilings[$key] ??= $this->resolveCeiling($share);
    }

    /** @return array<string, mixed> */
    private function resolveCeiling(ReportShare $share): array
    {
        $scope = (array) ($share->scope ?? []);
        $report = null;

        /*
         * REPORT-SHARE-CONTENT-SCOPE-001 (Owner 2026-12-06, Razzah Avenue link) — a link made with no ceiling reads its REPORT's.
         *
         * A snapshot link created without choosing creatives, objectives or paths is stored with no scope at all
         * (`ReportShareController::store` builds one only for a live link or a narrowed one, and the client, scheduled-mail and
         * delivery-pack doors never build one). This class then read «no project» as «match nothing» and the window as «the last
         * 30 days from today», so every such link printed «لا يوجد إعلان ضمن هذا التحديد» under «تحليل الإعلان» and «0 محتوى»
         * under «كل المحتوى» — over a report whose own roster listed 227 ads that spent in its period.
         *
         * The fallback is the report itself: its project, the campaigns and platforms it covers ({@see ReportCoverage}, the same
         * reading `ReportShareController::scopeFor` uses to build a link's ceiling) and its own period. That is exactly what the
         * report already publishes on the same link, so nothing the link did not already show becomes reachable. A report with
         * no project still resolves to nothing, as before.
         */
        if ((string) ($scope['project_id'] ?? '') === '' || ! array_key_exists('earliest', $scope) || ! array_key_exists('latest', $scope)) {
            $report = Report::withoutGlobalScopes()->find($share->report_id);
        }
        if ($report !== null && (string) ($scope['project_id'] ?? '') === '' && (string) ($report->project_id ?? '') !== '') {
            $scope = [
                'project_id' => (string) $report->project_id,
                'campaign_ids' => ReportCoverage::campaigns($report),
                'providers' => ReportCoverage::providers($report),
            ] + $scope;
        }

        $list = static fn (string $key): array => array_values(array_filter(array_map(
            static fn ($v): string => is_scalar($v) ? trim((string) $v) : '',
            (array) ($scope[$key] ?? []),
        ), static fn (string $v): bool => $v !== ''));

        // A link with no window of its own opens on its report's period, not on a month counted back from today.
        $earliest = $scope['earliest'] ?? $report?->period_start?->toDateString() ?? Carbon::now()->subDays(30)->toDateString();
        $latest = $scope['latest'] ?? $report?->period_end?->toDateString() ?? Carbon::now()->toDateString();

        return [
            'project_id' => (string) ($scope['project_id'] ?? ''),
            'campaign_ids' => $list('campaign_ids'),
            'account_ids' => $list('account_ids'),
            'providers' => $list('providers'),
            'objectives' => $list('objectives'),
            'paths' => $list('paths'),
            'creative_ids' => $list('creative_ids'),
            'creative_group_ids' => $list('creative_group_ids'),
            'excluded_creative_ids' => $list('excluded_creative_ids'),
            'earliest' => (string) $earliest,
            'latest' => (string) $latest,
        ];
    }

    /**
     * The filter values this link may offer — derived from what is actually inside its ceiling.
     *
     * Not from the ceiling's own lists: a share naming eight campaigns of which two have creatives
     * would offer six controls that return nothing. And not from an enum, which would offer
     * platforms this client has never been on.
     *
     * @return array<string, mixed>
     */
    private function available(ReportShare $share): array
    {
        $ceiling = $this->ceiling($share);

        $base = fn (): Builder => $this->bounded($share, [
            'providers' => [], 'campaign_ids' => [], 'objectives' => [], 'paths' => [],
            'kinds' => [], 'search' => '',
        ]);

        $options = $this->rows->filterOptions($base);

        return [
            'providers' => $options['providers'],
            /*
             * CLIENT-LIVE-LINK-SAFETY-001 — no campaign is offered to a shared link, by name or id:
             * a client narrows by platform, objective, type and date, never by the agency's filing.
             */
            'campaigns' => [],
            /*
             * CONTENT-FILTER-TRUTH-001 — the canonical five, and no «المسار التسويقي» beside them.
             *
             * This surface inherited both controls from the library, so a CLIENT was shown the same
             * duplication the owner reported internally: one axis asked twice, with «التحويل
             * والمبيعات» and «المبيعات» selectable at once. The sibling check that found it is the
             * reason the key is gone here too rather than only where the report came from.
             */
            'objectives' => $options['objectives'],
            'kinds' => $options['kinds'],
            'earliest' => $ceiling['earliest'],
            'latest' => $ceiling['latest'],
        ];
    }

    /**
     * The filters echoed back to a shared link, without the campaign ids the ceiling resolved to —
     * the reader never chose them and the response is not where they learn what they are.
     *
     * @param  array<string,mixed>  $applied
     * @return array<string,mixed>
     */
    private static function clientApplied(array $applied): array
    {
        unset($applied['campaign_ids']);

        return $applied;
    }

    /**
     * The requested members the ceiling actually contains.
     *
     * An empty request means «the whole ceiling»; a request of only forbidden members lands here too,
     * so the failure mode of a tampered URL is the link's normal view rather than somebody else's
     * data.
     *
     * @param  list<string>  $allowed
     * @return list<string>
     */
    private function narrow(mixed $requested, array $allowed): array
    {
        if (! is_array($requested) || $requested === []) {
            return $allowed;
        }

        $asked = array_values(array_filter(array_map(strval(...), $requested)));

        if ($allowed === []) {
            return $asked;   // no bound on this axis — the reader's own filter stands alone.
        }

        $both = array_values(array_intersect($asked, $allowed));

        // Asked for things, none of them granted → the ceiling, never «no bound».
        return $both === [] ? $allowed : $both;
    }

    private function clamp(mixed $value, Carbon $min, Carbon $max, Carbon $default): Carbon
    {
        if (! is_string($value) || $value === '') {
            return $default->copy();
        }

        try {
            $date = Carbon::parse($value)->startOfDay();
        } catch (\Throwable) {
            return $default->copy();
        }

        return $date->lessThan($min) ? $min->copy() : ($date->greaterThan($max) ? $max->copy() : $date);
    }

    // ---- redaction ----------------------------------------------------------------------------

    /**
     * One creative row, with everything this link withholds actually removed.
     *
     * Removed rather than blanked where the field would otherwise announce itself: a `headline` key
     * holding an empty string tells the reader a headline exists and is being kept from them, which
     * is a slightly different disclosure and a much more irritating page.
     *
     * @param  array<string, mixed>  $row
     * @return array<string, mixed>
     */
    public function redactRow(array $row, CreativeVisibility $visibility): array
    {
        /*
         * CLIENT-REPORT-ENTITY-BOUNDARY-001 — the campaign a creative sat in does not travel.
         *
         * Every creative row that reaches a shared link passes through here — the library, the
         * detail, the movement cards, the alerts — which is why the removal is here and not at each
         * of those call sites. `CreativePresenter` puts the campaign on the row because the OPERATOR's
         * own creative screens need it, and the objective it carries is what decides the headline
         * metrics this creative is judged on. The objective is a fact about the work; the name and
         * the id are the agency's filing.
         *
         * Removed rather than blanked, for the reason the visibility rules give below: a key present
         * and empty tells a reader that a value exists and is being kept from them.
         */
        unset($row['campaign_name'], $row['campaign_id'], $row['ad_set_name'], $row['ad_set_id']);

        /*
         * REPORT-FILTERS-FUNCTIONAL-001 — which of the agency's ad accounts carried a creative is not a client's business.
         *
         * Every row arrived with `ad_account: {id, name}` — the operator library's column — so a link that withholds account names
         * on its accounts table published them, with the internal id, on every content card, in the summary, in the PDF document
         * and in the files. No client surface draws it. Removed, not nulled: there is no column to leave empty.
         */
        unset($row['ad_account']);

        foreach ($visibility->hiddenMetrics() as $metric) {
            /*
             * `availability` goes with the figure and its `reported` flag — CONTENT-RESULT-AVAILABILITY-001.
             *
             * It is a third map keyed by the same metric names, and leaving its entry behind is the
             * failure the paragraph above names: a key present and empty tells a reader that a value
             * exists and is being kept from them. Worse here, because this map's whole job is to say
             * something ABOUT a metric — «this one is not measurable» is a sentence about a figure
             * the client was not supposed to know this report holds.
             */
            if (isset($row['metrics']) && is_array($row['metrics'])) {
                unset($row['metrics'][$metric], $row['metrics']['reported'][$metric], $row['metrics']['availability'][$metric]);
            }
            if (isset($row['previous']) && is_array($row['previous'])) {
                unset($row['previous'][$metric], $row['previous']['reported'][$metric], $row['previous']['availability'][$metric]);
            }
        }

        /*
         * FATIGUE-REAL-SIGNALS-001 — the window's two halves and the fatigue signals carry figures too.
         *
         * A half's CPM is spend over impressions, and a signal carries the two values it compared. Both
         * are nested below the keys the loop above reaches, so they are named here: a hidden metric
         * leaves the halves, and a signal on a hidden metric keeps its direction and loses its values —
         * «CPM rose» is delivery context the client may see; «13.00 against 10.00» is the spend.
         */
        foreach ($visibility->hiddenMetrics() as $metric) {
            foreach (['metrics', 'previous'] as $bag) {
                foreach (['early', 'late'] as $half) {
                    if (isset($row[$bag]['decay'][$half]) && is_array($row[$bag]['decay'][$half])) {
                        unset($row[$bag]['decay'][$half][$metric]);
                    }
                }
            }
        }

        if (isset($row['fatigue']['signals']) && is_array($row['fatigue']['signals'])) {
            $row['fatigue']['signals'] = self::redactSignals($row['fatigue']['signals'], $visibility);
        }

        /*
         * CLIENT-REPORT-MONEY-REDACTION-001 — a hidden figure takes its ORIGINAL with it.
         *
         * The loop above removes the CONVERTED column, which is the only place money lived when this
         * redaction was written. `CreativeMetrics::MONEY_TRUTH` has emitted five companions beside it
         * since CREATIVE-MONEY-TRUTH-001, and on production they are where the money actually IS:
         * every Snapchat account is USD with no USD→SAR rate, so `spend` is null by FX-001's design
         * and `spend_original` holds the real amount. Unsetting the null and shipping the figure is
         * the exact thing this class's own docblock forbids — a client opening the network tab found
         * the spend their agency chose not to show them, to the byte.
         *
         * It was invisible because every client-report surface read money through `metricState`,
         * which looks at the converted column alone. The two defects were hiding each other, and
         * fixing the renderer first would have turned a payload leak into a printed one.
         *
         * The currency NAME is shared by both keys, so it goes only when neither figure survives:
         * stripping it while spend is still permitted would leave the client «412.50» of something.
         */
        $moneyCompanions = array_merge(
            $visibility->spend ? [] : CreativeVisibility::MONEY_COMPANIONS['spend'],
            $visibility->revenue ? [] : CreativeVisibility::MONEY_COMPANIONS['revenue'],
            ! $visibility->spend && ! $visibility->revenue ? CreativeVisibility::MONEY_CURRENCY_KEYS : [],
        );

        foreach ($moneyCompanions as $key) {
            if (isset($row['metrics']) && is_array($row['metrics'])) {
                unset($row['metrics'][$key]);
            }
            if (isset($row['previous']) && is_array($row['previous'])) {
                unset($row['previous'][$key]);
            }
        }

        /*
         * The headline metric LIST is filtered too, not only the figures.
         *
         * The card renders whatever this list names, so leaving `roas` in it after removing the ROAS
         * figure produces a labelled empty slot — the reader is told exactly which number is being
         * withheld, which is not what the operator asked for when they hid it.
         */
        if (isset($row['headline_metrics']) && is_array($row['headline_metrics'])) {
            $row['headline_metrics'] = array_values(array_filter(
                $row['headline_metrics'],
                static fn ($m): bool => ! $visibility->hides((string) $m),
            ));
        }

        if (isset($row['copy']) && is_array($row['copy'])) {
            if (! $visibility->adCopy) {
                unset($row['copy']['body'], $row['copy']['description']);
            }
            if (! $visibility->headline) {
                unset($row['copy']['headline']);
            }
            if (! $visibility->cta) {
                unset($row['copy']['cta']);
            }
            if ($row['copy'] === []) {
                unset($row['copy']);
            }
        }

        if (! $visibility->destinationUrl) {
            unset($row['destination_url']);
        }

        // Platform record ids are internal plumbing; a client link has no use for them and they are
        // the kind of value that ends up quoted in a support ticket as though it meant something.
        unset($row['external_ids']);

        if (isset($row['preview']) && is_array($row['preview'])) {
            if (! $visibility->video) {
                // The player is fed from this key. Removing it is what makes «no video» true in the
                // payload rather than true only in the component that chose not to render one.
                $row['preview']['video_url'] = null;
                // META-WATCH-ON-PLATFORM-001 — the same switch governs the link that plays the ad elsewhere.
                $row['preview']['watch_url'] = null;
                // MEDIA-PLATFORM-EMBED-001 — and the platform's own player: «no video» means no film from anywhere.
                $row['preview']['embed_url'] = null;
            }

            /*
             * `can_zoom` and `can_download` are affordances, and they are described honestly.
             *
             * Turning zoom off does not make the image secret — a reader can save any picture their
             * browser has drawn, here as on every website. What these do is remove the controls and,
             * for download, the URL that fed the download button. The bound that actually withholds a
             * creative is EXCLUDING it from the link, which is a ceiling decision, not a flag.
             */
            $row['preview']['can_zoom'] = $visibility->imageZoom;
            $row['preview']['can_download'] = $visibility->download;

            $row['preview'] = $this->redactCards($row['preview'], $visibility);
            // SHARE-COPY-LEAK-001 — the envelope's own words (`text`) and every card's copy, through the one rule.
            $row['preview'] = ContentCopy::preview($row['preview'], $visibility);
        }

        return $row;
    }

    /**
     * A fatigue signal on a hidden metric keeps its direction and loses its two values — FATIGUE-REAL-SIGNALS-001.
     *
     * One definition for the row's own signals and the copy an alert carries beside it.
     *
     * @param  array<int|string, mixed>  $signals
     * @return array<int|string, mixed>
     */
    private static function redactSignals(array $signals, CreativeVisibility $visibility): array
    {
        $signalMetric = static fn (string $key): string => match (true) {
            // Its two values are the spend of each period.
            $key === 'spend_without_results' => 'spend',
            str_ends_with($key, '_decay') => substr($key, 0, -6),
            default => $key,
        };

        return array_map(static function ($signal) use ($visibility, $signalMetric) {
            if (is_array($signal) && $visibility->hides($signalMetric((string) ($signal['key'] ?? '')))) {
                $signal['current'] = null;
                $signal['previous'] = null;
            }

            return $signal;
        }, $signals);
    }

    /**
     * SHARE-COPY-LEAK-001 review — CLIENT-REPORT-MONEY-REDACTION-001 at every depth of a payload.
     *
     * `redactRow` removes a hidden figure's ORIGINAL (`spend_original`, its withheld-row count and the currency name) from a row's
     * own bags. The summary and the detail also carry money beside sections that are not rows — each fatigue alert's provenance,
     * the spend split by kind, the image-against-video aggregates, the per-platform siblings — and on Production those originals
     * are where the money IS (USD accounts with no USD→SAR rate). Every key here is money and nothing else, so it is removed
     * wherever it appears rather than section by section.
     *
     * @param  array<int|string, mixed>  $node
     * @return array<int|string, mixed>
     */
    private static function withoutMoneyCompanions(array $node, CreativeVisibility $visibility): array
    {
        $keys = array_merge(
            $visibility->spend ? [] : CreativeVisibility::MONEY_COMPANIONS['spend'],
            $visibility->revenue ? [] : CreativeVisibility::MONEY_COMPANIONS['revenue'],
            ! $visibility->spend && ! $visibility->revenue ? CreativeVisibility::MONEY_CURRENCY_KEYS : [],
        );
        if ($keys === []) {
            return $node;
        }

        $walk = static function (array $node) use (&$walk, $keys): array {
            foreach ($node as $key => $value) {
                if (is_string($key) && in_array($key, $keys, true)) {
                    unset($node[$key]);

                    continue;
                }
                if (is_array($value)) {
                    $node[$key] = $walk($value);
                }
            }

            return $node;
        };

        return $walk($node);
    }

    /**
     * A carousel's cards obey the same switches as the creative's own copy (§15.12).
     *
     * Each card carries its own headline, body, call to action and destination — the same four things
     * the link can withhold one level up. A link that hides the ad copy and then ships four cards each
     * holding a headline has not hidden the ad copy; it has moved it. The video switch applies here
     * too, because a video card is a video.
     *
     * Keys are REMOVED, never blanked, for the reason `redactRow` gives above — and the cards
     * themselves are never emptied out, because the pictures are what a carousel IS and hiding those
     * is a decision made by excluding the creative from the link, not by a copy switch.
     *
     * @param  array<string, mixed>  $preview
     * @return array<string, mixed>
     */
    private function redactCards(array $preview, CreativeVisibility $visibility): array
    {
        if (! is_array($preview['cards'] ?? null)) {
            return $preview;
        }

        $preview['cards'] = array_map(static function (array $card) use ($visibility): array {
            if (! $visibility->video) {
                $card['video_url'] = null;
            }

            return $card;
        }, $preview['cards']);

        return $preview;
    }

    /**
     * The summary payload, with hidden figures gone from the rankings as well as from the cards.
     *
     * The winner of a ranking computed on a hidden metric is still named — «your best awareness
     * creative, judged on CPM» is a useful sentence without the CPM — but the VALUE goes, and the
     * card is told the value went, so it renders the ranking rather than a blank number.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    private function redactSummary(array $payload, CreativeVisibility $visibility): array
    {
        $winner = function (array $entry) use ($visibility): array {
            if (isset($entry['creative']) && is_array($entry['creative'])) {
                $entry['creative'] = $this->redactRow($entry['creative'], $visibility);
            }
            if (isset($entry['metric']) && $visibility->hides((string) $entry['metric'])) {
                $entry['value'] = null;
                $entry['value_hidden'] = true;
            }
            if (! $visibility->spend) {
                $entry['spend'] = null;
            }

            return $entry;
        };

        foreach (['best_by_objective', 'best_image', 'best_video'] as $section) {
            if (is_array($payload[$section] ?? null)) {
                $payload[$section] = array_map($winner, $payload[$section]);
            }
        }

        foreach (['fastest_growing', 'declining'] as $section) {
            if (is_array($payload[$section]['items'] ?? null)) {
                $payload[$section]['items'] = array_map(function (array $move) use ($visibility): array {
                    $move['creative'] = $this->redactRow($move['creative'], $visibility);
                    if ($visibility->hides((string) ($move['metric'] ?? ''))) {
                        $move['current'] = null;
                        $move['previous'] = null;
                        // The page never prints a hidden mover's change, so the payload does not carry it either.
                        $move['change'] = null;
                        $move['improvement'] = null;
                        $move['value_hidden'] = true;
                    }

                    return $move;
                }, $payload[$section]['items']);
            }
        }

        foreach (['fatigued', 'watch', 'insufficient_data'] as $bucket) {
            if (is_array($payload['fatigue'][$bucket]['items'] ?? null)) {
                $payload['fatigue'][$bucket]['items'] = array_map(
                    fn (array $row): array => $this->redactRow($row, $visibility),
                    $payload['fatigue'][$bucket]['items'],
                );
            }
        }

        if (is_array($payload['fatigue']['alerts']['items'] ?? null)) {
            $payload['fatigue']['alerts']['items'] = array_map(function (array $alert) use ($visibility): array {
                $alert['creative'] = $this->redactRow($alert['creative'], $visibility);
                if (! $visibility->spend) {
                    $alert['spend'] = null;
                }
                // SHARE-COPY-LEAK-001 review — the alert carries its own copy of the signals; a spend signal's two values are the spend.
                if (is_array($alert['signals'] ?? null)) {
                    $alert['signals'] = self::redactSignals($alert['signals'], $visibility);
                }

                return $alert;
            }, $payload['fatigue']['alerts']['items']);
        }

        if (! $visibility->spend) {
            $payload['fatigue']['spend_at_risk'] = null;

            // A spend SPLIT is spend. Shares would let a reader reconstruct the proportions of a
            // total they were not shown, which is most of what the total was hiding.
            if (is_array($payload['spend_by_kind'] ?? null)) {
                $payload['spend_by_kind'] = array_map(static function (array $kind): array {
                    $kind['spend'] = null;
                    $kind['share'] = null;

                    return $kind;
                }, $payload['spend_by_kind']);
            }
        }

        if (is_array($payload['image_vs_video'] ?? null)) {
            $payload['image_vs_video'] = array_map(function (array $comparison) use ($visibility): array {
                foreach (['image', 'video'] as $side) {
                    if (is_array($comparison[$side] ?? null)) {
                        foreach ($visibility->hiddenMetrics() as $metric) {
                            unset($comparison[$side][$metric], $comparison[$side]['reported'][$metric]);
                        }
                    }
                }
                $comparison['headline_metrics'] = array_values(array_filter(
                    (array) ($comparison['headline_metrics'] ?? []),
                    static fn ($m): bool => ! $visibility->hides((string) $m),
                ));

                return $comparison;
            }, $payload['image_vs_video']);
        }

        if (is_array($payload['best_platform']['items'] ?? null)) {
            $payload['best_platform']['items'] = array_map(function (array $entry) use ($visibility): array {
                $hidden = $visibility->hides((string) ($entry['metric'] ?? ''));
                $entry['platforms'] = array_map(static function (array $platform) use ($hidden, $visibility): array {
                    if ($hidden) {
                        $platform['value'] = null;
                    }
                    if (! $visibility->spend) {
                        $platform['spend'] = null;
                    }

                    return $platform;
                }, $entry['platforms']);
                $entry['value_hidden'] = $hidden;

                return $entry;
            }, $payload['best_platform']['items']);
        }

        return $payload;
    }

    /**
     * Insights, with the withheld figures gone and — when recommendations are off — the actions too.
     *
     * An insight whose supporting metric is hidden is DROPPED rather than shown without its evidence.
     * «Your cost per order rose» with no figures is an assertion a client cannot check, and a report
     * that makes uncheckable assertions is worse than one that says less.
     *
     * @param  array<string, mixed>  $insights
     * @return array<string, mixed>
     */
    private function redactInsights(array $insights, CreativeVisibility $visibility): array
    {
        $items = [];

        foreach ((array) ($insights['items'] ?? []) as $item) {
            $metric = (string) ($item['movement']['metric'] ?? '');
            $supporting = array_keys((array) ($item['supporting_metrics'] ?? []));

            if ($metric !== '' && $visibility->hides($metric)) {
                continue;
            }
            if (array_filter($supporting, static fn ($m): bool => $visibility->hides((string) $m)) !== []) {
                continue;
            }

            if (! $visibility->recommendations) {
                unset($item['action_ar'], $item['action_en']);
            }
            if (! $visibility->spend) {
                $item['spend'] = null;
            }
            /*
             * SHARE-COPY-LEAK-001 review — CLIENT-REPORT-ENTITY-BOUNDARY-001 on the findings too. `CreativeInsights::subject()` names the
             * campaign (internal id and name) on every finding; the rows reach the builder before any boundary, and no client surface
             * draws either. Removed, not relabelled: a client link names content and platforms, never campaigns.
             */
            unset($item['campaign_id'], $item['campaign_name']);

            $items[] = $item;
        }

        $insights['items'] = $items;
        $insights['shown'] = count($items);
        // `total` keeps its honest value: the reader is told six of eleven, not six of six.

        return $insights;
    }

    // ---- detail sections ----------------------------------------------------------------------

    /**
     * The funnel, with the per-stage cost removed when the link withholds spend.
     *
     * A cost per checkout IS the spend, divided by a number printed next to it — leaving it in while
     * hiding the spend row would publish the budget to anyone willing to multiply. The stages, their
     * counts and their conversion rates all stay: they are the client's own funnel, and none of them
     * reconstructs a figure the link chose not to show.
     *
     * @param  array<string, mixed>  $funnel
     * @return array<string, mixed>
     */
    private function redactFunnel(array $funnel, CreativeVisibility $visibility): array
    {
        if ($visibility->spend) {
            return $funnel;
        }

        $funnel['stages'] = array_map(static function (array $stage): array {
            $stage['cost_per'] = null;
            // Flagged, not merely nulled: «not shown on this link» and «this platform sent no spend»
            // are different sentences, and the reader is owed the right one.
            $stage['cost_hidden'] = true;

            return $stage;
        }, $funnel['stages']);

        return $funnel;
    }

    /**
     * Daily figures for the trend chart, with hidden columns absent rather than zeroed.
     *
     * @return list<array<string, mixed>>
     */
    private function trend(string $creativeId, Carbon $from, Carbon $to, CreativeVisibility $visibility): array
    {
        $days = $this->creativeGrainTrend($creativeId, $from, $to, $visibility);
        if ($days !== []) {
            return $days;
        }

        // META-CONTENT-MEDIA-001 — a creative reported only at the ad grain (Meta) has its days there.
        return array_map(static function (array $r) use ($visibility): array {
            $point = [
                'date' => (string) $r['bucket'],
                'impressions' => $r['impressions'],
                'clicks' => $r['clicks'],
                'conversions' => $r['conversions'],
                'video_views' => $r['video_views'],
                'video_p100' => null,
                'frequency' => null,
            ];
            if ($visibility->spend) {
                $point['spend'] = $r['spend'];
            }
            if ($visibility->revenue) {
                $point['revenue'] = $r['revenue'];
            }

            return $point;
        }, app(CreativeMetrics::class)->adGrainSeries($creativeId, $from, $to));
    }

    private function creativeGrainTrend(string $creativeId, Carbon $from, Carbon $to, CreativeVisibility $visibility): array
    {
        return DB::table('creative_daily_metrics')
            ->where('creative_id', $creativeId)
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
            /*
             * ANALYTICS-PROVENANCE-001 — the sparkline on a CLIENT's own report.
             *
             * The figures above it go through `CreativeMetrics`, which applies this policy; the trend
             * queried the table directly and did not. A client could be shown a curve drawn partly
             * from seeded days beside totals that excluded them — the two disagreeing on one card,
             * which is exactly the «reports that do not reflect trustworthy real data» the owner
             * reported.
             */
            ->where(fn ($q) => app(CreativeDemoPolicy::class)->applyToProject($q, 'creative_daily_metrics', app(ProjectContext::class)->projectId()))
            ->orderBy('metric_date')
            ->get(['metric_date', 'spend', 'impressions', 'clicks', 'conversions', 'revenue', 'video_views', 'video_p100', 'frequency'])
            ->map(static function ($r) use ($visibility): array {
                $point = [
                    'date' => (string) $r->metric_date,
                    'impressions' => (float) $r->impressions,
                    'clicks' => (float) $r->clicks,
                    'conversions' => (float) $r->conversions,
                    // Nulls survive: a day the platform reported no video data is not a day of zero views.
                    'video_views' => $r->video_views === null ? null : (float) $r->video_views,
                    'video_p100' => $r->video_p100 === null ? null : (float) $r->video_p100,
                    'frequency' => $r->frequency === null ? null : (float) $r->frequency,
                ];

                if ($visibility->spend) {
                    $point['spend'] = (float) $r->spend;
                }
                if ($visibility->revenue) {
                    $point['revenue'] = (float) $r->revenue;
                }

                return $point;
            })->all();
    }

    /**
     * The same asset's figures per platform — and only across siblings the link also carries.
     *
     * A grouped creative can have a sibling on a platform this share never granted. Showing it here
     * would leak a platform the client was not told about, arriving through a section that looks like
     * it is about the creative they were shown.
     *
     * @return list<array<string, mixed>>
     */
    private function byPlatform(ReportShare $share, ExternalCreative $creative, Carbon $from, Carbon $to, CreativeVisibility $visibility): array
    {
        if ($creative->creative_group_id === null) {
            return [];
        }

        $siblings = $this->bounded($share, [
            'providers' => [], 'campaign_ids' => [], 'objectives' => [], 'paths' => [],
            'kinds' => [], 'search' => '',
        ])->where('creative_group_id', $creative->creative_group_id)->get();

        if ($siblings->count() < 2) {
            return [];
        }

        $figures = $this->metrics->forCreatives(array_map('strval', $siblings->modelKeys()), $from, $to);

        return $siblings->map(function (ExternalCreative $c) use ($figures, $visibility): array {
            $metrics = $figures[(string) $c->getKey()] ?? null;

            if (is_array($metrics)) {
                foreach ($visibility->hiddenMetrics() as $metric) {
                    // The availability map and the window's halves go with the figure, as on the row (`redactRow`).
                    unset($metrics[$metric], $metrics['reported'][$metric], $metrics['availability'][$metric], $metrics['decay']['early'][$metric], $metrics['decay']['late'][$metric]);
                }
            }

            return [
                'creative_id' => (string) $c->getKey(),
                'provider' => $c->provider,
                'metrics' => $metrics,
                'source' => 'platform_reported',
            ];
        })->values()->all();
    }
}
