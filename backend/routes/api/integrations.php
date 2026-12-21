<?php

declare(strict_types=1);

use App\Domains\Commerce\Http\Controllers\SallaProjectLinkController;
use App\Domains\Integrations\Http\Controllers\AccountInventoryController;
use App\Domains\Integrations\Http\Controllers\AdPlatformOAuthController;
use App\Domains\Integrations\Http\Controllers\ApiKeyConnectionController;
use App\Domains\Integrations\Http\Controllers\ClientsIntegrationOverviewController;
use App\Domains\Integrations\Http\Controllers\ConnectionHubController;
use App\Domains\Integrations\Http\Controllers\ConnectionWizardController;
use App\Domains\Integrations\Http\Controllers\IntegrationAuditController;
use App\Domains\Integrations\Http\Controllers\IntegrationController;
use App\Domains\Integrations\Http\Controllers\IntegrationWebhookController;
use App\Domains\Integrations\Http\Controllers\MetaConnectionMigrationController;
use App\Domains\Integrations\Http\Controllers\PlatformOverviewController;
use App\Domains\Integrations\Http\Controllers\ProjectIntegrationController;
use App\Domains\Integrations\Http\Controllers\ProjectLinkController;
use App\Domains\Integrations\Http\Controllers\ProjectLinkDirectoryController;
use App\Domains\Integrations\Http\Controllers\ProjectLinkSourceController;
use App\Domains\Integrations\Http\Controllers\ProviderConnectionController;
use App\Domains\Subscriptions\Http\Middleware\EnsureWithinPlanLimit;
use Illuminate\Support\Facades\Route;

/*
 * The OAuth callback is PUBLIC, and it has to be (INTEG-OAUTH-001).
 *
 * A platform redirects a BROWSER here; no session cookie, bearer token or tenant header survives that
 * hop from an external origin. Everything the callback needs — tenant, user, workspace — therefore
 * comes out of the single-use `state` it claims, never out of its own query string.
 *
 * Throttled because it is unauthenticated: a state we did not issue is refused, but refusing it should
 * not be a free operation anybody can ask for ten thousand times a second.
 */
Route::get('oauth/ads/{provider}/callback', [AdPlatformOAuthController::class, 'callback'])
    ->middleware('throttle:30,1')
    ->name('oauth.ads.callback');

/*
 * WEBHOOK-001 — where providers push events.
 *
 * Public, and it has to be: a provider's server holds no session, no tenant header and no CSRF token.
 * It trusts nothing about its own request except an HMAC over the raw body, and an unverified
 * delivery is answered 401 with NOTHING recorded.
 *
 * The rate limit is generous rather than tight. These are legitimate machine callers that retry on
 * anything other than a 2xx, so throttling a busy account's real deliveries would make the provider
 * retry harder and eventually mark the subscription unhealthy. It exists to bound an unauthenticated
 * endpoint, not to pace the provider.
 *
 * `{kind}` keeps the advertising and commerce families on separate paths. They share the verification
 * machinery and nothing after it — one discovers ad accounts, the other stores — and a single
 * endpoint branching on the provider is how the two sets of rules drift into each other.
 */
Route::prefix('webhooks/{kind}')->name('webhooks.')->group(function (): void {
    Route::get('{provider}', [IntegrationWebhookController::class, 'verify'])
        ->middleware('throttle:60,1')->name('verify');
    Route::post('{provider}', [IntegrationWebhookController::class, 'receive'])
        ->middleware('throttle:600,1')->name('receive');
});

/*
 * META-MULTI-APP-001 — the SaaS Meta app's OWN callback URL (`/webhooks/ads/meta/saas`). Meta lets every app configure its own, so the
 * endpoint — not the set of known secrets — says which app a delivery is for: the original `/webhooks/ads/meta` stays bound to the Live
 * app exactly as before, and this one verifies against the SaaS app's secret ONLY. Same handler, throttles and CSRF exemption.
 */
Route::get('webhooks/ads/meta/saas', [IntegrationWebhookController::class, 'verify'])
    ->defaults('kind', 'ads')->defaults('provider', 'meta')->defaults('app', 'saas')
    ->middleware('throttle:60,1')->name('webhooks.saas.verify');
Route::post('webhooks/ads/meta/saas', [IntegrationWebhookController::class, 'receive'])
    ->defaults('kind', 'ads')->defaults('provider', 'meta')->defaults('app', 'saas')
    ->middleware('throttle:600,1')->name('webhooks.saas.receive');

