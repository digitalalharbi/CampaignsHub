<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Services;

use App\Domains\Campaigns\Enums\CampaignObjective;
use App\Domains\Campaigns\Enums\CampaignOutcome;
use App\Domains\Campaigns\Enums\CampaignStatus;
use App\Domains\Campaigns\Enums\ObjectiveFamily;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Services\CampaignOutcomeResolver;
use App\Domains\Campaigns\Services\CoverCache;
use App\Domains\Campaigns\Services\CreativeFunnel;
use App\Domains\Campaigns\Support\ObjectiveResult;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Coverage\AggregateCoverage;
use App\Domains\Metrics\Coverage\ContributorCoverage;
use App\Domains\Metrics\Enums\MoneyState;
use App\Domains\Metrics\Fx\FxConversion;
use App\Domains\Metrics\Fx\FxDisplay;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Metrics\Support\FinancialRatios;
use App\Domains\Metrics\Support\SiblingRounding;
use App\Domains\Metrics\ValueObjects\MoneyScope;
use App\Domains\Projects\Concerns\ProjectScope;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Reports\Support\ReportReadMemo;
use App\Domains\Tenancy\Context\TenantContext;
use App\Support\AdPlatforms;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use LogicException;

/**
 * Read-side aggregation over daily_metrics for the ACTIVE project (BelongsToProject scope applies).
 * All figures are project-currency normalized. Base metrics are summed with conditional aggregation
 * (one pass, no N+1); derived KPIs (ROAS/CPA/CTR/CPC/CPM) are computed from the sums, never summed.
 */
