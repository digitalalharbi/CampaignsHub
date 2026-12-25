<?php

declare(strict_types=1);

namespace App\Providers;

use App\Domains\Access\Support\MemberOverrideMemo;
use App\Domains\Accounts\Services\AccountGrants;
use App\Domains\Accounts\Services\RegistrationVerificationSettings;
use App\Domains\Agency\Support\DashboardFreshness;
use App\Domains\Audit\Listeners\RecordAuthAudit;
use App\Domains\Bootstrap\Support\WorkspaceCacheInvalidator;
use App\Domains\Campaigns\Services\CreativeResultAvailability;
use App\Domains\Campaigns\Support\CreativeDemoPolicy;
use App\Domains\Campaigns\Support\PresentationAudience;
use App\Domains\Campaigns\Support\RefusedCreativeAccess;
use App\Domains\CRM\Access\LeadVisibility;
use App\Domains\CRM\Models\Company;
use App\Domains\CRM\Models\Lead;
use App\Domains\CRM\Models\Opportunity;
use App\Domains\Identity\Services\NewSignInAlert;
use App\Domains\Identity\Support\UserSessions;
use App\Domains\Identity\Support\WorkspaceIdleTimeout;
use App\Domains\Integrations\Configuration\ProviderConfigurationService;
use App\Domains\Integrations\MetaCandidate\MetaCandidateCredentials;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Registry\AdvertisingConnectorRegistry;
use App\Domains\Integrations\Services\SharedAccountIndex;
use App\Domains\Integrations\Support\ProviderRateBudget;
use App\Domains\Metrics\Contracts\CurrencyRateSource;
use App\Domains\Metrics\Fx\FxMonitor;
use App\Domains\Metrics\Fx\FxPolicy;
use App\Domains\Metrics\Rates\CurrencyRateFeed;
use App\Domains\Metrics\Rates\EcbReferenceRates;
use App\Domains\Metrics\Services\PeriodReachReader;
use App\Domains\Notifications\Push\MinishlinkTransport;
use App\Domains\Notifications\Push\PushDispatcher;
use App\Domains\Notifications\Push\PushTransport;
use App\Domains\Notifications\Support\PlainText;
use App\Domains\Ops\Listeners\RecordScheduledRun;
use App\Domains\Ops\Performance\PerformanceRecorder;
use App\Domains\Ops\Services\ScheduledRunRows;
use App\Domains\Platform\Alerts\MoyasarSettlementSource;
use App\Domains\Platform\Alerts\SettlementSource;
use App\Domains\Platform\Alerts\UnavailableSettlementSource;
use App\Domains\Projects\Access\ProjectAbilities;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Lifecycle\ProjectLifecycle;
use App\Domains\Projects\Lifecycle\ProjectStateMachine;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Sections\ReportSectionRegistry;
use App\Domains\Reports\Services\LiveReportCache;
use App\Domains\Reports\Services\LiveReportWarmer;
use App\Domains\Reports\Support\ReportReadMemo;
use App\Domains\Subscriptions\Models\Subscription;
use App\Domains\Subscriptions\Models\SubscriptionPayment;
use App\Domains\Subscriptions\Observers\SubscriptionAuditObserver;
use App\Domains\Subscriptions\Observers\SubscriptionPaymentAuditObserver;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Domains\Tenancy\Context\TenantContext;
use App\Support\Database\PostgresConnectionWithInlineValues;
use App\Support\PhoneNumber;
use Illuminate\Auth\Events\Login;
use Illuminate\Auth\Events\Logout;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Console\Events\ScheduledTaskFailed;
use Illuminate\Console\Events\ScheduledTaskFinished;
use Illuminate\Console\Events\ScheduledTaskSkipped;
use Illuminate\Console\Events\ScheduledTaskStarting;
use Illuminate\Database\Connection;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Http\Request;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Throwable;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // DB-STATEMENT-COST-001 — same behaviour as the framework's connection unless the switch is on.
        Connection::resolverFor('pgsql', static fn ($pdo, $database, $prefix, $config) => new PostgresConnectionWithInlineValues($pdo, $database, $prefix, $config));

        // PROJECT-LIFECYCLE-001 — the one lifecycle contract (docs/rules/project-lifecycle.md).
        $this->app->bind(ProjectLifecycle::class, ProjectStateMachine::class);

        /*
         * One demo-policy answer per REQUEST — CONTENT-SPEND-ALWAYS-001.
         *
         * The policy memoises «does this scope hold live rows» so every creative read does not ask
         * again. That memo was `static` first, and a static cache answers one request from a fact
         * established in another — wrong on a long-running server, and it broke the N+1 guards by
         * letting whichever scenario ran first pay for a check the second then read for free.
         */
        $this->app->scoped(CreativeDemoPolicy::class);
        /*
         * PLATFORM-PAYMENT-ALERTS-SETTLEMENT-001 — Moyasar's Settlement API, read with the stored gateway secret key
         * (Owner decision 2026-11-13). `none` switches the check off; without a key the source reports itself blocked.
         */
        $this->app->bind(SettlementSource::class, fn ($app) => config('platform_alerts.settlement_source') === 'moyasar'
            ? $app->make(MoyasarSettlementSource::class)
            : new UnavailableSettlementSource);
        // PERF-RECOVERY-001 — whole-history availability is asked once per account per request.
        $this->app->scoped(CreativeResultAvailability::class);
        // PERF-RECOVERY-001 — the query count belongs to one request or one job.
        $this->app->scoped(PerformanceRecorder::class);
        // CAMPAIGN-INTELLIGENCE-HUB — the reach reader memoises per (account, window) for one request.
        $this->app->scoped(PeriodReachReader::class);
        // PERF-RECOVERY-001 — a read repeated inside one report build is answered once; discarded when the build ends.
        $this->app->scoped(ReportReadMemo::class);
        // SHARED-ACCOUNT-FRESHNESS-001 — which accounts each project reads as shared, once per request; forgotten on every binding write.
        $this->app->scoped(SharedAccountIndex::class);
        // ACCESS-CENTER-001 — member override rows, once per request; forgotten on every write.
        $this->app->scoped(MemberOverrideMemo::class);
        // NOTIF-PUSH-001 — the push service seam, and one dispatcher per request or job (it remembers whether any device exists).
        $this->app->bind(PushTransport::class, MinishlinkTransport::class);
        $this->app->scoped(PushDispatcher::class);
        $this->app->scoped(PresentationAudience::class);
        // INTEG-SYNC-ENGINE-001 — what the last request on a connection came to belongs to one job.
        $this->app->scoped(ProviderRateBudget::class);
        $this->app->scoped(RefusedCreativeAccess::class);

        /*
         * AUTOMATION-FIRST-OPERATIONS-001 — one counter per process, or the count never arrives.
         *
         * A command reports what it touched and `RecordScheduledRun` reads it when the run closes.
         * Resolved fresh each time, those are two different objects: the command fills one and the
         * listener reads an empty one, and the ledger records null for a run that reported seven.
         * Found by the test that asserts the count survives the trip, which is the only place this
         * is visible — everything still «works», it just quietly forgets.
         */
        $this->app->singleton(ScheduledRunRows::class);
        /*
         * REPORT-SECTION-MODEL-001 — one registry per process, so a predicate another domain registers
         * is the one every surface's resolver consults.
         */
        $this->app->singleton(ReportSectionRegistry::class);
        // Shared per-request tenant context — the authority on "current tenant".
        /*
         * Scope contexts are SCOPED, not singletons: every service inside one request shares the
         * same instance, and the container drops it when the request ends (Octane forgets scoped
         * instances between requests; ResolveMembership::terminate() does the same everywhere else).
         *
         * A singleton would outlive the request that populated it, so the next request handled by
         * the same process could inherit a tenant nobody granted it.
         */
        /*
         * TEAM-PROJECT-RBAC-001 — `scoped`, for the same reason and with the same danger.
         *
         * The memo inside it is keyed by (reader, project) and must not outlive the request that
         * filled it: a singleton would answer the next request from the previous reader's
         * permissions. Scoped gives one instance per request, which is what turns a per-row lookup
         * into a per-request one and nothing more.
         */
        $this->app->scoped(ProjectAbilities::class);
        $this->app->scoped(LeadVisibility::class);
        $this->app->scoped(TenantContext::class);
        $this->app->scoped(MembershipContext::class);

        // Shared per-request project context — the authority on "current project".
        $this->app->singleton(ProjectContext::class);

        /*
         * Administrative grants, memoised for the length of ONE request (GRANT-001).
         *
         * `AccountEntitlements` asks it a question per menu item, so a fresh instance per resolution
         * would read the same rows a dozen times to render one rail. Scoped rather than singleton for
         * the reason above: a permission cache that outlived its request would answer the next one
         * with the previous tenant's exceptions.
         */
        $this->app->scoped(AccountGrants::class);

        /*
         * The platform operator's provider configuration (PROVCFG-001).
         *
         * Scoped rather than singleton for the same reason as the contexts above — it memoises rows
         * from `provider_configurations`, and a singleton would keep answering with the keys that were
         * in place before an operator rotated one, for the life of the worker process.
         */
        $this->app->scoped(ProviderConfigurationService::class);
        // META-CANDIDATE-001 — the Candidate app's store memoises its row the same way.
        $this->app->scoped(MetaCandidateCredentials::class);

        // Advertising connector registry; Sandbox is excluded in production.
        $this->app->singleton(
            AdvertisingConnectorRegistry::class,
            fn () => new AdvertisingConnectorRegistry(
                includeSandbox: ! $this->app->environment('production'),
            ),
        );

        /*
         * FX-FEED-001 — the published rate source, if this deployment has chosen one.
         *
         * Resolved from `config('fx.rates.driver')` and NULL by default, because no publisher is
         * chosen in this repository: which source a deployment trusts is a commercial decision, and
         * a default here would make it silently on the operator's behalf. A class that is named but
         * cannot be resolved binds as null too — a misconfigured driver must read as «the feed is not
         * usable», which is what the /admin surface says, rather than crash every request that
         * touches money.
         */
        $this->app->scoped(CurrencyRateFeed::class, function (): CurrencyRateFeed {
            $driver = config('fx.rates.driver');
            $source = null;

            if (is_string($driver) && $driver !== '' && class_exists($driver)) {
                $resolved = $this->app->make($driver);
                $source = $resolved instanceof CurrencyRateSource ? $resolved : null;
            }

            // FX-ENGINE-001 — the FREE daily ECB reference rates, switched on by the platform admin from the rates page
            // (default OFF). Public, no key, no account; each rate is recorded under the source name `ecb_reference`.
            if ($source === null && $this->app->make(FxPolicy::class)->autoSourceEnabled()) {
                $source = $this->app->make(EcbReferenceRates::class);
            }

            return new CurrencyRateFeed($source);
        });
    }

    public function boot(): void
    {
        // DASH-FRESH-AFTER-EDIT-001 — an edit to a budget, spend limit, follow-up or alert refreshes the held Home board.
        DashboardFreshness::watch();

        /*
         * FX-ENGINE-001 — an ad account linked (or re-read) in a currency with no exchange rate alerts the platform admin in
         * the app at once, not at the next daily sweep. One rate lookup; never allowed to break a sync.
         */
        ExternalAccount::saved(static function (ExternalAccount $account): void {
            if (! config('fx.alert_on_link', true) || (! $account->wasChanged('currency') && ! $account->wasRecentlyCreated)) {
                return;
            }
            if ($account->account_type !== 'ad_account' || ! is_string($account->currency) || $account->currency === '') {
                return;
            }
            $currency = $account->currency;
            $provider = (string) $account->provider;
            $tenant = (string) $account->tenant_id;
            // After the sync's own transaction commits, so an alert write can never touch the figures being stored.
            DB::afterCommit(static function () use ($currency, $provider, $tenant): void {
                try {
                    app(FxMonitor::class)->accountLinked($currency, $provider, $tenant);
                } catch (Throwable $e) {
                    report($e);
                }
            });
        });

        // PERF-BOOTSTRAP-001 — a write to a table the workspace read cache is derived from abandons its entries (every write path).
        WorkspaceCacheInvalidator::listen();

        // PERF-RECOVERY-001 — every query counted, the slow ones filed by their placeholdered SQL.
        DB::listen(static function (QueryExecuted $query): void {
            app(PerformanceRecorder::class)->noteQuery($query->sql, (float) $query->time, app()->runningInConsole() ? 'job' : 'http');
        });

        // Stable, short morph aliases stored in polymorphic columns (non-enforcing, so framework
        // morphs like Sanctum's tokenable keep working).
        Relation::morphMap([
            'lead' => Lead::class,
            'opportunity' => Opportunity::class,
            'company' => Company::class,
        ]);

        /*
         * SECURITY CLUSTER 5 — a long-lived queue worker starts every job with NO current project.
         *
         * ProjectContext is a singleton (it must outlive a request's middleware chain), so unlike the scoped TenantContext the worker's
         * between-jobs flush never reaches it: a job that set a project and died before its own forget() handed that project to the next
         * job, whose creating hook then stamped its rows with a project that was never theirs. Cleared before each real queue job; the
         * `sync` connection runs inside its caller's request, which owns its context.
         */
        Event::listen(JobProcessing::class, static function (JobProcessing $event): void {
            if ($event->connectionName !== 'sync') {
                app(ProjectContext::class)->forget();
            }
        });

        // Audit authentication lifecycle events.
        /*
         * AUTOMATION-FIRST-OPERATIONS-001 — one subscriber records every scheduled command's run.
         *
         * Registered here rather than in thirteen commands so a command added later is observed
         * without anybody editing it, and — the part that matters — so a command that THROWS is still
         * recorded, which a write at the end of its own handler could never manage.
         */
        // EMAIL-PLAINTEXT-001 — every HTML message also leaves with a text/plain alternative.
        Event::listen(MessageSending::class, static function (MessageSending $event): void {
            $message = $event->message;
            $html = $message->getHtmlBody();
            if (is_string($html) && $html !== '' && ($message->getTextBody() === null || $message->getTextBody() === '')) {
                $message->text(PlainText::fromHtml($html));
            }
        });
        // SUPERADMIN-ACCESS-001 — every session records when it signed in, so «sign out everywhere» can refuse the older ones.
        Event::listen(Login::class, static function (Login $event): void {
            if (request()->hasSession()) {
                UserSessions::stamp(request()->session());
            }
        });
        Event::listen(ScheduledTaskStarting::class, [RecordScheduledRun::class, 'starting']);
        Event::listen(ScheduledTaskFinished::class, [RecordScheduledRun::class, 'finished']);
        Event::listen(ScheduledTaskFailed::class, [RecordScheduledRun::class, 'failed']);
        Event::listen(ScheduledTaskSkipped::class, [RecordScheduledRun::class, 'skipped']);

        Event::listen(Login::class, [RecordAuthAudit::class, 'handleLogin']);
        // EMAIL-GAPS — recognises a new device. Queues its mail and swallows its own failures: see the class.
        Event::listen(Login::class, [NewSignInAlert::class, 'handle']);
        // SECURITY-POLICY-ENFORCED-001 — a sign-in starts the workspace's idle clock again.
        Event::listen(Login::class, [WorkspaceIdleTimeout::class, 'started']);
        Event::listen(Logout::class, [RecordAuthAudit::class, 'handleLogout']);

        /*
         * OPS-002 — money and entitlement changes are audited at the MODEL, not at the call site.
         *
         * The subscription lifecycle mutates from about ten places, most of them unattended on a
         * schedule, and payments are written by webhook handlers and adapters. An audit line per call
         * site is one someone eventually forgets to add; an observer cannot be forgotten. See
         * `SubscriptionAuditObserver` for which columns are considered material and why.
         */
        Subscription::observe(SubscriptionAuditObserver::class);
        SubscriptionPayment::observe(SubscriptionPaymentAuditObserver::class);

        /*
         * REPORT-LINK-WARM-AHEAD-001 — a live link is built before its first reader opens it: its page's opening question is
         * queued the moment the link is made (after the transaction that made it), on the `live-refresh` queue, off the request.
         * Nothing here when the live cache is off.
         */
        ReportShare::created(static function (ReportShare $share): void {
            if (! LiveReportCache::enabled() || ! $share->isLive()) {
                return;
            }
            DB::afterCommit(static fn () => app(LiveReportWarmer::class)->warmOpening($share));
        });

        /*
         * Login rate limiter. Production stays strict (6/min/IP, env-overridable).
         *
         * Off-production the allowance is far larger, because the acceptance suite signs in six
         * seeded roles at the start of EVERY run and those runs come back to back — a spot-check on
         * one browser, then the full three-browser gate, is easily sixty logins inside a rolling
         * minute from a single address. At 60 the sixty-first came back 429, the storage-state setup
         * failed, and the whole gate reported `419 did not run` — a rate limit wearing the costume of
         * a broken sign-in page.
         *
         * `otp-check` already carries an allowance of this shape for the same reason. The production
         * control is untouched.
         */
        /*
         * FORMS-HUB-001 — a public lead form, per FORM and address.
         *
         * Keyed by the form as well as the address so one noisy page cannot spend another's allowance, and
         * generous enough for an office behind one address filling the same form (a campaign landing page
         * is exactly where that happens). Off-production the allowance is large for the same reason
         * `auth-login`'s is: the acceptance suite submits back to back from one address.
         */
        /*
         * EMAIL-TEST-SEND-001 — named, because an unnamed `throttle:3,1` shares its counter with every
         * other route written the same way. Strict in every environment: it can only ever be a person
         * reviewing templates, and it spends the provider's sending reputation.
         */
        RateLimiter::for('mail-test-send', static function (Request $request): array {
            $who = (string) $request->user()?->getAuthIdentifier();

            return [Limit::perMinute(3)->by('m:'.$who), Limit::perDay(20)->by('d:'.$who)];
        });

        RateLimiter::for('public-form', function (Request $request): Limit {
            $perMinute = $this->app->environment('production') ? 40 : 600;

            return Limit::perMinute($perMinute)->by((string) $request->ip().'|'.(string) $request->route('slug'));
        });

        RateLimiter::for('auth-login', function (Request $request): Limit {
            $perMinute = $this->app->environment('production')
                ? (int) config('auth.login_throttle', 6)
                : (int) config('auth.login_throttle_local', 600);

            return Limit::perMinute($perMinute)->by((string) $request->ip());
        });

        /*
         * Registration — the last public endpoint still throttled inline (APP-100).
         *
         * `/register` carried a literal `throttle:6,1` while every other public route here had been
         * given an environment-aware limiter. Six a minute is the right production number and stays
         * exactly that; what it could not survive is the acceptance suite, which opens two accounts
         * per browser project from one address and runs three projects back to back. The seventh
         * registration in a rolling minute came back 429, the form stayed on `/register`, and the
         * failure looked like a broken form rather than a rate limit — it appeared on whichever
         * browser happened to run seventh, which is why it read as a Firefox problem.
         *
         * Raising the production limit or retrying the test would both have been wrong: the first
         * weakens a real control, the second hides it.
         */
        RateLimiter::for('registration', function (Request $request): array {
            $production = $this->app->environment('production');
            $perMinute = $production ? (int) config('accounts.registration_throttle', 6) : 60;

            $limits = [Limit::perMinute($perMinute)->by((string) $request->ip())];

            // SIGNUP-VERIFY-POLICY-001 — with the email gate off an application costs nothing to open, so one address
            // also gets an hourly ceiling. It does not exist while the gate is on.
            if (! app(RegistrationVerificationSettings::class)->emailEnabled()) {
                $limits[] = Limit::perHour($production
                    ? (int) config('accounts.unverified_registration_per_hour', 20)
                    : (int) config('accounts.unverified_registration_per_hour_local', 1000)
                )->by('registration-unverified:'.$request->ip());
            }

            return $limits;
        });

        /*
         * Re-issuing a verification challenge — SIGNUP-THROTTLE-001.
         *
         * `/{registration}/resend` carried a literal `throttle:6,1`, and a literal throttle is keyed
         * by the authenticated user or, failing that, by the IP. Every caller of this endpoint is a
         * guest by definition — an applicant has no account yet — so the allowance was six resends a
         * minute SHARED BY EVERYONE BEHIND ONE ADDRESS. An office, a campus, a hotel or any carrier
         * doing CGNAT is one address, and the second colleague to sign up was refused a code they had
         * asked for once.
         *
         * The risk this control exists for belongs to the APPLICATION — do not spam this applicant's
         * phone, do not burn SMS credit on them — and the key never mentioned it. So it is keyed by
         * the application now, and in production the per-applicant number is STRICTER than the six it
         * replaces, because one applicant has no legitimate reason to need more. The address keeps a
         * ceiling of its own so opening applications in a loop is not a way around the first limit.
         *
         * Same defect, same shape, as APP-100 on `/register` above — whose comment calls that «the
         * last public endpoint still throttled inline». It was not; this one is.
         *
         * @return list<Limit>
         */
        RateLimiter::for('registration-resend', function (Request $request): array {
            $production = $this->app->environment('production');

            $perApplication = $production
                ? (int) config('accounts.resend_throttle_per_application', 3)
                : (int) config('accounts.resend_throttle_per_application_local', 60);
            $perAddress = $production
                ? (int) config('accounts.resend_throttle_per_address', 12)
                : (int) config('accounts.resend_throttle_per_address_local', 600);

            // The RAW route value: this runs after model binding, and a model is not a cache key.
            $application = (string) ($request->route()?->originalParameter('registration') ?? 'unknown');

            return [
                Limit::perMinute($perApplication)->by('registration-resend:application:'.$application),
                Limit::perMinute($perAddress)->by('registration-resend:address:'.$request->ip()),
            ];
        });

        /*
         * Data-subject requests — LEGAL-THROTTLE-001, the same defect on the flow it matters most on.
         *
         * `/data-deletion` and `/data-requests` each carried a literal `throttle:5,1`,
         * keyed by IP for the same reason as above: these endpoints exist FOR people with no account.
         * `/data-deletion` is the URL this platform hands to Meta, TikTok, Snapchat and Google as its
         * deletion contact — it is opened by a reviewer, and it is the one right that has to work
         * when the customer has already lost access to everything else. Five a minute per address
         * refused an agency filing for several clients, a household, and two reviewers at one desk.
         *
         * Keyed by the SUBJECT of the request, with the address kept as an abuse ceiling so a loop
         * over invented addresses cannot use this as a mailer.
         *
         * @return list<Limit>
         */
        RateLimiter::for('data-subject-request', function (Request $request): array {
            $production = $this->app->environment('production');

            $perSubject = $production
                ? (int) config('security.data_request_throttle_per_subject', 3)
                : (int) config('security.data_request_throttle_per_subject_local', 60);
            $perAddress = $production
                ? (int) config('security.data_request_throttle_per_address', 12)
                : (int) config('security.data_request_throttle_per_address_local', 600);

            $subject = mb_strtolower(trim((string) $request->input('email', '')));

            return [
                Limit::perMinute($perSubject)->by('data-subject-request:subject:'.$subject),
                Limit::perMinute($perAddress)->by('data-subject-request:address:'.$request->ip()),
            ];
        });

        /*
         * The public price list and the public service catalogue.
         *
         * PRODUCTION IS UNCHANGED at 60/min/IP — this is not a loosening of a control. It is the same
         * environment split `auth-login`, `registration`, `requests-intake` and `otp-check` already
         * carry, and for the identical reason: the acceptance suite drives the marketing page from ONE
         * address, so a per-IP budget meant for the open internet ends up measuring the suite instead
         * of the product.
         *
         * It presented as a defect somewhere else entirely. Adding thirty homepage loads
         * (`mobile-first-screen.spec.ts`) pushed the window over 60, and the spec that runs next
         * alphabetically — `platform-control` — read the 429 as `body.data.plans` on null and failed
         * with «Cannot read properties of null». Nothing was wrong with the plan catalogue; the
         * request had simply been refused.
         *
         * These two endpoints are read-only public reads. They send nothing, charge nothing and cost
         * no credit, which is why the off-production allowance can be generous without weakening
         * anything that matters.
         */
        RateLimiter::for('public-catalogue', function (Request $request): Limit {
            $perMinute = $this->app->environment('production')
                ? (int) config('subscriptions.public_catalogue_throttle', 60)
                : 1200;

            return Limit::perMinute($perMinute)->by((string) $request->ip());
        });

        // Public request intake — strict in production, relaxed for local/CI so repeated E2E runs don't 429.
        RateLimiter::for('requests-intake', function (Request $request): Limit {
            $perMinute = $this->app->environment('production')
                ? (int) config('requests.intake_throttle_per_minute', 6)
                : 120;

            return Limit::perMinute($perMinute)->by((string) $request->ip());
        });

        // OTP / contact-verification requests: strict in production (per destination + IP), relaxed locally.
        RateLimiter::for('otp-request', function (Request $request): array {
            $perMinute = $this->app->environment('production') ? 4 : 60;

            $destination = (string) $request->input('destination', $request->input('phone', ''));
            $normalised = PhoneNumber::normalise($destination) ?? mb_strtolower(trim($destination));

            // SEC-HARDENING-001 — a second bound for one address walking many numbers. Set well above an office's honest day.
            $perDay = (int) (config('security.otp_requests_per_ip_per_day') ?? ($this->app->environment('production') ? 200 : 5000));

            return [
                Limit::perMinute($perMinute)->by(hash('sha256', $normalised).'|'.$request->ip()),
                Limit::perDay($perDay)->by('otp-day|'.$request->ip()),
            ];
        });

        // OTP code checks: keyed by IP. Kept modest in production, but generous off-prod — a shared office/
        // household IP (and the E2E suite) can legitimately verify many codes per minute.
        RateLimiter::for('otp-check', function (Request $request): Limit {
            $perMinute = $this->app->environment('production') ? 30 : 600;

            return Limit::perMinute($perMinute)->by((string) $request->ip());
        });
    }
}
