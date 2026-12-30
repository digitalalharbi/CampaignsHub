<?php

declare(strict_types=1);

namespace App\Domains\Reports\Services;

use App\Domains\Campaigns\Enums\LeadDestination;
use App\Domains\Campaigns\Services\CampaignDestinations;
use App\Domains\Delivery\Services\PackNotes;
use App\Domains\Disclaimers\Services\DisclaimerResolver;
use App\Domains\Funding\Support\FundingMoney;
use App\Domains\Integrations\Catalogue\ProviderDisplayName;
use App\Domains\Metrics\Services\ContentFormatComparison;
use App\Domains\Metrics\Services\DataFreshnessService;
use App\Domains\Metrics\Services\MetricsAggregator;
use App\Domains\Metrics\Settings\AttributionWindowPolicy;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Analytics\ObjectiveAnalyticsInput;
use App\Domains\Reports\Analytics\ObjectiveAnalyticsSection;
use App\Domains\Reports\Measurement\AudienceReportSections;
use App\Domains\Reports\Measurement\Ga4ReportSections;
use App\Domains\Reports\Measurement\StoreAnalyticsSection;
use App\Domains\Reports\Measurement\StoreIntelligenceSections;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportAnnotation;
use App\Domains\Reports\Sections\BusinessStreams;
use App\Domains\Reports\Sections\ReportSectionRegistry;
use App\Domains\Reports\Sections\ReportSectionSurfaces;
use App\Domains\Reports\Services\Attention\AttentionAudience;
use App\Domains\Reports\Services\Attention\ObjectivePerformanceFigures;
use App\Domains\Reports\Services\Attention\ReportAttention;
use App\Domains\Reports\Support\AccountCampaignCeiling;
use App\Domains\Reports\Support\ReportComposition;
use App\Domains\Reports\Support\ReportObjectives;
use App\Domains\Reports\Support\ReportPeriod;
use App\Domains\Reports\Support\ReportScope;
use App\Domains\Reports\Support\ResultEvents;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Snapshots a report's data from the SAME metrics aggregation the dashboard/analytics use, so a
 * completed report is reproducible and exportable without recomputing. Writes the snapshot + KPIs +
 * a short auto-generated executive summary into report.data.
 */
final class ReportGenerator
{
    /**
     * The aggregation contract this generator writes under.
     *
     * Bump when a change alters FIGURES rather than presentation, so a reader can be told that an
     * older snapshot and today's Analytics were computed under different rules.
     */
    public const DATA_VERSION = 2;

    public function __construct(
        private readonly MetricsAggregator $agg,
        private readonly ReportTemplateEngine $template,
        private readonly CreativeRankingService $ranking,
        private readonly DisclaimerResolver $disclaimers,
        private readonly ReportObservations $observations,
        private readonly DataFreshnessService $freshness,
        private readonly ReportStructure $structure,
        private readonly ReportAds $reportAds,
        private readonly ReportLinks $reportLinks,
        private readonly ReportAttention $attention,
    ) {}

    public function generate(Report $report): array
    {
        try {
            return $this->snapshot($report);
        } finally {
            // SECURITY CLUSTER 5 — a failed generation must not leave its project behind in the worker (ProjectContext is a singleton).
            app(ProjectContext::class)->forget();
        }
    }

    /**
     * REPORT-MULTI-OBJECTIVE-001 — the objectives a report is measured against: the operator's list, else its one objective.
     *
     * @return list<string>
     */
    private function objectivesOf(Report $report, string $objective): array
    {
        $chosen = ReportObjectives::of($report);

        return $chosen !== [] ? $chosen : ($objective === ReportObjectives::MIXED ? [] : [$objective]);
    }

    /** @return list<string> */
    private function objectiveKpis(Report $report, string $objective, ?string $destination): array
    {
        $objectives = $this->objectivesOf($report, $objective);

        return count($objectives) >= 2
            ? $this->template->metricSetForMany($objectives, $destination)
            : $this->template->metricSet($objective, $destination);
    }