final class MetricsAggregator
{
    /** Conditional-sum expressions that pivot the tall metric table into wide base columns. */
    private const PIVOT = [
        'impressions' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'impressions'), 0)",
        'clicks' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'clicks'), 0)",
        'conversions' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'conversions'), 0)",
        'spend' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'spend'), 0)",
        'revenue' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'revenue'), 0)",

        // DASH-010-D: objective-specific base metrics (tall table → new keys, no schema change).
        'reach' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'reach'), 0)",
        'video_views' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'video_views'), 0)",
        'video_completions' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'video_completions'), 0)",
        'landing_page_views' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'landing_page_views'), 0)",
        'leads' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'leads'), 0)",
        'qualified_leads' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'qualified_leads'), 0)",
        // Leads submitted on the platform's own instant form (Meta `onsite_conversion.lead_grouped`) — never the messaging `leads`.
        'form_leads' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'form_leads'), 0)",
        'purchases' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'purchases'), 0)",
        'installs' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'installs'), 0)",
        'registrations' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'registrations'), 0)",
        'in_app_events' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'in_app_events'), 0)",
        'engagements' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'engagements'), 0)",
        /*
         * The two basket steps — METRIC-NAMES-001.
         *
         * Both were already STORED and already read by the funnel; they were simply absent from the
         * pivot, so no surface could show «الإضافة للسلة» as a figure. A sales campaign is judged on
         * the path from a basket to an order, and a metric the product collects but cannot total is
         * a metric nobody can act on.
         *
         * They join the pivot rather than being recomputed anywhere: one definition, one place.
         */
        'add_to_cart' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'add_to_cart'), 0)",
        'checkout' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'checkout'), 0)",
    ];

    /**
     * The funnel's stages. Two of them (`add_to_cart`, `checkout`) are read HERE and nowhere else.
     *
     * The last stage is `purchases`, not `conversions` (FUNNEL-PURCHASE-001). It used to be
     * `conversions` while the label beneath it said **Purchase**, and those are not the same figure:
     * `conversions` is the sum of every event a campaign was optimised for — a lead, an install, a
     * registration, a form submit. On a lead-generation account the funnel therefore ended in a count
     * of LEADS with the word «الشراء» printed under it.
     *
     * It went unnoticed because Snapchat maps both canonical keys from `conversion_purchases`, so
     * the two were literally the same number and the label was accidentally true. TikTok is the
     * first platform to map them apart (`complete_payment` vs `conversion`), which turns a dormant
     * mislabelling into a figure a client would act on.
     *
     * An account that reports no `purchases` now ends the funnel in «لم تُرسل» rather than in
     * somebody else's number — which is the honest answer, and the one FUNNEL-NULL-001 already
     * built the display for. `conversions` remains everywhere it belongs: it is still in `PIVOT`,
     * still summed, still the «النتائج» figure on every dashboard. It is simply not the sale.
     */
    private const FUNNEL_STAGES = ['impressions', 'clicks', 'landing_page_views', 'add_to_cart', 'checkout', 'purchases'];

    /**
     * Every `metric_key` this engine reads (NORM-001).
     *
     * The union of the pivot and the funnel. The two used to diverge — `add_to_cart` and `checkout`
     * were stored and read by the funnel while being absent from `PIVOT` — so a caller asking «which
     * of my metrics does nothing read?» against the pivot alone was told those two were ignored.
     * They are in both now (METRIC-NAMES-001); the union stays because it is the honest expression
     * of the question, not because the two lists currently happen to agree.
     *
     * @return list<string>
     */
    /**
     * The money-truth annotations — provenance, not metrics.
     *
     * These describe `spend` and `revenue` (was anything withheld, and what did the platform actually
     * report) rather than measuring anything themselves. They deliberately have no catalogue entry:
     * a `MetricDefinition` for «spend_withheld_rows» would offer it as a KPI somebody could chart,
     * and it is not one. Callers that check «is every emitted metric defined» subtract these.
     *
     * @return list<string>
     */
    public static function moneyTruthKeys(): array
    {
        return array_keys(self::MONEY_TRUTH);
    }

    /**
     * The coverage annotations — AGGREGATION-TRUTH-001.
     *
     * Named, for the same reason `moneyTruthKeys()` is: these describe whether the figures beside them
     * are the WHOLE answer, and they measure nothing themselves. A `MetricDefinition` for «coverage»
     * would offer it as something a reader could chart, which it is not — you cannot plot «complete»
     * against Tuesday.
     *
     * Kept as an explicit list so that adding an annotation later is a deliberate act rather than a
     * quiet widening of the exemption that `MetricsTest` enforces.
     *
     * @return list<string>
     */
    public static function coverageKeys(): array
    {
        return ['coverage', 'spend_coverage', 'revenue_coverage'];
    }

    public static function readKeys(): array
    {
        return array_values(array_unique([...array_keys(self::PIVOT), ...self::FUNNEL_STAGES]));
    }

    /**
     * FX-WITHHELD-UI-001 — money truth, kept OUT of `PIVOT` on purpose.
     *
     * `PIVOT` is also `readKeys()`: the list of metric keys the connectors are asked to fetch. These
     * four are aggregates over columns we already store, not metrics any platform reports, so putting
     * them in `PIVOT` would have made the sync request «spend_withheld_rows» from Snapchat.
     *
     * `*_original` sums ONLY the withheld rows. It summed every original at first, including rows
     * that converted perfectly well, so a project mixing converted and unconvertible money reported
     * an original larger than the amount actually withheld — 5,100 where 5,000 was withheld. It went
     * unnoticed because production's rows are entirely withheld and entirely USD; the breakdown test
     * is what exposed it, by grouping a converted row beside an unconvertible one.
     *
     * They exist because `COALESCE(SUM(value), 0)` is right for arithmetic and wrong for a KPI card.
     * When FX-001 withholds a row there is no rate, `value` is null on purpose, and the coalesce turns
     * that into a literal 0 — indistinguishable from a day that truly cost nothing. Production paid
     * for the difference: 3,465.33 USD of real Snapchat spend rendered as «0» under a label saying
     * «لم ترسله المنصة», when the platform had sent it and we withheld it.
     */
    /**
     * REACH-DEDUP-001 — whether a group's reach is a PROVIDER's reach, or a sum of several.
     *
     * A platform deduplicates reach for the grain it was asked about, and what this product stores is
     * one reach per external campaign, per platform, per day. Adding two of those counts a person who
     * came back on Tuesday twice — or a person reached on Meta and on Snapchat twice — so the `SUM` in
     * `PIVOT` is not reach whenever it spans more than one of them. Frequency divided impressions by
     * that sum, and was understated by exactly the overcount.
     *
     * So each aggregate also says how many reach rows it added and how many provider grains it spans.
     * Exactly one of each is the provider's own deduplicated figure for the grain and period being
     * shown; anything else is «not reported» (see `withDerived()`), because a deduplicated reach for
     * that period was never sent. Kept out of `PIVOT` for the reason `MONEY_TRUTH` is: `PIVOT` is also
     * the list of keys the connectors are asked to fetch.
     */
    private const REACH_TRUTH = [
        'reach_rows' => "COUNT(*) FILTER (WHERE daily_metrics.metric_key = 'reach' AND daily_metrics.value IS NOT NULL)",
        'reach_grains' => 'COUNT(DISTINCT (daily_metrics.external_campaign_id, daily_metrics.provider, daily_metrics.metric_date))',
    ];

    /** @param array<string,mixed> $row an aggregate carrying `REACH_TRUTH` */
    private static function reachIsProviderDeduplicated(array $row): bool
    {
        return (int) ($row['reach_rows'] ?? 0) === 1 && (int) ($row['reach_grains'] ?? 0) === 1;
    }

    /**
     * Correct the reported map for reach: it was «sent» only where one provider grain carries it.
     *
     * @param  array<string,bool>  $reported
     * @return array<string,bool>
     */
    private function withReachReported(array $reported, mixed $query, ?Carbon $from = null, ?Carbon $to = null): array
    {
        if (($reported['reach'] ?? false) !== true) {
            return $reported;
        }

        $row = (array) (clone $query)->selectRaw(implode(', ', array_map(
            static fn ($e, $a) => "{$e} AS {$a}",
            [...self::REACH_TRUTH, 'impressions' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'impressions'), 0)"],
            [...array_keys(self::REACH_TRUTH), 'impressions'],
        )))->first();

        $reported['reach'] = self::reachIsProviderDeduplicated($row)
            // REACH-PERIOD-001 — or the provider answered for exactly this window.
            || ($from !== null && $to !== null
                && app(PeriodReachReader::class)->forScope($this->delivery(clone $query), (float) ($row['impressions'] ?? 0), $from, $to) !== null);

        return $reported;
    }

    /**
     * REACH-PERIOD-001 — where the stored rows cannot give reach, the provider's answer for the WINDOW.
     *
     * #494 left reach null wherever a group spans more than one provider grain, which is nearly every
     * real window. Several providers answer «how many people did this reach between these dates» with
     * one deduplicated figure, and `PeriodReachReader` holds those answers per exact window. It is
     * consulted only when the group's delivery is described by one of them — one campaign, or one whole
     * ad account — so the figure shown is never a sum and never an approximation. Frequency is the
     * group's impressions ÷ that reach.
     *
     * @param  array<string,mixed>  $out  a derived row
     * @param  mixed  $group  the bounded query for exactly this row's rows
     * @return array<string,mixed>
     */
    private function withPeriodReach(array $out, mixed $group, Carbon $from, Carbon $to): array
    {
        if (($out['reach'] ?? null) !== null) {
            return $out;
        }

        return $this->withPeriodReachFor($out, $this->delivery($group), $from, $to);
    }

    /**
     * The same, with the row's delivery already read — for a breakdown that reads every row's delivery
     * in one query.
     *
     * @param  array<string,mixed>  $out
     * @param  list<array{account: string, campaign: string|null}>  $delivery
     * @return array<string,mixed>
     */
    private function withPeriodReachFor(array $out, array $delivery, Carbon $from, Carbon $to): array
    {
        if (($out['reach'] ?? null) !== null) {
            return $out;
        }

        $found = app(PeriodReachReader::class)->forScope($delivery, (float) ($out['impressions'] ?? 0), $from, $to);

        if ($found !== null) {
            $out['reach'] = $found['reach'];
            $out['frequency'] = $found['frequency'];
            // REACH-COMPLETE-001 — `deduplicated` (one provider answer) or `summed` (each platform's or campaign's own answer, added).
            $out['reach_basis'] = $found['basis'];
        }

        return $out;
    }

    /** @return list<array{account: string, campaign: string|null}> */
    private function delivery(mixed $group): array
    {
        $query = $group
            ->select('daily_metrics.external_account_id', 'daily_metrics.external_campaign_id')
            ->distinct();

        // PERF-RECOVERY-001 — the whole-scope delivery is asked for the headline totals and again for the reported keys of the same window.
        // The key IS the statement and its bindings, so nothing the read depends on (scope, window, demo policy, tenant) can be left out of it.
        return ReportReadMemo::remember('delivery|'.md5($query->toSql().'|'.json_encode($query->getBindings())), fn (): array => $query
            ->get()
            ->map(static fn ($r): array => [
                'account' => (string) $r->external_account_id,
                'campaign' => $r->external_campaign_id === null ? null : (string) $r->external_campaign_id,
            ])
            ->all());
    }

    private const MONEY_TRUTH = [
        'spend_withheld_rows' => "COUNT(*) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL)",
        'spend_original' => "COALESCE(SUM(original_amount) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL), 0)",
        'revenue_withheld_rows' => "COUNT(*) FILTER (WHERE metric_key = 'revenue' AND value IS NULL AND original_amount IS NOT NULL)",
        'revenue_original' => "COALESCE(SUM(original_amount) FILTER (WHERE metric_key = 'revenue' AND value IS NULL AND original_amount IS NOT NULL), 0)",

        /*
         * The currency the original is IN — without it the number cannot be shown.
         *
         * «3,465.33» beside a project that reports in SAR reads as riyals, which is a worse lie than
         * the zero it replaces. `MIN` rather than an aggregate over many: a withheld figure is
         * withheld precisely because one rate is missing, so these rows share a currency. If a second
         * ever appears the reader gets one of them and the ORIGINAL total is the sum across both,
         * which would be wrong — so the count below is what a caller must check first.
         *
         * MONEY-CURRENCY-NEVER-ASSUMED-001 — a withheld row whose currency is UNKNOWN (NULL) is not «one
         * currency». `COUNT(DISTINCT …)` skips NULLs, so EUR-withheld rows beside unknown-currency rows
         * counted 1 and the unknown amounts were summed and labelled EUR. Any NULL among the withheld rows
         * now adds 2, which no reader can mistake for «exactly one»: front and back both resolve it to
         * `mixed_currency` — no single total. Rows that all state a currency count exactly as before. The
         * same expression is used at every site that counts withheld currencies (here, the entity and
         * creative grains, and the split queries below).
         */
        'money_original_currency' => 'MIN(original_currency) FILTER (WHERE value IS NULL AND original_amount IS NOT NULL)',
        'money_original_currencies' => '(COUNT(DISTINCT original_currency) FILTER (WHERE value IS NULL AND original_amount IS NOT NULL) + 2 * COUNT(DISTINCT 1) FILTER (WHERE (value IS NULL AND original_amount IS NOT NULL) AND original_currency IS NULL))',
    ];

    /** When set, every aggregation is scoped to this single unified campaign (command center). */
    private ?string $campaignId = null;

    /** When set, every aggregation is scoped to this set of unified campaigns (a shared link's ceiling). */
    private ?array $campaignIds = null;

    /** When set, every aggregation is scoped to these project ids (a client spans many projects). */
    private ?array $projectIds = null;

    /** When set, every aggregation is scoped to these ad platforms (dashboard command-center filter). */
    private ?array $providers = null;

    /** When set, every aggregation is scoped to campaigns with these objectives (objective-KPI filter). */
    private ?array $objectives = null;

    /**
     * When set, scoped to campaigns that bought one of these ACTIONS — CAMPAIGN-OUTCOME-DIMENSION-001.
     *
     * A separate axis from `objectives` because they answer different questions: the objective is
     * what the client asked for, the action is what the media buyer chose. «Show me the lead work»
     * and «show me what actually collected forms» are two filters, and a product with only the first
     * cannot answer the second at all.
     *
     * @var list<string>|null
     */
    private ?array $outcomes = null;

    /** When set, every aggregation is scoped to these ad accounts (a report scope's account axis). */
    private ?array $accountIds = null;

    /**
     * Return a campaign-scoped copy of the aggregator — every subsequent totals/byProvider/timeseries/
     * funnel/budget call is filtered to this campaign's metrics (on top of the project/tenant scope).
     * A clone keeps the shared singleton stateless.
     */
    public function forCampaign(?string $campaignId): self
    {
        $clone = clone $this;
        $clone->campaignId = $campaignId;

        return $clone;
    }

    /**
     * Return a copy scoped to a SET of unified campaigns (LIVEREP-001 — a shared link's ceiling).
     *
     * `forCampaign()` takes one id because the command centre looks at one campaign. A shared link is
     * given a chosen handful, and passing an empty set must mean «no campaigns», never «all of them» —
     * the same fail-closed rule `forProjects()` already follows, and for the same reason: this bound is
     * the only thing standing between a client's link and somebody else's numbers.
     *
     * @param  list<string>  $campaignIds
     */
    public function forCampaigns(array $campaignIds): self
    {
        $clone = clone $this;
        $clone->campaignIds = array_values(array_unique(array_filter(array_map('strval', $campaignIds))));
        $clone->demoOnlyCampaigns = null;

        return $clone;
    }

    /**
     * Return a copy scoped to a set of project ids — used by the Client Command Center to aggregate a
     * single client's metrics across ALL its projects, while the tenant scope still fails closed.
     * Reuses every derived-KPI formula unchanged (no parallel metrics engine).
     *
     * @param  list<string>  $projectIds
     */
    public function forProjects(array $projectIds): self
    {
        $clone = clone $this;
        $clone->projectIds = $projectIds;

        return $clone;
    }

    /**
     * Return a copy scoped to a set of ad platforms (Snapchat/TikTok/Meta/Google Ads/X/LinkedIn). Empty →
     * no platform filter. Backend-supported dashboard platform filter — every KPI/chart/breakdown it
     * produces is limited to these providers (never a React-only filter).
     *
     * @param  list<string>  $providers
     */
    public function forProviders(array $providers): self
    {
        $clone = clone $this;
        // Every spelling a row may carry: a scope saying `google` must still find the `google_ads` rows the connector stored.
        $clone->providers = $providers === [] ? null : AdPlatforms::variants($providers);

        return $clone;
    }

    /**
     * Return a copy scoped to campaigns with these objectives (DASH-010-D objective filter). Objective lives
     * on unified_campaigns; we scope daily_metrics via the campaign id. Empty → no objective filter.
     *
     * @param  list<string>  $objectives
     */
    public function forObjectives(array $objectives): self
    {
        $clone = clone $this;
        $clone->objectives = $objectives === [] ? null : array_values($objectives);

        return $clone;
    }

    /**
     * Return a copy scoped to campaigns that bought these actions — CAMPAIGN-OUTCOME-DIMENSION-001.
     *
     * Empty means «no outcome filter», matching every other additive axis here. The fail-closed
     * spelling for «nothing matches» is written where the filter is applied, not here.
     *
     * @param  list<string>  $outcomes
     */
    public function forOutcomes(array $outcomes): self
    {
        $clone = clone $this;
        $clone->outcomes = $outcomes === [] ? null : array_values($outcomes);

        return $clone;
    }

    /**
     * Return a copy scoped to a set of ad accounts (§14.5 — the report scope's account axis).
     *
     * `daily_metrics.external_account_id` is the account the row was ingested for, so this is a real
     * bound on every figure rather than a label. Empty → no account filter, matching `forProviders()`:
     * this axis is one an operator ADDS to narrow, and an unset axis has never meant «nothing» here.
     * The fail-closed spelling for «nothing matches» belongs to the scope object, which writes an
     * impossible id rather than an empty list.
     *
     * @param  list<string>  $accountIds
     */
    public function forAccounts(array $accountIds): self
    {
        $clone = clone $this;
        $clone->accountIds = $accountIds === [] ? null : array_values(array_unique($accountIds));

        return $clone;
    }

    /**
     * When true the ACTIVE-project scope is lifted; the tenant scope always stays (see acrossProjects()).
     */
    private bool $acrossProjects = false;

    /**
     * A copy that is not confined to whichever project the request has open.
     *
     * For callers that already name the entity they mean and are not looking through a project's eyes —
     * the alert evaluator being the case this exists for. It runs from the scheduler over one tenant's
     * rules, and a campaign id already names exactly one project, so the active-project filter can only
     * do harm: evaluated while some other project happened to be open, every rule would quietly match
     * nothing and the run would report zero alerts raised rather than an error.
     *
     * The TENANT scope is untouched and non-negotiable. This lifts one bound, deliberately and by name.
     */
    public function acrossProjects(): self
    {
        $clone = clone $this;
        $clone->acrossProjects = true;

        return $clone;
    }

    /**
     * DEMO-LIVE-AGGREGATION-ISOLATION-001 — an operational total never quietly contains demo money.
     *
     * ## The defect
     *
     * `base()` had no `is_demo` filter of any kind, so every aggregate this class produces — the
     * dashboard KPIs, the platform breakdown, the campaign ranking — summed real rows and seeded
     * ones together whenever both were in scope. ANALYTICS-PROVENANCE-001 made that VISIBLE by
     * reporting «mixed», and a badge is where it stopped: the figures directly beneath it were
     * still adding invented spend to a customer's real spend. Naming a leak is not closing it.
     *
     * ## The policy, and why it is derived rather than configured
     *
     * There is no `is_demo` column on `projects` or `tenants` — demo-ness is a fact about ROWS, put
     * there by the seeders. So the scope's nature is read from the rows themselves:
     *
     *   - the scope holds any live row  → it is an OPERATIONAL scope, and demo rows are excluded;
     *   - the scope holds only demo rows → it is a DEMO scope, and they are exactly what to show.
     *
     * A live project that somehow acquired demo rows therefore reports its own real numbers, and the
     * demo tenant keeps working as a demo. Nothing has to be flagged by hand, and no environment
     * variable decides whose money is real.
     *
     * ## Why the scope decides and not the window
     *
     * Deliberately evaluated WITHOUT the date range. If the window decided, a project with live rows
     * in June and demo rows in July would switch policy as somebody dragged the date picker — the
     * same KPI meaning two different things on two ranges, with nothing on screen to say so.
     */
    private function excludesDemo(): bool
    {
        return $this->excludesDemo ??= $this->scoped(DailyMetric::query())
            // Qualified, as every column in this class is: `byCampaign()` left-joins
            // `unified_campaigns`, and an unqualified name is one added column away from ambiguous.
            ->where('daily_metrics.is_demo', false)
            ->exists();
    }

    /** Memo for {@see excludesDemo()} — one existence check per aggregator, not per aggregate. */
    private ?bool $excludesDemo = null;

    /**
     * The canonical filter predicate, for a caller writing its own `daily_metrics` query.
     *
     * Three endpoints built their own query over this table and re-implemented one axis of the
     * narrowing — the provider — while the request also carried an objective and a campaign. A
     * second copy of a predicate is how two panels under one set of filter chips come to answer two
     * different questions, so there is no second copy: this is the same method every aggregation
     * already goes through, made reachable.
     *
     * Scope the aggregator first (`forProviders`/`forObjectives`/`forCampaigns`), then hand it the
     * query.
     */
    public function applyScope(mixed $query): mixed
    {
        return $this->scoped($query);
    }

    /**
     * The scope filters alone: tenant, project, campaign, provider, account, objective. No date, no
     * demo policy.
     *
     * Extracted so `excludesDemo()` can ask about the whole scope rather than one window, and so
     * `provenance()` can count BOTH kinds — a provenance report filtered by the demo policy would
     * only ever be able to say «live», which is the one answer it exists to be able to doubt.
     *
     * @param  \Illuminate\Database\Eloquent\Builder<DailyMetric>  $query
     * @return \Illuminate\Database\Eloquent\Builder<DailyMetric>
     */
    private function scoped(mixed $query): mixed
    {
        $query->when($this->acrossProjects, fn ($q) => $q->withoutGlobalScope(ProjectScope::class));

        /*
         * ACCOUNT-SCOPE-ISOLATION-001 — a row is this project's figure only while its account is
         * selected for this project. The rule lives in one class and is applied per row, so it holds
         * here for the single-project dashboard and for the multi-project reads alike.
         */
        BoundAccountVisibility::apply($query, 'daily_metrics');

        if ($this->campaignId !== null) {
            $query->where('unified_campaign_id', $this->campaignId);
        }

        if ($this->campaignIds !== null) {
            $query->whereIn(
                'daily_metrics.unified_campaign_id',
                $this->campaignIds ?: ['00000000-0000-0000-0000-000000000000'],
            );
        }

        if ($this->projectIds !== null) {
            $query->whereIn('daily_metrics.project_id', $this->projectIds ?: ['00000000-0000-0000-0000-000000000000']);
        }

        if ($this->providers !== null) {
            $query->whereIn('daily_metrics.provider', $this->providers);
        }

        if ($this->accountIds !== null) {
            $query->whereIn('daily_metrics.external_account_id', $this->accountIds);
        }

        if ($this->objectives !== null) {
            $query->whereIn('daily_metrics.unified_campaign_id', function ($sub) {
                $sub->select('id')->from('unified_campaigns')->whereIn('objective', $this->objectives);
            });
        }

        /*
         * The action filter narrows on ids resolved in PHP — CAMPAIGN-OUTCOME-DIMENSION-001.
         *
         * The action is not a column: it is read from the provider's own destination inside
         * `external_campaigns.raw`, which is jsonb spelt differently by every provider. Materialising
         * it into a column would need a backfill and would go stale the moment a campaign's
         * destination changed without a resync — so it is resolved from the stored payload and the
         * matching ids are handed to the query.
         *
         * **Fail closed, and it does so on its own.** An empty match renders as `where 0 = 1` —
         * verified against the builder rather than assumed, because the belief that an empty
         * `whereIn` widens to every row is common and is the reason sentinel ids get written by
         * hand. Here it is unnecessary: nothing matching means nothing shown, and
         * `CampaignOutcomeFilterTest` holds that.
         */
        if ($this->outcomes !== null) {
            $ids = array_keys(array_filter(
                $this->outcomesByCampaign(),
                fn (CampaignOutcome $outcome): bool => in_array($outcome->value, $this->outcomes, true),
            ));

            $query->whereIn('daily_metrics.unified_campaign_id', $ids);
        }

        return $query;
    }

    /**
     * FX-APPLY-001 (builder G) — what the money in this scope was converted FROM, so a total that adds several currencies says
     * so («يشمل عملات محوّلة») and a rate older than 7 days for its row carries ⚠.
     *
     * Read-only, one grouped query over the same scope as every figure. Per original currency: rows converted, rows withheld
     * (no rate for their date — the money is not in the total), the newest and oldest rate dates used, and how many rows were
     * converted with a rate older than `fx.rates.stale_after_days` for their own date.
     *
     * @return array{reporting_currency: string, includes_converted: bool, currencies: list<string>, stale: bool, withheld_rows: int,
     *   withheld_currencies: list<string>, by_currency: list<array{currency: ?string, converted_rows: int, withheld_rows: int, stale_rows: int, first_rate_date: ?string, last_rate_date: ?string}>,
     *   rates_page: string}
     */
    public function fxCoverage(Carbon $from, Carbon $to): array
    {
        $staleDays = CurrencyConverter::staleAfterDays();
        $rows = $this->base($from, $to)
            ->whereIn('metric_key', ['spend', 'revenue'])
            ->whereNotNull('original_amount')
            ->selectRaw('UPPER(original_currency) AS currency')
            ->selectRaw('COUNT(*) FILTER (WHERE value IS NOT NULL) AS converted_rows')
            ->selectRaw('COUNT(*) FILTER (WHERE value IS NULL) AS withheld_rows')
            ->selectRaw("COUNT(*) FILTER (WHERE value IS NOT NULL AND rate_date IS NOT NULL AND rate_source NOT LIKE 'official-peg%' AND rate_source <> 'identity' AND metric_date - rate_date > {$staleDays}) AS stale_rows")
            ->selectRaw('MIN(rate_date) FILTER (WHERE value IS NOT NULL) AS first_rate_date')
            ->selectRaw('MAX(rate_date) FILTER (WHERE value IS NOT NULL) AS last_rate_date')
            ->groupByRaw('UPPER(original_currency)')
            ->get();

        $reporting = ReportingCurrency::DEFAULT;
        $by = $rows->map(static fn ($r): array => [
            'currency' => $r->currency !== null ? (string) $r->currency : null,
            'converted_rows' => (int) $r->converted_rows,
            'withheld_rows' => (int) $r->withheld_rows,
            'stale_rows' => (int) $r->stale_rows,
            'first_rate_date' => $r->first_rate_date !== null ? Carbon::parse((string) $r->first_rate_date)->toDateString() : null,
            'last_rate_date' => $r->last_rate_date !== null ? Carbon::parse((string) $r->last_rate_date)->toDateString() : null,
        ])->sortBy(static fn (array $r): string => (string) $r['currency'])->values()->all();

        $converted = array_values(array_filter(array_map(static fn (array $r): ?string => $r['converted_rows'] > 0 ? $r['currency'] : null, $by)));
        $withheld = array_values(array_filter(array_map(static fn (array $r): ?string => $r['withheld_rows'] > 0 ? ($r['currency'] ?? '?') : null, $by)));

        return [
            'reporting_currency' => $reporting,
            'includes_converted' => array_diff($converted, [$reporting]) !== [],
            'currencies' => $converted,
            'stale' => array_sum(array_column($by, 'stale_rows')) > 0,
            'withheld_rows' => (int) array_sum(array_column($by, 'withheld_rows')),
            'withheld_currencies' => $withheld,
            'by_currency' => $by,
            'rates_page' => FxConversion::RATES_PAGE,
        ];
    }

    private function base(Carbon $from, Carbon $to): Builder
    {
        $query = $this->baseIncludingDemo($from, $to);

        if ($this->excludesDemo()) {
            // Operational scope: the customer's own rows are the answer, and a seeded row added to
            // them is not a rounding error — it is invented money inside a real total.
            $query->where('daily_metrics.is_demo', false);
        }

        return $query->toBase();
    }

    /**
     * The same scope and window with NO demo policy — for counting what is actually there.
     *
     * @return \Illuminate\Database\Eloquent\Builder<DailyMetric>
     */
    private function baseIncludingDemo(Carbon $from, Carbon $to): mixed
    {
        return $this->scoped(DailyMetric::query())
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()]);
    }

    /**
     * Base sums, derived KPIs, and the annotations that say what they are worth.
     *
     * The values are NOT all floats and have not been since the money-truth keys arrived:
     * `money_original_currency` is a string, `spend_withheld_rows` an int, and since
     * AGGREGATION-TRUTH-001 the coverage blocks are nested arrays. The old `array<string, float>` was
     * describing an earlier version of this method, and widening it here is the type catching up with
     * the payload rather than being loosened to silence an analyser.
     *
     * @return array<string, mixed> base sums + derived KPIs + money-truth and coverage annotations
     */
    /**
     * What unit these rows' CONVERTED figures are actually in — three answers, not one.
     *
     * MONEY-USD-002. Every caller that needed this asked
     * `->whereNotNull('project_currency')->value('project_currency')`, which takes the FIRST row and
     * therefore cannot distinguish «these rows are all SAR» from «some are SAR and some are USD». It
     * silently picks one of several and states it as the unit, which is the same failure as a wrong
     * label: a total in two currencies is not a figure in either.
     *
     * `ReportingCurrency::DEFAULT` is USD and rows already normalised with `project_currency = SAR`
     * are deliberately NOT re-normalised yet — `metrics:renormalise-currency` is still pending — so a
     * project holding legacy rows is exactly where a stamped currency and its own figures disagree.
     *
     * Returns the currency when the rows agree on one, and null when there are no rows OR more than
     * one basis. A caller that must print a unit has to treat null as «cannot be stated», the way
     * `readMoney` treats a mixed scope, rather than choosing for the reader.
     *
     * @return array{currency: string|null, bases: int}
     */
    public function currencyBasis(Carbon $from, Carbon $to): array
    {
        $row = $this->base($from, $to)
            ->whereNotNull('project_currency')
            ->selectRaw('COUNT(DISTINCT project_currency) AS bases')
            ->selectRaw('MIN(project_currency) AS only_currency')
            ->first();

        $bases = (int) ($row->bases ?? 0);

        return [
            'currency' => $bases === 1 ? (string) $row->only_currency : null,
            'bases' => $bases,
        ];
    }

    public function totals(Carbon $from, Carbon $to): array
    {
        $select = array_merge(self::PIVOT, self::MONEY_TRUTH, self::REACH_TRUTH);

        $row = $this->base($from, $to)->selectRaw(implode(', ', array_map(
            fn ($expr, $alias) => "{$expr} AS {$alias}",
            $select,
            array_keys($select),
        )))->first();

        $out = $this->withPeriodReach($this->withDerived((array) $row), $this->base($from, $to), $from, $to);

        /*
         * AGGREGATION-TRUTH-001 — the figures above are a SUM of what arrived. This says whether what
         * arrived is everything that should have.
         *
         * It rides beside the numbers rather than changing them: a caller doing arithmetic still gets
         * a scalar, and a caller about to print «total spend» can ask whether it is entitled to that
         * word. Encoding the answer into the figure — as a null, or as a zero — is exactly how this
         * defect got in, because `COALESCE(SUM(value), 0)` is right about arithmetic and silent about
         * coverage, and the two needed separating rather than one of them being answered differently.
         *
         * `coverage` is scope-wide because the contributor question is: which PLATFORMS owed this
         * window figures. Per-metric support is a different question and `reportedKeysByProvider()`
         * already answers it.
         */
        $out['coverage'] = $this->coverage($from, $to);
        // Money inherits it. Named per metric because a caller reads one figure, not the payload.
        $out['spend_coverage'] = $out['coverage'];
        $out['revenue_coverage'] = $out['coverage'];

        return $out;
    }

    /**
     * PERF-RECOVERY-001 — `totals()` for every campaign of a {@see forCampaigns()} set, in one statement.
     *
     * For a caller that walks campaigns and reads their figures, which `totals()` costs about seven statements each (the demo check, the sums, the
     * delivery, and three coverage reads of the whole tenant). The sums and every derived KPI are the same ones through the same `PIVOT`, `MONEY_TRUTH` and
     * `withDerived()`, and a campaign with no row in the window gets what `totals()` says about it: zeros and null ratios, not a missing key.
     *
     * Two things are deliberately absent. `coverage` is not per campaign (see {@see coverageOfWindow()}). Reach is null, because reach is the one figure here
     * that reads a stored provider answer and, on a miss, queues a fetch to the provider: a caller of this method has no reader for it.
     *
     * The scope is `scoped()`, so tenant, account visibility and every other bound are the ones each single read had. An unset set throws rather than reading
     * every campaign.
     *
     * @return array<string, array<string, mixed>> campaign id => figures, for every id in the set
     */
    public function figuresByCampaign(Carbon $from, Carbon $to): array
    {
        $select = array_merge(self::PIVOT, self::MONEY_TRUTH);

        $rows = $this->campaignSetBase($from, $to)
            ->select('daily_metrics.unified_campaign_id')
            ->selectRaw(implode(', ', array_map(static fn ($e, $a) => "{$e} AS {$a}", $select, array_keys($select))))
            // ALERT-OBJECTIVE-RESULT-001 — which figures were SENT for each campaign, and by which platforms, in the same
            // statement: the sums above coalesce an absent metric to 0, and an unsent figure is «not reported», never «none».
            ->selectRaw("STRING_AGG(DISTINCT daily_metrics.metric_key, ',') AS _sent_keys")
            ->selectRaw("STRING_AGG(DISTINCT daily_metrics.provider, ',') AS _sent_providers")
            ->groupBy('daily_metrics.unified_campaign_id')
            ->get()
            ->keyBy(static fn ($r): string => (string) $r->unified_campaign_id);

        // OBJECTIVE-RESULT-001 — the objective each figure is judged by, read once for the whole set.
        // The tenant scope stays (the same one the figures were read under); a set may span projects.
        $objectives = UnifiedCampaign::query()->withoutGlobalScope(ProjectScope::class)->withTrashed()
            ->whereIn('id', (array) $this->campaignIds ?: ['00000000-0000-0000-0000-000000000000'])
            ->pluck('objective', 'id');

        $lpv = $this->landingPageViewState($from, $to);
        $platformSends = $this->metricsEachPlatformSends($rows->pluck('_sent_providers')->all(), $to);

        $out = [];
        foreach ((array) $this->campaignIds as $id) {
            $found = $rows->get($id);
            $row = $found === null ? [] : (array) $found;
            $sent = array_filter(explode(',', (string) ($row['_sent_keys'] ?? '')));
            foreach (array_filter(explode(',', (string) ($row['_sent_providers'] ?? ''))) as $provider) {
                $sent = [...$sent, ...($platformSends[$provider] ?? [])];
            }
            unset($row['_sent_keys'], $row['_sent_providers']);
            $figures = $this->withDerived($row);
            $objective = $objectives->get($id);
            $state = $lpv[$id] ?? null;
            $reported = [];
            foreach (array_keys(self::PIVOT) as $key) {
                $reported[$key] = in_array($key, $sent, true);
            }
            // Reach is null on this read (see above), so it is never the figure a result is judged on here.
            $reported['reach'] = false;
            $family = ObjectiveResult::familyOf($objective === null ? null : (string) $objective);
            $out[$id] = self::roasForSalesOnly($figures + ObjectiveResult::resolve(
                $family,
                $figures,
                // Every family is judged on what was SENT; landing page views only where they were measured.
                self::resultReported($reported, $state),
                ($state['partial'] ?? false) === true,
            ), $family->value);
        }

        return $out;
    }

    /** Set by `AlertEvaluator` for the length of one sweep; null everywhere else (no memo outside a sweep). */
    private static ?string $sweep = null;

    /** @var array<string, array<string, list<string>>> */
    private static array $sendsMemo = [];

    /** LINK-HEALTH-YESTERDAY-001 — one alert sweep reads the platforms' sent figures once; `$token` null ends it and clears the memo. */
    public static function sweep(?string $token): void
    {
        self::$sweep = $token;
        self::$sendsMemo = [];
    }

    /**
     * OBJECTIVE-GAPS-001 — a campaign's return on spend exists for the SALES family only.
     *
     * `withDerived()` computes ROAS for any row with revenue, so a traffic campaign that caught a few
     * sales — four Snapchat traffic campaigns on Production in one week — printed a ROAS in the campaign
     * table, the saved report and the ROAS-drop alert. ROAS belongs to the sales family only
     * ({@see ObjectiveResult}); every other family gets null, never 0 («does not apply» is not
     * «returned nothing»). Revenue stays: it is the platform's figure, only the ratio is withheld.
     *
     * @param  array<string, mixed>  $row
     * @return array<string, mixed>
     */
    public static function roasForSalesOnly(array $row, string $family): array
    {
        if ($family !== ObjectiveFamily::Sales->value && array_key_exists('roas', $row)) {
            $row['roas'] = null;
        }

        return $row;
    }

    /**
     * ALERT-OBJECTIVE-RESULT-001 — the figures each platform SENDS at all, learned from what it wrote for this tenant over the last
     * 90 days rather than from a hand-kept list that drifts from the connectors.
     *
     * Two different silences need telling apart. Meta drops a figure that is zero (`MetaConnector::mapInsightRow`), so a sales
     * campaign with no purchase has no `conversions` row — that absence IS a zero, because Meta does send conversions. Snapchat and
     * TikTok publish no engagement total and TikTok no installs at all; there the absence is «not reported», and a campaign judged
     * on that figure has no result to be zero. A figure counts as sent for a campaign when the campaign has a row of it, or when a
     * platform it ran on has written that figure for any campaign of this tenant in the lookback.
     *
     * @param  list<mixed>  $providerLists  comma lists of the platforms each campaign ran on
     * @return array<string, list<string>> provider → metric keys it sends
     */
    private function metricsEachPlatformSends(array $providerLists, Carbon $to): array
    {
        $providers = [];
        foreach ($providerLists as $list) {
            foreach (array_filter(explode(',', (string) $list)) as $provider) {
                $providers[$provider] = true;
            }
        }
        if ($providers === []) {
            return [];
        }
        // Inside one alert sweep the answer cannot change between rules: read it once per tenant, platform set and day.
        $memoKey = null;
        if (self::$sweep !== null) {
            ksort($providers);
            $memoKey = self::$sweep.'|'.app(TenantContext::class)->tenantId().'|'.implode(',', array_keys($providers)).'|'.$to->toDateString();
            if (isset(self::$sendsMemo[$memoKey])) {
                return self::$sendsMemo[$memoKey];
            }
        }

        $rows = DailyMetric::query()
            ->withoutGlobalScope(ProjectScope::class)
            ->whereIn('daily_metrics.provider', array_keys($providers))
            ->whereBetween('daily_metrics.metric_date', [$to->copy()->subDays(90)->toDateString(), $to->toDateString()])
            ->select('daily_metrics.provider', 'daily_metrics.metric_key')
            ->distinct()
            ->toBase()
            ->get();

        $out = [];
        foreach ($rows as $row) {
            $out[(string) $row->provider][] = (string) $row->metric_key;
        }

        if ($memoKey !== null) {
            self::$sendsMemo[$memoKey] = $out;
        }

        return $out;
    }

    /**
     * PERF-RECOVERY-001 — `timeseries()` for every campaign of a {@see forCampaigns()} set, in one statement: each campaign's days in date order, and no entry for
     * a campaign with none. The per-day contributor annotations and reach are absent, for the reasons on {@see figuresByCampaign()}.
     *
     * @return array<string, list<array<string, mixed>>>
     */
    public function timeseriesByCampaign(Carbon $from, Carbon $to): array
    {
        $rows = $this->campaignSetBase($from, $to)
            ->select('daily_metrics.unified_campaign_id', 'metric_date')
            ->selectRaw(implode(', ', array_map(static fn ($e, $a) => "{$e} AS {$a}", self::PIVOT, array_keys(self::PIVOT))))
            ->groupBy('daily_metrics.unified_campaign_id', 'metric_date')
            ->orderBy('metric_date')
            ->get();

        $out = [];
        foreach ($rows as $r) {
            $out[(string) $r->unified_campaign_id][] = ['date' => Carbon::parse($r->metric_date)->toDateString()] + $this->withDerived((array) $r);
        }

        return $out;
    }

    /**
     * Who owed this window figures: the block `totals()` carries as `coverage`.
     *
     * Public for a caller reading many campaigns, because the answer is about the scope's PROJECTS and never about a campaign: every `totals()` of a campaign in one
     * `acrossProjects()` read carries the same block for the same window. One read, not one per campaign.
     *
     * @return array<string, mixed>
     */
    public function coverageOfWindow(Carbon $from, Carbon $to): array
    {
        return $this->coverage($from, $to);
    }

    /**
     * The window's rows for a campaign set, under the demo policy each campaign would get on its own.
     *
     * {@see excludesDemo()} decides per SCOPE, and a single-campaign read's scope is that campaign: a campaign holding any visible live row has its demo rows left out,
     * and one holding only demo rows is exactly those rows. Deciding once for the whole set would drop a demo-only campaign the moment a live one sat beside it.
     */
    private function campaignSetBase(Carbon $from, Carbon $to): Builder
    {
        if ($this->campaignIds === null) {
            throw new LogicException('A per-campaign read needs forCampaigns(); it does not mean every campaign.');
        }

        // Date-independent, like excludesDemo(), so asked once per aggregator however many windows it reads. forCampaigns() resets it.
        $demoOnly = $this->demoOnlyCampaigns ??= array_values(array_diff(
            $this->campaignIds,
            $this->scoped(DailyMetric::query())
                ->where('daily_metrics.is_demo', false)
                ->distinct()
                ->pluck('daily_metrics.unified_campaign_id')
                ->map(static fn (mixed $id): string => (string) $id)
                ->all(),
        ));

        return $this->baseIncludingDemo($from, $to)
            ->where(static fn ($q) => $q->where('daily_metrics.is_demo', false)
                ->when($demoOnly !== [], static fn ($w) => $w->orWhereIn('daily_metrics.unified_campaign_id', $demoOnly)))
            ->toBase();
    }

    /** @var list<string>|null memo for {@see campaignSetBase()} */
    private ?array $demoOnlyCampaigns = null;

    /**
     * Who owed this window figures, and what state each of them is actually in.
     *
     * @return array<string, mixed>
     */
    /**
     * BUDGET-PACING-COVERAGE-001 — the day the window is actually measured through, when that is
     * earlier than today.
     *
     * Pacing divided spend by the days elapsed up to TODAY. A platform that had reported through the
     * 27th of a window still running on the 10th therefore paced seventeen days of money over thirty
     * and projected a month that could not be reached — «under budget» on the one screen that
     * exists to warn of the opposite. Where the window's coverage is partial and every contributor
     * that stopped short stopped on the same date, that date is the honest end of «elapsed». Where
     * they disagree, or nothing is partial, null: today stands, as before.
     */
    public function pacedThrough(Carbon $from, Carbon $to, Carbon $today): ?string
    {
        $coverage = $this->coverage($from, $to);
        if (($coverage['state'] ?? 'complete') !== 'partial') {
            return null;
        }
        $dates = array_values(array_unique(array_filter(array_map(
            static fn (string $c): ?string => $coverage['reported_through'][$c] ?? null,
            (array) ($coverage['partial_contributors'] ?? []),
        ))));
        if (count($dates) !== 1) {
            return null;
        }
        $through = Carbon::parse($dates[0])->startOfDay();

        // `min()` hands back the caller's own `$to` when it is the earlier one, so the copy comes after it: `startOfDay()` on that
        // instance moved an alert sweep's clock to midnight for every rule and every ledger stamp that followed.
        return $through->lt($today->copy()->min($to)->copy()->startOfDay()) ? $through->toDateString() : null;
    }

    private function coverage(Carbon $from, Carbon $to): array
    {
        $tenantId = app(TenantContext::class)->tenantId();

        if ($tenantId === null) {
            // No tenant in context — a platform-level read. Nothing is claimed rather than guessed.
            return AggregateCoverage::complete()->toArray();
        }

        $scope = $this->coverageScope();

        if ($scope === 'none') {
            // SEC-CLUSTER-2 — a scope that cannot be stated names no contributor, rather than reading the tenant.
            return AggregateCoverage::complete()->toArray();
        }

        return app(ContributorCoverage::class)->forWindow(
            $tenantId,
            /*
             * One project or none. A multi-project scope (the Client Command Center) spans several
             * lifecycles at once, and answering «is this partial» across them would need a per-project
             * answer rolled up — which is a real question and not this commit's. Passing null keeps
             * the coverage scope-wide for the tenant rather than silently attributing one project's
             * gaps to another's total.
             */
            $scope['single'],
            $from,
            $to,
            $this->providers,
            $scope['list'],
        )->toArray();
    }

    /**
     * SEC-CLUSTER-2 — which projects the coverage block may speak about.
     *
     * The explicit list when the read carries one (a client across its projects: its OWN projects, not the
     * tenant's), else the active project, else — only for an explicit `acrossProjects()` internal read —
     * the whole tenant. Anything else cannot state a scope and says nothing.
     *
     * @return array{single: ?string, list: ?list<string>}|'none'
     */
    private function coverageScope(): array|string
    {
        if ($this->projectIds !== null) {
            return ['single' => null, 'list' => array_values($this->projectIds)];
        }

        $active = app(ProjectContext::class)->projectId();

        if ($active !== null) {
            return ['single' => $active, 'list' => null];
        }

        return $this->acrossProjects ? ['single' => null, 'list' => null] : 'none';
    }

    /**
     * Which base metrics any platform actually sent in this window — UX-METRICS-001.
     *
     * `PIVOT` coalesces every sum to `0`, which is right for arithmetic and wrong for a KPI card: a
     * platform that does not count landing-page views and a platform that counted none of them both
     * produce «0», and a reader looking at «Landing page views 0» beside forty thousand impressions
     * concludes the campaign is broken. FUNNEL-NULL-001 fixed exactly this for the funnel by
     * dropping the COALESCE; the totals cannot follow it there without changing what every surface
     * that sums them receives, so the distinction is published BESIDE the figures instead.
     *
     * `true` means at least one row for that key exists in the window, so a zero is measured.
     * `false` means nothing was ever sent, and the card must say so rather than print a zero.
     * Derived ratios are absent from this map on purpose: they are computed, never sent, and their
     * own `null` already carries «there was no denominator».
     *
     * @return array<string, bool>
     */
    /**
     * Whether this SCOPE holds any metric row at all in the window.
     *
     * Separate from `reportedKeys()` on purpose, and asked before it. That method answers «which
     * metric keys are present», which is a question about the platform — and over an empty scope it
     * answers every key false, which a reader renders as «the platform does not report this». An
     * empty scope has no standing to say anything about a connector.
     *
     * `exists()` rather than a count: the caller only needs to know whether to speak.
     */
    /**
     * HEADLINE-SCOPE-001 — the distinct objective families the rows in this scope belong to.
     *
     * Derived through `CampaignObjective::family()`, the same mapping the campaign breakdown uses,
     * so «what family is this campaign» has one answer in the codebase and not two.
     *
     * @return list<string>
     */
    public function objectiveFamiliesInScope(Carbon $from, Carbon $to): array
    {
        $objectives = $this->base($from, $to)
            ->join('unified_campaigns', 'unified_campaigns.id', '=', 'daily_metrics.unified_campaign_id')
            ->distinct()
            ->pluck('unified_campaigns.objective');

        $families = [];
        foreach ($objectives as $objective) {
            $family = $objective === null
                ? ObjectiveFamily::Unknown
                : (CampaignObjective::tryFrom((string) $objective)?->family() ?? ObjectiveFamily::Unknown);

            $families[$family->value] = true;
        }

        return array_keys($families);
    }

    public function hasRows(Carbon $from, Carbon $to): bool
    {
        return $this->base($from, $to)->exists();
    }

    /**
     * LEADS-ALL-SOURCES-001 — `leads` in the totals includes `form_leads` (see `withDerived`), so a native form the platform reported makes
     * «العملاء المحتملون» a reported figure too, never «not sent» beside a real count.
     *
     * @param  array<string,bool>  $reported
     * @return array<string,bool>
     */
    private static function leadsReportedWithForms(array $reported): array
    {
        if (($reported['form_leads'] ?? false) === true) {
            $reported['leads'] = true;
        }

        return $reported;
    }

    public function reportedKeys(Carbon $from, Carbon $to): array
    {
        $present = $this->base($from, $to)
            ->distinct()
            ->pluck('metric_key')
            ->map(static fn ($k): string => (string) $k)
            ->all();

        $out = [];
        foreach (array_keys(self::PIVOT) as $key) {
            $out[$key] = in_array($key, $present, true);
        }
        $out = self::leadsReportedWithForms($out);

        return $this->withReachReported($out, $this->base($from, $to), $from, $to);
    }

    /**
     * The same answer, per CAMPAIGN — because a card leads with one campaign's own result.
     *
     * `byCampaign()` sums with `COALESCE(..., 0)`, so a metric no platform ever sent for a campaign
     * arrives as `0`, indistinguishable from a real measurement of none. A card leading a leads
     * campaign with «العملاء المحتملون 0» when the connector has never sent a lead is the dashboard's
     * coalesced-zero defect one grain down — and on the screen where somebody decides whether to keep
     * paying for that campaign.
     *
     * @return array<string, array<string,bool>> campaign id → metric key → was it ever sent
     */
    public function reportedKeysByCampaign(Carbon $from, Carbon $to, ?array $deliveries = null): array
    {
        $rows = $this->base($from, $to)
            ->select('unified_campaign_id', 'metric_key')
            ->distinct()
            ->get();

        $out = [];
        foreach ($rows as $row) {
            if ($row->unified_campaign_id === null) {
                continue;
            }

            $out[(string) $row->unified_campaign_id][(string) $row->metric_key] = true;
        }

        foreach ($out as $campaign => $present) {
            foreach (array_keys(self::PIVOT) as $key) {
                $out[$campaign][$key] = $present[$key] ?? false;
            }
            $out[$campaign] = self::leadsReportedWithForms($out[$campaign]);
        }

        return $this->withReachReportedPerCampaign($out, $from, $to, $deliveries);
    }

    /**
     * The (account, external campaign) pairs each platform's rows came from, in ONE read.
     *
     * @param  list<string>  $providers
     * @return array<string, list<array{account: string, campaign: string|null}>>
     */
    private function deliveriesByProvider(Carbon $from, Carbon $to, array $providers): array
    {
        $out = [];
        foreach ($this->base($from, $to)
            ->whereIn('daily_metrics.provider', $providers)
            ->select('daily_metrics.provider', 'daily_metrics.external_account_id', 'daily_metrics.external_campaign_id')
            ->distinct()
            ->get() as $d) {
            $out[(string) $d->provider][] = [
                'account' => (string) $d->external_account_id,
                'campaign' => $d->external_campaign_id === null ? null : (string) $d->external_campaign_id,
            ];
        }

        return $out;
    }

    /**
     * The (account, external campaign) pairs of each (account, platform) row, in ONE read.
     *
     * @param  list<string>  $accounts
     * @return array<string, list<array{account: string, campaign: string|null}>> keyed «account id|provider»
     */
    private function deliveriesByAccount(Carbon $from, Carbon $to, array $accounts): array
    {
        $out = [];
        foreach ($this->base($from, $to)
            ->whereIn('daily_metrics.external_account_id', $accounts)
            ->select('daily_metrics.external_account_id', 'daily_metrics.provider', 'daily_metrics.external_campaign_id')
            ->distinct()
            ->get() as $d) {
            $out[$d->external_account_id.'|'.$d->provider][] = [
                'account' => (string) $d->external_account_id,
                'campaign' => $d->external_campaign_id === null ? null : (string) $d->external_campaign_id,
            ];
        }

        return $out;
    }

    /**
     * `withReachReported()` for every campaign at once — PERF-RECOVERY-001.
     *
     * It ran inside the loop above: one reach aggregate per campaign, and for each campaign whose reach is not one provider grain, one
     * delivery list on top (80 and 62 runs on Production for a single link). The aggregate is a function of the campaign's own rows, so
     * one `GROUP BY` returns the same row for each; the delivery list is the (account, campaign) pairs of the same rows, one read for all.
     * Each campaign then asks exactly what it asked before, of the same inputs, through the same rule.
     *
     * @param  array<string, array<string,bool>>  $reported  campaign id → metric key → was it ever sent
     * @param  array<string, list<array{account: string, campaign: string|null}>>|null  $deliveries  campaign id → delivery, when the caller already holds it
     * @return array<string, array<string,bool>>
     */
    private function withReachReportedPerCampaign(array $reported, Carbon $from, Carbon $to, ?array $deliveries): array
    {
        $wanted = array_keys(array_filter($reported, static fn (array $map): bool => ($map['reach'] ?? false) === true));

        if ($wanted === []) {
            return $reported;
        }

        $stats = [];
        foreach ($this->base($from, $to)
            ->whereIn('daily_metrics.unified_campaign_id', $wanted)
            ->groupBy('daily_metrics.unified_campaign_id')
            ->selectRaw('daily_metrics.unified_campaign_id AS campaign_id')
            ->selectRaw(implode(', ', array_map(
                static fn ($e, $a) => "{$e} AS {$a}",
                [...self::REACH_TRUTH, 'impressions' => "COALESCE(SUM(value) FILTER (WHERE metric_key = 'impressions'), 0)"],
                [...array_keys(self::REACH_TRUTH), 'impressions'],
            )))
            ->get() as $row) {
            $stats[(string) $row->campaign_id] = (array) $row;
        }

        $needDelivery = array_values(array_filter($wanted, fn (string $campaign): bool => ! self::reachIsProviderDeduplicated($stats[(string) $campaign] ?? [])));

        if ($needDelivery !== [] && $deliveries === null) {
            $deliveries = $this->deliveriesByCampaign($from, $to, $needDelivery);
        }

        foreach ($wanted as $campaign) {
            $campaign = (string) $campaign;
            $row = $stats[$campaign] ?? [];

            $reported[$campaign]['reach'] = self::reachIsProviderDeduplicated($row)
                // REACH-PERIOD-001 — or the provider answered for exactly this window.
                || app(PeriodReachReader::class)->forScope($deliveries[$campaign] ?? [], (float) ($row['impressions'] ?? 0), $from, $to) !== null;
        }

        return $reported;
    }

    /**
     * The (account, external campaign) pairs each unified campaign's rows came from, in ONE read.
     *
     * @param  list<string>|null  $campaigns  only these campaigns; null = every campaign in the scope
     * @return array<string, list<array{account: string, campaign: string|null}>>
     */
    private function deliveriesByCampaign(Carbon $from, Carbon $to, ?array $campaigns = null): array
    {
        $query = $this->base($from, $to)
            ->select('daily_metrics.unified_campaign_id', 'daily_metrics.external_account_id', 'daily_metrics.external_campaign_id')
            ->distinct();

        if ($campaigns !== null) {
            $query->whereIn('daily_metrics.unified_campaign_id', $campaigns);
        }

        $out = [];
        foreach ($query->get() as $d) {
            $out[(string) $d->unified_campaign_id][] = [
                'account' => (string) $d->external_account_id,
                'campaign' => $d->external_campaign_id === null ? null : (string) $d->external_campaign_id,
            ];
        }

        return $out;
    }

    /**
     * The same answer, per platform — because «reported» is a fact about a CONNECTOR, not a scope.
     *
     * Meta publishes reach and X does not. A scope-wide map says reach was reported, so an X page
     * showing the coalesced `0` would state that an X campaign reached nobody. The distinction only
     * exists per provider, which is where the question is actually asked.
     *
     * @return array<string, array<string,bool>> provider → metric key → was it ever sent
     */
    public function reportedKeysByProvider(Carbon $from, Carbon $to): array
    {
        $rows = $this->base($from, $to)
            ->select('provider', 'metric_key')
            ->distinct()
            ->get();

        $out = [];
        foreach ($rows as $row) {
            $out[(string) $row->provider][(string) $row->metric_key] = true;
        }

        foreach ($out as $provider => $present) {
            foreach (array_keys(self::PIVOT) as $key) {
                $out[$provider][$key] = $present[$key] ?? false;
            }
            $out[$provider] = self::leadsReportedWithForms($out[$provider]);
            $out[$provider] = $this->withReachReported($out[$provider], $this->base($from, $to)->where('daily_metrics.provider', $provider), $from, $to);
        }

        return $out;
    }

    /**
     * REPORT-OBJECTIVE-005 — what the single «conversions» figure above actually is.
     *
     * `SUM(conversions)` over more than one platform is the sum of each platform's own claim, and
     * those claims OVERLAP: a sale a shopper clicked from Snapchat on Tuesday and from Meta on
     * Thursday is reported in full by both. There is no shared key that would let us prove two
     * conversions are one sale — conversion payloads carry no order id — so the sum cannot be
     * deduplicated, and it is NOT a count of unique orders.
     *
     * The figure is not removed. It is the only conversion number available before a store is
     * connected, it is what every platform optimises against, and deleting it would leave the
     * dashboard with nothing to say. What was missing was the sentence beside it — the contract is
     * explicit that per-platform figures may be shown but «never summed into unique unified orders»,
     * and an unlabelled total is read as exactly that.
     *
     * Returned in the PAYLOAD rather than added by each page, so a surface cannot print the number
     * while forgetting the caveat. One platform contributing means no overlap is possible, and the
     * basis says so instead of warning about a risk that does not exist.
     *
     * Deliberately NOT a key inside `totals()`. That map is metrics, and every key in it is asserted
     * against the canonical catalogue — a provenance field smuggled in there would either fail that
     * guard or force it to be loosened, and the guard is worth more than the convenience.
     *
     * @return array<string,mixed>
     */
    public function conversionsBasis(Carbon $from, Carbon $to): array
    {
        $providers = $this->base($from, $to)
            ->where('metric_key', 'conversions')
            ->where('value', '>', 0)
            ->distinct()
            ->pluck('provider')
            ->map(static fn ($p): string => AdPlatforms::canonical((string) $p))
            ->unique()
            ->values()
            ->all();

        $overlapping = count($providers) > 1;

        return [
            'source' => 'platform_reported',
            'label_ar' => 'ما أبلغت به المنصات',
            'label_en' => 'Platform-Reported',
            'providers' => AdPlatforms::sort($providers),
            'may_double_count' => $overlapping,
            'is_unique_order_count' => false,
            'note_ar' => $overlapping
                ? 'مجموع ما أبلغت به '.count($providers).' منصات، وليس عدد طلبات فريدة — البيعة الواحدة قد تُبلَّغ من أكثر من منصة.'
                : 'ما أبلغت به المنصة عن التحويلات التي تعتقد أن إعلانها تسبب بها.',
            'note_en' => $overlapping
                ? 'The sum of what '.count($providers).' platforms each reported — not a count of unique orders, because one sale can be reported by more than one platform.'
                : 'What the platform reported for the conversions it believes its ads caused.',
        ];
    }

    /** @return list<array<string, mixed>> one row per provider, ordered by spend desc, with share of spend. */
    /**
     * ANALYTICS-PROVENANCE-001 — whether the figures in scope are real, demo, or both.
     *
     * Every metric surface rendered `<DemoBadge />` unconditionally, so a project syncing live
     * Snapchat spend was labelled «بيانات تجريبية · Demo» beside its own real money. A badge that is
     * always on says nothing, and this one says something false: it is the product's promise that a
     * figure is NOT a customer's real spend.
     *
     * `is_demo` is on every row already and is what the demo seeder sets, so the answer is a count
     * rather than an inference from environment or a frontend constant — neither of which knows
     * whose rows these are.
     *
     * `mixed` is reported rather than resolved. A project holding both is a real state, and choosing
     * one label for it would hide demo rows inside a live total, which is the leak this exists to
     * make visible.
     *
     * @return array{source:'live'|'demo'|'mixed'|'none', live_rows:int, demo_rows:int}
     */
    public function provenance(Carbon $from, Carbon $to): array
    {
        $row = $this->baseIncludingDemo($from, $to)->toBase()
            ->selectRaw('COUNT(*) FILTER (WHERE daily_metrics.is_demo = false) AS live_rows')
            ->selectRaw('COUNT(*) FILTER (WHERE daily_metrics.is_demo = true) AS demo_rows')
            ->first();

        $live = (int) ($row->live_rows ?? 0);
        $demo = (int) ($row->demo_rows ?? 0);

        return [
            'source' => match (true) {
                $live > 0 && $demo > 0 => 'mixed',
                $demo > 0 => 'demo',
                $live > 0 => 'live',
                default => 'none',
            },
            'live_rows' => $live,
            'demo_rows' => $demo,
        ];
    }

    public function byProvider(Carbon $from, Carbon $to): array
    {
        $rows = $this->base($from, $to)
            ->select('provider')
            /*
             * MONEY-TRUTH-002 — provenance per ROW, not only on the grand total.
             *
             * `totals()` learned to carry the withheld amounts; these breakdowns did not, so platform
             * comparison and campaign ranking still received a coalesced 0 with nothing to say it was
             * withheld. The same lie, one level down: a platform that spent 4,128.93 USD ranked as
             * having spent nothing, beneath a summary card showing the real figure.
             */
            ->selectRaw(implode(', ', array_map(
                fn ($e, $a) => "{$e} AS {$a}",
                array_merge(self::PIVOT, self::MONEY_TRUTH, self::REACH_TRUTH),
                array_keys(array_merge(self::PIVOT, self::MONEY_TRUTH, self::REACH_TRUTH)),
            )))
            ->groupBy('provider')
            ->get();

        /*
         * PERF-RECOVERY-001 — the delivery of every platform that needs one, read once.
         *
         * `withPeriodReach()` read it per platform row, and this method runs for the window and again for the one before it.
         */
        $derived = $rows->map(fn ($r): array => $this->withDerived((array) $r))->all();
        $needing = [];
        foreach ($rows as $i => $r) {
            if (($derived[$i]['reach'] ?? null) === null) {
                $needing[] = (string) $r->provider;
            }
        }
        $deliveries = $needing === [] ? [] : $this->deliveriesByProvider($from, $to, $needing);

        $rows = $rows
            ->map(fn ($r, $i) => ['provider' => $r->provider] + $this->withPeriodReachFor(
                $derived[$i],
                $deliveries[(string) $r->provider] ?? [],
                $from,
                $to,
            ) + SiblingRounding::exact($r))
            ->all();

        // MONEY-RECON-RUNGS-001 — the platforms add up to the project's total to the cent; see SiblingRounding.
        $rows = SiblingRounding::apportion($rows);

        /*
         * AGGREGATION-TRUTH-001 — a share of nothing is not zero.
         *
         * The denominator was `array_sum(...) ?: 1`, so a window with no spend recorded — before the
         * campaigns started, a sync that has not landed, spend the money contract withheld — divided
         * by one riyal and every platform reported a share of exactly 0%. «This platform contributed
         * nothing» is a definite claim; the truth is that there is nothing to take a share OF, and
         * the reader has to be told that rather than shown a bar at zero.
         *
         * Same fabricated denominator as the printed budget table's `Math.max(1, budget)`, and the
         * same lie: an absence dressed as a measurement.
         */
        $totalSpend = array_sum(array_column($rows, 'spend'));
        foreach ($rows as &$r) {
            $r['spend_share'] = $totalSpend > 0 ? round(((float) ($r['spend'] ?? 0)) / $totalSpend, 4) : null;
        }
        /*
         * Spend, and then the provider — ENTITY-RELEVANCE-ORDERING-001.
         *
         * This was `$b['spend'] <=> $a['spend']` and nothing else. Every platform that spent the same
         * compared equal, which on a project before it starts is all of them, and this query has no
         * `ORDER BY` to fall back on. See `orderBySpendThen()` for why a stable sort downstream does
         * not rescue it.
         */
        $rows = self::orderBySpendThen($rows, 'provider');

        return $rows;
    }

    /**
     * ANALYTICS-DRILLDOWN-001 — the ACCOUNT rung, between the platform and its campaigns.
     *
     * The drill-down read Platform → Campaign, skipping the level an operator actually manages: a
     * customer can hold several Snapchat ad accounts, and «Snapchat spent X» is not an answer when
     * two accounts run different countries out of different budgets.
     *
     * Grouped on `daily_metrics.external_account_id`, which is the account the row was INGESTED for,
     * so this is a real attribution rather than a guess from the campaign's name or the connection.
     * The name is joined from `external_accounts` rather than stored here, for the same reason the
     * entity grain joins it: a renamed account must not need its metrics rewritten.
     *
     * @return list<array<string, mixed>> one row per ad account
     */
    public function byAccount(Carbon $from, Carbon $to): array
    {
        $select = array_merge(self::PIVOT, self::MONEY_TRUTH, self::REACH_TRUTH);

        $rows = $this->base($from, $to)
            ->select('daily_metrics.external_account_id as account_id', 'daily_metrics.provider')
            ->selectRaw(implode(', ', array_map(
                static fn ($expr, $alias) => "{$expr} AS {$alias}",
                $select,
                array_keys($select),
            )))
            ->groupBy('daily_metrics.external_account_id', 'daily_metrics.provider')
            ->get();

        $names = ExternalAccount::withoutGlobalScopes()
            ->whereIn('id', $rows->pluck('account_id')->filter()->all())
            ->pluck('name', 'id');

        /*
         * PERF-RECOVERY-001 — the delivery of every account row that needs one, in one read rather than one per row.
         */
        $derived = $rows->map(fn ($r): array => $this->withDerived((array) $r))->all();
        $needing = [];
        foreach ($rows as $i => $r) {
            if (($derived[$i]['reach'] ?? null) === null && $r->account_id !== null) {
                $needing[] = (string) $r->account_id;
            }
        }
        $deliveries = $needing === [] ? [] : $this->deliveriesByAccount($from, $to, array_values(array_unique($needing)));

        $rows = $rows->map(fn ($r, $i): array => [
            'account_id' => $r->account_id === null ? null : (string) $r->account_id,
            'provider' => $r->provider,
            /*
             * Null rather than a placeholder when the account has been removed since the rows were
             * ingested — «Unknown account» would hide that the account is gone, and its spend is
             * still real and still has to be shown somewhere.
             */
            'account_name' => $r->account_id === null ? null : ($names[$r->account_id] ?? null),
        ] + (($derived[$i]['reach'] ?? null) === null && $r->account_id === null
            // An unattributed row has no account to batch on; it keeps the per-row read it always had.
            ? $this->withPeriodReach($derived[$i], $this->base($from, $to)->where('daily_metrics.external_account_id', $r->account_id)->where('daily_metrics.provider', $r->provider), $from, $to)
            : $this->withPeriodReachFor($derived[$i], $deliveries[$r->account_id.'|'.$r->provider] ?? [], $from, $to)) + SiblingRounding::exact($r))->all();

        // MONEY-RECON-RUNGS-001 — the accounts add up to the project's total to the cent; see SiblingRounding.
        $rows = SiblingRounding::apportion($rows);

        /*
         * ENTITY-RELEVANCE-ORDERING-001 — this returned rows in NO stated order at all.
         *
         * `GROUP BY` carries no `ORDER BY`, and PostgreSQL promises nothing about what comes back, so
         * «what moved between the accounts» — the tab's own question — was answered in whatever order
         * the database happened to produce, and could answer it differently on two identical
         * requests. The campaign breakdown has had a total order since that was found there; this one
         * never got it.
         *
         * Spend first and then the account id, for the reason `orderBySpendThen()` gives: an id is
         * deterministic where a name can be renamed between two requests that should have agreed, and
         * two accounts may legitimately share a name.
         */
        return self::orderBySpendThen($rows, 'account_id');
    }

    /**
     * ACCOUNTS-PULSE-001 — is each ad account running or stopped, and what did its days look like.
     *
     * Owner, 2026-11-21: the accounts page read as a bare table — «شغالة والا واقفة» could not be answered from
     * it. This is the one read behind the answer, in four grouped queries for the whole estate rather than one
     * per account:
     *
     *  1. the daily series inside the chosen window (shape only — the money figures stay in `byAccount()`),
     *  2. the last day each account spent, over the last 30 days whatever the window (silence is the question),
     *  3. the platform campaigns under each account, normalised through {@see CampaignStatus::fromProvider()},
     *  4. the account's own row: what the platform said about it and how its last data refresh went.
     *
     * The state is decided here, once, by priority: a broken connection is never hidden behind «stopped»,
     * an account the platform switched off is never shown as merely quiet, and «running» is the one rule of
     * the whole product (DELIVERY-RULE-7D-001): spend in the last 7 days — a campaign the platform still calls
     * active but that spent nothing is not running. Nothing is guessed: an account the platform never
     * described is judged on its campaigns and its spend alone.
     *
     * @return list<array<string, mixed>>
     */
    public function accountPulse(Carbon $from, Carbon $to): array
    {
        $daily = $this->base($from, $to)
            ->select('daily_metrics.external_account_id as account_id', 'daily_metrics.provider', 'metric_date')
            ->selectRaw(self::PIVOT['spend'].' AS spend, '.self::PIVOT['clicks'].' AS clicks, '.self::PIVOT['impressions'].' AS impressions')
            ->groupBy('daily_metrics.external_account_id', 'daily_metrics.provider', 'metric_date')
            ->orderBy('metric_date')
            ->get();

        $today = Carbon::today();
        $lastSpend = $this->base($today->copy()->subDays(30), $today)
            ->where('metric_key', 'spend')
            ->where('value', '>', 0)
            ->select('daily_metrics.external_account_id as account_id', 'daily_metrics.provider')
            ->selectRaw('MAX(metric_date) AS last_date')
            ->groupBy('daily_metrics.external_account_id', 'daily_metrics.provider')
            ->get();

        $out = [];
        $key = static fn ($id, $provider): string => ((string) ($id ?? '')).'|'.(string) $provider;
        $touch = static function (array &$out, string $k, $id, $provider): void {
            $out[$k] ??= ['account_id' => $id === null ? null : (string) $id, 'provider' => (string) $provider, 'daily' => [], 'last_spend_date' => null];
        };

        foreach ($daily as $r) {
            $k = $key($r->account_id, $r->provider);
            $touch($out, $k, $r->account_id, $r->provider);
            $out[$k]['daily'][] = [
                'date' => Carbon::parse($r->metric_date)->toDateString(),
                'spend' => round((float) $r->spend, 2),
                'clicks' => (int) $r->clicks,
                'impressions' => (int) $r->impressions,
            ];
        }
        foreach ($lastSpend as $r) {
            $k = $key($r->account_id, $r->provider);
            $touch($out, $k, $r->account_id, $r->provider);
            $out[$k]['last_spend_date'] = Carbon::parse($r->last_date)->toDateString();
        }

        $ids = array_values(array_filter(array_map(static fn (array $row) => $row['account_id'], $out)));

        $campaigns = [];
        if ($ids !== []) {
            ExternalCampaign::query()
                ->when($this->acrossProjects, fn ($q) => $q->withoutGlobalScope(ProjectScope::class))
                ->whereIn('external_account_id', $ids)
                ->whereNull('unlinked_at')
                ->selectRaw('external_account_id, status, COUNT(*) AS n')
                ->groupBy('external_account_id', 'status')
                ->toBase()
                ->get()
                ->each(static function ($r) use (&$campaigns): void {
                    $state = CampaignStatus::fromProvider($r->status === null ? null : (string) $r->status);
                    $bucket = match ($state) {
                        CampaignStatus::Active => 'active',
                        CampaignStatus::Paused, CampaignStatus::Pending, CampaignStatus::Draft => 'paused',
                        default => 'ended',
                    };
                    $campaigns[(string) $r->external_account_id][$bucket] = ($campaigns[(string) $r->external_account_id][$bucket] ?? 0) + (int) $r->n;
                });
        }

        $accounts = $ids === [] ? collect() : ExternalAccount::withoutGlobalScopes()
            ->whereIn('id', $ids)
            ->get(['id', 'external_id', 'name', 'currency', 'timezone', 'status', 'access_lost_at', 'last_synced_at', 'last_sync_attempt_at', 'last_sync_error_category'])
            ->keyBy('id');

        // DELIVERY-RULE-2D-001 — «running» is the one rule: spend today or yesterday ({@see DeliveryState}).
        $recent = app(DeliveryState::class)->runningFrom();

        foreach ($out as $k => $row) {
            $a = $row['account_id'] === null ? null : $accounts->get($row['account_id']);
            $c = $row['account_id'] === null ? [] : ($campaigns[$row['account_id']] ?? []);

            $platformStatus = $a?->status === null ? null : strtolower((string) $a->status);
            $switchedOff = $platformStatus !== null && preg_match('/inactive|disable|closed|suspend|cancel|removed|unsettled|risk/', $platformStatus) === 1;
            $lastOk = $a?->last_synced_at;
            $lastTry = $a?->last_sync_attempt_at;
            $refreshFailed = $a !== null && $a->last_sync_error_category !== null && ($lastOk === null || ($lastTry !== null && $lastTry->greaterThan($lastOk)));
            $connectionLost = $a?->access_lost_at !== null;
            $spentRecently = $row['last_spend_date'] !== null && $row['last_spend_date'] >= $recent;

            $state = match (true) {
                $connectionLost || $refreshFailed => 'error',
                $switchedOff => 'disabled',
                $spentRecently => 'running',
                default => 'stopped',
            };

            $out[$k] += [
                'state' => $state,
                'active_campaigns' => $c['active'] ?? 0,
                'paused_campaigns' => $c['paused'] ?? 0,
                'ended_campaigns' => $c['ended'] ?? 0,
                'platform_status' => $platformStatus,
                'external_id' => $a?->external_id,
                // The account's own currency, as the platform names it — a label, not the unit of `daily` (that is the project's).
                'account_currency' => $a?->currency,
                'timezone' => $a?->timezone,
                'last_synced_at' => $lastOk?->toIso8601String(),
                'last_sync_attempt_at' => $lastTry?->toIso8601String(),
                'sync_error' => $connectionLost ? 'access_lost' : ($refreshFailed ? (string) $a?->last_sync_error_category : null),
            ];
        }

        return array_values($out);
    }

    /** @return list<array<string, mixed>> one row per unified campaign (id/name/provider) ranked by spend. */
    /**
     * CAMPAIGN-020: side-by-side comparison of a chosen set of campaigns over one window.
     *
     * Every campaign is measured with the SAME sums and the SAME derived-KPI formulas as the rest of the
     * engine — there is no parallel comparison maths. Each row carries its own objective so the UI can
     * refuse to blend KPIs across different objectives, and the daily series / platform split / top
     * creatives are each fetched in ONE grouped query rather than per campaign.
     *
     * @param  list<string>  $campaignIds
     * @return list<array<string,mixed>>
     */
    public function compare(array $campaignIds, Carbon $from, Carbon $to): array
    {
        $ids = array_values(array_unique(array_filter($campaignIds)));
        if ($ids === []) {
            return [];
        }

        // Identity comes from unified_campaigns so a campaign with NO metrics in the window still appears
        // in the comparison (as zeros) instead of silently vanishing.
        $meta = DB::table('unified_campaigns')->whereIn('id', $ids)
            ->select('id', 'name', 'objective', 'status', 'client_display_name', 'total_budget', 'budget_currency')
            ->get()->keyBy('id');

        $totals = $this->base($from, $to)->whereIn('daily_metrics.unified_campaign_id', $ids)
            ->select('daily_metrics.unified_campaign_id as campaign_id')
            ->selectRaw(implode(', ', array_map(fn ($e, $a) => "{$e} AS {$a}", array_merge(self::PIVOT, self::REACH_TRUTH), array_keys(array_merge(self::PIVOT, self::REACH_TRUTH)))))
            ->groupBy('daily_metrics.unified_campaign_id')
            ->get()->keyBy('campaign_id');

        $series = $this->base($from, $to)->whereIn('daily_metrics.unified_campaign_id', $ids)
            ->select('daily_metrics.unified_campaign_id as campaign_id', 'metric_date')
            ->selectRaw(implode(', ', array_map(fn ($e, $a) => "{$e} AS {$a}", array_merge(self::PIVOT, self::REACH_TRUTH), array_keys(array_merge(self::PIVOT, self::REACH_TRUTH)))))
            ->groupBy('daily_metrics.unified_campaign_id', 'metric_date')
            ->orderBy('metric_date')
            ->get()->groupBy('campaign_id');

        $platforms = $this->base($from, $to)->whereIn('daily_metrics.unified_campaign_id', $ids)
            ->select('daily_metrics.unified_campaign_id as campaign_id', 'daily_metrics.provider')
            /*
             * MONEY-TRUTH-002 — the per-platform split inside a campaign, carrying its provenance.
             *
             * `spend` here is the coalesced 0 on a withheld row, so a campaign's platform breakdown
             * ranked every platform at nothing and sorted by that zero. The withheld original rides
             * with it so the reader gets the same figure the strip above does.
             */
            ->selectRaw("COALESCE(SUM(value) FILTER (WHERE metric_key = 'spend'), 0) AS spend")
            ->selectRaw("COUNT(*) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AS spend_withheld_rows")
            ->selectRaw("COALESCE(SUM(original_amount) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL), 0) AS spend_original")
            ->selectRaw("MIN(original_currency) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AS money_original_currency")
            ->selectRaw("(COUNT(DISTINCT original_currency) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) + 2 * COUNT(DISTINCT 1) FILTER (WHERE (metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AND original_currency IS NULL)) AS money_original_currencies")
            ->selectRaw("COALESCE(SUM(value) FILTER (WHERE metric_key = 'conversions'), 0) AS conversions")
            ->groupBy('daily_metrics.unified_campaign_id', 'daily_metrics.provider')
            ->get()->groupBy('campaign_id');

        $creatives = $this->topCreatives($ids, $from, $to);

        return array_values(array_map(function (string $id) use ($meta, $totals, $series, $platforms, $creatives): array {
            $m = $meta->get($id);

            return [
                'campaign_id' => $id,
                'name' => $m->name ?? '—',
                'objective' => $m->objective ?? null,
                'status' => $m->status ?? null,
                'client_display_name' => $m->client_display_name ?? null,
                'total_budget' => $m->total_budget ?? null,
                'budget_currency' => $m->budget_currency ?? null,
                'totals' => $this->withDerived((array) ($totals->get($id) ?? new \stdClass)),
                'series' => collect($series->get($id) ?? [])
                    ->map(fn ($r) => ['date' => Carbon::parse($r->metric_date)->toDateString()] + $this->withDerived((array) $r))
                    ->values()->all(),
                'platforms' => $this->rankPlatformsByMoney(collect($platforms->get($id) ?? [])
                    ->map(fn ($r) => [
                        'provider' => $r->provider,
                        'spend' => round((float) $r->spend, 2),
                        'conversions' => round((float) $r->conversions, 2),
                        // The reader needs all four to tell «spent nothing» from «cannot convert».
                        'spend_withheld_rows' => (int) ($r->spend_withheld_rows ?? 0),
                        'spend_original' => round((float) ($r->spend_original ?? 0), 2),
                        'money_original_currency' => $r->money_original_currency ?? null,
                        'money_original_currencies' => (int) ($r->money_original_currencies ?? 0),
                    ])->all()),
                // Whether the platform bars are a real money ranking or a deterministic fallback order.
                'platform_ranking' => $this->platformsComparable(collect($platforms->get($id) ?? [])
                    ->map(fn ($r) => [
                        'spend' => (float) $r->spend,
                        'spend_withheld_rows' => (int) ($r->spend_withheld_rows ?? 0),
                        'spend_original' => (float) ($r->spend_original ?? 0),
                        'money_original_currency' => $r->money_original_currency ?? null,
                        'money_original_currencies' => (int) ($r->money_original_currencies ?? 0),
                    ])->all()) ? 'by_spend' : 'unavailable',
                'creatives' => $creatives[$id] ?? [],
            ];
        }, $ids));
    }

    /**
     * MONEY-TRUTH-002 — order a campaign's per-platform split by REAL money, never by the coalesced 0.
     *
     * `sortByDesc('spend')` ranked every platform of a withheld campaign at nothing and drew the bars
     * in an arbitrary order, then the client rendered `spend_original` into that arbitrary order — a
     * ranking that looked earned and was not. Ordering goes through the one money contract: each
     * platform's effective figure, when the platforms are comparable in a single currency. When they
     * are not — a converted platform beside a withheld one, or two withheld in different currencies —
     * there is no honest monetary ranking, so a DETERMINISTIC order (by provider) is kept instead of
     * inventing one, and `platform_ranking` says which it is.
     *
     * @param  list<array<string,mixed>>  $platforms
     * @return list<array<string,mixed>>
     */
    private function rankPlatformsByMoney(array $platforms): array
    {
        if (! $this->platformsComparable($platforms)) {
            usort($platforms, fn ($a, $b) => strcmp((string) $a['provider'], (string) $b['provider']));

            return $platforms;
        }

        usort($platforms, function ($a, $b) {
            $av = $this->platformMoney($a)->amount() ?? 0.0;
            $bv = $this->platformMoney($b)->amount() ?? 0.0;

            // Amount desc, then provider asc so the order is total and stable on ties.
            return $bv <=> $av ?: strcmp((string) $a['provider'], (string) $b['provider']);
        });

        return $platforms;
    }

    /** The money composition of one platform-split row. */
    private function platformMoney(array $p): MoneyScope
    {
        return MoneyScope::of(
            (float) ($p['spend'] ?? 0),
            (int) ($p['spend_withheld_rows'] ?? 0),
            (float) ($p['spend_original'] ?? 0),
            (int) ($p['money_original_currencies'] ?? 0),
            $p['money_original_currency'] ?? null,
        );
    }

    /**
     * Whether these platform rows can be ranked by one money figure.
     *
     * False the moment any row has no single figure (partial / mixed currency), or the rows do not
     * agree on a currency basis — converted rows are in the reporting currency (one shared basis),
     * a withheld row is in its own. A pure zero ranks against anything. More than one non-zero basis
     * is riyals-versus-dollars, which is not a ranking.
     *
     * @param  list<array<string,mixed>>  $platforms
     */
    private function platformsComparable(array $platforms): bool
    {
        $bases = [];
        foreach ($platforms as $p) {
            $scope = $this->platformMoney($p);
            if (! $scope->hasSingleTotal()) {
                return false; // partial / mixed currency — no figure to rank at all
            }
            $basis = match ($scope->state) {
                MoneyState::CompleteConverted => '__reporting__',
                MoneyState::CompleteWithheld => (string) $scope->originalCurrency,
                default => null, // zero — comparable with any basis
            };
            if ($basis !== null) {
                $bases[$basis] = true;
            }
        }

        return count($bases) <= 1;
    }

    /**
     * Top creatives per campaign by spend, from the creative tables (not daily_metrics). Thumbnails are
     * passed through as stored — never fabricated; the UI shows "preview unavailable" when null.
     *
     * @param  list<string>  $campaignIds
     * @return array<string, list<array<string,mixed>>>
     */
    private function topCreatives(array $campaignIds, Carbon $from, Carbon $to, int $perCampaign = 3): array
    {
        $rows = DB::table('creative_daily_metrics as m')
            ->join('external_creatives as c', 'c.id', '=', 'm.creative_id')
            ->whereIn('m.campaign_id', $campaignIds)
            ->whereBetween('m.metric_date', [$from->toDateString(), $to->toDateString()])
            ->select('m.campaign_id', 'c.id as creative_id', 'c.name', 'c.format', 'c.thumbnail_url', 'c.provider', 'c.cover_path')
            ->selectRaw('SUM(m.spend) AS spend, SUM(m.impressions) AS impressions, SUM(m.clicks) AS clicks, SUM(m.conversions) AS conversions')
            ->groupBy('m.campaign_id', 'c.id', 'c.name', 'c.format', 'c.thumbnail_url', 'c.provider', 'c.cover_path')
            ->orderByDesc('spend')
            ->get();

        $out = [];
        foreach ($rows as $r) {
            $bucket = &$out[$r->campaign_id];
            if (count($bucket ?? []) >= $perCampaign) {
                continue;
            }
            $spend = (float) $r->spend;
            $conv = (float) $r->conversions;
            $impr = (float) $r->impressions;
            $bucket[] = [
                'creative_id' => $r->creative_id,
                'name' => $r->name,
                'format' => $r->format,
                'provider' => $r->provider,
                // CREATIVE-PREVIEWS-001 — our copy of the cover; never a Meta/TikTok signed grant.
                'thumbnail_url' => CoverCache::displayUrlFor($r->cover_path, $r->thumbnail_url),
                'spend' => round($spend, 2),
                'impressions' => round($impr, 2),
                'clicks' => round((float) $r->clicks, 2),
                'conversions' => round($conv, 2),
                'cpa' => $conv > 0 ? round($spend / $conv, 2) : null,
                'cpm' => $impr > 0 ? round($spend / $impr * 1000, 2) : null,
            ];
            unset($bucket);
        }

        return $out;
    }

    /**
     * Spend per campaign for one window — the light query behind a row's trend.
     *
     * Deliberately not `byCampaign()` recursively: that joins the campaign table, resolves objectives
     * and asks `reportedKeysByCampaign()`, none of which a comparison figure needs. A campaign absent
     * from the result has NO row in that window, which is a different fact from a zero and is what
     * lets the caller refuse to invent a trend.
     *
     * @return array<string,float>
     */
    /**
     * ENTITY-RELEVANCE-ORDERING-001 — the last day a campaign actually DID something.
     *
     * Filtered on a positive value, because a day of zeros is not a day the campaign ran. A campaign
     * dark all month still has a row for every day of it, and reading those as activity would rank
     * it alongside one serving right now — the same confusion between «no data» and «zero» the money
     * contract exists to prevent, one grain up.
     *
     * The expression is a constant because `byCampaign()` needs the same answer inside its own much
     * larger select, and two spellings of «did this campaign run» is how two screens come to disagree
     * about which campaigns are live.
     */
    public const LAST_ACTIVE_EXPRESSION = 'MAX(daily_metrics.metric_date) FILTER (WHERE daily_metrics.value > 0)';

    /**
     * Campaign id → the last day inside the window it ran, for callers that need only that.
     *
     * The report builder is the case: it groups four hundred campaigns by whether they ran in the
     * period being reported on, and asking `byCampaign()` for that would compute every money figure,
     * every withheld-currency expression and a previous-period comparison to read one date per row.
     *
     * @return array<string, string> campaign id → `YYYY-MM-DD`
     */
    public function lastActiveByCampaign(Carbon $from, Carbon $to): array
    {
        return $this->base($from, $to)
            ->select('daily_metrics.unified_campaign_id as campaign_id')
            ->selectRaw(self::LAST_ACTIVE_EXPRESSION.' AS last_active_on')
            ->whereNotNull('daily_metrics.unified_campaign_id')
            ->groupBy('daily_metrics.unified_campaign_id')
            ->get()
            ->reject(static fn ($r): bool => $r->last_active_on === null)
            ->mapWithKeys(static fn ($r): array => [
                (string) $r->campaign_id => Carbon::parse((string) $r->last_active_on)->toDateString(),
            ])
            ->all();
    }

    public function spendByCampaign(Carbon $from, Carbon $to): array
    {
        /*
         * AGGREGATION-TRUTH-001 — the previous window's money, and whether it is comparable at all.
         *
         * This returned the coalesced CONVERTED spend alone, which is 0 for a window whose rows were
         * never converted. Paired against a current window that WAS converted, the trend below then
         * reported a change between a real figure and a zero that means «we could not state this» —
         * «spend down 100%» on an account that spent normally, or a rise out of nothing.
         *
         * A window that holds money it cannot state has no comparable magnitude, so it returns null
         * and the trend declines to be computed. That is the same refusal the rest of the money
         * contract makes: a figure nobody can compare is not a figure to subtract.
         */
        return $this->base($from, $to)
            ->select('daily_metrics.unified_campaign_id as campaign_id')
            ->selectRaw("COALESCE(SUM(daily_metrics.value) FILTER (WHERE daily_metrics.metric_key = 'spend'), 0) AS spend")
            ->selectRaw("COUNT(*) FILTER (WHERE daily_metrics.metric_key = 'spend' AND daily_metrics.value IS NULL AND daily_metrics.original_amount IS NOT NULL) AS spend_withheld_rows")
            ->whereNotNull('daily_metrics.unified_campaign_id')
            ->groupBy('daily_metrics.unified_campaign_id')
            ->get()
            ->mapWithKeys(static function ($r): array {
                $converted = (float) $r->spend;
                $withheld = (int) $r->spend_withheld_rows;

                return [(string) $r->campaign_id => $converted <= 0.0 && $withheld > 0 ? null : $converted];
            })
            ->all();
    }

    /**
     * The change from a previous spend to this one, or null when no honest change exists.
     *
     * Null for an absent baseline (the campaign was not there) and null for a zero baseline (every
     * rise from nothing is infinite). Both are «we cannot say», and the row renders that rather than
     * a number the reader would act on.
     */
    public static function spendChange(?float $previous, float $current, bool $currentComparable = true): ?float
    {
        if ($previous === null || $previous <= 0.0) {
            return null;
        }

        /*
         * A current window whose money was never converted has no magnitude to compare. Reading its
         * 0 as «spent nothing» turns a rate we could not state into a 100% collapse, which is the
         * most alarming number this method can produce and the least true.
         */
        if (! $currentComparable) {
            return null;
        }

        return round(($current - $previous) / $previous, 4);
    }

    /**
     * The action each campaign bought, keyed by unified campaign id — CAMPAIGN-OUTCOME-DIMENSION-001.
     *
     * One extra query rather than a join: the evidence lives in `external_campaigns.raw`, which is a
     * jsonb column this breakdown has no other reason to carry, and a campaign can have several
     * external campaigns behind it.
     *
     * **Disagreement resolves to `Unknown`.** A unified campaign whose Meta half collects a native
     * form and whose Google half rings a phone did not buy one action, and naming either of them
     * would put two different costs under one label — the exact averaging this dimension exists to
     * stop, moved up a level.
     *
     * @return array<string, CampaignOutcome>
     */
    private function outcomesByCampaign(): array
    {
        $resolver = app(CampaignOutcomeResolver::class);
        $out = [];

        ExternalCampaign::query()
            ->whereNotNull('unified_campaign_id')
            ->get(['unified_campaign_id', 'objective', 'raw'])
            ->each(function (ExternalCampaign $campaign) use ($resolver, &$out): void {
                $key = (string) $campaign->unified_campaign_id;
                $raw = is_array($campaign->raw) ? $campaign->raw : [];
                $outcome = $resolver->resolve(
                    $campaign->objective === null ? null : (string) $campaign->objective,
                    $raw,
                );

                $out[$key] = array_key_exists($key, $out) && $out[$key] !== $outcome
                    ? CampaignOutcome::Unknown
                    : $outcome;
            });

        return $out;
    }

    /**
     * OBJECTIVE-RESULT-001 — whether each campaign's landing page views are MEASURED, and on all of it.
     *
     * Per (campaign, platform): measured when the platform sent the metric, except that a platform in
     * {@see ObjectiveResult::LPV_ZERO_MEANS_UNTRACKED} counts only once it sent a positive figure (its
     * 0 is «not tracked»). A campaign is partly measured when a platform that brought it clicks has
     * no measured landing page views — then its result is clicks, one unit, and the reason is said.
     * Keyed by campaign id; a campaign with no clicks and no views has no entry. Pass `$campaign` to
     * read one campaign's own state (the campaign page's totals).
     *
     * @return array<string, array{measured: bool, partial: bool}>
     */
    public function landingPageViewState(Carbon $from, Carbon $to): array
    {
        $zeroMeansUntracked = "('".implode("','", ObjectiveResult::LPV_ZERO_MEANS_UNTRACKED)."')";

        $rows = $this->base($from, $to)
            ->whereIn('daily_metrics.metric_key', ['clicks', 'landing_page_views'])
            ->select('daily_metrics.unified_campaign_id', 'daily_metrics.provider')
            ->selectRaw("COALESCE(SUM(daily_metrics.value) FILTER (WHERE daily_metrics.metric_key = 'clicks'), 0) AS clicks")
            ->selectRaw("COUNT(*) FILTER (WHERE daily_metrics.metric_key = 'landing_page_views') AS lpv_rows")
            ->selectRaw("COALESCE(SUM(daily_metrics.value) FILTER (WHERE daily_metrics.metric_key = 'landing_page_views'), 0) AS lpv")
            ->selectRaw("BOOL_OR(daily_metrics.provider IN {$zeroMeansUntracked}) AS zero_untracked")
            ->groupBy('daily_metrics.unified_campaign_id', 'daily_metrics.provider')
            ->get();

        $out = [];
        foreach ($rows as $row) {
            if ($row->unified_campaign_id === null) {
                continue;
            }
            $id = (string) $row->unified_campaign_id;
            $measured = (bool) $row->zero_untracked ? (float) $row->lpv > 0 : (int) $row->lpv_rows > 0;
            $out[$id] ??= ['measured' => false, 'partial' => false];
            $out[$id]['measured'] = $out[$id]['measured'] || $measured;
            $out[$id]['partial'] = $out[$id]['partial'] || (! $measured && (float) $row->clicks > 0);
        }

        foreach ($out as $id => $state) {
            // Partial only means something beside a measurement; with none, it is simply clicks.
            $out[$id]['partial'] = $state['measured'] && $state['partial'];
        }

        return $out;
    }

    /**
     * OBJECTIVE-RESULT-001 — the result of this scope's TOTALS for one objective (the campaign page).
     *
     * The same table and the same landing-page-view rule as {@see byCampaign()}, so the campaign's
     * own page and its row in the list cannot disagree about what its result is.
     *
     * @param  array<string, mixed>  $totals  {@see totals()} for the same window
     * @return array<string, mixed>
     */
    public function resultOfTotals(?string $objective, array $totals, Carbon $from, Carbon $to): array
    {
        $states = $this->landingPageViewState($from, $to);
        $state = $states === [] ? null : [
            'measured' => in_array(true, array_column($states, 'measured'), true),
            'partial' => in_array(true, array_column($states, 'partial'), true),
        ];

        return ObjectiveResult::resolve(
            ObjectiveResult::familyOf($objective),
            $totals,
            self::resultReported($this->reportedKeys($from, $to), $state),
            ($state['partial'] ?? false) === true,
        );
    }

    /** The providers whose 0 means «not tracked», as a SQL list. */
    private static function lpvUntrackedList(): string
    {
        return "('".implode("','", ObjectiveResult::LPV_ZERO_MEANS_UNTRACKED)."')";
    }

    /**
     * {@see landingPageViewState()} for one campaign, from the two provider lists `byCampaign()` reads.
     *
     * @return array{measured: bool, partial: bool}
     */
    private static function lpvStateFrom(string $clicked, string $measured): array
    {
        $clickedSet = array_filter(explode(',', $clicked));
        $measuredSet = array_filter(explode(',', $measured));

        return [
            'measured' => $measuredSet !== [],
            'partial' => $measuredSet !== [] && array_diff($clickedSet, $measuredSet) !== [],
        ];
    }

    /**
     * OBJECTIVE-RESULT-001 — the reported map the result is resolved with: landing page views count
     * as reported only where {@see landingPageViewState()} says they were measured.
     *
     * @param  array<string, bool>  $reported
     * @param  array{measured: bool, partial: bool}|null  $lpv
     * @return array<string, bool>|null
     */
    public static function resultReported(array $reported, ?array $lpv): ?array
    {
        if ($reported === []) {
            return null;
        }

        $reported['landing_page_views'] = ($lpv['measured'] ?? false) === true;

        return $reported;
    }

    public function byCampaign(Carbon $from, Carbon $to, ?Carbon $prevFrom = null, ?Carbon $prevTo = null): array
    {
        $outcomes = $this->outcomesByCampaign();

        /*
         * CAMPAIGN-INTELLIGENCE-HUB — the previous window is OPTIONAL, and its absence means «no
         * trend», never «no change».
         *
         * Six callers read this method — the digest, two report services, the live link and the
         * metrics endpoint — and only an operational listing has a comparison window to offer. Making
         * it required would have forced five of them to invent one, and a trend measured against a
         * window nobody chose is a figure that looks computed and is not.
         */
        $previousSpend = $prevFrom !== null && $prevTo !== null
            ? $this->spendByCampaign($prevFrom, $prevTo)
            : null;

        /*
         * CAMPAIGN-INTELLIGENCE-HUB — «no N+1». Each row's period reach needs the (account, external
         * campaign) pairs that row's figures came from; they are read here for every campaign in ONE
         * query instead of one query per row, which made a fifteen-campaign list cost five queries a
         * campaign on every load.
         */
        $deliveries = $this->deliveriesByCampaign($from, $to);

        // PERF-RECOVERY-001 — handed the delivery just read, so the reach rule asks for it once and not again per campaign.
        $reported = $this->reportedKeysByCampaign($from, $to, $deliveries);

        $rows = $this->base($from, $to)
            ->leftJoin('unified_campaigns', 'unified_campaigns.id', '=', 'daily_metrics.unified_campaign_id')
            ->select('daily_metrics.unified_campaign_id as campaign_id', 'unified_campaigns.name as campaign_name', 'unified_campaigns.client_display_name as client_display_name', 'unified_campaigns.objective as objective', 'unified_campaigns.objective_source as objective_source', 'unified_campaigns.status as status')
            ->selectRaw('MAX(daily_metrics.provider) AS provider')
            /*
             * ENTITY-RELEVANCE-ORDERING-001 — the last day this campaign actually DID something.
             *
             * Filtered on a positive value, because a day of zeros is not a day the campaign ran. A
             * campaign dark all month still has a row for every day of it, and reading those as
             * activity would rank it alongside one serving right now — the same confusion between
             * «no data» and «zero» the money contract exists to prevent, one grain up.
             */
            /*
             * OBJECTIVE-RESULT-001 — which platforms brought clicks and which MEASURED landing page
             * views, read in the same statement (a separate read would cost every live build a query).
             * The rule is {@see landingPageViewState()}'s: a platform whose 0 means «not tracked»
             * counts only from a positive figure.
             */
            ->selectRaw("ARRAY_TO_STRING(ARRAY_AGG(DISTINCT daily_metrics.provider) FILTER (WHERE daily_metrics.metric_key = 'clicks' AND daily_metrics.value > 0), ',') AS clicked_providers")
            ->selectRaw("ARRAY_TO_STRING(ARRAY_AGG(DISTINCT daily_metrics.provider) FILTER (WHERE daily_metrics.metric_key = 'landing_page_views' AND (daily_metrics.provider NOT IN ".self::lpvUntrackedList()." OR daily_metrics.value > 0)), ',') AS lpv_providers")
            ->selectRaw(self::LAST_ACTIVE_EXPRESSION.' AS last_active_on')
            /*
             * MONEY-TRUTH-002 — the same provenance, qualified for the join.
             *
             * This breakdown left-joins `unified_campaigns`, so every column has to name its table or
             * Postgres cannot resolve it. The withheld expressions read two further columns —
             * `original_amount` and `original_currency` — which is why the qualifier below covers four
             * names rather than the original two.
             */
            ->selectRaw(implode(', ', array_map(
                function ($e, $a) {
                    foreach (['metric_key', 'original_amount', 'original_currency', 'value'] as $column) {
                        $e = preg_replace('/(?<!\.)\b'.$column.'\b/', 'daily_metrics.'.$column, $e);
                    }

                    return $e." AS {$a}";
                },
                array_merge(self::PIVOT, self::MONEY_TRUTH, self::REACH_TRUTH),
                array_keys(array_merge(self::PIVOT, self::MONEY_TRUTH, self::REACH_TRUTH)),
            )))
            /*
             * `objective` joins the grouping because a report has to know what each campaign's money
             * was FOR, not only what it did (§14.6). `objective_source` rides with it because the
             * column DEFAULTS to `other`, so the value alone cannot tell «classified as unclassified»
             * from «nobody has looked» — and a report that read the default as a declaration would
             * file every unclassified project as brand spend.
             *
             * Neither can change the row count: both are columns of `unified_campaigns` and the group
             * is already keyed by that table's id.
             */
            ->groupBy('daily_metrics.unified_campaign_id', 'unified_campaigns.name', 'unified_campaigns.client_display_name', 'unified_campaigns.objective', 'unified_campaigns.objective_source', 'unified_campaigns.status')
            /*
             * PERIOD-SPEND-ONLY-001 (Owner, 2026-12-18) — a campaign belongs to a period only if it SPENT in it, whatever the amount.
             *
             * Every day of an account's life has a row of zeros for a campaign that was dark, so «has a row in the window» listed
             * campaigns whose money belongs to other periods and the interface hid them afterwards — a visual filter over a wrong
             * set. The rule is at the source now, so the analytics, the live links, the digests and the exports read ONE set. A stopped
             * campaign that spent in the window stays (its history is the point); a spend that exists but could not be converted
             * (value NULL, original amount kept) is still spend and keeps its campaign in.
             */
            ->havingRaw("(COALESCE(SUM(daily_metrics.value) FILTER (WHERE daily_metrics.metric_key = 'spend'), 0) > 0 OR COUNT(*) FILTER (WHERE daily_metrics.metric_key = 'spend' AND daily_metrics.value IS NULL AND daily_metrics.original_amount IS NOT NULL) > 0)")
            ->get()
            ->map(fn ($r) => [
                'campaign_id' => $r->campaign_id,
                'campaign_name' => $r->campaign_name,
                'client_display_name' => $r->client_display_name,
                'objective' => $r->objective,
                /*
                 * ANALYTICS-OBJECTIVE-VISIBLE-001 — the FAMILY, computed where the mapping lives.
                 *
                 * The Objective view groups campaigns into the eight canonical families and
                 * headlines each with the metrics that family is actually judged by. That mapping is
                 * `CampaignObjective::family()`, and it belongs here rather than mirrored in
                 * TypeScript: a second copy would drift the first time an objective is added, and
                 * the drift would be silent — a campaign quietly grouped under the wrong verdict.
                 */
                'objective_family' => $r->objective === null
                    ? ObjectiveFamily::Unknown->value
                    : (CampaignObjective::tryFrom((string) $r->objective)?->family() ?? ObjectiveFamily::Unknown)->value,
                'objective_source' => $r->objective_source,
                /*
                 * CAMPAIGN-OUTCOME-DIMENSION-001 — what this campaign BOUGHT, beside what it is for.
                 *
                 * The family says «leads»; the outcome says whether that was a native form, a form on
                 * the advertiser's site, a WhatsApp conversation or a phone call. Four actions, four
                 * costs, all reported as «cost per result» and none comparable with any other — so a
                 * surface that ranks on cost has to know which it is looking at.
                 *
                 * `unknown` where the provider did not say, which is a real answer:
                 * `CampaignOutcome::comparableWith()` refuses it against everything, including
                 * another unknown, so an unread campaign drops out of a comparison rather than
                 * quietly joining one on a guess.
                 */
                'outcome' => ($outcome = $outcomes[(string) $r->campaign_id] ?? CampaignOutcome::Unknown)->value,
                /*
                 * The words travel with the value, because they belong to the enum.
                 *
                 * Mirroring them in TypeScript would put a second copy of «cost per conversation» a
                 * commit away from drifting from the first, and the drift would be silent — a column
                 * header naming an action the row did not buy.
                 */
                'outcome_label' => $outcome->label(),
                'outcome_cost_label' => $outcome->costLabel(),
                /*
                 * ENTITY-RELEVANCE-ORDERING-001 — two FACTS, not a verdict.
                 *
                 * Nothing downstream could tell a campaign running today from one that stopped three
                 * weeks ago and still leads on spend, because the row never said. `status` is the
                 * canonical one and `last_active_on` is the most recent day inside the window with a
                 * positive figure. Which of them outranks the other is a question for the surface
                 * asking, and an operational listing answers it differently from a report.
                 */
                /*
                 * Which metrics THIS campaign's platforms actually sent — never inferred from the
                 * summed value, which is a coalesced zero for every key nobody reported.
                 */
                'reported' => $reported[(string) $r->campaign_id] ?? [],
                /*
                 * The previous window's spend for THIS campaign, and the change against it.
                 *
                 * Both are null unless there is something real to compare with, and the two nulls mean
                 * different things a reader must not be handed as one:
                 *
                 *   - no previous window was asked for — this caller does not do trends;
                 *   - the campaign has no row in that window at all — it did not exist yet, or nothing
                 *     was reported for it. Rendering that as «-100%» would invent a collapse for a
                 *     campaign that simply launched this period, which is the most convincing wrong
                 *     figure this row could carry.
                 *
                 * A previous spend of exactly 0 is a real measurement and is kept, but no CHANGE is
                 * derived from it: every increase from zero is an infinite one, and «+∞%» is not a
                 * fact about advertising.
                 */
                'previous_spend' => $previousSpend === null
                    ? null
                    : ($previousSpend[(string) $r->campaign_id] ?? null),
                'spend_change' => self::spendChange(
                    $previousSpend === null ? null : ($previousSpend[(string) $r->campaign_id] ?? null),
                    (float) ($r->spend ?? 0),
                    // Comparable only when THIS window's money is stated in the reporting currency.
                    ! ((float) ($r->spend ?? 0) <= 0.0 && (int) ($r->spend_withheld_rows ?? 0) > 0),
                ),
                'status' => $r->status === null ? null : CampaignStatus::tryFrom((string) $r->status)?->value,
                'last_active_on' => $r->last_active_on === null ? null : Carbon::parse((string) $r->last_active_on)->toDateString(),
                '_lpv_state' => self::lpvStateFrom((string) ($r->clicked_providers ?? ''), (string) ($r->lpv_providers ?? '')),
                'provider' => $r->provider,
            ] + $this->withPeriodReachFor(
                $this->withDerived((array) $r),
                $deliveries[(string) $r->campaign_id] ?? [],
                $from,
                $to,
            ) + SiblingRounding::exact($r))
            ->all();

        // MONEY-RECON-RUNGS-001 — the campaigns add up to the project's total to the cent; see SiblingRounding.
        $rows = SiblingRounding::apportion($rows);

        /*
         * OBJECTIVE-RESULT-001 — the result this campaign's OBJECTIVE is judged on, from the one table.
         *
         * Every reader of this row used `conversions` as «النتائج», so a traffic campaign with 2,881
         * landing page views and no orders was shown «0 نتائج». The row now says which figure is its
         * result, the words for it, its cost, and — when there is none — why. Applied after the
         * apportioning so the cost divides the spend the row actually shows.
         */
        $rows = array_map(static fn (array $row): array => $row + ObjectiveResult::resolve(
            ObjectiveResult::familyOf($row['objective'] === null ? null : (string) $row['objective']),
            $row,
            self::resultReported((array) ($row['reported'] ?? []), $row['_lpv_state']),
            $row['_lpv_state']['partial'],
        ), $rows);
        $rows = array_map(static function (array $row): array {
            unset($row['_lpv_state']);

            return self::roasForSalesOnly($row, (string) $row['result_family']);
        }, $rows);

        return self::orderCampaignRows($rows);
    }

    /**
     * The one ordering rule for a campaign breakdown — ENTITY-RELEVANCE-ORDERING-001.
     *
     * Spend first, and then something that never ties. Sorting on spend ALONE returns 0 for two
     * campaigns that spent the same, which leaves them in whatever order the query produced — and the
     * query above has no `ORDER BY`, so PostgreSQL guarantees nothing about it. A project full of
     * campaigns that spent nothing is made entirely of such ties. This is not a defect anyone has
     * watched happen; it is an order the database has never promised to keep, and every table
     * downstream sorts stably, so whatever it is handed is what a reader sees.
     *
     * It is a static function rather than a closure inside the query so it can be tested on rows
     * handed to it in a deliberately scrambled order. Proving it through the database is not
     * possible here: the rows come back in id order anyway, so a database test passes with or without
     * the tiebreak and would be decoration.
     *
     * The RANKING stays spend-first deliberately. `byCampaign()` feeds reports, live report links and
     * the daily digest, where «the top campaigns» means the ones that spent the most; re-ranking them
     * by how recently they ran would change what those documents say. Relevance ordering belongs to
     * the operational surface that asks for it, built on the `status` and `last_active_on` these rows
     * now carry.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    public static function orderCampaignRows(array $rows): array
    {
        return self::orderBySpendThen($rows, 'campaign_id');
    }

    /**
     * ENTITY-RELEVANCE-ORDERING-001 — the same rule, for every breakdown that has one.
     *
     * ## Why this was extracted
     *
     * The reasoning above is not about campaigns. It is about a list sorted on a figure that ties, and
     * it was written for `byCampaign()` and applied nowhere else — so the rule existed, correctly
     * argued, in one of the three breakdowns that need it:
     *
     *   - `byProvider()` sorted on `spend` ALONE. Two platforms that spent the same — or the several
     *     that spent nothing, which is every platform on a project before it starts — compared equal,
     *     and `GROUP BY provider` carries no `ORDER BY`, so what a reader saw was whatever the
     *     database happened to return. This is the list behind the platform comparison table and the
     *     spend donut on a client's own report.
     *   - `byAccount()` had no ordering AT ALL. «What moved between the accounts» is the tab's
     *     question and the rows arrived in no stated order.
     *
     * ## Sorted, and then sorted again downstream
     *
     * Every table that renders these sorts stably — `MetricTable` and JavaScript's own `sort` both
     * keep equal elements where they found them — so a stable sort over a non-deterministic order is
     * a non-deterministic order. Fixing it at the source fixes it for the chart, the table, the
     * export and the PDF at once, which is the point of fixing it at the source.
     *
     * The tiebreak is an ID, never a name: two accounts may legitimately share a name, and a name can
     * be renamed between two requests that should have agreed.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    public static function orderBySpendThen(array $rows, string $tiebreak): array
    {
        usort($rows, static fn (array $a, array $b): int => [(float) ($b['spend'] ?? 0), (string) ($a[$tiebreak] ?? '')]
            <=> [(float) ($a['spend'] ?? 0), (string) ($b[$tiebreak] ?? '')]);

        return $rows;
    }

    /** @return list<array<string, mixed>> daily rows: date + requested base metrics + derived roas/cpa. */
    public function timeseries(Carbon $from, Carbon $to): array
    {
        $series = $this->base($from, $to)
            ->select('metric_date')
            ->selectRaw(implode(', ', array_map(fn ($e, $a) => "{$e} AS {$a}", array_merge(self::PIVOT, self::REACH_TRUTH), array_keys(array_merge(self::PIVOT, self::REACH_TRUTH)))))
            ->groupBy('metric_date')
            ->orderBy('metric_date')
            ->get()
            ->map(fn ($r) => ['date' => Carbon::parse($r->metric_date)->toDateString()] + $this->withDerived((array) $r))
            ->all();

        /*
         * AGGREGATION-TRUTH-001 — eligibility is a question about EACH DAY, not about the window.
         *
         * A platform that stopped on the 15th was a contributor until the 15th and is not one after
         * it. Judging the whole window at once gets both halves wrong in opposite directions: it
         * either keeps the platform expected all month, so every later day reads as a shortfall and
         * the chart draws a cliff nobody's budget fell off — or it drops the platform entirely and
         * silently rewrites the days it really did spend.
         *
         * Each point therefore carries the contributors expected on ITS OWN date, so a renderer can
         * tell «this day is lower» from «this day is missing someone».
         */
        $tenantId = app(TenantContext::class)->tenantId();

        if ($tenantId === null) {
            return $series;
        }

        $scope = $this->coverageScope();

        if ($scope === 'none') {
            return $series;
        }

        $coverage = app(ContributorCoverage::class);

        if ($series === []) {
            return $series;
        }

        // One set of lookups for the whole window (not three queries per point); same per-day answer.
        $dates = array_map(static fn (array $p): Carbon => Carbon::parse((string) $p['date']), $series);
        $perDay = $coverage->forDays(
            $tenantId,
            $scope['single'],
            Carbon::createFromTimestamp(min(array_map(static fn (Carbon $c): int => $c->copy()->startOfDay()->getTimestamp(), $dates))),
            Carbon::createFromTimestamp(max(array_map(static fn (Carbon $c): int => $c->copy()->startOfDay()->getTimestamp(), $dates))),
            $this->providers,
            $scope['list'],
        );

        return array_map(function (array $point) use ($perDay): array {
            $onThatDay = $perDay[Carbon::parse((string) $point['date'])->toDateString()];

            return $point + [
                'expected_contributors' => $onThatDay->toArray()['expected_contributors'],
                'coverage_state' => $onThatDay->isComplete() ? 'complete' : 'partial',
                'excluded_contributors' => $onThatDay->degraded(),
            ];
        }, $series);
    }

    /** @return array<string, list<array<string,mixed>>> daily series per provider (for per-platform charts). */
    public function timeseriesByProvider(Carbon $from, Carbon $to): array
    {
        $rows = $this->base($from, $to)
            ->select('provider', 'metric_date')
            ->selectRaw(implode(', ', array_map(fn ($e, $a) => "{$e} AS {$a}", array_merge(self::PIVOT, self::REACH_TRUTH), array_keys(array_merge(self::PIVOT, self::REACH_TRUTH)))))
            ->groupBy('provider', 'metric_date')
            ->orderBy('metric_date')
            ->get();

        $out = [];
        foreach ($rows as $r) {
            $out[$r->provider][] = ['date' => Carbon::parse($r->metric_date)->toDateString()] + $this->withDerived((array) $r);
        }

        return $out;
    }

    /**
     * Conversion funnel with per-step transition rate, drop-off and cost per stage.
     *
     * Returns `['stages' => …, 'spend' => …]` rather than the bare stage list it used to
     * (UNIFIED-002). The spend was always computed here — every `cost_per` on every stage divides by
     * it — and was then thrown away, so the funnel published a dozen figures derived from a number
     * it never stated. A reader could multiply their way back to it and could not read it, and
     * nothing reconciled the funnel against the dashboard, which is exactly where a page that had
     * grown its own query would have hidden.
     *
     * ## A stage nobody reported is null, not zero (FUNNEL-NULL-001)
     *
     * Every stage used to be `COALESCE(SUM(…), 0)`, so a platform that does not count basket adds and
     * a platform that counted zero of them produced the same figure on the most-read chart in the
     * product. A client reading «0 add to cart» beside 176 purchases concludes the funnel is broken,
     * or that we are — and they are reading a sentence about what the platform sends, not about their
     * campaign. So the COALESCE is gone: a null sum means no row for that key exists in the window,
     * which is exactly «never sent», while a real measured zero still sums to 0 and still says zero.
     * `reported` carries that distinction explicitly so no caller has to infer it from a null.
     *
     * This mattered less while `AccountMetricsSyncer` could not carry those stages at all (they were
     * dropped before storage, so every funnel was missing them for one indistinguishable reason).
     * Now that it does carry them, the two reasons must be told apart.
     *
     * `from_stage` names the step this one's rate is measured AGAINST — the nearest stage above that
     * was actually reported, not the one above it in theory. A funnel whose middle is unreported says
     * «purchases per landing-page view» rather than dividing by a step that is not on the screen.
     * This is the shape {@see CreativeFunnel} already established for
     * one creative; the project funnel now answers the same way, so the two cannot read differently.
     */
    public function funnel(Carbon $from, Carbon $to): array
    {
        $stages = self::FUNNEL_STAGES;
        $labels = [
            'impressions' => 'Impressions', 'clicks' => 'Clicks', 'landing_page_views' => 'Landing Page View',
            'add_to_cart' => 'Add to Cart', 'checkout' => 'Checkout', 'purchases' => 'Purchase',
        ];
        // Deliberately NOT wrapped in COALESCE — see the note above. The null IS the answer.
        $selects = array_map(fn ($s) => "SUM(value) FILTER (WHERE metric_key = '{$s}') AS {$s}", $stages);
        /*
         * FUNNEL-WITHHELD-001 — every `cost_per` on this chart divides this number.
         *
         * Coalesced to 0, so on an account whose money awaits a rate the funnel reported a cost of
         * 0 for every stage — «0 per purchase» beside 218 purchases — while the KPI strip above it
         * stated 4,803.17 USD. The withheld original is carried alongside, as `totals()` and now
         * `budgetPacing()` both do, and the stage costs divide whichever figure is real.
         */
        $selects[] = "COALESCE(SUM(value) FILTER (WHERE metric_key = 'spend'), 0) AS spend";
        $selects[] = "COUNT(*) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AS spend_withheld_rows";
        $selects[] = "COALESCE(SUM(original_amount) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL), 0) AS spend_original";
        $selects[] = "MIN(original_currency) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AS spend_original_currency";
        $selects[] = "(COUNT(DISTINCT original_currency) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) + 2 * COUNT(DISTINCT 1) FILTER (WHERE (metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AND original_currency IS NULL)) AS spend_original_currencies";
        $row = (array) $this->base($from, $to)->selectRaw(implode(', ', $selects))->first();

        /*
         * FUNNEL-ALIGNED-001 — Owner 2026-11-17 «قمع المنصات غير مكتمل»: a step rate is measured on the platforms that
         * report BOTH of its stages. Karam Alnakhil read «بدء الدفع 363 → الشراء 675» because checkout came from one
         * platform and purchases from four; the stage totals were each true and their ratio was a sentence about which
         * platforms send which event. The totals stay as they are (one number, every surface); the ratio, drop-off and
         * `rate_providers` now describe the same population, and `providers` names who reported each stage.
         */
        $perProvider = [];
        foreach ($this->base($from, $to)->select('provider')->selectRaw(implode(', ', array_map(fn ($s) => "SUM(value) FILTER (WHERE metric_key = '{$s}') AS {$s}", $stages)))->groupBy('provider')->get() as $p) {
            $perProvider[(string) $p->provider] = (array) $p;
        }
        ksort($perProvider);

        // The figure that is real, through the one money contract. `Partial` (some converted + some
        // withheld) and `MixedCurrency` have no single total, so `amount()` is null and every
        // `cost_per` below refuses rather than dividing the converted subset alone.
        $scope = MoneyScope::of(
            (float) ($row['spend'] ?? 0),
            (int) ($row['spend_withheld_rows'] ?? 0),
            (float) ($row['spend_original'] ?? 0),
            (int) ($row['spend_original_currencies'] ?? 0),
            $row['spend_original_currency'] ?? null,
        );
        $spend = $scope->amount();
        $spendCurrency = $scope->currency(null);
        $spendWithheld = $scope->state === MoneyState::CompleteWithheld;
        $out = [];
        $prev = null;
        $prevStage = null;
        foreach ($stages as $s) {
            $reported = ($row[$s] ?? null) !== null;
            $count = $reported ? round((float) $row[$s]) : null;

            // Who reported this stage, and the slice of them that also reported the stage the rate is measured against.
            $providers = array_keys(array_filter($perProvider, static fn (array $p): bool => ($p[$s] ?? null) !== null));
            $rateProviders = $prevStage === null ? [] : array_values(array_filter($providers, static fn (string $name): bool => ($perProvider[$name][$prevStage] ?? null) !== null));
            $num = array_sum(array_map(static fn (string $name): float => (float) $perProvider[$name][$s], $rateProviders));
            $den = array_sum(array_map(static fn (string $name): float => (float) $perProvider[$name][$prevStage], $rateProviders));

            // A rate needs both sides and a non-zero denominator: «100% of nothing» is not a
            // conversion rate, and neither is «a share of a step the platform never sent».
            // With no per-platform split (an empty scope) it falls back to the totals, as before.
            $ratio = $count !== null && $prev !== null && $prev > 0
                ? ($perProvider === [] ? $count / $prev : ($den > 0 ? $num / $den : null))
                : null;

            /*
             * FUNNEL-NOT-NESTED-001 — a step larger than the one above it is not a drop-off.
             *
             * Production reports 3,048 checkouts against 1,806 add-to-carts, so this ratio is 1.66.
             * The arithmetic is right and the reading was not: the screen said «166%» as a funnel
             * step and «-66%» as a drop-off, which is a quantity that does not exist.
             *
             * The figures are both real. These events simply do not nest — a buy-now flow reaches
             * checkout without an add-to-cart, and the platform attributes each event on its own
             * window. A funnel assumes every stage is a subset of the one above it, and for this
             * pair that assumption is false.
             *
             * So the ratio is still reported, because hiding it would hide a real fact about the
             * account, and `drop_off` is refused rather than inverted into a negative. `exceeds_previous`
             * says which stages broke the assumption, so the reader is told rather than left to
             * work out why a funnel widened.
             */
            $exceeds = $ratio !== null && $ratio > 1;

            $out[] = [
                'stage' => $s,
                'label' => $labels[$s],
                'reported' => $reported,
                'count' => $count,
                'from_stage' => $count !== null ? $prevStage : null,
                'step_rate' => $ratio !== null ? round($ratio, 4) : null,
                'providers' => $providers,
                'rate_providers' => $count !== null ? $rateProviders : [],
                // True when the rate is read on fewer platforms than reported this stage — the UI names them.
                'rate_partial' => $ratio !== null && $perProvider !== [] && count($rateProviders) < count($providers),
                'exceeds_previous' => $exceeds,
                'drop_off' => $ratio !== null && ! $exceeds ? round(1 - $ratio, 4) : null,
                // No single spend total (partial / mixed currency) ⇒ no cost-per to state.
                'cost_per' => $spend !== null && $count !== null && $count > 0 ? round($spend / $count, 2) : null,
            ];

            // Only a reported stage becomes the denominator for the next one.
            if ($count !== null) {
                $prev = $count;
                $prevStage = $s;
            }
        }

        return [
            'stages' => $out,
            // Null when there is no single total (partial / mixed currency) — not a coalesced zero.
            'spend' => $spend !== null ? round($spend, 2) : null,
            /*
             * The unit the spend and every `cost_per` are in. Null means the reporting currency;
             * a name means the platform's own, because no rate exists to convert it yet.
             */
            'spend_currency' => $spendCurrency,
            'spend_withheld' => $spendWithheld,
            // Why spend/cost_per are what they are — so the reader sees «partial», not a blank.
            'spend_state' => $scope->state->value,
        ];
    }

    /**
     * BUDGET-ACCOUNTS-001 — spend per AD ACCOUNT, against whatever ceiling the platform states.
     *
     * The budget screen answered one question — «is this campaign pacing to its plan» — and the plan
     * is a figure somebody typed into this product. It never showed the ceiling the PLATFORM
     * enforces, which is the one that actually stops delivery, nor rolled spend up to the account
     * that holds the payment method.
     *
     * The ceiling comes from `external_campaigns.lifetime_budget`, and where a campaign states only
     * a daily budget, from that daily figure across the window's days — the platform's own two ways
     * of capping, read as stored. A campaign stating neither contributes nothing rather than a zero,
     * and `capped_campaigns` reports how many did state one, so a partial ceiling cannot be read as
     * a total.
     *
     * Money goes through the same withheld/original treatment as everywhere else.
     *
     * @return list<array<string, mixed>>
     */
    public function accountBudgets(Carbon $from, Carbon $to): array
    {
        $days = max(1, $from->diffInDays($to) + 1);

        $spend = $this->base($from, $to)
            ->select('daily_metrics.external_account_id as account_id', 'daily_metrics.provider')
            ->selectRaw("COALESCE(SUM(value) FILTER (WHERE metric_key = 'spend'), 0) AS spent")
            ->selectRaw("COUNT(*) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AS spend_withheld_rows")
            ->selectRaw("COALESCE(SUM(original_amount) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL), 0) AS spend_original")
            ->selectRaw("MIN(original_currency) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AS spend_original_currency")
            ->selectRaw("(COUNT(DISTINCT original_currency) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) + 2 * COUNT(DISTINCT 1) FILTER (WHERE (metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AND original_currency IS NULL)) AS spend_original_currencies")
            ->groupBy('daily_metrics.external_account_id', 'daily_metrics.provider')
            ->get();

        $accountIds = $spend->pluck('account_id')->filter()->values();
        if ($accountIds->isEmpty()) {
            return [];
        }

        $caps = DB::table('external_campaigns')
            ->whereIn('external_account_id', $accountIds->all())
            ->selectRaw('external_account_id')
            ->selectRaw('COALESCE(SUM(lifetime_budget), 0) + COALESCE(SUM(CASE WHEN lifetime_budget IS NULL THEN daily_budget END), 0) * ? AS cap', [$days])
            ->selectRaw('COUNT(*) FILTER (WHERE lifetime_budget IS NOT NULL OR daily_budget IS NOT NULL) AS capped_campaigns')
            ->selectRaw('COUNT(*) AS campaigns')
            ->groupBy('external_account_id')
            ->get()
            ->keyBy('external_account_id');

        $names = ExternalAccount::withoutGlobalScopes()
            ->whereIn('id', $accountIds->all())
            ->get(['id', 'name', 'currency'])
            ->keyBy('id');

        $elapsed = min(1.0, max(1, $from->diffInDays(Carbon::now()->min($to)) + 1) / $days);

        $rows = [];
        foreach ($spend as $r) {
            $converted = (float) $r->spent;
            $withheldRows = (int) $r->spend_withheld_rows;
            $original = (float) $r->spend_original;
            $oneCurrency = (int) $r->spend_original_currencies === 1;

            $withheld = $converted <= 0.0 && $withheldRows > 0 && $original > 0.0 && $oneCurrency;
            $spent = $withheld ? $original : $converted;

            $cap = (float) ($caps[$r->account_id]->cap ?? 0);
            $cappedCampaigns = (int) ($caps[$r->account_id]->capped_campaigns ?? 0);
            $account = $names[$r->account_id] ?? null;

            // A ceiling nobody stated is null, never zero — zero reads as «nothing left to spend».
            $hasCap = $cap > 0.0 && $cappedCampaigns > 0;

            $rows[] = [
                'account_id' => (string) $r->account_id,
                'account_name' => $account->name ?? null,
                'provider' => $r->provider,
                'spent' => round($spent, 2),
                'spent_currency' => $withheld ? $r->spend_original_currency : ($account->currency ?? null),
                'spend_withheld' => $withheld,
                'cap' => $hasCap ? round($cap, 2) : null,
                'remaining' => $hasCap ? round($cap - $spent, 2) : null,
                'consumed_pct' => $hasCap ? round($spent / $cap, 4) : null,
                'pace' => $hasCap && $elapsed > 0 ? round(($spent / $elapsed) / $cap, 3) : null,
                'projected_spend' => $elapsed > 0 ? round($spent / $elapsed, 2) : round($spent, 2),
                /*
                 * The same three as the other rungs. The account rung paces against a CAP rather than
                 * a plan, so they are withheld when no cap is set — «over by 4,000» against nothing
                 * is not a figure.
                 */
                'expected_to_date' => $hasCap ? round($cap * $elapsed, 2) : null,
                'daily_average' => $days > 0 ? round($spent / max(1, (int) round($elapsed * $days)), 2) : null,
                'over_under' => $hasCap && $elapsed > 0 ? round(($spent / $elapsed) - $cap, 2) : null,
                'campaigns' => (int) ($caps[$r->account_id]->campaigns ?? 0),
                'capped_campaigns' => $cappedCampaigns,
            ];
        }

        usort($rows, fn ($a, $b) => $b['spent'] <=> $a['spent']);

        return $rows;
    }

    /**
     * Planned vs spent budget with pacing (over/under) and a linear end-of-period projection.
     *
     * ## BUDGET-WITHHELD-001 — «you have spent nothing» is the one lie somebody acts on
     *
     * `spent` was `COALESCE(SUM(value) FILTER (spend), 0)`. FX-001 stores `value = null` when no
     * rate exists, so on an account whose money is entirely withheld — which is production's, every
     * row of it — this returned 0 for every campaign. The table then reported 0 spent, 0% consumed,
     * pacing 0.00× and the full budget remaining, against 4,803.17 USD that had actually been spent.
     *
     * Every other surface that read that zero printed a wrong number. This one invites an action:
     * a campaign shown as having spent nothing and pacing at zero is a campaign somebody tops up.
     *
     * So the withheld original is carried alongside, exactly as `totals()` carries it, and the
     * pacing arithmetic below uses whichever figure is real.
     *
     * ## The unit has to match, or the ratio is not one
     *
     * `total_budget` is denominated in the campaign's `budget_currency`; a withheld spend is in the
     * platform's `original_currency`. Dividing one by the other produces a number with no meaning,
     * so `consumed_pct`, `pace` and `remaining` are withheld — null, with `pacing_basis` naming the
     * reason — unless the two agree. `spent` itself is still stated, because what was spent is a
     * fact regardless of what it can be compared against.
     */
    public function budgetPacing(Carbon $from, Carbon $to, Carbon $today): array
    {
        /*
         * The currency a CONVERTED sum is expressed in — read from the rows themselves rather than
         * assumed, for the same reason `rangeCurrency()` exists: a helper that defaults to a market's
         * currency states the wrong unit the first time a project reports in another one, silently.
         */
        $reportingCurrency = $this->base($from, $to)
            ->whereNotNull('project_currency')
            ->value('project_currency');

        $spentByCampaign = $this->base($from, $to)
            ->select('unified_campaign_id')
            ->selectRaw("COALESCE(SUM(value) FILTER (WHERE metric_key = 'spend'), 0) AS spent")
            ->selectRaw("COUNT(*) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AS spend_withheld_rows")
            ->selectRaw("COALESCE(SUM(original_amount) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL), 0) AS spend_original")
            ->selectRaw("MIN(original_currency) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AS spend_original_currency")
            ->selectRaw("(COUNT(DISTINCT original_currency) FILTER (WHERE metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) + 2 * COUNT(DISTINCT 1) FILTER (WHERE (metric_key = 'spend' AND value IS NULL AND original_amount IS NOT NULL) AND original_currency IS NULL)) AS spend_original_currencies")
            ->groupBy('unified_campaign_id')
            ->get()
            ->keyBy('unified_campaign_id');

        $periodDays = max(1, $from->diffInDays($to) + 1);
        // BUDGET-PACING-COVERAGE-001 — «elapsed» ends where the measurement ends, when that is earlier than today.
        $pacedThrough = $this->pacedThrough($from, $to, $today);
        $elapsedEnd = $pacedThrough !== null ? Carbon::parse($pacedThrough) : $today->min($to);
        $elapsedDays = max(1, $from->diffInDays($elapsedEnd) + 1);
        $elapsedFraction = min(1.0, $elapsedDays / $periodDays);

        // Metrics not linked to a unified campaign group under a null key — exclude it so we never
        // pass an empty string to a uuid column.
        $campaignIds = $spentByCampaign->keys()->filter(fn ($k) => $k !== null && $k !== '')->values();

        /*
         * BUDGET-GOVERNANCE-001 — money COMMITTED but not yet spent is still money.
         *
         * This set used to be the campaigns that had SPEND in the window, so a campaign with a budget
         * allocated and no delivery yet produced no row: invisible on the one screen that exists to
         * answer «what have we committed», and missing from the portfolio total by exactly its
         * budget. That is the figure a spreadsheet is kept for — the 50,000 sitting on a campaign
         * that starts on Sunday belongs in the total now, not on Monday once the first riyal moves.
         *
         * So the set is the union: anything with a budget, or anything that spent. A campaign with
         * neither is still not a row, because there is nothing to say about it.
         */
        $project = app(ProjectContext::class);
        $tenant = app(TenantContext::class);
        $budgeted = DB::table('unified_campaigns')
            /*
             * The same project bound the spend query above carries. Without it this would reach every
             * project in the tenant, and a budget view for one client would total another's.
             */
            ->when($this->projectIds !== null && $this->projectIds !== [], fn ($q) => $q->whereIn('project_id', $this->projectIds))
            /*
             * CAMPAIGN-BUDGET-TRUTH-001 — the SINGLE-project read is bounded the same way its spend is.
             *
             * `DB::table` bypasses `ProjectScope`, which is what bounds the spend query above through
             * `DailyMetric`. With no explicit project list this reached every budgeted campaign in the
             * table: on the preview, one project's campaigns table summed 795K SAR of budget, 490K of
             * it on seven campaigns of five other projects across four other clients — rows that then
             * showed as «nothing measured in this window» because their spend is, correctly, not this
             * project's. The bound is the active project; an across-projects read keeps the tenant's;
             * a read that can state neither names nothing, because an unstatable scope is not «all».
             */
            ->when(
                ($this->projectIds === null || $this->projectIds === []) && ! $this->acrossProjects,
                fn ($q) => $project->hasProject() ? $q->where('project_id', $project->projectId()) : $q->whereRaw('1 = 0'),
            )
            ->when($tenant->hasTenant(), fn ($q) => $q->where('tenant_id', $tenant->tenantId()))
            ->when($this->campaignId !== null, fn ($q) => $q->where('id', $this->campaignId))
            ->when($this->campaignIds !== null && $this->campaignIds !== [], fn ($q) => $q->whereIn('id', $this->campaignIds))
            ->whereNull('deleted_at')
            ->where('total_budget', '>', 0)
            ->pluck('id')
            ->map(static fn (mixed $id): string => (string) $id);

        $ids = $campaignIds->map(static fn (mixed $id): string => (string) $id)->merge($budgeted)->unique()->values();

        $campaigns = $ids->isEmpty()
            ? collect()
            : DB::table('unified_campaigns')
                ->whereIn('id', $ids->all())
                ->get(['id', 'project_id', 'name', 'total_budget', 'budget_currency', 'status']);

        /*
         * BUDGET-HIERARCHY-001 — the PROVIDER's own ceiling per campaign, and where the campaign sits.
         *
         * The plan above is what somebody typed here; the limit the platform enforces is the figure
         * that actually stops delivery, and the account rung already paces against it. A campaign
         * rung that could not state it left the reader to open each platform. It is the same
         * arithmetic as the account cap (`accountBudgets()`): a lifetime budget counts whole, a daily
         * budget counts once per day of the window. A limit stated in two currencies is refused as a
         * sum, the way every other money figure here refuses; «not sent» is null, never zero.
         *
         * `providers` and `account_ids` are the campaign's place in the hierarchy — the platform and
         * the ad account its linked provider campaigns belong to — so the screen can drill from the
         * project down to a campaign without a second query per rung.
         */
        $placements = $ids->isEmpty()
            ? collect()
            : DB::table('external_campaigns')
                ->whereIn('unified_campaign_id', $ids->all())
                ->selectRaw('unified_campaign_id')
                ->selectRaw('COALESCE(SUM(lifetime_budget), 0) + COALESCE(SUM(CASE WHEN lifetime_budget IS NULL THEN daily_budget END), 0) * ? AS provider_limit', [$periodDays])
                ->selectRaw('COUNT(*) FILTER (WHERE lifetime_budget IS NOT NULL OR daily_budget IS NOT NULL) AS limited')
                ->selectRaw('COUNT(DISTINCT currency) FILTER (WHERE lifetime_budget IS NOT NULL OR daily_budget IS NOT NULL) AS limit_currencies')
                ->selectRaw('MIN(currency) FILTER (WHERE lifetime_budget IS NOT NULL OR daily_budget IS NOT NULL) AS limit_currency')
                ->selectRaw("STRING_AGG(DISTINCT provider, ',') AS providers")
                ->selectRaw("STRING_AGG(DISTINCT external_account_id::text, ',') AS account_ids")
                ->groupBy('unified_campaign_id')
                ->get()
                ->keyBy('unified_campaign_id');

        /*
         * Which projects the window measured AT ALL — the condition the zero below depends on.
         *
         * A budgeted campaign with no row is a measured zero only where the connector was answering,
         * and «the project has any measured row in the window» is the fact that says so. A project
         * with none — a stopped sync, a store not yet connected — has no zero to state, and stating
         * one put «0.00× — on budget» on the dashboard's first screen for money nobody had looked at.
         */
        $measuredProjects = array_flip(array_map(
            static fn ($id): string => (string) $id,
            $this->base($from, $to)->distinct()->pluck('project_id')->all(),
        ));

        $rows = [];
        foreach ($campaigns as $c) {
            $budget = (float) ($c->total_budget ?? 0);
            $budgetCurrency = $c->budget_currency;
            $row = $spentByCampaign[$c->id] ?? null;
            $nothingMeasured = false;

            /*
             * The figure that is REAL, and the unit it is in — through the one money contract.
             *
             * A converted sum is in the project's reporting currency; a withheld one in the platform's,
             * nameable only when the withheld rows agree on a currency. `Partial` (some converted + some
             * withheld) and `MixedCurrency` have NO single figure — `amount()` is null, and every
             * pacing derivation below refuses rather than pacing against the converted subset alone,
             * which is the one number an operator tops a campaign up on.
             */
            $scope = MoneyScope::of(
                (float) ($row->spent ?? 0),
                (int) ($row->spend_withheld_rows ?? 0),
                (float) ($row->spend_original ?? 0),
                (int) ($row->spend_original_currencies ?? 0),
                $row->spend_original_currency ?? null,
            );
            $spent = $scope->amount();
            $spentCurrency = $scope->currency($reportingCurrency);
            $hasSpend = $spent !== null;

            /*
             * No delivery at all is a measured ZERO, not an absent measurement.
             *
             * The money contract's caution is about sums that CANNOT be stated — a partial
             * conversion, two currencies at once. A campaign with no metric rows in the window is
             * not that: nothing was spent, so nothing needed converting, and the figure is zero in
             * whatever the budget is denominated in. Left as «unknown» it took its whole budget out
             * of the portfolio's remaining and pacing, which is the opposite of what an operator
             * planning next week needs to see.
             */
            if ($row === null && $budget > 0) {
                if (isset($measuredProjects[(string) $c->project_id])) {
                    $spent = 0.0;
                    $spentCurrency = $budgetCurrency;
                    $hasSpend = true;
                } else {
                    /*
                     * Owner directive 2026-10-09 §19 — nothing measured is not a zero; see the note
                     * above. `MoneyScope::of(0, …)` has already read the missing row as a measured
                     * zero, so the figure is withdrawn here explicitly rather than left to the state.
                     */
                    $nothingMeasured = true;
                    $spent = null;
                    $spentCurrency = null;
                    $hasSpend = false;
                }
            }

            /*
             * Comparable only when a single spend figure exists AND it is denominated like the budget.
             * Otherwise the ratio divides riyals by dollars, or by nothing at all — refused, with the
             * reason carried in `pacing_basis`.
             */
            $comparable = $hasSpend
                && $budget > 0
                && is_string($spentCurrency)
                && is_string($budgetCurrency)
                && strtoupper($spentCurrency) === strtoupper($budgetCurrency);

            $expected = $budget * $elapsedFraction;
            $projected = $hasSpend ? ($elapsedFraction > 0 ? $spent / $elapsedFraction : $spent) : null;

            $placement = $placements[(string) $c->id] ?? null;
            $limitStated = $placement !== null
                && (int) $placement->limited > 0
                && (int) $placement->limit_currencies <= 1
                && (float) $placement->provider_limit > 0.0;

            $rows[] = [
                'campaign_id' => $c->id,
                /*
                 * The grain the caller groups by. A roll-up over several projects — the client rung —
                 * would otherwise have to run this query once per project to learn which project a
                 * campaign's money sits in, and the cost would grow with the agency.
                 */
                'project_id' => (string) $c->project_id,
                'campaign_name' => $c->name,
                'status' => $c->status,
                'budget' => round($budget, 2),
                'budget_currency' => $budgetCurrency,
                'spent' => $hasSpend ? round($spent, 2) : null,
                'spent_currency' => $spentCurrency,
                /*
                 * FX-APPLY-001 — the plan in the reporting currency and, where the units differ, the spend in the plan's own
                 * currency, both through FxEngine (window's last day). The figures above stay as they were; the ratios below
                 * still refuse a cross-currency division (`currency_mismatch`) — see docs/currency-engine/G-notes.md.
                 */
                'budget_fx' => $budget > 0 && is_string($budgetCurrency)
                    ? FxDisplay::forRequest()->one($budget, $budgetCurrency, $to, $reportingCurrency ?? ReportingCurrency::DEFAULT, 'metrics.budget_pacing')
                    : null,
                'spent_fx' => $hasSpend && is_string($spentCurrency) && is_string($budgetCurrency) && strtoupper($spentCurrency) !== strtoupper($budgetCurrency)
                    ? FxDisplay::forRequest()->one($spent, $spentCurrency, $to, $budgetCurrency, 'metrics.budget_pacing')
                    : null,
                'spend_withheld' => $scope->state === MoneyState::CompleteWithheld,
                'spend_state' => $nothingMeasured ? 'nothing_measured_in_window' : $scope->state->value,
                /* False only where the whole project's window holds no measured row — not a zero, an absence. */
                'measured' => ! $nothingMeasured,
                'remaining' => $comparable ? round($budget - $spent, 2) : null,
                'consumed_pct' => $comparable ? round($spent / $budget, 4) : null,
                'pace' => $comparable && $expected > 0 ? round($spent / $expected, 3) : null, // >1 over-pacing
                'projected_spend' => $projected !== null ? round($projected, 2) : null,
                /*
                 * BUDGET-GOVERNANCE-001 — three figures the owner's spreadsheet has, each answering
                 * something the others cannot.
                 *
                 * `expected_to_date` is the number `pace` already divides BY: the product knew it and
                 * never showed it, so a reader told «1.3×» could not check it or see which of the two
                 * figures had moved. `daily_average` is what an operator multiplies by the days left
                 * when deciding whether to intervene today or on Thursday. `over_under` is the overrun
                 * in money — «projected 46,000» against a 40,000 plan makes the reader subtract, and
                 * the difference IS the decision.
                 *
                 * All three withhold exactly where the row withholds. They are derived from the same
                 * two figures, and a column stating a number the cell beside it refuses would be the
                 * money contract broken by a new door.
                 */
                'expected_to_date' => $comparable ? round($expected, 2) : null,
                'daily_average' => $comparable ? round($spent / $elapsedDays, 2) : null,
                /* The day the pace is measured through when it is not today; null means today. */
                'paced_through' => $pacedThrough,
                'over_under' => $comparable && $projected !== null ? round($projected - $budget, 2) : null,
                /* BUDGET-HIERARCHY-001 — the platform's own ceiling and the campaign's place in the hierarchy (see above). */
                'provider_limit' => $limitStated ? round((float) $placement->provider_limit, 2) : null,
                'provider_limit_currency' => $limitStated ? $placement->limit_currency : null,
                'provider_limit_basis' => $placement === null || (int) $placement->limited === 0
                    ? 'not_sent'
                    : ((int) $placement->limit_currencies > 1 ? 'mixed_currency' : 'stated'),
                'providers' => $placement?->providers ? explode(',', (string) $placement->providers) : [],
                'account_ids' => $placement?->account_ids ? explode(',', (string) $placement->account_ids) : [],
                /*
                 * Why pacing is absent, when it is. `comparable` — computed. `currency_mismatch` —
                 * the spend is real but denominated differently from the plan. `no_budget` — nobody
                 * set one. `partial`/`mixed_currency` — there is no single spend figure to pace at all.
                 */
                'pacing_basis' => $comparable
                    ? 'comparable'
                    : ($nothingMeasured
                        ? 'nothing_measured_in_window'
                        : (! $hasSpend
                            ? $scope->state->value
                            : ($budget > 0 ? 'currency_mismatch' : 'no_budget'))),
            ];
        }
        usort($rows, fn ($a, $b) => ($b['pace'] ?? 0) <=> ($a['pace'] ?? 0));

        return $rows;
    }

    /**
     * The same pacing, folded to one row per PLATFORM — CLIENT-REPORT-ENTITY-BOUNDARY-001.
     *
     * A client link stated pacing per campaign, which meant the block that answers «is anything about
     * to run out?» could only answer it by naming the agency's own campaigns. The question survives
     * the fold; the campaign plan does not. Platform is the aggregate channel a client already reads
     * everywhere else on the page, so the row keeps its meaning without acquiring a new vocabulary.
     *
     * It folds `budgetPacing()`'s OWN rows rather than re-deriving them, so the operator's pacing
     * screen and the client's can never be computed from different sets and disagree about one period.
     *
     * ## Where the platform comes from
     *
     * A budget belongs to a unified campaign, and a unified campaign has no platform — its spend does.
     * So the split is read from the metric rows, and a campaign whose spend landed on more than one
     * platform has a plan that cannot be divided between them: its budget is left out and every bucket
     * it touched says `campaign_spans_platforms` instead of pacing against a plan it only partly holds.
     *
     * ## Why a bucket refuses rather than pacing what it can
     *
     * Pace is spend ÷ the plan for that spend. Summing budgets and dividing the platform's whole spend
     * by the result is only that ratio when EVERY campaign that spent has a budget in the same unit.
     * Where one does not — nobody set a budget, it is stated in another currency, or the spend itself
     * is withheld — the sum is a denominator missing part of its numerator, and a bucket reading
     * «0.6×» would look comfortably under plan while the unbudgeted half runs. So the ratios are null
     * and `pacing_basis` names which of those it was, exactly as the per-campaign row does. `budget`
     * and `spent` still travel: they are true sums, and the reader can see them.
     *
     * `$oneUnit` (REPORT-BUDGET-ONE-CURRENCY-001, the client reports): where a plan and its spend are held in two currencies,
     * bring them to one through FxEngine so the row paces. `plan` states the spend in the plan's currency (the live link, whose
     * cards name each figure's own unit); `spend` states the plan in the spend's (a saved report prints every figure in the
     * report's one currency). Null leaves both as stored, which is what the mail and the analytics rungs read.
     */
    public function budgetPacingByProvider(Carbon $from, Carbon $to, Carbon $today, ?string $oneUnit = null): array
    {
        $periodDays = max(1, $from->diffInDays($to) + 1);
        // BUDGET-PACING-COVERAGE-001 — «elapsed» ends where the measurement ends, when that is earlier than today.
        $pacedThrough = $this->pacedThrough($from, $to, $today);
        $elapsedEnd = $pacedThrough !== null ? Carbon::parse($pacedThrough) : $today->min($to);
        $elapsedDays = max(1, $from->diffInDays($elapsedEnd) + 1);
        $elapsedFraction = min(1.0, $elapsedDays / $periodDays);

        /** @var array<string, list<string>> $platformsOf campaign id => the platforms its spend landed on */
        $platformsOf = [];
        /** @var array<string, array<string, float>> $splitSpend campaign id => platform => its spend there */
        $splitSpend = [];
        $spendRows = $this->base($from, $to)
            ->select('unified_campaign_id', 'provider')
            ->selectRaw("COALESCE(SUM(value) FILTER (WHERE metric_key = 'spend'), 0) AS spent")
            ->where('metric_key', 'spend')
            ->groupBy('unified_campaign_id', 'provider')
            ->get();

        foreach ($spendRows as $row) {
            $campaign = (string) ($row->unified_campaign_id ?? '');
            $provider = (string) ($row->provider ?? '');
            if ($campaign === '' || $provider === '') {
                continue;
            }
            $platformsOf[$campaign][] = $provider;
            $splitSpend[$campaign][$provider] = (float) ($row->spent ?? 0);
        }
        $platformsOf = array_map(fn ($p) => array_values(array_unique($p)), $platformsOf);

        $buckets = [];
        $paced = $this->budgetPacing($from, $to, $today);
        if ($oneUnit !== null) {
            $paced = $this->pacedInOneUnit($paced, $platformsOf, $oneUnit === 'plan');
        }

        foreach ($paced as $row) {
            $platforms = $platformsOf[(string) $row['campaign_id']] ?? [];
            $divisible = count($platforms) === 1;

            foreach ($platforms as $provider) {
                $bucket = $buckets[$provider] ?? [
                    'provider' => $provider,
                    'budget' => 0.0,
                    'budget_currency' => null,
                    'spent' => 0.0,
                    'spent_currency' => null,
                    'spend_withheld' => false,
                    'refusal' => null,
                ];

                if (! $divisible) {
                    // One plan, two platforms, no rule for splitting it. Say so rather than halving it.
                    $bucket['refusal'] ??= 'campaign_spans_platforms';
                } else {
                    $bucket['budget'] += (float) ($row['budget'] ?? 0);
                    $bucket['budget_currency'] = $this->agreedUnit(
                        $bucket['budget_currency'],
                        (float) ($row['budget'] ?? 0) > 0 ? $row['budget_currency'] : null,
                        $bucket['refusal'],
                    );
                }

                $bucket['spent_currency'] = $this->agreedUnit(
                    $bucket['spent_currency'],
                    $row['spent'] !== null ? $row['spent_currency'] : null,
                    $bucket['refusal'],
                );

                if ($row['spent'] === null) {
                    // No single spend figure for this campaign — `partial`, `mixed_currency`, and so on.
                    $bucket['refusal'] ??= (string) ($row['spend_state'] ?? 'partial');
                    $bucket['spent'] = null;
                } elseif ($bucket['spent'] !== null) {
                    /*
                     * A campaign that spans platforms is only in this bucket at all for its spend, and
                     * its spend is already split by the query above — so the split figure is added,
                     * never the campaign's whole total, which would be counted once per platform.
                     */
                    $bucket['spent'] += $divisible
                        ? (float) $row['spent']
                        : ($splitSpend[(string) $row['campaign_id']][$provider] ?? 0.0);
                }

                $bucket['spend_withheld'] = $bucket['spend_withheld'] || (bool) ($row['spend_withheld'] ?? false);

                // Spend with no plan behind it. Nothing for the bucket to pace against.
                if ($divisible && (float) ($row['budget'] ?? 0) <= 0 && (float) ($row['spent'] ?? 0) > 0) {
                    $bucket['refusal'] ??= 'no_budget';
                }
                if (($row['pacing_basis'] ?? '') === 'currency_mismatch') {
                    $bucket['refusal'] ??= 'currency_mismatch';
                }

                $buckets[$provider] = $bucket;
            }
        }

        $rows = [];
        foreach ($buckets as $bucket) {
            $budget = round((float) $bucket['budget'], 2);
            $spent = $bucket['spent'] === null ? null : round((float) $bucket['spent'], 2);

            $comparable = $bucket['refusal'] === null
                && $spent !== null
                && $budget > 0
                && is_string($bucket['budget_currency'])
                && is_string($bucket['spent_currency'])
                && strcasecmp($bucket['budget_currency'], $bucket['spent_currency']) === 0;

            $expected = $budget * $elapsedFraction;

            $rows[] = [
                'provider' => $bucket['provider'],
                'budget' => $budget,
                'budget_currency' => $bucket['budget_currency'],
                'spent' => $spent,
                'spent_currency' => $bucket['spent_currency'],
                'spend_withheld' => $bucket['spend_withheld'],
                'remaining' => $comparable ? round($budget - $spent, 2) : null,
                'consumed_pct' => $comparable ? round($spent / $budget, 4) : null,
                'pace' => $comparable && $expected > 0 ? round($spent / $expected, 3) : null,
                'projected_spend' => $spent !== null && $elapsedFraction > 0
                    ? round($spent / $elapsedFraction, 2)
                    : $spent,
                /* The same three as the campaign rung, withheld on the same verdict — see there. */
                'expected_to_date' => $comparable ? round($expected, 2) : null,
                'daily_average' => $comparable ? round($spent / $elapsedDays, 2) : null,
                /* The day the pace is measured through when it is not today; null means today. */
                'paced_through' => $pacedThrough,
                'over_under' => $comparable && $elapsedFraction > 0
                    ? round(($spent / $elapsedFraction) - $budget, 2)
                    : null,
                'pacing_basis' => $comparable
                    ? 'comparable'
                    : ($bucket['refusal'] ?? ($budget > 0 ? 'currency_mismatch' : 'no_budget')),
            ];
        }

        usort($rows, fn ($a, $b) => ($b['spent'] ?? 0) <=> ($a['spent'] ?? 0));

        return $rows;
    }

    /**
     * REPORT-BUDGET-ONE-CURRENCY-001 — the campaign rows of a platform with the plan and the spend in one currency.
     *
     * A platform is converted whole or not at all: converting some of its campaigns would add riyals to dollars inside one
     * bucket. A campaign on two platforms, or one with no rate, leaves its platforms as they were stored.
     *
     * @param  list<array<string, mixed>>  $rows  `budgetPacing()` rows
     * @param  array<string, list<string>>  $platformsOf
     * @return list<array<string, mixed>>
     */
    private function pacedInOneUnit(array $rows, array $platformsOf, bool $toPlan): array
    {
        $fx = $toPlan ? 'spent_fx' : 'budget_fx';
        $target = $toPlan ? 'budget_currency' : 'spent_currency';
        $refused = [];
        $unit = [];
        foreach ($rows as $row) {
            $platforms = $platformsOf[(string) $row['campaign_id']] ?? [];
            // In the spend's unit a campaign with no plan changes nothing: there is no plan to convert.
            if (! $toPlan && $row['pacing_basis'] === 'no_budget') {
                continue;
            }
            $currency = strtoupper((string) ($row[$target] ?? ''));
            $stated = $row['pacing_basis'] === 'comparable'
                || ($row['pacing_basis'] === 'currency_mismatch' && ($row[$fx]['converted_amount'] ?? null) !== null
                    && strtoupper((string) ($row[$fx]['currency'] ?? '')) === $currency);
            foreach ($platforms as $provider) {
                if (count($platforms) !== 1 || ! $stated || $currency === '' || ($unit[$provider] ??= $currency) !== $currency) {
                    $refused[$provider] = true;
                }
            }
        }

        return array_map(static function (array $row) use ($platformsOf, $refused, $toPlan, $fx, $target): array {
            $provider = ($platformsOf[(string) $row['campaign_id']] ?? [])[0] ?? null;
            if ($provider === null || isset($refused[$provider]) || $row['pacing_basis'] !== 'currency_mismatch') {
                return $row;
            }
            $row[$toPlan ? 'spent' : 'budget'] = (float) $row[$fx]['converted_amount'];
            $row[$toPlan ? 'spent_currency' : 'budget_currency'] = $row[$target];
            $row['pacing_basis'] = 'comparable';

            return $row;
        }, $rows);
    }

    /**
     * BUDGET-PLATFORM-LIFETIME-001 — Owner 2026-12-03: «حالة الميزانية» reads each platform's own lifetime limits.
     *
     * Per platform: the sum of the lifetime caps the platform holds on the campaigns that delivered in the window
     * (`external_campaigns.lifetime_budget`) of the ACTIVE campaigns that delivered in the window, the spend those same
     * campaigns carry inside the report's own window (Owner 2026-12-03: same period, active campaigns), what remains, the share
     * consumed and the pace against the campaigns' own start and end dates. A platform whose delivering campaigns
     * have no lifetime cap is absent here. A campaign with no end date leaves the pace unstated rather than invented.
     *
     * REPORT-BUDGET-ONE-CURRENCY-001 — the cap is held in the ad account's currency and the stored spend is in the reporting
     * one, so a riyal cap stood beside a dollar spend. The row is stated in ONE unit, the cap's: the platform's own amount
     * where it was billed in that unit, otherwise the day's spend converted at that day's rate. With no rate the spend keeps
     * its own unit and its own label, and the ratios are refused.
     *
     * @return list<array<string, mixed>>
     */
    public function platformLifetimeCaps(Carbon $from, Carbon $to, Carbon $today, ?string $spendCurrency): array
    {
        $delivered = $this->base($from, $to)
            ->whereNotNull('daily_metrics.external_campaign_id')
            ->distinct()
            ->pluck('daily_metrics.external_campaign_id')
            ->map(static fn ($id): string => (string) $id)
            ->all();

        if ($delivered === []) {
            return [];
        }

        // Owner 2026-12-03 — only the campaigns running now, and their spend in the SAME window the report reads.
        $capped = DB::table('external_campaigns')
            ->leftJoin('external_accounts', 'external_accounts.id', '=', 'external_campaigns.external_account_id')
            ->whereIn('external_campaigns.id', $delivered)
            ->where('external_campaigns.lifetime_budget', '>', 0)
            ->where('external_campaigns.status', 'active')
            ->select(['external_campaigns.id', 'external_campaigns.provider', 'external_campaigns.lifetime_budget', 'external_campaigns.starts_at', 'external_campaigns.ends_at'])
            // A platform states a cap in its account's currency; a campaign row that names none is read from its account.
            ->selectRaw("UPPER(COALESCE(NULLIF(external_campaigns.currency, ''), NULLIF(external_accounts.currency, ''))) AS currency")
            ->get();

        if ($capped->isEmpty()) {
            return [];
        }

        $spendRows = $this->base($from, $to)
            ->whereIn('daily_metrics.external_campaign_id', $capped->pluck('id')->all())
            ->where('metric_key', 'spend')
            ->selectRaw('daily_metrics.external_campaign_id AS campaign, daily_metrics.metric_date AS day')
            ->selectRaw('UPPER(daily_metrics.project_currency) AS unit, UPPER(daily_metrics.original_currency) AS original_unit')
            ->selectRaw('SUM(daily_metrics.value) AS amount, SUM(daily_metrics.original_amount) AS original')
            ->selectRaw('COUNT(*) - COUNT(daily_metrics.value) AS without_amount, COUNT(*) - COUNT(daily_metrics.original_amount) AS without_original')
            ->groupByRaw('1, 2, 3, 4')
            ->get()
            ->groupBy('campaign');

        $fx = FxDisplay::forRequest();
        $rows = [];
        foreach ($capped->groupBy('provider') as $provider => $campaigns) {
            $units = $campaigns->pluck('currency')->unique()->values();
            // One unit for the row: the caps' own where they agree, else the reporting one with each cap converted to it.
            $currency = $units->count() === 1 ? $units->first() : ($spendCurrency === null ? null : strtoupper($spendCurrency));

            $caps = [];
            foreach ($campaigns as $c) {
                $caps[(string) $c->id] = $c->currency === $currency
                    ? (float) $c->lifetime_budget
                    : ($c->currency === null || $currency === null ? null : ($fx->one((float) $c->lifetime_budget, $c->currency, $today, $currency, 'metrics.lifetime_cap')['converted_amount'] ?? null));
            }
            // Caps in units nobody can bring together have no sum, and adding them raw would print one.
            $cap = in_array(null, $caps, true) && $units->count() > 1 ? null : round((float) $campaigns->sum(static fn ($c): float => $caps[(string) $c->id] ?? (float) $c->lifetime_budget), 2);

            $inUnit = $currency === null ? null : 0.0;
            $stored = 0.0;
            $withheld = false;
            foreach ($campaigns as $c) {
                foreach ($spendRows[$c->id] ?? [] as $r) {
                    $stored += (float) $r->amount;
                    $withheld = $withheld || (int) $r->without_amount > 0;
                    if ($inUnit === null) {
                        continue;
                    }
                    if ($r->original_unit === $currency && (int) $r->without_original === 0) {
                        $inUnit += (float) $r->original;

                        continue;
                    }
                    $unit = $r->unit ?? $spendCurrency;
                    $part = (int) $r->without_amount > 0 || $unit === null
                        ? null
                        : (strcasecmp($unit, $currency) === 0
                            ? (float) $r->amount
                            : ($fx->one((float) $r->amount, $unit, (string) $r->day, $currency, 'metrics.lifetime_cap')['converted_amount'] ?? null));
                    $inUnit = $part === null ? null : $inUnit + (float) $part;
                }
            }

            $comparable = $inUnit !== null && $cap !== null;
            $spent = $inUnit !== null ? round($inUnit, 2) : ($withheld ? null : round($stored, 2));

            // Expected spend to date: each capped campaign's cap × the share of its own run that has elapsed.
            $expected = 0.0;
            $dated = true;
            foreach ($campaigns as $c) {
                if ($c->starts_at === null || $c->ends_at === null) {
                    $dated = false;
                    break;
                }
                $start = Carbon::parse($c->starts_at);
                $end = Carbon::parse($c->ends_at);
                $length = max(1, $start->diffInSeconds($end));
                $elapsed = min(1.0, max(0.0, $start->diffInSeconds($today->copy()->max($start)) / $length));
                $expected += ($caps[(string) $c->id] ?? 0.0) * $elapsed;
            }

            $rows[] = [
                'provider' => (string) $provider,
                'basis' => 'lifetime_cap',
                'campaigns' => $campaigns->count(),
                'budget' => $cap,
                'budget_currency' => $currency,
                'spent' => $spent,
                'spent_currency' => $inUnit !== null ? $currency : $spendCurrency,
                'spend_withheld' => $spent === null,
                'remaining' => $comparable ? round($cap - $spent, 2) : null,
                'consumed_pct' => $comparable && $cap > 0 ? round($spent / $cap, 4) : null,
                'pace' => $comparable && $dated && $expected > 0 ? round($spent / $expected, 3) : null,
                'projected_spend' => null,
                'pacing_basis' => $comparable ? ($dated ? 'comparable' : 'no_end_date') : 'currency_mismatch',
            ];
        }

        usort($rows, static fn ($a, $b) => ($b['budget'] ?? 0) <=> ($a['budget'] ?? 0));

        return $rows;
    }

    /**
     * The unit a bucket is denominated in — or a mismatch, recorded on the bucket.
     *
     * The first stated unit sets it. A second, different one is not converted here: conversion is the
     * money contract's job upstream, and a helper that quietly picked one would state a sum in a
     * currency half of it is not in.
     */
    private function agreedUnit(?string $held, ?string $stated, ?string &$refusal): ?string
    {
        if (! is_string($stated) || $stated === '') {
            return $held;
        }
        if ($held === null) {
            return $stated;
        }
        if (strcasecmp($held, $stated) !== 0) {
            $refusal ??= 'currency_mismatch';
        }

        return $held;
    }

    /** Adds ROAS/CPA/CTR/CPC/CPM to a row of base sums. */
    /**
     * The one place a derived ratio is computed, from the base figures it is a ratio OF.
     *
     * Public because a caller outside this class needs the same rule for a POOLED comparator: the
     * report's platform notes were comparing each platform to the unweighted mean of the platforms'
     * ratios, which one tiny budget with a freak return drags far above anything the account
     * achieved. Handing this the summed base metrics answers «what did the account actually do»
     * without a second formula existing anywhere.
     *
     * @param  array<string, mixed>  $row  summed BASE metrics — not ratios
     * @return array<string, mixed>
     */
    public function derive(array $row): array
    {
        return $this->withDerived($row);
    }

    private function withDerived(array $row): array
    {
        $impr = (float) ($row['impressions'] ?? 0);
        $clicks = (float) ($row['clicks'] ?? 0);
        $conv = (float) ($row['conversions'] ?? 0);
        $spend = (float) ($row['spend'] ?? 0);
        $revenue = (float) ($row['revenue'] ?? 0);
        $reach = (float) ($row['reach'] ?? 0);
        // REACH-DEDUP-001 — a sum of several provider reaches is not reach; see `REACH_TRUTH`.
        $reachDeduplicated = self::reachIsProviderDeduplicated($row);
        $videoViews = (float) ($row['video_views'] ?? 0);
        $videoCompletions = (float) ($row['video_completions'] ?? 0);
        $lpv = (float) ($row['landing_page_views'] ?? 0);
        /*
         * LEADS-ALL-SOURCES-001 (Owner 2026-11-30) — «العملاء المحتملون» is every lead the platform reported: its native form
         * (`form_leads`: Meta instant form, TikTok Instant Form, Snapchat Lead Form) plus `leads` (Meta messaging, LinkedIn one-click).
         * The two keys never carry the same event, so the sum counts nobody twice. Snapchat and TikTok publish native leads only as
         * `form_leads` at the campaign grain, so reading `leads` alone printed 0 on analytics and campaigns beside a report showing 133.
         * `form_leads` itself stays below, unchanged, for the surfaces that show the native form apart.
         */
        $leads = (float) ($row['leads'] ?? 0) + (float) ($row['form_leads'] ?? 0);
        $qualifiedLeads = (float) ($row['qualified_leads'] ?? 0);
        $purchases = (float) ($row['purchases'] ?? 0);
        $installs = (float) ($row['installs'] ?? 0);
        $registrations = (float) ($row['registrations'] ?? 0);
        $inAppEvents = (float) ($row['in_app_events'] ?? 0);
        $engagements = (float) ($row['engagements'] ?? 0);

        /*
         * DERIVED-WITHHELD-001 — a ratio over money is stated only over COMPLETE money.
         *
         * `SUM(spend)` ignores a row whose conversion was withheld (no rate, so `value` is NULL), so
         * `$spend` here is the converted SUBSET, while results, clicks and impressions are counted for
         * every row. Dividing one population by another printed a CPA of ~$1 beside a withheld spend
         * on Production. A cost ratio, ROAS and AOV are therefore absent — null, never zero, never a
         * smaller-looking number — whenever a contributing row is withheld; they return by themselves
         * once the rate exists and the rows are renormalised. Counts and money-free ratios are
         * untouched.
         */
        $spendWithheld = (int) ($row['spend_withheld_rows'] ?? 0) > 0;
        $revenueWithheld = (int) ($row['revenue_withheld_rows'] ?? 0) > 0;
        $costOk = ! $spendWithheld;

        return [
            // base sums
            'impressions' => round($impr, 2),
            'clicks' => round($clicks, 2),
            'conversions' => round($conv, 2),
            'spend' => round($spend, 2),
            'revenue' => round($revenue, 2),

            /*
             * FX-WITHHELD-UI-001 — carried through, because this method returns a fresh literal and
             * anything not named here is silently dropped. That is exactly how the withholding
             * became invisible: the aggregate existed in SQL and never reached a caller.
             */
            'spend_withheld_rows' => (int) ($row['spend_withheld_rows'] ?? 0),
            'spend_original' => round((float) ($row['spend_original'] ?? 0), 2),
            'revenue_withheld_rows' => (int) ($row['revenue_withheld_rows'] ?? 0),
            'revenue_original' => round((float) ($row['revenue_original'] ?? 0), 2),
            'money_original_currency' => $row['money_original_currency'] ?? null,
            'money_original_currencies' => (int) ($row['money_original_currencies'] ?? 0),
            'reach' => $reachDeduplicated ? round($reach, 2) : null,
            'video_views' => round($videoViews, 2),
            'video_completions' => round($videoCompletions, 2),
            'landing_page_views' => round($lpv, 2),
            'leads' => round($leads, 2),
            'qualified_leads' => round($qualifiedLeads, 2),
            'form_leads' => round((float) ($row['form_leads'] ?? 0), 2),
            'purchases' => round($purchases, 2),
            // REPORT-SALES-FUNNEL-001 — the two basket steps are SUMMED in the pivot and were dropped here, so every KPI card read «no data» for
            // Add to Cart while the funnel beside it showed the real count. Whether a platform reported them is `reportedKeys`' job, not a zero's.
            'add_to_cart' => round((float) ($row['add_to_cart'] ?? 0), 2),
            'checkout' => round((float) ($row['checkout'] ?? 0), 2),
            'installs' => round($installs, 2),
            'registrations' => round($registrations, 2),
            'in_app_events' => round($inAppEvents, 2),
            'engagements' => round($engagements, 2),
            // derived KPIs (computed from the sums, never summed)
            // A return needs a revenue figure to divide: `revenue` arrives coalesced to 0 when nobody reported
            // any, and 0 ÷ spend is a «0.0×» claimed about a campaign that was never measured for revenue.
            // `revenue` arrives coalesced to 0 when nobody reported any, so a zero here is not a measurement.
            'roas' => FinancialRatios::roas($costOk && ! $revenueWithheld ? $spend : null, $revenue > 0 ? $revenue : null, 3),
            'cpa' => FinancialRatios::costPer($costOk ? $spend : null, $conv, 2),
            'ctr' => $impr > 0 ? round($clicks / $impr, 5) : null,
            'cpc' => FinancialRatios::costPer($costOk ? $spend : null, $clicks, 3),
            'cpm' => FinancialRatios::costPer($costOk ? $spend : null, $impr, 2, 1000.0),
            // Only over the provider's own deduplicated reach — never over a sum of reaches.
            'frequency' => $reachDeduplicated && $reach > 0 ? round($impr / $reach, 2) : null,
            'cpl' => FinancialRatios::costPer($costOk ? $spend : null, $leads, 2),
            'cpi' => FinancialRatios::costPer($costOk ? $spend : null, $installs, 2),
            'cpe' => FinancialRatios::costPer($costOk ? $spend : null, $engagements, 3),
            'aov' => ! $revenueWithheld && $purchases > 0 ? round($revenue / $purchases, 2) : null,
            'conversion_rate' => $clicks > 0 ? round($conv / $clicks, 5) : null,
            'engagement_rate' => $impr > 0 ? round($engagements / $impr, 5) : null,
            'video_completion_rate' => $videoViews > 0 ? round($videoCompletions / $videoViews, 5) : null,
        ];
    }
}
