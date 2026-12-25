<?php

declare(strict_types=1);

use App\Domains\Agents\Http\Controllers\ActionProposalController;
use App\Domains\Agents\Http\Controllers\AgentAutonomyController;
use App\Domains\Agents\Http\Controllers\AgentChatController;
use App\Domains\Agents\Http\Controllers\AgentMandateController;
use App\Domains\Agents\Http\Controllers\AgentRebalancePlanController;
use App\Domains\Agents\Http\Controllers\AgentRoutinesController;
use App\Domains\Agents\Http\Controllers\AgentRulesController;
use App\Domains\Agents\Http\Controllers\AgentSpendCapController;
use App\Domains\Analytics\Http\Controllers\AnalyticsReadController;
use App\Domains\Analytics\Http\Controllers\InfluencerLinkController;
use App\Domains\Automation\Http\Controllers\AutomationRulesController;
use App\Domains\Branding\Http\Controllers\ScopedLogoController;
use App\Domains\Campaigns\Http\Controllers\CampaignManagementController;
use App\Domains\Campaigns\Http\Controllers\CreativeAnalysisController;
use App\Domains\Campaigns\Http\Controllers\GoogleKeywordController;
use App\Domains\Campaigns\Http\Controllers\GoogleSearchController;
use App\Domains\Campaigns\Http\Controllers\LaunchPlanController;
use App\Domains\Campaigns\Http\Controllers\LaunchUploadController;
use App\Domains\Commerce\Http\Controllers\StoreAnalyticsController;
use App\Domains\Commerce\Http\Controllers\StoreFunnelController;
use App\Domains\Disclaimers\Http\Controllers\DisclaimerController;
use App\Domains\Forms\Http\Controllers\ConversionDestinationController;
use App\Domains\Forms\Http\Controllers\FormDataController;
use App\Domains\Forms\Http\Controllers\FormFunnelController;
use App\Domains\Forms\Http\Controllers\LeadFormController;
use App\Domains\Funding\Http\Controllers\ProjectBudgetController;
use App\Domains\Integrations\Http\Controllers\SiteAnalyticsController;
use App\Domains\Metrics\Http\Controllers\AttributionSettingsController;
use App\Domains\Metrics\Http\Controllers\AttributionWindowController;
use App\Domains\Metrics\Http\Controllers\AudienceController;
use App\Domains\Metrics\Http\Controllers\LiveOperatingViewController;
use App\Domains\Metrics\Http\Controllers\MetricsController;
use App\Domains\Metrics\Http\Controllers\PeriodController;
use App\Domains\Metrics\Http\Controllers\SavedDashboardViewController;
use App\Domains\Metrics\Http\Controllers\SpendLimitController;
use App\Domains\Metrics\Http\Controllers\SyncRunController;
use App\Domains\Notifications\Http\Controllers\NotificationController;
use App\Domains\Projects\Http\Controllers\PortfolioController;
use App\Domains\Projects\Http\Controllers\ProjectCapabilityController;
use App\Domains\Projects\Http\Controllers\ProjectController;
use App\Domains\Projects\Http\Controllers\ProjectMembershipController;
use App\Domains\Projects\Http\Controllers\ProjectOverviewController;
use App\Domains\Reports\Http\Controllers\LiveDrilldownController;
use App\Domains\Reports\Http\Controllers\LiveReportBuilderController;
use App\Domains\Reports\Http\Controllers\ProjectReportViewsController;
use App\Domains\Reports\Http\Controllers\ReportAnnotationController;
use App\Domains\Reports\Http\Controllers\ReportAttentionController;
use App\Domains\Reports\Http\Controllers\ReportAutoComposeController;
use App\Domains\Reports\Http\Controllers\ReportBreakdownController;
use App\Domains\Reports\Http\Controllers\ReportController;
use App\Domains\Reports\Http\Controllers\ReportIdentityController;
use App\Domains\Reports\Http\Controllers\ReportLinksController;
use App\Domains\Reports\Http\Controllers\ReportMailController;
use App\Domains\Reports\Http\Controllers\ReportMailScheduleController;
use App\Domains\Reports\Http\Controllers\ReportPrintController;
use App\Domains\Reports\Http\Controllers\ReportScheduleController;
use App\Domains\Reports\Http\Controllers\ReportScopeController;
use App\Domains\Reports\Http\Controllers\ReportSectionController;
use App\Domains\Reports\Http\Controllers\ReportShareController;
use App\Domains\Reports\Http\Controllers\ReportVersionController;
use App\Domains\Reports\Http\Controllers\ResultEventsController;
use App\Domains\Subscriptions\Http\Middleware\EnsureWithinPlanLimit;
use App\Domains\Tasks\Http\Controllers\TaskController;
use App\Domains\Tracking\Http\Controllers\TrackingSummaryController;
use App\Domains\Widgets\Http\Controllers\WidgetLayoutController;
use Illuminate\Support\Facades\Route;

// Project management (tenant-scoped; not project-context-bound).
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency'])->prefix('projects')->name('projects.')->group(function (): void {
    Route::get('/', [ProjectController::class, 'index'])->name('index');
    Route::post('/', [ProjectController::class, 'store'])->name('store')
        ->middleware(EnsureWithinPlanLimit::class.':projects');
    Route::get('{project}', [ProjectController::class, 'show'])->name('show');
    Route::match(['put', 'patch'], '{project}', [ProjectController::class, 'update'])->name('update');
    /*
     * Clone and restore are CREATES as far as a cap is concerned — PAY-AUDIT-001.
     *
     * `usage('projects')` counts live, unarchived projects, so archiving frees a slot and restoring
     * takes one back. A cap guarding only `store` would be trivially walked around by archiving,
     * creating, and restoring.
     */
    Route::post('{project}/clone', [ProjectController::class, 'clone'])->name('clone')
        ->middleware(EnsureWithinPlanLimit::class.':projects');
    Route::post('{project}/archive', [ProjectController::class, 'archive'])->name('archive');
    // PROJECT-LIFECYCLE-001 — what archiving would stop (read-only) and the transition log.
    Route::get('{project}/archive-impact', [ProjectController::class, 'archiveImpact'])->name('archive-impact');
    Route::get('{project}/lifecycle', [ProjectController::class, 'lifecycleHistory'])->name('lifecycle');
    Route::post('{project}/restore', [ProjectController::class, 'restore'])->name('restore')
        ->middleware(EnsureWithinPlanLimit::class.':projects');
    // PROJECT-LIFECYCLE-001 §4–§5 (N2) — restore window, permanent delete from «المحذوفات», move to another client.
    Route::get('{project}/restore-impact', [ProjectController::class, 'restoreImpact'])->name('restore-impact');
    Route::post('{project}/purge', [ProjectController::class, 'purge'])->name('purge');
    Route::get('{project}/move-impact', [ProjectController::class, 'moveImpact'])->name('move-impact');
    Route::post('{project}/move', [ProjectController::class, 'move'])->name('move');
    Route::post('{project}/pause', [ProjectController::class, 'pause'])->name('pause');
    Route::post('{project}/resume', [ProjectController::class, 'resume'])->name('resume');

    /*
     * PROJECT-DELETE-001 — «حذف المشروع», which the product did not have.
     *
     * Deliberately beside archive rather than inside the project-context group: this is management
     * OF a project, not work done INSIDE one, and it is the same reach check the other lifecycle
     * routes use. The impact read is a GET because a confirmation dialog must be able to ask what
     * will happen without anything happening.
     */
    Route::get('{project}/deletion-impact', [ProjectController::class, 'deletionImpact'])->name('deletion-impact');
    Route::delete('{project}', [ProjectController::class, 'destroy'])->name('destroy');
});

