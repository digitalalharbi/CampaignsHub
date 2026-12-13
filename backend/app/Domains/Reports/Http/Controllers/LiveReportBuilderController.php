<?php

declare(strict_types=1);

namespace App\Domains\Reports\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Services\CampaignDestinations;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Metrics\Services\ReportingCurrency;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Sections\ReportSectionRegistry;
use App\Domains\Reports\Sections\ReportViews;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Reports\Support\CreativeDisplay;
use App\Domains\Reports\Support\CreativeVisibility;
use App\Domains\Reports\Support\DetailLevel;
use App\Domains\Reports\Support\GenericNames;
use App\Domains\Reports\Support\ReportColumns;
use App\Domains\Reports\Support\ReportComposition;
use App\Domains\Reports\Support\ReportObjectives;
use App\Domains\Reports\Support\ReportPeriod;
use App\Domains\Reports\Support\ReportScopeHierarchy;
use App\Domains\Reports\Support\ResultEvents;
use App\Http\Controllers\Controller;
use App\Support\AdPlatforms;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * LIVEREP-002 — build a live client link from a CHOICE, not from a document.
 *
 * ## Why this exists alongside `ReportShareController`
 *
 * Sharing used to start from a report that had already been generated: pick a finished document, then
 * decide who may see it. That is the right order for a signed-off monthly PDF and the wrong one for
 * the question this product is actually for — «show this client how their campaigns are doing». An
 * operator answering that does not have a document in mind; they have a client, a project, some
 * campaigns and a date range. Forcing them to generate a report first is a step that exists only
 * because of how the storage happened to be arranged.
 *
 * So this endpoint takes the choice and produces the link. It still creates a `Report` row, because
 * that row is what carries currency, period and ownership, and because everything downstream —
 * download, export, audit, access logs — is already keyed to it. What it does NOT do is generate a
 * snapshot: the report is a record of what was shared, and the figures are computed live on each view.
 *
 * ## What is verified before a link exists
 *
 * The campaigns must belong to the chosen project, checked against the database rather than trusted
 * from the request. That is the same fail-closed rule `LiveReportService` enforces at read time, and
 * it is enforced here as well because the two protect different things: this stops a bad ceiling from
 * ever being STORED, and that stops a stored ceiling from being exceeded. A ceiling written wrong
 * would otherwise pass every read-time check, because it would be exactly what the share said.
 */
final class LiveReportBuilderController extends Controller
{
    public function __construct(private readonly ShareService $shares) {}

    /**
     * The choices available to build a link with: this project's campaigns and the platforms it has
     * data for. Served rather than guessed, so the picker can never offer something the ceiling would
     * then reject.
     */
    public function options(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('reports.share'), 403);

        /*
         * REPORT-SCOPE-SELECTION-001 — reportability is lifecycle AND PERIOD, never `status === active`.
         *
         * A builder that offered only today's active campaigns would silently drop, from a report
         * about last July, every campaign that ran through the whole of last July and has since
         * finished — and nothing in the output would say a campaign had been left out. The
         * requirement says this in as many words, so the answer is a fact about the WINDOW rather
         * than a status read today.
         *
         * `last_active_on` is the most recent day inside the requested window on which the campaign
         * reported a POSITIVE figure — the same rule, and the same reason, as the campaign breakdown:
         * a campaign dark all month still has a row for every day of it, and reading those as
         * activity would present it as live.
         *
         * With no window asked for, no claim is made. `null` there means «not asked», exactly as it
         * means «did not run» within a window — and in both cases the picker's honest move is to list
         * the campaign rather than hide it.
         */
        $activity = $this->activityWithin($project, $request);

        /*
         * REPORT-SCOPE-SELECTION-001 — WHICH AD ACCOUNT each campaign came from.
         *
         * The platform pills narrowed the list, and they do not finish the job: the owner's objection
         * was «تظهر جميع الحملات في الحسابات الاعلانية جميعها» — all the accounts' campaigns at once —
         * and two Meta ad accounts under one project are still one pill. What tells those apart is the
         * account, so the account is what the picker is given.
         */
        $accounts = $this->accountsByCampaign($project);

        $destinations = app(CampaignDestinations::class)->for(
            UnifiedCampaign::query()->where('project_id', $project)->pluck('id')->map(fn ($id): string => (string) $id)->all(),
        );