    /** @return array<string, mixed> */
    private function snapshot(Report $report): array
    {
        app(TenantContext::class)->setTenantId((string) $report->tenant_id);
        app(ProjectContext::class)->setProjectId((string) $report->project_id);

        $to = $report->period_end ? Carbon::parse($report->period_end) : Carbon::today();
        $from = $report->period_start ? Carbon::parse($report->period_start) : $to->copy()->subDays(29);

        /*
         * The report's own scope (§14.5), applied ONCE to the engine every figure below comes from.
         *
         * Applying it here rather than per section is what makes «excluded means excluded» true: the
         * KPIs, the platform table, the campaign ranking, the timeseries, the funnel and the budget
         * pacing all read the same bounded engine, so a campaign taken out of the scope leaves every
         * card, chart and table at once. A scope honoured by four of those seven and forgotten by
         * three would be worse than none, because the totals would no longer equal their own parts.
         *
         * An unbounded scope returns the singleton unchanged, so a report that names no scope behaves
         * exactly as it did before this existed.
         */
        $scope = ReportScope::fromReport($report->scope, (string) $report->project_id);
        // Historical reports stored the objective choice inside the scope. It is the report's measurement template, never a data bound:
        // moved to the report, the stored scope loses it, and an explicit «filter campaigns by objective» (flagged) is left exactly as chosen.
        if (($template = $scope->objectiveTemplate()) !== null) {
            /*
             * REPORT-MULTI-OBJECTIVE-001 — and EVERY objective it names, not the first. «زيارات + مبيعات» used to be folded into whichever
             * template matched first; several are stored as the mixed lens plus the list (see ReportObjectives). One stays exactly as before.
             */
            $chosen = ReportObjectives::toStore(ReportObjectiveLens::templatesOf($scope->objectives));
            $many = $report->campaign_objective ? [] : $chosen['objectives'];
            $report->forceFill([
                'campaign_objective' => $report->campaign_objective ?: ($chosen['campaign_objective'] ?? $template),
                'scope' => ($scope->toArray() ?: null),
            ] + ($many === [] ? [] : ['config' => [...(array) ($report->config ?? []), ReportObjectives::CONFIG_KEY => $many]]))->saveQuietly();
        }
        $agg = $scope->applyTo($this->agg);

        // A scope may narrow the window, never widen it past the period the report was created for.
        if ($scope->from !== null && Carbon::parse($scope->from)->greaterThan($from)) {
            $from = Carbon::parse($scope->from);
        }
        if ($scope->to !== null && Carbon::parse($scope->to)->lessThan($to)) {
            $to = Carbon::parse($scope->to);
        }

        /*
         * MONEY-USD-002 — the unit is read from the rows, not taken on trust from the stamp.
         *
         * `$report->currency` is a column written when the report was CREATED, before any row was
         * read, and it was threaded through every money formatter below — the KPIs, the leaders, the
         * platform notes, the findings, the recommendations and the executive summary prose. So one
         * wrong stamp mislabels the whole document, and on a client link that is real money wearing
         * the wrong unit.
         *
         * It is not a hypothetical. `ReportingCurrency::DEFAULT` is USD, every new report is stamped
         * with it, and rows already normalised with `project_currency = SAR` are deliberately NOT
         * re-normalised yet — `metrics:renormalise-currency` is still pending — so a project holding
         * legacy rows is exactly where the stamp and the figures disagree.
         *
         * THE ROWS WIN, and that is a decision rather than a cleanup: the stamp is metadata, the rows
         * are the money. Labelling figures with what they actually are does not alter what a snapshot
         * is — the FIGURES are still frozen here at generation, which is the property a snapshot
         * exists for. What stops is the unit being a claim nobody checked.
         *
         * More than one basis means no single unit is true, and the report states NONE rather than
         * choosing one for the reader — the same refusal `readMoney` makes on a mixed scope. With no
         * rows at all nothing contradicts the stamp, so it stands.
         */
        $basis = $agg->currencyBasis($from, $to);
        $currency = $basis['bases'] === 0 ? $report->currency : $basis['currency'];

        $totals = $agg->totals($from, $to);
        // REPORT-PERIOD-001 — the comparison window is the KIND's: the previous day / ISO week / calendar month,
        // or the same length before for a custom range. One rule, shared with the live link.
        $periodKind = ((array) ($report->config ?? []))['period_kind'] ?? null;
        $window = ReportPeriod::resolve(is_string($periodKind) ? $periodKind : null, $from, $to);
        $prevFrom = $window['previous_from'];
        $prevTo = $window['previous_to'];
        $previous = $agg->totals($prevFrom, $prevTo);
        /*
         * REPORT-SNAPSHOT-COMPARABILITY-001 — two windows compare only when both are whole.
         *
         * The snapshot carried a delta on every KPI against the previous window and read neither
         * window's `coverage`: a platform that had reported through the 27th of a window ending on
         * the 10th froze «+18 %» into a document a client keeps. The same rule as the live page
         * (`LiveReportService::comparison()`): where either window is partial every delta is null and
         * `comparison` names which window stopped short, who stopped and through which date — the
         * date, never the operator's reason, which the client boundary blanks downstream.
         */
        $comparison = self::comparison($totals, $previous);
        $delta = [];
        foreach ($totals as $k => $v) {
            $p = $previous[$k] ?? null;
            $delta[$k] = $comparison['comparable'] && is_numeric($v) && is_numeric($p) && $p != 0 ? round(((float) $v - (float) $p) / abs((float) $p), 4) : null;
        }

        $platforms = $agg->byProvider($from, $to);
        $campaigns = $agg->byCampaign($from, $to);

        /*
         * What this report is FOR, and therefore what it may claim (§14.6).
         *
         * An operator's own choice outranks the inference — they know something the data does not —
         * but nothing else does, and the inference now reads the campaigns' declared objectives
         * rather than guessing backwards from their outcomes. See {@see ReportObjectiveLens}.
         */
        $lens = $report->campaign_objective
            ? new ReportObjectiveLens($report->campaign_objective)
            // The scope's objective choice is the measurement TEMPLATE (REPORT-OBJECTIVE-TEMPLATE-001), not a filter on the data.
            : (ReportObjectiveLens::fromScopeObjectives($scope->objectives) ?? ReportObjectiveLens::infer($campaigns));
        $objective = $lens->value();
        $providerList = array_values(array_map(fn ($p) => $p['provider'], $platforms));

        /*
         * LEAD-DESTINATION-001 — where a lead report's results happen.
         *
         * Read from the ad sets of the campaigns that spent in this window, and stated only when
         * they all agree. A messaging destination changes what the figures ARE: `leads` is the
         * platform-attributed messaging result and `cpl` its cost, and the report says so rather
         * than printing «leads» for a WhatsApp buy.
         */
        $destinationIds = array_values(array_filter(array_map(
            static fn ($c): string => (string) ($c['campaign_id'] ?? ''),
            $campaigns,
        )));
        $destinations = app(CampaignDestinations::class)->for($destinationIds);
        $distinct = array_unique(array_map(static fn (LeadDestination $d): string => $d->value, $destinations));
        $leadDestination = $objective === 'leads' && count($distinct) === 1 ? LeadDestination::from(reset($distinct)) : null;

        // Initialise the slide layout once (from the objective + connected platforms) if not authored yet.
        $config = $report->config;
        if (empty($config['slides'])) {
            /*
             * REPORT-DEPTH-001 — the report's own FORM decides its shape.
             *
             * `form` has been a column since reports shipped, validated as `executive_summary` or
             * `detailed`, with a comment at the call site explaining that it «defaults to the FULL
             * report, never the summary». Nothing read it. Every report was generated as the full
             * deck whatever it had been created as, and the two words meant nothing to the renderer.
             *
             * So this is not a new axis: it is the one the product already records, finally
             * consulted. Adding a second `config['depth']` beside it — which is what I wrote first —
             * would have been the duplicate taxonomy this product has spent several units removing.
             */
            /*
             * REPORT-DUPLICATE-001 — the layout is ADDED to what the report was saved with, not written over it.
             *
             * This assigned the default layout as the whole config, so the first generation of a report dropped everything
             * it had been created with: the identity choice, the typed names, the chosen columns, the period mode and the name
             * switches. A copy published from the editor is generated for the first time like any new report, and it lost
             * the «generic names» it carried from its original — it came out more open than the report it was copied from.
             * The layout's own keys still win; every other key stays as saved.
             */
            $config = $this->template->defaultConfig($objective, $providerList, (string) $report->form) + (array) $config;
            /*
             * REPORT-MULTI-OBJECTIVE-001 — a report nobody chose an objective for stays the inferred lens. A mixed estate is NOT turned
             * into the union of its campaigns' presets here: that would put a ROAS over traffic spend on a report the operator never
             * asked to judge on sales (ReportObjectiveLayoutTest). Several objectives are the operator's choice, made in the editor or
             * the link builder.
             */
            $report->forceFill(['config' => $config, 'campaign_objective' => $objective])->saveQuietly();
        } else {
            /*
             * REPORT-PLATFORM-RECONCILE-001 — the layout is authored once, but the platforms are not.
             *
             * `platform_order` and the per-platform slides were written the FIRST time a report was generated and then kept, so a
             * platform that started reporting afterwards (Google Ads, ChatGPT Ads) had data in the totals and no slide, no place in
             * the order and no row in anything keyed on it: the saved report showed the platforms it had met on day one while the
             * live link, which reads the metrics every time, showed them all. Each generation reconciles the layout with the
             * platforms the data actually holds — the operator's order and hidden slides are kept, the missing ones are added.
             */
            $reconciled = $this->template->reconcilePlatforms((array) $config, $providerList, (string) $report->form);
            if ($reconciled !== $config) {
                $config = $reconciled;
                $report->forceFill(['config' => $config])->saveQuietly();
            }
        }

        $topCreatives = $this->ranking->rank($objective, $campaigns);
        /*
         * REPORT-CREATIVE-TRUTH-001 §A — the ad section, bounded by the SAME scope as every figure.
         *
         * This read `for($objective, $from, $to)` with no filters at all, so the section was the one
         * exception to the rule stated thirty lines above: «a scope honoured by four of those seven
         * and forgotten by three would be worse than none». A report scoped to one campaign printed
         * another campaign's creatives under a heading naming the first — worse than a wrong total,
         * because it shows a client creative work that is not theirs.
         *
         * `resolvedCampaignIds()` rather than `campaignIds`: ad sets and ads carry no metrics of
         * their own in this system and resolve UP to their campaigns, and the creative section has to
         * narrow the same way the campaign figures beside it do, or the two disagree about the scope
         * the reader was promised.
         */
        $links = $this->reportLinks->forWindow((string) $report->project_id, $from, $to);

        /*
         * REPORT-SOURCE-ISOLATION-001 — and bounded by the ACCOUNTS the report's sources name.
         *
         * The Owner's stored report (2026-11-04) was scoped to one ad account; its KPIs, platforms and account rows honoured
         * that, and its ads section listed the creatives of a second account of the same project, because this call passed
         * project, providers and campaigns and never the account axis — with a scope naming accounts and no campaigns,
         * `resolvedCampaignIds()` is null and the section was bounded by the project alone. The live link resolves the
         * account ceiling to campaigns through `AccountCampaignCeiling` and the snapshot never did: one report, two answers.
         *
         * Both bounds travel now: the campaigns the chosen accounts spent on, inside this project, and the account axis
         * itself, which `CreativeRows` applies to the creative's own account and refuses when none can be resolved.
         */
        $ads = $this->reportAds->for($objective, $from, $to, [
            'project_ids' => $scope->projectIds !== [] ? $scope->projectIds : [(string) $report->project_id],
            'providers' => $scope->providers,
            'campaign_ids' => AccountCampaignCeiling::campaigns($scope->resolvedCampaignIds() ?? [], $scope->accountIds, (string) $report->project_id),
            'account_ids' => $scope->accountIds,
            'creative_ids' => $scope->creativeIds,
        ], (string) $report->form);

        /*
         * REPORT-WORST-CREATIVES-001 — a report that only lists winners never says what to stop.
         *
         * Judged by the same objective-aware metric as the leaders, and excluding anything the
         * platform did not measure on that metric: «no ROAS reported» is not «returned nothing», and
         * a client's report is the last place to blur the two.
         */
        $worstCreatives = $this->ranking->worst($objective, $campaigns);

        $data = [
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'currency' => $currency,
            'objective' => $objective,
            'platform_order' => $config['platform_order'] ?? $providerList,
            // The configured set wins; otherwise the objective's preset, narrowed by the destination.
            // REPORT-KPI-CONTRACT-001 — the visible KPI list is an ordered ALLOWLIST: what the operator selected in the scope wins, exactly and in
            // order; else a customised report set; else the objective's default template. The objective never filters data and never overrides a selection.
            'metric_set' => $scope->metrics !== []
                ? $scope->metrics
                : (isset($config['metric_set']) && is_array($config['metric_set']) && ! $this->template->isPreset($config['metric_set'])
                    ? $config['metric_set']
                    : $this->objectiveKpis($report, $objective, $leadDestination?->value)),
            // REPORT-MULTI-OBJECTIVE-001 — the objectives the KPIs above were taken from (one, several, or the campaigns' own when none was chosen).
            'objectives' => $this->objectivesOf($report, $objective),
            'lead_destination' => $leadDestination?->value,
            // RESULT-EVENTS-001 — Results exist only where a result event is configured (project, over-ridden by this report); never inferred.
            'results' => $this->resultsFor($report, $campaigns, $destinations),
            'kpis' => $totals,
            'previous' => $previous,
            'delta' => $delta,
            'comparison' => $comparison,
            /*
             * Which base metrics any platform actually SENT over this window.
             *
             * The pivot coalesces to 0, so `kpis['reach'] === 0` means either «nobody was reached» or
             * «no connected platform reports reach at all» — and a report is the one surface where
             * that difference is read by somebody who cannot ask. Without this map an objective-aware
             * layout would faithfully print «الوصول 0» on a brand report whose platforms simply do
             * not publish the figure.
             */
            'reported' => $agg->reportedKeys($from, $to),
            // Per platform, because «reported» is a fact about a connector: Meta publishes reach and
            // X does not, and the scope-wide map above would let an X page print a reach of zero.
            'reported_by_platform' => $agg->reportedKeysByProvider($from, $to),
            'timeseries' => $agg->timeseries($from, $to),
            'platform_series' => $agg->timeseriesByProvider($from, $to),
            'platforms' => $platforms,
            /*
             * REPORT-ACCOUNT-BREAKDOWN-001 — the provider → ad-account split, built only when this report's
             * own settings carry the section (Detailed by preset, or switched on by the Owner). A summary
             * or standard snapshot never computes it, and the section system removes it when it is off.
             */
            'accounts' => $report->sectionSettings()->enabled(app(ReportSectionRegistry::class)->get('account_breakdown'), (string) ($report->audience ?? 'client'))
                ? $agg->byAccount($from, $to)
                : [],
            'best' => $this->leaders($lens, $platforms, $campaigns, $currency ?? ''),
            /*
             * CLIENT-REPORT-ENTITY-BOUNDARY-001 — empty, and computed all the same.
             *
             * `$campaigns` is still read above, because the findings, the recommendations and the
             * platform rankings are all derived from it. What does not travel is the ROSTER: this is
             * the document a client keeps, and it is about what their money did rather than how the
             * agency arranged it. Emptying the key rather than dropping it keeps every reader — the
             * deck, the PDF, the spreadsheet, an old stored report — working.
             */
            /*
             * REPORT-DETAIL-DEPTH-001 — the roster travels for an INTERNAL report, and only that one.
             *
             * The boundary above is about the document a CLIENT keeps, and it stands: «اسم واختيار
             * الحملة احذفه من التقارير». An internal report is the operator's own copy of their own
             * arrangement, and the owner's depth contract asks it for campaign analysis by name — so
             * the roster is emitted for `internal` and for nothing else.
             *
             * Decided at GENERATION rather than left to the view. `ClientReportView` would empty it
             * anyway, but then a client report's stored payload would be carrying campaign identity
             * that only a filter stands between and a reader, and every path that forgets the filter
             * becomes a leak. Not generating it is the property that cannot be forgotten.
             */
            'campaigns' => ($report->audience ?? 'client') === 'internal' ? $campaigns : [],
            /*
             * CLIENT-REPORT-ENTITY-BOUNDARY-001 — empty while the ranking is CAMPAIGN-level.
             *
             * `creative_level` below has honestly said `campaign` since this key was written: these
             * rows are campaigns, ranked, and the deck drew them under «أفضل الإعلانات». That is a
             * campaign roster wearing the word «ads», and it is the leak the owner actually saw.
             *
             * The real ad-level section is `ads` — `creative_daily_metrics` per creative, with the
             * media that ran — and a client MAY have that: the picture and its performance, under
             * «المحتوى الأعلى أداءً», with no campaign name or hierarchy attached. So the answer is
             * not to invent a label for the campaign ranking; it is to let the ad section be the ad
             * section, and stop shipping the roster beside it.
             */
            'top_creatives' => [],
            /*
             * REPORT-AD-PREVIEW-001 — the ads themselves, with the picture that ran.
             *
             * `top_creatives` above is a ranking of CAMPAIGNS: `creative_level` has said `campaign`
             * since the snapshot was written, honestly, because ad-level rows did not exist. They do
             * now — `creative_daily_metrics` per creative, and `external_creatives` carrying the
             * media AD-MEDIA-RECOVERY-001 started reading — so a report can end with the work
             * itself rather than a table of names.
             *
             * A client's report is the copy they keep, and the ads are the part they recognise. It
             * sits at the end as an appendix, not as a gallery: every entry carries the objective's
             * own indicators beside the preview, so it reads as evidence rather than decoration.
             */
            /*
             * REPORT-LINK-SECTION-001 — the addresses the money pointed at.
             *
             * A short link is the one artefact of a campaign that LEAVES this product: pasted into
             * an ad, read aloud, sent in a message. A report could describe a month of spend and
             * never mention it, while the clicks were counted the whole time on a page nobody opens
             * while reading a report.
             *
             * The report's own project, not the whole scope: a short link belongs to one project
             * and there is no cross-project link to aggregate.
             */
            'links' => $links['links'],
            'links_recording_since' => $links['recording_since'],
            'links_absent_reason' => $links['absent_reason'],
            'ads' => $ads['ads'],
            'ads_level' => $ads['level'],
            // REPORT-AD-PREVIEW-001 §A — ranked INSIDE each objective, with the metric that ordered it.
            'ads_groups' => $ads['groups'],
            // REPORT-DETAIL-PARITY-001 — the same ads on the platform axis; see ReportAds::groupsByPlatform().
            'ads_platform_groups' => $ads['platform_groups'],
            /*
             * REPORT-CREATIVE-TRUTH-001 §B — what ran, and how much of it this document holds.
             *
             * The roster is every creative the report presents, in spend order and unranked; the two
             * counts are the scope it was taken from and what the bound left out. A full report
             * withholds nothing until an estate passes five hundred creatives, and a five-page
             * summary curates on purpose — which it now says, rather than letting six ads read as
             * the whole account.
             */
            'ads_roster' => $ads['roster'],
            'creatives_in_scope' => $ads['creatives_in_scope'],
            /*
             * CONTENT-MEASURED-FIRST-001 §B — how many of the scope the period holds no figure for.
             *
             * Travels beside `creatives_in_scope` so the section can say «65 ran, 7 of them with no
             * figures in this period» rather than quietly listing 58 under a heading that claims 65.
             */
            'creatives_unmeasured' => $ads['creatives_unmeasured'],
            'creatives_withheld' => $ads['creatives_withheld'],
            'ads_absent_reason' => $ads['reason'],
            /*
             * FUNNEL-ANALYTICAL-PATTERN-001 — the ads section, read back in the funnel's own shape.
             *
             * The ranked grid is the SIGNAL and nothing else; this is the range it implies, what it
             * is measured on, why the distance exists, the figures it rests on, and the one action
             * the evidence supports — comparing the two ends. Derived from the SAME ranked lists, so
             * the reading and the grid cannot disagree about which ad is ahead.
             */
            'ads_reading' => (new AdsExplanation)->explain($ads['ads'], $ads['worst'], $objective),
            'worst_creatives' => [],
            'creative_level' => 'campaign', // ad-level arrives once connectors provide it
            'platform_notes' => $this->platformNotes($lens, $platforms, $currency ?? ''),
            /*
             * `funnel` stays the stage LIST, and the spend it is derived from rides beside it.
             *
             * `MetricsAggregator::funnel()` began returning `['stages' => …, 'spend' => …]` when the
             * funnel was made to state its own spend (UNIFIED-002), and storing that whole array here
             * would have silently emptied the funnel slide of every report: `InteractiveReport` maps
             * over `data.funnel`, and an object is not an array. Unpacked at the call site rather
             * than reverted, because the spend is exactly what made the funnel reconcilable with the
             * dashboard.
             */
            'funnel' => ($adFunnel = $agg->funnel($from, $to))['stages'],
            'funnel_spend' => $adFunnel['spend'],
            // Per PLATFORM, not per campaign — CLIENT-REPORT-ENTITY-BOUNDARY-001. The block answers
            // «is anything about to run out?», which survives the fold; the campaign plan does not.
            'budget' => $agg->budgetPacingByProvider($from, $to, Carbon::today(), oneUnit: 'spend'),
            /*
             * Spend and results split by marketing path, with Direct and Blended apart
             * (REPORT-OBJECTIVE-001/003).
             *
             * `kpis` above is the whole scope rolled together, and its `cpa` is therefore a BLENDED
             * cost per order: it divides every campaign's spend by the orders the sales campaigns
             * produced. That is the right number for «what did this programme cost me» and the wrong
             * one for «what does an order cost», and until this key existed a report had no way to
             * say which one it was showing.
             *
             * Built from the same `daily_metrics` the rest of the snapshot comes from — not a second
             * source — so the report's Direct CPA and the dashboard's agree by construction.
             */
            'objective_performance' => ClientEntityBoundary::objectivePerformance($scope->objectivePerformance()->build($from, $to)),
            /*
             * The same split for the PREVIOUS window — §14.7's comparison, done honestly.
             *
             * Without it the comparison table put this period's DIRECT cost per order beside last
             * period's BLENDED one, because `previous` only ever held the rolled-up totals. Two
             * different scopes under one heading is the exact confusion `objective_performance`
             * exists to prevent, and a client reading «75 vs 87» would have seen an improvement that
             * is partly an artefact of which campaigns each figure counted.
             */
            'objective_performance_previous' => ClientEntityBoundary::objectivePerformance($scope->objectivePerformance()->build($prevFrom, $prevTo)),
            /*
             * REPORT-OBJECTIVE-ANALYTICS-001 — KPI blocks per objective family, best/weakest platform
             * and content above a minimum volume, trend and contribution. The live link builds the
             * same section with the same class; the PDF renders this snapshot, so all three agree.
             */
            ObjectiveAnalyticsSection::KEY => (new ObjectiveAnalyticsSection)->build(new ObjectiveAnalyticsInput(
                from: $from,
                to: $to,
                projectIds: $scope->projectIds === [] ? null : $scope->projectIds,
                campaignIds: $scope->resolvedCampaignIds(),
                providers: $scope->providers === [] ? null : $scope->providers,
                accountIds: $scope->accountIds === [] ? null : $scope->accountIds,
                content: array_values($ads['roster']),
            )),
            /*
             * REPORT-SECTION-STREAMS-001 — the operator's business streams, when the report can show
             * them. Frozen with the snapshot like every other figure; changing a stream regenerates.
             */
            'business_streams' => $this->businessStreams($report, $agg, $scope, $from, $to, $totals),
            'business_streams_cover_total' => $report->sectionSettings()->streams() !== []
                && app(BusinessStreams::class)->coversTotal($agg, $report->sectionSettings()->streams(), $from, $to),
            // STORE-REPORT-SECTIONS-001 — the store's match, customers and order grades, frozen with the snapshot; only the parts the operator switched on, and only for a report over the whole shop.
            ...$this->storeIntelligence($report, $scope, $from, $to),
            // STORE-ANALYTICS-DEPTH-001 §3.1 — frozen with the snapshot, and only when the operator switched the category on.
            'store_analytics' => $report->sectionSettings()->enabled(app(ReportSectionRegistry::class)->get('store_analytics'), (string) ($report->audience ?? 'client'))
                ? app(StoreAnalyticsSection::class)->build((string) $report->tenant_id, (string) $report->project_id, $from, $to, false, $scope->accountIds === [] && $scope->resolvedCampaignIds() === [])
                : null,
            /*
             * CONTENT-FORMAT-COMPARISON-001 — «مقارنة أنواع المحتوى», FROZEN with the snapshot and cut for the report's
             * audience before it is stored: a client snapshot never holds the spend it may not show. Read only when the
             * operator left the part on, over the report's own scope.
             */
            ContentFormatComparison::KEY => $this->contentFormatComparison($report, $scope, $from, $to),
            /*
             * GA4-REPORT-SECTIONS-001 — the four GA4 parts, FROZEN with the snapshot: the saved report keeps the figures
             * it was saved with, and the section system removes a part the operator hid. Read against this report's own
             * platform rows; a client-facing report never receives the campaigns table.
             */
            ...$this->ga4Sections($report, $from, $to, $platforms, $currency),
            // AUDIENCE-001 — FROZEN with the snapshot, cut for the report's audience before it is stored.
            ...$this->audienceSections($report, $scope, $from, $to),
            /*
             * REPORT-WEBSITE-TAB-001 — the layout this snapshot was frozen under. A snapshot WITHOUT this stamp was saved before the
             * website tab existed and renders its pages exactly as then (its store-pulse page included); one with it renders the website
             * pages in the tab's order. The stamp is never added to, or removed from, a stored snapshot.
             */
            'website_layout' => 1,
            'summary' => $this->executiveSummary($lens, $totals, $delta, $platforms, $campaigns, $currency ?? ''),
            /*
             * The professional analysis — §14.7.
             *
             * Filled in AFTER `$data` is assembled, because every detector reads the snapshot rather
             * than the database: an observation is a statement about the figures this report is
             * showing, and computing it from a second query is how a note comes to contradict the
             * chart printed above it.
             */
            'observations' => [],
            // Structured two-column content: findings (left) + recommendations (right). Cards, not prose.
            'findings' => array_merge($this->tagAnnotations($this->findings($lens, $totals, $delta, $platforms, $campaigns, $currency ?? ''), 'finding', $report), $this->manualNotes($report, 'finding')),
            'recommendations' => ($recs = array_merge($this->tagAnnotations($this->recommendations($lens, $platforms, $campaigns, $currency ?? ''), 'recommendation', $report), $this->manualNotes($report, 'recommendation'))),
            // Client "Next Steps" — built ONLY from approved recommendations (action/priority/owner/due).
            'next_steps' => $this->nextSteps($recs),
            /*
             * REPORT-RECOMMENDATION-BLOCKS-001 — what needs attention, as figures, per objective family
             * and platform, on the report's own scope. Stored with the operator's view (audience and
             * decision at generation); every client surface re-cuts it against the CURRENT decisions
             * in `ClientReportView`, so approving or hiding an item needs no regeneration.
             */
            'attention' => AttentionAudience::forOperator(
                AttentionAudience::withEvidence(
                    $this->attention->items(new ObjectivePerformanceFigures($scope->objectivePerformance()), $from, $to, (string) ($currency ?? '')),
                    $ads['ads'],
                ),
                $this->attention->decisions((string) $report->tenant_id, (string) $report->id, $from->toDateString(), $to->toDateString()),
            ),
            /*
             * How old these figures are, travelling WITH them (§14.7, §14.10).
             *
             * A report that quotes a month of spend from a source that stopped syncing four days
             * before the period ended is confidently wrong, and a reader has no way to tell. The
             * observations engine reads this too, so «قد تكون بعض المؤشرات غير مكتملة» is a
             * conclusion drawn from the sync state rather than a disclaimer printed on everything.
             */
            'freshness' => $this->freshnessFor($report, $from, $to),
            'audience' => $report->audience ?? 'client',
            /*
             * REPORT-AD-PREVIEW-001 — a deck does not carry a page whose only content is «no ads».
             *
             * The ads slide is in every template because the section belongs in the closing sequence,
             * and the REASON a report has no ad-level rows belongs in the outline, which carries it.
             * A printed page holding a heading and one sentence is a different thing: the PDF's layout
             * gate calls it empty and refuses the whole export — correctly, because a client's document
             * should not have a blank page in it either.
             *
             * So the slide travels when there is something to show, and the absence keeps its home in
             * `ads_absent_reason` and the outline.
             */
            'slides' => $ads['ads'] === []
                ? array_values(array_filter(
                    $config['slides'] ?? [],
                    static fn (array $slide): bool => ($slide['type'] ?? null) !== 'ads',
                ))
                : ($config['slides'] ?? []),
            // Effective disclaimer/methodology copy, snapshotted so a shared report is self-contained
            // and reproducible even if the org later edits its notes.
            'disclaimer' => $this->disclaimers->resolve(
                (string) $report->tenant_id,
                DB::table('projects')->where('id', $report->project_id)->value('client_workspace_id'),
                (string) $report->project_id,
            ),
        ];

        /*
         * REPORT-ANALYTICAL-DEPTH-001 — the argument the document makes, declared once.
         *
         * The snapshot carried every section and no statement about their ORDER or their presence,
         * so each renderer decided both for itself: the interactive report, the PDF and the shared
         * link each held their own list, and a section added for one arrived in the others weeks
         * later or not at all. The order is not decoration — summary → performance → platform →
         * objective → entity → ads → findings is an argument, and a reader who meets the findings
         * before the figures is being asked to trust a conclusion whose evidence has not been shown.
         *
         * `present: false` with a reason, rather than an empty section: a heading over nothing reads
         * as a failure, and «Findings» over an empty box reads as «we looked and found nothing wrong»
         * — which is a claim, not an absence.
         */

        // Canonical-snapshot metadata: every export format renders from this exact data, and the
        // checksum lets the print pipeline verify it rendered the snapshot it was given.
        // Now that every figure is in place, read them back and say what happened (§14.7).
        $data['observations'] = $this->observations->build($lens, $data);

        /*
         * REPORT-ANALYTICAL-DEPTH-001 — the report's own structure, derived from what it holds.
         *
         * After the figures, deliberately: a contents page decided before the data is read is a
         * promise the report may not keep — an objective breakdown over one objective, a findings
         * heading over an empty state. `ReportStructure` reads the assembled snapshot, so a section
         * is present because its evidence is, and an absent one carries the reason it is absent.
         */
        $data['outline'] = $this->structure->sections($data);

        /*
         * REPORTS-RECONCILIATION-001 — which CONTRACT a snapshot's figures were computed under.
         *
         * A report is a snapshot: its `kpis` are frozen at generation. That is correct — a link sent
         * to a client must keep showing the report that was sent. But the aggregation beneath it has
         * since changed twice in ways that alter figures rather than presentation:
         *
         *   v2 — CREATIVE-MONEY-TRUTH / FX-001: an unconvertible figure is WITHHELD with its
         *        original, where it used to be coalesced to 0. A v1 snapshot can hold «0» where the
         *        platform reported real money.
         *   v2 — DEMO-LIVE-AGGREGATION-ISOLATION-001: demo rows no longer enter an operational
         *        total. A v1 snapshot of a mixed project can hold seeded spend inside a real figure.
         *
         * So a v1 snapshot beside today's Analytics is not «stale by a few hours» — the two were
         * computed under different rules and CANNOT reconcile. Recording the version is what lets a
         * reader be told that, instead of quietly comparing two incomparable numbers.
         *
         * Bumped rather than backfilled: nobody can know what an old snapshot would have said under
         * the current rules without regenerating it, and inventing that is the opposite of the point.
         */
        $data['data_version'] = self::DATA_VERSION;
        $data['tenant_id'] = (string) $report->tenant_id;
        $data['project_id'] = (string) $report->project_id;
        // Which report these figures are, so a served client copy reads THIS report's attention decisions.
        $data['report_id'] = (string) $report->id;
        $data['timezone'] = $report->timezone;
        $data['attribution_window'] = $report->attribution_window;
        // ATTRIBUTION-WINDOW-DEFAULT-001 — a saved report states each platform's window exactly as a live link does.
        $data['attribution_windows'] = app(AttributionWindowPolicy::class)->forReport(
            $report->project_id ? Project::withoutGlobalScopes()->find($report->project_id) : null,
            array_values(array_filter(array_map(
                static fn (mixed $row): string => is_array($row) ? (string) ($row['provider'] ?? '') : '',
                (array) ($data['platforms'] ?? []),
            ))),
        );
        $data['data_source'] = $report->data_source;
        $data['mode'] = $report->config['mode'] ?? 'snapshot';
        /* Stated in the payload so every renderer, and the reader, know which shape this is. */
        $data['form'] = $report->form;
        /*
         * REPORT-PRODUCT-MODEL-001 — and composed as the shape it just stated.
         *
         * The line above was the whole of the form's effect on a snapshot: the label was stamped and
         * the full detailed document was stored under it. `ReportComposition` says what each form
         * contains and why the statement has to be applied where the payload is assembled rather
         * than in a renderer — «every consumer downstream would have to remember the trimming
         * separately» — and the live assembler applied it while this one, which produces the product
         * the Owner actually generates, did not. That is Owner defect row 96 read literally: an
         * executive summary that was a detailed report wearing a shorter label.
         *
         * Applied BEFORE the checksum, because the checksum describes the document that was stored
         * and a trimming it did not cover would be a seal over the wrong bytes.
         */
        $data = ReportComposition::for($report->form)->apply($data);
        $data['generated_at'] = Carbon::now()->toIso8601String();
        $data['checksum'] = ExportReadinessGate::checksum($data);

        app(ProjectContext::class)->forget();

        return $data;
    }

