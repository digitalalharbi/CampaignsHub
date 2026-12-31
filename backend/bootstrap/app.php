<?php

declare(strict_types=1);

use App\Console\Commands\GeoipRefreshCommand;
use App\Console\Commands\MailDiagnoseCommand;
use App\Console\Commands\ProvisionAgencyCommand;
use App\Console\Commands\ProvisionPlatformCommand;
use App\Console\Commands\SallaReviewCommand;
use App\Domains\Access\Console\ForgetWithdrawnInvitationsCommand;
use App\Domains\Access\Middleware\EnforceSectionAccess;
use App\Domains\Accounts\Middleware\EnsureCapability;
use App\Domains\Accounts\Middleware\EnsureEntitlement;
use App\Domains\Agents\Console\AdvanceRebalances;
use App\Domains\Agents\Console\ExpireStaleProposals;
use App\Domains\Agents\Console\OptimizeContinuously;
use App\Domains\Agents\Console\ProtectBudgets;
use App\Domains\Agents\Console\PurgeAgentChat;
use App\Domains\Agents\Console\RunAgentRoutines;
use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Domains\Alerts\Console\EvaluateAlerts;
use App\Domains\Alerts\Console\ReevaluateDataArrivalAlerts;
use App\Domains\Analytics\Console\BuildAnalyticsSnapshotsCommand;
use App\Domains\Automation\Console\EvaluateAutomationRules;
use App\Domains\Billing\Console\RedactWebhookSecretsCommand;
use App\Domains\Campaigns\Console\BackfillCreativeCoversCommand;
use App\Domains\Campaigns\Console\ContentDefectCensusCommand;
use App\Domains\Campaigns\Console\ReclassifyObjectivesCommand;
use App\Domains\Campaigns\Console\ReconcileContentMetricsCommand;
use App\Domains\Campaigns\Console\RefreshCreativeCoversCommand;
use App\Domains\Campaigns\Console\SnapchatLpvProvenanceCommand;
use App\Domains\ClientWorkspaces\Console\ClientNameAuditCommand;
use App\Domains\Commerce\Console\PurgeUninstalledStoresCommand;
use App\Domains\Commerce\Console\ReadOrderSourcesCommand;
use App\Domains\Commerce\Console\SyncStoresCommand;
use App\Domains\Commerce\Console\WarmStoreAnswersCommand;
use App\Domains\Delivery\Console\PrepareWeeklyPacks;
use App\Domains\Delivery\Console\RemindDeliveryReviewers;
use App\Domains\Funding\Console\ConvertSpendLimitsCommand;
use App\Domains\Identity\Actions\EstablishSession;
use App\Domains\Identity\Middleware\EnsureAccountActive;
use App\Domains\Identity\Middleware\EnsureTwoFactorPassed;
use App\Domains\Identity\Middleware\RejectRevokedSessions;
use App\Domains\Integrations\Console\AcceptStructureSyncCommand;
use App\Domains\Integrations\Console\AccountOwnershipAuditCommand;
use App\Domains\Integrations\Console\CloseAbandonedSyncRunsCommand;
use App\Domains\Integrations\Console\DiagnoseSyncCommand;
use App\Domains\Integrations\Console\DiscoveryRefreshCommand;
use App\Domains\Integrations\Console\GoogleAdsAccessCommand;
use App\Domains\Integrations\Console\IdentityRefreshCommand;
use App\Domains\Integrations\Console\MetaAppAuditCommand;
use App\Domains\Integrations\Console\MetaCandidateStatusCommand;
use App\Domains\Integrations\Console\MetaDiagnoseCommand;
use App\Domains\Integrations\Console\MetaSyncProbeCommand;
use App\Domains\Integrations\Console\ProbeInsightsCommand;
use App\Domains\Integrations\Console\PruneRawPayloadsCommand;
use App\Domains\Integrations\Console\QuarantineSandboxRowsCommand;
use App\Domains\Integrations\Console\ReconcileWebhooksCommand;
use App\Domains\Integrations\Console\RefreshAdPlatformTokensCommand;
use App\Domains\Integrations\Console\ResyncWindowCommand;
use App\Domains\Integrations\Console\ScopeAuditCommand;
use App\Domains\Integrations\Console\ScopeCleanupCommand;
use App\Domains\Integrations\Console\SpendReconcileCommand;
use App\Domains\Integrations\Console\SweepAbandonedConnectionsCommand;
use App\Domains\Integrations\Console\SyncAdPlatformsCommand;
use App\Domains\Integrations\Console\SyncAdPlatformStructureCommand;
use App\Domains\Integrations\Console\SyncCensusCommand;
use App\Domains\Integrations\Console\UnboundEstateReportCommand;
use App\Domains\Integrations\Measurement\Console\SyncMeasurementCommand;
use App\Domains\Metrics\Console\AudienceBreakdownProbeCommand;
use App\Domains\Metrics\Console\FxConversionReportCommand;
use App\Domains\Metrics\Console\FxMonitorCommand;
use App\Domains\Metrics\Console\HistoricalBackfillAllCommand;
use App\Domains\Metrics\Console\HistoricalBackfillCommand;
use App\Domains\Metrics\Console\ImportCurrencyRatesCommand;
use App\Domains\Metrics\Console\MoneyCurrencyAuditCommand;
use App\Domains\Metrics\Console\RenormaliseReportingCurrency;
use App\Domains\Metrics\Console\VerifyHistoryCommand;
use App\Domains\Notifications\Console\BackfillBellKind;
use App\Domains\Notifications\Console\ConfirmMailDelivery;
use App\Domains\Notifications\Console\EnrolMembers;
use App\Domains\Notifications\Console\FlushDeferredPush;
use App\Domains\Notifications\Console\GenerateVapidKeys;
use App\Domains\Notifications\Console\MailPreviewCommand;
use App\Domains\Notifications\Console\RenderMailPreviews;
use App\Domains\Notifications\Console\RetryFailedDigests;
use App\Domains\Notifications\Console\SendAlerts;
use App\Domains\Notifications\Console\SendDailyDigests;
use App\Domains\Notifications\Console\SendMailGallery;
use App\Domains\Notifications\Console\SendSpendSummaries;
use App\Domains\Notifications\Console\WhatsAppMetaAuthTemplate;
use App\Domains\Notifications\Console\WhatsAppMetaRegister;
use App\Domains\Notifications\Console\WhatsAppMetaStatus;
use App\Domains\Notifications\Engine\Http\Middleware\EnsurePlanFeature;
use App\Domains\Ops\Console\PerfCheckCommand;
use App\Domains\Ops\Console\PerfSnapshotCommand;
use App\Domains\Ops\Console\ProfileLiveReportCommand;
use App\Domains\Ops\Performance\RecordRequestTiming;
use App\Domains\Platform\Console\BackupCommand;
use App\Domains\Platform\Console\SweepPlatformPaymentAlerts;
use App\Domains\Projects\Lifecycle\Console\ApplyArchiveEffectsCommand;
use App\Domains\Projects\Lifecycle\Console\ProjectSnapshotCommand;
use App\Domains\Projects\Lifecycle\Console\PurgeExpiredProjectsCommand;
use App\Domains\Projects\Middleware\RequireProjectCapability;
use App\Domains\Projects\Middleware\ResolveProject;
use App\Domains\Projects\Middleware\WithholdMoneyForMember;
use App\Domains\Reports\Console\DedupeReportSchedulesCommand;
use App\Domains\Reports\Console\DispatchScheduledReports;
use App\Domains\Reports\Console\DownloadCheckCommand;
use App\Domains\Reports\Console\InvalidateLegacyExportsCommand;
use App\Domains\Reports\Console\PdfFactsCommand;
use App\Domains\Reports\Console\RegenerateDemoExportsCommand;
use App\Domains\Reports\Console\RenderAcceptanceExportCommand;
use App\Domains\Reports\Console\ReportsHealthCommand;
use App\Domains\Reports\Console\ReportSourceIsolationAuditCommand;
use App\Domains\Reports\Console\SendReportMailSchedules;
use App\Domains\Reports\Console\ShareCardCheckCommand;
use App\Domains\Reports\Console\WarmLiveReportsCommand;
use App\Domains\Requests\Console\EvaluateSla;
use App\Domains\Requests\Console\PruneUploadSessions;
use App\Domains\Social\Console\SyncSocialCommand;
use App\Domains\Subscriptions\Console\ReconcileSubscriptionPayments;
use App\Domains\Subscriptions\Console\RunSubscriptionLifecycle;
use App\Domains\Subscriptions\Seats\ReconcileAdAccountSeats;
use App\Domains\Tenancy\Middleware\EnsurePlatformAdmin;
use App\Domains\Tenancy\Middleware\EnsurePortal;
use App\Domains\Tenancy\Middleware\ResolveMembership;
use App\Http\Middleware\AssignRequestId;
use App\Http\Middleware\CacheReadResponse;
use App\Http\Middleware\CompressJsonResponses;
use App\Http\Middleware\ConditionalThrottle;
use App\Http\Middleware\NoStoreApiResponses;
use App\Http\Middleware\SecurityHeaders;
use App\Http\Middleware\SetLocale;
use App\Http\Middleware\TrustProxies;
use App\Support\ApiResponse;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Auth\Middleware\Authenticate;
use Illuminate\Auth\Middleware\Authorize;
use Illuminate\Cookie\Middleware\AddQueuedCookiesToResponse;
use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Middleware\TrustProxies as FrameworkTrustProxies;
use Illuminate\Http\Request;
use Illuminate\Routing\Middleware\SubstituteBindings;
use Illuminate\Session\Middleware\AuthenticateSession;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Validation\ValidationException;
use Illuminate\View\Middleware\ShareErrorsFromSession;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withCommands([
        // REPORT-LINK-REGION-001 — the monthly free geo database, kept on the server (no address leaves it).
        GeoipRefreshCommand::class,
        // PROJECT-LIFECYCLE-001 — ops: id-scoped, dry-run by default, never delete.
        ApplyArchiveEffectsCommand::class,
        ProjectSnapshotCommand::class,
        // N2 — the trash's retention job (dry run by default; the scheduler passes --apply).
        PurgeExpiredProjectsCommand::class,
        InvalidateLegacyExportsCommand::class,
        RegenerateDemoExportsCommand::class,
        DownloadCheckCommand::class,
        ShareCardCheckCommand::class,
        PdfFactsCommand::class,
        RenderAcceptanceExportCommand::class,
        ReportsHealthCommand::class,
        ReportSourceIsolationAuditCommand::class,
        // CLIENT-NAME-ONE-001 — read only: names that mean two things, and clients left with no project.
        ClientNameAuditCommand::class,
        DispatchScheduledReports::class,
        SendReportMailSchedules::class,
        // REPORT-LINK-INSTANT-001 — live links clients read are built ahead.
        WarmLiveReportsCommand::class,
        DedupeReportSchedulesCommand::class,
        PruneUploadSessions::class,
        EvaluateSla::class,
        EvaluateAlerts::class,
        ReevaluateDataArrivalAlerts::class,
        EvaluateAutomationRules::class,
        RunAgentRoutines::class,
        // MAIL-003 — the hourly sweep that sends each recipient their digest at their own local hour.
        SendDailyDigests::class,
        RetryFailedDigests::class,
        // SPEND-SUMMARY-EXTERNAL-RECIPIENTS-001 — «ملخص الإنفاق», to workspace readers and to recipients outside the platform.
        SendSpendSummaries::class,
        // NOTIF-BELL-001 — names the old bell rows; manual, run once after the migration.
        BackfillBellKind::class,
        // NOTIF-PUSH-001 — a VAPID pair printed to the console (nothing written), and the quiet-hours summary sweep.
        GenerateVapidKeys::class,
        WhatsAppMetaStatus::class,
        WhatsAppMetaRegister::class,
        WhatsAppMetaAuthTemplate::class,
        FlushDeferredPush::class,
        // NOTIFICATION-ENROLMENT-001 — manual only, dry-run by default: enrolling a person starts mailing them.
        EnrolMembers::class,
        ConfirmMailDelivery::class,
        // MAIL-006 — the alert sweep, for the findings that should not wait until tomorrow morning.
        SendAlerts::class,
        PrepareWeeklyPacks::class,
        RemindDeliveryReviewers::class,
        PurgeAgentChat::class,
        ExpireStaleProposals::class,
        OptimizeContinuously::class,
        AdvanceRebalances::class,
        ProtectBudgets::class,
        RefreshCreativeCoversCommand::class,
        BackfillCreativeCoversCommand::class,
        // MAIL-008 — every email type rendered to a file, which is the only way to review them
        // until SMTP credentials exist.
        RenderMailPreviews::class,
        SendMailGallery::class,
        // EMAIL-RTL-001 — one mailable, one language, one file.
        MailPreviewCommand::class,
        // INTEG-SYNC-001 — the sweep that drives synced data, the token refresh that runs ahead of
        // need, and the retention that keeps raw payloads from becoming the largest table here.
        SyncAdPlatformsCommand::class,
        // STRUCT-001 — the discovery half: campaigns, ad sets, ads and creatives, on its own cadence.
        SyncAdPlatformStructureCommand::class,
        // SNAP-STRUCTURE-RETRY-001 — the same sweep, queued once and WATCHED to a terminal state.
        // A fixed wait cannot tell a slow sweep from one the broker restarted underneath it, which is
        // the only distinction that matters here.
        AcceptStructureSyncCommand::class,
        RefreshAdPlatformTokensCommand::class,
        PruneRawPayloadsCommand::class,
        // INTEG-RUNTIME §7 — read-only: where a sync's rows stopped, with the four counts. Calls no
        // provider and writes nothing, which is what makes it safe to point at production.
        DiagnoseSyncCommand::class,
        // META-CANDIDATE-001 — read-only: the last Candidate Meta app round trip, step by step.
        MetaCandidateStatusCommand::class,
        // ACCOUNT-SCOPE-ISOLATION-001 — read-only: per project and grain, which ad accounts the stored
        // rows belong to, classified against the project's bindings. Writes nothing.
        ScopeAuditCommand::class,
        SpendReconcileCommand::class,
        // PERF-RECOVERY-001 — read-only: Production's load in one place, and the check that logs a degradation.
        PerfSnapshotCommand::class,
        PerfCheckCommand::class,
        ProfileLiveReportCommand::class,
        SyncCensusCommand::class,
        AccountOwnershipAuditCommand::class,
        // ACCOUNT-SCOPE-ISOLATION-001 — the two WRITE paths of the cleanup, dry-run unless --apply. Neither
        // is reachable from the read-only diagnostics workflow.
        ScopeCleanupCommand::class,
        // ACCESS-WITHDRAWN-CLEAR-001 — one workspace's «مسحوبة» rows, once (dry run by default; --apply needs --expect).
        ForgetWithdrawnInvitationsCommand::class,
        ResyncWindowCommand::class,
        HistoricalBackfillCommand::class,
        HistoricalBackfillAllCommand::class,
        VerifyHistoryCommand::class,
        // Owner defect 95 — read-only: one creative walked from the provider rows to every Content
        // surface, with the divergences named. Calls no provider and writes nothing.
        ReconcileContentMetricsCommand::class,
        ContentDefectCensusCommand::class,
        SnapchatLpvProvenanceCommand::class,
        // OBJECTIVE-RECLASSIFY-RUN-001 — the Owner-approved reclassification, dry run first.
        ReclassifyObjectivesCommand::class,
        GoogleAdsAccessCommand::class,
        MetaAppAuditCommand::class,
        MetaDiagnoseCommand::class,
        MetaSyncProbeCommand::class,
        RenormaliseReportingCurrency::class,
        // INTEG-RUNTIME §7 — asks the provider over a chosen window and stores nothing, which is what
        // separates «the account was quiet» from «the request cannot return rows for this account».
        ProbeInsightsCommand::class,
        QuarantineSandboxRowsCommand::class,
        DiscoveryRefreshCommand::class,
        // A run whose worker vanished is closed here: `failed()` only fires when the QUEUE knows the
        // job died, so a SIGKILL or an OOM leaves the row «running» with no upper bound at all.
        CloseAbandonedSyncRunsCommand::class,
        // INTEG-SOURCE-REMOVAL-001 / INTEG-PROVIDER-IDENTITY-001.
        SweepAbandonedConnectionsCommand::class,
        UnboundEstateReportCommand::class,
        IdentityRefreshCommand::class,
        // COMMERCE-001 — the store sweep: products, customers, orders and abandoned carts.
        SyncStoresCommand::class,
        ReadOrderSourcesCommand::class,
        // STORE-WARM-001 — the analytics store windows read in the last three days, built ahead.
        WarmStoreAnswersCommand::class,
        // ANALYTICS-DATA-001 — queues the per-project pre-aggregation of the analytics sections (bounded, one job per project).
        BuildAnalyticsSnapshotsCommand::class,
        ReconcileWebhooksCommand::class,
        PurgeUninstalledStoresCommand::class,
        // GA4-INTEGRATION-001 — the measurement sweep: a selected Analytics property's days, in the
        // property's own calendar. Only properties somebody bound to a project are read.
        SyncMeasurementCommand::class,
        SyncSocialCommand::class,
        // FX-FEED-001 — the exchange rates the conversions need. Registered even though no source
        // ships configured: the day an operator sets one, the schedule already exists.
        ImportCurrencyRatesCommand::class,
        FxMonitorCommand::class,
        // FX-APPLY-001 — read-only, count-only post-deploy check: raw vs converted spend per non-USD account (anonymous indexes).
        FxConversionReportCommand::class,
        // MONEY-CURRENCY-NEVER-ASSUMED-001 — read-only: accounts with no currency, money whose currency differs
        // from its account, money with no currency, pairs with no rate. Masked ids, no names, no amounts.
        MoneyCurrencyAuditCommand::class,
        AudienceBreakdownProbeCommand::class,
        // PROD-001 — a backup that either happens or says it did not, plus its verification half.
        BackupCommand::class,
        // PROD-PROVISION-001 — the reference data a production install cannot work without, and
        // which a deploy that only migrates never brings.
        ProvisionPlatformCommand::class,
        ProvisionAgencyCommand::class,
        SallaReviewCommand::class,
        MailDiagnoseCommand::class,
        // SCHEDULE-REGISTERED-001 — scheduled since billing shipped and never registered, so the nightly sweep never ran.
        RunSubscriptionLifecycle::class,
        ReconcileAdAccountSeats::class,
        // PAY-RECONCILE-001 — settles a payment the gateway took when its webhook was dropped after the gateway's retries.
        ReconcileSubscriptionPayments::class,
        // PAY-WEBHOOK-SECRET-REDACT-001 — dry run by default; `--apply` on Production only with the Owner's approval.
        RedactWebhookSecretsCommand::class,
        // ONE-BUDGET-001 — spend limits become thresholds of the approved budget; dry run unless --apply.
        ConvertSpendLimitsCommand::class,
        // PLATFORM-PAYMENT-ALERTS-001 — abandoned checkouts, unverified payments, mismatches and blocking errors, for the owner.
        SweepPlatformPaymentAlerts::class,
    ])
    ->withMiddleware(function (Middleware $middleware): void {
        // Sanctum SPA cookie authentication for the decoupled React frontend.
        $middleware->statefulApi();

        /*
         * EDGE-CLIENT-IP-001 — the real client address behind Caddy and the frontend nginx. Only the proxies in
         * `security.trusted_proxies`, only `X-Forwarded-For`. See App\Http\Middleware\TrustProxies.
         */
        $middleware->replace(FrameworkTrustProxies::class, TrustProxies::class);

        /*
         * The sandbox gateway's confirm form (PAY-SANDBOX-001).
         *
         * It is an ordinary HTML form served by this application, so Sanctum's stateful handling
         * applies CSRF to it — and a gateway's page has no CSRF token from our SPA, which is exactly
         * the point: a real gateway posts from its own origin too. Excluding it changes no security
         * property, because the endpoint grants nothing. It builds a SIGNED event and hands it to the
         * webhook, which verifies the signature before anything moves; a forged post reaches a
         * verification it cannot pass. The route only exists outside production.
         */
        /*
         * WEBHOOK-001 — a provider's server has no CSRF token and never will.
         *
         * Excluding these changes no security property for the same reason as above: the endpoint
         * grants nothing and verifies an HMAC over the raw body before a single row is written. A
         * forged POST reaches a signature check it cannot pass and is answered 401 with nothing
         * stored. CSRF protects a BROWSER session from being used by another origin; there is no
         * session here to protect.
         */
        $middleware->validateCsrfTokens(except: [
            'api/v1/payments/sandbox/*',
            'api/v1/webhooks/*',
            // EMAIL-GAPS — RFC 8058: a mail provider's POST has no session and no CSRF token. The token in the path is the authority.
            'mail/unsubscribe/*',
            'n/confirm/*',
            'n/u/*', // NOTIF-V2-EXTERNAL-001: one-click unsubscribe (RFC 8058 POST from the mail client)
        ]);

        /*
         * An unauthenticated API call is a 401, not a redirect (LOGIN-003).
         *
         * Laravel's default is to send a guest to a named `login` route. This application has no such
         * route — it is an API with an SPA in front of it — so the redirect threw
         * RouteNotFoundException, and the caller got a 500 with a stack trace instead of "you are not
         * signed in". Only visible without an `Accept: application/json` header, which the SPA always
         * sends and a curl or a mobile client easily does not.
         */
        $middleware->redirectGuestsTo(fn (Request $request) => $request->is('api/*') ? null : '/login');

        /*
         * Every API request gets a correlation-friendly request id, and a language (I18N-001).
         *
         * `SetLocale` is prepended so it is in force before ANY other middleware can answer — the
         * rate limiter, the auth gate and the account-suspension guard all produce customer-facing
         * messages, and each of them refuses before a controller is ever reached.
         */
        /*
         * AUTH-CACHE-NO-STORE-001 — every API answer is per-user until it says otherwise.
         *
         * GLOBAL, and that is the whole point of where it sits. Registered on the api group instead,
         * it never saw a 401: `auth:sanctum` throws, the exception is rendered above the group, and the
         * refusal went out with Laravel's default `no-cache, private` — which PERMITS storing and
         * revalidating, and revalidating is the 304 a reproduced Firefox failure actually showed. A
         * test written against the group placement passed on `/auth/me` and failed on the refusal,
         * which is how the hole was found rather than reasoned about.
         *
         * It only touches `api/*`, and it leaves alone any response that stated its own caching.
         */
        $middleware->prepend(NoStoreApiResponses::class);
        // SEC-HARDENING-001 — global, so a web route and an API route are covered alike.
        $middleware->append(SecurityHeaders::class);

        $middleware->api(prepend: [
            RecordRequestTiming::class,
            AssignRequestId::class,
            SetLocale::class,
        ]);

        /*
         * Appended, so both run INSIDE Sanctum's stateful pipeline — after `StartSession` has
         * resolved the session from the cookie, and before any route acts on it.
         *
         * `RejectRevokedSessions` first: a session somebody signed out must be refused before
         * anything else asks what its account may do (ACCESS-EXIT-003). Suspended/disabled accounts
         * are then denied on EVERY authenticated API request. Guests pass through both.
         */
        $middleware->api(append: [
            RejectRevokedSessions::class,
            // TWO-STEP-001 — a session for a person with a second step on must have passed it.
            EnsureTwoFactorPassed::class,
            EnsureAccountActive::class,
            // MCP-SCOPE-001 — a connector token (Claude, ChatGPT…) opens /api/v1/mcp and nothing else.
            ConfineMcpTokens::class,
            // MEMBER-VISIBILITY-001 — strips money from a project-scoped answer when the membership withholds it.
            WithholdMoneyForMember::class,
            // ACCESS-SECTIONS-001 — a section switched off for this member answers 403 on every one of its routes.
            EnforceSectionAccess::class,
        ]);

        /*
         * API-PAYLOAD-COMPRESSION-001 — prepended, so it is the LAST thing to touch the response.
         *
         * Middleware unwinds in reverse, so a compressor prepended here sees the finished body after
         * every other layer has had its say — which is what it has to see, because anything that
         * rewrites a response afterwards would be rewriting gzip.
         *
         * Measured on the owner's own shared report: 1.02MB with no `content-encoding` at all, and
         * of the roster's cost roughly half a second is the server and a full second is the wire.
         * JSON of that shape — repeated keys, repeated CDN prefixes, long runs of nulls — goes to
         * about a tenth of its size.
         */
        $middleware->api(prepend: [
            CompressJsonResponses::class,
        ]);

        // Route-middleware aliases. `throttle` is overridden so rate limiting is enforced in production but
        // relaxed in local/dev (single-IP dev + E2E traffic must not trip per-IP limits).
        $middleware->alias([
            // ADR 0002: scope comes from the active MEMBERSHIP, not from users.tenant_id. The old
            // alias still resolves to the new middleware so every existing route keeps working.
            'tenant' => ResolveMembership::class,
            'module' => EnsureCapability::class,
            'membership' => ResolveMembership::class,
            'portal' => EnsurePortal::class,
            // NOT an alias of `portal`: the platform owner belongs to no tenant, so they hold no
            // membership to gate on. See EnsurePlatformAdmin.
            'platform' => EnsurePlatformAdmin::class,
            'project' => ResolveProject::class,
            /*
             * TEAM-PROJECT-RBAC-001 — `project.can:leads.pii.view` on the route itself.
             *
             * Runs after `project`, which has already established that the project exists inside
             * this tenant and that the reader may reach it. This answers the narrower question, and
             * it is where the answer has to live: a menu item nobody draws is still a URL.
             */
            'project.can' => RequireProjectCapability::class,
            'entitlement' => EnsureEntitlement::class,
            // NOTIF-V2-ENGINE-001 — a notifications plan key (spec §1): reads pass unless off, writes need a usable key.
            'plan.feature' => EnsurePlanFeature::class,
            'throttle' => ConditionalThrottle::class,
            // ANALYTICS-READ-CACHE-001 — a short per-person cache of a heavy GET read.
            'read.cache' => CacheReadResponse::class,
        ]);

        // Ensure tenant (then project) is resolved BEFORE route-model binding, so the global scopes
        // are active when bound models are fetched (otherwise binding fails closed → 404).
        $middleware->priority([
            EncryptCookies::class,
            AddQueuedCookiesToResponse::class,
            StartSession::class,
            ShareErrorsFromSession::class,
            Authenticate::class,
            AuthenticateSession::class,
            ResolveMembership::class,
            EnsurePortal::class,
            ResolveProject::class,
            // The capability check needs the project context `ResolveProject` sets, so it follows it.
            RequireProjectCapability::class,
            // After the tenant is bound, before any model is bound: a closed section reveals nothing about a record.
            EnforceSectionAccess::class,
            SubstituteBindings::class,
            Authorize::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // Render all API (JSON) exceptions through the standard envelope.
        $exceptions->render(function (Throwable $e, Request $request) {
            if (! $request->is('api/*') && ! $request->expectsJson()) {
                return null; // fall back to default rendering for web
            }

            /*
             * The messages are translated (I18N-001).
             *
             * This renderer is the single point every JSON error in the application passes through,
             * so translating it here is what makes an expired session or a rate limit readable to an
             * Arabic customer — the alternative was to catch each of them at hundreds of call sites.
             *
             * `SetLocale` runs as API middleware, which does NOT cover a failure raised before the
             * pipeline (a malformed route, a 404 on a path no middleware group owns), so the locale
             * is resolved here too rather than assumed. It is idempotent.
             */
            app()->setLocale(SetLocale::resolve($request));

            return match (true) {
                $e instanceof ValidationException => ApiResponse::error(
                    __('api.validation'),
                    $e->errors(),
                    status: 422,
                ),
                // TWO-STEP-001 — a guest holding a pending second step is told what is missing, so the page can ask for it.
                $e instanceof AuthenticationException && EstablishSession::pending($request) !== null => ApiResponse::error(
                    __('auth.two_factor_required'), null, ['two_factor_required' => true], 401,
                ),
                // MCP-OAUTH-001 — a refused MCP call names where to sign in: that header is how Claude and ChatGPT start «سماح».
                // Here and not in a route middleware, because `auth:sanctum` is sorted ahead of any middleware and throws.
                $e instanceof AuthenticationException && $request->is('api/v1/mcp') => ApiResponse::error(
                    __('api.unauthenticated'), status: 401,
                )->header('WWW-Authenticate', 'Bearer resource_metadata="'.rtrim((string) config('services.mcp.url', 'https://mcp.campaignshub.io'), '/').'/.well-known/oauth-protected-resource"'),
                $e instanceof AuthenticationException => ApiResponse::error(
                    __('api.unauthenticated'), status: 401,
                ),
                $e instanceof AuthorizationException => ApiResponse::error(
                    __('api.unauthorized'), status: 403,
                ),
                /*
                 * 419, matched on the STATUS rather than on the exception class.
                 *
                 * `$e instanceof TokenMismatchException` never fired: Laravel's own
                 * `Handler::prepareException()` converts that exception into a plain `HttpException`
                 * BEFORE any render callback sees it, keeping the framework's English message and
                 * passing it through the `HttpExceptionInterface` branch below. So the branch was
                 * dead code and an Arabic customer whose tab had been left open was told «CSRF token
                 * mismatch.» — caught only by asking the running server what it actually answers.
                 */
                $e instanceof HttpExceptionInterface && $e->getStatusCode() === 419 => ApiResponse::error(
                    __('api.csrf'), status: 419,
                ),
                $e instanceof ModelNotFoundException,
                $e instanceof NotFoundHttpException => ApiResponse::error(
                    __('api.not_found'), status: 404,
                ),
                $e instanceof TooManyRequestsHttpException => ApiResponse::error(
                    __('api.too_many_requests'), status: 429,
                ),
                /*
                 * An `abort(403, '…')` carries a message written at the call site, and that message
                 * is already in the language it was written in. Passing it through a translator
                 * would render the sentence itself as a missing key, so it is used as-is.
                 *
                 * An abort with NO message is translated FROM ITS STATUS (AGENCY-PERMS). It used to
                 * fall back to `api.failed` — «تعذّر تنفيذ الطلب» — which is the sentence for a
                 * request that broke. The application's own permission gates are written
                 * `abort_unless($user->hasPermission('tasks.view'), 403)` with no message, so every
                 * one of them told the customer the system had failed when in fact it had refused
                 * them. The two need different words because they need different actions: one is
                 * "try again", the other is "ask for the permission".
                 */
                $e instanceof HttpExceptionInterface => ApiResponse::error(
                    $e->getMessage() ?: __(match ($e->getStatusCode()) {
                        401 => 'api.unauthenticated',
                        403 => 'api.unauthorized',
                        404 => 'api.not_found',
                        429 => 'api.too_many_requests',
                        default => 'api.failed',
                    }),
                    status: $e->getStatusCode(),
                ),
                default => ApiResponse::error(
                    app()->hasDebugModeEnabled() ? $e->getMessage() : __('api.server_error'),
                    app()->hasDebugModeEnabled() ? ['exception' => [class_basename($e)]] : null,
                    status: 500,
                ),
            };
        });
    })->create();
