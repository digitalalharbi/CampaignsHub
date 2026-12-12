<?php

declare(strict_types=1);

namespace App\Domains\Requests\Http\Controllers;

use App\Domains\Agency\Services\RoleDashboardBuilder;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\Billing\Models\Invoice;
use App\Domains\Billing\Models\Payment;
use App\Domains\Billing\Models\Quote;
use App\Domains\Billing\Providers\PaymentProviderRegistry;
use App\Domains\Billing\Services\BillingService;
use App\Domains\Billing\Services\InvoicePdf;
use App\Domains\Branding\BrandingSpec;
use App\Domains\Branding\Models\BrandingAsset;
use App\Domains\Branding\Models\BrandingSetting;
use App\Domains\Branding\Services\BrandingService;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\ClientWorkspaces\Models\ContentApproval;
use App\Domains\ClientWorkspaces\Services\ClientPortalUsers;
use App\Domains\ClientWorkspaces\Services\ContentApprovals;
use App\Domains\ClientWorkspaces\Services\PortalMetricsFilter;
use App\Domains\ClientWorkspaces\Services\PortalOverview;
use App\Domains\ClientWorkspaces\Services\PortalVisibility;
use App\Domains\Drive\Models\DriveFile;
use App\Domains\Drive\Models\DriveLink;
use App\Domains\Identity\Actions\EstablishSession;
use App\Domains\Identity\Support\AccountSuspension;
use App\Domains\Identity\Support\SessionRevocations;
use App\Domains\Messaging\Models\Message;
use App\Domains\Messaging\Models\MessageThread;
use App\Domains\Messaging\Services\MessagingService;
use App\Domains\Metrics\Audience\AudienceCenter;
use App\Domains\Metrics\Http\Controllers\MetricsController;
use App\Domains\Metrics\Services\MetricsAggregator;
use App\Domains\Metrics\Services\ReportingCurrency;
use App\Domains\Notifications\Mail\CredentialMail;
use App\Domains\Notifications\Providers\ProviderRegistry;
use App\Domains\Notifications\Services\TransactionalMailer;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Http\Controllers\PublicReportController;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Requests\Journey\RequestStage;
use App\Domains\Requests\Models\ClientPortalToken;
use App\Domains\Requests\Models\ExternalRequest;
use App\Domains\Requests\Models\RequestComment;
use App\Domains\Requests\Models\RequestEvent;
use App\Domains\Requests\Models\RequestFile;
use App\Domains\Requests\Models\RequestStatus;
use App\Domains\Requests\Services\ClientPortalIdentity;
use App\Domains\Requests\Services\ClientRequestCreator;
use App\Domains\Requests\Services\ClientRequestManagerNotifier;
use App\Domains\Requests\Services\ContactVerificationService;
use App\Domains\Requests\Services\PortalTenantResolver;
use App\Domains\Requests\Services\RequestJourneyService;
use App\Domains\Requests\Services\RequestMailer;
use App\Domains\Requests\Services\RequestUploadAttacher;
use App\Domains\Requests\Support\PortalIdShape;
use App\Domains\Tasks\Models\Task;
use App\Domains\Taxonomy\Models\TaxonomyDefinition;
use App\Domains\Taxonomy\Models\TaxonomyOption;
use App\Domains\Taxonomy\Services\PaidServiceCatalog;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Models\Tenant;
use App\Domains\Tenancy\Scopes\TenantScope;
use App\Domains\Tenancy\Services\PortalResolver;
use App\Models\User;
use App\Support\PhoneNumber;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

/**
 * External Client Portal — a single place for a verified client to see ALL their requests, track status,
 * exchange messages and files, and see the resulting project/campaign after conversion. Auth is a verified
 * contact (OTP) exchanged for an httpOnly-cookie session (never a localStorage token). Every payload is
 * client-safe: internal notes, internal SLA, assignee, tenant ids and audit metadata are never exposed.
 */
final class ClientPortalController
{
    private const RESEND_COOLDOWN = 60;

    /** The ceiling on every list this portal renders — see `capped()`. */
    private const LIST_CAP = 200;

    private const COOKIE = 'client_portal';

    /**
     * Memoised per request, KEYED BY SLUG. `contactScope()` runs many times within one call, so the
     * lookup must not repeat — but keying it by slug matters as much: a bare `??=` would pin the
     * first space resolved and hand it back for every later slug, which is the isolation failing
     * silently in the direction that leaks.
     *
     * @var array<string, string>
     */
    private array $resolvedSpaceIds = [];

    public function __construct(
        private readonly ContactVerificationService $verification,
        private readonly PortalTenantResolver $portal,
        private readonly RequestUploadAttacher $uploads,
        private readonly BillingService $billing,
        private readonly MessagingService $messaging,
        private readonly RequestJourneyService $journey,
        private readonly PaymentProviderRegistry $providers,
        private readonly TenantContext $tenant,
        private readonly MetricsAggregator $metrics,
        private readonly PaidServiceCatalog $paidServices,
        private readonly ClientPortalIdentity $identity,
        private readonly ClientPortalUsers $portalUsers,
        private readonly TransactionalMailer $mailer,
        private readonly ProviderRegistry $notificationProviders,
    ) {}

    /** POST /client/login/start — send an OTP to the client's phone or email (portal login). */
    public function loginStart(Request $request): JsonResponse
    {
        abort_unless((bool) config('requests.verification.portal_code_on_login', false), 404);

        $data = $request->validate([
            'channel' => ['required', Rule::in(['sms', 'whatsapp', 'email'])],
            'destination' => ['required', 'string', 'max:190'],
        ]);
        $destination = $this->normalize($data['channel'], $data['destination']);
        $tenant = $this->portal->resolve($request);
        $ttl = (int) config('requests.verification.code_ttl_minutes', 10);
        $result = $this->verification->start(
            $data['channel'],
            $destination,
            'portal_login',
            $tenant ? (string) $tenant->id : null,
            cooldownSeconds: self::RESEND_COOLDOWN,
            invalidatePrevious: true,
            deliver: $data['channel'] === 'email' ? $this->portalCodeMail($destination, $ttl) : null,
            ownerKey: $this->verificationOwnerKey($request),
        );

        $this->auditPortalLogin($request, 'auth.portal_code.requested', ['channel' => $data['channel'], 'destination' => $destination]);

        return response()->json(['data' => [
            'verification_id' => $result['id'],
            'delivery_status' => $result['delivery_status'],
            'resend_after' => self::RESEND_COOLDOWN,
            'expires_in_minutes' => $ttl,
            'dev_code' => $result['dev_code'],
        ]], 201);
    }

    /**
     * LOGIN-NO-EMAIL-CODE-001 — the email that carries a portal code, sent only to somebody the portal knows.
     *
     * This endpoint minted a code and sent nothing: no `deliver` was ever passed, so a contact's code reached no inbox. An address the
     * portal does not know follows the identical path, row and cooldown included, and answers the state a real send would report, so
     * this neither mails a stranger nor tells them they are one.
     *
     * @return \Closure(string, string): string
     */
    private function portalCodeMail(string $destination, int $ttl): \Closure
    {
        return function (string $code, string $id) use ($destination, $ttl): string {
            if (! $this->isPortalContact($destination)) {
                return $this->notificationProviders->isConfigured('email') ? 'sent' : 'awaiting_credentials';
            }

            $locale = app()->getLocale() === 'en' ? 'en' : 'ar';

            return $this->mailer->send(
                recipient: $destination,
                mail: new CredentialMail(purpose: CredentialMail::SIGN_IN_CODE, lang: $locale, code: $code, expiresInMinutes: $ttl),
                kind: CredentialMail::SIGN_IN_CODE,
                template: 'credential.sign_in_code',
                locale: $locale,
                dedupKey: $id,
            );
        };
    }

    /** Named on a request, or holding a client-portal membership. Asked across tenants on purpose: nothing about the tenant is returned. */
    private function isPortalContact(string $email): bool
    {
        return ExternalRequest::query()->withoutGlobalScopes()->tenantOwned()->whereRaw('lower(contact_email) = ?', [Str::lower($email)])->exists()
            || Membership::query()->withoutGlobalScopes()
                ->where('portal', Portal::ClientPortal->value)
                ->whereIn('user_id', User::query()->whereRaw('lower(email) = ?', [Str::lower($email)])->select('id'))
                ->active()->exists();
    }

    /**
     * The agency a contact's session opens in, proven by the code they just spent.
     *
     * An agency's own portal domain decides. On the shared domain the default portal would open an empty session for a contact of any
     * other agency, and with no default a contact could not sign in at all, so the agency that actually holds their record answers. A
     * contact of several agencies gets their most recent; an address nobody holds gets what the resolver says.
     */
    private function portalTenantFor(Request $request, string $email): ?Tenant
    {
        $resolved = $this->portal->resolve($request);
        if ($resolved !== null && Str::lower((string) $resolved->portal_domain) === Str::lower($request->getHost())) {
            return $resolved;
        }

        $address = Str::lower($email);
        $held = Membership::query()->withoutGlobalScopes()
            ->where('portal', Portal::ClientPortal->value)
            ->whereIn('user_id', User::query()->whereRaw('lower(email) = ?', [$address])->select('id'))
            ->active()->pluck('tenant_id')
            ->merge(ExternalRequest::query()->withoutGlobalScopes()->tenantOwned()->whereRaw('lower(contact_email) = ?', [$address])->latest('created_at')->pluck('tenant_id'))
            ->map(static fn ($id): string => (string) $id)->unique()->values();

        if ($held->isEmpty() || ($resolved !== null && $held->contains((string) $resolved->id))) {
            return $resolved;
        }

        return Tenant::query()->whereKey($held->first())->first();
    }