    /**
     * How current the figures are, and whether any source failed.
     *
     * Read for the report's OWN window rather than «now»: a monthly report closed three weeks ago is
     * not stale because nothing has synced since — it is finished. What matters is whether the
     * sources were keeping up while the period it covers was running.
     *
     * @return array<string,mixed>
     */
    /**
     * @param  array<string, mixed>  $totals
     * @return list<array<string, mixed>>
     */
    private function businessStreams(Report $report, MetricsAggregator $agg, ReportScope $scope, Carbon $from, Carbon $to, array $totals): array
    {
        $settings = $report->sectionSettings();
        $surfaces = app(ReportSectionSurfaces::class);

        if ($settings->streams() === [] || ! $surfaces->operatorAllows('advanced_segmentation', $report, null)) {
            return [];
        }

        return app(BusinessStreams::class)->build(
            $agg,
            $settings->streams(),
            $scope->providers === [] ? null : $scope->providers,
            $scope->accountIds === [] ? null : $scope->accountIds,
            $from,
            $to,
            is_numeric($totals['spend'] ?? null) ? (float) $totals['spend'] : null,
        );
    }

    private function freshnessFor(Report $report, Carbon $from, Carbon $to): array
    {
        $state = $this->freshness->state(
            (string) $report->tenant_id,
            [(string) $report->project_id],
            $from,
            $to,
            null,
            // The clock the sync is judged against is the end of the window, not today.
            Carbon::now()->min($to->copy()->endOfDay()),
        );

        return [
            'state' => $state['state'] ?? 'unknown',
            'last_sync_at' => $state['last_sync_at'] ?? null,
            'missing_days' => $state['missing_days'] ?? null,
            'sync_failed' => (bool) ($state['sync_failed'] ?? false),
            'sources' => array_values(array_map(
                static fn (array $s): array => [
                    'name' => $s['name'] ?? $s['provider'] ?? null,
                    'provider' => $s['provider'] ?? null,
                    'state' => $s['state'] ?? 'unknown',
                    'last_sync_at' => $s['last_sync_at'] ?? null,
                ],
                $state['sources'] ?? [],
            )),
            'failing' => array_values(array_filter(array_map(
                static fn (array $s): ?array => ($s['state'] ?? null) === 'failed'
                    ? ['name' => $s['name'] ?? $s['provider'], 'provider' => $s['provider']]
                    : null,
                $state['sources'] ?? [],
            ))),
        ];
    }

