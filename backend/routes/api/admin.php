<?php

declare(strict_types=1);

use App\Domains\Integrations\Http\Controllers\PlatformWebhookEventController;
use App\Domains\Integrations\Review\ReviewChecklistController;
use App\Domains\Legal\Http\Controllers\LegalInboxController;
use App\Domains\Legal\Http\Controllers\PlatformSettingsController;
use App\Domains\Metrics\Http\Controllers\PlatformCurrencyRateController;
use App\Domains\Notifications\Engine\Http\Controllers\AdminNotificationsController;
use App\Domains\Ops\Http\Controllers\ScheduledWorkController;
use App\Domains\Platform\Http\Controllers\MetaCandidateAppController;
use App\Domains\Platform\Http\Controllers\MetaDiagnosisController;
use App\Domains\Platform\Http\Controllers\MetaSaasAppController;
use App\Domains\Platform\Http\Controllers\OperationalStatusController;
use App\Domains\Platform\Http\Controllers\PlatformAccessController;
use App\Domains\Platform\Http\Controllers\PlatformAddonController;
use App\Domains\Platform\Http\Controllers\PlatformAiKeyController;
use App\Domains\Platform\Http\Controllers\PlatformAlertController;
use App\Domains\Platform\Http\Controllers\PlatformAuthCodeSwitchesController;
use App\Domains\Platform\Http\Controllers\PlatformBillingController;
use App\Domains\Platform\Http\Controllers\PlatformCapabilityController;
use App\Domains\Platform\Http\Controllers\PlatformEmailController;
use App\Domains\Platform\Http\Controllers\PlatformGrantController;
use App\Domains\Platform\Http\Controllers\PlatformLimitController;
use App\Domains\Platform\Http\Controllers\PlatformMailControlsController;
use App\Domains\Platform\Http\Controllers\PlatformMembershipController;
use App\Domains\Platform\Http\Controllers\PlatformOverviewController;
use App\Domains\Platform\Http\Controllers\PlatformPaymentSettingsController;
use App\Domains\Platform\Http\Controllers\PlatformPlanMigrationController;
use App\Domains\Platform\Http\Controllers\PlatformProviderSettingsController;
use App\Domains\Platform\Http\Controllers\PlatformRegistrationController;
use App\Domains\Platform\Http\Controllers\PlatformRegistrationPolicyController;
use App\Domains\Platform\Http\Controllers\PlatformReviewAccountController;
use App\Domains\Platform\Http\Controllers\PlatformServiceRequestController;
use App\Domains\Platform\Http\Controllers\PlatformSupportSessionController;
use App\Domains\Platform\Http\Controllers\PlatformTaxController;
use App\Domains\Platform\Http\Controllers\PlatformTenantController;
use App\Domains\Platform\Http\Controllers\PlatformTenantSectionsController;
use App\Domains\Platform\Http\Controllers\PlatformTenantSubscriptionController;
use App\Domains\Platform\Http\Controllers\PlatformUsageController;
use App\Domains\Platform\Http\Controllers\PlatformUserAccessController;
use App\Domains\Platform\Http\Controllers\PlatformWorkspaceProvisioningController;
use App\Domains\Platform\Http\Controllers\PortalConflictController;
use App\Domains\Platform\Http\Controllers\SyncDeadLetterController;
use App\Domains\Settings\Http\Controllers\PublicPageSettingsController;
use App\Http\Controllers\Dev\DevStatusController;
use Illuminate\Support\Facades\Route;