/*
 * PORTFOLIO-SCOPE-001 — «جميع المشاريع», asked for by name.
 *
 * Its own route on purpose. A portfolio served from the project endpoint with the id left out would
 * be exactly the fallback this unit forbids: nobody would have chosen it, and no surface downstream
 * could tell «the agency» from «a project nobody picked» — including the one drawing the heading.
 */
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency'])->prefix('portfolio')->name('portfolio.')->group(function (): void {
    Route::get('overview', [PortfolioController::class, 'overview'])->name('overview');
});

// DASH-010-E: saved dashboard views (persisted per user + tenant; not project-scoped).
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency'])->prefix('dashboard/saved-views')->name('dashboard.saved-views.')->group(function (): void {
    Route::get('/', [SavedDashboardViewController::class, 'index'])->name('index');
    Route::post('/', [SavedDashboardViewController::class, 'store'])->name('store');
    Route::get('{view}', [SavedDashboardViewController::class, 'show'])->name('show');
    Route::match(['put', 'patch'], '{view}', [SavedDashboardViewController::class, 'update'])->name('update');
    Route::delete('{view}', [SavedDashboardViewController::class, 'destroy'])->name('destroy');
    Route::post('{view}/default', [SavedDashboardViewController::class, 'setDefault'])->name('default');
});