        $campaigns = UnifiedCampaign::query()
            ->where('project_id', $project)
            // SECURITY CLUSTER 5 — a campaign of a deselected account is not the project's to name.
            ->tap(fn ($q) => BoundAccountVisibility::unifiedCampaigns($q))
            ->orderBy('name')
            ->get(['id', 'name', 'client_display_name', 'status', 'platforms', 'objective'])
            ->map(fn (UnifiedCampaign $c): array => [
                'id' => (string) $c->id,
                'name' => (string) ($c->client_display_name ?: $c->name),
                'status' => $c->status,
                // REPORT-SETUP-001 — the dependent filters of the link builder.
                'objective' => $c->objective,
                'destination' => isset($destinations[(string) $c->id]) ? $destinations[(string) $c->id]->value : null,
                'last_active_on' => $activity[(string) $c->id] ?? null,
                /*
                 * REPORT-SCOPE-SELECTION-001 — which platform each campaign ran on.
                 *
                 * The picker listed every campaign in the project as one flat column of names. A
                 * project with four bound ad accounts therefore offered four accounts' campaigns
                 * with nothing to tell them apart, and the owner's reading of that is exactly right:
                 * choosing from it is guesswork.
                 *
                 * Returned rather than derived on the client, because the client has no way to know:
                 * the campaign's platforms are a stored fact about the campaign, and a picker that
                 * guessed from a name would be wrong on every renamed campaign.
                 */
                'platforms' => array_values(array_filter(
                    array_map(
                        static fn ($p): string => AdPlatforms::canonical((string) $p),
                        (array) ($c->platforms ?? []),
                    ),
                    static fn (string $p): bool => $p !== '',
                )),
                /*
                 * The accounts this campaign's own external rows belong to — usually one, and more
                 * than one when the same unified campaign gathers externals from several accounts.
                 * Listed rather than reduced to a single id, because collapsing it would have to pick
                 * a winner and every rule for picking one is a lie about where the spend came from.
                 */
                'accounts' => array_values($accounts['byCampaign'][(string) $c->id] ?? []),
            ])->all();

        /*
         * Platforms are read from the METRICS, not from the integrations list.
         *
         * A platform that is connected but has never returned a row would appear in a picker built
         * from integrations, and a link scoped to it would show the client an empty chart with no
         * explanation. This offers what there is data for; the freshness strip on the client's page is
         * what reports the connected-but-silent case honestly.
         */
        $providers = DailyMetric::query()
            ->where('project_id', $project)
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->distinct()
            ->orderBy('provider')
            ->pluck('provider')
            ->all();
        // A bound account that has not synced yet still names its platform (REPORT-BOUND-ACCOUNTS-001).
        $providers = array_values(array_unique(array_merge($providers, array_map(static fn (array $a): string => (string) $a['provider'], $accounts['all']))));
        sort($providers);