    /**
     * The security trail: the address and the outcome, never the code and never its hash.
     *
     * @param  array<string, mixed>  $after
     */
    private function auditPortalLogin(Request $request, string $action, array $after, ?User $user = null): void
    {
        AuditLog::create([
            'tenant_id' => null,
            'user_id' => $user?->id,
            'action' => $action,
            'entity_type' => User::class,
            'entity_id' => $user?->id === null ? null : (string) $user->id,
            'after' => $after,
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 500),
        ]);
    }

    /** POST /client/login/verify — verify the OTP and open a portal session (httpOnly cookie). */
    public function loginVerify(Request $request): JsonResponse
    {
        abort_unless((bool) config('requests.verification.portal_code_on_login', false), 404);

        $data = $request->validate([
            'verification_id' => ['required', 'string'],
            'code' => ['required', 'string', 'size:6'],
            'redirect' => ['sometimes', 'nullable', 'string', 'max:2048'],
        ]);
        $v = $this->verification->verify(
            $data['verification_id'],
            $data['code'],
            $this->verificationOwnerKey($request),
        );
        abort_unless($v->purpose === 'portal_login', 422);

        // Spent before it can buy a second session: `verify()` leaves a challenge usable, which is wrong for a credential.
        if ($v->consumed_at !== null) {
            $this->auditPortalLogin($request, 'auth.portal_code.replayed', ['destination' => (string) $v->destination]);

            throw ValidationException::withMessages(['code' => [__('auth.failed')]]);
        }
        $v->forceFill(['consumed_at' => Carbon::now()])->save();

        // The same rule the password path applies: a second credential with a laxer opinion about suspension is a way around it.
        $account = $v->channel === 'email' ? User::query()->whereRaw('lower(email) = ?', [Str::lower((string) $v->destination)])->first() : null;

        /*
         * A code sent to an address nobody proved is not proof of the account (SIGNUP-VERIFY-POLICY-001). That address was typed at signup
         * with no check, so its inbox may be a stranger's. The token is refused too, not only the session: `ClientPortalIdentity` resolves
         * a token's address to that account's client-portal membership. Same answer as a wrong code, so this is no oracle.
         */
        if ($account?->emailUnprovenByPolicy() === true) {
            $this->auditPortalLogin($request, 'auth.portal_code.unproven_address', ['destination' => (string) $v->destination], $account);

            throw ValidationException::withMessages(['code' => [__('auth.failed')]]);
        }

        abort_if($account !== null && ($account->disabled_at !== null || (! $account->is_platform_admin && AccountSuspension::everyWorkspaceSuspendedFor($account))), 403, __('auth.unavailable'));

        $tenant = $v->channel === 'email'
            ? $this->portalTenantFor($request, (string) $v->destination)
            : $this->portal->resolve($request);
        abort_if($tenant === null, 404);

        $plain = Str::random(48);
        ClientPortalToken::create([
            'tenant_id' => $tenant->id,
            'token_hash' => hash('sha256', $plain),
            'contact_email' => $v->channel === 'email' ? $v->destination : null,
            'contact_phone' => $v->channel !== 'email' ? $v->destination : null,
            'expires_at' => Carbon::now()->addDays((int) config('requests.verification.portal_session_days', 14)),
        ]);

        // PORTAL-AUTH-001 step 2: the same OTP now also opens the SHARED session, when this contact
        // has a client-portal membership. Both are issued during the cutover — the token keeps
        // pre-existing sessions alive, and the session is what the product is moving to. A contact
        // the backfill could not resolve simply gets the token, and nothing about their day changes.
        $identityEmail = $v->channel === 'email' ? $v->destination : null;
        if ($identityEmail !== null) {
            $user = User::query()->where('email', Str::lower($identityEmail))->first();

            $holdsPortalMembership = $user !== null && Membership::query()
                ->where('user_id', $user->getKey())
                ->where('tenant_id', $tenant->id)
                ->where('portal', Portal::ClientPortal->value)
                ->active()->exists();

            // `hasSession()` because these routes are also called without one: the dev token header
            // path and any non-browser client. Those keep the token engine and lose nothing — the
            // shared session is an ADDITION for browsers, not a new requirement.
            if ($holdsPortalMembership && $request->hasSession()) {
                // TWO-STEP-001 — through the one place a session opens (it regenerates the id). An account with a second step
                // on is NOT given the shared session by a contact code: it is held at the second step like every other door.
                app(EstablishSession::class)->open($request, $user);
            }
        }

        $this->auditPortalLogin($request, 'auth.portal_code.signed_in', ['destination' => (string) $v->destination], $account);

        $minutes = (int) config('requests.verification.portal_session_days', 14) * 24 * 60;

        // The browser uses the httpOnly cookie (auto-sent, never in JS/localStorage). Non-production ONLY also
        // returns the raw token so tests/tooling can authenticate via the X-Client-Token header. HARD-gated:
        // never in production, so the token never leaves the httpOnly cookie there.
        $devToken = ContactVerificationService::exposeDevSecrets() ? $plain : null;

        // Secure only in production (over HTTPS); http://localhost dev + tests must keep the cookie.
        return response()->json(['data' => ['authenticated' => true, 'contact' => $v->destination, 'dev_token' => $devToken, 'destination' => PortalResolver::contactDestination($data['redirect'] ?? null)]])
            ->cookie(self::COOKIE, $plain, $minutes, '/', null, app()->environment('production'), true, false, 'lax');
    }

    /** GET /client/session — who am I (client-safe). */
    public function session(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);

        return response()->json(['data' => [
            'contact_email' => $token->contact_email,
            'contact_phone' => $token->contact_phone,
        ]]);
    }

    /** POST /client/logout */
    public function logout(Request $request, SessionRevocations $revocations): JsonResponse
    {
        $token = $this->resolveSession($request);

        // Only a token that came from the DATABASE can be revoked. A membership session is synthesised
        // per request and saving it would write a brand-new, already-revoked row on every sign-out —
        // inflating the very table the cutover is waiting to see empty.
        if ($token !== null && $token->exists) {
            $token->forceFill(['revoked_at' => Carbon::now()])->save();
        }

        // Both engines end together. Revoking one and leaving the other is how "I signed out" stops
        // being true while still looking like it worked.
        if (Auth::guard('web')->check()) {
            /*
             * OWNER DEFECT 102 — record the id BEFORE it is destroyed, exactly as `/auth/logout` does.
             *
             * This ended the session and recorded nothing, and the client's follow-up `/auth/logout` is
             * answered 401 once the session is gone, so it never reached the controller that records it.
             * A dashboard request still in flight then wrote its payload back under the same id and the
             * visitor was bounced from /login straight back into the portal (ACCESS-EXIT-003).
             */
            if ($request->hasSession()) {
                $revocations->revoke($request->session()->getId());
            }

            Auth::guard('web')->logout();

            if ($request->hasSession()) {
                $request->session()->invalidate();
                $request->session()->regenerateToken();
            }
        }

        return response()->json(['data' => ['ok' => true]])->withoutCookie(self::COOKIE);
    }

    /** GET /client/requests — all of the verified client's requests (client-safe cards). */
    public function index(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);

        $requests = $this->requestScope($token)
            ->with(['type', 'status'])->orderByDesc('submitted_at')->get()
            ->map(fn (ExternalRequest $r) => [
                'reference' => $r->reference,
                'type' => $r->type->name_en,
                'type_ar' => $r->type->name_ar,
                'status' => $r->status->is_client_visible ? $r->status->key : 'in_progress',
                /*
                 * REQ-LABELS-001 — the CLIENT was reading English status labels too.
                 *
                 * The masked value for an internal-only status is now translated as well: «قيد
                 * التنفيذ» rather than a bare «In progress» dropped into an Arabic page.
                 */
                'status_label' => $r->status->is_client_visible ? $r->status->name_ar : 'قيد التنفيذ',
                'status_label_en' => $r->status->is_client_visible ? $r->status->name_en : 'In progress',
                'progress' => $this->progress($r->status->key),
                'submitted_at' => optional($r->submitted_at)->toIso8601String(),
                'updated_at' => optional($r->updated_at)->toIso8601String(),
            ]);

        return response()->json(['data' => ['requests' => $requests]]);
    }

    /**
     * POST /client/requests — a client opens a request from inside their space (CP-REQ-ONE-001).
     *
     * The space is the one the session is in, never a parameter. The agency chooses whether a client
     * may ask at all (`create_requests`), and a space whose requests section is switched off cannot
     * be written to either — a section the client cannot see is not one they open things in.
     */
    public function store(Request $request, ClientRequestCreator $creator): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $this->requireActor($token);

        $owned = $this->ownedWorkspaceModels($token);
        // Exactly one space, from the session: a request must belong to a client, and guessing which
        // of several would put it in the wrong one.
        abort_if(count($owned) !== 1, 422, 'Choose a client space first.');
        /** @var ClientWorkspace $space */
        $space = array_values($owned)[0];
        abort_unless(PortalVisibility::allows($space, 'requests'), 403, 'Requests are not available in this space.');
        abort_unless((PortalVisibility::capabilitiesFor($space)['create_requests'] ?? false) === true, 403, 'Your agency has not enabled new requests here.');

        $data = $request->validate([
            'type' => ['required', 'string', Rule::exists('request_types', 'key')->where('is_active', true)],
            'message' => ['required', 'string', 'min:5', 'max:4000'],
            'priority' => ['nullable', Rule::in(['low', 'medium', 'high'])],
            'project_id' => ['nullable', 'string', 'max:64'],
            'related' => ['nullable', 'array'],
            'related.kind' => ['required_with:related', Rule::in(['campaign', 'report', 'invoice'])],
            'related.id' => ['required_with:related', 'string', 'max:64'],
            // CP-REQ-ONE-001 — files uploaded first into a temporary session (the same private, size- and type-checked
            // uploads the public form and the reply use), claimed by the request once it exists.
            'upload_token' => ['nullable', 'string', 'max:128'],
        ]);

        try {
            $created = $creator->create($space, $token, collect($data)->except('upload_token')->all(), $this->restrictedProjectIds($token));
        } catch (InvalidArgumentException) {
            // The same answer for «not yours» and «does not exist».
            abort(404);
        }

        // EMAIL-GAPS — the team is told. Off by default, and it cannot change this answer.
        app(RequestMailer::class)->newRequestToTeam($created);
        // CLIENT-REQUEST-PM-NOTICE-001 — and THIS client's project manager specifically (owner when none).
        app(ClientRequestManagerNotifier::class)->notify($created);

        if (! empty($data['upload_token'])) {
            $this->uploads->attach($created, $data['upload_token']);
        }

        return response()->json(['data' => [
            'reference' => $created->reference,
            'status' => 'new',
            'files' => $created->files()->count(),
            'submitted_at' => optional($created->submitted_at)->toIso8601String(),
        ]], 201);
    }

    /** GET /client/requests/{reference} — client-safe detail + resulting project/campaign after conversion. */
    public function show(Request $request, string $reference): JsonResponse
    {
        $token = $this->requireSession($request);
        $req = $this->resolveOwnedRequest($token, $reference);

        /*
         * CLIENT-CHAT-001 — the history reads in the client's language and leaves messages to the conversation: a «Client added a
         * message» row beside the message itself was noise, and the stored English sentences are an engine's log, not the
         * client's. Each row is named here, by its kind, in both languages.
         */
        $timeline = $req->events()->where('is_client_visible', true)->where('type', '!=', 'comment')->orderBy('created_at')
            ->get(['type', 'to_status', 'message', 'created_at'])
            ->map(fn (RequestEvent $e) => ['type' => $e->type, 'status' => $e->to_status, 'message' => $e->message, 'label_ar' => $this->eventLabel($e, 'ar'), 'label_en' => $this->eventLabel($e, 'en'), 'at' => optional($e->created_at)->toIso8601String()]);

        // The client opening its request has read the team's messages: the team sees ✓✓.
        $req->comments()->where('visibility', 'client')->where(fn ($q) => $q->whereNull('author_label')->orWhere('author_label', '!=', 'Client'))
            ->whereNull('read_by_client_at')->update(['read_by_client_at' => now()]);
        $comments = $req->comments()->where('visibility', 'client')->orderBy('created_at')
            ->get(['author_label', 'body', 'created_at', 'read_by_team_at'])
            ->map(fn (RequestComment $c) => ['author' => $c->author_label ?? 'Team', 'body' => $c->body, 'at' => optional($c->created_at)->toIso8601String(), 'read_by_team_at' => optional($c->read_by_team_at)->toIso8601String()]);

        $files = $req->files()->where('is_client_visible', true)->whereNotNull('request_id')
            ->get(['id', 'original_name', 'size'])
            ->map(fn (RequestFile $f) => ['id' => $f->id, 'name' => $f->original_name, 'size' => $f->size]);

        return response()->json(['data' => [
            'reference' => $req->reference,
            'type' => $req->type->name_en,
            'type_ar' => $req->type->name_ar,
            'services' => $this->paidServices->resolve($this->selectedServiceKeys($req)),
            'status' => $req->status->is_client_visible ? $req->status->key : 'in_progress',
            'status_label' => $req->status->is_client_visible ? $req->status->name_ar : 'قيد التنفيذ',
            'status_label_en' => $req->status->is_client_visible ? $req->status->name_en : 'In progress',
            'progress' => $this->progress($req->status->key),
            'submitted_at' => optional($req->submitted_at)->toIso8601String(),
            'updated_at' => optional($req->updated_at)->toIso8601String(),
            'timeline' => $timeline,
            'comments' => $comments,
            'files' => $files,
            'result' => $this->conversionResult($req),
            'notifications' => $this->notificationLog($req),
        ]]);
    }

    /**
     * Client-safe view of the notifications we (attempted to) send for this request — honest delivery state.
     *
     * @return list<array<string,mixed>>
     */
    private function notificationLog(ExternalRequest $req): array
    {
        return DB::table('client_notifications')->where('request_id', $req->id)
            ->orderByDesc('created_at')->limit(50)
            ->get(['event', 'channel', 'status', 'created_at'])
            ->map(fn ($n) => [
                'event' => $n->event,
                'channel' => $n->channel,
                'status' => $n->status, // awaiting_provider_credentials until a provider is wired
                'at' => $n->created_at,
            ])->all();
    }

    /** POST /client/requests/{reference}/reply — client message (+ optional files). Always client-visible. */
    public function reply(Request $request, string $reference): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->requireActor($token);
        $req = $this->resolveOwnedRequest($token, $reference);

        $data = $request->validate([
            'message' => ['required', 'string', 'min:2', 'max:2000'],
            'upload_token' => ['nullable', 'string'],
        ]);

        $req->comments()->create(['visibility' => 'client', 'author_label' => 'Client', 'body' => $data['message']]);
        $req->events()->create(['type' => 'comment', 'is_client_visible' => true, 'message' => 'Client added a message', 'created_at' => now()]);
        if (! empty($data['upload_token'])) {
            $this->uploads->attach($req, $data['upload_token']);
        }

        return response()->json(['data' => ['status' => 'received']], 201);
    }

    /** GET /client/requests/{reference}/files/{file}/download — secure, client-visible only. */
    public function download(Request $request, string $reference, int $file): StreamedResponse
    {
        $token = $this->requireSession($request);
        $req = $this->resolveOwnedRequest($token, $reference);
        /** @var RequestFile|null $record */
        $record = $req->files()->where('is_client_visible', true)->find($file);
        abort_if($record === null, 404);

        return Storage::disk($record->disk)->download($record->path, $record->original_name);
    }

    // ============================================================================================
    // Client-facing Billing, Messaging and Journey — every query is scoped to the workspaces this
    // verified client owns (derived from their own requests) AND to the token's tenant. Fail-closed:
    // a client with no owned workspace sees nothing, and an unowned resource id is a non-revealing 404.
    // These reuse the SAME session guard (requireSession) as the existing /client endpoints.
    // ============================================================================================

    /** GET /client/quotes — the client's quotes (client-safe). */
    public function quotes(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $ids = $this->wholeClientWorkspaceIds($token, 'invoices');

        $page = $ids === []
            ? ['rows' => collect(), 'total' => 0, 'withheld' => 0]
            : $this->capped(Quote::query()->whereIn('client_workspace_id', $ids)->latest('created_at'));

        return response()->json(['data' => [
            'quotes' => $page['rows']->map(fn (Quote $q) => $this->quoteShape($q)),
            'total' => $page['total'],
            'withheld' => $page['withheld'],
        ]]);
    }

    /** GET /client/quotes/{quote} — a single owned quote (client-safe). */
    public function showQuote(Request $request, string $quote): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        return response()->json(['data' => ['quote' => $this->quoteShape($this->ownedQuote($token, $quote))]]);
    }

    /** POST /client/quotes/{quote}/approve — client approves → BillingService issues the invoice. */
    public function approveQuote(Request $request, string $quote): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->requireActor($token);
        $this->bindTenant($token);
        $model = $this->ownedQuote($token, $quote);

        try {
            $invoice = $this->billing->approveQuote($model);
        } catch (InvalidArgumentException $e) {
            return response()->json(['data' => ['error' => $e->getMessage()]], 422);
        }

        return response()->json(['data' => [
            'quote' => $this->quoteShape($model->refresh()),
            'invoice' => $this->invoiceShape($invoice),
        ]], 201);
    }

    /** POST /client/quotes/{quote}/reject — client rejects a still-open quote. */
    public function rejectQuote(Request $request, string $quote): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->requireActor($token);
        $this->bindTenant($token);
        $model = $this->ownedQuote($token, $quote);

        if (! in_array($model->status, ['draft', 'sent'], true)) {
            return response()->json(['data' => ['error' => "Quote cannot be rejected from status [{$model->status}]."]], 422);
        }
        $model->update(['status' => 'rejected']);

        return response()->json(['data' => ['quote' => $this->quoteShape($model->refresh())]]);
    }

    // ============================================================================================
    // CLIENT-CONTENT-APPROVAL-001 — «بانتظار اعتمادك»: content the agency put before this client.
    // Read with the `content` section on; answered by an approver/admin (never a viewer) where the agency
    // granted `approve_content`. A project-confined user reads and answers only their projects' asks.
    // ============================================================================================

    /** GET /client/approvals — open asks first, then the latest answered ones. */
    public function contentApprovals(Request $request, ContentApprovals $approvals): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $ids = $this->visibleWorkspaceIds($token, 'content');
        $projects = $this->restrictedProjectIds($token);

        $page = $ids === []
            ? ['rows' => collect(), 'total' => 0, 'withheld' => 0]
            : $this->capped(ContentApproval::query()->with('creative')
                ->whereIn('client_workspace_id', $ids)
                ->where('status', '!=', 'withdrawn')
                ->when($projects !== null, fn ($q) => $q->whereIn('project_id', $projects))
                ->orderByRaw("case when status = 'pending' then 0 else 1 end")
                ->latest('created_at'));

        $models = $this->ownedWorkspaceModels($token);
        $canDecide = $this->identity->clientRole($request, $token) !== 'client_viewer';

        return response()->json(['data' => [
            'approvals' => $page['rows']->map(fn (ContentApproval $a) => $approvals->clientShape($a) + [
                'can_decide' => $canDecide && $a->status === 'pending'
                    && isset($models[(string) $a->client_workspace_id])
                    && (PortalVisibility::capabilitiesFor($models[(string) $a->client_workspace_id])['approve_content'] ?? false) === true,
            ])->values(),
            'total' => $page['total'],
            'withheld' => $page['withheld'],
        ]]);
    }

    /** POST /client/approvals/{approval}/approve */
    public function approveContent(Request $request, string $approval, ContentApprovals $approvals): JsonResponse
    {
        return $this->decideContent($request, $approval, 'approved', $approvals);
    }

    /** POST /client/approvals/{approval}/request-changes — a note saying what should change is required. */
    public function requestContentChanges(Request $request, string $approval, ContentApprovals $approvals): JsonResponse
    {
        return $this->decideContent($request, $approval, 'changes_requested', $approvals);
    }

    private function decideContent(Request $request, string $approval, string $decision, ContentApprovals $approvals): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->requireActor($token);
        $this->bindTenant($token);
        $model = $this->ownedContentApproval($token, $approval);

        $workspace = $this->ownedWorkspaceModels($token)[(string) $model->client_workspace_id] ?? null;
        abort_if($workspace === null, 404);
        abort_unless((PortalVisibility::capabilitiesFor($workspace)['approve_content'] ?? false) === true, 403, 'Your agency has not enabled content approval here.');

        $data = $request->validate([
            'note' => [$decision === 'changes_requested' ? 'required' : 'nullable', 'string', 'max:2000'],
        ]);

        try {
            // The person is recorded only when the MEMBERSHIP engine opened this session — a staff account that happens
            // to be signed in beside a contact's cookie is not the one answering.
            $actor = $this->identity->reach($request, $token)['engine'] === 'membership' ? $request->user() : null;
            $decided = $approvals->decide($model, $decision, $data['note'] ?? null, $actor, $token->contact_email, $request->ip(), $request->userAgent());
        } catch (InvalidArgumentException $e) {
            return response()->json(['data' => ['error' => $e->getMessage()]], 422);
        }

        return response()->json(['data' => ['approval' => $approvals->clientShape($decided->load('creative'))]]);
    }

    private function ownedContentApproval(ClientPortalToken $token, string $id): ContentApproval
    {
        $ids = $this->visibleWorkspaceIds($token, 'content');
        $projects = $this->restrictedProjectIds($token);
        /** @var ContentApproval|null $model */
        $model = $ids === [] || ! PortalIdShape::uuid($id) ? null : ContentApproval::query()
            ->whereIn('client_workspace_id', $ids)
            ->where('status', '!=', 'withdrawn')
            ->when($projects !== null, fn ($q) => $q->whereIn('project_id', $projects))
            ->whereKey($id)->first();
        abort_if($model === null, 404);

        return $model;
    }

    /**
     * CP-USERS-001 — a client admin manages their own people, when their agency allowed it.
     *
     * Three gates, all server-side: the session is a client_admin, it reaches the whole space (a
     * project-restricted admin manages nobody), and the agency granted that workspace the team_admin
     * capability (off by default). A client admin may add viewers and approvers only — never another admin,
     * which stays the agency's grant — and may not remove themselves.
     */
    public function team(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        return response()->json(['data' => ['workspaces' => array_map(
            fn (ClientWorkspace $w): array => ['id' => (string) $w->getKey(), 'name' => $w->name, 'people' => $this->portalUsers->list($w)],
            $this->teamWorkspaces($request, $token),
        )]]);
    }

    public function inviteTeamMember(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $data = $request->validate([
            'client_workspace_id' => ['required', 'uuid'],
            'email' => ['required', 'email:rfc', 'max:190'],
            'role' => ['required', Rule::in(['client_viewer', 'client_approver'])],
            'project_ids' => ['nullable', 'array'],
            'project_ids.*' => ['uuid'],
        ]);
        $workspace = collect($this->teamWorkspaces($request, $token))->first(fn (ClientWorkspace $w): bool => (string) $w->getKey() === $data['client_workspace_id']);
        abort_if($workspace === null, 404);

        $result = $this->portalUsers->grantOrInvite($workspace, $data['email'], $data['role'], $data['project_ids'] ?? null, $request->user());

        return response()->json(['data' => $result], $result['state'] === 'granted' ? 200 : 201);
    }

    public function removeTeamMember(Request $request, string $membership): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $self = Membership::query()->whereKey($membership)->value('user_id');
        abort_if($self !== null && (int) $self === (int) $request->user()?->getKey(), 422, 'You cannot remove yourself.');

        foreach ($this->teamWorkspaces($request, $token) as $workspace) {
            $ids = collect($this->portalUsers->list($workspace))->pluck('membership_id')->filter()->all();
            if (in_array($membership, $ids, true)) {
                $this->portalUsers->revoke($workspace, $membership);

                return response()->json(['data' => ['revoked' => true]]);
            }
        }
        abort(404);
    }

    /** @return list<ClientWorkspace> the spaces this session may manage people in */
    private function teamWorkspaces(Request $request, ClientPortalToken $token): array
    {
        abort_unless($this->identity->clientRole($request, $token) === 'client_admin', 403, 'Only a client admin manages people here.');
        abort_unless($this->wholeSpaceOnly($token), 403, 'A project-restricted account manages nobody.');

        $spaces = array_values(array_filter(
            $this->ownedWorkspaceModels($token),
            static fn (ClientWorkspace $w): bool => (PortalVisibility::capabilitiesFor($w)['team_admin'] ?? false) === true,
        ));
        abort_if($spaces === [], 403, 'Your agency manages the people of this portal.');

        return $spaces;
    }

    /** GET /client/invoices — the client's invoices with payment status (client-safe). */
    /**
     * INV-LIFECYCLE-001 — a draft or a reviewed invoice is the agency's working copy. The client sees an
     * invoice when it is ISSUED, never before: an unreviewed figure shown to a client is a figure promised.
     */
    private const UNISSUED_INVOICE = ['draft', 'reviewed'];

    public function invoices(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $ids = $this->wholeClientWorkspaceIds($token, 'invoices');

        $page = $ids === []
            ? ['rows' => collect(), 'total' => 0, 'withheld' => 0]
            : $this->capped(Invoice::query()->whereIn('client_workspace_id', $ids)->whereNotIn('status', self::UNISSUED_INVOICE)->latest('created_at'));

        $invoices = $page['rows']->map(fn (Invoice $i) => $this->invoiceShape($i));

        return response()->json(['data' => [
            'invoices' => $invoices,
            'total' => $page['total'],
            'withheld' => $page['withheld'],
        ]]);
    }

    /** GET /client/invoices/{invoice} — a single owned invoice (client-safe). */
    public function showInvoice(Request $request, string $invoice): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        return response()->json(['data' => ['invoice' => $this->invoiceShape($this->ownedInvoice($token, $invoice))]]);
    }

    /**
     * POST /client/invoices/{invoice}/pay — open a payment via BillingService. With the Null provider the
     * payment stays pending and the client sees an honest `awaiting_provider_credentials` state — never a fake
     * success. NOTHING is marked paid here (only a verified webhook settles).
     */
    /** GET /client/invoices/{invoice}/pdf — the issued invoice as a document (INV-PDF-001). */
    public function invoicePdf(Request $request, string $invoice): Response
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $record = $this->ownedInvoice($token, $invoice);
        $pdf = app(InvoicePdf::class);
        abort_unless($pdf->available(), 503, 'PDF rendering is not available.');

        return response($pdf->render($record, (string) $request->query('lang', 'ar')), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="'.$record->number.'.pdf"',
        ]);
    }

    public function payInvoice(Request $request, string $invoice): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->requireActor($token);
        $this->bindTenant($token);
        $model = $this->ownedInvoice($token, $invoice);

        try {
            // PAY-INVOICE-001 — the person paying is the customer a gateway such as Tap needs; a session with
            // no signed-in user names nobody, and that gateway then refuses rather than being handed an invented address.
            $payer = $request->user();
            $payment = $this->billing->startPayment($model, $payer === null ? [] : [
                'payload' => ['customer' => ['name' => (string) $payer->name, 'email' => (string) $payer->email]],
            ]);
        } catch (InvalidArgumentException $e) {
            return response()->json(['data' => ['error' => $e->getMessage()]], 422);
        }

        return response()->json(['data' => ['payment' => $this->paymentShape($payment)]], 201);
    }

    /** GET /client/messages — the client's message threads (client-safe cards + client-side unread). */
    public function messages(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $ids = $this->wholeClientWorkspaceIds($token, 'messages');

        $page = $ids === []
            ? ['rows' => collect(), 'total' => 0, 'withheld' => 0]
            : $this->capped(MessageThread::query()->whereIn('client_workspace_id', $ids)->orderByDesc('last_message_at'));

        return response()->json(['data' => [
            'threads' => $page['rows']->map(fn (MessageThread $t) => $this->threadShape($t)),
            'total' => $page['total'],
            'withheld' => $page['withheld'],
        ]]);
    }

    /** GET /client/messages/{thread} — an owned thread with its messages; marks the client side read. */
    public function showThread(Request $request, string $thread): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $model = $this->ownedThread($token, $thread);

        $window = $this->messaging->window($model, $request->query('before') === null ? null : (string) $request->query('before'));
        $messages = $window['messages']->map(fn (Message $m) => $this->messageShape($m));
        $this->messaging->markRead($model, 'client');

        return response()->json(['data' => [
            'thread' => $this->threadShape($model->refresh()),
            'messages' => $messages,
            /*
              The read stamp covers the WHOLE thread, including anything the window withheld — so the
              count has to be said. Marking unseen messages read and showing a page that looks whole
              is the pair that made this invisible.
            */
            'messages_total' => $window['total'],
            'messages_withheld' => $window['withheld'],
            'older_before' => $window['older_before'],
        ]]);
    }

    /** POST /client/messages — open a new thread from the client side (author_type=client). */
    public function openThread(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->requireActor($token);
        $this->bindTenant($token);
        $ids = $this->wholeClientWorkspaceIds($token, 'messages');
        abort_if($ids === [], 422, 'No client workspace is available to open a conversation.');

        $data = $request->validate([
            'subject' => ['required', 'string', 'min:2', 'max:200'],
            'body' => ['required', 'string', 'min:1', 'max:20000'],
            'client_workspace_id' => ['nullable', 'uuid'],
        ]);

        // Only a workspace the client actually owns may anchor the thread; default to their first workspace.
        $workspaceId = isset($data['client_workspace_id']) && in_array($data['client_workspace_id'], $ids, true)
            ? $data['client_workspace_id']
            : $ids[0];

        $thread = $this->messaging->openThread([
            'tenant_id' => $token->tenant_id,
            'client_workspace_id' => $workspaceId,
            'subject' => $data['subject'],
        ]);
        $this->messaging->postMessage($thread, 'client', $data['body']);

        return response()->json(['data' => ['thread' => $this->threadShape($thread->refresh())]], 201);
    }

    /** POST /client/messages/{thread} — post a client reply into an owned thread. */
    public function postThreadMessage(Request $request, string $thread): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->requireActor($token);
        $this->bindTenant($token);
        $model = $this->ownedThread($token, $thread);

        $data = $request->validate([
            'body' => ['required', 'string', 'min:1', 'max:20000'],
        ]);

        $message = $this->messaging->postMessage($model, 'client', $data['body']);

        return response()->json(['data' => ['message' => $this->messageShape($message)]], 201);
    }

    /** GET /client/requests/{reference}/journey — the client's request stage + allowed next client actions. */
    public function journey(Request $request, string $reference): JsonResponse
    {
        $token = $this->requireSession($request);
        $req = $this->resolveOwnedRequest($token, $reference);
        $stage = $this->journey->currentStage($req);

        return response()->json(['data' => [
            'reference' => $req->reference,
            'stage' => $stage->value,
            // REQ-DETAIL-LABELS-001 — the reader's language, not the enum's English.
            'stage_label' => $stage->labelFor((string) app()->getLocale()),
            'progress' => $this->progress($req->status->key),
            'is_terminal' => $stage->isTerminal(),
            'client_actions' => $this->clientActionsFor($stage),
        ]]);
    }

    // ============================================================================================
    // Client-facing Files / Campaigns / Reports — read-only, client-safe, and scoped EXACTLY like the
    // other /client endpoints: to the workspaces this verified client owns (derived from their own
    // requests) AND to the token's tenant. Fail-closed: a client with no owned workspace sees nothing,
    // and cross-client resources are never returned (empty, never another client's data).
    // ============================================================================================

    /**
     * GET /client/files — every file the client is allowed to see: client-visible files uploaded on their OWN
     * requests, plus read-only Drive file METADATA for folders linked to their workspaces / their projects /
     * their campaigns. Client-safe shapes only — the storage disk/path and Drive link ids are never exposed.
     */
    public function files(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        // 1) Client-visible uploads on the client's own requests.
        $requests = (clone $this->requestScope($token))->get(['id', 'reference']);
        $referenceById = $requests->pluck('reference', 'id');
        $requestIds = $requests->pluck('id')->all();

        $requestFiles = $requestIds === [] ? collect() : RequestFile::query()
            ->whereIn('request_id', $requestIds)
            ->where('is_client_visible', true)
            ->orderByDesc('created_at')->get(['id', 'request_id', 'original_name', 'mime', 'size', 'created_at'])
            ->map(fn (RequestFile $f) => [
                'id' => (string) $f->id,
                'source' => 'request',
                'name' => $f->original_name,
                'mime' => $f->mime,
                'size' => $f->size,
                'request_reference' => $referenceById[$f->request_id] ?? null,
                'created_at' => optional($f->created_at)->toIso8601String(),
            ]);

        // 2) Read-only Drive file metadata linked to the client's workspaces/projects/campaigns.
        $driveFiles = $this->clientDriveFiles($token);

        return response()->json(['data' => [
            'files' => $requestFiles->values()->concat($driveFiles->values())->all(),
        ]]);
    }

    /**
     * GET /client/campaigns — the campaigns in the client's own workspace projects (read-only, client-safe).
     * NO internal cost fields (budget/spend/revenue/roas/cpa/cpc/cpm) — only high-level delivery metrics.
     */
    /**
     * GET /client/campaigns — paged, searchable and filterable ON THE SERVER (CP-SCALE-001).
     *
     * A client may run thirty to a hundred campaigns, and each row costs a metrics query, so the list is
     * never fetched whole and never filtered in the browser: `page`, `per_page` (default 25, at most 50),
     * `q` (name search — ignored when the agency hides campaign names, so a hidden name cannot be probed
     * letter by letter), `status`, `objective` and `project`. The facets count the WHOLE visible set so the
     * filters can say how many each would show.
     */
    /**
     * CLIENT-PORTAL-TASKS-001 — only tasks the agency marked for the client, only in projects this contact reads. Title,
     * state and date: never the description, the people, the checklist or where the task came from.
     */
    public function tasks(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $ids = $this->ownedProjectIds($token, 'projects');

        $tasks = $ids === [] ? collect() : Task::query()
            ->whereIn('project_id', $ids)->where('client_visible', true)->where('status', '!=', 'cancelled')
            ->orderByRaw("case when status = 'completed' then 1 else 0 end")->orderBy('due_date')->orderByDesc('created_at')
            ->limit(100)->get();

        return response()->json(['data' => ['tasks' => $tasks->map(fn (Task $t): array => [
            'id' => (string) $t->getKey(),
            'title' => $t->title,
            'done' => $t->status === 'completed',
            'due_date' => $t->due_date?->toDateString(),
            'overdue' => $t->isOverdue(),
        ])->values()->all()]]);
    }

    public function campaigns(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $ids = $this->visibleWorkspaceIds($token, 'campaigns');
        $workspaces = $this->ownedWorkspaceModels($token);
        $restricted = $this->restrictedProjectIds($token);

        $base = UnifiedCampaign::query()->whereIn('client_workspace_id', $ids === [] ? ['00000000-0000-0000-0000-000000000000'] : $ids)
            ->when($restricted !== null, fn ($q) => $q->whereIn('project_id', $restricted));

        $namesVisible = $ids !== [] && collect($ids)->every(fn (string $id): bool => isset($workspaces[$id]) && PortalVisibility::allows($workspaces[$id], 'campaign_names'));

        $filtered = (clone $base)
            ->when($request->filled('status'), fn ($q) => $q->where('status', (string) $request->query('status')))
            ->when($request->filled('objective'), fn ($q) => $q->where('objective', (string) $request->query('objective')))
            ->when($request->filled('project'), fn ($q) => $q->where('project_id', (string) $request->query('project')))
            ->when($namesVisible && $request->filled('q'), function ($q) use ($request): void {
                $term = '%'.str_replace(['%', '_'], ['\\%', '\\_'], mb_strtolower(trim((string) $request->query('q')))).'%';
                $q->where(fn ($w) => $w->whereRaw('lower(name) like ?', [$term])->orWhereRaw('lower(client_display_name) like ?', [$term]));
            });

        $perPage = max(1, min(50, (int) $request->query('per_page', 25)));
        $page = $filtered->orderByDesc('created_at')->orderBy('id')->paginate($perPage);

        $facet = fn (string $column): array => (clone $base)->selectRaw("{$column} as k, count(*) as n")->groupBy($column)->pluck('n', 'k')->map(fn ($n): int => (int) $n)->all();
        // Project names are only offered as a filter where the agency lets the client see its projects.
        $projectsVisible = $ids !== [] && collect($ids)->every(fn (string $id): bool => isset($workspaces[$id]) && PortalVisibility::allows($workspaces[$id], 'projects'));
        $projectNames = $projectsVisible ? Project::query()->whereIn('id', (clone $base)->distinct()->pluck('project_id')->filter()->all())->pluck('name', 'id') : collect();
        $projectCounts = (clone $base)->selectRaw('project_id as k, count(*) as n')->groupBy('project_id')->pluck('n', 'k');

        return response()->json(['data' => [
            'campaigns' => collect($page->items())->map(fn (UnifiedCampaign $c) => $this->campaignShape($c, $workspaces))->values()->all(),
            'total' => $page->total(),
            'withheld' => 0,
            'page' => $page->currentPage(),
            'per_page' => $page->perPage(),
            'last_page' => $page->lastPage(),
            'names_searchable' => $namesVisible,
            'facets' => [
                'status' => $facet('status'),
                'objective' => $facet('objective'),
                'projects' => $projectsVisible ? $projectCounts->map(fn ($n, $id): array => ['id' => (string) $id, 'name' => $projectNames[$id] ?? null, 'count' => (int) $n])->values()->all() : [],
            ],
        ]]);
    }

    /**
     * GET /client/reports — reports permitted to the client: only CLIENT-audience reports that belong to the
     * client's own projects AND have an ACTIVE secure share. Internal/executive reports are NEVER returned.
     */
    public function reports(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $projectIds = $this->ownedProjectIds($token, 'reports');
        if ($projectIds === []) {
            return response()->json(['data' => ['reports' => []]]);
        }

        // Reports that currently have at least one active (non-revoked, non-expired) secure share.
        $sharedReportIds = $this->activeShareQuery()->pluck('report_id')
            ->map(fn ($id): string => (string) $id)->unique()->all();
        if ($sharedReportIds === []) {
            return response()->json(['data' => ['reports' => []]]);
        }

        $page = $this->capped(
            Report::query()
                ->whereIn('project_id', $projectIds)
                ->where('audience', 'client') // internal/executive reports are never client-facing
                ->whereIn('id', $sharedReportIds)
                ->orderByDesc('created_at')
        );

        $reports = $page['rows']
            ->map(fn (Report $r) => $this->reportShape($r));

        return response()->json(['data' => [
            'reports' => $reports->values()->all(),
            'total' => $page['total'],
            'withheld' => $page['withheld'],
        ]]);
    }

    /**
     * PORTAL-FULL-REPORTS-001 — Owner 2026-11-20: «البوابة يجب أن تحتوي على كل تفاصيل التقارير». A signed-in client opens a
     * report of their own INSIDE the portal, with everything its shared page carries (performance, platforms, content, funnel,
     * website, attribution, downloads where allowed), without being handed the link.
     *
     * Gates: the portal session, the report's project inside the client's workspaces with «reports» visible, a client-audience
     * report, and an ACTIVE link. The link's own settings (what it hides, downloads) still apply — the same controller answers.
     * Only the link's password is not asked again, because the session already proved who this is.
     */
    public function reportView(Request $request, string $report, ?string $path = null): mixed
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        $projectIds = $this->ownedProjectIds($token, 'reports');
        abort_if($projectIds === [], 404);
        $model = Report::query()->whereKey($report)->whereIn('project_id', $projectIds)->where('audience', 'client')->first();
        abort_if($model === null, 404);
        // The newest active link of this report. A link made before links kept a sealed token is used all the same: the share
        // itself is handed to the shared-report controller, so no token is needed.
        $share = $this->activeShareQuery()->where('report_id', $model->getKey())->orderByDesc('created_at')->get()
            ->first(fn ($s): bool => $s instanceof ReportShare && $s->isActive());
        abort_if($share === null, 404);
        $raw = '';
        $sealed = $share->getAttribute('token_encrypted');
        if (is_string($sealed) && $sealed !== '') {
            try {
                $raw = Crypt::decryptString($sealed);
            } catch (Throwable) {
                $raw = '';
            }
        }
        $request->attributes->set('portal_share', $share);
        $request->attributes->set('portal_share_id', (string) $share->getKey());

        $public = app(PublicReportController::class);
        $path = trim((string) $path, '/');
        $parts = $path === '' ? [] : explode('/', $path);
        $call = fn (string $method, array $more = []) => app()->call([$public, $method], ['request' => $request, 'token' => $raw] + $more);

        return match (true) {
            $parts === [] => $call('show'),
            $parts === ['live'] => $call('live'),
            count($parts) === 3 && $parts[0] === 'live' && $parts[1] === 'content' => $call('liveContent', ['key' => $parts[2]]),
            count($parts) === 3 && $parts[0] === 'live' && $parts[1] === 'platform' && preg_match('/^[a-z_]{2,32}$/', $parts[2]) === 1 => $call('livePlatform', ['provider' => $parts[2]]),
            count($parts) === 2 && $parts[0] === 'download' => $call('download', ['format' => $parts[1]]),
            $parts === ['branding'] => $call('sharedBranding'),
            $parts === ['branding', 'logo'] => $call('sharedBrandingLogo'),
            count($parts) === 3 && $parts[0] === 'branding' && $parts[1] === 'logo' => $call('sharedBrandingLogo', ['role' => $parts[2]]),
            $parts === ['attribution'] => $call('attribution'),
            $parts === ['widgets'] => $call('widgets'),
            $parts === ['creatives'] => $call('creatives'),
            $parts === ['creatives', 'summary'] => $call('creativeSummary'),
            $parts === ['creatives', 'comparison'] => $call('creativeComparison'),
            count($parts) === 2 && $parts[0] === 'creatives' => $call('creative', ['creative' => $parts[1]]),
            default => abort(404),
        };
    }

    /**
     * GET /client/projects/{project}/content — CLIENT-CONTENT-001 (Owner 2026-11-21: «اظهر نظرة عامة وتحليلية للمحتويات»).
     *
     * The best and weakest content of one of the client's projects, ranked the way the report and the agency's home rank
     * it (`RoleDashboardBuilder::content`). Needs the space's dashboard and content switches; money only where `spend` is on;
     * a content's name only where the agency shows campaign names.
     */
    public function projectContent(Request $request, string $project): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        abort_unless(Str::isUuid($project), 404);
        $model = Project::query()->live()->whereKey($project)->whereIn('id', $this->ownedProjectIds($token, 'dashboard'))->first();
        abort_if($model === null, 404);
        $workspace = ClientWorkspace::query()->whereKey($model->client_workspace_id)->first();
        abort_if($workspace === null, 404);
        $visibility = PortalVisibility::visibilityFor($workspace);
        abort_unless($visibility['content'] ?? false, 403, 'Not available for this space.');

        $data = $request->validate(['from' => ['required', 'date_format:Y-m-d'], 'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from']]);
        $from = Carbon::parse($data['from'])->startOfDay();
        $to = Carbon::parse($data['to'])->startOfDay();
        abort_if($from->diffInDays($to) > 366, 422, 'Choose a period of at most a year.');

        $content = app(RoleDashboardBuilder::class)->content([(string) $model->getKey()], $from, $to, (bool) ($visibility['spend'] ?? false));
        // Owner 2026-11-21: the client reads its content, never the agency's management names (ad and campaign names
        // follow the agency's naming convention). The card shows the content itself, its platform and its figures.
        $content = PortalMetricsFilter::withoutKeys(PortalMetricsFilter::apply($content, $visibility), ['name', 'campaign_name']);

        return response()->json(['data' => $content]);
    }

    /** CLIENT-DASHBOARD-PARITY-001 — the agency's metrics answers a client may read, by path. */
    private const PORTAL_METRICS = [
        'summary' => ['summary', null],
        'timeseries' => ['timeseries', null],
        'platforms' => ['platforms', null],
        'freshness' => ['freshness', null],
        'results' => ['results', null],
        'funnel' => ['funnel', null],
        'objective-performance' => ['objectivePerformance', null],
        'platform-objectives' => ['platformObjectives', null],
        'objective-trend' => ['objectiveTrend', null],
        // These name campaigns: only where the agency lets this client see campaign names.
        'campaigns' => ['campaigns', 'campaign_names'],
        'objective-leaders' => ['objectiveLeaders', 'campaign_names'],
    ];

    /**
     * GET /client/projects/{project}/metrics/{name} — CLIENT-DASHBOARD-PARITY-001.
     *
     * The client's dashboard reads the agency dashboard's own answers (one engine, one set of numbers), for one of
     * the client's own projects, under the agency's switches for that space: the dashboard must be on, a project-
     * restricted contact reaches only their projects, names need `campaign_names`, and money leaves only where
     * `spend` / `revenue` are on ({@see PortalMetricsFilter}). Read-only: nothing here writes.
     */
    public function projectMetrics(Request $request, string $project, string $name): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);
        abort_unless(array_key_exists($name, self::PORTAL_METRICS), 404);
        abort_unless(Str::isUuid($project), 404);

        $model = Project::query()->live()->whereKey($project)->whereIn('id', $this->ownedProjectIds($token, 'dashboard'))->first();
        abort_if($model === null, 404);
        $workspace = ClientWorkspace::query()->whereKey($model->client_workspace_id)->first();
        abort_if($workspace === null, 404);

        [$method, $needs] = self::PORTAL_METRICS[$name];
        $visibility = PortalVisibility::visibilityFor($workspace);
        abort_if($needs !== null && ! ($visibility[$needs] ?? false), 403, 'Not available for this space.');

        app(ProjectContext::class)->setProjectId((string) $model->getKey());
        $request->attributes->set('portal_project', (string) $model->getKey());

        $response = app()->call([app(MetricsController::class), $method], ['request' => $request]);
        abort_unless($response instanceof JsonResponse, 500);
        $payload = $response->getData(true);
        if (is_array($payload) && array_key_exists('data', $payload)) {
            $payload['data'] = PortalMetricsFilter::apply($payload['data'], $visibility);
            // A campaign is named to the client only where the agency shows campaign names.
            if (! ($visibility['campaign_names'] ?? false)) {
                $payload['data'] = PortalMetricsFilter::withoutKeys($payload['data'], ['campaign_name', 'name']);
            }
        }

        return response()->json($payload, $response->getStatusCode());
    }

    /** CLIENT-CHAT-001 — a client-visible history row, named in the reader's language from its kind. */
    private function eventLabel(RequestEvent $e, string $locale): string
    {
        $ar = $locale === 'ar';
        $stage = is_string($e->to_status) ? RequestStage::tryFrom($e->to_status) : null;
        $status = null;
        if ($e->type === 'status_changed' && is_string($e->to_status)) {
            $status = RequestStatus::query()->where('key', $e->to_status)->first();
        }

        return match ($e->type) {
            'created' => $ar ? 'تم استلام طلبك' : 'Your request was received',
            'journey_transition' => $stage !== null ? ($ar ? 'انتقل طلبك إلى: '.$stage->labelAr() : 'Your request moved to: '.$stage->label()) : ($ar ? 'تحديث على طلبك' : 'Your request was updated'),
            'status_changed' => $status !== null ? ($ar ? 'الحالة الآن: '.$status->name_ar : 'Status is now: '.$status->name_en) : ($ar ? 'تحديث على حالة طلبك' : 'Your request status was updated'),
            'file_uploaded', 'file' => $ar ? 'أُضيف ملف' : 'A file was added',
            'converted' => $ar ? 'بدأ تنفيذ طلبك' : 'Your request is now in delivery',
            default => $ar ? 'تحديث على طلبك' : 'Your request was updated',
        };
    }

    // ---- client-facing scoping + shapes ----

    /**
     * The project ids belonging to the workspaces this verified client owns. Fail-closed: no owned workspace
     * → no projects → no reports/drive scope.
     *
     * @return list<string>
     */
    private function ownedProjectIds(ClientPortalToken $token, string $section = 'projects'): array
    {
        $workspaceIds = $this->visibleWorkspaceIds($token, $section);
        if ($workspaceIds === []) {
            return [];
        }

        $restricted = $this->restrictedProjectIds($token);

        return Project::query()->whereIn('client_workspace_id', $workspaceIds)
            ->when($restricted !== null, fn ($q) => $q->whereIn('id', $restricted))
            ->pluck('id')->map(fn ($id): string => (string) $id)->all();
    }

    /** Active (non-revoked, non-expired) report shares for the bound tenant. */
    private function activeShareQuery(): Builder
    {
        return ReportShare::query()
            ->whereNull('revoked_at')
            ->where(fn (Builder $q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', Carbon::now()));
    }

    /**
     * Read-only Drive file metadata for links scoped to the client's workspaces / projects / campaigns.
     *
     * @return Collection<int, array<string,mixed>>
     */
    private function clientDriveFiles(ClientPortalToken $token): Collection
    {
        $workspaceIds = $this->visibleWorkspaceIds($token, 'files');
        if ($workspaceIds === []) {
            return collect();
        }

        $projectIds = $this->ownedProjectIds($token, 'files');
        $campaignIds = UnifiedCampaign::query()->whereIn('client_workspace_id', $workspaceIds)
            ->when($this->restrictedProjectIds($token) !== null, fn ($q) => $q->whereIn('project_id', $projectIds))
            ->pluck('id')->map(fn ($id): string => (string) $id)->all();

        // A project-restricted user with nothing project-attributable to read has nothing to read: an empty
        // OR-group would otherwise match every folder in the tenant.
        if ($this->restrictedProjectIds($token) !== null && $projectIds === [] && $campaignIds === []) {
            return collect();
        }

        $linkIds = DriveLink::query()->where(function (Builder $q) use ($token, $workspaceIds, $projectIds, $campaignIds): void {
            if ($this->wholeSpaceOnly($token)) {
                $q->where(fn (Builder $w) => $w->where('scope', 'client')->whereIn('scope_id', $workspaceIds));
            }
            if ($projectIds !== []) {
                $q->orWhere(fn (Builder $w) => $w->where('scope', 'project')->whereIn('scope_id', $projectIds));
            }
            if ($campaignIds !== []) {
                $q->orWhere(fn (Builder $w) => $w->where('scope', 'campaign')->whereIn('scope_id', $campaignIds));
            }
        })->pluck('id')->all();

        if ($linkIds === []) {
            return collect();
        }

        return DriveFile::query()->whereIn('drive_link_id', $linkIds)
            ->orderByDesc('modified_time')
            ->get(['id', 'name', 'mime', 'size', 'web_view_link', 'thumbnail_link', 'modified_time'])
            ->map(function (DriveFile $f): array {
                /** @var array<string,mixed> $row */
                $row = [
                    'id' => (string) $f->getKey(),
                    'source' => 'drive',
                    'name' => $f->name,
                    'mime' => $f->mime,
                    'size' => $f->size,
                    'web_view_link' => $f->web_view_link,
                    'thumbnail_link' => $f->thumbnail_link,
                    'modified_time' => optional($f->modified_time)->toIso8601String(),
                ];

                return $row;
            });
    }

    /** @return array<string,mixed> client-safe campaign: high-level fields + delivery metrics, NO cost fields. */
    private function campaignShape(UnifiedCampaign $c, array $workspaces): array
    {
        // Reuse the SAME metrics engine (MetricsAggregator) the internal surfaces use, scoped to this campaign.
        $engine = $this->metrics->forCampaign((string) $c->getKey());
        $totals = $engine->totals(Carbon::now()->subDays(30), Carbon::now());
        /*
         * OBJECTIVE-RESULT-001 — the campaign's result for ITS objective, from the one table, so the
         * client is not shown a traffic campaign's «النتائج 0». Counts and words only: the cost of a
         * result is money and is never sent here.
         */
        $result = array_intersect_key(
            $engine->resultOfTotals($c->objective === null ? null : (string) $c->objective, $totals, Carbon::now()->subDays(30), Carbon::now()),
            array_flip(['result_key', 'result', 'result_label', 'result_missing_reason', 'result_missing_label', 'result_note']),
        );

        $workspace = $workspaces[(string) $c->client_workspace_id] ?? null;
        $shows = static fn (string $key): bool => $workspace !== null && PortalVisibility::allows($workspace, $key);

        $shape = [
            'id' => (string) $c->getKey(),
            // CP-VISIBILITY-001 — the name is the agency's to show; hidden, the client still gets the
            // objective and status, which describe the campaign without naming it.
            'name' => $shows('campaign_names') ? ($c->client_display_name ?: $c->name) : null,
            'status' => $c->status,
            'objective' => $c->objective,
            'starts_on' => optional($c->starts_on)->toDateString(),
            'ends_on' => optional($c->ends_on)->toDateString(),
            // High-level, client-safe metrics ONLY. Money appears below, and only when the agency has
            // switched it on for this workspace.
            'metrics' => [
                'impressions' => $totals['impressions'] ?? 0,
                'clicks' => $totals['clicks'] ?? 0,
                'conversions' => $totals['conversions'] ?? 0,
                'ctr' => $totals['ctr'] ?? null,
            ] + $result,
        ];

        /*
         * Money, only on the Owner's say-so and only when it is whole. A total with withheld rows is
         * absent (null), never a smaller number: Missing is not Zero, and a client reading 40% of the
         * spend as the spend is a worse answer than none.
         */
        if ($shows('spend')) {
            $shape['spend'] = ((int) ($totals['spend_withheld_rows'] ?? 0)) === 0 ? ($totals['spend'] ?? null) : null;
            $shape['currency'] = ReportingCurrency::DEFAULT;
        }
        if ($shows('revenue')) {
            $shape['revenue'] = ((int) ($totals['revenue_withheld_rows'] ?? 0)) === 0 ? ($totals['revenue'] ?? null) : null;
            $shape['currency'] = ReportingCurrency::DEFAULT;
        }

        return $shape;
    }

    /** @return array<string,mixed> client-safe report + its active-share descriptor (never the raw token). */
    /** @var array<string, array{ar: string, en: string}>|null */
    private ?array $typeLabels = null;

    /**
     * `report.type`'s labels, read once per request.
     *
     * Platform options UNION this tenant's own, which is the rule `TaxonomyService::options()`
     * applies and the same set the agency side of the product reads. So a tenant that renamed
     * «monthly» in its own taxonomy has its client shown that word rather than the platform's, and
     * no other tenant's renaming can reach this reader.
     *
     * A key with no option falls back to the raw value at the call site rather than to an empty
     * pill: an unlabelled new type should read as itself, not as nothing.
     *
     * @return array<string, array{ar: string, en: string}>
     */
    private function typeLabels(): array
    {
        if ($this->typeLabels !== null) {
            return $this->typeLabels;
        }

        /*
         * `withoutGlobalScope` is required, not a shortcut: `TaxonomyOption` carries `TenantScope`,
         * which pins every query to `tenant_id = <current>` — and these rows are the platform's,
         * with a NULL tenant. Left in place the scope returns nothing and every label goes null.
         * `TaxonomyService::options()` drops the same scope for the same reason.
         */
        /* The definition carries the same scope, so `whereHas` would re-apply it to the subquery. */
        $definitionId = TaxonomyDefinition::withoutGlobalScope(TenantScope::class)
            ->where('key', 'report.type')
            ->value('id');

        if ($definitionId === null) {
            return $this->typeLabels = [];
        }

        $tenantId = app(TenantContext::class)->hasTenant()
            ? app(TenantContext::class)->tenantId()
            : null;

        return $this->typeLabels = TaxonomyOption::withoutGlobalScope(TenantScope::class)
            ->where('taxonomy_definition_id', $definitionId)
            ->where(static function (Builder $q) use ($tenantId): void {
                $q->whereNull('tenant_id');
                if ($tenantId !== null) {
                    $q->orWhere('tenant_id', $tenantId);
                }
            })
            ->where('is_active', true)
            ->get(['key', 'label_ar', 'label_en'])
            ->mapWithKeys(static fn (TaxonomyOption $o): array => [
                (string) $o->key => ['ar' => (string) $o->label_ar, 'en' => (string) $o->label_en],
            ])
            ->all();
    }

    private function reportShape(Report $r): array
    {
        /** @var ReportShare|null $share */
        $share = (clone $this->activeShareQuery())->where('report_id', $r->id)->latest('created_at')->first();

        return [
            'id' => (string) $r->getKey(),
            'name' => $r->name,
            'type' => $r->type,
            /*
             * The word the client reads, in both languages, resolved where the taxonomy lives.
             *
             * The portal rendered `type` raw, so a client whose page is Arabic throughout met a bare
             * «monthly» in the middle of it. The labels already exist — `report.type` is a system
             * taxonomy with `label_ar` and `label_en` for every key — but they are reached through a
             * tenant endpoint, and the reader here is a client contact who is not a tenant operator
             * and must not be sent to ask for them. Both languages travel with the row because the
             * locale is the reader's, chosen in their browser, and the server does not know it.
             */
            'type_label_ar' => $this->typeLabels()[$r->type]['ar'] ?? null,
            'type_label_en' => $this->typeLabels()[$r->type]['en'] ?? null,
            'audience' => $r->audience,
            'status' => $r->status,
            'period_start' => optional($r->period_start)->toDateString(),
            'period_end' => optional($r->period_end)->toDateString(),
            'generated_at' => optional($r->generated_at)->toIso8601String(),
            'share' => $share === null ? null : [
                'shared' => true,
                'allow_download' => (bool) $share->allow_download,
                'watermark' => (bool) $share->watermark,
                'expires_at' => optional($share->expires_at)->toIso8601String(),
            ],
        ];
    }

    /** Bind the request-scoped tenant to the token's tenant so tenant-global-scoped models resolve correctly. */
    private function bindTenant(ClientPortalToken $token): void
    {
        $this->tenant->setTenantId((string) $token->tenant_id);
    }

    /**
     * The client-workspace ids this verified client owns, derived from their own requests. Fail-closed: an
     * empty list means the client owns no workspace and therefore no billing/messaging data.
     *
     * @return list<string>
     */
    private function ownedWorkspaceIds(ClientPortalToken $token): array
    {
        /*
         * CP-ARCH-001 — a MEMBERSHIP names its spaces; request rows do not.
         *
         * The list below was derived from the client ids on the contact's requests, which is the token
         * engine's only evidence of reach. For a membership session that made a granted space invisible
         * until somebody had submitted a request under that address: a client invited to their own
         * workspace opened a portal with no campaigns, reports or figures in it. The membership already
         * says which spaces are theirs (and `selectedSpaceId` still narrows to the one in the URL, 404
         * for any other), so that is what is read.
         */
        $reach = $this->identity->reach(request(), $token);
        if ($reach['engine'] === 'membership') {
            $space = $this->selectedSpaceId($token);

            return $space !== null ? (in_array($space, $reach['ids'], true) ? [$space] : []) : array_values($reach['ids']);
        }

        return (clone $this->contactScope($token))
            ->whereNotNull('client_id')
            ->pluck('client_id')
            ->map(fn ($id): string => (string) $id)
            ->unique()->values()->all();
    }

    /**
     * A view-only client user reads and never acts (CP-USERS-001): no approving or paying, no replying, no
     * opening or answering a conversation. An approver or an admin may, and so may the legacy contact engine,
     * whose verified contact has always been the decision maker. Refused with 403 before anything is read.
     */
    private function requireActor(ClientPortalToken $token): void
    {
        abort_if($this->identity->clientRole(request(), $token) === 'client_viewer', 403, 'Your access to this portal is read-only.');
    }

    /**
     * The projects this session is confined to, or null for the whole space (CP-USERS-001).
     *
     * @return list<string>|null
     */
    private function restrictedProjectIds(ClientPortalToken $token): ?array
    {
        return $this->identity->projectReach(request(), $token);
    }

    /**
     * A project-restricted user reads project-attributable things only. Client-wide paperwork — invoices,
     * quotes, conversations — belongs to the whole client, not to one of its projects, so it is not theirs.
     */
    private function wholeSpaceOnly(ClientPortalToken $token): bool
    {
        return $this->restrictedProjectIds($token) === null;
    }

    /**
     * The owned workspaces, keyed by id. Read per call and never remembered: one controller instance serves
     * several sessions in a process (queue, tests, Octane), and a remembered answer is another client's.
     *
     * @return array<string, ClientWorkspace>
     */
    private function ownedWorkspaceModels(ClientPortalToken $token): array
    {
        $ids = $this->ownedWorkspaceIds($token);

        return $ids === [] ? [] : ClientWorkspace::query()->whereIn('id', $ids)->whereNull('archived_at')->get()
            ->keyBy(fn (ClientWorkspace $w): string => (string) $w->getKey())->all();
    }

    /**
     * The owned workspaces for which the agency lets THIS section be seen (CP-VISIBILITY-001).
     *
     * Asked on the server for every reader: a switched-off section is an empty or refused response, not
     * a payload the page chooses not to draw. With several spaces merged, each is judged on its own, so
     * one client's `invoices = off` cannot hide, or reveal, another's.
     *
     * @return list<string>
     */
    private function visibleWorkspaceIds(ClientPortalToken $token, string $section): array
    {
        return array_values(array_map('strval', array_keys(array_filter(
            $this->ownedWorkspaceModels($token),
            static fn (ClientWorkspace $w): bool => PortalVisibility::allows($w, $section),
        ))));
    }

    /**
     * `visibleWorkspaceIds` for sections that belong to the WHOLE client (billing, conversations): empty for
     * a project-restricted user, who is confined to the projects they were given.
     *
     * @return list<string>
     */
    private function wholeClientWorkspaceIds(ClientPortalToken $token, string $section): array
    {
        return $this->wholeSpaceOnly($token) ? $this->visibleWorkspaceIds($token, $section) : [];
    }

    /**
     * The owned workspaces that hide this section — to be excluded from a request-shaped query.
     *
     * @return list<string>
     */
    private function hiddenWorkspaceIds(ClientPortalToken $token, string $section): array
    {
        return array_values(array_map('strval', array_keys(array_filter(
            $this->ownedWorkspaceModels($token),
            static fn (ClientWorkspace $w): bool => ! PortalVisibility::allows($w, $section),
        ))));
    }

    private function ownedQuote(ClientPortalToken $token, string $id): Quote
    {
        $ids = $this->wholeClientWorkspaceIds($token, 'invoices');
        /** @var Quote|null $quote */
        $quote = $ids === [] || ! PortalIdShape::number($id) ? null : Quote::query()->whereIn('client_workspace_id', $ids)->whereKey($id)->first();
        abort_if($quote === null, 404);

        return $quote;
    }

    private function ownedInvoice(ClientPortalToken $token, string $id): Invoice
    {
        $ids = $this->wholeClientWorkspaceIds($token, 'invoices');
        /** @var Invoice|null $invoice */
        $invoice = $ids === [] || ! PortalIdShape::number($id) ? null : Invoice::query()->whereIn('client_workspace_id', $ids)->whereNotIn('status', self::UNISSUED_INVOICE)->whereKey($id)->first();
        abort_if($invoice === null, 404);

        return $invoice;
    }

    private function ownedThread(ClientPortalToken $token, string $id): MessageThread
    {
        $ids = $this->wholeClientWorkspaceIds($token, 'messages');
        /** @var MessageThread|null $thread */
        $thread = $ids === [] || ! PortalIdShape::uuid($id) ? null : MessageThread::query()->whereIn('client_workspace_id', $ids)->whereKey($id)->first();
        abort_if($thread === null, 404);

        return $thread;
    }

    /** @return array<string,mixed> client-safe quote (no tenant/workspace/creator/internal notes). */
    /**
     * The request's selected paid-media service keys — canonical request_services first, jsonb mirror as a
     * fallback.
     *
     * @return list<string>
     */
    private function selectedServiceKeys(ExternalRequest $req): array
    {
        $keys = $req->requestServices()->orderBy('position')->pluck('service_key')->all();
        if ($keys === []) {
            $keys = array_values(array_filter((array) ($req->services ?? []), 'is_string'));
        }

        return $keys;
    }

    private function quoteShape(Quote $q): array
    {
        return [
            'id' => (string) $q->getKey(),
            'number' => $q->number,
            'currency' => $q->currency,
            'subtotal' => (string) $q->subtotal,
            'tax' => (string) $q->tax,
            'tax_treatment' => $q->tax_treatment,
            'discount' => (string) $q->discount,
            'total' => (string) $q->total,
            'line_items' => $q->line_items ?? [],
            'status' => $q->status,
            'valid_until' => optional($q->valid_until)->toDateString(),
            'created_at' => optional($q->created_at)->toIso8601String(),
        ];
    }

    /** @return array<string,mixed> client-safe invoice with derived payment status. */
    private function invoiceShape(Invoice $i): array
    {
        return [
            'id' => (string) $i->getKey(),
            'number' => $i->number,
            'currency' => $i->currency,
            'subtotal' => (string) $i->subtotal,
            'tax' => (string) $i->tax,
            'tax_treatment' => $i->tax_treatment,
            'discount' => (string) $i->discount,
            'total' => (string) $i->total,
            'line_items' => $i->line_items ?? [],
            'amount_paid' => (string) $i->amount_paid,
            'status' => $i->status,
            'payment_status' => $this->invoicePaymentStatus($i),
            'due_date' => optional($i->due_date)->toDateString(),
            'issued_at' => optional($i->issued_at)->toIso8601String(),
            'paid_at' => optional($i->paid_at)->toIso8601String(),
        ];
    }

    private function invoicePaymentStatus(Invoice $i): string
    {
        return match ($i->status) {
            'paid' => 'paid',
            'partially_paid' => 'partially_paid',
            'refunded' => 'refunded',
            'void' => 'void',
            default => 'unpaid',
        };
    }

    /**
     * @return array<string,mixed> client-safe payment. With an unconfigured provider (the Null adapter) the
     *                             state is an HONEST `awaiting_provider_credentials` — never a fake success.
     */
    private function paymentShape(Payment $p): array
    {
        $configured = $this->providers->isConfigured((string) $p->provider);

        return [
            'id' => (string) $p->getKey(),
            'status' => $p->status,
            'amount' => (string) $p->amount,
            'currency' => $p->currency,
            'payment_state' => $configured ? 'processing' : 'awaiting_provider_credentials',
            'message' => $configured
                ? 'Payment session opened.'
                : 'Payment provider not yet configured — no charge was made.',
        ];
    }

    /** @return array<string,mixed> client-safe thread card with the client-side unread count. */
    private function threadShape(MessageThread $t): array
    {
        return [
            'id' => (string) $t->getKey(),
            'subject' => $t->subject,
            'status' => $t->status,
            'last_message_at' => optional($t->last_message_at)->toIso8601String(),
            'unread' => $this->messaging->unreadCountFor($t, 'client'),
        ];
    }

    /** @return array<string,mixed> client-safe message (no internal author user id / tenant). */
    private function messageShape(Message $m): array
    {
        return [
            'id' => (string) $m->getKey(),
            'author_type' => $m->author_type,
            'body' => $m->body,
            'attachments' => $m->attachments,
            'created_at' => optional($m->created_at)->toIso8601String(),
            'read_by_client_at' => optional($m->read_by_client_at)->toIso8601String(),
            // CLIENT-CHAT-001 — the client's own message shows ✓✓ once the team has read it.
            'read_by_team_at' => optional($m->read_by_team_at)->toIso8601String(),
        ];
    }

    /**
     * The actions a client may legitimately take from the current journey stage, grounded in the RequestStage
     * transition map (single source of truth). Purely commercial/self-service actions only.
     *
     * @return list<array<string,string>>
     */
    private function clientActionsFor(RequestStage $stage): array
    {
        $actions = [];
        if (in_array($stage, [RequestStage::ProposalSent, RequestStage::AwaitingClientApproval], true)) {
            $actions[] = ['key' => 'approve_quote', 'label' => 'Approve quote'];
            $actions[] = ['key' => 'reject_quote', 'label' => 'Reject quote'];
        }
        if (in_array($stage, [RequestStage::PaymentPending, RequestStage::PaymentFailed], true)) {
            $actions[] = ['key' => 'pay_invoice', 'label' => 'Pay invoice'];
        }
        if ($stage->canTransitionTo(RequestStage::Cancelled)) {
            $actions[] = ['key' => 'cancel_request', 'label' => 'Cancel request'];
        }

        return $actions;
    }

    // ---- session helpers ----

    private function resolveSession(Request $request): ?ClientPortalToken
    {
        // Browser: httpOnly cookie (auto-sent, never localStorage). Tests/tooling: X-Client-Token header —
        // HARD-gated to non-production so production is cookie-only and the header path cannot be abused live.
        $plain = $request->cookie(self::COOKIE);
        if ((! is_string($plain) || $plain === '') && ! app()->environment('production')) {
            $plain = $request->header('X-Client-Token');
        }
        if (! is_string($plain) || $plain === '') {
            return $this->sessionFromMembership($request);
        }
        /** @var ClientPortalToken|null $token */
        $token = ClientPortalToken::where('token_hash', hash('sha256', $plain))->first();
        if ($token === null || ! $token->isActive()) {
            return $this->sessionFromMembership($request);
        }
        $token->forceFill(['last_used_at' => Carbon::now()])->save();

        return $token;
    }

    /**
     * The OTHER engine: a signed-in user who holds a `ClientPortal` membership (REVIEW-001c).
     *
     * The defect this closes was visible and total. `client@campaignshub.io` signs in, the server
     * answers `portal: "portal"` and sends them to `/portal` — and every endpoint there answered 401,
     * because the portal was gated on the OTP cookie ALONE. `ClientPortalIdentity` was already
     * consulted, but only to narrow the scope of a session a token had already opened, so the engine
     * that "wins" could never be the one that let you in. The product routed an account to a portal
     * it then locked it out of, and no status check could see it: every endpoint was correctly
     * returning 401 to a request that was correctly authenticated.
     *
     * The membership session is expressed as an UNSAVED `ClientPortalToken` so the eighty-odd readers
     * downstream keep one shape to reason about. Three properties make that safe:
     *
     *   - it is never persisted (`exists` stays false), so it cannot appear in `client_portal_tokens`
     *     and cannot move the cutover counter that PORTAL-AUTH-001c is waiting on;
     *   - the tenant comes from the MEMBERSHIP, never from the request, so a portal customer cannot
     *     address another agency's data by asking for it;
     *   - no membership means no session, so this widens nothing for anyone else. A signed-in
     *     advertiser or agency operator still gets 401 here, exactly as before.
     */
    private function sessionFromMembership(Request $request): ?ClientPortalToken
    {
        $user = $request->user();
        if ($user === null) {
            return null;
        }

        /** @var Membership|null $membership */
        $membership = Membership::query()
            ->where('user_id', $user->getKey())
            ->where('portal', Portal::ClientPortal->value)
            ->active()
            ->with('scopes')
            ->first();

        if ($membership === null) {
            return null;
        }

        $session = new ClientPortalToken;
        $session->forceFill([
            'tenant_id' => $membership->tenant_id,
            'contact_email' => $user->email,
            // Only a number the person PROVED they hold. The profile saves any number and merely clears its proof, so an
            // unverified one would match another contact's unconverted requests by their phone and open their thread.
            'contact_phone' => $user->phone_verified_at !== null ? $user->phone : null,
            'expires_at' => null,
            'revoked_at' => null,
        ]);

        return $session;
    }

    /**
     * How many rows the portal's own lists render at once, and the honesty that has to travel with it.
     *
     * Every list below was `->limit(200)->get()` and said nothing about it. The direction is the safe
     * one — newest first, so what a client most likely wants is what they get — but a client with more
     * than two hundred invoices was shown two hundred and told they had two hundred. A ceiling nobody
     * is told about is indistinguishable from the whole truth, which is the same failure the message
     * window had in a sharper form.
     *
     * So the count comes back beside the rows. Reaching PAST the ceiling is deliberately not built
     * here: no client in this product is near it, and four paged lists would be a feature the Owner
     * has not asked for. What changes is that the ceiling can no longer hide — if a client ever meets
     * it, the page says so instead of quietly shortening their history.
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     *
     * @param  Builder<TModel>  $query
     * @return array{rows: \Illuminate\Database\Eloquent\Collection<int, TModel>, total: int, withheld: int}
     */
    private function capped(Builder $query): array
    {
        /* Counted on a clone: `->get()` on the capped builder cannot tell a full page from the end. */
        $total = (clone $query)->toBase()->getCountForPagination();
        /** @var \Illuminate\Database\Eloquent\Collection<int, TModel> $rows */
        $rows = $query->limit(self::LIST_CAP)->get();

        return ['rows' => $rows, 'total' => $total, 'withheld' => max(0, $total - $rows->count())];
    }

    private function requireSession(Request $request): ClientPortalToken
    {
        $token = $this->resolveSession($request);
        abort_if($token === null, 401, 'Please sign in to the client portal.');

        return $token;
    }

    /**
     * @return Builder<ExternalRequest>
     *
     * The single choke point every client-portal read flows through — requests, and through
     * `ownedWorkspaceIds()` the quotes, invoices, messages, files, campaigns and reports as well.
     *
     * Narrowing the SELECTED CLIENT SPACE here rather than at each of those call sites is deliberate:
     * a contact can be named on more than one of an agency's clients (a marketing lead covering two
     * brands), and merging their spaces would show one client's invoices beside another's. One filter
     * in one place cannot be forgotten in the eighth reader someone adds later.
     */
    private function contactScope(ClientPortalToken $token)
    {
        $space = $this->selectedSpaceId($token);

        // PORTAL-AUTH-001 step 3. The reach now comes from the identity resolver, which prefers the
        // MEMBERSHIP and falls back to the token for sessions opened before the cutover. Filtering on
        // the resulting client ids — rather than re-deriving them from contact columns — is what
        // makes membership scope the single source of isolation.
        //
        // `whereIn` on an EMPTY list matches nothing, which is the correct fail-closed answer: a
        // membership with no scope reaches nothing, and must never be read as "everything".
        $reach = $this->identity->reach(request(), $token);

        return ExternalRequest::query()
            ->where('tenant_id', $token->tenant_id)
            ->where(function ($q) use ($reach, $space, $token): void {
                $q->whereIn('client_id', $space !== null ? [$space] : $reach['ids']);

                // A request submitted but not yet converted has NO client space, and scope alone
                // would hide it — from the person who submitted it. That is the "no lost requests"
                // line: it is theirs by the contact detail they used, and always has been. Inside a
                // chosen space it stays hidden, because it belongs to no space yet.
                if ($space === null) {
                    $q->orWhere(function ($inner) use ($token): void {
                        $inner->whereNull('client_id')->where(function ($c) use ($token): void {
                            if ($token->contact_email) {
                                $c->orWhereRaw('lower(contact_email) = ?', [Str::lower($token->contact_email)]);
                            }
                            if ($token->contact_phone) {
                                $c->orWhere('contact_phone', $token->contact_phone);
                            }
                        });
                    });
                }
            });
    }

    /**
     * The client space this request is confined to, or null for "everything this contact reaches".
     *
     * The slug arrives from the caller, so it is resolved against the spaces the CONTACT actually
     * owns — never trusted. An unknown or unowned slug aborts with 404 rather than falling back to
     * the unfiltered view: silently widening on a bad slug is how one client ends up reading another's
     * space, and a 404 tells a prober nothing about whether that space exists.
     */
    private function selectedSpaceId(ClientPortalToken $token): ?string
    {
        $raw = request()->header('X-Client-Space') ?? request()->query('space', '');

        // `?space[]=a&space[]=b` is an array. It is no slug of this contact's, and casting it would be a 500 («Array to string»), which is a
        // different answer from the 404 every other slug that is not theirs gets.
        abort_unless(is_string($raw), 404);

        $slug = trim($raw);

        if ($slug === '') {
            return null;
        }

        // Memoised per request: contactScope() is called many times and this must not re-query, nor
        // recurse (ownedSpaces() reads requests directly, not through contactScope()).
        return $this->resolvedSpaceIds[$slug] ??= (function () use ($token, $slug): string {
            // `ClientWorkspace` carries the tenant global scope, and not every portal endpoint has
            // bound the tenant by the time the FIRST read runs. Without this the lookup matched
            // nothing and a space the contact genuinely owns came back 404 — the isolation failing
            // in the safe direction, but failing all the same. Live review caught it; the tests did
            // not, because their setUp had already bound a tenant for the whole case.
            $this->bindTenant($token);

            $space = ClientWorkspace::query()
                ->where('tenant_id', $token->tenant_id)
                ->where('slug', $slug)
                ->whereIn('id', $this->contactOwnedWorkspaceIds($token))
                ->first();

            abort_if($space === null, 404);

            return (string) $space->getKey();
        })();
    }

    /**
     * GET /client/branding — the agency's brand, as this client's space should show it (AGENCY-005).
     *
     * The space is resolved from the caller's OWN session, never from a parameter: asking for another
     * agency's branding is not expressible here, let alone permitted. With no space selected the
     * tenant's own brand answers, which is the correct fallback for the merged view.
     *
     * `white_label_requested` is named for what it is — a stored preference. Whether an agency MAY
     * hide the platform's name is a subscription question decided elsewhere, and a field called
     * `white_label` would read as an entitlement this endpoint is in no position to grant.
     */
    public function branding(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        /*
         * With one space and none selected, the one space IS the answer.
         *
         * A contact who reaches a single client is deliberately never asked to choose (see
         * `spaces()`), so they live on the spaceless `/client/*` routes — and branding, alone among
         * the readers, treated "no slug in the URL" as "no client", answering with the tenant's brand.
         * The visible result was a portal that greeted the client by name on its home page and called
         * itself «CampaignsHub» on every other one.
         *
         * This narrows nothing and widens nothing: it resolves the same single id the rest of the
         * portal is already scoped to. With two or more reachable spaces the merged view still gets
         * the tenant brand, which remains correct — no one brand may stand for the others.
         */
        [$scope, $spaceId] = $this->brandingScope($token);

        $assets = app(BrandingService::class)->resolve($scope, $spaceId, BrandingSpec::THEME_ANY);
        $settings = BrandingSetting::query()
            ->where('scope', $scope)
            ->where('scope_id', $spaceId)
            ->first();

        $space = $spaceId === null ? null : ClientWorkspace::query()->whereKey($spaceId)->first();

        return response()->json(['data' => [
            'space' => $space === null ? null : ['name' => $space->name, 'slug' => $space->slug],
            'colors' => $settings?->colors ?? [],
            'fonts' => $settings?->fonts ?? [],
            'white_label_requested' => (bool) ($settings?->white_label ?? false),
            /*
             * The portal's OWN logo route, not the Branding Center's.
             *
             * This handed the client `branding/assets/{id}/file`, which sits behind
             * `auth:sanctum` + `portal:app,agency`. A portal contact holds a cookie session tied to a
             * verified contact and is not a Sanctum user, so that URL answered 401 — to the one
             * audience it was being handed to. The portal header renders `<img src>` from it and
             * skips its own fallback precisely BECAUSE a logo exists, so an agency that uploaded a
             * client logo got a broken image where the brand should be. Verified: the probe that
             * followed this URL with a real portal session came back 401.
             *
             * The replacement carries a `kind`, never an id. `kind` is one of a fixed list and
             * selects among the assets THIS session's own space already resolves to, so there is
             * nothing tenant-identifying to manipulate — the same shape the shared-report logo route
             * uses, and for the same reason.
             */
            'logos' => collect($assets)->map(fn (BrandingAsset $a, string $kind) => [
                'kind' => $kind,
                'url' => route('api.v1.client.branding.logo', ['kind' => $kind]),
            ])->values()->all(),
        ]]);
    }

    /**
     * GET /client/branding/logo?kind=… — the bytes behind the URL `branding()` hands out.
     *
     * There is no asset id in this request, by construction. `kind` names one of a fixed list of
     * roles and picks among the assets this session's own space already resolves to, so the only
     * thing a client can change by editing the URL is which of THEIR OWN logos they receive. That is
     * the same guarantee the shared-report logo route gives, arrived at the same way: the scope comes
     * from the session, never from a parameter.
     *
     * An unknown kind, or a kind this space has no asset for, is a 404 — not a fallback to somebody
     * else's mark, and not a 200 with no bytes.
     */
    public function brandingLogo(Request $request): StreamedResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        $kind = $request->string('kind')->toString();
        abort_unless(in_array($kind, BrandingSpec::KINDS, true), 404);

        [$scope, $spaceId] = $this->brandingScope($token);

        $asset = app(BrandingService::class)->resolve($scope, $spaceId, BrandingSpec::THEME_ANY)[$kind] ?? null;
        abort_unless($asset instanceof BrandingAsset, 404);
        abort_unless(Storage::disk($asset->disk)->exists($asset->path), 404);

        return Storage::disk($asset->disk)->download(
            $asset->path,
            $kind.'.'.($asset->mime === 'image/svg+xml' ? 'svg' : 'png'),
        );
    }

    /**
     * The branding scope for this session — resolved ONCE, for the payload and the bytes alike.
     *
     * With one space and none selected, the one space IS the answer. A contact who reaches a single
     * client is deliberately never asked to choose (see `spaces()`), so they live on the spaceless
     * `/client/*` routes — and branding, alone among the readers, treated "no slug in the URL" as
     * "no client", answering with the tenant's brand. The visible result was a portal that greeted
     * the client by name on its home page and called itself «CampaignsHub» on every other one.
     *
     * This narrows nothing and widens nothing: it resolves the same single id the rest of the portal
     * is already scoped to. With two or more reachable spaces the merged view still gets the tenant
     * brand, which remains correct — no one brand may stand for the others.
     *
     * Shared rather than duplicated because the name and the logo must come from the SAME space. Two
     * copies of this rule is how a portal ends up showing one client's mark above another's name.
     *
     * @return array{0: string, 1: string|null}
     */
    private function brandingScope(ClientPortalToken $token): array
    {
        $spaceId = $this->selectedSpaceId($token);

        if ($spaceId === null) {
            // The membership-aware list, not the one derived from request rows: an invited client
            // with no requests yet still has exactly one space, and still has a name.
            $reachable = $this->contactOwnedWorkspaceIds($token);
            $spaceId = count($reachable) === 1 ? $reachable[0] : null;
        }

        return [$spaceId === null ? 'tenant' : 'client', $spaceId];
    }

    /**
     * GET /client/spaces — the client spaces this contact may enter.
     *
     * A contact with one space is not asked to choose; a contact with several must be, because the
     * alternative is a merged view in which they cannot tell which brand a figure belongs to.
     */
    public function spaces(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        $ids = $this->contactOwnedWorkspaceIds($token);

        $spaces = $ids === [] ? collect() : ClientWorkspace::query()
            ->whereIn('id', $ids)->whereNull('archived_at')->orderBy('name')->get();

        return response()->json(['data' => [
            'spaces' => $spaces->map(fn (ClientWorkspace $c) => [
                'id' => (string) $c->getKey(),
                'slug' => (string) $c->slug,
                'name' => (string) $c->name,
            ])->values()->all(),
        ]]);
    }

    /**
     * GET /client/overview — the client's portfolio on the canonical numbers (CP-DASH-001).
     *
     * One space at a time: a portfolio that merged two clients' figures would be the cross-client
     * leak the spaces exist to prevent, so a contact on several spaces must choose one (422 until
     * they do) and a space the agency has switched `dashboard` off for answers 403.
     */
    public function overview(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        $models = $this->ownedWorkspaceModels($token);
        abort_if($models === [], 404);
        abort_if(count($models) > 1, 422, 'Choose a client space first.');

        /** @var ClientWorkspace $workspace */
        $workspace = array_values($models)[0];
        abort_unless(PortalVisibility::allows($workspace, 'dashboard'), 403, 'The dashboard is not available for this space.');

        $to = $request->filled('to') ? Carbon::parse($request->string('to')->toString()) : Carbon::today();
        $from = $request->filled('from') ? Carbon::parse($request->string('from')->toString()) : $to->copy()->subDays(29);
        abort_if($from->gt($to) || $from->diffInDays($to) > 366, 422, 'Choose a period of at most a year.');

        return response()->json(['data' => app(PortalOverview::class)->for($workspace, $from->startOfDay(), $to->startOfDay(), $this->restrictedProjectIds($token))]);
    }

    /**
     * GET /client/audience — AUDIENCE-001: the audience of this space's projects, under the performance dashboard.
     *
     * Two switches, both the agency's: the dashboard and the audience (off until switched on). The reading is the
     * client-facing one — no money, no campaign or ad-set names, no internal ids — for the projects this contact may
     * reach (a project-restricted user reads only theirs). Each project is its own reading: projects are never added.
     */
    public function audience(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        $models = $this->ownedWorkspaceModels($token);
        abort_if($models === [], 404);
        abort_if(count($models) > 1, 422, 'Choose a client space first.');

        /** @var ClientWorkspace $workspace */
        $workspace = array_values($models)[0];
        abort_unless(PortalVisibility::allows($workspace, 'dashboard') && PortalVisibility::allows($workspace, 'audience'), 403, 'The audience is not available for this space.');
        $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d']]);

        $to = $request->filled('to') ? Carbon::parse($request->string('to')->toString()) : Carbon::today();
        $from = $request->filled('from') ? Carbon::parse($request->string('from')->toString()) : $to->copy()->subDays(29);
        abort_if($from->gt($to) || $from->diffInDays($to) > 366, 422, 'Choose a period of at most a year.');

        $only = $this->restrictedProjectIds($token);
        $projects = Project::query()->live()->where('client_workspace_id', $workspace->getKey()) // PROJECT-LIFECYCLE-001
            ->when($only !== null, fn ($q) => $q->whereIn('id', $only))
            ->orderBy('name')->get(['id', 'name', 'tenant_id']);

        $out = [];
        foreach ($projects as $project) {
            $reading = app(AudienceCenter::class)->build((string) $project->tenant_id, (string) $project->getKey(), $from->copy()->startOfDay(), $to->copy()->startOfDay(), clientFacing: true, hideMoney: true);
            unset($reading['capabilities']);
            // No internal identifiers on a client's screen.
            $reading['targeting']['items'] = array_map(static function (array $i): array {
                unset($i['ad_set_id']);

                return $i;
            }, $reading['targeting']['items']);
            $out[] = ['project' => ['id' => (string) $project->getKey(), 'name' => (string) $project->name], 'reading' => $reading];
        }

        return response()->json(['data' => ['period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()], 'projects' => $out]]);
    }

    /**
     * GET /client/visibility — what the agency lets THIS client see and do, per space (CP-VISIBILITY-001).
     *
     * Handed to the front end so navigation matches the server, and for nothing else: every reader above
     * has already enforced the same map, so a client who ignores this answer gains nothing.
     */
    public function visibility(Request $request): JsonResponse
    {
        $token = $this->requireSession($request);
        $this->bindTenant($token);

        $ids = $this->ownedWorkspaceIds($token);
        $spaces = $ids === [] ? collect() : ClientWorkspace::query()->whereIn('id', $ids)->whereNull('archived_at')->orderBy('name')->get();

        return response()->json(['data' => ['spaces' => $spaces->map(fn (ClientWorkspace $w) => [
            'slug' => (string) $w->slug,
            'mode' => (string) $w->mode,
            'visibility' => PortalVisibility::visibilityFor($w),
            'capabilities' => PortalVisibility::capabilitiesFor($w),
        ])->values()->all()]]);
    }

    /**
     * Every client workspace this contact owns, IGNORING the selected space — the list a space can be
     * chosen from. Kept separate from `ownedWorkspaceIds()`, which is narrowed by that selection.
     *
     * @return list<string>
     */
    private function contactOwnedWorkspaceIds(ClientPortalToken $token): array
    {
        // A membership session's spaces are the ones the MEMBERSHIP names, not the ones that happen to
        // have a request carrying this person's email (REVIEW-001c). Deriving them from request rows
        // showed an invited client-portal user an empty portal until somebody submitted a request
        // under their address — the space they were explicitly granted was not in the list.
        $reach = $this->identity->reach(request(), $token);
        if ($reach['engine'] === 'membership') {
            return $reach['ids'];
        }

        return ExternalRequest::query()
            ->where('tenant_id', $token->tenant_id)
            ->where(function ($q) use ($token) {
                if ($token->contact_email) {
                    $q->orWhereRaw('lower(contact_email) = ?', [Str::lower($token->contact_email)]);
                }
                if ($token->contact_phone) {
                    $q->orWhere('contact_phone', $token->contact_phone);
                }
            })
            ->whereNotNull('client_id')
            ->pluck('client_id')->map(fn ($id): string => (string) $id)->unique()->values()->all();
    }

    /**
     * The requests this client may see: the contact's scope, minus any workspace whose agency has switched
     * the `requests` section off. A request not yet converted has no workspace and stays the submitter's.
     *
     * @return Builder<ExternalRequest>
     */
    private function requestScope(ClientPortalToken $token)
    {
        $hidden = $this->hiddenWorkspaceIds($token, 'requests');

        $restricted = $this->restrictedProjectIds($token);

        return $this->contactScope($token)->when(
            $restricted !== null,
            static fn ($q) => $q->whereIn('project_id', $restricted),
        )->when(
            $hidden !== [],
            static fn ($q) => $q->where(static fn ($w) => $w->whereNull('client_id')->orWhereNotIn('client_id', $hidden)),
        );
    }

    private function resolveOwnedRequest(ClientPortalToken $token, string $reference): ExternalRequest
    {
        /** @var ExternalRequest|null $req */
        $req = (clone $this->requestScope($token))->with(['type', 'status'])->where('reference', $reference)->first();
        abort_if($req === null, 404); // not this client's request → 404 (non-revealing)

        return $req;
    }

    /**
     * What became of a request, in terms the person who made it can use.
     *
     * CLIENT-REPORT-ENTITY-BOUNDARY-001 — this carried the campaign's internal name and its
     * campaign-management status («Meta — Lead Gen (burner)», «paused») into the client portal. The
     * name is the agency's own container, and the status is a state the client neither sets nor
     * acts on: seeing «paused» there invites a question the portal cannot answer.
     *
     * The PROJECT is theirs and stays. «Your request is now in delivery, under Nakheel — Sales» is
     * the whole answer the screen was for.
     *
     * @return array<string,mixed>|null the resulting project after conversion, or null
     */
    private function conversionResult(ExternalRequest $req): ?array
    {
        $row = DB::table('request_conversions')
            ->where('external_request_id', $req->id)->where('status', 'completed')->first();
        if ($row === null) {
            return null;
        }
        $project = $row->project_id ? DB::table('projects')->where('id', $row->project_id)->value('name') : null;

        return [
            'converted' => true,
            'project_name' => $project,
        ];
    }

    private function progress(string $statusKey): int
    {
        return match ($statusKey) {
            'new' => 15, 'triage', 'reviewing' => 35, 'information_requested' => 45,
            'approved', 'accepted' => 60, 'in_progress' => 75, 'delivered', 'completed' => 100,
            'rejected', 'cancelled' => 100, default => 30,
        };
    }

    private function normalize(string $channel, string $destination): string
    {
        $destination = trim($destination);
        if ($channel === 'email') {
            return Str::lower($destination);
        }

        return PhoneNumber::normalise($destination) ?? $destination;
    }

    private function verificationOwnerKey(Request $request): string
    {
        $csrf = $request->cookie('XSRF-TOKEN');
        $identity = is_string($csrf) && $csrf !== ''
            ? hash('sha256', rawurldecode($csrf))
            : hash('sha256', (string) $request->ip().'|'.(string) $request->userAgent());

        return 'portal-login:'.$identity;
    }
}