// Project-scoped resources (ResolveProject enforces project isolation).
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency', 'project'])->prefix('projects/{project}')->name('projects.scoped.')->group(function (): void {
    Route::get('overview', [ProjectOverviewController::class, 'show'])->middleware('project.can:dashboard.view')->name('overview');

    /*
     * TEAM-PROJECT-RBAC-001 — the capability set, for drawing the rail and nothing else.
     *
     * Deliberately NOT behind a `project.can:` of its own: every capability it could require is one
     * this endpoint exists to report on, so gating it would make the rail undrawable for exactly the
     * people whose rail differs. The `project` middleware above has already established that this
     * person may reach the project, and the answer is about themselves — it names no other member and
     * no other project.
     */
    Route::get('capabilities', [ProjectCapabilityController::class, 'index'])->name('capabilities');

    /*
     * REPORT-IDENTITY-001 — the two identities a report for this project will carry.
     *
     * Project-scoped because that is what decides them: `ResolveProject` has already proved this
     * project belongs to the caller's tenant, so the resolver cannot be pointed at another one. The
     * logo is addressed by ROLE and re-resolved from the project — there is no asset id in the URL
     * to edit, which is the rule the shared link already follows.
     *
     * A read, and it writes nothing: the identity is resolved from an unsaved report carrying only
     * the project id.
     *
     * `project.can:reports.view` because that is the thing being previewed — who a REPORT for this
     * project would name. `ProjectRouteCapabilityCoverageTest` refuses a project route that answers
     * to the tenant role alone, and it was right to: the controller's `reports.view` is the
     * TENANT's permission, which every member of the agency holds, while the project capability is
     * what decides whether this person may see this client's reports at all.
     */
    Route::get('report-identity', [ReportIdentityController::class, 'show'])
        ->middleware('project.can:reports.view')
        ->name('report-identity.show');
    Route::get('report-identity/logo/{role}', [ReportIdentityController::class, 'logo'])
        ->middleware('project.can:reports.view')
        ->whereIn('role', ['auto', 'agency', 'client'])
        ->name('report-identity.logo');
    /*
     * Removing a mark is a BRANDING act performed from the report screen, so the project capability
     * is still `reports.view` — this is the screen a report is built on — and the controller requires
     * `branding.manage` on top. Both, not either: seeing a client's reports is not permission to
     * change that client's brand.
     */
    Route::delete('report-identity/logo/{role}', [ReportIdentityController::class, 'removeLogo'])
        ->middleware('project.can:reports.view')
        ->whereIn('role', ['agency', 'client'])
        ->name('report-identity.logo.remove');

    // LOGO-UPLOAD-001 — the project's own logo as a file (falls back to the client's, then the agency's).
    Route::get('logo', [ScopedLogoController::class, 'showProject'])->middleware('project.can:reports.view')->name('logo.show');
    Route::get('logo/file', [ScopedLogoController::class, 'fileProject'])->middleware('project.can:reports.view')->name('logo.file');
    Route::post('logo', [ScopedLogoController::class, 'storeProject'])->middleware('project.can:reports.view')->name('logo.store');
    Route::delete('logo', [ScopedLogoController::class, 'destroyProject'])->middleware('project.can:reports.view')->name('logo.destroy');

    // Effective disclaimer/methodology copy for live surfaces (dashboard/analytics/live report).
    Route::get('disclaimer', [DisclaimerController::class, 'resolve'])->name('disclaimer.resolve');

    // C3 metrics aggregation (read-only; requires campaigns.view). ANALYTICS-READ-CACHE-001 — each read is kept 60 s per person.
    Route::get('metrics/summary', [MetricsController::class, 'summary'])->middleware('read.cache:60')->name('metrics.summary');
    Route::get('metrics/timeseries', [MetricsController::class, 'timeseries'])->middleware('read.cache:60')->name('metrics.timeseries');
    Route::get('metrics/drivers', [MetricsController::class, 'drivers'])->middleware('read.cache:60')->name('metrics.drivers');
    Route::get('metrics/platforms', [MetricsController::class, 'platforms'])->middleware('read.cache:60')->name('metrics.platforms');
    Route::get('metrics/accounts', [MetricsController::class, 'accounts'])->middleware('read.cache:60')->name('metrics.accounts');
    Route::get('metrics/accounts/pulse', [MetricsController::class, 'accountPulse'])->middleware('read.cache:60')->name('metrics.accounts.pulse');
    Route::get('metrics/campaigns', [MetricsController::class, 'campaigns'])->middleware('read.cache:60')->name('metrics.campaigns');
    /*
     * UX-MULTISELECT-SCALE-001 — the filter's options, searched on the server rather than filled from
     * the full metric breakdown. Declared beside it so the two stay visibly related: one carries
     * figures, the other deliberately does not.
     */
    Route::get('metrics/campaign-options', [MetricsController::class, 'campaignOptions'])->name('metrics.campaign-options');
    /*
     * FORMS-HUB-001 — the project's lead forms. `leads.view` reads, `leads.update` changes; both are asked of
     * the project inside the controller, with the module gate on the route.
     */
    Route::middleware('module:forms_hub')->group(function (): void {
        Route::get('forms', [LeadFormController::class, 'index'])->middleware('project.can:leads.view')->name('forms.index');
        Route::post('forms', [LeadFormController::class, 'store'])->middleware('project.can:leads.update')->name('forms.store');
        Route::get('forms/{form}', [LeadFormController::class, 'show'])->middleware('project.can:leads.view')->name('forms.show');
        Route::patch('forms/{form}', [LeadFormController::class, 'update'])->middleware('project.can:leads.update')->name('forms.update');
        Route::post('forms/{form}/publish', [LeadFormController::class, 'publish'])->middleware('project.can:leads.update')->name('forms.publish');
        Route::post('forms/{form}/archive', [LeadFormController::class, 'archive'])->middleware('project.can:leads.update')->name('forms.archive');
        // FORMS-REFERRALS-001 — the link a lead can pass on, carrying a signed code that names them.
        Route::get('leads/{lead}/referral-link', [FormDataController::class, 'referralLink'])->middleware('project.can:leads.update')->name('leads.referral-link');
        // FORMS-PDPL-001 — a data subject's erasure of one lead (needs leads.delete as well; irreversible, so it asks to be confirmed).
        Route::post('leads/{lead}/erase', [FormDataController::class, 'erase'])->middleware('project.can:leads.update')->name('leads.erase');
        // FORMS-DASHBOARDS-001 — the funnel of one form, and of one link, for this project.
        Route::get('forms/{form}/funnel', [FormFunnelController::class, 'form'])->middleware('project.can:leads.view')->name('forms.funnel');
        Route::get('tracking-health', [FormFunnelController::class, 'health'])->middleware('project.can:leads.view')->name('tracking-health');
        Route::get('links/{link}/funnel', [FormFunnelController::class, 'link'])->middleware('project.can:leads.view')->name('links.funnel');
        // FORMS-DISPATCH-001 — where a lead's conversion is reported, and the ledger of every attempt.
        Route::get('conversion-destinations', [ConversionDestinationController::class, 'index'])->middleware('project.can:leads.view')->name('conversions.index');
        Route::post('conversion-destinations', [ConversionDestinationController::class, 'store'])->middleware('project.can:leads.update')->name('conversions.store');
        Route::patch('conversion-destinations/{destination}', [ConversionDestinationController::class, 'update'])->middleware('project.can:leads.update')->name('conversions.update');
        Route::delete('conversion-destinations/{destination}', [ConversionDestinationController::class, 'destroy'])->middleware('project.can:leads.update')->name('conversions.destroy');
        Route::post('conversion-destinations/{destination}/diagnose', [ConversionDestinationController::class, 'diagnose'])->middleware('project.can:leads.update')->name('conversions.diagnose');
        Route::get('conversion-deliveries', [ConversionDestinationController::class, 'deliveries'])->middleware('project.can:leads.view')->name('conversions.deliveries');
        Route::post('conversion-deliveries/{delivery}/retry', [ConversionDestinationController::class, 'retry'])->middleware('project.can:leads.update')->name('conversions.retry');
    });

    /*
     * CAMPAIGN-MGMT-DOMAIN-001 — the write-capability registry, read before any surface draws a
     * control. Project-scoped because the answer is per reader and per provider the project uses.
     */
    /*
     * LAUNCH-001 — the multi-platform launcher: a draft plan, a review, and an explicitly confirmed publish that
     * runs the same per-campaign write services the control tab uses.
     */
    // MCP-GOOGLE-SEARCH-001 — keywords, search terms, negatives, bidding and spend concentration of the project's own Google account; read only.
    Route::get('google-ads/search', [GoogleSearchController::class, 'show'])->middleware('project.can:campaigns.view')->name('google-ads.search');
    // MCP-GOOGLE-KEYWORDS-001 — one keyword or negative change on the project's own Google account: validated, sent, read back; nothing removed.
    Route::post('google-ads/keywords', [GoogleKeywordController::class, 'store'])->middleware('project.can:campaigns.manage')->name('google-ads.keywords');
    Route::get('launch/options', [LaunchPlanController::class, 'options'])->middleware('project.can:campaigns.view')->name('launch.options');
    Route::get('launch/strategy', [LaunchPlanController::class, 'strategy'])->middleware('project.can:campaigns.view')->name('launch.strategy');
    Route::get('launch/meta-pages', [LaunchPlanController::class, 'metaPages'])->middleware('project.can:campaigns.view')->name('launch.meta-pages');
    Route::get('launch/tiktok-identities', [LaunchPlanController::class, 'tiktokIdentities'])->middleware(['project.can:campaigns.view', 'throttle:30,1'])->name('launch.tiktok-identities');
    Route::get('launch/tiktok-posts', [LaunchPlanController::class, 'tiktokPosts'])->middleware(['project.can:campaigns.view', 'throttle:30,1'])->name('launch.tiktok-posts');
    // LAUNCH-UPLOAD-001 — the drop zone: a file arrives in pieces and is checked by its bytes before a publish may send it.
    Route::post('launch/uploads', [LaunchUploadController::class, 'start'])->middleware(['project.can:campaigns.manage', 'throttle:30,1'])->name('launch.uploads.start');
    Route::post('launch/uploads/{upload}/chunks', [LaunchUploadController::class, 'chunk'])->middleware(['project.can:campaigns.manage', 'throttle:600,1'])->name('launch.uploads.chunk');
    Route::post('launch/uploads/{upload}/finish', [LaunchUploadController::class, 'finish'])->middleware(['project.can:campaigns.manage', 'throttle:30,1'])->name('launch.uploads.finish');
    Route::post('launch/budget-split', [LaunchPlanController::class, 'budgetSplit'])->middleware('project.can:campaigns.view')->name('launch.budget-split');
    Route::get('launch/plans', [LaunchPlanController::class, 'index'])->middleware('project.can:campaigns.view')->name('launch.plans.index');
    Route::post('launch/plans', [LaunchPlanController::class, 'store'])->middleware('project.can:campaigns.manage')->name('launch.plans.store');
    Route::get('launch/plans/{plan}', [LaunchPlanController::class, 'show'])->middleware('project.can:campaigns.view')->name('launch.plans.show');
    Route::put('launch/plans/{plan}', [LaunchPlanController::class, 'update'])->middleware('project.can:campaigns.manage')->name('launch.plans.update');
    Route::post('launch/plans/{plan}/publish', [LaunchPlanController::class, 'publish'])->middleware('project.can:campaigns.manage')->name('launch.plans.publish');
    Route::get('campaign-management/capabilities', [CampaignManagementController::class, 'capabilities'])->middleware('project.can:campaigns.view')->name('campaign-management.capabilities');
    /*
     * ANALYTICS-DRILLDOWN-001 — the two rungs beneath a campaign.
     *
     * `{level}` is `ad_set` or `ad`; anything else is refused in the controller rather than
     * answered emptily, because an empty list reads as «this level has no data» and that is a
     * different statement from «there is no such level».
     */
    Route::get('metrics/entities/{level}', [MetricsController::class, 'entities'])->name('metrics.entities');
    // CAMPAIGN-020: side-by-side comparison of 2–5 campaigns of this project.
    Route::get('metrics/compare', [MetricsController::class, 'compare'])->name('metrics.compare');
    Route::get('metrics/funnel', [MetricsController::class, 'funnel'])->name('metrics.funnel');
    /*
     * FUNNEL-001 — «الفانل والمتجر»: the ad half and the store half in one place, with the source of
     * every number attached. Kept apart from `metrics/funnel`, which is the ad-only funnel over
     * `daily_metrics` and has no notion of an order.
     */
    Route::get('commerce/funnel', [StoreFunnelController::class, 'show'])->middleware('project.can:analytics.view')->name('commerce.funnel');
    // STORE-ANALYTICS-DEPTH-001 — the store's own reading, and each order tied to its source by evidence. No customer identity.
    Route::get('commerce/depth', [StoreAnalyticsController::class, 'depth'])->middleware('project.can:analytics.view')->name('commerce.depth');
    Route::get('commerce/customers', [StoreAnalyticsController::class, 'customers'])->middleware('project.can:analytics.view')->name('commerce.customers');
    Route::get('commerce/match', [StoreAnalyticsController::class, 'matchGrades'])->middleware('project.can:analytics.view')->name('commerce.match');
    Route::get('commerce/trail', [StoreAnalyticsController::class, 'trail'])->middleware('project.can:analytics.view')->name('commerce.trail');
    Route::get('commerce/journey', [StoreAnalyticsController::class, 'journey'])->middleware('project.can:analytics.view')->name('commerce.journey');
    Route::get('commerce/orders', [StoreAnalyticsController::class, 'orders'])->middleware('project.can:analytics.view')->name('commerce.orders');
    Route::get('commerce/orders/export', [StoreAnalyticsController::class, 'exportOrders'])->middleware('project.can:analytics.view')->name('commerce.orders.export');
    Route::get('commerce/orders/sources', [StoreAnalyticsController::class, 'sources'])->middleware('project.can:analytics.view')->name('commerce.orders.sources');
    Route::get('commerce/orders/sources/export', [StoreAnalyticsController::class, 'exportSources'])->middleware('project.can:analytics.view')->name('commerce.orders.sources.export');
    // REPORT-OBJECTIVE-001: spend and results split by marketing path, Direct and Blended apart.
    Route::get('metrics/objective-performance', [MetricsController::class, 'objectivePerformance'])->name('metrics.objective');
    /*
     * PLATFORM-DECISION-ANALYTICS-001 — each platform's contribution to each marketing path.
     *
     * Separate from `metrics/platforms`, which answers «how is each platform doing» with one set of
     * figures across every objective at once. This one answers «which platform is contributing most
     * to THIS objective», which is the question an operator actually has, and it is the only shape in
     * which platforms may be compared at all.
     */
    Route::get('metrics/platform-objectives', [MetricsController::class, 'platformObjectives'])->name('metrics.platform-objectives');
    Route::get('metrics/objective-leaders', [MetricsController::class, 'objectiveLeaders'])->name('metrics.objective-leaders');
    Route::get('metrics/objective-explanations', [MetricsController::class, 'objectiveExplanations'])->name('metrics.objective-explanations');
    Route::get('metrics/objective-paths', [MetricsController::class, 'objectivePathCards'])->name('metrics.objective-paths');
    Route::get('metrics/objective-trend', [MetricsController::class, 'objectiveTrend'])->name('metrics.objective-trend');
    Route::get('metrics/budget', [MetricsController::class, 'budget'])->middleware('project.can:budget.view')->name('metrics.budget');
    Route::get('metrics/budget-explanation', [MetricsController::class, 'budgetExplanation'])->middleware('project.can:budget.view')->name('metrics.budget-explanation');
    /*
     * BUDGET-GOVERNANCE-001 — the workspace's OWN limits, which the two routes above are not.
     *
     * `metrics/budget` paces against `unified_campaigns.total_budget`: the plan set inside the ad
     * platform, which the platform itself enforces. These are internal monitoring limits over scopes
     * no single platform can see, and nothing enforces them — every payload says so.
     */
    /*
     * TEAM-PROJECT-RBAC-001 — the first routes to carry a PROJECT capability.
     *
     * Reading a spend limit and changing one are different acts by different people: a management
     * viewer is entitled to know the ceiling, and setting it is a decision with money behind it.
     * `budget.view` and `budget.manage` say so on the route, so the refusal happens on the server
     * for every caller, ours or otherwise.
     */
    // ONE-BUDGET-001 — the approved budget (one source, the budget's own period) for the project-scoped pages.
    Route::get('approved-budget', ProjectBudgetController::class)->middleware('project.can:budget.view')->name('approved-budget');
    Route::get('spend-limits', [SpendLimitController::class, 'index'])->middleware('project.can:budget.view')->name('spend-limits.index');
    Route::post('spend-limits', [SpendLimitController::class, 'store'])->middleware('project.can:budget.manage')->name('spend-limits.store');
    Route::match(['put', 'patch'], 'spend-limits/{spendLimit}', [SpendLimitController::class, 'update'])->middleware('project.can:budget.manage')->name('spend-limits.update');
    Route::delete('spend-limits/{spendLimit}', [SpendLimitController::class, 'destroy'])->middleware('project.can:budget.manage')->name('spend-limits.destroy');
    // The PLATFORM rung, between the project total and the accounts — same guard as its neighbours.
    Route::get('metrics/budget-platforms', [MetricsController::class, 'budgetPlatforms'])->middleware('project.can:budget.view')->name('metrics.budget-platforms');
    Route::get('metrics/budget-accounts', [MetricsController::class, 'budgetAccounts'])->middleware('project.can:budget.view')->name('metrics.budget-accounts');
    Route::get('metrics/freshness', [MetricsController::class, 'freshness'])->name('metrics.freshness');
    // CLIENT-RESULTS-001 — the project's own Results, counted as its reports count them.
    Route::get('metrics/results', [MetricsController::class, 'results'])->middleware('read.cache:60')->name('metrics.results');
    // DATE-RANGE-001 — the Riyadh dates of a named period, and per account which complete days of it have no figures.
    Route::get('metrics/period', [PeriodController::class, 'resolve'])->name('metrics.period');
    Route::get('metrics/period-coverage', [PeriodController::class, 'coverage'])->name('metrics.period-coverage');
    // LIVE-OPERATING-VIEW-001 — per source: latest successful sync · source timestamp · next sync · state; never «real-time».
    Route::get('live-view', [LiveOperatingViewController::class, 'show'])->middleware('project.can:campaigns.view')->name('live-view');
    // NORM-001: what was done to the numbers before they were shown — currency, timezone, attribution,
    // source, objective comparability, and the canonical metric catalogue.
    Route::get('metrics/normalization', [MetricsController::class, 'normalization'])->name('metrics.normalization');
    // REPORT-OBJECTIVE-005: Platform-Reported vs Store-Confirmed, the attribution window each figure
    // was collected under, and what may be summed — the platforms' claims never are.
    Route::get('metrics/attribution', [MetricsController::class, 'attribution'])->name('metrics.attribution');
    // REPORT-VIEWS-001 — how often this project's shared report links were opened, across all of them.
    Route::get('report-views/summary', [ProjectReportViewsController::class, 'show'])->middleware('project.can:reports.view')->name('report-views.summary');
    // WIDGET-REGISTRY-001 — which widgets a surface shows for this project, resolved on the server.
    Route::get('widgets/{surface}', [WidgetLayoutController::class, 'show'])->middleware('project.can:analytics.view')->name('widgets.show');
    Route::put('widgets/{surface}', [WidgetLayoutController::class, 'update'])->middleware('project.can:reports.manage')->name('widgets.update');
    // WIDGET-REGISTRY-001 — which widgets ONE shared link shows a client; off until the link is told to show them.
    Route::get('reports/{report}/shares/{share}/widgets', [WidgetLayoutController::class, 'share'])->middleware('project.can:reports.view')->name('reports.shares.widgets.show')->whereUuid(['report', 'share']);
    Route::put('reports/{report}/shares/{share}/widgets', [WidgetLayoutController::class, 'updateShare'])->middleware('project.can:reports.manage')->name('reports.shares.widgets.update')->whereUuid(['report', 'share']);
    // TRACKING-SUMMARY-001 — recorded link activity, from the day advanced tracking was switched on.
    Route::get('tracking/summary', [TrackingSummaryController::class, 'show'])->middleware(['module:advanced_tracking', 'project.can:analytics.view'])->name('tracking.summary');
    // ATTRIB-CREDIT-001 — this project's fractional attribution rules; refused unless the module is switched on here.
    Route::get('attribution-settings', [AttributionSettingsController::class, 'show'])->middleware(['module:attribution_intelligence', 'project.can:analytics.view'])->name('attribution-settings.show');
    Route::put('attribution-settings', [AttributionSettingsController::class, 'update'])->middleware(['module:attribution_intelligence', 'project.can:reports.manage'])->name('attribution-settings.update');
    // ATTRIBUTION-WINDOW-DEFAULT-001 — the click window this project is measured under (default 7 days, view 1 day, impression time).
    Route::get('attribution-window', [AttributionWindowController::class, 'show'])->middleware('project.can:reports.view')->name('attribution-window.show');
    Route::put('attribution-window', [AttributionWindowController::class, 'update'])->middleware('project.can:reports.manage')->name('attribution-window.update');
    // GA4-ANALYTICS-PRODUCT-001 — what the site measured, beside (never inside) the platform figures.
    // GA4-PLATFORM-COMPARE-001 — the three sources side by side, never added.
    Route::get('measurement/compare', [SiteAnalyticsController::class, 'compare'])->middleware('project.can:analytics.view')->name('measurement.compare');
    Route::get('measurement/store', [SiteAnalyticsController::class, 'store'])->middleware('project.can:analytics.view')->name('measurement.store');
    Route::get('measurement/analytics', [SiteAnalyticsController::class, 'show'])->middleware('project.can:analytics.view')->name('measurement.analytics');
    Route::get('measurement/attribution', [SiteAnalyticsController::class, 'attribution'])->middleware('project.can:analytics.view')->name('measurement.attribution');
    /*
     * ANALYTICS-DATA-001 — the analytics sections of this project, read-only, from the one service layer the MCP server
     * also calls: site (GA4), store, influencers, attribution. Sales-bearing sections need the store capability.
     */
    Route::get('analytics/binding', [AnalyticsReadController::class, 'binding'])->middleware('project.can:analytics.view')->name('analytics.binding');
    Route::get('analytics/report-view', [AnalyticsReadController::class, 'reportView'])->middleware('project.can:analytics.view')->name('analytics.report-view');
    Route::get('analytics/site', [AnalyticsReadController::class, 'site'])->middleware('project.can:analytics.view')->name('analytics.site');
    Route::get('analytics/store', [AnalyticsReadController::class, 'store'])->middleware('project.can:analytics.store.view')->name('analytics.store');
    Route::get('analytics/influencers', [AnalyticsReadController::class, 'influencers'])->middleware('project.can:analytics.store.view')->name('analytics.influencers');
    Route::get('analytics/attribution', [AnalyticsReadController::class, 'attribution'])->middleware('project.can:analytics.store.view')->name('analytics.attribution');
    Route::get('analytics/influencer-links', [InfluencerLinkController::class, 'index'])->middleware('project.can:analytics.view')->name('analytics.influencer-links.index');
    Route::post('analytics/influencer-links', [InfluencerLinkController::class, 'store'])->middleware(['module:smart_links', 'project.can:campaigns.manage'])->name('analytics.influencer-links.store');
    // AUDIENCE-001 — targeting / paid delivery / site events / organic, kept apart, per platform.
    Route::get('audience', [AudienceController::class, 'show'])->middleware('project.can:analytics.view')->name('audience.show');
    Route::get('measurement/gap', [SiteAnalyticsController::class, 'gap'])->middleware('project.can:analytics.view')->name('measurement.gap');
    Route::get('measurement/classification', [SiteAnalyticsController::class, 'classification'])->middleware('project.can:analytics.view')->name('measurement.classification');
    Route::get('measurement/analytics/table', [SiteAnalyticsController::class, 'table'])->middleware('project.can:analytics.view')->name('measurement.analytics.table');
    Route::get('measurement/analytics/table/export', [SiteAnalyticsController::class, 'export'])->middleware('project.can:analytics.view')->name('measurement.analytics.table.export');

    // SYNC-001: the sync pipeline's operator surface — what ran, what it produced, what broke.
    /*
     * §15 — the creative as a unit of analysis. Declared before the campaign routes so
     * `creatives/compare` is not read as a creative whose id is the word "compare".
     */
    Route::get('creatives', [CreativeAnalysisController::class, 'index'])->middleware('project.can:campaigns.view')->name('creatives.index');
    // Before `creatives/{creative}` for the same reason as `compare` — otherwise the dashboard
    // section is looked up as a creative whose id is the word "pulse".
    Route::get('creatives/pulse', [CreativeAnalysisController::class, 'pulse'])->middleware('project.can:campaigns.view')->name('creatives.pulse');
    // Before `creatives/{creative}` for the same reason as `pulse` — an unmatched word under
    // `creatives/` otherwise reaches Eloquent and comes back 500 «invalid uuid».
    Route::get('creatives/content-intelligence', [CreativeAnalysisController::class, 'contentIntelligence'])->middleware('project.can:campaigns.view')->name('creatives.content-intelligence');
    /*
     * CREATIVE-FORMAT-INTELLIGENCE-001 — «image or video, HERE?» with its scope stated.
     *
     * Beside `content-intelligence` rather than replacing it: that endpoint answers the library's
     * own filtered question, and this one answers a SCOPE — project, optionally one ad account,
     * optionally one campaign — split by objective and carrying its evidence base. Every surface
     * reads this one, so a dashboard, a report and Content cannot disagree about one account.
     */
    Route::get('creatives/format-intelligence', [CreativeAnalysisController::class, 'formatIntelligence'])
        ->middleware('project.can:campaigns.view')
        ->name('creatives.format-intelligence');
    // CONTENT-FORMAT-COMPARISON-001 — «مقارنة أنواع المحتوى»: per format and objective, results, cost and the winner.
    Route::get('creatives/format-comparison', [CreativeAnalysisController::class, 'formatComparison'])
        ->middleware('project.can:campaigns.view')
        ->name('creatives.format-comparison');
    Route::post('creatives/compare', [CreativeAnalysisController::class, 'compare'])->middleware('project.can:campaigns.view')->name('creatives.compare');
    /*
     * The group listing, which this surface was missing while the workspace surface had it.
     *
     * `GET projects/{p}/creatives/groups` fell through to `creatives/{creative}` and was looked up as
     * a creative whose id is the word «groups» — a 500 with a Postgres uuid-cast error, on a URL the
     * groups page constructs whenever it is opened with a project pinned.
     */
    Route::get('creatives/groups', [CreativeAnalysisController::class, 'groups'])->middleware('project.can:campaigns.manage')->name('creatives.groups');
    Route::get('creatives/groups/{group}', [CreativeAnalysisController::class, 'groupShow'])->middleware('project.can:campaigns.manage')->name('creatives.groups.show')->whereUuid('group');
    Route::post('creatives/group', [CreativeAnalysisController::class, 'group'])->middleware('project.can:campaigns.manage')->name('creatives.group');
    /*
     * `whereUuid` on every `{creative}` — the router refuses a malformed id instead of the database.
     *
     * Without it, ANY unmatched word under `creatives/` reaches Eloquent and comes back 500 «invalid
     * input syntax for type uuid», which tells the caller the server is broken when the truth is that
     * there is no such creative. 404 is the honest answer, and a constraint gives it without a line
     * of controller code — so a route added below this one later cannot forget the check.
     */
    Route::get('creatives/{creative}', [CreativeAnalysisController::class, 'show'])->middleware('project.can:campaigns.view')->name('creatives.show')->whereUuid('creative');
    Route::delete('creatives/{creative}/group', [CreativeAnalysisController::class, 'ungroup'])->middleware('project.can:campaigns.manage')->name('creatives.ungroup')->whereUuid('creative');

    Route::get('sync-runs', [SyncRunController::class, 'index'])->middleware('project.can:analytics.view')->name('sync-runs.index');
    Route::post('sync-runs', [SyncRunController::class, 'store'])->middleware('project.can:integrations.manage')->name('sync-runs.store');

    // Reports (project-scoped; reports.view / reports.export).
    /*
     * LIVEREP-002 — build a live client link from a choice (client → project → campaigns → platforms
     * → period → metrics), rather than from an already-generated document.
     */
    /*
     * AGENTS-APPROVAL-GATEWAY-001 — the approvals queue. Reading needs to see campaigns; putting a change
     * forward or deciding one needs to manage them, and the controller adds the tenant permission.
     */
    // AGENTS-ROUTINES-001 — scheduled routines, off until a project switches one on.
    Route::get('agent-routines', [AgentRoutinesController::class, 'index'])->middleware('project.can:campaigns.view')->name('agent-routines.index');
    Route::put('agent-routines', [AgentRoutinesController::class, 'update'])->middleware('project.can:campaigns.manage')->name('agent-routines.update');
    Route::post('agent-routines/{routine}/run', [AgentRoutinesController::class, 'run'])->middleware('project.can:campaigns.manage')->name('agent-routines.run');
    // AGENTS-AUTONOMY-001 — the trust ladder and an owner's switch per action class.
    Route::get('agent-autonomy', [AgentAutonomyController::class, 'show'])->middleware('project.can:campaigns.view')->name('agent-autonomy.show');
    Route::put('agent-autonomy', [AgentAutonomyController::class, 'update'])->middleware('project.can:budget.manage')->name('agent-autonomy.update');
    Route::get('agent-mandate', [AgentMandateController::class, 'show'])->middleware('project.can:campaigns.view')->name('agent-mandate.show');
    Route::put('agent-mandate', [AgentMandateController::class, 'store'])->middleware('project.can:budget.manage')->name('agent-mandate.store');
    Route::delete('agent-mandate', [AgentMandateController::class, 'destroy'])->middleware('project.can:budget.manage')->name('agent-mandate.destroy');
    // REBALANCE-UI-018 — the project's cross-platform budget moves, read only (they are made and started from the conversation).
    Route::get('rebalance-plans', [AgentRebalancePlanController::class, 'index'])->middleware('project.can:campaigns.view')->name('rebalance-plans.index');
    // SPEND-CAPS-013 — the owner's ceilings on the budgets this product may set.
    Route::get('spend-caps', [AgentSpendCapController::class, 'index'])->middleware('project.can:campaigns.view')->name('spend-caps.index');
    Route::put('spend-caps', [AgentSpendCapController::class, 'store'])->middleware('project.can:budget.manage')->name('spend-caps.store');
    Route::delete('spend-caps/{cap}', [AgentSpendCapController::class, 'destroy'])->middleware('project.can:budget.manage')->name('spend-caps.destroy');
    // AUTO-RULES-001 — automated rules: catalogue, summary, rules, dry run, run now, history, change log.
    Route::get('automation/catalog', [AutomationRulesController::class, 'catalog'])->middleware('project.can:campaigns.view')->name('automation.catalog');
    Route::get('automation/targets', [AutomationRulesController::class, 'targets'])->middleware('project.can:campaigns.view')->name('automation.targets');
    Route::get('automation/metric-support', [AutomationRulesController::class, 'metricSupport'])->middleware('project.can:campaigns.view')->name('automation.metric-support');
    Route::get('automation/summary', [AutomationRulesController::class, 'summary'])->middleware('project.can:campaigns.view')->name('automation.summary');
    Route::get('automation/rules', [AutomationRulesController::class, 'index'])->middleware('project.can:campaigns.view')->name('automation.rules.index');
    Route::post('automation/rules', [AutomationRulesController::class, 'store'])->middleware('project.can:campaigns.manage')->name('automation.rules.store');
    Route::put('automation/rules/{rule}', [AutomationRulesController::class, 'update'])->middleware('project.can:campaigns.manage')->name('automation.rules.update');
    Route::post('automation/rules/{rule}/toggle', [AutomationRulesController::class, 'toggle'])->middleware('project.can:campaigns.manage')->name('automation.rules.toggle');
    Route::delete('automation/rules/{rule}', [AutomationRulesController::class, 'destroy'])->middleware('project.can:campaigns.manage')->name('automation.rules.destroy');
    // OPS-V2-RULE-PREVIEW-001 — before `{rule}` so «preview» is never read as a rule id.
    Route::post('automation/rules/preview', [AutomationRulesController::class, 'preview'])->middleware('project.can:campaigns.view')->name('automation.rules.preview');
    Route::post('automation/rules/{rule}/dry-run', [AutomationRulesController::class, 'dryRun'])->middleware('project.can:campaigns.view')->name('automation.rules.dry-run');
    Route::post('automation/rules/{rule}/run', [AutomationRulesController::class, 'runNow'])->middleware('project.can:campaigns.manage')->name('automation.rules.run');
    Route::get('automation/rules/{rule}/runs', [AutomationRulesController::class, 'runs'])->middleware('project.can:campaigns.view')->name('automation.rules.runs');
    Route::get('automation/actions', [AutomationRulesController::class, 'actions'])->middleware('project.can:campaigns.view')->name('automation.actions');
    Route::get('automation/change-log', [AutomationRulesController::class, 'changeLog'])->middleware('project.can:campaigns.view')->name('automation.change-log');
    // AGENTS-CENTER-001 — conversations with the six agents; replies are queued.
    Route::get('agents', [AgentChatController::class, 'roles'])->middleware('project.can:campaigns.view')->name('agents.roles');
    Route::get('agent-threads', [AgentChatController::class, 'threads'])->middleware('project.can:campaigns.view')->name('agent-threads.index');
    Route::get('agent-threads/{thread}', [AgentChatController::class, 'show'])->middleware('project.can:campaigns.view')->name('agent-threads.show');
    Route::delete('agent-threads/{thread}', [AgentChatController::class, 'destroy'])->middleware('project.can:campaigns.view')->name('agent-threads.destroy');
    Route::delete('agent-threads', [AgentChatController::class, 'clear'])->middleware('project.can:campaigns.view')->name('agent-threads.clear');
    Route::post('agent-threads', [AgentChatController::class, 'send'])->middleware('project.can:campaigns.view')->name('agent-threads.send');
    // AGENTS-ASSISTANT-001 — the team by job and autonomy, the live reply, Stop, and rename/pin of my own conversation.
    Route::get('agents/team', [AgentChatController::class, 'team'])->middleware('project.can:campaigns.view')->name('agents.team');
    Route::get('agent-threads/{thread}/live', [AgentChatController::class, 'live'])->middleware('project.can:campaigns.view')->name('agent-threads.live');
    Route::post('agent-threads/{thread}/stop', [AgentChatController::class, 'stop'])->middleware('project.can:campaigns.view')->name('agent-threads.stop');
    Route::patch('agent-threads/{thread}', [AgentChatController::class, 'update'])->middleware('project.can:campaigns.view')->name('agent-threads.update');
    // AGENTS-CLIENT-RULES-001 — goals, decision rules and gateway limits; the comparison agents start from.
    Route::get('agent-rules', [AgentRulesController::class, 'show'])->middleware('project.can:campaigns.view')->name('agent-rules.show');
    Route::put('agent-rules', [AgentRulesController::class, 'update'])->middleware('project.can:campaigns.manage')->name('agent-rules.update');
    Route::get('agent-rules/compare', [AgentRulesController::class, 'compare'])->middleware('project.can:analytics.view')->name('agent-rules.compare');
    Route::get('agent-proposals', [ActionProposalController::class, 'index'])->middleware('project.can:campaigns.view')->name('agent-proposals.index');
    Route::post('agent-proposals', [ActionProposalController::class, 'store'])->middleware('project.can:campaigns.manage')->name('agent-proposals.store');
    // AGENTS-ASSISTANT-001 — several decisions at once (each one still re-checked one by one) and a person's edit of a pending budget.
    Route::post('agent-proposals/bulk', [ActionProposalController::class, 'bulk'])->middleware('project.can:campaigns.manage')->name('agent-proposals.bulk');
    Route::patch('agent-proposals/{proposal}', [ActionProposalController::class, 'amend'])->middleware('project.can:campaigns.manage')->name('agent-proposals.amend');
    Route::post('agent-proposals/{proposal}/approve', [ActionProposalController::class, 'approve'])->middleware('project.can:campaigns.manage')->name('agent-proposals.approve');
    Route::post('agent-proposals/{proposal}/reject', [ActionProposalController::class, 'reject'])->middleware('project.can:campaigns.manage')->name('agent-proposals.reject');
    Route::get('reports/live/options', [LiveReportBuilderController::class, 'options'])->middleware('project.can:reports.view')->name('reports.live.options');
    Route::get('reports/live/options/ads', [LiveReportBuilderController::class, 'ads'])->middleware('project.can:reports.view')->name('reports.live.options.ads');
    Route::post('reports/live', [LiveReportBuilderController::class, 'store'])->middleware('project.can:reports.manage')->name('reports.live.store')
        ->middleware(['project.can:reports.manage', EnsureWithinPlanLimit::class.':reports_per_month']);
    Route::get('reports', [ReportController::class, 'index'])->middleware('project.can:reports.view')->name('reports.index');
    // REPORT-SCHEDULING: the HTTP surface the dispatcher engine never had. Declared BEFORE
    // reports/{report} so "schedules" is not swallowed by the {report} wildcard.
    Route::get('reports/schedules', [ReportScheduleController::class, 'index'])->middleware('project.can:reports.view')->name('reports.schedules.index');
    Route::post('reports/schedules', [ReportScheduleController::class, 'store'])->middleware('project.can:reports.manage')->name('reports.schedules.store');
    Route::match(['put', 'patch'], 'reports/schedules/{schedule}', [ReportScheduleController::class, 'update'])->middleware('project.can:reports.manage')->name('reports.schedules.update');
    Route::post('reports/schedules/{schedule}/toggle', [ReportScheduleController::class, 'toggle'])->middleware('project.can:reports.manage')->name('reports.schedules.toggle');
    Route::post('reports/schedules/{schedule}/run', [ReportScheduleController::class, 'runNow'])->middleware('project.can:reports.manage')->name('reports.schedules.run');
    Route::delete('reports/schedules/{schedule}', [ReportScheduleController::class, 'destroy'])->middleware('project.can:reports.manage')->name('reports.schedules.destroy');

    Route::get('reports/template', [ReportController::class, 'template'])->middleware('project.can:reports.view')->name('reports.template');

    /*
     * §14.5 — what a report covers, and a scope worth using again.
     *
     * `reports/scope/options` and `reports/scope-templates` are declared BEFORE `reports/{report}`
     * for the same reason `reports/schedules` is: a wildcard segment would otherwise swallow them and
     * the picker would ask for a report whose id is the word "scope".
     */
    // RESULT-EVENTS-001 — what «Results» means for this project, per platform and acquisition path. Unconfigured = no Results anywhere.
    Route::get('result-events', [ResultEventsController::class, 'show'])->middleware('project.can:reports.view')->name('result-events.show');
    Route::put('result-events', [ResultEventsController::class, 'update'])->middleware('project.can:reports.manage')->name('result-events.update');
    Route::put('reports/{report}/shares/{share}/result-events', [ResultEventsController::class, 'updateShare'])->middleware('project.can:reports.manage')->name('reports.shares.result-events.update')->whereUuid(['report', 'share']);
    Route::get('reports/scope/options', [ReportScopeController::class, 'options'])->middleware('project.can:reports.view')->name('reports.scope.options');
    // What a scope being BUILT would cover, in words — REPORT-SCOPE-SELECTION-001 §C. Reads nothing.
    Route::post('reports/scope/explain', [ReportScopeController::class, 'explain'])->middleware('project.can:reports.view')->name('reports.scope.explain');
    Route::get('reports/scope-templates', [ReportScopeController::class, 'templates'])->middleware('project.can:reports.view')->name('reports.scope-templates.index');
    Route::post('reports/scope-templates', [ReportScopeController::class, 'storeTemplate'])->middleware('project.can:reports.manage')->name('reports.scope-templates.store');
    Route::match(['put', 'patch'], 'reports/scope-templates/{template}', [ReportScopeController::class, 'updateTemplate'])->middleware('project.can:reports.manage')->name('reports.scope-templates.update');
    Route::delete('reports/scope-templates/{template}', [ReportScopeController::class, 'destroyTemplate'])->middleware('project.can:reports.manage')->name('reports.scope-templates.destroy');
    /*
     * REPORT-SECTION-MODEL-001 — which sections a report or template shows. Reading is `reports.view`;
     * changing is `reports.manage`, and the controller checks it again rather than trusting the route.
     */
    Route::get('reports/sections', [ReportSectionController::class, 'registry'])->middleware('project.can:reports.view')->name('reports.sections.registry');
    Route::get('reports/scope-templates/{template}/sections', [ReportSectionController::class, 'showTemplate'])->middleware('project.can:reports.view')->name('reports.scope-templates.sections.show');
    Route::put('reports/scope-templates/{template}/sections', [ReportSectionController::class, 'updateTemplate'])->middleware('project.can:reports.manage')->name('reports.scope-templates.sections.update');
    Route::get('reports/{report}/sections', [ReportSectionController::class, 'show'])->middleware('project.can:reports.view')->name('reports.sections.show');
    Route::put('reports/{report}/sections', [ReportSectionController::class, 'update'])->middleware('project.can:reports.manage')->name('reports.sections.update');
    // A link's own section switches: the same registry, off-only on top of the report.
    // REPORT-AUTO-COMPOSE-001 — propose, pick and go back; `share_id` narrows it to one link.
    Route::get('reports/{report}/auto-compose', [ReportAutoComposeController::class, 'show'])->middleware('project.can:reports.view')->name('reports.auto-compose.show');
    Route::post('reports/{report}/auto-compose', [ReportAutoComposeController::class, 'store'])->middleware('project.can:reports.manage')->name('reports.auto-compose.store');
    Route::delete('reports/{report}/auto-compose', [ReportAutoComposeController::class, 'destroy'])->middleware('project.can:reports.manage')->name('reports.auto-compose.destroy');
    Route::get('reports/{report}/shares/{share}/sections', [ReportSectionController::class, 'showShare'])->middleware('project.can:reports.view')->name('reports.shares.sections.show');
    Route::put('reports/{report}/shares/{share}/sections', [ReportSectionController::class, 'updateShare'])->middleware('project.can:reports.manage')->name('reports.shares.sections.update');
    /*
     * Both report creates are capped, and `regenerate` deliberately is not: regenerating writes no
     * new row, so charging a monthly slot for it would bill the customer for the platform's retry.
     */
    Route::post('reports', [ReportController::class, 'store'])->middleware('project.can:reports.manage')->name('reports.store')
        ->middleware(EnsureWithinPlanLimit::class.':reports_per_month');
    Route::get('reports/{report}', [ReportController::class, 'show'])->middleware('project.can:reports.view')->name('reports.show');
    Route::match(['put', 'patch'], 'reports/{report}', [ReportController::class, 'update'])->middleware('project.can:reports.manage')->name('reports.update');
    // REPORT-DUPLICATE-001 (Owner correction 2026-11-04) — «تكرار» stores nothing: it hands the editor a pre-filled draft.
    Route::post('reports/{report}/duplicate', [ReportController::class, 'duplicate'])->middleware('project.can:reports.manage')->name('reports.duplicate')->whereUuid('report');
    // The editor's preview (stores nothing), a saved draft reopened and edited, and the one way a draft is published.
    Route::post('reports/draft-preview', [ReportController::class, 'previewDraft'])->middleware(['project.can:reports.manage', 'throttle:20,1'])->name('reports.draft.preview');
    Route::get('reports/{report}/draft', [ReportController::class, 'draft'])->middleware('project.can:reports.view')->name('reports.draft.show')->whereUuid('report');
    Route::put('reports/{report}/draft', [ReportController::class, 'updateDraft'])->middleware('project.can:reports.manage')->name('reports.draft.update')->whereUuid('report');
    Route::post('reports/{report}/publish', [ReportController::class, 'publish'])->middleware('project.can:reports.manage')->name('reports.publish')->whereUuid('report');
    Route::post('reports/{report}/regenerate', [ReportController::class, 'regenerate'])->middleware('project.can:reports.manage')->name('reports.regenerate');
    // REPORT-SNAPSHOT-PROTECT-001 — the copies a rebuild replaced, and putting one back.
    Route::get('reports/{report}/versions', [ReportVersionController::class, 'index'])->middleware('project.can:reports.view')->name('reports.versions');
    Route::post('reports/{report}/versions/{version}/restore', [ReportVersionController::class, 'restore'])->middleware('project.can:reports.manage')->name('reports.versions.restore');
    // REPORT-DRILLDOWN-001 — the optional drill-down sections a report's PDF carries (off by default).
    Route::put('reports/{report}/breakdowns', [ReportBreakdownController::class, 'update'])->middleware('project.can:reports.manage')->name('reports.breakdowns.update')->whereUuid('report');
    Route::get('reports/{report}/scope', [ReportScopeController::class, 'show'])->middleware('project.can:reports.view')->name('reports.scope.show');
    Route::match(['put', 'patch'], 'reports/{report}/scope', [ReportScopeController::class, 'update'])->middleware('project.can:reports.manage')->name('reports.scope.update');
    // REPORT-RECOMMENDATION-BLOCKS-001 — attention items and the operator's approve/hide, per report and period.
    Route::get('reports/{report}/attention', [ReportAttentionController::class, 'index'])->middleware('project.can:reports.view')->name('reports.attention.index');
    Route::put('reports/{report}/attention/{item}', [ReportAttentionController::class, 'decide'])->middleware('project.can:reports.manage')->name('reports.attention.decide');
    Route::get('reports/{report}/annotations', [ReportAnnotationController::class, 'index'])->middleware('project.can:reports.view')->name('reports.annotations.index');
    Route::post('reports/{report}/annotations/{annotation}/status', [ReportAnnotationController::class, 'updateStatus'])->middleware('project.can:reports.manage')->name('reports.annotations.status');
    Route::get('reports/{report}/validation', [ReportController::class, 'validation'])->middleware('project.can:reports.view')->name('reports.validation');
    Route::post('reports/{report}/print-token', [ReportPrintController::class, 'issue'])->middleware('project.can:reports.manage')->name('reports.print-token');
    Route::post('reports/{report}/export', [ReportController::class, 'export'])->middleware('project.can:reports.manage')->name('reports.export');
    Route::post('reports/{report}/send', [ReportController::class, 'send'])->middleware('project.can:reports.manage')->name('reports.send');
    // REPORT-MAIL-NOW-001 — send a report by email now, through the scheduled reports' own mail path.
    Route::get('reports/{report}/mail', [ReportMailController::class, 'options'])->middleware('project.can:reports.manage')->name('reports.mail.options');
    Route::post('reports/{report}/mail', [ReportMailController::class, 'send'])->middleware(['project.can:reports.manage', 'throttle:10,1'])->name('reports.mail.send');
    // REPORT-MAIL-SCHEDULE-001 — a report's summary on a rhythm, to chosen addresses, with a button to one live link.
    Route::post('reports/{report}/mail/schedules', [ReportMailScheduleController::class, 'store'])->middleware(['project.can:reports.manage', 'throttle:10,1'])->name('reports.mail.schedules.store');
    Route::delete('reports/{report}/mail/schedules/{schedule}', [ReportMailScheduleController::class, 'destroy'])->middleware('project.can:reports.manage')->name('reports.mail.schedules.destroy');
    Route::delete('reports/{report}', [ReportController::class, 'destroy'])->middleware('project.can:reports.manage')->name('reports.destroy');

    // Secure client links for a report (reports.share).
    Route::get('reports/{report}/shares', [ReportShareController::class, 'index'])->middleware('project.can:reports.view')->name('reports.shares.index');
    Route::post('reports/{report}/shares', [ReportShareController::class, 'store'])->middleware('project.can:reports.manage')->name('reports.shares.store');
    Route::post('reports/{report}/shares/{share}/revoke', [ReportShareController::class, 'revoke'])->middleware('project.can:reports.manage')->name('reports.shares.revoke');
    Route::post('reports/{report}/shares/{share}/pause', [ReportShareController::class, 'pause'])->middleware('project.can:reports.manage')->name('reports.shares.pause');
    Route::post('reports/{report}/shares/{share}/resume', [ReportShareController::class, 'resume'])->middleware('project.can:reports.manage')->name('reports.shares.resume');
    // REPORT-LIVE-SNAPSHOT-CONVERT-001 / REPORT-LIFECYCLE-MENU-001 — convert a link's mode on the same URL; copy the current link.
    Route::post('reports/{report}/shares/{share}/convert', [ReportShareController::class, 'convert'])->middleware('project.can:reports.manage')->name('reports.shares.convert');
    Route::get('reports/{report}/shares/{share}/link', [ReportShareController::class, 'link'])->middleware('project.can:reports.view')->name('reports.shares.link');
    Route::post('reports/{report}/shares/{share}/renew', [ReportShareController::class, 'renew'])->middleware('project.can:reports.manage')->name('reports.shares.renew');
    Route::patch('reports/{report}/shares/{share}', [ReportShareController::class, 'update'])->middleware('project.can:reports.manage')->name('reports.shares.update');
    Route::get('reports/{report}/shares/{share}/analytics', [ReportShareController::class, 'analytics'])->middleware('project.can:reports.view')->name('reports.shares.analytics');
    // IP-TRACE-001 — which link a leaked copy came from, by the reference it carries.
    Route::get('report-links/trace/{mark}', [ReportShareController::class, 'trace'])->middleware(['project.can:reports.view', 'throttle:30,1'])->name('reports.shares.trace');
    Route::get('reports/{report}/shares/{share}/logs', [ReportShareController::class, 'logs'])->middleware('project.can:reports.view')->name('reports.shares.logs');
    // REPORTS-BY-CLIENT-001 — the project's links at a glance, and the one the client holds.
    Route::get('report-links', [ReportLinksController::class, 'index'])->middleware('project.can:reports.view')->name('reports.links.index');
    Route::post('reports/{report}/shares/{share}/shared-with-client', [ReportLinksController::class, 'shared'])->middleware('project.can:reports.manage')->name('reports.shares.shared');
    Route::get('reports/{report}/shares/{share}/insights', [ReportLinksController::class, 'insights'])->middleware('project.can:reports.view')->name('reports.shares.insights');
    // REPORT-DRILLDOWN-001 — the live link's platform and content drill-downs, as its recipient sees them.
    Route::get('reports/{report}/shares/{share}/live/platform/{provider}', [LiveDrilldownController::class, 'platform'])->middleware('project.can:reports.view')->name('reports.shares.live.platform')->whereUuid(['report', 'share'])->where('provider', '[a-z_]{2,32}');
    Route::get('reports/{report}/shares/{share}/live/content/{key}', [LiveDrilldownController::class, 'content'])->middleware('project.can:reports.view')->name('reports.shares.live.content')->whereUuid(['report', 'share']);

    /*
     * TEAM-PROJECT-RBAC-001 — who may change WHO ELSE can see this client.
     *
     * These four decide a project's membership, which is the control that decides every other
     * control. They checked the TENANT permissions `users.invite` / `users.update` / `users.remove`
     * and nothing about the project — so an operator entitled to manage the agency's own staff could
     * add themselves to any client's project and, from there, read its leads.
     *
     * `team.manage` on the project is the narrower question and the right one. The tenant check stays
     * in the controller: adding a person to a project is still an act of user administration, and
     * both must hold.
     *
     * Reading the roster is `team.manage` too rather than a softer capability. A list of who can see
     * a client's customers is itself a disclosure about that client's arrangements.
     */
    Route::get('team', [ProjectMembershipController::class, 'index'])->middleware('project.can:team.manage')->name('team.index');
    Route::post('team', [ProjectMembershipController::class, 'store'])->middleware('project.can:team.manage')->name('team.store');
    Route::match(['put', 'patch'], 'team/{membership}', [ProjectMembershipController::class, 'update'])->middleware('project.can:team.manage')->name('team.update');
    Route::delete('team/{membership}', [ProjectMembershipController::class, 'destroy'])->middleware('project.can:team.manage')->name('team.destroy');
    // MEMBER-VISIBILITY-001 — the effective-access preview per member, through the same engine every route asks.
    Route::get('team/{membership}/effective', [ProjectMembershipController::class, 'effective'])->middleware('project.can:team.manage')->name('team.effective');

    // Project-scoped views of tasks and notifications — switching projects changes these too.
    Route::get('tasks', [TaskController::class, 'index'])->middleware('project.can:tasks.view')->name('tasks.index');
    Route::get('notifications', [NotificationController::class, 'index'])->middleware('project.can:dashboard.view')->name('notifications.index');
});
