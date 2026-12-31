<?php

declare(strict_types=1);

namespace App\Domains\Reports\Services;

use App\Domains\Campaigns\Enums\LeadDestination;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Services\CampaignDestinations;
use App\Domains\Campaigns\Services\CreativeMetrics;
use App\Domains\Campaigns\Services\CreativeRows;
use App\Domains\Commerce\Services\StoreFunnelService;
use App\Domains\Integrations\Catalogue\ProviderCatalogue;
use App\Domains\Integrations\Catalogue\ProviderKind;
use App\Domains\Integrations\Measurement\Ga4Visibility;
use App\Domains\Metrics\Services\ContentFormatComparison;
use App\Domains\Metrics\Services\CreativeFormatIntelligence;
use App\Domains\Metrics\Services\DataFreshnessService;
use App\Domains\Metrics\Services\MetricsAggregator;
use App\Domains\Metrics\Services\ObjectivePerformance;
use App\Domains\Metrics\Services\PeriodReachReader;
use App\Domains\Metrics\Services\ReportingCurrency;
use App\Domains\Metrics\Settings\AttributionWindowPolicy;
use App\Domains\Metrics\ValueObjects\MoneyScope;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Analytics\ObjectiveAnalyticsInput;
use App\Domains\Reports\Analytics\ObjectiveAnalyticsSection;
use App\Domains\Reports\Measurement\AudienceReportSections;
use App\Domains\Reports\Measurement\Ga4ReportSections;
use App\Domains\Reports\Measurement\SiteMeasurementService;
use App\Domains\Reports\Measurement\StoreAnalyticsSection;
use App\Domains\Reports\Measurement\StoreIntelligenceSections;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Sections\BusinessStreams;
use App\Domains\Reports\Sections\ReportSectionSurfaces;
use App\Domains\Reports\Services\Attention\AttentionAudience;
use App\Domains\Reports\Services\Attention\ObjectivePerformanceFigures;
use App\Domains\Reports\Services\Attention\ReportAttention;
use App\Domains\Reports\Support\AccountCampaignCeiling;
use App\Domains\Reports\Support\ChosenFigures;
use App\Domains\Reports\Support\ClientAccountRows;
use App\Domains\Reports\Support\ContentCopy;
use App\Domains\Reports\Support\ContentKey;
use App\Domains\Reports\Support\GenericNames;
use App\Domains\Reports\Support\HiddenMoney;
use App\Domains\Reports\Support\PreviousComparison;
use App\Domains\Reports\Support\ReportBreakdowns;
use App\Domains\Reports\Support\ReportColumns;
use App\Domains\Reports\Support\ReportComposition;
use App\Domains\Reports\Support\ReportDataFreshness;
use App\Domains\Reports\Support\ReportObjectives;
use App\Domains\Reports\Support\ReportPeriod;
use App\Domains\Reports\Support\ReportReadMemo;
use App\Domains\Reports\Support\ReportScope;
use App\Domains\Reports\Support\ResultEvents;
use App\Domains\Tenancy\Context\TenantContext;
use App\Support\AdPlatforms;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * LIVEREP-001 — the figures behind a live shared link, recomputed on every request.
 *
 * ## The rule this class exists to enforce
 *
 * **A client's filters may only ever NARROW what the link was given.** The share carries a ceiling —
 * one project, a chosen set of campaigns, a set of platforms, an earliest and a latest date — and every
 * incoming filter is intersected with it. Ask for a campaign that is not in the ceiling and you get the
 * ceiling's campaigns; ask for a date before it starts and you get its start. There is no path through
 * this class by which a parameter widens anything, which is why the intersection happens here, once,
 * rather than in the controller where a later endpoint could forget it.
 *
 * That matters more here than anywhere else in the product, because this is the only surface reachable
 * **without a session**. The tenant and project scopes that protect every other query are driven by the
 * signed-in user; there is no user here. So the scope is entered explicitly from the share's own row,
 * and the aggregator is additionally bounded by campaign id — belt and braces, because a project bound
 * alone would still expose a sibling campaign the client was never shown.
 *
 * ## Honesty about freshness
 *
 * «Live» is a claim about THIS system recomputing, not about the ad platforms having just reported. The
 * two are different and conflating them would be a lie the client cannot check. So every response
 * carries, per platform: when its data was last refreshed, whether a sync has ever succeeded, and
 * whether it is connected at all. A platform with no credentials reports `awaiting_credentials` and is
 * shown as such — never as a zero, which reads as «we spent nothing» rather than «we cannot see it».
 */
final class LiveReportService
{
    /** Filters a client may narrow by. Anything else in the query string is ignored, not honoured. */
    // CLIENT-LIVE-LINK-SAFETY-001 — a client narrows by date and platform only; never by campaign.
    private const NARROWABLE = ['from', 'to', 'providers'];

    public function __construct(
        private readonly MetricsAggregator $metrics,
        private readonly TenantContext $tenants,
        private readonly ProjectContext $projects,
        private readonly ReportAds $ads,
        private readonly CreativeRows $rows,
        private readonly CreativeMetrics $creativeMetrics,
        private readonly ReportAttention $attention,
    ) {}

    /**
     * WHICH form this link is — asked of the share, once, by everything on this path.
     *
     * The link builder writes the operator's choice to `report_shares.form` and creates the report
     * row without a form at all, so `reports.form` falls to its column default of `detailed`. This
     * class read that default directly, which meant the operator's choice never reached the payload:
     * on a link created by the product's own builder the page was told «executive summary» by
     * `PublicReportController` (which does consult `formOr`) while the payload it rendered was
     * composed as «detailed». Two sources of truth for one setting, disagreeing on every real link,
     * and the disagreement is silent — which is why the roster cap that is supposed to distinguish
     * the two products had been permanently off in production.
     *
     * `formOr()` is the share's own resolution — its choice, else the report's — and is what the
     * `show` endpoint has always used. Asking it here is what makes the page and the payload agree.
     */
    private function formFor(ReportShare $share): string
    {
        return $share->formOr($share->report?->form);
    }

    /**
     * REPORT-ARCHITECTURE-001 — the DETAIL LEVEL of this link: summary, standard or detailed.
     *
     * The form is two-valued (executive_summary | detailed) because every older renderer reads it; the
     * level is the third rung the Owner chose in setup, stored on the report. A link made before the
     * level existed has none, and a non-summary link without one is the detailed product it always was.
     */
    private function levelFor(ReportShare $share): string
    {
        if ($this->formFor($share) === 'executive_summary') {
            return 'summary';
        }

        $stored = ((array) ($share->report->config ?? []))['detail_level'] ?? null;

        return in_array($stored, ['standard', 'detailed'], true) ? $stored : 'detailed';
    }

    /**
     * One piece of content, opened from a client link — the platform → content drilldown.
     *
     * Resolved by the share-bound `ContentKey`, inside the SAME content bound the payload's lists use
     * (`contentFilters()`), so a key opens only a creative those lists could have shown. A key that
     * matches nothing in the bound is `null`, and the caller answers 404 — never «not yours», which
     * would confirm the creative exists.
     *
     * The trend is not a second aggregation. Every point is `CreativeMetrics::forCreatives()` over
     * that bucket — the reader the content card itself was built from — so the ad-grain fallback, the
     * demo policy and withheld money all come with it, and the points add back to the card's total
     * by construction. A bucket with no rows is `reported: false` with no figures: a creative that did
     * not deliver that day has no numbers, which is not the same as numbers of zero.
     *
     * Daily up to 92 days, weekly beyond: a year of daily points is a chart nobody can read.
     *
     * @param  array<string, mixed>  $requested
     * @return array<string, mixed>|null
     */
    public function content(ReportShare $share, string $key, array $requested): ?array
    {
        return $this->memoised($share, fn (): ?array => $this->contentPayload($share, $key, $requested));
    }