    /**
     * The leader board, ranked on the metric this report's money was buying (§14.6).
     *
     * The previous version crowned a ROAS champion and a lowest-CPA platform on EVERY report. On a
     * brand campaign every platform's ROAS is null, `sortByDesc` on a column of nulls returns
     * whichever row happens to be first, and the report then named a «best platform (ROAS)» that had
     * earned nothing — a made-up winner of a competition nobody entered.
     *
     * The two legacy keys stay in the payload so older readers keep working, and they are populated
     * only where they mean something. Everywhere else they are null, which renders as «—».
     *
     * @return array<string,mixed>
     */
    private function leaders(ReportObjectiveLens $lens, array $platforms, array $campaigns, string $currency): array
    {
        $metric = $lens->rankingMetric();
        $rated = collect($platforms)->filter(fn ($p) => ($p[$metric['key']] ?? null) !== null && (float) ($p['spend'] ?? 0) > 0);
        $leader = ($metric['lower_is_better'] ? $rated->sortBy($metric['key']) : $rated->sortByDesc($metric['key']))->first();

        return [
            'basis' => ['key' => $metric['key'], 'label_ar' => $metric['label_ar']],
            'platform' => $leader['provider'] ?? null,
            'platform_value' => $leader ? $lens->formatRanking((float) $leader[$metric['key']], $currency) : null,
            /*
             * Null since CLIENT-REPORT-ENTITY-BOUNDARY-001, and kept so older readers still parse.
             *
             * It named the highest-spending campaign. «Best» beside a campaign name is the single
             * most quotable line in a client document and the one thing in it that is purely internal
             * — a name the client never chose, for a container they do not manage. The platform
             * leaders beside it answer the same question on an axis that is theirs.
             */
            'campaign' => null,
            'platform_by_roas' => $lens->judgesOnRevenue()
                ? (collect($platforms)->filter(fn ($p) => $p['roas'] !== null)->sortByDesc('roas')->first()['provider'] ?? null)
                : null,
            'platform_by_cpa' => $lens->judgesOnCostPerResult()
                ? (collect($platforms)->filter(fn ($p) => $p['cpa'] !== null)->sortBy('cpa')->first()['provider'] ?? null)
                : null,
            'platform_by_results' => $lens->judgesOnCostPerResult()
                ? (collect($platforms)->sortByDesc('conversions')->first()['provider'] ?? null)
                : null,
        ];
    }