// Tenant-level connector status board + provider connections.
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency'])->group(function (): void {
    Route::prefix('integrations')->name('integrations.')->group(function (): void {
        Route::get('/', [IntegrationController::class, 'index'])->name('index');
        /*
         * INTEGRATION-DATASOURCE-WIZARD-001 §17 — the Connection Hub, one row per authorisation.
         *
         * A read, tenant-scoped. Aggregates only — «1 of 17 accounts», the two truths, last and next
         * sync — because a tenant's estate is bounded by its plan and not by what fits on a screen.
         * The accounts themselves come from the inventory, which already paginates and searches.
         * Above `{key}` in the file so the literal segment is never read as a provider key.
         */
        Route::get('hub', ConnectionHubController::class)->name('hub');
        // INTEGRATIONS-ALL-CLIENTS-001 — every client the reader reaches in one read, with what needs an action.
        Route::get('clients-overview', ClientsIntegrationOverviewController::class)->name('clients-overview');
        // INTEG-UNIFIED-002 — the centre's «التدقيق» section: the tenant's own read of its integration audit rows.
        Route::get('audit', IntegrationAuditController::class)->name('audit');
        Route::get('{key}/health', [IntegrationController::class, 'health'])->name('health');
        Route::post('{key}/connect', [IntegrationController::class, 'connect'])->name('connect')
            ->middleware(EnsureWithinPlanLimit::class.':connections');
        Route::post('{key}/sync', [IntegrationController::class, 'sync'])->name('sync');

        // Start the authorisation for a platform that has a consent screen. Returns a URL rather than
        // a 302, because the caller is an SPA doing `fetch` and a cross-origin redirect would be
        // swallowed. Which platforms those are is the catalogue's answer (`ProviderAuth`), not a
        // number written here.
        // META-SAAS-APP-001 — which Meta app a new connection may use (declared before `{provider}` routes; GET, so no overlap).
        Route::get('meta/apps', [AdPlatformOAuthController::class, 'metaApps'])->name('meta.apps');
        // META-MULTI-APP-001 — atomic reconnect of an existing Meta connection through the primary app (writes nothing at start).
        Route::post('meta/connections/{connection}/reconnect', [AdPlatformOAuthController::class, 'reconnectMeta'])->middleware('throttle:10,1')->name('meta.reconnect');
        Route::post('{provider}/oauth/start', [AdPlatformOAuthController::class, 'start'])->name('oauth.start');

        /*
         * INTEG-APIKEY-001 — the other way a provider is connected: the advertiser's own key.
         *
         * Inside the session, and it has to be — this is the one request in the product that carries
         * a customer's platform secret in its body, so it answers to the same auth, tenant and
         * permission gates as everything else here and has no public half.
         *
         * Under the connections plan limit for the same reason the consent flow is: both end in a
         * `ProviderConnection`, and a limit one of them could walk around is not a limit.
         *
         * Throttled tightly. A key is pasted once, or re-pasted after a rotation; anything faster is
         * somebody trying keys, and each attempt is a live call to the provider made with whatever
         * was typed.
         */
        Route::post('{provider}/api-key/connect', [ApiKeyConnectionController::class, 'store'])
            ->middleware([EnsureWithinPlanLimit::class.':connections', 'throttle:10,1'])
            ->name('api-key.connect');
    });

    Route::get('connections', [ProviderConnectionController::class, 'index'])->name('connections.index');
    Route::post('connections/{connection}/revoke', [ProviderConnectionController::class, 'revoke'])->name('connections.revoke');
    // INTEG-SOURCE-REMOVAL-001 — take a source out of the hub (soft hide; history kept).
    Route::post('connections/{connection}/remove', [ProviderConnectionController::class, 'remove'])->name('connections.remove');

    /*
     * ORCH-100 — the connection wizard's reads: the hierarchy an authorisation discovered, a page of
     * its accounts, and what the plan has left. All three are tenant-scoped and none of them changes
     * anything: discovery is inventory until somebody confirms a selection.
     */
    Route::get('connections/resumable', [ConnectionWizardController::class, 'resumable'])->name('connections.resumable');
    Route::get('connections/{connection}/hierarchy', [ConnectionWizardController::class, 'hierarchy'])->name('connections.hierarchy');
    Route::get('connections/{connection}/accounts', [ConnectionWizardController::class, 'accounts'])->name('connections.accounts');
    Route::get('plan-usage', [ConnectionWizardController::class, 'planUsage'])->name('plan-usage');
    /*
     * INTEGRATION-FIRST-SYNC-VISIBILITY-001 — what the confirmation's first sync has done so far.
     *
     * Polled while somebody waits, so it is a read and a cheap one. Its own throttle is generous
     * rather than tight: a dialog asking every two seconds is the intended traffic, and refusing it
     * would put the product back where it started — a customer who has to reload to find out.
     */
    Route::get('connections/{connection}/first-sync', [ConnectionWizardController::class, 'firstSync'])
        ->middleware('throttle:120,1')->name('connections.first-sync');
    /*
     * RUNTIME-100 §5 — re-read the catalogue with the token we already hold.
     *
     * A WRITE, so it sits with the wizard's reads only in the file. Throttled because it calls out
     * to the provider: a button somebody can hold down should not become our rate-limit problem.
     */
    Route::post('connections/{connection}/refresh', [ConnectionWizardController::class, 'refresh'])
        ->middleware('throttle:10,1')->name('connections.refresh');

    /*
     * COMMAND-CENTER §§7–20 — the inventory that outlives the wizard.
     *
     * Tenant-scoped, not project-scoped, and that is the whole point: sources belong to the tenant
     * and are LENT to projects through a binding. A project-scoped route could not answer «what does
     * CampaignsHub have access to», which is the question this page exists for.
     *
     * There is no «enable» or «exclude» endpoint here, deliberately. An account is either linked to
     * a project or it is not, and that answer lives in `ProjectIntegrationBinding` — a second way to
     * say who owns an account is the exact defect this programme spent three PRs removing.
     */
    Route::get('estate', [AccountInventoryController::class, 'estate'])->name('estate');
    Route::get('accounts', [AccountInventoryController::class, 'index'])->name('accounts.index');
    Route::get('accounts/{account}/logs', [AccountInventoryController::class, 'logs'])->name('accounts.logs');
    // Throttled: it calls the provider, and a window somebody drags is a lot of requests.
    // META-SAAS-APP-001 — read an existing Meta account through another Meta app's connection, explicitly and reversibly.
    Route::post('accounts/{account}/move-to-connection', [MetaConnectionMigrationController::class, 'move'])
        ->middleware('throttle:20,1')->name('accounts.move-to-connection');
    Route::post('accounts/{account}/backfill', [AccountInventoryController::class, 'backfill'])
        ->middleware('throttle:20,1')->name('accounts.backfill');
});