    private function contentPayload(ReportShare $share, string $key, array $requested): ?array
    {
        // The client path is platform → content: a drill-down never narrows by campaign (see `platform()`).
        unset($requested['campaigns']);

        $scope = $this->ceiling($share);
        $applied = $this->intersect($scope, $requested);

        $this->tenants->setTenantId((string) $share->tenant_id);
        $this->projects->setProjectId($scope['project_id'] === '' ? ReportScope::IMPOSSIBLE : $scope['project_id']);

        $from = Carbon::parse($applied['from']);
        $to = Carbon::parse($applied['to']);

        $query = ExternalCreative::query();
        $this->rows->applyFilters($query, $this->contentFilters($share, $applied, $scope) + [
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
        ]);

        $id = $query->pluck('id')
            ->map(static fn ($id): string => (string) $id)
            ->first(static fn (string $id): bool => ContentKey::matches($key, $share, $id));

        if ($id === null) {
            return null;
        }

        $creative = ExternalCreative::query()->whereKey($id)->get();
        $row = $this->rows->lean($creative, $from, $to, withPreview: true)[0] ?? null;
        if ($row === null) {
            return null;
        }

        $days = $from->diffInDays($to) + 1;
        $step = $days > 92 ? 7 : 1;
        $trend = [];
        for ($cursor = $from->copy(); $cursor->lessThanOrEqualTo($to); $cursor->addDays($step)) {
            $end = $cursor->copy()->addDays($step - 1)->min($to);
            $figures = $this->creativeMetrics->forCreatives([$id], $cursor->copy(), $end)[$id] ?? null;
            $trend[] = ['date' => $cursor->toDateString(), 'date_to' => $end->toDateString(), 'reported' => $figures !== null]
                + ($figures ?? []);
        }

        /*
         * RESULT-PARITY-001 — the opened content states the SAME «Results» as the card it was opened from.
         *
         * The page build marks every content row with `verified_result` (the project's configured lead event) or `result_defined: false`;
         * this single-content read did neither, so the detail fell back to the platform's generic `conversions` — 1 beside a card that read
         * 70 for the same ad over the same period. The row is marked here, while its campaign name is still on it, by the same rules.
         */
        $row = $this->markResults($share, $scope, [$row])[0];

        return [
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'days' => $days],
            'granularity' => $step === 1 ? 'day' : 'week',
            'content' => ClientEntityBoundary::roster(ContentCopy::rows(ContentKey::attach([$row], $share), $share->creativeVisibility()))[0],
            'trend' => $trend,
        ];
    }

    /**
     * The verified-Results marking of {@see adsFor()}, for a flat list of content rows (the single-content drill-down).
     *
     * Configured Results → `verified_result` from the link's lead events (the label is the link's own word for Results); no configured
     * Results → `result_defined: false`, so no surface prints a generic conversion as a result. Same calls, same rules as the page build.
     *
     * @param  array{project_id: string, campaign_ids: list<string>, providers: list<string>, earliest: string, latest: string}  $scope
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function markResults(ReportShare $share, array $scope, array $rows): array
    {
        $settings = (array) ($share->settings ?? []);
        $project = $scope['project_id'] === '' ? null : ReportReadMemo::remember('project-find|'.$scope['project_id'], fn (): ?Project => Project::withoutGlobalScopes()->find($scope['project_id']));
        $resultsConfigured = $this->events($share, $project, 'result_events')->configured();

        if (! $resultsConfigured) {
            return array_values(array_map(static function (array $row): array {
                if (isset($row['provider'])) {
                    $row['result_defined'] = false;
                }

                return $row;
            }, $rows));
        }

        $leads = $this->events($share, $project, 'lead_events');
        if (! $leads->configured()) {
            return $rows;
        }

        $ids = array_values(array_unique(array_filter(array_map(static fn (array $r): string => (string) ($r['id'] ?? ''), $rows), static fn (string $id): bool => Str::isUuid($id))));
        $campaignOf = ExternalCreative::withoutGlobalScopes()->whereIn('id', $ids)->pluck('campaign_id', 'id')->all();
        $campaignIds = array_values(array_unique(array_filter(array_map('strval', array_values($campaignOf)), static fn (string $id): bool => Str::isUuid($id))));
        $nameOf = UnifiedCampaign::withoutGlobalScopes()->whereIn('id', $campaignIds)->pluck('name', 'id')->all();
        $label = is_string($settings['results_label'] ?? null) && trim($settings['results_label']) !== '' ? trim($settings['results_label']) : null;

        return array_values(array_map(static function (array $row) use ($leads, $campaignOf, $nameOf, $label): array {
            if (isset($row['id'], $row['provider'])) {
                $campaignId = (string) ($row['campaign_id'] ?? ($campaignOf[(string) $row['id']] ?? ''));
                $campaign = (string) ($nameOf[$campaignId] ?? ($row['campaign_name'] ?? ''));
                $verified = $leads->contentResult(['campaign_name' => $campaign] + $row);
                $row['verified_result'] = $verified === null ? null : $verified + ['label' => $label];
            }

            return $row;
        }, $rows));
    }

    /**
     * The content bound of this link — project, platforms, campaigns and the ad-account ceiling.
     *
     * One statement for the lists in the payload AND for resolving a content key, so a key can only
     * ever open a creative the lists could have shown.
     *
     * @param  array<string, mixed>  $applied
     * @param  array{project_id: string, campaign_ids: list<string>, providers: list<string>, earliest: string, latest: string}  $scope
     * @return array<string, mixed>
     */
    private function contentFilters(ReportShare $share, array $applied, array $scope): array
    {
        $shareList = fn (string $key): array => $this->shareList($share, $key);

        // The account ceiling, through the same rule `SharedCreativeView` applies to the same link.
        $campaigns = AccountCampaignCeiling::campaigns(
            $applied['campaigns'] !== [] ? $applied['campaigns'] : $scope['campaign_ids'],
            array_values(array_filter((array) ($share->scope['account_ids'] ?? []))),
            $scope['project_id'],
        );

        return [
            'project_ids' => $scope['project_id'] === '' ? [ReportScope::IMPOSSIBLE] : [$scope['project_id']],
            'providers' => $applied['providers'] !== [] ? $applied['providers'] : $scope['providers'],
            /*
             * REPORT-FILTERS-FUNCTIONAL-001 — a ceiling that names no campaign and no account is «nothing» for the content too.
             *
             * The figures already read it that way (`MetricsAggregator::forCampaigns([])` matches nothing). The content filter
             * read the same empty list as «no bound on this axis», so such a link drew empty totals above the whole project's
             * content. No door stores an empty ceiling as a choice: the share form falls back to the report's campaigns, the live
             * builder requires an account, and a link that follows its accounts resolves to their campaigns or to the impossible
             * id. Empty is what a report with nothing in its period, or an older row, leaves behind, and it fails closed.
             */
            'campaign_ids' => $campaigns === [] ? [ReportScope::IMPOSSIBLE] : $campaigns,
            /*
             * REPORT-SOURCE-ISOLATION-001 — the account axis itself, beside the campaigns it resolved to.
             *
             * The campaign ceiling above admits a creative whose campaign the account spent on; this refuses a creative that
             * belongs to ANOTHER account of the project, whatever campaign it is filed under. The same axis the snapshot
             * generator applies, so a live link and a stored copy of one report list one set.
             */
            'account_ids' => array_values(array_filter((array) ($share->scope['account_ids'] ?? []))),
            /*
             * The operator's content choices on the link — which creatives or groups it names, which it
             * excludes, and the objective/path axes the metrics are already bound by. `SharedCreativeView`
             * honoured these and the live lists did not, so the Content mode listed exactly the creative
             * an operator had taken out. Read from the share only: no reader control sets them.
             */
            'creative_ids' => $shareList('creative_ids'),
            'creative_group_ids' => $shareList('creative_group_ids'),
            'excluded_creative_ids' => $shareList('excluded_creative_ids'),
            'objectives' => $shareList('objectives'),
            'paths' => $shareList('paths'),
            // CREATIVE-DISPLAY-001 — read by `ReportAds`; null for a link made before the policy existed.
            'creative_display' => $share->creativeDisplay()?->toArray(),
        ];
    }

    /** @return list<mixed> */
    private function shareList(ReportShare $share, string $key): array
    {
        return array_values(array_filter(
            (array) ($share->scope[$key] ?? []),
            static fn ($v): bool => is_scalar($v) && trim((string) $v) !== '',
        ));
    }

    /**
     * One campaign breakdown per engine and window, for the length of a build.
     *
     * The campaign table and the configured «result» each asked for the same breakdown from the same engine, and a breakdown is the
     * heaviest read the report makes. The entry holds the engine it was computed for, so a different engine (another scope) can never be
     * handed it, even if object ids were ever reused.
     *
     * @return list<array<string, mixed>>
     */
    private function campaignFigures(MetricsAggregator $engine, Carbon $from, Carbon $to): array
    {
        $held = ReportReadMemo::remember(
            'by-campaign|'.spl_object_id($engine).'|'.$from->toDateString().'|'.$to->toDateString(),
            static fn (): array => ['engine' => $engine, 'rows' => $engine->byCampaign($from, $to)],
        );

        return $held['engine'] === $engine ? $held['rows'] : $engine->byCampaign($from, $to);
    }

    /**
     * NASEL-CAMPAIGN-BREAKDOWN-001 — one client-safe row per campaign in the link's scope, whatever its objective, figures or not.
     *
     * The objective is a column, never a filter. Every campaign the ceiling authorises is listed — one that has not reported in the
     * window is a row too, so «awaiting metrics» is visible instead of silently absent. `data_state` says which of four things a row is:
     * `reported`, `zero` (rows that measured nothing), `no_data` (no row in the window) or `disconnected` (its account's connection is not
     * connected); `status` carries active / paused. Native and landing-page leads come from the SAME `lead_events` derivation as the
     * headline, one campaign at a time; an unreported metric is null («غير متاح»), never zero. Spend is null where the link hides it,
     * and the label falls back to the platform and a position where the link hides campaign names. No id leaves this method.
     *
     * @param  array{project_id: string, campaign_ids: list<string>, providers: list<string>, earliest: string, latest: string}  $scope
     * @param  list<string>  $narrowed  the campaigns the reader narrowed to, inside the ceiling; empty = the whole ceiling
     * @return list<array<string, mixed>>
     */
    private function campaignBreakdown(ReportShare $share, array $scope, MetricsAggregator $engine, Carbon $from, Carbon $to, array $narrowed = []): array
    {
        $project = $scope['project_id'] === '' ? null : ReportReadMemo::remember('project-find|'.$scope['project_id'], fn (): ?Project => Project::withoutGlobalScopes()->find($scope['project_id']));
        $leads = $this->events($share, $project, 'lead_events');
        $rows = $this->campaignFigures($engine, $from, $to);
        $inScope = $narrowed !== [] ? $narrowed : $scope['campaign_ids'];
        /*
         * A link that follows its accounts also lists the campaigns whose STRUCTURE has synced and whose figures have not: «awaiting
         * metrics» is a row, not an absence. Only under the link's own accounts, and only while each is still actively bound to this
         * project — the same authorisation the figures need, never a wider one.
         */
        $accountIds = array_values(array_filter((array) (($share->scope ?? [])['account_ids'] ?? [])));
        if ($narrowed === [] && (($share->scope ?? [])['dynamic_campaigns'] ?? false) === true && $accountIds !== [] && $scope['project_id'] !== '') {
            $structural = DB::table('external_campaigns')
                ->join('project_integration_bindings as b', fn ($j) => $j->on('b.external_account_id', '=', 'external_campaigns.external_account_id')
                    ->where('b.project_id', $scope['project_id'])->where('b.is_active', true))
                ->where('external_campaigns.project_id', $scope['project_id'])
                ->whereIn('external_campaigns.external_account_id', $accountIds)
                ->whereNotNull('external_campaigns.unified_campaign_id')
                ->distinct()
                ->pluck('external_campaigns.unified_campaign_id')
                ->map(static fn ($id): string => (string) $id)
                ->all();
            $inScope = array_values(array_unique(array_merge(array_diff($inScope, [ReportScope::IMPOSSIBLE]), $structural)));
        }
        $ids = array_values(array_unique(array_merge($inScope, array_map(static fn (array $r): string => (string) ($r['campaign_id'] ?? ''), $rows))));
        $destinations = app(CampaignDestinations::class)->for($ids);

        // Each scoped campaign's identity, platform and whether every account feeding it is still connected — read once.
        $meta = [];
        if ($ids !== []) {
            foreach (DB::table('unified_campaigns')
                ->leftJoin('external_campaigns', 'external_campaigns.unified_campaign_id', '=', 'unified_campaigns.id')
                ->leftJoin('external_accounts', 'external_accounts.id', '=', 'external_campaigns.external_account_id')
                ->leftJoin('provider_connections', 'provider_connections.id', '=', 'external_accounts.provider_connection_id')
                ->whereIn('unified_campaigns.id', $ids)
                ->when($scope['project_id'] !== '', fn ($q) => $q->where('unified_campaigns.project_id', $scope['project_id']))
                ->get(['unified_campaigns.id', 'unified_campaigns.name', 'unified_campaigns.client_display_name', 'unified_campaigns.status', 'unified_campaigns.objective', 'external_campaigns.provider', 'provider_connections.status as connection_status']) as $c) {
                $id = (string) $c->id;
                $meta[$id] ??= ['name' => (string) $c->name, 'client_display_name' => $c->client_display_name, 'status' => $c->status, 'objective' => $c->objective, 'provider' => $c->provider, 'connected' => null];
                $meta[$id]['provider'] ??= $c->provider;
                if ($c->connection_status !== null) {
                    $meta[$id]['connected'] = ($meta[$id]['connected'] ?? true) && $c->connection_status === 'connected';
                }
            }
        }

        $byId = [];
        foreach ($rows as $row) {
            $byId[(string) ($row['campaign_id'] ?? '')] = $row;
        }
        foreach ($inScope as $id) {
            if (! isset($byId[$id]) && isset($meta[$id])) {
                $byId[$id] = ['campaign_id' => $id, 'campaign_name' => $meta[$id]['name'], 'client_display_name' => $meta[$id]['client_display_name'], 'status' => $meta[$id]['status'], 'objective' => $meta[$id]['objective'], 'provider' => $meta[$id]['provider'], 'no_rows' => true];
            }
        }
        $all = array_values($byId);
        // Reported campaigns by spend, then reach; the ones awaiting metrics after them.
        usort($all, static fn (array $a, array $b): int => [isset($a['no_rows']) ? 1 : 0, -(float) ($a['spend'] ?? 0), -(float) ($a['impressions'] ?? 0)] <=> [isset($b['no_rows']) ? 1 : 0, -(float) ($b['spend'] ?? 0), -(float) ($b['impressions'] ?? 0)]);

        $out = [];
        foreach ($all as $i => $row) {
            $id = (string) ($row['campaign_id'] ?? '');
            $provider = AdPlatforms::canonical((string) ($row['provider'] ?? ''));
            $noRows = isset($row['no_rows']);
            $lead = $leads->configured() && ! $noRows ? $leads->leadBreakdown([$row], $destinations) : null;
            $name = trim((string) (($row['client_display_name'] ?? '') ?: ($row['campaign_name'] ?? '')));
            $measuredNothing = ! $noRows && (float) ($row['spend'] ?? 0) == 0.0 && (int) ($row['impressions'] ?? 0) === 0 && (int) ($row['clicks'] ?? 0) === 0;
            $out[] = [
                'name' => $share->hide_campaign_names || $name === '' ? GenericNames::olderCampaignRow($provider, $i + 1) : $name,
                'platform' => $provider,
                'status' => $row['status'] ?? null,
                'objective' => $row['objective'] ?? null,
                'data_state' => ($meta[$id]['connected'] ?? true) === false ? 'disconnected' : ($noRows ? 'no_data' : ($measuredNothing ? 'zero' : 'reported')),
                'spend' => $share->hide_spend || $noRows ? null : (isset($row['spend']) ? round((float) $row['spend'], 2) : null),
                'impressions' => $noRows ? null : (int) ($row['impressions'] ?? 0),
                'clicks' => $noRows ? null : (int) ($row['clicks'] ?? 0),
                'native_leads' => $lead['native'] ?? null,
                'landing_leads' => $lead['landing'] ?? null,
            ];
        }

        return $out;
    }

    /**
     * REPORT-OBJECTIVE-DEFAULTS-001 — the ONE reading of a link's events (`result_events` / `lead_events`) for every block of the page, its
     * content and its files: the project's mapping, the link's override over it, and — where neither names anything — the defaults of the
     * report's objective. A link's «none» (`results_off`) removes Results only where its objective implies none: the builder sent «none»
     * for every link whose panel was left empty, so on a leads report it was never a choice against the objective's own result.
     */
    private function events(ReportShare $share, ?Project $project, string $key): ResultEvents
    {
        $settings = (array) ($share->settings ?? []);
        $objectives = $this->objectivesOf($share);
        if ($key === 'result_events' && ($settings['results_off'] ?? false) === true && ! ResultEvents::hasObjectiveDefaults($objectives)) {
            return ResultEvents::fromArray(null);
        }

        return ResultEvents::forProject($project, $key, (array) ($settings[$key] ?? []) ?: null, $objectives);
    }

    /** @return list<string> the report objective templates this link is measured against */
    private function objectivesOf(ReportShare $share): array
    {
        $report = $share->report;

        return $report === null ? [] : ReportObjectives::of($report);
    }

    /**
     * RESULT-EVENTS-001 — Results as the project (and, over it, this link) defined them.
     *
     * @param  array{project_id: string, campaign_ids: list<string>, providers: list<string>, earliest: string, latest: string}  $scope
     * @return array<string, mixed>
     */
    private function resultsFor(ReportShare $share, array $scope, MetricsAggregator $engine, Carbon $from, Carbon $to): array
    {
        $project = $scope['project_id'] === '' ? null : ReportReadMemo::remember('project-find|'.$scope['project_id'], fn (): ?Project => Project::withoutGlobalScopes()->find($scope['project_id']));
        // NASEL 2026-10-29 — a link that says «no Results» has none, whatever the project's default (`events()` keeps an objective's own).
        $results = $this->events($share, $project, 'result_events');
        $leads = $this->events($share, $project, 'lead_events');

        $none = ['configured' => false, 'total' => null, 'cost' => null, 'by_platform' => [], 'by_path' => [], 'events' => []];
        if (! $results->configured() && ! $leads->configured()) {
            return $none + ['leads' => $none + ['landing' => null, 'native' => null]];
        }

        $rows = $this->campaignFigures($engine, $from, $to);
        $ids = array_values(array_unique(array_map(static fn (array $r): string => (string) ($r['campaign_id'] ?? ''), $rows)));
        $destinations = app(CampaignDestinations::class)->for($ids);

        return ($results->configured() ? $results->over($rows, $destinations) : $none) + ['leads' => $leads->leadBreakdown($rows, $destinations)];
    }

    /**
     * REPORT-MULTI-OBJECTIVE-001 — the KPI cards a live link shows; see the note where it is called.
     *
     * @return list<string>
     */
    private function visibleKpis(ReportShare $share): array
    {
        $report = $share->report;
        $listed = ChosenFigures::listed($report, $share);
        // The objective fallback is for reports that carry the objective choice this change introduced; every link made before it keeps
        // «all of them» when nobody chose a list (a saved report's inferred `campaign_objective` is not a choice made for its link).
        if ($listed !== [] || $report === null || ! ReportObjectives::chosenForLink($report)) {
            return $listed;
        }

        return array_values(array_diff(
            ReportObjectives::kpis($report),
            HiddenMoney::keys((bool) $share->hide_spend, (bool) $share->hide_revenue),
        ));
    }

    /**
     * The ads section for a live link — the deck's own builder, narrowed to this link's scope.
     *
     * @param  array<string, mixed>  $applied
     * @param  array{project_id: string, campaign_ids: list<string>, providers: list<string>, earliest: string, latest: string}  $scope
     * @return array<string, mixed>
     */
    private function adsFor(ReportShare $share, array $applied, array $scope, Carbon $from, Carbon $to): array
    {
        $objective = (string) ($share->report->campaign_objective ?? 'custom');

        $built = $this->ads->for($objective, $from, $to, $this->contentFilters($share, $applied, $scope), $this->formFor($share), liveMedia: true);

        // Each content row gets its share-bound handle before the boundary removes the ids.
        foreach (['ads', 'worst', 'groups', 'platform_groups', 'roster'] as $list) {
            $built[$list] = ContentCopy::rows(ContentKey::attach($built[$list] ?? [], $share), $share->creativeVisibility());
        }

        /*
         * NASEL 2026-10-29 — a content's «Results» under the project's verified events, read while the campaign name is still on the row
         * (the boundary removes it). The tile printed the platform's generic `conversions`: «0» on a Snapchat lead-form ad that had 27 native
         * leads, and a landing-page load count on TikTok.
         */
        $settings = (array) ($share->settings ?? []);
        $project = $scope['project_id'] === '' ? null : ReportReadMemo::remember('project-find|'.$scope['project_id'], fn (): ?Project => Project::withoutGlobalScopes()->find($scope['project_id']));
        // RESULT-EVENTS-001 — Results exist only where an event is defined; an explicit «none» (results_off) is never filled from the project.
        $resultsConfigured = $this->events($share, $project, 'result_events')->configured();
        $leads = $this->events($share, $project, 'lead_events');
        if ($leads->configured() && $resultsConfigured) {
            // A content row names its creative, not its campaign: the campaign's name (the project's path convention) is looked up once.
            $ids = [];
            $collect = static function (array $rows) use (&$collect, &$ids): void {
                foreach ($rows as $row) {
                    if (isset($row['groups']) && is_array($row['groups'])) {
                        $collect($row['groups']);
                    }
                    if (isset($row['ads']) && is_array($row['ads']) && ! isset($row['provider'])) {
                        $collect($row['ads']);
                    }
                    if (isset($row['id'], $row['provider'])) {
                        $ids[] = (string) $row['id'];
                        $ids[] = (string) ($row['campaign_id'] ?? '');
                    }
                }
            };
            foreach (['ads', 'worst', 'groups', 'platform_groups', 'roster'] as $list) {
                $collect($built[$list] ?? []);
            }
            $ids = array_values(array_unique(array_filter($ids, static fn (string $id): bool => Str::isUuid($id))));
            $campaignOf = ExternalCreative::withoutGlobalScopes()->whereIn('id', $ids)->pluck('campaign_id', 'id')->all();
            $nameOf = UnifiedCampaign::withoutGlobalScopes()->whereIn('id', array_values(array_unique(array_filter([...array_map('strval', $campaignOf), ...$ids], static fn (string $id): bool => Str::isUuid($id)))))->pluck('name', 'id')->all();
            $resultsLabel = is_string($settings['results_label'] ?? null) && trim($settings['results_label']) !== '' ? trim($settings['results_label']) : null;
            $mark = static function (array $rows) use (&$mark, $leads, $campaignOf, $nameOf, $resultsLabel): array {
                return array_map(static function (array $row) use ($mark, $leads, $campaignOf, $nameOf, $resultsLabel): array {
                    if (isset($row['groups']) && is_array($row['groups'])) {
                        $row['groups'] = $mark($row['groups']);
                    }
                    if (isset($row['ads']) && is_array($row['ads']) && ! isset($row['provider'])) {
                        $row['ads'] = $mark($row['ads']);
                    }
                    if (isset($row['id'], $row['provider'])) {
                        $campaignId = (string) ($row['campaign_id'] ?? ($campaignOf[(string) $row['id']] ?? ''));
                        $campaign = (string) ($nameOf[$campaignId] ?? ($row['campaign_name'] ?? ''));
                        $verified = $leads->contentResult(['campaign_name' => $campaign] + $row);
                        // The card's name is the link's own word for Results, when it has one.
                        $row['verified_result'] = $verified === null ? null : $verified + ['label' => $resultsLabel];
                    }

                    return $row;
                }, $rows);
            };
            foreach (['ads', 'worst', 'groups', 'platform_groups', 'roster'] as $list) {
                $built[$list] = $mark($built[$list] ?? []);
            }
        }

        /*
         * NASEL 2026-10-29 — a link without defined Results says nothing about results: each content row is marked `result_defined: false`
         * so no surface prints its generic conversion, cost or return as a result (the figures stay, so every surface still reconciles), and
         * the content is ordered by clicks, which the page names as the basis.
         */
        if (! $resultsConfigured) {
            $strip = static function (array $rows) use (&$strip): array {
                return array_map(static function (array $row) use ($strip): array {
                    foreach (['groups', 'ads'] as $nested) {
                        if (isset($row[$nested]) && is_array($row[$nested]) && ! isset($row['provider'])) {
                            $row[$nested] = $strip($row[$nested]);
                        }
                    }
                    if (isset($row['provider'])) {
                        $row['result_defined'] = false;
                    }

                    return $row;
                }, $rows);
            };
            foreach (['ads', 'worst', 'groups', 'platform_groups', 'roster'] as $list) {
                $built[$list] = $strip($built[$list] ?? []);
            }
            $clicks = static fn (array $row): float => (float) ($row['clicks'] ?? ($row['metrics']['clicks'] ?? 0));
            usort($built['ads'], static fn (array $a, array $b): int => $clicks($b) <=> $clicks($a));
            usort($built['worst'], static fn (array $a, array $b): int => $clicks($a) <=> $clicks($b));
            $built['basis'] = ['family' => 'clicks', 'metric' => 'clicks', 'label_ar' => 'النقرات', 'label_en' => 'Clicks', 'family_label_ar' => 'النقرات', 'family_label_en' => 'clicks'];
        }

        return [
            /*
             * CLIENT-REPORT-ENTITY-BOUNDARY-001 — the ad, without our primary key for it.
             *
             * These rows carried `id` and `campaign_id` — our own UUIDs — to a link whose whole
             * point is that it names nothing internal. The snapshot path has stripped `campaign_id`
             * since it was written; this one never did.
             */
            /*
             * REPORT-CREATIVE-MEDIA-001 — the media arrives with the rows, not after them.
             *
             * The first version of this fix put a refresh in `PublicReportController::live()`,
             * after this method returned, and it did nothing at all: the boundary calls here strip
             * the creative `id` the resolution is keyed on, so it walked rows it could not match.
             * The whole backend suite stayed green because every case exercised the SNAPSHOT route,
             * and the owner's own report — a LIVE share — went on printing «لا يوجد غلاف».
             *
             * The second version attached it here, before the boundary. That was correct, and it
             * re-loaded creatives `ReportAds` had just read — on a 1,539-creative report, every one
             * of them queried and hydrated twice per open. `liveMedia` asks the builder to resolve
             * it while the models are in hand instead. On the sixty-row seed the two measure the
             * same, so this is a removed redundancy rather than a demonstrated speed-up.
             *
             * The ranked lists below need nothing: `present()` has always carried a preview. The
             * ROSTER was the only section without one, which is exactly what the owner saw.
             */
            'ads' => ClientEntityBoundary::ads($built['ads']),
            'ads_level' => $built['level'],
            /*
             * CREATIVE-FORMAT-INTELLIGENCE-001 in a client link — «أداء أنواع المحتوى».
             *
             * The same canonical answer the operator reads, for THIS link's project and window, from
             * the same service. A report that computed its own would be a second answer to «هل الصور
             * أم الفيديو؟» and the first time the two disagreed nobody would know which to believe.
             *
             * It belongs to the CONTENT section, so a link that hides the creatives hides this with
             * them: a format comparison is a statement about those creatives, and leaving it behind
             * would describe the ads a reader was not shown.
             */
            'content_formats' => $this->contentFormats($share, $scope, $applied, $from, $to),
            // CONTENT-FORMAT-COMPARISON-001 — «مقارنة أنواع المحتوى», within this link's ceiling and cut for its reader.
            ContentFormatComparison::KEY => $this->contentFormatComparison($share, $scope, $applied, $from, $to),
            'ads_groups' => ClientEntityBoundary::ads($built['groups']),
            /*
             * REPORT-DETAIL-PARITY-001 — the same ads on the platform axis, past the same boundary.
             *
             * `ClientEntityBoundary::ads()` recurses through a group's own `ads` key and stops there,
             * which is correct for an objective group and one rung short for this one: a platform
             * entry holds `groups`, and its ads are two rungs down. Handing the platform entries
             * straight to `ads()` would have stripped nothing at all — the walk never reaches a row —
             * so the boundary is applied to each platform's GROUPS, which is the shape it knows.
             */
            'ads_platform_groups' => array_map(
                static fn (array $platform): array => [
                    ...$platform,
                    'groups' => ClientEntityBoundary::ads($platform['groups'] ?? []),
                ],
                $built['platform_groups'],
            ),
            'ads_absent_reason' => $built['reason'],
            // REPORT-BEST-NOT-SPEND-001 — what the headline lists are ordered on, and for which family.
            'ads_basis' => $built['basis'] ?? ['family' => null, 'metric' => null],
            // The same reading the generated deck carries, from the same two ranked lists.
            'ads_reading' => (new AdsExplanation)->explain($built['ads'], $built['worst'], $objective),
            /*
             * REPORT-CREATIVE-TRUTH-001 §B — the inventory, and how much of it this link holds.
             *
             * Through its OWN boundary, not the ranked lists'. A presented row is a different shape:
             * it carries the campaign NAME, and its own `ads` key holds the platform's ad objects —
             * which `ads()` would have walked into as though they were group members. See
             * {@see ClientEntityBoundary::roster()}.
             */
            'ads_roster' => ClientEntityBoundary::roster($built['roster']),
            /*
             * The weakest content, ranked by the same objective metric as `ads`. The Owner asks for
             * «best-performing and weakest content»; `ReportAds` has always computed it and the live
             * payload threw it away after reading it into one sentence.
             */
            'ads_weakest' => ClientEntityBoundary::ads($built['worst']),
            'creatives_in_scope' => $built['creatives_in_scope'],
            'creatives_withheld' => $built['creatives_withheld'],
            // REPORT-ROSTER-NO-DELIVERY-001 — of those, how many the period never measured (they did not run), as the saved report carries.
            'creatives_unmeasured' => $built['creatives_unmeasured'] ?? 0,
            // Content the Owner took off this link: totals still include it. See ReportAds::for.
            'creatives_hidden' => $built['creatives_hidden'],
            'form' => $this->formFor($share),
        ];
    }

    /**
     * Build the payload for a live share, with the caller's filters intersected against its ceiling.
     *
     * @param  array<string, mixed>  $requested  raw query input — untrusted, never used unintersected
     * @param  string  $currency  the report's own currency; every figure here is already normalised to it
     * @return array<string, mixed>
     */
    /**
     * RESULT-EVENTS-001 (Owner 2026-10-29) — a link's Results for one of its FILES: its own events, its «none», its label, read by the
     * page's resolver over the window the file covers (the saved report's dates, exactly). Only the Results are computed — the file's
     * other figures stay the saved report's — and the context is the share's own, as on the page.
     *
     * @return array{results: array<string, mixed>, results_label: string|null}
     */
    public function resultsForFile(ReportShare $share, Carbon $from, Carbon $to): array
    {
        $scope = $this->ceiling($share);
        $this->tenants->setTenantId((string) $share->tenant_id);
        $this->projects->setProjectId($scope['project_id'] === '' ? ReportScope::IMPOSSIBLE : $scope['project_id']);
        $engine = $this->scopedEngine($share, $scope, $scope['providers']);
        $label = ($share->settings ?? [])['results_label'] ?? null;

        return [
            'results' => $this->resultsFor($share, $scope, $engine, $from, $to),
            'results_label' => is_string($label) && trim($label) !== '' ? trim($label) : null,
        ];
    }

    /**
     * LIVE-FILE-PARITY-001 — a live report's FILES are rendered from the same builder as its page.
     *
     * A live link's report is created with no `data` snapshot on purpose: the report IS the live definition. Every file path read
     * that snapshot, so the CSV exported from the NASEL live report (Production, 2026-10-29) printed « → » for its period, an empty
     * KPI block and a platform header the report never chose. This returns the report with a snapshot taken from the page's own
     * payload — the window the page shows, its totals (a metric no platform reported is null, never the coalesced zero), its
     * platforms and trend, its Results under the link's contract and the KPI list the report chose — held in memory only, never
     * saved, so the live definition stays the only stored answer. A report with a snapshot, or one that is not live, is returned
     * unchanged; so is a live report with no link to read through, which then fails the readiness gate rather than exporting nothing.
     */
    public function materialise(Report $report, ?ReportShare $share = null): Report
    {
        $live = (((array) ($report->config ?? []))['live'] ?? false) === true;
        if (! $live || ! empty(((array) ($report->data ?? []))['kpis'] ?? null)) {
            return $report;
        }

        $share ??= ReportShare::withoutGlobalScopes()
            ->where('report_id', $report->getKey())
            ->whereNull('revoked_at')
            ->oldest('created_at')
            ->first();
        if ($share === null) {
            return $report;
        }

        $page = $this->build($share, []);
        $reported = (array) ($page['reported'] ?? []);
        $isReported = static fn (string $key): bool => array_is_list($reported)
            ? in_array($key, $reported, true)
            : (($reported[$key] ?? true) !== false);

        $kpis = [];
        foreach ((array) ($page['totals'] ?? []) as $key => $value) {
            if (is_array($value)) {
                continue;
            }
            $kpis[(string) $key] = $isReported((string) $key) ? $value : null;
        }

        $data = [
            'period' => ['from' => $page['period']['from'] ?? null, 'to' => $page['period']['to'] ?? null],
            'currency' => $page['currency'] ?? $report->currency,
            'mode' => 'live',
            'kpis' => $kpis,
            'metric_set' => array_values((array) ($page['metrics'] ?? [])),
            'platforms' => array_values((array) ($page['platforms'] ?? [])),
            'timeseries' => array_values((array) ($page['timeseries'] ?? [])),
            'funnel' => array_values((array) ($page['funnel'] ?? [])),
            'results' => $page['results'] ?? null,
            'results_label' => $page['results_label'] ?? null,
            'generated_at' => Carbon::now()->toIso8601String(),
        ];
        /*
         * REPORT-PARITY-FOUR-SURFACES-001 — the objective breakdown the page draws is drawn by the file too.
         *
         * The page showed «objective_breakdown» and the PDF and files of the same link did not: the section is judged against this
         * payload, which carried none of its data. The SAME builder (`ObjectiveAnalyticsSection`) writes it into a snapshot and into
         * the page, and `PrintDocument` already draws it from `objective_analytics`, so the page's own block is carried across.
         */
        if (is_array($page['objective_analytics'] ?? null)) {
            $data['objective_analytics'] = $page['objective_analytics'];
        }
        $data['checksum'] = ExportReadinessGate::checksum($data);

        $copy = clone $report;
        $copy->setAttribute('data', $data);

        return $copy;
    }

    public function build(ReportShare $share, array $requested, ?string $currency = ReportingCurrency::DEFAULT): array
    {
        // REACH-COMPLETE-001 — a rolling link's window (ending today) is a new window each day; its reach is fetched on the first open, not queued.
        app(PeriodReachReader::class)->fetchInline();

        return $this->memoised($share, fn (): array => $this->buildPayload($share, $requested, $currency));
    }

    /**
     * PERF-RECOVERY-001 — open the read memo for the length of one call, bound to the share's own tenant and project.
     *
     * @template T
     *
     * @param  \Closure(): T  $work
     * @return T
     */
    private function memoised(ReportShare $share, \Closure $work): mixed
    {
        return ReportReadMemo::within((string) $share->tenant_id, (string) (((array) $share->scope)['project_id'] ?? ''), $work);
    }

    private function buildPayload(ReportShare $share, array $requested, ?string $currency): array
    {
        $scope = $this->ceiling($share);
        $applied = $this->intersect($scope, $requested);

        /*
         * Enter the share's own tenant and project.
         *
         * There is no authenticated user on this request, so nothing has set these. They come from the
         * share row — the one thing on this request whose provenance is known, because it was written by
         * an authenticated operator when the link was created.
         */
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
        $this->projects->setProjectId($scope['project_id'] === '' ? ReportScope::IMPOSSIBLE : $scope['project_id']);

        $from = Carbon::parse($applied['from']);
        $to = Carbon::parse($applied['to']);

        /*
         * REPORT-PERIOD-001 — the link's period KIND decides the window, the comparison and the grain.
         * A daily/weekly/monthly link is anchored on the day the reader asked for (today by default),
         * not on a free range; a custom link is exactly the range asked for.
         */
        $ownReport = $this->reportOf($share);
        $periodKind = ((array) ($ownReport->config ?? []))['period_kind'] ?? null;
        // REPORT-PERIOD-MODE-001 — a FIXED link is exactly its saved dates: no kind re-anchors it on the reader's day.
        $fixed = ReportPeriod::modeOfReport($ownReport) === 'fixed';
        $window = ReportPeriod::resolve($fixed || ! is_string($periodKind) ? null : $periodKind, $from, $to);
        if (! $fixed && $window['kind'] !== 'custom') {
            $from = $window['from'];
            $to = $window['to'];
        }

        $engine = $this->scopedEngine($share, $scope, $applied['providers']);
        /*
         * REPORT-CURRENCY-TRUTH-001 — the rows win, on the live page as on the snapshot.
         *
         * `ReportGenerator` already labels a snapshot with the currency its rows are normalised to
         * (`currencyBasis()`), and `ReportCurrencyBasisTest` holds it to that. The live page took the
         * report row's stamp instead — `ReportingCurrency::DEFAULT`, written by both report-creating
         * controllers — and printed «45.9K USD» over figures the same payload's budget block said were
         * 45.9K SAR. One basis → that currency; several → none is stated; no rows → the stamp stands.
         */
        $basis = $engine->currencyBasis($from, $to);
        $currency = $basis['bases'] === 0 ? $currency : $basis['currency'];

        /*
         * The ceiling's OTHER axes (§14.5) — accounts, objectives, marketing paths, ad sets and ads.
         *
         * Applied from the share alone and never from the query string: these are axes the operator
         * chose when building the link, and there is no client-facing control for them. A filter a
         * reader cannot set is a filter a tampered URL cannot loosen either, which is why they are
         * read here rather than routed through `intersect()`.
         *
         * The ceiling's own campaign list is passed in so ad sets and ads resolve INSIDE it: without
         * it, a share naming an ad set would have its campaign bound replaced by that ad set's
         * campaign — possibly one the ceiling never granted.
         *
         * Every axis is empty on a link built before this existed, and `applyTo()` skips empty axes,
         * so those links behave exactly as they did.
         */
        /*
         * The account axis, read ONCE and handed to everything that needs it.
         *
         * `applyTo()` below binds the engine, so every section built from it — `platforms`, the
         * KPIs, the timeseries — has always been bounded by the accounts the operator granted. The
         * two objective sections are NOT built from that engine: they construct `ObjectivePerformance`
         * directly, and they constructed it WITHOUT this axis, so a link scoped to one ad account
         * drew its platform table for that account and its objective split for every account in the
         * project. The comment beneath promises «the same service the deck calls, on the same bounds»
         * — it was the same service and not the same bounds, because `ReportScope::objectivePerformance()`,
         * which the deck uses, passes `accountIds` and the live path did not.
         *
         * Null rather than an empty array when the link names no account: null is «every account this
         * project has», which is what a share built before the account axis existed means, and an
         * empty list is the fail-closed «none» that the ceiling's other axes use for a deliberate
         * empty choice. Collapsing the two would silently empty every older link in existence.
         */
        /*
         * The campaign ceiling, read with the SAME fail-closed rule the engine uses.
         *
         * `MetricsAggregator::forCampaigns([])` sets an empty list rather than null, and its `where`
         * turns an empty list into the impossible-id sentinel — so a ceiling naming no campaign
         * matches nothing, deliberately. The objective sections wrote `$scope['campaign_ids'] ?: null`,
         * and null in `ObjectivePerformance` means «every campaign»: the one spelling that turns a
         * fail-CLOSED choice into a fail-OPEN one.
         *
         * Measured on the demo world before this: a share naming no campaign rendered `platforms` 0
         * and an objective split of 129,967 — the report body empty and the objective section
         * reporting the whole project, in one document.
         *
         * Passed through as an array, never coalesced: `ObjectivePerformance` carries the same
         * sentinel for an empty list, so the two agree by construction rather than by coincidence.
         */
        $campaignCeiling = $scope['campaign_ids'];

        $accountCeiling = ($share->scope['account_ids'] ?? []) ?: null;

        // A narrowed campaign set is applied on top of the ceiling, never instead of it.
        if ($applied['campaigns'] !== []) {
            $engine = $engine->forCampaigns($applied['campaigns']);
        }

        /*
         * CLIENT-REPORT-ENTITY-BOUNDARY-001 — the coverage verdict travels, its evidence does not.
         *
         * `totals` carries three coverage blocks, and each carries `reasons`: the operator's own
         * account of why a contributor is in the state it is in. On the owner's live client link one
         * of them read «The last sync failed: No connector is registered for provider 'sandbox'.» —
         * an English exception naming an internal artefact, on a report written for a paying client
         * in Arabic. The verdict and the contributor lists stay, because «are these numbers whole»
         * is the client's question and they answer it; why our sync failed is ours.
         */
        $totals = ClientEntityBoundary::coverage($engine->totals($from, $to));
        $previous = ClientEntityBoundary::coverage($engine->totals($window['previous_from'], $window['previous_to']));
        /*
         * REPORT-COVERAGE-001 — two windows compare only when both are whole.
         *
         * The client's page carried a trend pill on every KPI computed from `totals` against
         * `previous`, and read neither window's `coverage`. A platform that had reported through the
         * 27th of a window ending on the 10th put «+18 %» beside a spend that covered seventeen days
         * against thirty — on the surface a paying client judges the month by. Where either window
         * is partial every delta is withheld and `comparison` says why, with the date the figures
         * run through, so the page can state it in the reader's language.
         */
        $comparison = $this->comparison($totals, $previous);

        $results = $this->resultsFor($share, $scope, $engine, $from, $to);

        $payload = [
            'period' => [
                'from' => $from->toDateString(),
                'to' => $to->toDateString(),
                'days' => $from->diffInDays($to) + 1,
                // REPORT-PERIOD-MODE-001 — fixed windows are exactly the saved dates; the page offers no rolling presets for them.
                'mode' => $fixed ? 'fixed' : 'rolling',
                // REPORT-PERIOD-001 — what kind of window this is and what it is compared with.
                'kind' => $window['kind'],
                'grain' => $window['grain'],
                'partial' => $window['partial'],
                'previous' => ['from' => $window['previous_from']->toDateString(), 'to' => $window['previous_to']->toDateString()],
                'comparison_ar' => $window['comparison_ar'],
                'comparison_en' => $window['comparison_en'],
            ],
            'currency' => $currency,
            'totals' => $totals,
            /*
             * REPORT-OBJECTIVE-005 — the client's link says what its «conversions» number is.
             *
             * This is the surface where the caveat matters most: an agency's own operator knows a
             * pixel over-reports, and the client reading the link does not. The figure is the sum of
             * each platform's claim, one sale can be claimed by two of them, and no key exists that
             * would prove it. Same method the operator's dashboard calls, so the two cannot end up
             * saying different things about the same number.
             */
            'conversions_basis' => $engine->conversionsBasis($from, $to),
            // REPORT-RESULT-KIND-001 — what ONE result is called for the campaigns in scope.
            // A ceiling that names nothing reads no campaign's destination either (REPORT-FILTERS-FUNCTIONAL-001).
            'result_kind' => $this->namesNothing($share, $scope) ? null : $this->resultKind($scope, $applied['campaigns']),
            /*
             * LEAD-EVIDENCE-001 — which base metrics any connected platform actually SENT for this window.
             *
             * The totals coalesce to 0, and a client link must not read «Leads 0» for a platform that never
             * reported a lead event (TikTok reports its optimised-for `conversion`, not leads). The page asks
             * this map before it prints a count it cannot stand behind.
             */
            'reported' => $engine->reportedKeys($from, $to),
            // LIVE-LINK-BEFORE-CAMPAIGNS-001 — nothing has arrived for this window: the page says so instead of printing zeros.
            'no_data_yet' => ! $engine->hasRows($from, $to),
            /*
             * RESULT-EVENTS-001 — «Results» exists only where somebody configured which reported metric IS the result.
             * `configured: false` means the page draws no Results and no Cost per Result at all; a platform's generic
             * `conversions` is never promoted to either.
             */
            'results' => $results,
            // The operator's own names for KPI cards on this link (empty when none were set).
            'kpi_labels' => (object) array_filter((array) (($share->settings ?? [])['kpi_labels'] ?? []), static fn ($v): bool => is_string($v) && $v !== ''),
            // NASEL 2026-10-29 — the report's own word for «Results», used for every result and cost-per-result label on the page and in its exports.
            'results_label' => is_string($label = ($share->settings ?? [])['results_label'] ?? null) && trim($label) !== '' ? trim($label) : null,
            // Owner 2026-10-29 — every Results path on «none»: the page reads clicks wherever it would have said «النتائج».
            'results_off' => (($share->settings ?? [])['results_off'] ?? false) === true && ! ResultEvents::hasObjectiveDefaults($this->objectivesOf($share)),
            'deltas' => $comparison['comparable'] ? $this->deltas($totals, $previous) : array_fill_keys(array_keys($totals), null),
            /*
             * TRENDS-BOARD-001 (Owner 2026-12-18) — the previous window's own totals, so «المقارنات والاتجاهات» can show the figure it compares
             * with and not only the change. Additive: no existing key changes. It travels with `deltas` (the same comparability rule, the same
             * link switches and the same money withholding) and is null wherever `deltas` has nothing to compare.
             */
            'previous_totals' => $comparison['comparable'] ? $previous : null,
            'comparison' => $comparison,
            // A daily report's trend is the trailing week (a single day has no curve); the others one point per grain bucket.
            'timeseries' => $window['kind'] === 'daily'
                ? $engine->timeseries($to->copy()->subDays(6), $to)
                : ReportPeriod::bucket($engine->timeseries($from, $to), $window['grain']),
            /*
             * LIVE-LINK-DAILY-LOG-001 — «السجل اليومي» is DAYS, whatever the chart's grain is.
             *
             * `timeseries` is bucketed to the window's grain (a week or a month for a long range) because a chart of 370 daily points is
             * unreadable. The ledger is a table, paged by the page: it is always one row per day. Sent only when the trend is not already
             * daily (then `timeseries` IS the daily rows), and only for the last 400 days — a ledger is a record of recent days, not an archive.
             */
            ...($window['kind'] !== 'daily' && $window['grain'] !== 'day'
                ? ['daily_rows' => $engine->timeseries(max($from->copy(), $to->copy()->subDays(399)), $to)]
                : []),
            /*
             * REPORT-WEBSITE-TAB-001 — the daily figures per platform, for the interactive measurement chart that replaced the
             * daily table. Same scope, same grain as `timeseries`; money keys are redacted by `HiddenMoney` like every other series.
             */
            'platform_series' => array_map(
                static fn (array $rows): array => $window['kind'] === 'daily' ? $rows : ReportPeriod::bucket($rows, $window['grain']),
                $engine->timeseriesByProvider($window['kind'] === 'daily' ? $to->copy()->subDays(6) : $from, $to),
            ),
            'platforms' => $platformRows = $this->platformsWithMovement($engine, $from, $to, $comparison['comparable']),
            /*
             * CLIENT-REPORT-ENTITY-BOUNDARY-001 — a shared link carries PERFORMANCE, not the campaign
             * plan that produced it.
             *
             * `campaigns` sent every campaign's internal name to a client's browser — «Google Search
             * — Brand», «Meta — White Friday (seasonal)» — and `ad_sets` sent the audience
             * configuration in plain words: «توسيع الجمهور», «إعادة الاستهداف». That is the targeting
             * strategy, which is the agency's work rather than the client's report, and it was in the
             * JSON as well as on the page: a reader with the link could read it out of the response
             * whatever the page chose to draw.
             *
             * The question a campaign table answered for a client — «where did my money go, and what
             * did it do» — is answered by `platforms` and by `objective_performance`, both of which
             * are already here and neither of which names an internal entity. A DETAILED report means
             * more analytical depth, not more of the agency's own vocabulary.
             *
             * The operator's own screens do not come through this service: `MetricsController` still
             * serves the full campaign → ad set → ad hierarchy to anybody who signs in.
             *
             * NASEL-CAMPAIGN-BREAKDOWN-001 — the Owner's explicit exception: a link whose settings switch `campaign_breakdown` on carries a
             * CLIENT-SAFE row per campaign (display name, platform, status, objective, the four primary KPIs) and nothing else — no id, no
             * ad set, no audience — in `campaign_rows`. Off on every link built before it, so those pages are unchanged.
             */
            'campaigns' => [],
            // Its own key, outside the section registry's `campaigns` (detailed tables): the switch on the link is the whole permission.
            'campaign_rows' => (($share->settings ?? [])['campaign_breakdown'] ?? false) === true ? $this->campaignBreakdown($share, $scope, $engine, $from, $to, $applied['campaigns']) : [],
            /*
             * REPORT-DETAIL-PARITY-001 — the rung between the campaign and the ad.
             *
             * A «detailed report» that stops at the campaign is a summary with a longer label. The
             * ad-set grain is where a media buyer's decisions actually live — an audience, a
             * placement, a budget split — and it has been in `entity_daily_metrics` since
             * ADSET-METRICS-TRUTH-001 asked every provider for it rather than one.
             *
             * Read through the SAME aggregator the operator's drill-down uses, so a client's copy
             * and the agency's screen cannot disagree about one ad set. Empty for a provider that
             * reports no ad-set grain, which the detailed view then says rather than drawing a
             * heading over nothing.
             */
            /*
             * The ad-set rung, withheld from a client link for the same reason and by name: an ad
             * set IS the targeting decision, and «إعادة الاستهداف» tells a merchant how their budget
             * is being segmented rather than what it achieved.
             */
            'ad_sets' => [],
            // The stage list, as every reader of this payload expects. See ReportGenerator for why
            // the aggregator returns the spend alongside it now, and why it is unpacked here.
            'funnel' => ($adFunnel = $engine->funnel($from, $to))['stages'],
            'funnel_spend' => $adFunnel['spend'],
            /*
             * RESULT-STAGE-TRUTH-001 — a stage COUNT is a figure, not a section.
             *
             * «الإضافة إلى السلة لا تظهر في التقارير.» It was collected, stored, totalled and chosen
             * in the builder, and the client's page still had nowhere to read it from.
             *
             * The KPI card for `add_to_cart` reads the FUNNEL, on purpose: the totals pivot wraps
             * every stage in `COALESCE(…, 0)`, so a platform that never counted basket adds and a
             * platform that counted none of them are the same `0` there — the exact collapse
             * FUNNEL-NULL-001 removed from the funnel. Reading the funnel keeps «never sent» null.
             *
             * But `funnel` is a SECTION's payload key. An executive summary drops it
             * ({@see ReportComposition::DETAILED_ONLY}) and so does an operator who switches the
             * funnel off ({@see applySectionFlags}), both of which empty it to `[]`. The card then
             * reads `undefined` and the figure disappears — from a report whose operator had ticked
             * «الإضافات للسلة» by name. A switch that shortens a document silently deleted a metric.
             *
             * So the stage READINGS are published beside the funnel and belong to no section. The
             * chart still goes when the section goes, which is what the switch means; the figures
             * stay, because the shape of the document is not a claim about what the platform
             * reported. Each carries its own `reported`, so an absent stage renders unavailable and
             * never zero.
             */
            'result_stages' => self::resultStages($adFunnel['stages']),
            /*
             * Budget against spend, per PLATFORM — the block the composition calls «budget status».
             *
             * A client link stated what was spent and never what was PLANNED, so the one question a
             * reader can act on before the period ends — «is anything about to run out?» — had no
             * answer on the page. It is the same pacing the operator reads, from the same aggregator,
             * for the same reason the funnel is: a link that paced its own way would be a second
             * answer to a question the client is going to ask somebody.
             *
             * Withheld where the link hides spend. Pacing IS spend divided by a budget the reader can
             * see, so a pacing table beside a hidden spend column hands back the figure the operator
             * chose to withhold.
             */
            // BUDGET-PLATFORM-LIFETIME-001 — a platform's own lifetime caps lead; a platform with none keeps its plan row.
            'budget' => $share->hide_spend ? [] : $this->budgetRows($engine, $from, $to, $currency, $platformRows),
            /*
             * FUNNEL-001 in a client link — the same section the operator reads, for the same project.
             *
             * Built by the SAME service the analytics tab calls, deliberately: a client link that
             * computed the funnel its own way would be a second answer to «كم طلبًا جاء من الإعلان؟»,
             * and the first time the two disagreed nobody would know which to believe.
             *
             * Null when the project has no store, rather than a funnel of nulls the page would render
             * as a section that failed to load.
             */
            /*
             * REPORT-AD-PREVIEW-001 — the ads, in the client's own link.
             *
             * Built by the SAME service the generated deck calls, on the same objective and with the
             * same ranker, and narrowed to this link's scope. A second implementation here is how
             * «the best ad» comes to mean two different things in two documents about one campaign —
             * and the client is the person holding both.
             *
             * The objective comes from the report the link belongs to, because that is the lens the
             * whole document was written under; a link that ranked ads by a different objective than
             * the deck it accompanies would put a different ad first for no reason a reader could see.
             */
            ...$this->adsFor($share, $applied, $scope, $from, $to),
            /*
             * REPORT-OBJECTIVE-003/004 — the split the client link did not have, and needs most.
             *
             * `totals` above rolls the whole scope together, so its cost per order divides EVERY
             * campaign's spend by the orders the sales campaigns produced. That is the right answer
             * to «what did this programme cost», and the wrong one to «what does an order cost» —
             * and the link is the surface where the second question is asked, by the person paying.
             *
             * The same service the deck calls, on the same bounds: a link that computed its own
             * split would eventually disagree with the document it accompanies about what a sale
             * cost, and the client holds both.
             */
            'objective_performance' => ClientEntityBoundary::objectivePerformance((new ObjectivePerformance(
                projectIds: $scope['project_id'] === '' ? null : [$scope['project_id']],
                campaignIds: $applied['campaigns'] !== [] ? $applied['campaigns'] : $campaignCeiling,
                providers: $applied['providers'] !== [] ? $applied['providers'] : ($scope['providers'] ?: null),
                accountIds: $accountCeiling,
            ))->build($from, $to)),
            /*
             * OBJECTIVE-ANALYTICS-DEPTH-001 — the strongest and weakest campaign INSIDE each path.
             *
             * The link listed campaigns by spend, which answers «where did the money go» and never
             * «which of these worked». A single ranked list across a mixed programme would answer it
             * wrongly: a brand campaign sits at the bottom of a ROAS table for not producing revenue
             * it was never asked to produce. Inside a path, both ends are read on that path's own
             * metric — and where fewer than two campaigns spent there, the reason travels instead.
             */
            'objective_leaders' => ClientEntityBoundary::objectiveLeaders((new ObjectivePerformance(
                projectIds: $scope['project_id'] === '' ? null : [$scope['project_id']],
                campaignIds: $applied['campaigns'] !== [] ? $applied['campaigns'] : $campaignCeiling,
                providers: $applied['providers'] !== [] ? $applied['providers'] : ($scope['providers'] ?: null),
                accountIds: $accountCeiling,
            ))->leadersByPath($from, $to, by: 'provider')),
            /*
             * ATTRIB-VIS-001 — the link says which optional sections it is allowed to open.
             *
             * Attribution is a PERMISSION on the share, served by its own endpoint. The live surface
             * could not offer it because it never carried the flags; it does now, and the section
             * itself is still fetched through the gated route rather than inlined here.
             */
            /*
             * The flags the PAGE reads, with attribution closed on a link narrower than its project.
             *
             * `PublicReport` mounts `SharedAttributionSection` on this flag alone, and that component
             * deliberately carries no refusal path — so leaving the flag true while the endpoint
             * refuses would render a section that appears and then fails, the one outcome its own
             * docblock rules out. The predicate lives on the share so the flag and the endpoint cannot
             * drift into disagreeing about which links are too narrow.
             */
            'sections' => $share->visibleSections(),
            // REPORT-DRILLDOWN-001 — which optional breakdowns this link offers; off here means no control is drawn.
            'breakdowns' => ReportBreakdowns::forShare($share),
            // REPORT-TABLES-OWNER-COLUMNS-001 — the columns the Owner chose per table; absent table means every column.
            'columns' => ReportColumns::forShare($share)->toArray(),
            /*
             * REPORT-RECOMMENDATION-BLOCKS-001 — what needs attention, judged per objective family and
             * platform on the SAME bounds as the objective split above. Built only when the section is
             * published; cut to what a client may read before this method returns.
             */
            /*
             * REPORT-CURRENCY-TRUTH-001 — a scope held in two currencies has no unit to write a money
             * sentence in, so the attention block is withheld rather than labelled with the stamp.
             */
            'attention' => $currency !== null && $this->attention->published(ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id)))
                ? $this->attention->items(new ObjectivePerformanceFigures(new ObjectivePerformance(
                    projectIds: $scope['project_id'] === '' ? null : [$scope['project_id']],
                    campaignIds: $applied['campaigns'] !== [] ? $applied['campaigns'] : $campaignCeiling,
                    providers: $applied['providers'] !== [] ? $applied['providers'] : ($scope['providers'] ?: null),
                    accountIds: $accountCeiling,
                )), $from, $to, $currency)
                : null,
            /*
             * REPORT-SECTION-STREAMS-001 — the operator's business streams, computed only where the
             * report can show them: advanced segmentation on, and at least one stream defined.
             */
            'business_streams' => $this->businessStreams($share, $engine, $applied, $scope, $from, $to, $totals),
            'business_streams_cover_total' => ($streamSet = $this->streamSettings($share)) !== []
                && app(BusinessStreams::class)->coversTotal($engine, $streamSet, $from, $to),
            'store_funnel' => $this->storeFunnel($share, $scope, $from, $to),
            /*
             * GA4-INTEGRATION-001 — the client's own site, measured by their own Analytics.
             *
             * Built alongside the store funnel and for the same reason: it is a source this link
             * vouches for and the freshness footer has to be able to see it. Null where no property
             * is selected or nothing has been read, so the section is ABSENT rather than
             * present-and-empty.
             *
             * Never blended with the ad figures above — see `SiteMeasurementService`.
             */
            // REPORT-FILTERS-FUNCTIONAL-001 — a link whose ceiling names nothing vouches for no source of the project, this one included.
            'site_measurement' => $this->namesNothing($share, $scope) ? null : $this->siteMeasurement($share, $scope['project_id'], $from, $to),
            'store_analytics' => $this->storeAnalytics($share, $scope['project_id'], $from, $to),
            // STORE-REPORT-SECTIONS-001 — the store's match, customers and order grades: keys only for the parts the operator lets be shown (absent, not null, otherwise).
            ...$this->storeIntelligence($share, $scope['project_id'], $from, $to),
            'freshness' => $freshness = $this->freshness((string) $share->tenant_id, $scope['project_id'], $scope['providers'], $accountCeiling),
            // REPORT-FRESHNESS-STAMP-001 — the page-level stamp: oldest confirmed sync, worst platform status, Riyadh clock.
            'freshness_summary' => app(ReportDataFreshness::class)->summary($freshness),
            /*
             * LIVEREP-002 — the metrics the operator chose, in the order they chose to show them.
             *
             * Empty means «all of them», which is what a link built before metric selection existed
             * gets, and what an operator who skipped the step means. The client's page renders THIS
             * list rather than a fixed set, so unticking «Revenue» actually removes the card instead
             * of merely blanking a number — a blank card still tells the reader a figure exists and
             * is being withheld.
             */
            /*
             * Master task 10 (REPORT-MULTI-OBJECTIVE-001) — ONE reader for every surface: the link's own list, else the report's own
             * (`ChosenFigures::listed`, the chain its PDF is cut by), else the KPIs of the report's objective(s) — one, or «زيارات + مبيعات»
             * as the union of both presets — less the money this link hides. A link with none of these still means «all of them».
             */
            'metrics' => $this->visibleKpis($share),
            'available' => [
                // WEBSITE-TAB-001 — the platform chips are AD platforms: the website is a measurement source with a tab of its own.
                'providers' => self::withoutMeasurement($scope['providers']),
                /*
                 * The campaign PICKER is gone from a client link — the owner's own report of it:
                 * «اسم واختيار الحملة احذفه من التقارير… ممكن استبداله باختيار المنصات».
                 *
                 * It listed every campaign by internal name AND by id, so the control that let a
                 * client narrow their report was also the one that published the agency's naming and
                 * its primary keys. The platform picker above answers the same need — «show me
                 * Snapchat only» — in a vocabulary that is the client's as much as ours.
                 *
                 * The key stays, empty, because a link built before this shipped has a page that
                 * reads it: an absent key would be a crash where an empty list is a control that
                 * simply does not appear.
                 */
                'campaigns' => [],
                'earliest' => $scope['earliest'],
                'latest' => $scope['latest'],
            ],
            'applied' => $applied,
        ];

        // GA4-REPORT-SECTIONS-001 — read against this link's OWN platform rows, so the link's source ceiling is the gap's too.
        $payload = array_merge($payload, $this->ga4Sections($share, $scope, $from, $to, (array) $payload['platforms'], $currency));
        // AUDIENCE-001 — each audience data type a SHOW/HIDE of its own, cut for the reader on the server.
        $payload = array_merge($payload, $this->audienceSections($share, $scope, $from, $to));
        /*
         * ATTRIBUTION-WINDOW-DEFAULT-001 — under each platform, the window its figures were measured under, so a
         * screenshot of the platform can be matched to the link: the same window there gives the same number.
         */
        $payload['attribution_windows'] = $this->attributionWindows($share, (array) $payload['platforms']);

        /*
         * REPORT-ANALYTICAL-DEPTH-001 — the client's link says what it contains, and why anything is
         * missing, from the SAME derivation the generated report uses.
         *
         * It is computed over the assembled payload, after every figure is in place, so the contents
         * cannot promise a section the link does not have. A live link that listed its own sections
         * would be a second answer to «what is in this report», and the first time the two disagreed
         * the client would be holding both.
         */
        /*
         * `composesNarrative: false` — this document composes no written analysis.
         *
         * Findings, recommendations and the executive summary are written when a report is
         * GENERATED. A live link recomputes its figures on every open and never composes them,
         * so the default reasons — «no finding is supported by the figures in this period» —
         * would tell a client their own data had been examined and found wanting when it was
         * never examined at all.
         */
        /*
         * A section the operator switched OFF leaves the payload, it is not hidden on the page.
         *
         * `ShareSections` states the rule for the attribution flag and it holds for these too: «a
         * section removed from the UI while its data still travels in the JSON is not a permission,
         * it is a CSS rule — and the network tab is one keystroke away». The same reasoning makes a
         * display toggle honest rather than decorative: unticking «budget» must mean the figures are
         * not in the document, or the control is a lie the operator cannot see through.
         *
         * BEFORE the outline is composed, so «what is in this report» describes what survived.
         */
        /*
         * REPORT-OBJECTIVE-ANALYTICS-001 — objective-aware KPI blocks, leaders, trend and contribution.
         *
         * The same section the generated snapshot (and so its PDF) carries, built by the same class on
         * the same bounds as the objective split above, and fed the roster this link already read so
         * the content leaders and the ads grid describe the same creatives. Built BEFORE the section
         * flags, so switching «objective breakdown» off removes it like its neighbours.
         */
        $payload[ObjectiveAnalyticsSection::KEY] = (new ObjectiveAnalyticsSection)->build(new ObjectiveAnalyticsInput(
            from: $from,
            to: $to,
            projectIds: $scope['project_id'] === '' ? null : [$scope['project_id']],
            campaignIds: $applied['campaigns'] !== [] ? $applied['campaigns'] : $campaignCeiling,
            providers: $applied['providers'] !== [] ? $applied['providers'] : ($scope['providers'] ?: null),
            accountIds: $accountCeiling,
            content: array_values((array) ($payload['ads_roster'] ?? [])),
        ));

        /*
         * REPORT-ARCHITECTURE-001 — what only the DETAILED product carries: the ad-account breakdown.
         *
         * It belongs to the `detailed_tables` section, so the Owner's switch for that section removes
         * it from the payload like its neighbours; the level decides whether it is built at all, so a
         * standard or summary link never even computes it.
         */
        $level = $this->levelFor($share);
        $payload['detail_level'] = $level;
        $payload['accounts'] = $level === 'detailed' ? $this->clientAccountRows($engine->byAccount($from, $to), $share) : [];

        $payload = $this->applySectionFlags($payload, $share);

        /*
         * A STANDARD report is the balanced client product, not the detailed one with a few blocks
         * hidden: the per-platform creative groups and the unbounded roster are analytical depth, and
         * what a product does not carry must not travel in its payload.
         */
        if ($level === 'standard') {
            $payload['ads_platform_groups'] = [];
            $payload['ads_roster'] = array_slice((array) ($payload['ads_roster'] ?? []), 0, 12);
        }

        /*
         * REPORT-PRODUCT-MODEL-001 / Owner defect row 96 — the FORM composes the document.
         *
         * A summary is not a detailed report with blocks hidden; it is a shorter document, and what
         * it does not contain must not travel in its payload. `ReportComposition` states which
         * sections belong to which product and why, and it runs AFTER the operator's section flags
         * because the form is the stronger statement: a flag can switch a section off within a
         * product, it cannot switch one on that the product does not have.
         *
         * BEFORE the outline, for the same reason `applySectionFlags` is — «what is in this report»
         * has to describe what survived.
         */
        $payload = ReportComposition::for($this->formFor($share))->apply($payload);

        /*
         * The client cut, AFTER the flags and the form so the drill-down only names content that
         * survived them — and before the outline, so «what is in this report» describes it.
         * Operator-internal items never leave this method unless the operator approved them.
         */
        if (is_array($payload['attention'] ?? null)) {
            $payload['attention'] = AttentionAudience::withEvidence(
                AttentionAudience::redact(
                    AttentionAudience::forClient($payload['attention'], $this->attention->decisions((string) $share->tenant_id, (string) $share->report_id, $payload['period']['from'], $payload['period']['to'])),
                    (bool) $share->hide_spend,
                    (bool) $share->hide_revenue,
                ),
                $payload['ads'] ?? [],
            );
        }

        $payload['outline'] = (new ReportStructure)->sections($payload, composesNarrative: false);

        /*
         * REPORT-SECTION-SURFACES-001 — the report's section set, resolved by the one resolver every
         * surface uses: the report's saved choices narrowed by this link's flags, the objective's
         * support, and the figures just assembled. It runs after the outline, which it trims to
         * match. A hidden section's keys leave the payload and `report_sections` names what stayed,
         * so the page draws from that list rather than from whichever keys happen to be present.
         */
        $report = ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id));
        if ($report !== null) {
            $payload = app(ReportSectionSurfaces::class)->apply($payload, $report, $share, 'live');
        }

        return $payload;
    }

    /**
     * REPORT-DRILLDOWN-001 — one platform, opened from the comparison.
     *
     * Its objective KPIs, its trend, its share of spend against its share of the outcome, and its
     * strongest and weakest content — everything a reader needs to answer «how did THIS channel do»
     * without the default dashboard having to carry it.
     *
     * ## The client path is platform → content, and nothing in between
     *
     * `campaigns` is dropped from the request before anything reads it. The live link accepts a
     * campaign narrowing for historical reasons, inside its ceiling; a drill-down does not, because a
     * drill-down that answered «this platform, for that campaign» would be a campaign drill-down with
     * the name removed. Nothing here returns a campaign, an ad set, or a count that would let one be
     * reconstructed: the objective blocks carry the path, never its campaigns.
     *
     * ## Null, not an empty drawer
     *
     * A platform outside the link's ceiling, or one with no figures in the window, answers null and the
     * controller answers 404 — the same answer for both, so the endpoint cannot be used to learn which
     * platforms a project buys on beyond the ones the link already shows.
     *
     * Shares are ratios of SUMS over the same scoped engine the comparison table reads, so the drawer
     * and the row it was opened from cannot disagree. A total of zero is a null share, never 0%.
     *
     * @param  array<string, mixed>  $requested
     * @return array<string, mixed>|null
     */
    public function platform(ReportShare $share, string $provider, array $requested): ?array
    {
        return $this->memoised($share, fn (): ?array => $this->platformPayload($share, $provider, $requested));
    }

    private function platformPayload(ReportShare $share, string $provider, array $requested): ?array
    {
        unset($requested['campaigns'], $requested['providers']);

        $scope = $this->ceiling($share);
        if ($scope['providers'] !== [] && ! in_array($provider, $scope['providers'], true)) {
            return null;
        }

        // CLIENT-LIVE-LINK-SAFETY-001 — a platform comparison the owner hid opens no platform drawer either.
        if (! app(ReportSectionSurfaces::class)->linkShows('platform_comparison', $share)) {
            return null;
        }

        $applied = $this->intersect($scope, $requested);
        $applied['providers'] = [$provider];

        $this->tenants->setTenantId((string) $share->tenant_id);
        $this->projects->setProjectId($scope['project_id'] === '' ? ReportScope::IMPOSSIBLE : $scope['project_id']);

        $from = Carbon::parse($applied['from']);
        $to = Carbon::parse($applied['to']);

        $whole = $this->scopedEngine($share, $scope, [])->byProvider($from, $to);
        $row = collect($whole)->firstWhere('provider', $provider);
        if ($row === null) {
            return null;
        }

        $content = ReportBreakdowns::allows($share, ReportBreakdowns::CONTENT)
            ? $this->adsFor($share, ['campaigns' => [], 'providers' => [$provider]] + $applied, $scope, $from, $to)
            : null;

        $payload = app(PlatformDrilldownBuilder::class)->build(
            provider: $provider,
            whole: $whole,
            engine: $this->scopedEngine($share, $scope, [$provider]),
            objectives: new ObjectivePerformance(
                projectIds: $scope['project_id'] === '' ? null : [$scope['project_id']],
                campaignIds: $scope['campaign_ids'],
                providers: [$provider],
                accountIds: ($share->scope['account_ids'] ?? []) ?: null,
            ),
            lens: new ReportObjectiveLens((string) ($share->report->campaign_objective ?? 'custom')),
            from: $from,
            to: $to,
            hideSpend: (bool) $share->hide_spend,
            hideRevenue: (bool) $share->hide_revenue,
            withObjectives: app(ReportSectionSurfaces::class)->linkShows('objective_breakdown', $share),
        ) + [
            'ads' => $content['ads'] ?? [],
            'ads_weakest' => $content['ads_weakest'] ?? [],
            'ads_basis' => $content['ads_basis'] ?? null,
            'breakdowns' => ReportBreakdowns::forShare($share),
            // REPORT-TABLES-OWNER-COLUMNS-001 — the columns the Owner chose per table; absent table means every column.
            'columns' => ReportColumns::forShare($share)->toArray(),
        ];

        return ReportComposition::for($this->formFor($share))->apply($payload);
    }

    /**
     * The link's engine: its campaign ceiling, its other axes (§14.5), and a platform set.
     *
     * One construction for the whole payload and for the platform drill-down, so the drawer and the
     * comparison row it is opened from are read through the same bounds — see `build()` for why each
     * axis is applied from the share alone and never from the query string.
     *
     * @param  list<string>  $providers
     */
    /**
     * REPORT-CLIENT-ACCOUNT-NAMES-OFF-001 — the ad-account rows a client link publishes.
     *
     * The Owner's Hanka link carried «Joodtelecom0227» and «joodtelecom Self Service»: the agency's own
     * account names, which are its internal arrangement and sometimes another client's name. Unless the
     * link's `account_names` disclosure is on, each row is named by its platform and an ordinal —
     * «حساب سناب شات 1» — and the technical id is withheld. The figures are untouched.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function clientAccountRows(array $rows, ReportShare $share): array
    {
        return ClientAccountRows::for($rows, $share, $this->reportOf($share));
    }

    /**
     * «أداء أنواع المحتوى» for this link — the operator's own answer, redacted where the link redacts.
     *
     * One scope: the link's project and its window. The ACCOUNT axis is deliberately not offered to a
     * client — a client reads their own report, and which of the agency's ad accounts carried which
     * creative is the agency's internal arrangement, the same reason the campaign picker was removed
     * from a client link.
     *
     * A link that hides spend hides the spend MIX, because a mix is spend expressed as a share and a
     * share of a hidden figure is that figure. The comparison itself survives: it is decided on a
     * rate or a cost per outcome, which is a reading about the creative rather than the money.
     *
     * @param  array<string, mixed>  $scope
     * @return array<string, mixed>|null
     */
    private function contentFormats(ReportShare $share, array $scope, array $applied, Carbon $from, Carbon $to): ?array
    {
        $projectId = (string) ($scope['project_id'] ?? '');

        if ($projectId === '') {
            return null;
        }

        /*
         * SECURITY CLUSTER 5 — the comparison is bounded by the LINK'S ceiling, like every other list on the page.
         *
         * It was read for the whole project, so a link narrowed to one account counted (and printed the spend mix of) every other
         * account's creatives; blanking `accounts[]` below hid their names, not their figures. The account axis travels through each
         * creative's campaign; the campaigns are the ones the share NAMES (or the reader narrowed to), because a link that follows its
         * accounts is already bounded by them.
         */
        $named = array_values(array_filter((array) ($share->scope['campaign_ids'] ?? [])));
        // REPORT-FILTERS-FUNCTIONAL-001 — a ceiling that names nothing compares no formats (see `contentFilters()`).
        if ($this->namesNothing($share, $scope)) {
            return null;
        }
        $answer = app(CreativeFormatIntelligence::class)->forScope($projectId, $from, $to, ceiling: [
            'account_ids' => array_values(array_filter((array) ($share->scope['account_ids'] ?? []))),
            'providers' => $applied['providers'] !== [] ? $applied['providers'] : $scope['providers'],
            'campaign_ids' => $applied['campaigns'] !== [] ? $applied['campaigns'] : $named,
            'creative_ids' => $this->shareList($share, 'creative_ids'),
            'creative_group_ids' => $this->shareList($share, 'creative_group_ids'),
            'excluded_creative_ids' => $this->shareList($share, 'excluded_creative_ids'),
        ]);

        // The accounts are the agency's own arrangement, never a client's business.
        $answer['accounts'] = [];

        if ($share->hide_spend) {
            $answer['spend_mix'] = ['formats' => [], 'total' => null, 'complete' => false];
        }

        return $answer;
    }

    /**
     * CONTENT-FORMAT-COMPARISON-001 — the per-format comparison for a link: the same ceiling the format intelligence
     * above reads (accounts through each creative's campaign, the link's campaigns and providers, its content
     * lists), and the audience cut decided on the server — a client reads results and shares, never spend or cost.
     *
     * Nothing is read when the link names nothing or the operator hid the part.
     *
     * @param  array<string, mixed>  $scope
     * @param  array<string, mixed>  $applied
     * @return array<string, mixed>|null
     */
    private function contentFormatComparison(ReportShare $share, array $scope, array $applied, Carbon $from, Carbon $to): ?array
    {
        $projectId = (string) ($scope['project_id'] ?? '');
        if ($projectId === '' || $this->namesNothing($share, $scope)) {
            return null;
        }
        $report = ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id));
        if ($report === null || ! app(ReportSectionSurfaces::class)->operatorAllows(ContentFormatComparison::KEY, $report, $share)) {
            return null;
        }

        $named = array_values(array_filter((array) ($share->scope['campaign_ids'] ?? [])));
        $block = app(ContentFormatComparison::class)->forScope($projectId, $from, $to, ceiling: [
            'account_ids' => array_values(array_filter((array) ($share->scope['account_ids'] ?? []))),
            'providers' => $applied['providers'] !== [] ? $applied['providers'] : $scope['providers'],
            'campaign_ids' => $applied['campaigns'] !== [] ? $applied['campaigns'] : $named,
            'creative_ids' => $this->shareList($share, 'creative_ids'),
            'creative_group_ids' => $this->shareList($share, 'creative_group_ids'),
            'excluded_creative_ids' => $this->shareList($share, 'excluded_creative_ids'),
        ], drillRows: ContentFormatComparison::REPORT_DRILL_ROWS);

        return ContentFormatComparison::forAudience($block, (string) ($report->audience ?? 'client') !== 'internal', (bool) $share->hide_spend, (bool) $share->hide_revenue);
    }

    /**
     * REPORT-FILTERS-FUNCTIONAL-001 — whether this link's ceiling names no campaign and no ad account at all.
     *
     * `$scope` is the resolved ceiling: a link that follows its accounts has their campaigns (or the impossible id) in it by now,
     * so empty here is the stored default, never an operator's «everything». Every reader that takes an empty list for «no
     * bound» asks this first.
     *
     * @param  array<string, mixed>  $scope
     */
    private function namesNothing(ReportShare $share, array $scope): bool
    {
        return ($scope['campaign_ids'] ?? []) === [] && array_filter((array) ($share->scope['account_ids'] ?? [])) === [];
    }

    /**
     * The bounds a link's FILES read with — SECURITY CLUSTER 5.
     *
     * The PDF's platform drill-down used to be rebuilt from the REPORT's own scope. A live-builder report has none (the ceiling lives only
     * on the share), and a saved report's link may be narrower than the report; either way the file widened the link back to the whole
     * project. One statement of the ceiling, the page's own, serves the file too: the engine, the objective bounds and the content filters
     * are the ones `platform()` reads, so the drawer, the page and the PDF cannot disagree about what the link covers.
     *
     * @return array{project_id: string, engine: MetricsAggregator, campaign_ids: list<string>, account_ids: list<string>, providers: list<string>, content_filters: array<string, mixed>}
     */
    public function printCeiling(ReportShare $share): array
    {
        $scope = $this->ceiling($share);
        $applied = $this->intersect($scope, []);

        return [
            'project_id' => $scope['project_id'],
            'engine' => $this->scopedEngine($share, $scope, $scope['providers']),
            'campaign_ids' => $scope['campaign_ids'],
            'account_ids' => array_values(array_filter((array) ($share->scope['account_ids'] ?? []))),
            'providers' => $scope['providers'],
            'content_filters' => $this->contentFilters($share, ['campaigns' => [], 'providers' => []] + $applied, $scope),
        ];
    }

    private function scopedEngine(ReportShare $share, array $scope, array $providers): MetricsAggregator
    {
        return ReportScope::fromArray([
            'campaign_ids' => $scope['campaign_ids'],
            'account_ids' => $share->scope['account_ids'] ?? [],
            'objectives' => $share->scope['objectives'] ?? [],
            // OBJECTIVE-FILTERS-INCLUSIVE-001 — a link's objectives choose its KPIs; they never drop a campaign or a riyal
            // (Owner-approved, 2026-11-13, for links already shared too). ReportScope reads them as a template.
            'paths' => $share->scope['paths'] ?? [],
            'ad_set_ids' => $share->scope['ad_set_ids'] ?? [],
            'ad_ids' => $share->scope['ad_ids'] ?? [],
        ])->applyTo($this->metrics->forCampaigns($scope['campaign_ids'])->forProviders($providers));
    }

    /** @return list<array{key: string, label: string, providers: list<string>, account_ids: list<string>}> */
    private function streamSettings(ReportShare $share): array
    {
        $report = ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id));

        return $report === null ? [] : $report->sectionSettings()->streams();
    }

    private function businessStreams(ReportShare $share, MetricsAggregator $engine, array $applied, array $scope, Carbon $from, Carbon $to, array $totals): array
    {
        $report = ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id));
        if ($report === null) {
            return [];
        }

        $sections = app(ReportSectionSurfaces::class);
        $settings = $sections->settingsFor($report, $share);
        if ($settings->streams() === [] || ! $sections->operatorAllows('advanced_segmentation', $report, $share)) {
            return [];
        }

        $providers = $applied['providers'] !== [] ? $applied['providers'] : $scope['providers'];
        $accounts = array_values(array_filter((array) ($share->scope['account_ids'] ?? []), 'is_string'));

        return app(BusinessStreams::class)->build(
            $engine,
            $settings->streams(),
            $providers === [] ? null : $providers,
            $accounts === [] ? null : $accounts,
            $from,
            $to,
            is_numeric($totals['spend'] ?? null) ? (float) $totals['spend'] : null,
        );
    }

    /**
     * Remove the blocks whose section the link does not publish.
     *
     * One flag can own more than one key — «platform comparison» is the table and the distribution
     * drawn from the same rows, «content» is the ranked ads and the roster beneath them — and the
     * mapping is written out rather than inferred so that adding a payload key is a decision about
     * which section it belongs to instead of a silent escape from all of them.
     *
     * @param  array<string,mixed>  $payload
     * @return array<string,mixed>
     */
    /**
     * The stages a report may headline, as readings rather than as a chart — RESULT-STAGE-TRUTH-001.
     *
     * One entry per stage the funnel computed, carrying the count and whether the platform reported
     * it at all. `reported === false` is «never sent», which the page must render as unavailable;
     * `reported === true` with `count === 0` is a measured zero and stays a zero.
     *
     * Derived from the funnel the aggregator already built — not a second query, and not a second
     * definition of what a basket add is. The funnel is the one place that keeps the null.
     *
     * @param  list<array<string, mixed>>  $stages
     * @return array<string, array{count: int|null, reported: bool}>
     */
    private static function resultStages(array $stages): array
    {
        $out = [];

        foreach ($stages as $stage) {
            $key = (string) ($stage['stage'] ?? '');

            if ($key === '') {
                continue;
            }

            $reported = (bool) ($stage['reported'] ?? false);

            $out[$key] = [
                'count' => $reported && $stage['count'] !== null ? (int) $stage['count'] : null,
                'reported' => $reported,
            ];
        }

        return $out;
    }

    private function applySectionFlags(array $payload, ReportShare $share): array
    {
        $sections = $share->visibleSections();

        /*
         * Each key with the EMPTY VALUE ITS OWN SHAPE TAKES — a list becomes `[]`, a block becomes
         * null — because the page reads these keys and the two are not interchangeable to it.
         *
         * `[]` is truthy in Javascript. Emptying `objective_performance` to a list would leave
         * `payload.objective_performance && …` true, render the block, and then read `.direct` off an
         * array: a crash on a client's report, produced by a switch meant to remove a section. The
         * shapes are written down here rather than inferred from the value, which is how that was
         * nearly shipped.
         */
        $owned = [
            'platform_comparison' => ['platforms' => []],
            'objective_breakdown' => ['objective_performance' => null, 'objective_leaders' => null, 'objective_analytics' => null],
            'creatives' => [
                'ads' => [], 'ads_groups' => [], 'ads_platform_groups' => [], 'ads_roster' => [], 'ads_weakest' => [], 'top_creatives' => [],
                'worst_creatives' => [], 'ads_reading' => null, 'ads_level' => null, 'ads_absent_reason' => null,
                'ads_basis' => null,
                /*
                 * The format comparison is a statement about the creatives this link is hiding, so it
                 * goes with them. Null rather than `[]`: the page reads `payload.content_formats &&`,
                 * and an empty array is truthy in Javascript — the shape has to be the one the reader
                 * tests for, which is the rule this whole map exists to write down.
                 */
                'content_formats' => null,
                ContentFormatComparison::KEY => null,
            ],
            'budget' => ['budget' => []],
            'funnel_store' => ['funnel' => [], 'store_funnel' => null],
            /*
             * “Compared with the previous period” is the DELTAS, not the figures they sit beside.
             * Dropping the totals here would remove the report; dropping the movement removes the
             * comparison, which is what the switch is called.
             */
            'previous_comparison' => ['deltas' => [], 'previous' => null, 'objective_performance_previous' => null],
        ];

        /*
         * The content leaders name creatives, so they follow the CONTENT switch as well as their own:
         * a link that hides the ads must not name the best and weakest of them one section earlier.
         */
        if (! ($sections['creatives'] ?? true) && is_array($payload['objective_analytics'] ?? null)) {
            foreach ($payload['objective_analytics']['families'] ?? [] as $i => $block) {
                $payload['objective_analytics']['families'][$i]['content_ranking'] = null;
            }
        }

        foreach ($owned as $flag => $keys) {
            if ($sections[$flag] ?? true) {
                continue;
            }

            foreach ($keys as $key => $empty) {
                if (array_key_exists($key, $payload)) {
                    $payload[$key] = $empty;
                }
            }
        }

        // REPORT-FILTERS-FUNCTIONAL-001 — and each platform's own movement, which the map above never reached: one rule with the stored copy.
        if (! ($sections['previous_comparison'] ?? true)) {
            $payload = PreviousComparison::strip($payload);
        }

        return $payload;
    }

    /** The share's report, read past the tenant scope: a public request has no tenant context, and a missing report must not read as «not fixed». */
    private function reportOf(ReportShare $share): Report
    {
        // Never through `$share->report`: that lazy-loads under whatever tenant context is set at the moment of the call and caches a
        // null when there is none, which silently changed what every later read of the relation (the objective lens) meant.
        if ($share->relationLoaded('report') && $share->report !== null) {
            return $share->report;
        }

        // PERF-RECOVERY-001 — read once per build (the ceiling, the period, the streams and the lens each ask for it).
        return ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id))
            ?? throw (new ModelNotFoundException)->setModel(Report::class, [$share->report_id]);
    }

    /**
     * The ceiling, normalised, with every value forced into the shape the rest of this class expects.
     *
     * Read defensively: this is JSON written by an earlier version of the app, and a missing key must
     * degrade to «nothing», not to «everything». `campaign_ids => []` means the link shows no campaign
     * data at all, which is a visibly broken link somebody will report — the opposite mistake is a link
     * that silently shows the whole project.
     *
     * @return array{project_id: string, campaign_ids: list<string>, providers: list<string>, earliest: string, latest: string}
     */
    private function ceiling(ReportShare $share): array
    {
        $scope = $share->scope ?? [];
        $earliest = (string) ($scope['earliest'] ?? Carbon::now()->subDays(30)->toDateString());
        $latest = (string) ($scope['latest'] ?? Carbon::now()->toDateString());

        /*
         * REPORT-PERIOD-MODE-001 — a FIXED report's window is its saved dates, whatever the link's stored ceiling says.
         *
         * Links made before the mode ran their ceiling out to «today + a year», so «the data refreshes» silently became «the window
         * grows»: a weekly report opened a month later showed a month. The saved dates cap the ceiling on read, which fixes the links
         * that already exist as well as the ones made from now on. The ceiling can only narrow here, never widen.
         */
        $report = $this->reportOf($share);
        if (ReportPeriod::modeOfReport($report) === 'fixed' && $report->period_start !== null && $report->period_end !== null) {
            $earliest = max($earliest, $report->period_start->toDateString());
            $latest = min($latest, $report->period_end->toDateString());
        }

        $campaignIds = array_values(array_filter((array) ($scope['campaign_ids'] ?? [])));
        /*
         * LIVE-LINK-BEFORE-CAMPAIGNS-001 — a link made over ACCOUNTS follows them.
         *
         * Its campaign list is not a frozen copy of what existed on the day it was created: the accounts are the authorisation, and a campaign
         * that syncs afterwards under one of them is inside the link without anyone recreating or re-sending it. An account that has none yet
         * resolves to the fail-closed «nothing», which the page states as «no data yet» rather than as zeros.
         */
        if (($scope['dynamic_campaigns'] ?? false) === true && $campaignIds === []) {
            $campaignIds = AccountCampaignCeiling::campaigns([], array_values(array_filter((array) ($scope['account_ids'] ?? []))), (string) ($scope['project_id'] ?? ''));
        }

        return [
            'project_id' => (string) ($scope['project_id'] ?? ''),
            'campaign_ids' => $campaignIds,
            'providers' => array_values(array_filter((array) ($scope['providers'] ?? []))),
            'earliest' => $earliest,
            'latest' => $latest,
        ];
    }

    /**
     * Intersect what was asked for with what was granted. Never a union, never a replacement.
     *
     * Dates are CLAMPED rather than rejected: a client dragging a date picker past the window should see
     * the window's edge, not an error they cannot act on. Sets are INTERSECTED: asking for a platform
     * outside the ceiling drops that platform from the request rather than failing it, and asking for
     * nothing means the whole ceiling, which is the only case where the result is as wide as the grant.
     *
     * @param  array{project_id: string, campaign_ids: list<string>, providers: list<string>, earliest: string, latest: string}  $scope
     * @param  array<string, mixed>  $requested
     * @return array{from: string, to: string, providers: list<string>, campaigns: list<string>}
     */
    private function intersect(array $scope, array $requested): array
    {
        $requested = array_intersect_key($requested, array_flip(self::NARROWABLE));

        $earliest = Carbon::parse($scope['earliest'])->startOfDay();
        $latest = Carbon::parse($scope['latest'])->startOfDay();

        /*
         * A request that lies wholly OUTSIDE the ceiling is not a request for its nearest edge.
         *
         * Clamping each end on its own turned «the last 30 days», asked of a window that ended last month, into a single day (both ends
         * pinned to the last date) — a page that looked like data and was one day of it. No overlap means the request says nothing
         * about this window, so the window answers in full.
         */
        foreach (['from', 'to'] as $edge) {
            $asked = $this->parseDate($requested[$edge] ?? null);
            if ($asked !== null && (($edge === 'from' && $asked->greaterThan($latest)) || ($edge === 'to' && $asked->lessThan($earliest)))) {
                unset($requested['from'], $requested['to']);
                break;
            }
        }

        $from = $this->clamp($requested['from'] ?? null, $earliest, $latest, $earliest);
        $to = $this->clamp($requested['to'] ?? null, $earliest, $latest, $latest);
        if ($from->greaterThan($to)) {
            [$from, $to] = [$to, $from];
        }

        return [
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'providers' => $this->within($requested['providers'] ?? null, $scope['providers']),
            'campaigns' => $this->within($requested['campaigns'] ?? null, $scope['campaign_ids']),
        ];
    }

    /**
     * REPORT-RESULT-KIND-001 — the name of one result, when every campaign in scope agrees on it.
     *
     * A messaging campaign's «conversions» are conversations the platform attributed to the ad, and
     * calling them «Results» (or «Leads») on a client's page names them wrongly. The destination is
     * stored per ad set and resolved per campaign by `CampaignDestinations`; here it is read for the
     * campaigns this link covers. Null when no destination is stated, or the scope mixes messaging
     * with non-messaging: nothing is guessed, and the page keeps its generic word.
     *
     * @param  array<string, mixed>  $scope
     * @param  list<string>  $narrowed
     * @return array{kind: string, result: array{ar:string,en:string}, cost: array{ar:string,en:string}}|null
     */
    private function resultKind(array $scope, array $narrowed): ?array
    {
        $projectId = (string) ($scope['project_id'] ?? '');

        if ($projectId === '' || $projectId === ReportScope::IMPOSSIBLE) {
            return null;
        }

        // Read by the share's own project id, bound to its tenant: the global scopes depend on request
        // context this method must not rely on, and the project id is already the share's ceiling.
        $ids = UnifiedCampaign::withoutGlobalScopes()
            ->where('project_id', $projectId)
            ->when($this->tenants->tenantId() !== null, fn ($q) => $q->where('tenant_id', $this->tenants->tenantId()))
            ->when($narrowed !== [], fn ($q) => $q->whereIn('id', $narrowed))
            ->when(($scope['campaign_ids'] ?? []) !== [], fn ($q) => $q->whereIn('id', (array) $scope['campaign_ids']))
            ->pluck('id')
            ->map(fn ($id): string => (string) $id)
            ->all();

        $destinations = app(CampaignDestinations::class)->for($ids);

        if ($destinations === []) {
            return null;
        }

        $messaging = array_filter($destinations, static fn ($d): bool => $d->isMessaging());
        $mixed = array_filter($destinations, static fn ($d): bool => $d === LeadDestination::Mixed);

        // One answer or none: a scope mixing messaging with forms keeps the generic word.
        if ($mixed !== [] || ($messaging !== [] && count($messaging) !== count($destinations))) {
            return null;
        }

        $first = reset($destinations);

        return [
            'kind' => $messaging !== [] ? 'messaging' : 'leads',
            'result' => $first->resultLabel(),
            'cost' => $first->costLabel(),
        ];
    }

    /** A requested date, pinned inside the granted window; unparseable or absent falls back to `$default`. */
    private function parseDate(mixed $value): ?Carbon
    {
        if (! is_string($value) || $value === '') {
            return null;
        }

        try {
            return Carbon::parse($value)->startOfDay();
        } catch (\Throwable) {
            return null;
        }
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

    /**
     * The requested members that the ceiling actually contains. Empty request → empty result, which the
     * caller reads as «the whole ceiling»; a request of only forbidden members also lands here, so the
     * failure mode of a tampered URL is the link's normal view rather than somebody else's data.
     *
     * @param  list<string>  $allowed
     * @return list<string>
     */
    private function within(mixed $requested, array $allowed): array
    {
        if (! is_array($requested) || $requested === []) {
            return [];
        }

        $asked = array_map(strval(...), $requested);

        return array_values(array_intersect($asked, $allowed));
    }

    /**
     * REPORT-DETAIL-PARITY-001 — each platform's own period-over-period movement.
     *
     * `deltas` compares the TOTALS, so the client's page could say the account grew 26% and had no
     * way to say which platform did the growing — the one question a per-platform summary exists to
     * answer. A month where Meta fell and TikTok doubled reads as a flat account at the top of the
     * page, and «flat» is the least useful true thing a report can say.
     *
     * The movement is computed with the same ratio rule as the totals' — a ratio, not a percentage,
     * and NULL where there was nothing to compare against rather than «+100%», which invites a
     * reader to see a doubling of a real number where a platform simply started running.
     *
     * A platform with no previous row at all gets an empty movement rather than a fabricated one: it
     * did not shrink to nothing, it was not there.
     *
     * @return list<array<string, mixed>>
     */
    /**
     * ATTRIBUTION-WINDOW-DEFAULT-001 — one entry per platform drawn on this link.
     *
     * @param  array<int,mixed>  $platforms
     * @return list<array{provider: string, window: string, source: string}>
     */
    private function attributionWindows(ReportShare $share, array $platforms): array
    {
        $providers = [];
        foreach ($platforms as $row) {
            $provider = is_array($row) ? (string) ($row['provider'] ?? '') : '';
            if ($provider !== '') {
                $providers[] = $provider;
            }
        }
        $projectId = (string) (((array) $share->scope)['project_id'] ?? '');
        // The same memoised read every other block of this build uses, so the window costs no statement of its own (LiveReportQueryBudgetTest).
        $project = $projectId === '' ? null : ReportReadMemo::remember('project-find|'.$projectId, fn (): ?Project => Project::withoutGlobalScopes()->find($projectId));

        return app(AttributionWindowPolicy::class)->forReport($project, $providers);
    }

    /**
     * REPORT-BUDGET-PERIOD-SPEND-001 — Owner 2027-01-01: «على الاقل الانفاق يوضح مطابق للفترة نفسها».
     *
     * A limit covers the campaigns running NOW, so its spend is theirs alone: over a year, 402.71 stood under «الإنفاق» for a platform
     * that had spent 44.8K. Every row therefore carries `period_spent`, read from the SAME platform rows the page's own table prints
     * (no second sum, no query), beside the limit's figures, which are unchanged. A platform with no limit and no plan joins with its
     * spend alone, so the cards add up to the report's total; where no platform has either there is still no block.
     *
     * @param  array<int, array<string, mixed>>  $platforms
     * @return list<array<string, mixed>>
     */
    private function budgetRows(MetricsAggregator $engine, Carbon $from, Carbon $to, ?string $currency, array $platforms): array
    {
        $caps = $engine->platformLifetimeCaps($from, $to, Carbon::now(), $currency);
        $capped = array_column($caps, 'provider');
        $planned = array_values(array_filter(
            $engine->budgetPacingByProvider($from, $to, Carbon::now(), oneUnit: 'plan'),
            static fn (array $row): bool => ! in_array((string) ($row['provider'] ?? ''), $capped, true),
        ));
        $rows = array_column([...$caps, ...$planned], null, 'provider');
        if (array_filter($rows, static fn (array $row): bool => (float) ($row['budget'] ?? 0) > 0) === []) {
            return array_values($rows);
        }

        foreach ($platforms as $platform) {
            $provider = (string) ($platform['provider'] ?? '');
            $scope = MoneyScope::of(
                (float) ($platform['spend'] ?? 0),
                (int) ($platform['spend_withheld_rows'] ?? 0),
                (float) ($platform['spend_original'] ?? 0),
                (int) ($platform['money_original_currencies'] ?? 0),
                $platform['money_original_currency'] ?? null,
            );
            $spent = $scope->amount();
            if ($provider === '' || (! isset($rows[$provider]) && ! ($spent > 0))) {
                continue;
            }
            $rows[$provider] ??= [
                'provider' => $provider, 'basis' => 'spend_only', 'budget' => null, 'budget_currency' => null, 'spent' => $spent, 'spent_currency' => $scope->currency($currency),
                'spend_withheld' => false, 'remaining' => null, 'consumed_pct' => null, 'pace' => null, 'projected_spend' => null, 'pacing_basis' => 'no_budget',
            ];
            $rows[$provider]['period_spent'] = $spent === null ? null : round($spent, 2);
            $rows[$provider]['period_spent_currency'] = $scope->currency($currency);
        }

        $rows = array_values($rows);
        usort($rows, static fn (array $a, array $b): int => ($b['period_spent'] ?? 0) <=> ($a['period_spent'] ?? 0));

        return $rows;
    }

    private function platformsWithMovement(MetricsAggregator $engine, Carbon $from, Carbon $to, bool $comparable = true): array
    {
        if (! $comparable) {
            // REPORT-COVERAGE-001 — no per-platform movement between windows that are not alike.
            return array_map(static function (array $row): array {
                $row['movement'] = [];

                return $row;
            }, $engine->byProvider($from, $to));
        }

        $current = $engine->byProvider($from, $to);
        $days = $from->diffInDays($to) + 1;
        $before = array_column(
            $engine->byProvider($from->copy()->subDays($days), $from->copy()->subDay()),
            null,
            'provider',
        );

        return array_map(function (array $row) use ($before): array {
            $provider = (string) ($row['provider'] ?? '');
            $previous = $before[$provider] ?? null;

            $row['movement'] = $previous === null ? [] : $this->deltas($row, $previous);

            return $row;
        }, $current);
    }

    /**
     * Whether `totals` and `previous` may be compared, and — when they may not — which window stopped
     * short, who stopped, and through which date (REPORT-COVERAGE-001).
     *
     * Read from the coverage blocks the two totals already carry. The client boundary has blanked
     * their `reasons` by the time this runs; the contributor lists and `reported_through` survive it,
     * which is exactly the part a client may be told.
     *
     * @param  array<string, mixed>  $totals
     * @param  array<string, mixed>  $previous
     * @return array{comparable: bool, window: string|null, contributors: list<string>, through: string|null}
     */
    private function comparison(array $totals, array $previous): array
    {
        $state = static fn (array $t): string => (string) ($t['coverage']['state'] ?? 'complete');
        $partial = $state($totals) === 'partial' ? 'current' : ($state($previous) === 'partial' ? 'previous' : null);
        if ($partial === null) {
            return ['comparable' => true, 'window' => null, 'contributors' => [], 'through' => null];
        }
        $block = $partial === 'current' ? ($totals['coverage'] ?? []) : ($previous['coverage'] ?? []);
        $contributors = array_values((array) ($block['excluded_contributors'] ?? []));
        $dates = array_values(array_unique(array_filter(array_map(
            static fn (string $c): ?string => $block['reported_through'][$c] ?? null,
            (array) ($block['partial_contributors'] ?? []),
        ))));

        return [
            'comparable' => false,
            'window' => $partial,
            'contributors' => $contributors,
            'through' => count($dates) === 1 ? $dates[0] : null,
        ];
    }

    /**
     * Change per metric as a RATIO — 0.26 for +26% — or null where there was nothing to compare against.
     *
     * A ratio, not a percentage, because that is what every other surface in this product emits
     * (`ReportGenerator` line for line) and what the shared `TrendPill` formats. Returning 26.2 here
     * rendered «2620%» on the client's page: a real figure, multiplied by a hundred, sitting next to a
     * correct spend total — the kind of wrong that looks like a spectacular month rather than a bug.
     * Caught by opening the page, not by a test, which is why the sweep at the end of this feature
     * reads the rendered numbers rather than the payload.
     *
     * Null rather than 100%: growth from zero is not a percentage, and rendering one invites a client to
     * read «+100%» as a real doubling of a real number.
     *
     * @return array<string, float|null>
     */
    private function deltas(array $current, array $previous): array
    {
        $out = [];
        foreach ($current as $key => $value) {
            $before = (float) ($previous[$key] ?? 0);
            $out[$key] = $before > 0.0 ? round(((float) $value - $before) / abs($before), 4) : null;
        }

        return $out;
    }

    /**
     * Per-platform data age and connection state — the honest half of the word «live».
     *
     * `data_freshness_at` is when the SOURCE said its figures were current, which is the number a client
     * should judge the report by. The sync run's `finished_at` is when we last asked. Both are reported,
     * because «we asked ten minutes ago and Meta's latest figures are from this morning» is a different
     * situation from «we have not asked since Friday», and only one of them is our problem to fix.
     *
     * @param  list<string>  $providers
     * @return list<array<string, mixed>>
     */
    /**
     * The store funnel for this link's project, or null when there is no store to build one from.
     *
     * A share that hides revenue hides it HERE too. The funnel is a second place a figure could reach
     * a client, and a hide flag that covered the KPI cards and not this would leak the exact number the
     * operator chose to withhold — which is worse than never having offered the flag.
     *
     * @return array<string,mixed>|null
     */
    /**
     * GA4-INTEGRATION-001 — the measured site, with the same withholding rules as every other figure.
     *
     * `hide_revenue` empties the money here too. A link that hides the campaigns' revenue and then
     * prints the site's would be a hole in the same decision: the operator hid revenue from this
     * reader, and GA4's is still revenue.
     *
     * `hide_spend` does NOT touch it, and that is deliberate rather than an omission — nothing here
     * is spend-derived, so there is no figure a reader could divide back to the one the operator hid.
     */
    private function siteMeasurement(ReportShare $share, string $projectId, Carbon $from, Carbon $to): ?array
    {
        $measured = app(SiteMeasurementService::class)->build((string) $share->tenant_id, $projectId, $from, $to);

        if ($measured === null) {
            return null;
        }

        if ($share->hide_revenue) {
            $measured['totals']['revenue'] = null;
            $measured['currency'] = null;
            $measured['series'] = array_map(static function (array $row): array {
                $row['revenue'] = null;

                return $row;
            }, $measured['series']);

            /*
             * Named as withheld rather than left to look unmeasured.
             *
             * `absent` means «this property does not measure it»; a hidden figure is a different
             * fact, and merging the two would tell a reader the client's site has no ecommerce.
             */
            $measured['withheld'] = ['revenue'];
        }

        return $measured;
    }

    /**
     * GA4-REPORT-SECTIONS-001 — the four GA4 parts of a link, or nulls.
     *
     * Nothing is read for a link whose ceiling names nothing (it vouches for no source of the project), nor when the
     * operator hid all four. `hide_revenue` empties GA4's money as it empties the campaigns', and a client-facing
     * report never receives the campaigns table.
     *
     * @param  array{project_id: string, campaign_ids: list<string>}  $scope
     * @param  array<int, mixed>  $platforms
     * @return array<string, array<string, mixed>|null>
     */
    private function ga4Sections(ReportShare $share, array $scope, Carbon $from, Carbon $to, array $platforms, ?string $currency): array
    {
        $none = array_fill_keys(Ga4ReportSections::KEYS, null);
        if ($this->namesNothing($share, $scope)) {
            return $none;
        }
        $report = ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id));
        $surfaces = app(ReportSectionSurfaces::class);
        if ($report === null || array_filter(Ga4ReportSections::KEYS, static fn (string $key): bool => $surfaces->operatorAllows($key, $report, $share)) === []) {
            return $none;
        }

        return app(Ga4ReportSections::class)->build(
            (string) $share->tenant_id, $scope['project_id'], $from, $to,
            array_values(array_filter($platforms, 'is_array')), $currency,
            (bool) $share->hide_revenue, (string) ($report->audience ?? 'client') !== 'internal',
            ! $this->namesCampaigns($share), $this->ga4PlatformCeiling($share),
            // The link can only narrow what the report shows: its own list joins the report's.
            [...$report->sectionSettings()->ga4Hidden(), ...Ga4Visibility::normalise(((array) ($share->settings ?? []))['ga4_hidden'] ?? null)],
        );
    }

    /**
     * AUDIENCE-001 — the audience parts of a link, or nulls. The operator's switches (report AND link) decide
     * each part; a client-facing report never carries money or campaign / ad-set names; a link narrower than
     * its project by campaign carries none (see AudienceReportSections).
     *
     * @param  array{project_id: string, campaign_ids: list<string>}  $scope
     * @return array<string, array<string, mixed>|null>
     */
    private function audienceSections(ReportShare $share, array $scope, Carbon $from, Carbon $to): array
    {
        $none = array_fill_keys(AudienceReportSections::KEYS, null);
        if ($this->namesNothing($share, $scope)) {
            return $none;
        }
        $report = ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id));
        if ($report === null) {
            return $none;
        }
        $surfaces = app(ReportSectionSurfaces::class);
        $linkScope = (array) ($share->scope ?? []);
        // The report's own scope can be narrower than its link: the two are intersected, never unioned.
        $reportScope = ReportScope::fromReport($report->scope, (string) $report->project_id);
        $providers = $this->ga4PlatformCeiling($share);
        if ($reportScope->providers !== []) {
            $providers = array_values(array_intersect($providers ?? $reportScope->providers, $reportScope->providers));
        }
        $accounts = array_values(array_filter((array) ($linkScope['account_ids'] ?? []), 'is_string'));
        if ($reportScope->accountIds !== []) {
            $accounts = array_values(array_intersect($accounts, $reportScope->accountIds));
        }
        // Axes the audience rows cannot follow: withheld, never widened.
        $cannotFollow = array_filter(array_intersect_key($linkScope, array_flip(['objectives', 'paths', 'destinations', 'creative_ids', 'ad_set_ids', 'ad_ids']))) !== []
            || ($reportScope->objectiveFilter && $reportScope->objectives !== []) || $reportScope->paths !== [] || $reportScope->destinations !== []
            || $reportScope->creativeIds !== [] || $reportScope->adSetIds !== [] || $reportScope->adIds !== [];
        /*
         * The campaign ceiling is the one the link NAMES. A link over accounts follows its accounts (LIVE-LINK-BEFORE-CAMPAIGNS-001):
         * the account ceiling above already bounds it, and its resolved list (campaigns that have figures) would wrongly drop an ad set
         * whose campaign is not linked yet. The report's own list narrows either.
         */
        $named = array_values(array_filter((array) ($linkScope['campaign_ids'] ?? []), 'is_string'));
        $campaigns = $named === [] ? null : $named;
        if ($reportScope->campaignIds !== []) {
            $campaigns = array_values(array_intersect($campaigns ?? $reportScope->campaignIds, $reportScope->campaignIds));
        }

        return app(AudienceReportSections::class)->build(
            (string) $share->tenant_id, $scope['project_id'], $from, $to,
            (string) ($report->audience ?? 'client') !== 'internal',
            static fn (string $key): bool => $surfaces->operatorAllows($key, $report, $share),
            $providers,
            $cannotFollow,
            $accounts,
            (bool) $share->hide_spend,
            $campaigns,
        );
    }

    /** GA4-ATTRIBUTION-MATCH-001 — a link that names specific campaigns is deliberately narrow: GA4's store-wide readings are not its to carry. */
    private function namesCampaigns(ReportShare $share): bool
    {
        return (array) (((array) ($share->scope ?? []))['campaign_ids'] ?? []) !== [];
    }

    /**
     * GA4-ATTRIBUTION-MATCH-001 — the platforms a link names, for the attribution part; null when the link names none.
     *
     * @return list<string>|null
     */
    private function ga4PlatformCeiling(ReportShare $share): ?array
    {
        $providers = array_values(array_filter((array) (((array) ($share->scope ?? []))['providers'] ?? []), 'is_string'));

        return $providers === [] ? null : array_map(static fn (string $p): string => AdPlatforms::canonical($p), $providers);
    }

    /** STORE-ANALYTICS-DEPTH-001 §3.1 — only for a report whose operator switched the category on; nothing is read otherwise. */
    private function storeAnalytics(ReportShare $share, string $projectId, Carbon $from, Carbon $to): ?array
    {
        $report = ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id));
        if ($report === null || ! app(ReportSectionSurfaces::class)->operatorAllows('store_analytics', $report, $share)) {
            return null;
        }

        return app(StoreAnalyticsSection::class)->build((string) $share->tenant_id, $projectId, $from, $to, (bool) $share->hide_revenue, ! $share->narrowerThanItsProject());
    }

    /**
     * STORE-REPORT-SECTIONS-001 — the store's attribution match, customers and order match grades; each read only when the operator
     * (report, then link) lets its section be shown, over the whole shop only (a link narrower than its project describes less than the shop).
     *
     * @return array<string, array<string, mixed>>
     */
    private function storeIntelligence(ReportShare $share, string $projectId, Carbon $from, Carbon $to): array
    {
        if ($share->narrowerThanItsProject()) {
            return [];
        }
        $report = ReportReadMemo::remember('report-find|'.$share->report_id, fn (): ?Report => Report::withoutGlobalScopes()->find($share->report_id));
        if ($report === null) {
            return [];
        }
        $surfaces = app(ReportSectionSurfaces::class);
        $wanted = array_values(array_filter(StoreIntelligenceSections::KEYS, static fn (string $key): bool => $surfaces->operatorAllows($key, $report, $share)));

        return $wanted === [] ? [] : app(StoreIntelligenceSections::class)->build((string) $share->tenant_id, $projectId, $from, $to, (bool) $share->hide_revenue, $wanted);
    }

    /** @param array{project_id: string, campaign_ids: list<string>} $scope */
    private function storeFunnel(ReportShare $share, array $scope, Carbon $from, Carbon $to): ?array
    {
        // REPORT-FILTERS-FUNCTIONAL-001 — a link whose ceiling names nothing shows no store either: nobody chose the whole project.
        if ($this->namesNothing($share, $scope)) {
            return null;
        }

        // SECURITY CLUSTER 5 — the ad side (spend, ROAS, per-platform spend) is the LINK'S accounts and campaigns, not the whole project's.
        $funnel = app(StoreFunnelService::class)->build((string) $share->tenant_id, $scope['project_id'], $from, $to, [
            'account_ids' => array_values(array_filter((array) ($share->scope['account_ids'] ?? []))),
            'campaign_ids' => $scope['campaign_ids'],
        ]);

        if (($funnel['coverage']['stores'] ?? 0) === 0) {
            return null;
        }

        if ($share->hide_revenue) {
            $funnel['totals']['revenue'] = null;
            $funnel['totals']['gross_revenue'] = null;
            $funnel['totals']['attributed_revenue'] = null;
            $funnel['derived']['roas'] = null;
            $funnel['derived']['attributed_roas'] = null;
            $funnel['derived']['aov'] = null;
            $funnel['comparisons']['products'] = [];
            $funnel['stages'] = array_map(static function (array $stage): array {
                if ($stage['key'] === 'revenue') {
                    $stage['value'] = null;
                }

                return $stage;
            }, $funnel['stages']);
        }

        if ($share->hide_spend) {
            $funnel['totals']['spend'] = null;
            $funnel['derived']['cpa'] = null;
            $funnel['derived']['cac'] = null;
            // ROAS and attributed ROAS are spend-derived; leaving them would let a reader divide back
            // to the figure the operator hid.
            $funnel['derived']['roas'] = null;
            $funnel['derived']['attributed_roas'] = null;
            $funnel['comparisons']['platforms'] = [];
        }

        return $funnel;
    }

    /**
     * Built by {@see DataFreshnessService} (UNIFIED-001) rather than queried here.
     *
     * The rows this method used to assemble described the ad platforms only, which was defensible while
     * a report held nothing but ad figures. It now carries the store funnel — orders, revenue, AOV,
     * ROAS — so a footer that vouched for the link's freshness while never once looking at the shop was
     * making a promise about numbers it had not checked. Every source behind the link is listed, and the
     * verdict on each is the same verdict the operator sees on their own dashboard.
     *
     * `state` keeps its previous vocabulary for a synced platform (`synced`), so a client page written
     * against the old payload keeps working; the finer verdicts (`stale`, `failed`) arrive as
     * `detailed_state` alongside.
     *
     * @param  list<string>  $providers
     * @return list<array<string, mixed>>
     */
    private function freshness(string $tenantId, string $projectId, array $providers, ?array $accountIds = null): array
    {
        /*
         * An empty ceiling means NOTHING, never everything — the same rule {@see ceiling()} states.
         *
         * Passing `null` through to the service here would have meant «no provider filter», so a link
         * whose scope named no platform would have listed every platform the tenant runs. That is not
         * a figure, but it is still a disclosure: which platforms an agency buys on is something a
         * client is not automatically entitled to know, and this is the one surface with no session
         * behind it.
         */
        if ($projectId === '' || $providers === []) {
            return [];
        }

        // WEBSITE-TAB-001 — a measurement source is never «a platform these figures do not include».
        $sources = array_values(array_filter(
            app(DataFreshnessService::class)->sources($tenantId, [$projectId], $providers),
            static fn (array $source): bool => ! self::isMeasurement((string) $source['provider']),
        ));

        /*
         * CLIENT-DIAGNOSTIC-SEPARATION-001 — the payload carries what a CLIENT can act on.
         *
         * This block used to send `data_as_of`, `last_checked_at` and `detailed_state` for every
         * platform, and the page printed them: «ميتا: 18 أغسطس 23:59» beside «بانتظار بيانات
         * الاعتماد». Those are facts about our plumbing. A client cannot act on the timestamp, cannot
         * ask anyone to move it, and «credentials» is a word from our side of the wall.
         *
         * **Removed from the payload, not hidden in the view.** A shared link has no session behind
         * it, and its JSON is one keystroke away in any browser — a diagnostic that is merely
         * unrendered is still disclosed, and the requirement says so in as many words.
         *
         * What SURVIVES is the one fact that is theirs: a platform is not in these figures. A total
         * that silently omits a platform is worse than any diagnostic, so the flag stays and the
         * clock goes. `name` stays too — the page needs something to call the platform other than a
         * database key.
         */
        /*
         * REPORT-FRESHNESS-STAMP-001 — the one fact a client CAN act on and was missing: when the platform's figures were last
         * CONFIRMED by a finished sync. Completion time only, scoped like `ContributorCoverage::latestRuns`, one grouped read.
         * No account name or id: the stamp is per platform. Sources that are not ad platforms carry `data_status: null`.
         */
        $stamps = app(ReportDataFreshness::class)->forProviders($tenantId, $projectId, $providers, $accountIds);
        $noStamp = ['last_success_at' => null, 'last_attempt_at' => null, 'last_attempt_status' => 'none', 'age_minutes' => null, 'data_status' => null];

        $unknown = array_replace($noStamp, ['data_status' => 'unknown']);

        return array_values(array_map(static fn (array $source): array => [
            'kind' => $source['kind'],
            'provider' => $source['provider'],
            'name' => $source['name'],
            'state' => $source['state'] === 'awaiting_credentials' ? 'awaiting_credentials' : 'synced',
        ] + ($source['kind'] === 'ad_platform' ? ($stamps[$source['provider']] ?? $unknown) : $noStamp), $sources));
    }

    /** @param  list<string>  $providers */
    private static function withoutMeasurement(array $providers): array
    {
        return array_values(array_filter($providers, static fn (string $p): bool => ! self::isMeasurement($p)));
    }

    private static function isMeasurement(string $provider): bool
    {
        return ProviderCatalogue::has($provider) && ProviderCatalogue::get($provider)->kind === ProviderKind::Measurement;
    }

    private function iso(mixed $value): ?string
    {
        return $value === null ? null : Carbon::parse((string) $value)->toIso8601String();
    }
}