    /**
     * Auto strengths/weaknesses per platform, measured against the average of the metric that matters
     * for this report (suggestions — the user approves before a client sees them).
     *
     * Comparing a platform to an average of ONE is the trap here: with a single connected platform
     * `avg` equals its own value, so it was always «at or above average» and every report shipped a
     * strength that says nothing. A comparison needs somebody to compare with.
     */
    /**
     * Ratios are not summable: adding two ROASes produces a number that is a ratio of nothing. Only
     * the base figures are pooled, and the ratio is derived from them once.
     */
    private const DERIVED_NOT_SUMMABLE = [
        'roas', 'cpa', 'cpl', 'cpc', 'cpm', 'cpe', 'cpi', 'ctr', 'aov', 'cost_per_view',
        'consumed_pct', 'pace', 'spend_share', 'frequency', 'conversion_rate', 'completion_rate',
    ];

    private function platformNotes(ReportObjectiveLens $lens, array $platforms, string $currency): array
    {
        $metric = $lens->rankingMetric();
        $rated = array_values(array_filter($platforms, fn ($p) => ($p[$metric['key']] ?? null) !== null && (float) ($p['spend'] ?? 0) > 0));

        /*
         * AGGREGATION-TRUTH-001 — the comparator is what the ACCOUNT did, not the mean of the
         * platforms' ratios.
         *
         * This was `array_sum(ratios) / count(ratios)`, with every platform weighing the same
         * whatever it spent. Ten riyals returning twenty times over dragged the mean ROAS to 8.0
         * across an account actually returning 1.51×, and the solid performer beneath it was written
         * up as «دون المتوسط» — in the copy a client keeps.
         *
         * Summing the base figures and deriving once is the rule the rest of the product already
         * holds — `ClientBudgetRollup`, `portfolioBudget`, the cross-provider totals — and it reuses
         * the aggregator's own formulas rather than restating them here, so «the account's CPA»
         * cannot come to mean two different things on two screens.
         */
        $average = null;
        if (count($rated) > 1) {
            $pooled = [];
            foreach ($rated as $p) {
                foreach ($p as $key => $value) {
                    if (is_numeric($value) && ! in_array($key, self::DERIVED_NOT_SUMMABLE, true)) {
                        $pooled[$key] = ($pooled[$key] ?? 0) + (float) $value;
                    }
                }
            }

            $derived = app(MetricsAggregator::class)->derive($pooled);
            $average = isset($derived[$metric['key']]) && is_numeric($derived[$metric['key']])
                ? (float) $derived[$metric['key']]
                : null;
        }

        $notes = [];
        foreach ($platforms as $p) {
            $strengths = [];
            $weaknesses = [];
            $neutralStrengths = [];
            $neutralWeaknesses = [];
            $value = $p[$metric['key']] ?? null;
            if ($value !== null && $average !== null) {
                $better = $metric['lower_is_better'] ? (float) $value <= $average : (float) $value >= $average;
                $sentence = sprintf('%s %s المتوسط (%s).', $metric['label_ar'], $better ? 'أفضل من' : 'دون', $lens->formatRanking((float) $value, $currency));
                $better ? $strengths[] = $sentence : $weaknesses[] = $sentence;
                /*
                 * SHARED-PDF-HIDE-FLAGS-001 — the same judgement without the figure, written HERE, where
                 * the sentence is written. A link hiding the figure prints this one instead; the
                 * sentence above is never edited after the fact.
                 */
                $plain = sprintf('%s %s المتوسط.', $metric['label_ar'], $better ? 'أفضل من' : 'دون');
                $better ? $neutralStrengths[] = $plain : $neutralWeaknesses[] = $plain;
            }
            $notes[$p['provider']] = [
                'strengths' => $strengths,
                'weaknesses' => $weaknesses,
                'reveals' => [$metric['key']],
                'neutral' => ['strengths' => $neutralStrengths, 'weaknesses' => $neutralWeaknesses],
            ];
        }

        return $notes;
    }