/*
| The platform owner's console (ADR 0002, ADMIN-001).
|
| Gated by `platform`, NOT by `portal:admin`. Every other portal is entered through a membership,
| which names a tenant — and the owner belongs to no tenant. Giving them a membership to reach this
| console would place them inside one of the workspaces they administer.
|
| Note the ABSENCE of the `tenant` middleware: these endpoints deliberately cross tenants, and each
| enters platform scope explicitly rather than inheriting whatever scope the request happened to have.
|
| What is NOT here is as deliberate as what is: no campaign, client or report data. The owner's job is
| tenants, plans, access and the audit trail. A console that made reading a customer's work effortless
| would see it happen without anyone deciding to.
*/
Route::middleware(['auth:sanctum', 'platform'])
    ->prefix('admin')->name('admin.')
    ->group(function (): void {
        Route::get('/overview', PlatformOverviewController::class)->name('overview');

        // NOTIF-V2-SETTINGS-UI-001 — the notifications console: event catalog, plan features, platform texts, statistics (counts only).
        Route::get('/notifications-v2', [AdminNotificationsController::class, 'show'])->name('notifications-v2.show');
        Route::get('/notifications-v2/stats', [AdminNotificationsController::class, 'stats'])->name('notifications-v2.stats');
        Route::put('/notifications-v2/events/{eventKey}', [AdminNotificationsController::class, 'updateEvent'])->middleware('throttle:60,1')->name('notifications-v2.events.update');
        Route::put('/notifications-v2/plan-features', [AdminNotificationsController::class, 'upsertPlanFeature'])->middleware('throttle:60,1')->name('notifications-v2.plan-features.upsert');
        Route::delete('/notifications-v2/plan-features/{id}', [AdminNotificationsController::class, 'deletePlanFeature'])->whereUuid('id')->middleware('throttle:60,1')->name('notifications-v2.plan-features.delete');
        Route::put('/notifications-v2/texts/{key}', [AdminNotificationsController::class, 'updateText'])->where('key', '[a-z_.]+')->middleware('throttle:60,1')->name('notifications-v2.texts.update');

        /*
         * PLATFORM-SERVICE-INBOX-001 — «الطلبات»: services ordered from the official CampaignsHub site.
         *
         * Platform-owned rows only (`owner_scope = platform`, no tenant). A subscriber's own requests are not
         * reachable here under any filter, and these are not reachable from any tenant route.
         */
        Route::get('/service-requests', [PlatformServiceRequestController::class, 'index'])->name('service-requests.index');
        Route::get('/service-requests/{id}', [PlatformServiceRequestController::class, 'show'])->name('service-requests.show');
        Route::get('/service-requests/{id}/files/{file}', [PlatformServiceRequestController::class, 'file'])
            ->whereNumber('file')->middleware('throttle:60,1')->name('service-requests.file');
        Route::patch('/service-requests/{id}', [PlatformServiceRequestController::class, 'update'])
            ->middleware('throttle:60,1')->name('service-requests.update');
        // PLATFORM-INBOX-ATTENTION-001 — answer the visitor: a client-visible reply on their tracking page, and an email.
        Route::post('/service-requests/{id}/reply', [PlatformServiceRequestController::class, 'reply'])
            ->middleware('throttle:20,1')->name('service-requests.reply');
        // PLATFORM-PAYMENT-ALERTS-001 — customers stuck at payment or sign-up, for the platform owner only.
        Route::get('/platform-alerts', [PlatformAlertController::class, 'index'])->name('platform-alerts.index');
        Route::patch('/platform-alerts/{id}', [PlatformAlertController::class, 'update'])
            ->whereUuid('id')->middleware('throttle:60,1')->name('platform-alerts.update');

        /*
         * MAIL-014 — what this installation's mail has actually done.
         *
         * Read-only by design: no resend and no delete. A ledger an operator can edit stops being
         * evidence, and a resend button on a console that reaches every tenant's recipients is a way
         * to mail thousands of people by mis-click.
         */
        Route::get('/email/deliveries', [PlatformEmailController::class, 'index'])->name('email.deliveries');
        // EMAIL-TEST-SEND-001 — one message to the signed-in admin's proven address, never to an address in the request.
        Route::post('/email/test', [PlatformEmailController::class, 'test'])->middleware('throttle:mail-test-send')->name('email.test');
        Route::get('/email/previews', [PlatformEmailController::class, 'previews'])->name('email.previews');
        // MAIL-CONTROL-001 — one switch per group of emails; account and security emails have none.
        Route::get('/mail-controls', [PlatformMailControlsController::class, 'show'])->name('mail-controls.show');
        Route::put('/mail-controls', [PlatformMailControlsController::class, 'update'])
            ->middleware('throttle:30,1')->name('mail-controls.update');
        Route::get('/email/previews/{key}', [PlatformEmailController::class, 'preview'])->name('email.preview');

        /*
         * AUTOMATION-FIRST-OPERATIONS-001 — did the automation actually run.
         *
         * Read-only, and deliberately without a «run now» control: this requirement exists to move
         * operational work off manual buttons, and answering a worry about the scheduler by adding one
         * would reintroduce exactly what it removes.
         */
        Route::get('/scheduled-work', ScheduledWorkController::class)->name('scheduled-work');

        // INTEG-SYNC-ENGINE-001 — metrics syncs that exhausted their retries. API only for now; a re-drive re-proves the binding.
        Route::get('/sync-dead-letters', [SyncDeadLetterController::class, 'index'])->middleware('throttle:60,1')->name('sync-dead-letters.index');
        Route::post('/sync-dead-letters/{run}/redrive', [SyncDeadLetterController::class, 'redrive'])
            ->whereUuid('run')->middleware('throttle:30,1')->name('sync-dead-letters.redrive');

        // SALLA-REVIEW-001 — one-click revoke and extend for the app-store review workspace.
        Route::get('/review-accounts', [PlatformReviewAccountController::class, 'index'])->name('review-accounts.index');
        Route::post('/review-accounts/{tenant}/extend', [PlatformReviewAccountController::class, 'extend'])->middleware('throttle:30,1')->name('review-accounts.extend');
        Route::post('/review-accounts/{tenant}/revoke', [PlatformReviewAccountController::class, 'revoke'])->middleware('throttle:30,1')->name('review-accounts.revoke');

        Route::get('/tenants', [PlatformTenantController::class, 'index'])->name('tenants.index');
        // SUPERADMIN-WORKSPACE-001 — create a workspace and hand it to its owner; a fresh owner link when the first went nowhere.
        Route::post('/tenants', [PlatformWorkspaceProvisioningController::class, 'store'])->middleware('throttle:20,1')->name('tenants.store');
        Route::post('/tenants/{tenant}/owner-invitation', [PlatformWorkspaceProvisioningController::class, 'resendOwner'])->middleware('throttle:20,1')->name('tenants.owner-invitation');
        Route::get('/tenants/{tenant}', [PlatformTenantController::class, 'show'])->name('tenants.show');
        Route::patch('/tenants/{tenant}/status', [PlatformTenantController::class, 'updateStatus'])
            ->name('tenants.status');
        // SUPERADMIN-FEATURES-001 — capabilities on or off for every workspace, and one workspace's own switch.
        Route::get('/capabilities', [PlatformCapabilityController::class, 'index'])->name('capabilities.index');
        Route::put('/capabilities/{module}', [PlatformCapabilityController::class, 'setPlatform'])->middleware('throttle:30,1')->name('capabilities.platform');
        Route::get('/plans/capabilities', [PlatformCapabilityController::class, 'plans'])->name('plans.capabilities');
        Route::put('/plans/{plan}/capabilities/{module}', [PlatformCapabilityController::class, 'setPlan'])->middleware('throttle:30,1')->name('plans.capabilities.set');
        Route::get('/tenants/{tenant}/capabilities', [PlatformCapabilityController::class, 'tenant'])->name('tenants.capabilities');
        Route::put('/tenants/{tenant}/capabilities/{module}', [PlatformCapabilityController::class, 'setTenant'])->middleware('throttle:30,1')->name('tenants.capabilities.set');
        // SUPERADMIN-SUPPORT-ACCESS-001 — «الدخول للدعم»: a 30-minute, read-only visit to one workspace; and the way back.
        Route::post('/tenants/{tenant}/support-session', [PlatformSupportSessionController::class, 'start'])->middleware('throttle:10,1')->name('tenants.support-session');
        Route::delete('/support-session', [PlatformSupportSessionController::class, 'end'])->name('support-session.end');
        // SUPERADMIN-ACCESS-001 — restore a person's access: end their sessions, a one-time set-password link, or reset two-factor.
        Route::post('/users/{user}/access', [PlatformUserAccessController::class, 'act'])->middleware('throttle:20,1')->name('users.access');
        // SUPERADMIN-MEMBERS-001 — one person's role and membership in one workspace.
        Route::post('/tenants/{tenant}/members/{user}', [PlatformMembershipController::class, 'act'])->middleware('throttle:20,1')->name('tenants.members');
        // ADMIN-FULL-CONTROL-001 — add a person with a role; a fresh link for an invitation that went nowhere; the subscription with no money moving.
        Route::post('/tenants/{tenant}/members', [PlatformMembershipController::class, 'add'])->middleware('throttle:20,1')->name('tenants.members.add');
        Route::post('/tenants/{tenant}/invitations/{invitation}/reissue', [PlatformMembershipController::class, 'reissue'])->middleware('throttle:20,1')->name('tenants.invitations.reissue');
        Route::get('/tenants/{tenant}/subscription', [PlatformTenantSubscriptionController::class, 'show'])->name('tenants.subscription');
        Route::post('/tenants/{tenant}/subscription', [PlatformTenantSubscriptionController::class, 'act'])->middleware('throttle:30,1')->name('tenants.subscription.act');

        /*
         * GRANT-001 — one account's administrative exceptions.
         *
         * Nested under the tenant because a grant has no meaning apart from the account it was made
         * for, and because that shape makes "grant this to everybody" an endpoint nobody can call by
         * accident. `destroy` revokes; nothing here deletes.
         */
        // SUPERADMIN-LIMITS-001 — one workspace's own plan-limit caps.
        Route::get('/tenants/{tenant}/limits', [PlatformLimitController::class, 'index'])->name('tenants.limits');
        Route::put('/tenants/{tenant}/limits/{metric}', [PlatformLimitController::class, 'set'])->middleware('throttle:30,1')->name('tenants.limits.set');
        // WORKSPACE-SECTIONS-OFF-001 — the sections a whole workspace sees (an agency with its own finance sees no invoices).
        Route::get('/tenants/{tenant}/sections', [PlatformTenantSectionsController::class, 'index'])->name('tenants.sections.index');
        Route::put('/tenants/{tenant}/sections', [PlatformTenantSectionsController::class, 'set'])->middleware('throttle:30,1')->name('tenants.sections.set');
        // PRICING-ADDONS-001 — the add-ons catalogue, and each workspace's add-ons (grant, approve, decline, cancel).
        Route::get('/addons', [PlatformAddonController::class, 'index'])->name('addons.index');
        Route::patch('/addons/{addon}', [PlatformAddonController::class, 'update'])->middleware('throttle:30,1')->name('addons.update');
        Route::get('/tenants/{tenant}/addons', [PlatformAddonController::class, 'tenant'])->name('tenants.addons');
        Route::post('/tenants/{tenant}/addons', [PlatformAddonController::class, 'grant'])->middleware('throttle:30,1')->name('tenants.addons.grant');
        Route::patch('/tenant-addons/{id}', [PlatformAddonController::class, 'decide'])->middleware('throttle:30,1')->name('tenant-addons.decide');

        // PRICING-VAT-002 — VAT treatment and price basis per catalogue edition (new sales only), and the read-only invoice review.
        Route::get('/tax', [PlatformTaxController::class, 'index'])->name('tax.index');
        Route::patch('/tax/editions/{edition}', [PlatformTaxController::class, 'update'])->middleware('throttle:30,1')->name('tax.editions.update');
        Route::get('/tax/invoice-review', [PlatformTaxController::class, 'review'])->name('tax.review');

        // PRICING-USAGE-CREDITS-001 — meters (actual unit cost, credit charging, allowances per plan) and each workspace's credits.
        Route::get('/usage/meters', [PlatformUsageController::class, 'meters'])->name('usage.meters');
        Route::patch('/usage/meters/{code}', [PlatformUsageController::class, 'update'])->middleware('throttle:30,1')->name('usage.meters.update');
        Route::get('/tenants/{tenant}/credits', [PlatformUsageController::class, 'tenant'])->name('tenants.credits');
        Route::post('/tenants/{tenant}/credits', [PlatformUsageController::class, 'adjust'])->middleware('throttle:30,1')->name('tenants.credits.adjust');

        // PRICING-MIGRATION-001 — launch-catalogue subscribers onto the current catalogue: previewed, typed, audited, at period end.
        Route::get('/plan-migration', [PlatformPlanMigrationController::class, 'index'])->name('plan-migration.index');
        Route::post('/plan-migration/bulk', [PlatformPlanMigrationController::class, 'bulk'])->middleware('throttle:10,1')->name('plan-migration.bulk');
        Route::get('/tenants/{tenant}/plan-migration', [PlatformPlanMigrationController::class, 'show'])->name('tenants.plan-migration.show');
        Route::post('/tenants/{tenant}/plan-migration', [PlatformPlanMigrationController::class, 'store'])->middleware('throttle:30,1')->name('tenants.plan-migration.store');
        Route::delete('/tenants/{tenant}/plan-migration', [PlatformPlanMigrationController::class, 'destroy'])->middleware('throttle:30,1')->name('tenants.plan-migration.destroy');
        Route::get('/tenants/{tenant}/grants', [PlatformGrantController::class, 'index'])->name('grants.index');
        Route::post('/tenants/{tenant}/grants', [PlatformGrantController::class, 'store'])
            ->middleware('throttle:30,1')->name('grants.store');
        Route::delete('/tenants/{tenant}/grants/{grant}', [PlatformGrantController::class, 'destroy'])
            ->middleware('throttle:30,1')->name('grants.destroy');

        /*
         * SIGNUP-003 — the registration review queue.
         *
         * The other end of the gated path. Approving clears the APPROVAL gate only; an application
         * that also owes money waits at `approved_awaiting_payment` for a confirmed payment, so
         * there is no action here that activates an account.
         */
        Route::get('/registrations', [PlatformRegistrationController::class, 'index'])->name('registrations.index');
        Route::get('/registrations/{registration}', [PlatformRegistrationController::class, 'show'])
            ->name('registrations.show');
        Route::patch('/registrations/{registration}', [PlatformRegistrationController::class, 'updateTerms'])
            ->name('registrations.terms');
        Route::post('/registrations/{registration}/reevaluate-verification', [PlatformRegistrationController::class, 'reevaluateVerification'])
            ->middleware('throttle:30,1')->name('registrations.reevaluate-verification');
        // PLATFORM-INBOX-ATTENTION-001 — a fresh challenge for an applicant stuck at a verification step. It sends; it
        // never verifies, and the code is not shown to the administrator.
        Route::post('/registrations/{registration}/resend-verification', [PlatformRegistrationController::class, 'resendVerification'])
            ->middleware('throttle:10,1')->name('registrations.resend-verification');
        // SIGNUP-VERIFY-POLICY-001 — the platform's two verification switches, limits and cost picture.
        Route::get('/registration-verification-policy', [PlatformRegistrationPolicyController::class, 'show'])
            ->name('registration-verification-policy.show');
        Route::put('/registration-verification-policy', [PlatformRegistrationPolicyController::class, 'update'])
            ->middleware('throttle:30,1')->name('registration-verification-policy.update');
        // AUTH-CODE-SWITCHES-001 — one-time codes at sign-in and recovery. Password, Google and the reset link are not on it.
        Route::get('/auth-code-switches', [PlatformAuthCodeSwitchesController::class, 'show'])->name('auth-code-switches.show');
        Route::put('/auth-code-switches', [PlatformAuthCodeSwitchesController::class, 'update'])
            ->middleware('throttle:30,1')->name('auth-code-switches.update');
        // SIGNUP-DECISION-001 — one form, one service: commercial treatment and access scope, previewed before they are taken.
        Route::get('/tenants/{tenant}/decision-targets', [PlatformRegistrationController::class, 'decisionTargets'])
            ->name('tenants.decision-targets');
        Route::post('/registrations/{registration}/decision/preview', [PlatformRegistrationController::class, 'previewDecision'])
            ->middleware('throttle:60,1')->name('registrations.decision.preview');
        Route::post('/registrations/{registration}/decision', [PlatformRegistrationController::class, 'decide'])
            ->middleware('throttle:30,1')->name('registrations.decision');
        Route::post('/registrations/{registration}/decisions/{decision}/verify-settlement', [PlatformRegistrationController::class, 'verifySettlement'])
            ->whereUuid('decision')->middleware('throttle:30,1')->name('registrations.decision.verify-settlement');
        Route::post('/registrations/{registration}/approve', [PlatformRegistrationController::class, 'approve'])
            ->name('registrations.approve');
        Route::post('/registrations/{registration}/reject', [PlatformRegistrationController::class, 'reject'])
            ->name('registrations.reject');
        Route::post('/registrations/{registration}/request-info', [PlatformRegistrationController::class, 'requestInfo'])
            ->name('registrations.request-info');

        // ADMIN-002 — built on the existing Subscriptions and Billing engines, never a second one.
        Route::get('/plans', [PlatformBillingController::class, 'plans'])->name('plans.index');
        Route::patch('/plans/{plan}', [PlatformBillingController::class, 'updatePlan'])->name('plans.update');
        Route::get('/subscriptions', [PlatformBillingController::class, 'subscriptions'])->name('subscriptions.index');
        Route::get('/revenue', [PlatformBillingController::class, 'revenue'])->name('revenue.index');
        // PAY-005: the four streams, each with its owner, and no combined total.
        Route::get('/revenue-streams', [PlatformBillingController::class, 'revenueStreams'])->name('revenue.streams');

        /*
         * PAYSET-001 — the payment gateways.
         *
         * Since PAY-GATEWAY-CONSOLE-001 (Owner decision, 2026-10-31) keys are stored here, encrypted and write-only;
         * nothing returns a secret. Saving keys, enabling and choosing the primary are separate audited acts.
         */
        // AI-PLATFORM-KEY-001 — the platform's AI key (write-only, encrypted) and the per-person monthly allowance by plan.
        Route::prefix('/settings/ai')->name('ai.')->group(function (): void {
            Route::get('/', [PlatformAiKeyController::class, 'index'])->name('index');
            Route::put('/allowance', [PlatformAiKeyController::class, 'allowance'])->middleware('throttle:20,1')->name('allowance');
            Route::put('/{provider}', [PlatformAiKeyController::class, 'save'])->middleware('throttle:20,1')->name('save');
            Route::post('/{provider}/key', [PlatformAiKeyController::class, 'generate'])->middleware('throttle:10,1')->name('generate');
            Route::post('/{provider}/test', [PlatformAiKeyController::class, 'test'])->middleware('throttle:10,1')->name('test');
        });

        Route::prefix('/settings/integrations/payments')->name('payments.')->group(function (): void {
            Route::get('/', [PlatformPaymentSettingsController::class, 'index'])->name('index');
            // PAY-GATEWAY-CONSOLE-001 — keys, activation and the primary gateway, each its own audited act.
            Route::put('/primary', [PlatformPaymentSettingsController::class, 'primary'])->middleware('throttle:10,1')->name('primary');
            Route::put('/{provider}', [PlatformPaymentSettingsController::class, 'save'])->middleware('throttle:20,1')->name('save');
            Route::post('/{provider}/activation', [PlatformPaymentSettingsController::class, 'activation'])->middleware('throttle:10,1')->name('activation');
            Route::get('/{provider}/webhook', [PlatformPaymentSettingsController::class, 'webhook'])->name('webhook');
            Route::get('/{provider}/rotation', [PlatformPaymentSettingsController::class, 'rotation'])->name('rotation');
            // A real round trip to the gateway, rate limited because it leaves the building.
            Route::post('/{provider}/test', [PlatformPaymentSettingsController::class, 'test'])
                ->middleware('throttle:10,1')->name('test');
        });

        /*
         * PROVCFG-001 — the ad and commerce providers, configured by the platform operator.
         *
         * Unlike the payment gateways above, these ARE written here. The difference is what a
         * compromise costs: a payment key redirects money, while a provider client secret lets an
         * attacker impersonate our OAuth app — bad, but recoverable by rotating at the provider, and
         * the alternative (a redeploy to add a customer's platform) makes the product unoperable.
         * Every write is audited by field name, and there is NO endpoint that reads a value back.
         *
         * `test` and `rotate` are throttled because both leave the building or change what leaves it.
         */
        /*
         * META-CANDIDATE-001 — the ONE isolated Candidate Meta app: its credentials (write-only), and
         * its round trip. Declared before `providers/{provider}` only for reading order; the paths do
         * not overlap. `test` leaves the building, so it is throttled like the provider test.
         */
        Route::prefix('/settings/integrations/meta-candidate')->name('meta-candidate.')->group(function (): void {
            Route::get('/', [MetaCandidateAppController::class, 'show'])->name('show');
            Route::put('/', [MetaCandidateAppController::class, 'update'])->name('update');
            Route::delete('/credentials/{key}', [MetaCandidateAppController::class, 'forget'])->name('credentials.forget');
            Route::post('/test', [MetaCandidateAppController::class, 'start'])->middleware('throttle:10,1')->name('test');
            // Prepared, never automatic: both need an explicit `confirm`, both are audited.
            Route::post('/promote', [MetaCandidateAppController::class, 'promote'])->middleware('throttle:5,1')->name('promote');
            Route::post('/rollback', [MetaCandidateAppController::class, 'rollback'])->middleware('throttle:5,1')->name('rollback');
        });

        /*
         * META-SAAS-APP-001 — the THIRD, independent Meta app: credentials (write-only), its own test, and the choice of app for NEW
         * connections. No promote/rollback: it never replaces Live.
         */
        Route::prefix('/settings/integrations/meta-saas')->name('meta-saas.')->group(function (): void {
            Route::get('/', [MetaSaasAppController::class, 'show'])->name('show');
            Route::put('/', [MetaSaasAppController::class, 'update'])->name('update');
            Route::delete('/credentials/{key}', [MetaSaasAppController::class, 'forget'])->name('credentials.forget');
            Route::delete('/', [MetaSaasAppController::class, 'destroy'])->middleware('throttle:5,1')->name('destroy');
            Route::post('/test', [MetaSaasAppController::class, 'start'])->middleware('throttle:10,1')->name('test');
            Route::put('/routing', [MetaSaasAppController::class, 'routing'])->middleware('throttle:10,1')->name('routing');
            Route::put('/review', [MetaSaasAppController::class, 'confirmReview'])->middleware('throttle:10,1')->name('review.confirm');
            Route::delete('/review', [MetaSaasAppController::class, 'withdrawReview'])->middleware('throttle:10,1')->name('review.withdraw');
            Route::post('/test-workspace', [MetaSaasAppController::class, 'createTestWorkspace'])->middleware('throttle:5,1')->name('test-workspace.create');
            Route::delete('/test-workspace', [MetaSaasAppController::class, 'closeTestWorkspace'])->middleware('throttle:10,1')->name('test-workspace.close');
            Route::put('/test-workspace', [MetaSaasAppController::class, 'reopenTestWorkspace'])->middleware('throttle:10,1')->name('test-workspace.reopen');
            Route::post('/test-workspace/login', [MetaSaasAppController::class, 'handOverTestWorkspace'])->middleware('throttle:5,1')->name('test-workspace.login');
        });

        Route::prefix('/settings/integrations/providers')->name('providers.')->group(function (): void {
            Route::get('/', [PlatformProviderSettingsController::class, 'index'])->name('index');
            Route::get('/{provider}', [PlatformProviderSettingsController::class, 'show'])->name('show');
            Route::put('/{provider}', [PlatformProviderSettingsController::class, 'update'])->name('update');
            Route::post('/{provider}/test', [PlatformProviderSettingsController::class, 'test'])
                ->middleware('throttle:10,1')->name('test');
            Route::post('/{provider}/rotate', [PlatformProviderSettingsController::class, 'rotate'])
                ->middleware('throttle:10,1')->name('rotate');
            Route::patch('/{provider}/status', [PlatformProviderSettingsController::class, 'status'])->name('status');
            Route::delete('/{provider}/credentials/{key}', [PlatformProviderSettingsController::class, 'forget'])
                ->name('credentials.forget');
        });

        /*
         * FX-FEED-001 — where exchange rates come from.
         *
         * On the platform console rather than in a tenant's settings, because one USD→SAR quote
         * converts every tenant's spend on the same day: a tenant able to set it could move their own
         * reported ROAS by editing a number.
         *
         * The POST is the hand-entry path, and it is a real one — a treasury desk publishes rates on
         * paper long before anybody buys an API. It is throttled because it writes a figure that
         * every conversion afterwards depends on, and audited because that figure must stay
         * attributable to a person.
         */
        Route::get('/fx/rates', [PlatformCurrencyRateController::class, 'index'])->name('fx.rates.index');
        Route::post('/fx/rates', [PlatformCurrencyRateController::class, 'store'])
            ->middleware('throttle:30,1')->name('fx.rates.store');
        // FX-ENGINE-001 — history, preview, recompute (bounded, dry run first), display currency and the free auto source.
        Route::get('/fx/rates/history', [PlatformCurrencyRateController::class, 'history'])->name('fx.rates.history');
        Route::post('/fx/preview', [PlatformCurrencyRateController::class, 'preview'])->middleware('throttle:120,1')->name('fx.preview');
        Route::post('/fx/recompute', [PlatformCurrencyRateController::class, 'recompute'])->middleware('throttle:10,1')->name('fx.recompute');
        Route::put('/fx/policy', [PlatformCurrencyRateController::class, 'policy'])->middleware('throttle:30,1')->name('fx.policy');
        Route::put('/fx/workspaces/{tenant}/display-currency', [PlatformCurrencyRateController::class, 'workspaceDisplay'])
            ->whereUuid('tenant')->middleware('throttle:60,1')->name('fx.workspace-display');

        // ADMIN-003 — read surfaces. The permission catalogue is code (PermissionSeeder), the
        // integration view counts what tenants have connected, and the status check is the SAME one
        // `/dev/status` runs rather than a second implementation.
        Route::get('/permissions', [PlatformAccessController::class, 'permissions'])->name('permissions.index');
        Route::get('/integrations', [PlatformAccessController::class, 'integrations'])->name('integrations.index');
        // ADMIN-PORTAL-NOTES-001 — the approved notes, read-only (they change in code, by the Owner).
        Route::get('/disclaimers', [PlatformAccessController::class, 'disclaimers'])->name('disclaimers.index');
        // META-DIAGNOSIS-001 — each Meta connection from what the sync recorded. Reads only; calls nothing.
        Route::get('/integrations/meta/diagnosis', MetaDiagnosisController::class)->name('integrations.meta.diagnosis');
        Route::get('/status', [DevStatusController::class, 'platform'])->name('status');

        /*
         * LEGAL-001 — who operates this platform, as printed on the public policies.
         *
         * Here rather than in a tenant's settings because there is one operator and one privacy
         * policy: a tenant administrator able to change the named data controller would be a
         * considerable problem. Unknown facts stay unset — nothing on this screen is defaulted to a
         * plausible-looking company, because a default here ends up on a published policy.
         */
        /*
         * LEGAL-002 — the operator's three queues.
         *
         * Separate endpoints rather than one merged inbox: an enquiry is sales, a ticket is support,
         * and a data request is a legal obligation with a deadline. One list sorted by date buries
         * the one with the deadline under the two without.
         */
        /*
         * REVIEW-001 — what each platform demands before it approves this application.
         *
         * One checklist per provider, never a shared one: Google approves the consent screen and the
         * developer token on separate tracks, Meta wants business verification, TikTok whitelists
         * advertiser ids in sandbox, Snapchat hangs accounts off an organisation, LinkedIn grants
         * products individually, X gates on a paid tier, and Salla and Zid each need a partner app.
         * A generic list would be wrong in both directions at once.
         */
        // INTEG-WEBHOOK-ENGINE-001 — the webhook inbox: every delivery with its verdict and state, and a replay for a failed one.
        Route::get('/webhook-events', [PlatformWebhookEventController::class, 'index'])->name('webhook-events.index');
        Route::post('/webhook-events/{event}/replay', [PlatformWebhookEventController::class, 'replay'])
            ->middleware('throttle:30,1')->name('webhook-events.replay');

        Route::get('/integrations/review', [ReviewChecklistController::class, 'index'])->name('integrations.review.index');
        Route::get('/integrations/review/{provider}', [ReviewChecklistController::class, 'show'])->name('integrations.review.show');
        Route::patch('/integrations/review/{provider}/{requirement}', [ReviewChecklistController::class, 'update'])
            ->name('integrations.review.update');

        // PLATFORM-INBOX-ATTENTION-001 — the console screen for the three queues: counters, opening a row marks it
        // read, and a reply goes by email to the address on the record (never one typed here), rate limited twice.
        Route::get('/inbox/summary', [LegalInboxController::class, 'summary'])->name('inbox.summary');
        Route::get('/legal/contact-messages/{message}', [LegalInboxController::class, 'showContactMessage'])->whereUuid('message')->name('legal.contact.show');
        Route::post('/legal/contact-messages/{message}/reply', [LegalInboxController::class, 'replyContactMessage'])
            ->whereUuid('message')->middleware('throttle:20,1')->name('legal.contact.reply');
        Route::get('/legal/support-tickets/{ticket}', [LegalInboxController::class, 'showSupportTicket'])->whereUuid('ticket')->name('legal.tickets.show');
        Route::post('/legal/support-tickets/{ticket}/reply', [LegalInboxController::class, 'replySupportTicket'])
            ->whereUuid('ticket')->middleware('throttle:20,1')->name('legal.tickets.reply');
        Route::get('/legal/data-requests/{dataRequest}', [LegalInboxController::class, 'showDataRequest'])->whereUuid('dataRequest')->name('legal.data-requests.show');

        Route::get('/legal/contact-messages', [LegalInboxController::class, 'contactMessages'])->name('legal.contact.index');
        Route::patch('/legal/contact-messages/{message}', [LegalInboxController::class, 'updateContactMessage'])->name('legal.contact.update');
        Route::get('/legal/support-tickets', [LegalInboxController::class, 'supportTickets'])->name('legal.tickets.index');
        Route::patch('/legal/support-tickets/{ticket}', [LegalInboxController::class, 'updateSupportTicket'])->name('legal.tickets.update');
        Route::get('/legal/data-requests', [LegalInboxController::class, 'dataRequests'])->name('legal.data-requests.index');
        Route::patch('/legal/data-requests/{dataRequest}', [LegalInboxController::class, 'updateDataRequest'])->name('legal.data-requests.update');

        Route::get('/settings/platform', [PlatformSettingsController::class, 'show'])->name('settings.platform.show');
        Route::put('/settings/platform', [PlatformSettingsController::class, 'update'])->name('settings.platform.update');

        /*
         * PAGES-001 — the marketing homepage and the three public portals.
         *
         * These lived under `settings` with the tenant middleware, which put them out of reach of the
         * `/admin` console that renders them — the operator holds no membership, so the tab could only
         * ever show a load error — and in reach of every tenant administrator, who could rewrite the
         * platform's own front page. There is one homepage; it has one owner.
         *
         * A draft is never live: `publish` is the only action that changes what a visitor sees.
         */
        Route::get('/settings/public-pages', [PublicPageSettingsController::class, 'index'])->name('public-pages.index');
        Route::match(['put', 'patch'], '/settings/public-pages/{page}', [PublicPageSettingsController::class, 'update'])->name('public-pages.update');
        Route::post('/settings/public-pages/{page}/publish', [PublicPageSettingsController::class, 'publish'])->name('public-pages.publish');
        Route::post('/settings/public-pages/{page}/revert', [PublicPageSettingsController::class, 'revert'])->name('public-pages.revert');

        /*
         * PROD-001 — is the deployment actually working, in the terms an operator acts on.
         *
         * Separate from `/status` above, which is the developer's snapshot (git branch, last
         * migration, the requirement board). This one answers only «are the background processes
         * alive, is anything queued, has anything failed» — the questions that decide whether to page
         * somebody — and is shaped to be scraped by a monitor rather than read by a person.
         *
         * Behind `platform` like everything else on this file: it names queue depths and failure
         * counts across every tenant, which is the platform operator's business and nobody else's.
         */
        Route::get('/operational-status', OperationalStatusController::class)->name('operational-status');

        // PORTAL-AUTH-001: the identities the backfill refused to guess at, and the safe way to
        // settle each one. No bulk resolve — see the controller for why.
        Route::get('/portal-conflicts', [PortalConflictController::class, 'index'])->name('portal-conflicts.index');
        Route::patch('/portal-conflicts/{conflict}', [PortalConflictController::class, 'resolve'])
            ->name('portal-conflicts.resolve');
        // Evidence only. There is deliberately no endpoint that performs the cutover.
        Route::get('/cutover-readiness', [PortalConflictController::class, 'readiness'])->name('cutover.readiness');

        Route::get('/audit', [PlatformTenantController::class, 'audit'])->name('audit.index');
    });