/*
 * Per-project integrations (ResolveProject enforces project isolation).
 *
 * TEAM-PROJECT-RBAC-001 — binding an ad account to a client is one of the most consequential acts in
 * the product: it decides whose money appears in whose report. It answered to the tenant role, which
 * every member of the agency holds.
 *
 * Writes take `integrations.manage`. The two READS take it as well, and that is deliberate: which ad
 * accounts a client is bound to, and under whose connection, is a fact about the agency's own
 * arrangements rather than about the client's performance — a reader who may see the figures is not
 * thereby entitled to see the plumbing behind them.
 */
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency', 'project'])
    ->prefix('projects/{project}/integrations')
    ->name('projects.integrations.')
    ->group(function (): void {
        Route::get('/', [ProjectIntegrationController::class, 'index'])->middleware('project.can:integrations.manage')->name('index');
        // INTEG-PROJECT-LINK-001 — is a link journey waiting for THIS project, and what has been linked to it. Read-only.
        Route::get('link/{connection}', ProjectLinkController::class)->whereUuid('connection')->middleware('project.can:integrations.manage')->name('link');
        // INTEG-ON-DEMAND-DISCOVERY-001 — organisations → the chosen organisation's accounts → confirm ONE. Asked on demand, stored on confirm.
        Route::get('link/{connection}/organisations', [ProjectLinkDirectoryController::class, 'organisations'])->whereUuid('connection')
            ->middleware(['project.can:integrations.manage', 'throttle:60,1'])->name('link.organisations');
        Route::get('link/{connection}/accounts', [ProjectLinkDirectoryController::class, 'accounts'])->whereUuid('connection')
            ->middleware(['project.can:integrations.manage', 'throttle:120,1'])->name('link.accounts');
        Route::post('link/{connection}/accounts', [ProjectLinkDirectoryController::class, 'confirm'])->whereUuid('connection')
            ->middleware(['project.can:integrations.manage', 'throttle:30,1'])->name('link.confirm');
        // INTEG-PROJECT-LINK-STORES-GA4-001 — the same journey for a store or a GA4 property: what THIS project's own sign-in
        // reaches (asked, never stored), then the one that is confirmed (stored and bound to this project).
        Route::get('link/{connection}/sources', [ProjectLinkSourceController::class, 'index'])->whereUuid('connection')
            ->middleware(['project.can:integrations.manage', 'throttle:120,1'])->name('link.sources');
        Route::post('link/{connection}/sources', [ProjectLinkSourceController::class, 'confirm'])->whereUuid('connection')
            ->middleware(['project.can:integrations.manage', 'throttle:30,1'])->name('link.sources.confirm');
        // SALLA-EASY-LINK-001 — Salla in «easy mode» has no sign-in page to send a browser to: the store is linked from the install
        // Salla already sent us, named by the person and proven by the address Salla vouches for (or a code mailed to it).
        Route::post('link/salla-install', [SallaProjectLinkController::class, 'find'])
            ->middleware(['project.can:integrations.manage', 'throttle:20,1'])->name('link.salla-install');
        Route::post('link/salla-install/verify', [SallaProjectLinkController::class, 'verify'])
            ->middleware(['project.can:integrations.manage', 'throttle:30,1'])->name('link.salla-install.verify');
        // PROJINT-001: the same project's integrations organised by the real ad platforms the registry
        // publishes — the count is `AdPlatforms::ORDER`'s to state, not this comment's.
        Route::get('platforms', [PlatformOverviewController::class, 'index'])->middleware('project.can:integrations.manage')->name('platforms');
        // Revoking frees the slot — `usage('connections')` skips revoked and disconnected rows.
        Route::post('connect', [ProjectIntegrationController::class, 'connect'])->middleware('project.can:integrations.manage')->name('connect')
            ->middleware(EnsureWithinPlanLimit::class.':connections');
        Route::post('bindings', [ProjectIntegrationController::class, 'bind'])->middleware('project.can:integrations.manage')->name('bind');
        // RUNTIME-100 §10 — a whole selection confirmed as one decision. Declared before `{binding}`
        // would matter if that route were a POST; it is not, but the order documents the intent.
        Route::post('bindings/batch', [ProjectIntegrationController::class, 'bindBatch'])->middleware('project.can:integrations.manage')->name('bind-batch');
        /*
         * INTEGRATION-DATASOURCE-WIZARD-001 §8 — «Manage accounts» saves the DESIRED SET and the
         * server derives the diff. A PUT because it is idempotent: the same set twice is the same
         * decision. It asks for no new authorisation — the token that discovered these accounts is
         * the token that binds them.
         */
        Route::put('selection', [ProjectIntegrationController::class, 'applySelection'])->middleware('project.can:integrations.manage')->name('selection');
        /*
         * INTEGRATION-PRIMARY-ACCOUNT-001 — which project an account's data belongs to.
         *
         * `is_primary` decides that, through `AccountAssignment::projectIdFor()`, for every account
         * bound to more than one project. It was written once by the confirm step and never again,
         * so an operator who chose wrong had no way back that did not throw the history away.
         *
         * A PUT because it is idempotent: naming the same account primary twice is the same decision.
         */
        Route::put('primary', [ProjectIntegrationController::class, 'setPrimary'])->middleware('project.can:integrations.manage')->name('primary');
        Route::post('bindings/{binding}/sync', [ProjectIntegrationController::class, 'sync'])->middleware('project.can:integrations.manage')->name('sync');
        // INTEGRATION-UNLINK-001 — take ONE account off this project, addressed by the account (the binding id is not what an operator holds).
        Route::post('accounts/{account}/unlink', [ProjectIntegrationController::class, 'unlinkAccount'])->middleware('project.can:integrations.manage')->name('accounts.unlink');
        // SHARED-ACCOUNT-PROJECTS-001 — one ad account read by several projects, split by campaign: the split, and THIS project's part of it.
        Route::get('accounts/{account}/shared-campaigns', [ProjectIntegrationController::class, 'sharedCampaigns'])->whereUuid('account')->middleware('project.can:integrations.manage')->name('accounts.shared-campaigns');
        Route::put('accounts/{account}/shared-campaigns', [ProjectIntegrationController::class, 'updateSharedCampaigns'])->whereUuid('account')->middleware(['project.can:integrations.manage', 'throttle:30,1'])->name('accounts.shared-campaigns.update');
        Route::delete('bindings/{binding}', [ProjectIntegrationController::class, 'detach'])->middleware('project.can:integrations.manage')->name('detach');
    });