    /**
     * Left column: short, card-shaped findings (icon/title/detail/severity/platform/kpi) — derived from
     * the numbers, never fabricated. Max 5.
     *
     * @return list<array<string,mixed>>
     */
    private function findings(ReportObjectiveLens $lens, array $t, array $delta, array $platforms, array $campaigns, string $currency): array
    {
        $out = [];
        $metric = $lens->rankingMetric();

        /*
         * Ranked on what this report's money was buying, and only among platforms that HAVE the
         * figure.
         *
         * The previous version opened every report with «أعلى ROAS على …» and «أقل تكلفة نتيجة على
         * …». On a brand report both are claims about a return nobody was buying, printed above the
         * fold, in the section a client reads first.
         */
        $rated = collect($platforms)->filter(fn ($p) => ($p[$metric['key']] ?? null) !== null && (float) ($p['spend'] ?? 0) > 0);
        if ($rated->isNotEmpty()) {
            $best = ($metric['lower_is_better'] ? $rated->sortBy($metric['key']) : $rated->sortByDesc($metric['key']))->first();
            $out[] = ['severity' => 'positive', 'title' => 'أفضل '.$metric['label_ar'].' على '.ProviderDisplayName::short($best['provider']), 'platform' => $best['provider'],
                'kpi' => $metric['label_ar'], 'value' => $lens->formatRanking((float) $best[$metric['key']], $currency),
                'detail' => 'أفضل أداء على المؤشر الذي تُقاس به هذه الحملات.', 'reveals' => [$metric['key']]];

            // «Below average» needs somebody to be below it: with one platform there is no average.
            if ($rated->count() > 1) {
                $worst = ($metric['lower_is_better'] ? $rated->sortByDesc($metric['key']) : $rated->sortBy($metric['key']))->first();
                $out[] = ['severity' => 'warning', 'title' => ProviderDisplayName::short($worst['provider']).' دون المتوسط', 'platform' => $worst['provider'],
                    'kpi' => $metric['label_ar'], 'value' => $lens->formatRanking((float) $worst[$metric['key']], $currency),
                    'detail' => 'يحتاج مراجعة الاستهداف والمحتوى.', 'reveals' => [$metric['key']]];
            }
        }

        /*
         * «Spending without conversions» is a finding only where conversions were the point.
         *
         * On an awareness report every campaign spends without conversions — that is what awareness
         * money does — and flagging it critical would fill a brand report with alarms about it
         * working as intended.
         */
        /*
         * CLIENT-REPORT-ENTITY-BOUNDARY-001 — the sum and where it sat, rather than the name.
         *
         * This read «حملة «X» تنفق دون تحويلات». It is the most actionable line in the document and
         * it was also a campaign name, so the fix could not be to delete the sentence: the money is
         * still being spent. It states the total and the platforms it is on — both true, both the
         * client's to act on — and never claims the platform as a whole is failing.
         */
        if ($lens->judgesOnCostPerResult()) {
            $burning = ClientEntityBoundary::spendWithoutResults($campaigns);
            if ($burning !== null) {
                $where = implode('، ', array_map(ProviderDisplayName::short(...), $burning['providers']));
                $out[] = ['severity' => 'critical', 'title' => 'إنفاق دون نتائج على '.$where, 'platform' => $burning['providers'][0] ?? null,
                    'kpi' => 'الإنفاق', 'value' => FundingMoney::withMark(number_format($burning['spend']), $currency), 'detail' => 'يستدعي المراجعة: إمّا إيقاف ما لا يُنتج أو التحقق من التتبع.', 'reveals' => ['spend']];
            }
        }

        // Revenue growth is a finding about revenue, and only a sales report is judged on it.
        if ($lens->judgesOnRevenue() && isset($delta['revenue']) && $delta['revenue'] > 0.1) {
            $out[] = ['severity' => 'positive', 'title' => 'نمو الإيرادات مقابل الفترة السابقة', 'platform' => null,
                'kpi' => 'الإيرادات', 'value' => '+'.number_format((float) $delta['revenue'] * 100, 0).'%', 'detail' => 'اتجاه إيجابي في العائد.', 'reveals' => ['revenue']];
        }

        return array_slice($out, 0, 5);
    }