        return ApiResponse::success([
            'campaigns' => $campaigns,
            'providers' => $providers,
            'metrics' => self::METRICS,
            /*
             * Every ad account the project's campaigns actually came from, so the filter can offer
             * the accounts there are campaigns for and nothing else. Built from the SAME rows as the
             * per-campaign lists, so the filter can never name an account that narrows the list to
             * nothing.
             */
            'ad_accounts' => $accounts['all'],
        ], 'Builder options.');
    }

    /**
     * REPORT-SCOPE-HIERARCHY-001 — the ads under chosen campaigns, asked for when a campaign is
     * expanded rather than shipped with every option (a project can hold thousands).
     */
    public function ads(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('reports.share'), 403);

        $campaignIds = array_values(array_filter((array) $request->query('campaign_ids', []), 'is_string'));
        abort_if($campaignIds === [] || count($campaignIds) > 100, 422, 'Name the campaigns to list ads for.');

        $ads = ExternalAd::query()
            ->where('project_id', $project)
            ->whereIn('unified_campaign_id', $campaignIds)
            ->tap(fn ($q) => BoundAccountVisibility::applyThroughCampaign($q, 'external_ads.external_campaign_id', 'external_ads.project_id'))
            ->orderBy('name')
            ->limit(1000)
            ->get(['id', 'name', 'status', 'unified_campaign_id'])
            ->map(fn (ExternalAd $a): array => [
                'id' => (string) $a->id,
                'name' => trim((string) $a->name) !== '' ? (string) $a->name : (string) $a->id,
                'status' => $a->status,
                'campaign_id' => (string) $a->unified_campaign_id,
            ])->all();

        return ApiResponse::success(['ads' => $ads], 'Ads.');
    }

    /**
     * The ad accounts behind each of a project's unified campaigns.
     *
     * ACCOUNT-SCOPE-ISOLATION-001 is applied here like everywhere else: a deselected account's
     * campaigns are not this project's to list, and the predicate is asked of
     * `BoundAccountVisibility` rather than restated — a second copy of that rule is how one surface
     * ends up disagreeing with the rest.
     *
     * @return array{byCampaign: array<string, list<array{id: string, name: string, provider: string}>>, all: list<array{id: string, name: string, provider: string}>}
     */
    private function accountsByCampaign(string $project): array
    {
        /*
         * `toBase()` — an Eloquent query, read as ROWS.
         *
         * The projection is four columns off a join, not an `ExternalCampaign`, and hydrating it into
         * one would be a model carrying four attributes its table does not have (which is what static
         * analysis said, correctly). `toBase()` keeps the model's global scopes — the tenant scope
         * above all — and hands back plain rows, so the tenancy is the model's and the shape is the
         * query's.
         */
        $rows = ExternalCampaign::query()
            ->join('external_accounts', 'external_accounts.id', '=', 'external_campaigns.external_account_id')
            ->where('external_campaigns.project_id', $project)
            ->whereNotNull('external_campaigns.unified_campaign_id')
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'external_campaigns'))
            ->distinct()
            ->orderBy('external_accounts.name')
            ->toBase()
            ->get([
                'external_campaigns.unified_campaign_id as campaign_id',
                'external_accounts.id as account_id',
                'external_accounts.name as account_name',
                'external_accounts.provider as account_provider',
            ]);

        /*
         * REPORT-SCOPE-HIERARCHY-001 — accounts that have FIGURES for a campaign count too.
         *
         * The structure join above finds an account only through a synced external campaign, so a
         * project whose spend arrived without one — seeded data, or history from before the structure
         * sync — listed no account at all, and a link must now name one. `ReportScopeHierarchy`
         * accepts the same two sources, so the picker can never offer what the server would refuse.
         */
        $metricRows = DailyMetric::query()
            ->where('daily_metrics.project_id', $project)
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->whereNotNull('daily_metrics.unified_campaign_id')
            ->whereNotNull('daily_metrics.external_account_id')
            ->leftJoin('external_accounts', 'external_accounts.id', '=', 'daily_metrics.external_account_id')
            ->groupBy('daily_metrics.unified_campaign_id', 'daily_metrics.external_account_id', 'external_accounts.name', 'external_accounts.provider', 'daily_metrics.provider')
            ->toBase()
            ->get([
                'daily_metrics.unified_campaign_id as campaign_id',
                'daily_metrics.external_account_id as account_id',
                'external_accounts.name as account_name',
                DB::raw('COALESCE(external_accounts.provider, daily_metrics.provider) as account_provider'),
            ]);

        $byCampaign = [];
        $all = [];

        foreach ($rows->concat($metricRows) as $row) {
            $account = [
                'id' => (string) $row->account_id,
                /*
                 * A name, and an id only when the provider gave no name. An account row with an empty
                 * name is not hypothetical — some providers return one — and «» in a filter is worse
                 * than the raw identifier, because the operator cannot tell two of them apart.
                 */
                'name' => trim((string) $row->account_name) !== '' ? (string) $row->account_name : (string) $row->account_id,
                'provider' => AdPlatforms::canonical((string) $row->account_provider),
            ];

            $byCampaign[(string) $row->campaign_id][$account['id']] = $account;
            $all[$account['id']] = $account;
        }

        /*
         * REPORT-BOUND-ACCOUNTS-001 — and every account the project BINDS, whatever has or has not arrived.
         *
         * The two reads above find an account only through a campaign or a figure, so an authorised Meta, Google or ChatGPT Ads account
         * that had not synced anything was missing from the Live link builder exactly as it was from the report builder. A link is made over
         * accounts; `state` says what has arrived so the picker can label the empty ones instead of hiding them.
         */
        $withFigures = array_fill_keys(array_keys($all), true);
        $boundIds = BoundAccountVisibility::activeAccountIds($project);
        $bound = $boundIds === [] ? [] : ExternalAccount::query()->whereIn('id', $boundIds)->get(['id', 'name', 'external_id', 'provider', 'last_synced_at']);
        foreach ($bound as $row) {
            $id = (string) $row->getKey();
            $all[$id] = ($all[$id] ?? [
                'id' => $id,
                'name' => trim((string) $row->name) !== '' ? (string) $row->name : (string) $row->external_id,
                'provider' => AdPlatforms::canonical((string) $row->provider),
            ]) + ['state' => isset($withFigures[$id]) ? 'data' : ($row->last_synced_at === null ? 'unsynced' : 'no_data')];
        }

        return [
            'byCampaign' => array_map(static fn (array $a): array => array_values($a), $byCampaign),
            'all' => array_values($all),
        ];
    }

    /**
     * The last day each campaign actually did something inside the requested window.
     *
     * One aggregate for the whole project rather than a query per campaign: a 200-campaign project
     * is exactly the case this requirement is about, and a picker that issues 200 queries to decide
     * how to group them has solved the wrong problem.
     *
     * @return array<string, string> campaign id → date
     */
    private function activityWithin(string $project, Request $request): array
    {
        $from = $request->query('from');
        $to = $request->query('to');
        if (! is_string($from) || ! is_string($to) || $from === '' || $to === '') {
            return [];
        }

        /*
         * The query builder rather than the model: this returns aggregate rows, not `DailyMetric`
         * records, and typing them as the model is what PHPStan objected to — correctly, since
         * `last_active_on` is not a column on it.
         */
        return DB::table('daily_metrics')
            ->where('project_id', $project)
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->whereNotNull('unified_campaign_id')
            ->whereBetween('metric_date', [
                Carbon::parse($from)->toDateString(),
                Carbon::parse($to)->toDateString(),
            ])
            ->where('value', '>', 0)
            ->groupBy('unified_campaign_id')
            ->selectRaw('unified_campaign_id, MAX(metric_date) AS last_active_on')
            ->get()
            ->mapWithKeys(fn ($r): array => [
                (string) $r->unified_campaign_id => Carbon::parse((string) $r->last_active_on)->toDateString(),
            ])
            ->all();
    }

    /**
     * The metrics a link may show, in the order a reader wants them.
     *
     * A fixed list rather than the whole metric catalogue: this is the set that means something to a
     * CLIENT. `cpm` and `frequency` are real and useful to an operator and would be noise on a page
     * whose job is to answer «is my money working?».
     */
    /** The KPI keys a client link may show — the same catalogue the builder offers. @return list<string> */
    public static function metricKeys(): array
    {
        return array_column(self::METRICS, 'key');
    }

    private const METRICS = [
        ['key' => 'spend', 'ar' => 'الإنفاق', 'en' => 'Spend'],
        ['key' => 'impressions', 'ar' => 'الظهور', 'en' => 'Impressions'],
        ['key' => 'clicks', 'ar' => 'النقرات', 'en' => 'Clicks'],
        ['key' => 'ctr', 'ar' => 'معدل النقر', 'en' => 'CTR'],
        ['key' => 'cpc', 'ar' => 'تكلفة النقرة', 'en' => 'CPC'],
        ['key' => 'cpm', 'ar' => 'تكلفة الألف ظهور', 'en' => 'CPM'],
        ['key' => 'reach', 'ar' => 'الوصول', 'en' => 'Reach'],
        // REPORT-FREQUENCY-KPI-001 — Owner 2026-12-02 (1kcoffee branch-area campaigns): how many times one person saw the ad; reported only
        // where the platform's unique reach makes it true (MetricsAggregator), «غير متاح» otherwise.
        ['key' => 'frequency', 'ar' => 'التكرار', 'en' => 'Frequency'],
        // A lead is a submission the platform REPORTED as one; the platform's generic «conversions» is not offered as anything.
        ['key' => 'leads', 'ar' => 'العملاء المحتملون (حسب المنصة)', 'en' => 'Leads (as the platform reports)'],
        ['key' => 'cpl', 'ar' => 'تكلفة العميل المحتمل', 'en' => 'CPL'],
        // LEAD-EVENTS-001 — the two verified sources, offered only where a lead event is configured for the project.
        ['key' => 'landing_leads', 'ar' => 'عملاء صفحة الهبوط', 'en' => 'Landing-page leads'],
        ['key' => 'native_leads', 'ar' => 'العملاء المحتملون (نماذج موثّقة)', 'en' => 'Leads (verified native forms)'],
        // NASEL — the funnel's visit and form-start steps, read from the metrics the platforms report for them (InitiateCheckout, landing page view).
        ['key' => 'form_starts', 'ar' => 'بدء تعبئة النموذج', 'en' => 'Form starts'],
        ['key' => 'page_views', 'ar' => 'زيارات الصفحة', 'en' => 'Page views'],
        ['key' => 'qualified_leads', 'ar' => 'عملاء مؤهلون', 'en' => 'Qualified leads'],
        // RESULT-EVENTS-001 — optional, and present only where a result event is configured for the project or the link.
        ['key' => 'results', 'ar' => 'النتائج', 'en' => 'Results'],
        ['key' => 'cost_per_result', 'ar' => 'تكلفة النتيجة', 'en' => 'Cost per result'],
        ['key' => 'add_to_cart', 'ar' => 'الإضافات للسلة', 'en' => 'Add to cart'],
        ['key' => 'purchases', 'ar' => 'الطلبات', 'en' => 'Purchases'],
        ['key' => 'revenue', 'ar' => 'الإيرادات', 'en' => 'Revenue'],
        ['key' => 'roas', 'ar' => 'معدل العائد', 'en' => 'ROAS'],
    ];

    /** Build the report row + its live share, and return the link once. */
    public function store(Request $request, AuditLogger $audit, string $project): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('reports.share'), 403);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:160'],
            'description' => ['nullable', 'string', 'max:500'],
            // REPORT-IDENTITY-NAMES-001 — the printed «prepared for» / «prepared by» typed for this link; blank = the stored names.
            'prepared_for_name' => ['nullable', 'string', 'max:120'],
            'prepared_by_name' => ['nullable', 'string', 'max:120'],
            'campaign_ids' => ['array'],
            'campaign_ids.*' => ['uuid'],
            /*
             * REPORT-SCOPE-HIERARCHY-001 — the hierarchy, chosen top-down and enforced here.
             *
             * `account_ids` is REQUIRED: a link names the ad accounts it speaks about. An empty list
             * used to mean «every campaign in the project», and a project that holds several clients'
             * accounts then carried all of them — the owner's Razzah report showing hanka's spend.
             * `accounts.{id}.campaign_ids` narrows one account to chosen campaigns (absent = all of
             * that account); `accounts.{id}.ad_ids` narrows to chosen ads (absent = all).
             */
            'account_ids' => ['required', 'array', 'min:1', 'max:200'],
            'account_ids.*' => ['uuid', 'distinct'],
            'accounts' => ['sometimes', 'array'],
            'accounts.*.campaign_ids' => ['sometimes', 'array'],
            'accounts.*.campaign_ids.*' => ['uuid'],
            'accounts.*.ad_ids' => ['sometimes', 'array'],
            'accounts.*.ad_ids.*' => ['uuid'],
            'providers' => ['array'],
            'providers.*' => ['string', 'max:40'],
            'metrics' => ['array'],
            'metrics.*' => ['string', 'max:40'],
            // REPORT-MULTI-OBJECTIVE-001 — the link's measurement objective(s): one, or several («زيارات + مبيعات»).
            'objectives' => ['sometimes', 'array', 'max:7'],
            'objectives.*' => [Rule::in(ReportObjectives::allowed())],
            'from' => ['required', 'date'],
            'to' => ['required', 'date', 'after_or_equal:from'],
            // REPORT-PERIOD-001 — daily | weekly | monthly | custom. The first three anchor on `to`.
            'period_kind' => ['nullable', Rule::in(ReportPeriod::KINDS)],
            // REPORT-PERIOD-MODE-001 — fixed = exactly these dates, always; rolling = the window follows the reader's day. Absent: fixed for explicit dates, rolling for a daily/weekly/monthly kind.
            'period_mode' => ['nullable', Rule::in(ReportPeriod::MODES)],
            'password' => ['nullable', 'string', 'min:4', 'max:64'],
            'expires_at' => ['nullable', 'date', 'after:now'],
            'hide_spend' => ['boolean'],
            'hide_revenue' => ['boolean'],
            'allow_download' => ['boolean'],
            /*
             * REPORT-CREATION-UX-001 — WHICH report this link is, asked rather than defaulted.
             *
             * `ShareService` has stored a form since REPORT-PRODUCT-MODEL-001 and this endpoint never
             * accepted one, so every live link an operator built came out as whatever the report
             * happened to be. The two are genuinely different documents — a dashboard, or the same
             * dashboard with every campaign and platform beneath it — and which one a client receives
             * was decided by a default nobody chose.
             *
             * Nullable, and null still means «whatever the report is»: that is what every link made
             * before this meant, and reinterpreting them would change what an existing link shows.
             */
            'form' => ['nullable', Rule::in(['executive_summary', 'detailed'])],
            // REPORT-DETAIL-LEVEL-001 — summary | standard | detailed. Sets the form and the sections it leaves out.
            'detail_level' => ['nullable', Rule::in(array_map(static fn (DetailLevel $l): string => $l->value, DetailLevel::cases()))],
            /*
             * The sections this link hides — the report-section registry's own vocabulary, off-only.
             * The builder used to send display flags this endpoint never read, so they changed nothing.
             */
            // REPORT-OWNER-CONTROL-001 — the Owner's full ON/OFF choice per section, applied over the level's preset.
            'sections' => ['sometimes', 'array'],
            'sections.*' => ['boolean'],
            // REPORT-TABLES-OWNER-COLUMNS-001 — the columns each table publishes; unknown keys are cut, absent means all.
            'columns' => ['sometimes', 'array'],
            'columns.*' => ['array'],
            'columns.*.*' => ['string', 'max:40'],
            'section_overrides' => ['sometimes', 'array'],
            'section_overrides.*' => [Rule::in(app(ReportSectionRegistry::class)->keys())],
            // REPORT-COMPOSITION-CONTROL-001 — the main sections (tabs) a detailed link offers; absent is all.
            'views' => ['sometimes', 'array', 'min:1'],
            'views.*' => [Rule::in([...ReportViews::VIEWS, ReportViews::WEBSITE_OFF, ReportViews::STORE_OFF])],
            /*
             * CREATIVE-DISPLAY-001 — the ad section, end to end.
             *
             * `creatives` is the visibility map (`creatives: true` is «show the ad section to the client»), the same vocabulary the saved-report
             * dialog sends; `creative_display` is the listing policy; the id lists are the allow- and deny-list. The builder accepted none of
             * these, so the ad-section controls changed nothing on a link created here.
             */
            'creatives' => ['sometimes', 'array'],
            'creatives.*' => ['boolean'],
            'creative_display' => ['sometimes', 'array'],
            'creative_display.policy' => ['sometimes', Rule::in(CreativeDisplay::POLICIES)],
            'creative_display.include_zero_activity' => ['sometimes', 'boolean'],
            'creative_display.auto_refresh' => ['sometimes', 'boolean'],
            // RESULT-EVENTS-001 — this link's own definition of «Results»: platform → path → reported metric. Replaces the project's for the platforms it names.
            // RESULT-EVENTS-001 — a serialized map is validated, not silently trimmed: an unknown platform, path or metric is a 422.
            'result_events' => ['sometimes', 'array', static function (string $attribute, mixed $value, \Closure $fail): void {
                foreach (ResultEvents::problems($value) as $problem) {
                    $fail("{$attribute}: {$problem}");
                }
            }],
            'lead_events' => ['sometimes', 'array', static function (string $attribute, mixed $value, \Closure $fail): void {
                foreach (ResultEvents::problems($value) as $problem) {
                    $fail("{$attribute}: {$problem}");
                }
            }],
            // The operator's own words for a KPI card — shown to the client in place of the catalogue name.
            // NASEL-CAMPAIGN-BREAKDOWN-001 — a client-safe row per campaign; off unless the operator switches it on.
            'campaign_breakdown' => ['sometimes', 'boolean'],
            // REPORT-GENERIC-LABELS-001 — names shown under generic labels from the link's first open.
            'generic_names' => ['sometimes', 'array'],
            'generic_names.*' => [Rule::in(GenericNames::KINDS)],
            // NASEL 2026-10-29 — the report's own word for «Results» («الاهتمام»), and an explicit «no Results» that the project default cannot override.
            'results_label' => ['sometimes', 'nullable', 'string', 'max:40'],
            'results_off' => ['sometimes', 'boolean'],
            'kpi_labels' => ['sometimes', 'array', 'max:30'],
            'kpi_labels.*' => ['nullable', 'string', 'max:60'],
            'creative_ids' => ['sometimes', 'array', 'max:500'],
            'creative_ids.*' => ['uuid'],
            // The picker offers whole groups too; dropped here, a link bounded to one group showed every ad of the report.
            'creative_group_ids' => ['sometimes', 'array', 'max:200'],
            'creative_group_ids.*' => ['uuid'],
            'excluded_creative_ids' => ['sometimes', 'array', 'max:500'],
            'excluded_creative_ids.*' => ['uuid'],
        ]);

        abort_if(
            ($data['creative_display']['policy'] ?? null) === 'selected' && (array) ($data['creative_ids'] ?? []) === [],
            422,
            'Choose at least one creative, or pick another ad display policy.',
        );

        /*
         * Every campaign must actually be in this project.
         *
         * Checked against the database rather than trusted: an id pasted from another client's project
         * would otherwise be written into the ceiling, and from then on every read-time check would
         * approve it — because it would be exactly what the share was granted.
         */
        // REPORT-DETAIL-LEVEL-001 — the level decides the form and which sections start OFF; the Owner's
        // own switches (`section_overrides`) are added on top, and can only narrow a link further.
        $level = DetailLevel::fromInput($data['detail_level'] ?? null);
        /*
         * REPORT-OWNER-CONTROL-001 — the Owner's choice per section is ON as well as OFF.
         *
         * The level is a preset; the Owner's `sections` map is laid over it, and what results is the
         * report's own section settings. A link's `section_overrides` stay off-only (a link narrows a
         * report), so they are derived FROM the result — a section the Owner switched ON that the
         * level leaves off now actually appears, instead of sitting behind a disabled switch.
         */
        $registry = app(ReportSectionRegistry::class);
        $chosen = array_filter(
            (array) ($data['sections'] ?? []),
            static fn ($on, $key): bool => is_bool($on) && $registry->has((string) $key),
            ARRAY_FILTER_USE_BOTH,
        );
        $effective = $level === null && $chosen === [] ? null : array_merge($level?->sections() ?? [], $chosen);
        if ($level !== null) {
            $data['form'] = $level->form();
        }
        if ($effective !== null) {
            $data['section_overrides'] = array_values(array_unique(array_merge(
                array_keys(array_filter($effective, static fn (bool $on): bool => $on === false)),
                (array) ($data['section_overrides'] ?? []),
            )));
        }

        $periodKind = in_array($data['period_kind'] ?? null, ReportPeriod::KINDS, true) ? (string) $data['period_kind'] : 'custom';
        if ($periodKind !== 'custom') {
            $window = ReportPeriod::resolve($periodKind, Carbon::parse($data['from']), Carbon::parse($data['to']));
            $data['from'] = $window['from']->toDateString();
            $data['to'] = $window['to']->toDateString();
        }

        // Absent: explicit dates are fixed; a daily/weekly/monthly KIND is «the current one», which follows the reader's day.
        $periodMode = (string) ($data['period_mode'] ?? ($periodKind === 'custom' ? 'fixed' : 'rolling'));

        [$accountIds, $campaignIds, $adIds] = $this->resolveHierarchy($project, $data);

        /*
         * LIVE-LINK-BEFORE-CAMPAIGNS-001 — a link is created over ACCOUNTS, and campaigns are not a precondition.
         *
         * `resolveHierarchy` has already refused an account this project does not bind. What is left is a link whose accounts may hold no
         * campaign, ad or figure yet; refusing it made the Owner's workflow (connect → share → launch) impossible in its first step. Unless
         * the operator narrowed to named campaigns or ads, the link FOLLOWS its accounts: whatever syncs under them later appears on the same
         * URL, and nothing outside them ever does.
         */
        $narrowed = array_filter(array_map(
            static fn ($a): bool => ! empty($a['campaign_ids']) || ! empty($a['ad_ids']),
            (array) ($data['accounts'] ?? []),
        )) !== [];
        $dynamic = ! $narrowed;

        $providers = array_values(array_unique((array) ($data['providers'] ?? [])));
        if ($providers === []) {
            $providers = array_values(array_unique(array_merge(
                DailyMetric::query()->where('project_id', $project)->whereIn('external_account_id', $accountIds)->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))->distinct()->pluck('provider')->all(),
                // An account with nothing synced still names its platform, so a campaign launched there tomorrow is inside the link.
                ExternalAccount::query()->whereIn('id', $accountIds)->pluck('provider')->map(strval(...))->all(),
            )));
        }

        $metrics = array_values(array_intersect(
            (array) ($data['metrics'] ?? []),
            array_column(self::METRICS, 'key'),
        ));

        // REPORT-MULTI-OBJECTIVE-001 — the objective the builder offered used to stay in the browser: every link ranked its content under
        // «custom» and showed every KPI. It is the report's now, read by the page, its PDF and its files through `ReportObjectives`.
        $objectives = ReportObjectives::toStore(array_values(array_filter((array) ($data['objectives'] ?? []), 'is_string')));

        $report = Report::create([
            'project_id' => $project,
            'name' => $data['name'],
            'campaign_objective' => $objectives['campaign_objective'],
            'description' => isset($data['description']) && trim((string) $data['description']) !== '' ? trim((string) $data['description']) : null,
            'type' => 'live',
            /*
             * A live SHARE LINK is an outward-facing document by construction, so its audience is a
             * property of the product rather than a choice — see the note on `audience` below.
             */
            'audience' => 'client',
            /*
             * The operator's choice, written to the REPORT as well as to the share — Owner row 96.
             *
             * `reports.form` is `NOT NULL DEFAULT 'detailed'`, and this row was created without one,
             * so every link the builder made carried a report saying «detailed» whatever the operator
             * had picked. `LiveReportService` read that column, so the payload was composed as a
             * detailed report while `PublicReportController` told the page it was a summary. The
             * service now resolves the form through the SHARE, which is the authoritative record of
             * the choice; this keeps the report row honest too, so the two cannot disagree for any
             * later reader of either.
             */
            'form' => in_array($data['form'] ?? null, ReportComposition::FORMS, true)
                ? $data['form']
                : 'detailed',
            'status' => 'completed',
            'period_start' => $data['from'],
            'period_end' => $data['to'],
            'currency' => ReportingCurrency::DEFAULT,
            'created_by' => $request->user()->id,
            'generated_at' => Carbon::now(),
            /*
             * No `data` snapshot on purpose — this report IS the live definition, and a stale copy
             * beside it would be a second answer nobody asked for.
             */
            'config' => ['live' => true, 'metrics' => $metrics, 'period_kind' => $periodKind, 'period_mode' => $periodMode]
                + ($objectives['objectives'] === [] ? [] : [ReportObjectives::CONFIG_KEY => $objectives['objectives']])
                + ($level === null ? [] : ['detail_level' => $level->value])
                + (($names = array_filter(['prepared_for_name' => trim((string) ($data['prepared_for_name'] ?? '')), 'prepared_by_name' => trim((string) ($data['prepared_by_name'] ?? ''))], static fn (string $v): bool => $v !== '')) === [] ? [] : ['branding' => $names]),
            /*
             * REPORT-ARCHITECTURE-001 — the level's sections are the report's OWN section settings.
             *
             * The link's `section_overrides` can only switch sections OFF, so a section that is off for a
             * client by default (the detailed tables, advanced segmentation) could never be switched ON
             * for a live link: the Detailed product's own depth never appeared on it. The report carries
             * the level's full ON/OFF map, exactly as a saved report does (`ReportController`), and the
             * link narrows it from there.
             */
            'section_settings' => $this->sectionSettingsFor($effective, ReportViews::normalise(ReportViews::explicit($data['views'] ?? null))),
        ]);

        [$share, $raw] = $this->shares->create($report, [
            'password' => $data['password'] ?? null,
            'expires_at' => $data['expires_at'] ?? null,
            'allow_download' => $data['allow_download'] ?? false,
            // CLIENT-REPORT-FRAMING-001 — a client link hides spend unless the owner chose to show it.
            // CLIENT-REPORT-FRAMING-001 keeps spend off a link by default — unless the operator chose Spend as one of its KPIs, which is
            // the Owner saying «show it» (NASEL: Spend is the first primary KPI). An explicit hide_spend still wins either way.
            'hide_spend' => $data['hide_spend'] ?? ! in_array('spend', $metrics, true),
            'hide_revenue' => $data['hide_revenue'] ?? false,
            'form' => $data['form'] ?? null,
            'settings' => [
                'section_overrides' => array_values(array_unique((array) ($data['section_overrides'] ?? []))),
                'columns' => ReportColumns::fromArray((array) ($data['columns'] ?? []))->toArray(),
            ] + (isset($data['creatives']) ? ['creatives' => CreativeVisibility::fromArray((array) $data['creatives'])->toArray()] : [])
              + (($events = ResultEvents::fromArray((array) ($data['result_events'] ?? []))->onlyFor($providers))->configured() ? ['result_events' => $events->toArray()] : [])
              + ((bool) ($data['campaign_breakdown'] ?? false) ? ['campaign_breakdown' => true] : [])
              + (($generic = GenericNames::normalise($data['generic_names'] ?? null)) !== [] ? ['generic_names' => $generic] : [])
              + ((bool) ($data['results_off'] ?? false) ? ['results_off' => true] : [])
              + (trim((string) ($data['results_label'] ?? '')) !== '' ? ['results_label' => trim((string) $data['results_label'])] : [])
              + (($labels = array_filter(array_map(static fn ($v): string => trim((string) $v), array_intersect_key((array) ($data['kpi_labels'] ?? []), array_flip(array_column(self::METRICS, 'key')))), static fn (string $v): bool => $v !== '')) === [] ? [] : ['kpi_labels' => $labels])
              + (($leadEvents = ResultEvents::fromArray((array) ($data['lead_events'] ?? []))->onlyFor($providers))->configured() ? ['lead_events' => $leadEvents->toArray()] : [])
              + (isset($data['creative_display']) ? ['creative_display' => (CreativeDisplay::fromArray((array) $data['creative_display']) ?? new CreativeDisplay)->toArray()] : []),
            'scope' => [
                'project_id' => (string) $project,
                'campaign_ids' => $dynamic ? [] : $campaignIds,
                'dynamic_campaigns' => $dynamic,
                'account_ids' => $accountIds,
                'ad_ids' => $adIds,
                'creative_ids' => array_values(array_unique((array) ($data['creative_ids'] ?? []))),
                'creative_group_ids' => array_values(array_unique((array) ($data['creative_group_ids'] ?? []))),
                'excluded_creative_ids' => array_values(array_unique((array) ($data['excluded_creative_ids'] ?? []))),
                'providers' => $providers,
                'metrics' => $metrics,
                'earliest' => Carbon::parse($data['from'])->toDateString(),
                // Rolling: open-ended forward, because «how is it going?» is a question about today.
                // Fixed: the saved end date — live data refreshes INSIDE the window and never widens it.
                'latest' => $periodMode === 'fixed' ? Carbon::parse($data['to'])->toDateString() : Carbon::now()->addYear()->toDateString(),
            ],
        ], $request->user()->id);

        $audit->log(
            action: 'report.live_link_created',
            entityType: ReportShare::class,
            entityId: (string) $share->id,
            after: ['project_id' => $project, 'campaigns' => count($campaignIds), 'accounts' => count($accountIds), 'follows_accounts' => $dynamic, 'providers' => $providers],
        );

        return ApiResponse::success([
            'report_id' => (string) $report->id,
            'share_id' => (string) $share->id,
            'url' => ShareService::urlFor($raw), 'path' => ShareService::pathFor($raw),
            'token' => $raw,
        ], 'Live link created. Copy it now — it is shown only once.', status: 201);
    }

    /**
     * REPORT-SCOPE-HIERARCHY-001 — accounts → campaigns → ads, each level checked against the one above.
     *
     * Every id is verified against the database rather than trusted: an account must be one this
     * project actually shows (bound, with data), a chosen campaign must belong to ITS account, a
     * chosen ad to one of the chosen campaigns. A violation is a 422, never a quiet drop — dropping a
     * stray id would turn «Razzah plus something I mistyped» into a narrower report nobody asked for.
     *
     * @param  array<string, mixed>  $data
     * @return array{0: list<string>, 1: list<string>, 2: list<string>} account ids, campaign ids, ad ids
     */
    private function resolveHierarchy(string $project, array $data): array
    {
        $accountIds = array_values(array_unique((array) $data['account_ids']));

        $byAccount = ReportScopeHierarchy::campaignsByAccount($project, $accountIds);

        $campaigns = [];
        $ads = [];
        foreach ($accountIds as $account) {
            $own = array_values(array_unique($byAccount[$account]));
            $chosen = array_values(array_unique((array) ($data['accounts'][$account]['campaign_ids'] ?? [])));
            abort_unless(array_diff($chosen, $own) === [], 422, 'A campaign does not belong to the ad account it was chosen under.');
            $take = $chosen === [] ? $own : $chosen;
            $campaigns = array_merge($campaigns, $take);

            $chosenAds = array_values(array_unique((array) ($data['accounts'][$account]['ad_ids'] ?? [])));
            if ($chosenAds !== []) {
                abort_unless(ReportScopeHierarchy::adsBelong($project, $chosenAds, $take), 422, 'An ad does not belong to the campaigns chosen for its account.');
                $ads = array_merge($ads, $chosenAds);
            }
        }

        $campaigns = UnifiedCampaign::query()
            ->where('project_id', $project)
            ->whereIn('id', array_values(array_unique($campaigns)))
            ->pluck('id')
            ->map(strval(...))
            ->all();

        return [$accountIds, $campaigns, array_values(array_unique($ads))];
    }

    /**
     * The new report's section settings: the level's map with the Owner's switches over it, and the
     * main sections it offers (REPORT-COMPOSITION-CONTROL-001). Null when nobody chose anything, which
     * is what a report with no stored settings has always meant.
     *
     * @param  array<string, bool>|null  $sections
     * @param  list<string>|null  $views
     * @return array<string, mixed>|null
     */
    private function sectionSettingsFor(?array $sections, ?array $views): ?array
    {
        if ($sections === null && $views === null) {
            return null;
        }

        return ['sections' => $sections ?? []] + ($views === null ? [] : ['views' => $views]);
    }
}