    /**
     * Right column: actionable recommendations. Suggestions only — the user approves before a client
     * sees them (feature-flagged elsewhere). Max 5.
     *
     * @return list<array<string,mixed>>
     */
    private function recommendations(ReportObjectiveLens $lens, array $platforms, array $campaigns, string $currency): array
    {
        $out = [];
        $metric = $lens->rankingMetric();
        $rated = collect($platforms)->filter(fn ($p) => ($p[$metric['key']] ?? null) !== null && (float) ($p['spend'] ?? 0) > 0);

        /*
         * «Spend more here» has to name the thing that is going well, and it must be a thing this
         * money was buying. A ROAS above 1 is the right gate for a sales report and no gate at all
         * for a brand one, where the figure does not exist.
         */
        if ($rated->isNotEmpty()) {
            $best = ($metric['lower_is_better'] ? $rated->sortBy($metric['key']) : $rated->sortByDesc($metric['key']))->first();
            $worthScaling = ! $lens->judgesOnRevenue() || (float) $best['roas'] > 1;
            if ($worthScaling) {
                $out[] = ['severity' => 'positive', 'title' => 'زيادة ميزانية '.ProviderDisplayName::short($best['provider']).' تدريجيًا', 'platform' => $best['provider'],
                    'action' => 'scale', 'detail' => "أفضل {$metric['label_ar']} — وسّع بحذر مع مراقبة مرحلة التعلّم.", 'kpi' => $metric['label_ar'], 'reveals' => []];
            }

            if ($rated->count() > 1) {
                $worst = ($metric['lower_is_better'] ? $rated->sortByDesc($metric['key']) : $rated->sortBy($metric['key']))->first();
                $out[] = ['severity' => 'warning', 'title' => 'تحسين استهداف '.ProviderDisplayName::short($worst['provider']), 'platform' => $worst['provider'],
                    'action' => 'optimize', 'detail' => "أضعف {$metric['label_ar']} — راجع الجمهور والمحتوى والصفحة.", 'kpi' => $metric['label_ar'], 'reveals' => []];
            }
        }

        if ($lens->judgesOnCostPerResult()) {
            // The same finding as above, put as an action — CLIENT-REPORT-ENTITY-BOUNDARY-001.
            $burning = ClientEntityBoundary::spendWithoutResults($campaigns);
            if ($burning !== null) {
                $where = implode('، ', array_map(ProviderDisplayName::short(...), $burning['providers']));
                $out[] = ['severity' => 'critical', 'title' => 'مراجعة الإنفاق غير المُنتج على '.$where, 'platform' => $burning['providers'][0] ?? null,
                    'action' => 'pause', 'detail' => FundingMoney::withMark(number_format($burning['spend']), $currency).' دون نتائج — تحقق من التتبع قبل الاستمرار.', 'kpi' => 'الإنفاق', 'reveals' => ['spend']];
            }
            /*
             * «Expand what works» named the top-converting CAMPAIGN. The platform carrying the most
             * results is the same recommendation on an axis a client reads everywhere else, and the
             * ads section beside it is where «what worked» is shown as the work itself.
             */
            $topConv = collect($platforms)->sortByDesc('conversions')->first();
            if ($topConv && ($topConv['conversions'] ?? 0) > 0) {
                $out[] = ['severity' => 'positive', 'title' => 'توسيع ما ينجح على '.ProviderDisplayName::short($topConv['provider']), 'platform' => $topConv['provider'] ?? null,
                    'action' => 'expand', 'detail' => 'أعلى نتائج — كرّر الزوايا الرابحة على جماهير مشابهة.', 'kpi' => 'النتائج', 'reveals' => []];
            }
        }

        return array_slice($out, 0, 5);
    }

    /**
     * DELIVERY-NOTES-001 — the notes a person wrote for this report, in the shape of a generated item so every surface that draws
     * findings and recommendations draws them. `audience` and `source` travel with the item: the client view drops what is internal.
     *
     * @return list<array<string,mixed>>
     */
    private function manualNotes(Report $report, string $type): array
    {
        $out = [];
        foreach (ReportAnnotation::withoutGlobalScopes()->where('report_id', $report->id)->where('source', 'manual')->where('type', $type)
            ->orderByRaw('position is null')->orderBy('position')->orderBy('created_at')->get() as $note) {
            $kind = (string) ($note->evidence['kind'] ?? '');
            $out[] = [
                'id' => $note->annotation_id, 'type' => $type,
                'severity' => PackNotes::KINDS[$kind][1] ?? 'info',
                'title' => $note->text_ar ?: $note->text_en, 'title_en' => $note->text_en, 'detail' => '', 'platform' => null, 'kpi' => null,
                'status' => $note->status, 'audience' => $note->audience, 'source' => 'manual', 'kind' => $kind,
                'is_ai_generated' => false, 'priority' => 'normal', 'evidence' => [],
            ];
        }

        return $out;
    }

    /**
     * Stamp each auto-generated finding/recommendation with a stable id + approval status. Findings are
     * factual observations (client-visible). Recommendations are AI-generated and start as `draft`;
     * only `approved` ones reach a client (approval ids live in report.config). Demo reports are
     * pre-approved so the demo client view is complete.
     *
     * @param  list<array<string,mixed>>  $items
     * @return list<array<string,mixed>>
     */
    private function tagAnnotations(array $items, string $type, Report $report): array
    {
        return array_map(function ($item) use ($type, $report) {
            $aid = substr(hash('sha256', $type.'|'.($item['title'] ?? '').'|'.($item['platform'] ?? '')), 0, 12);
            $isRec = $type === 'recommendation';
            $priority = ($item['severity'] ?? '') === 'critical' ? 'high' : (($item['severity'] ?? '') === 'warning' ? 'medium' : 'normal');
            $evidence = ['kpi' => $item['kpi'] ?? null, 'value' => $item['value'] ?? null, 'platform' => $item['platform'] ?? null];

            // Persist the annotation, PRESERVING any human review decision across regeneration. New
            // AI recommendations start Draft (Approved for demo so the demo client view is complete);
            // findings are factual observations (Reviewed, client-visible).
            $ann = ReportAnnotation::withoutGlobalScopes()->firstOrNew([
                'report_id' => $report->id, 'annotation_id' => $aid,
            ]);
            if (! $ann->exists) {
                $ann->forceFill([
                    'tenant_id' => $report->tenant_id, 'type' => $type,
                    'text_ar' => $item['title'] ?? null, 'platform' => $item['platform'] ?? null,
                    'kpi' => $item['kpi'] ?? null, 'evidence' => $evidence, 'source' => 'auto',
                    'priority' => $priority, 'proposed_action' => $item['detail'] ?? null,
                    'is_ai_generated' => true, 'is_demo' => (bool) $report->is_demo,
                    'status' => $isRec ? ($report->is_demo ? 'approved' : 'draft') : 'reviewed',
                ])->save();
            } else {
                // Refresh the text/evidence but keep the lifecycle fields — and, WD-DRAFTS-001, never overwrite
                // words the Owner wrote: an edited note stays exactly as edited across every regeneration.
                $ann->forceFill($ann->source === 'edited'
                    ? ['evidence' => $evidence, 'priority' => $priority]
                    : ['text_ar' => $item['title'] ?? null, 'evidence' => $evidence, 'priority' => $priority])->save();
            }

            return $item + [
                'id' => $aid,
                'type' => $type,
                'is_ai_generated' => true,
                'status' => $ann->status,
                'priority' => $priority,
                'owner' => 'فريق الأداء',
                'due' => 'الأسبوع القادم',
                'evidence' => $evidence,
            ];
        }, $items);
    }

    /**
     * Client-facing next steps — approved recommendations only, presented as action items. Never
     * exposes internal-only fields (evidence json / ai flag / confidence).
     *
     * @param  list<array<string,mixed>>  $recommendations
     * @return list<array<string,mixed>>
     */
    private function nextSteps(array $recommendations): array
    {
        return array_values(array_map(
            fn ($r) => [
                'action' => $r['title'] ?? '',
                'reason' => $r['detail'] ?? '',
                'platform' => $r['platform'] ?? null,
                'kpi' => $r['kpi'] ?? null,
                'priority' => $r['priority'] ?? 'normal',
                'owner' => $r['owner'] ?? 'فريق الأداء',
                'due' => $r['due'] ?? null,
                // What the reason sentence states, carried from the recommendation it restates.
                'reveals' => $r['reveals'] ?? null,
            ],
            array_filter($recommendations, fn ($r) => ($r['status'] ?? 'draft') === 'approved' && ($r['audience'] ?? 'client') !== 'internal'),
        ));
    }

    /** A few plain-language findings derived from the numbers (not fabricated). */
    /**
     * Whether `totals` and `previous` may be compared, and — when they may not — which window stopped
     * short, who stopped, and through which date (REPORT-SNAPSHOT-COMPARABILITY-001).
     *
     * @param  array<string, mixed>  $totals
     * @param  array<string, mixed>  $previous
     * @return array{comparable: bool, window: string|null, contributors: list<string>, through: string|null}
     */
    public static function comparison(array $totals, array $previous): array
    {
        $state = static fn (array $t): string => (string) ($t['coverage']['state'] ?? 'complete');
        $partial = $state($totals) === 'partial' ? 'current' : ($state($previous) === 'partial' ? 'previous' : null);
        if ($partial === null) {
            return ['comparable' => true, 'window' => null, 'contributors' => [], 'through' => null];
        }
        $block = $partial === 'current' ? ($totals['coverage'] ?? []) : ($previous['coverage'] ?? []);
        $dates = array_values(array_unique(array_filter(array_map(
            static fn (string $c): ?string => $block['reported_through'][$c] ?? null,
            (array) ($block['partial_contributors'] ?? []),
        ))));

        return [
            'comparable' => false,
            'window' => $partial,
            'contributors' => array_values((array) ($block['excluded_contributors'] ?? [])),
            'through' => count($dates) === 1 ? $dates[0] : null,
        ];
    }

    private function executiveSummary(ReportObjectiveLens $lens, array $t, array $delta, array $platforms, array $campaigns, string $currency): array
    {
        $out = [];
        $metric = $lens->rankingMetric();

        /*
         * The opening sentence names the money and the ONE figure this money is judged on.
         *
         * It used to name ROAS on every report, so a brand month opened with «إجمالي الإنفاق 40,000
         * SAR بعائد ROAS —». A dash is honest about the value and dishonest about the question: it
         * says the return is unknown, when in fact no return was being bought.
         */
        $headline = $t[$metric['key']] ?? null;
        $out[] = $headline !== null
            ? sprintf('إجمالي الإنفاق %s خلال الفترة، ومتوسط %s %s.', FundingMoney::withMark(number_format((float) ($t['spend'] ?? 0)), $currency), $metric['label_ar'], $lens->formatRanking((float) $headline, $currency))
            : sprintf('إجمالي الإنفاق %s خلال الفترة.', FundingMoney::withMark(number_format((float) ($t['spend'] ?? 0)), $currency));

        $rated = collect($platforms)->filter(fn ($p) => ($p[$metric['key']] ?? null) !== null && (float) ($p['spend'] ?? 0) > 0);
        if ($rated->isNotEmpty()) {
            $best = ($metric['lower_is_better'] ? $rated->sortBy($metric['key']) : $rated->sortByDesc($metric['key']))->first();
            // The platform's NAME. Every other sentence in this file already goes through the
            // catalogue; this one printed the raw key — «أفضل معدل النقر على منصة google» — in the
            // executive summary, which is the paragraph most likely to be quoted back to somebody.
            $out[] = sprintf('أفضل %s على منصة %s (%s).', $metric['label_ar'], ProviderDisplayName::short((string) $best['provider']), $lens->formatRanking((float) $best[$metric['key']], $currency));
        }

        if ($lens->judgesOnCostPerResult()) {
            $burning = ClientEntityBoundary::spendWithoutResults($campaigns);
            if ($burning !== null) {
                $out[] = sprintf(
                    'تنبيه: %s من الإنفاق على %s لم تُنتج نتائج تُذكر — يُنصح بمراجعتها.',
                    FundingMoney::withMark(number_format($burning['spend']), $currency),
                    implode('، ', array_map(ProviderDisplayName::short(...), $burning['providers'])),
                );
            }
        }

        /*
         * A scope with several objectives says so, rather than picking one of them to lead with.
         *
         * This is the sentence that stops a reader averaging a brand budget and a sales budget in
         * their head, which is what a single blended headline invites.
         */
        if ($lens->isMixed()) {
            $out[] = 'تضم هذه الفترة حملات بأهداف مختلفة، لذلك تُعرض مؤشرات كل مسار على حدة ولا تُدمج تكلفة النتيجة أو العائد بينها.';
        }

        return $out;
    }

    /**
     * @param  list<array<string, mixed>>  $campaigns
     * @param  array<string, LeadDestination>  $destinations
     * @return array<string, mixed>
     */
    private function resultsFor(Report $report, array $campaigns, array $destinations): array
    {
        $project = $report->project_id ? Project::withoutGlobalScopes()->find($report->project_id) : null;
        $config = (array) ($report->config ?? []);
        // REPORT-OBJECTIVE-DEFAULTS-001 — the saved report and its files read the same objective defaults as its live link.
        $objectives = ReportObjectives::of($report);
        $results = ResultEvents::forProject($project, 'result_events', (array) ($config['result_events'] ?? []) ?: null, $objectives);
        $leads = ResultEvents::forProject($project, 'lead_events', (array) ($config['lead_events'] ?? []) ?: null, $objectives);

        $none = ['configured' => false, 'total' => null, 'cost' => null, 'by_platform' => [], 'by_path' => [], 'events' => []];

        return ($results->configured() ? $results->over($campaigns, $destinations) : $none)
            + ['leads' => $leads->configured() ? $leads->leadBreakdown($campaigns, $destinations) : $none + ['landing' => null, 'native' => null]];
    }

    /**
     * CONTENT-FORMAT-COMPARISON-001 — the report's own scope as the comparison's ceiling.
     *
     * @return array<string, mixed>|null
     */
    private function contentFormatComparison(Report $report, ReportScope $scope, Carbon $from, Carbon $to): ?array
    {
        $audience = (string) ($report->audience ?? 'client');
        $registry = app(ReportSectionRegistry::class);
        $settings = $report->sectionSettings();
        $contentOff = $settings->chose('content_performance') && ! $settings->enabled($registry->get('content_performance'), $audience);
        if ($report->project_id === null || $contentOff || ! $settings->enabled($registry->get(ContentFormatComparison::KEY), $audience)) {
            return null;
        }

        $block = app(ContentFormatComparison::class)->forScope((string) $report->project_id, $from, $to, ceiling: array_filter([
            'account_ids' => $scope->accountIds,
            'providers' => $scope->providers,
            'campaign_ids' => $scope->resolvedCampaignIds() ?? [],
        ], static fn ($v): bool => $v !== []) ?: null, drillRows: ContentFormatComparison::REPORT_DRILL_ROWS);

        return ContentFormatComparison::forAudience($block, $audience !== 'internal', false, false);
    }

    /**
     * AUDIENCE-001 — the audience parts of a saved report: a client snapshot never holds money or campaign names.
     *
     * @return array<string, array<string, mixed>|null>
     */
    private function audienceSections(Report $report, ReportScope $scope, Carbon $from, Carbon $to): array
    {
        $audience = (string) ($report->audience ?? 'client');
        $registry = app(ReportSectionRegistry::class);
        $settings = $report->sectionSettings();

        return app(AudienceReportSections::class)->build(
            (string) $report->tenant_id, (string) $report->project_id, $from, $to,
            $audience !== 'internal',
            static fn (string $key): bool => $settings->enabled($registry->get($key), $audience),
            $scope->providers === [] ? null : array_values($scope->providers),
            // Axes the audience rows cannot follow: withheld, never widened.
            ($scope->objectiveFilter && $scope->objectives !== []) || $scope->paths !== [] || $scope->destinations !== []
                || $scope->creativeIds !== [] || $scope->adSetIds !== [] || $scope->adIds !== [],
            $scope->accountIds === [] ? null : array_values($scope->accountIds),
            campaignIds: ($c = $scope->resolvedCampaignIds()) === null ? null : array_values($c),
        );
    }

    /**
     * STORE-REPORT-SECTIONS-001 — the store's attribution match, customers and order match grades, for the parts the operator switched on.
     * Built with revenue shown, like every snapshot block; a link that hides revenue reads it through `StoreIntelligenceSections::withoutMoney`.
     *
     * @return array<string, array<string, mixed>>
     */
    private function storeIntelligence(Report $report, ReportScope $scope, Carbon $from, Carbon $to): array
    {
        // A report narrower than its project describes less than the shop, and these parts describe the whole shop.
        if ($scope->accountIds !== [] || ($scope->resolvedCampaignIds() ?? []) !== []) {
            return [];
        }
        $audience = (string) ($report->audience ?? 'client');
        $registry = app(ReportSectionRegistry::class);
        $settings = $report->sectionSettings();
        $wanted = array_values(array_filter(StoreIntelligenceSections::KEYS, static fn (string $key): bool => $settings->enabled($registry->get($key), $audience)));

        return $wanted === [] ? [] : app(StoreIntelligenceSections::class)->build((string) $report->tenant_id, (string) $report->project_id, $from, $to, false, $wanted);
    }

    /**
     * @param  array<int, mixed>  $platforms
     * @return array<string, array<string, mixed>|null>
     */
    private function ga4Sections(Report $report, Carbon $from, Carbon $to, array $platforms, ?string $currency): array
    {
        $audience = (string) ($report->audience ?? 'client');
        $registry = app(ReportSectionRegistry::class);
        $settings = $report->sectionSettings();
        if (array_filter(Ga4ReportSections::KEYS, static fn (string $key): bool => $settings->enabled($registry->get($key), $audience)) === []) {
            return array_fill_keys(Ga4ReportSections::KEYS, null);
        }

        return app(Ga4ReportSections::class)->build(
            (string) $report->tenant_id, (string) $report->project_id, $from, $to,
            array_values(array_filter($platforms, 'is_array')), $currency, false, $audience !== 'internal',
            hidden: $settings->ga4Hidden(),
        );
    }
}
