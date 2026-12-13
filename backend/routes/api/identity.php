<?php

declare(strict_types=1);

use App\Domains\Access\Http\Controllers\MyAccessController;
use App\Domains\Accounts\Http\Controllers\RegistrationController;
use App\Domains\Agency\Http\Controllers\RoleDashboardController;
use App\Domains\Agency\Http\Controllers\RoleDashboardPerformanceController;
use App\Domains\Agency\Http\Controllers\RoleDashboardWatchController;
use App\Domains\Agents\Http\Controllers\McpController;
use App\Domains\Agents\Http\Controllers\McpOAuthController;
use App\Domains\Agents\Http\Controllers\McpTokenController;
use App\Domains\Agents\Http\Middleware\McpAuthChallenge;
use App\Domains\AI\Http\Controllers\MyAiKeyController;
use App\Domains\Identity\Http\Controllers\AuthController;
use App\Domains\Identity\Http\Controllers\EmailVerificationController;
use App\Domains\Identity\Http\Controllers\InvitationController;
use App\Domains\Identity\Http\Controllers\MeController;
use App\Domains\Identity\Http\Controllers\OAuthController;
use App\Domains\Identity\Http\Controllers\OAuthPendingLinkController;
use App\Domains\Identity\Http\Controllers\OnboardingController;
use App\Domains\Identity\Http\Controllers\PhoneConfirmationController;
use App\Domains\Identity\Http\Controllers\PhoneSignInController;
use App\Domains\Identity\Http\Controllers\TwoFactorChallengeController;
use App\Domains\Identity\Http\Controllers\TwoFactorSettingsController;
use App\Domains\Identity\Http\Controllers\UserController;
use App\Domains\Identity\Http\Controllers\WorkspaceTwoStepController;
use App\Domains\Legal\Http\Controllers\ConsentController;
use App\Domains\Tenancy\Http\Controllers\MembershipController;
use Illuminate\Cookie\Middleware\AddQueuedCookiesToResponse;
use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Facades\Route;

/*
| Identity & authentication endpoints (Sanctum).
| Public: register, login. Authenticated: current user, logout.
*/

Route::prefix('auth')->name('auth.')->group(function (): void {
    /*
     * SIGNUP-002 — applying is not the same as having an account.
     *
     * `register` no longer creates a tenant, a workspace, a user or a membership. It records an
     * application and issues a verification challenge; everything downstream depends on the
     * registration policy for the chosen plan. The endpoints below it are how an applicant, who by
     * definition has no session, answers those challenges and reads where they stand.
     *
     * All public, all rate limited, and none of them able to advance an application on its own —
     * each records a fact and lets `AdvanceRegistration` decide what follows.
     */
    Route::post('/register', [RegistrationController::class, 'store'])->name('register')
        ->middleware('throttle:registration');
    Route::get('/registration-policy', [RegistrationController::class, 'publicPolicy'])->name('registration-policy')
        ->middleware('throttle:60,1');
    Route::prefix('registration')->name('registration.')->group(function (): void {
        Route::post('/verify-email', [RegistrationController::class, 'verifyEmail'])->name('verify-email')
            ->middleware('throttle:otp-check');
        Route::get('/{registration}', [RegistrationController::class, 'show'])->name('show')
            ->middleware('throttle:60,1');
        Route::post('/{registration}/verify-mobile', [RegistrationController::class, 'verifyMobile'])
            ->name('verify-mobile')->middleware('throttle:otp-check');
        /*
         * Keyed by the APPLICATION, not by the address it is asked from — SIGNUP-THROTTLE-001.
         * A literal `throttle:6,1` here made six resends a minute a budget shared by everybody behind
         * one IP, which on any office or carrier NAT is a stranger's problem, not the applicant's.
         */
        Route::post('/{registration}/resend', [RegistrationController::class, 'resend'])->name('resend')
            ->middleware('throttle:registration-resend');
    });

    Route::post('/login', [AuthController::class, 'login'])->name('login')
        ->middleware('throttle:auth-login');

    /*
     * LOGIN-PATHS-001 — the mobile-number path.
     *
     * Its own endpoints rather than the client portal's, because `/client/login/verify` opens a
     * PORTAL session: pointing a platform user's phone at it would have signed them into a space
     * they hold nothing in, and the page would have looked like it worked.
     *
     * `start` is throttled per destination AND per IP (`otp-request`), which is what bounds the cost
     * of answering identically for numbers nobody holds — the property that keeps this from being a
     * directory of who has an account here.
     */
    Route::post('/phone/start', [PhoneSignInController::class, 'start'])->name('phone.start')
        ->middleware('throttle:otp-request');
    Route::post('/phone/verify', [PhoneSignInController::class, 'verify'])->name('phone.verify')
        ->middleware('throttle:otp-check');

    /*
     * TWO-STEP-001 — answering the second step. Public, because the person is not signed in yet; the authorisation is the
     * pending state the first step left in THIS browser's session. `otp-check` bounds an address; the controller bounds the
     * pending step (five wrong answers) and the account (ten per fifteen minutes). Sending a code spends `otp-request`.
     */
    Route::prefix('/two-factor')->name('two-factor.')->group(function (): void {
        Route::get('/', [TwoFactorChallengeController::class, 'show'])->name('show')->middleware('throttle:60,1');
        Route::post('/send', [TwoFactorChallengeController::class, 'send'])->name('send')->middleware('throttle:otp-request');
        Route::post('/verify', [TwoFactorChallengeController::class, 'verify'])->name('verify')->middleware('throttle:otp-check');
        Route::delete('/', [TwoFactorChallengeController::class, 'cancel'])->name('cancel');
    });

    Route::post('/forgot-password', [AuthController::class, 'forgotPassword'])->name('forgot-password')
        ->middleware('throttle:6,1');
    /*
     * Public, because somebody resetting a password cannot sign in — that is what they are here for.
     * The token in the body is the authorisation. Throttled like an OTP check: it is the one endpoint
     * where guessing has a payoff, and `PasswordResetService` answers every failure identically so a
     * caller learns nothing from the attempt except that it did not work.
     */
    Route::post('/reset-password', [AuthController::class, 'resetPassword'])->name('reset-password')
        ->middleware('throttle:otp-check');
    // Personal Access Token issuance for non-browser API clients only.
    Route::post('/tokens', [AuthController::class, 'issueToken'])->name('tokens')
        ->middleware('throttle:6,1');

    /*
     * Social sign-in (LOGIN-004). `providers` is public so the sign-in page can use each provider's
     * real state — Live, or Awaiting Credentials — and omit an action that cannot work. `start` and
     * `callback` are public too: they ARE the sign-in.
     */
    Route::get('/oauth/providers', [OAuthController::class, 'providers'])->name('oauth.providers');

    /*
     * `start` and `callback` need a SESSION of their own, stated explicitly here.
     *
     * The PKCE verifier, `state` and `nonce` are minted by `start` and read back by `callback`, and
     * the session is where they live — anywhere else and they would have to travel through the
     * browser, which defeats all three. Sanctum's stateful middleware is not enough on its own: it
     * only engages for requests whose Origin matches the SPA, and the callback arrives as a
     * top-level navigation FROM THE PROVIDER with no such header.
     */
    Route::middleware([
        EncryptCookies::class,
        AddQueuedCookiesToResponse::class,
        StartSession::class,
        'throttle:20,1',
    ])->group(function (): void {
        Route::post('/oauth/{provider}/start', [OAuthController::class, 'start'])->name('oauth.start');
        Route::get('/oauth/identities', [OAuthController::class, 'identities'])
            ->middleware('auth:sanctum')->name('oauth.identities');
        Route::post('/oauth/{provider}/link', [OAuthController::class, 'linkStart'])
            ->middleware(['auth:sanctum', 'throttle:10,1'])->name('oauth.link');
        /*
         * LOGIN-004 — linking a Google account in place, after proof. The pending link lives in THIS browser's session, so these
         * need the session the callback wrote it to. `password` spends the sign-in form's own `auth-login` allowance; the mailed
         * link is checked like any other one-time code.
         */
        Route::prefix('/oauth/pending-link')->name('oauth.pending-link.')->group(function (): void {
            Route::get('/', [OAuthPendingLinkController::class, 'show'])->name('show');
            Route::post('/password', [OAuthPendingLinkController::class, 'password'])
                ->middleware('throttle:auth-login')->name('password');
            Route::post('/email', [OAuthPendingLinkController::class, 'email'])
                ->middleware('throttle:6,1')->name('email');
            Route::post('/confirm-email', [OAuthPendingLinkController::class, 'confirmEmail'])
                ->middleware('throttle:otp-check')->name('confirm-email');
            Route::delete('/', [OAuthPendingLinkController::class, 'destroy'])->name('destroy');
        });
        // Apple posts the callback back as a form when scopes are requested; Google uses GET.
        Route::match(['get', 'post'], '/oauth/{provider}/callback', [OAuthController::class, 'callback'])
            ->name('oauth.callback');
    });

    // Email verification — verify is public (the link carries the token); resend is authenticated.
    Route::post('/email/verify', [EmailVerificationController::class, 'verify'])->name('email.verify')
        ->middleware('throttle:otp-check');
    Route::post('/email/resend', [EmailVerificationController::class, 'resend'])->name('email.resend')
        ->middleware(['auth:sanctum', 'throttle:6,1']);

    Route::middleware(['auth:sanctum', 'tenant'])->group(function (): void {
        Route::get('/me', [AuthController::class, 'me'])->name('me');
        Route::post('/logout', [AuthController::class, 'logout'])->name('logout');

        // ADR 0002 — the portal/workspace switcher. `index` answers "where may I go?"; `switch`
        // changes the active membership. Both derive everything from the authenticated user, so
        // neither can be used to enumerate or reach another person's workspaces.
        Route::get('/memberships', [MembershipController::class, 'index'])->name('memberships.index');
        Route::post('/memberships/switch', [MembershipController::class, 'switch'])->name('memberships.switch')
            ->middleware('throttle:30,1');
    });
});

// Workspace invitations — public preview/accept + authorized invite/list.
Route::prefix('invitations')->name('invitations.')->group(function (): void {
    Route::get('/{token}', [InvitationController::class, 'preview'])->name('preview')->middleware('throttle:30,1');
    Route::post('/accept', [InvitationController::class, 'accept'])->name('accept')->middleware('throttle:10,1');
    Route::post('/accept-existing', [InvitationController::class, 'acceptExisting'])->name('accept-existing')->middleware(['auth:sanctum', 'throttle:10,1']);
});
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency'])->prefix('app/team/invitations')->name('app.team.invitations.')->group(function (): void {
    Route::get('/', [InvitationController::class, 'index'])->name('index');
    Route::post('/', [InvitationController::class, 'store'])->name('store')->middleware('throttle:20,1');
});

// Resumable onboarding wizard (authenticated + tenant-scoped).
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency,influencers'])->prefix('onboarding')->name('onboarding.')->group(function (): void {
    Route::get('/state', [OnboardingController::class, 'state'])->name('state');
    Route::post('/account-type', [OnboardingController::class, 'accountType'])->name('account-type');
    Route::post('/service', [OnboardingController::class, 'service'])->name('service');
    Route::post('/workspace', [OnboardingController::class, 'workspace'])->name('workspace');
    Route::post('/first-client', [OnboardingController::class, 'firstClient'])->name('first-client');
    Route::post('/first-project', [OnboardingController::class, 'firstProject'])->name('first-project');
    Route::post('/complete', [OnboardingController::class, 'complete'])->name('complete');
});

// The signed-in user's own account (self-only; no user id is ever accepted from the client).
/*
 * MCP-SERVER-001 — CampaignsHub as an MCP server (Streamable HTTP, JSON-RPC). Authenticated by the person's own token and
 * resolved to their workspace like any other request; the controller refuses any project they cannot see.
 */
Route::middleware([McpAuthChallenge::class, 'auth:sanctum', 'tenant'])->group(function (): void {
    Route::post('/mcp', [McpController::class, 'handle'])->middleware('throttle:120,1')->name('mcp');
    Route::get('/mcp', [McpController::class, 'stream'])->name('mcp.stream');
});

/*
 * MCP-OAUTH-001 — «Add custom connector» in Claude or ChatGPT: discovery, self-registration, sign-in and tokens. The edge maps
 * mcp.campaignshub.io's /.well-known/*, /register, /authorize and /token onto these. Public by design (they ARE the sign-in);
 * only `approve` needs the signed-in person, and it is their press of «سماح».
 */
Route::prefix('mcp/oauth')->name('mcp.oauth.')->group(function (): void {
    Route::get('/protected-resource', [McpOAuthController::class, 'protectedResource'])->middleware('throttle:120,1')->name('protected-resource');
    Route::get('/metadata', [McpOAuthController::class, 'metadata'])->middleware('throttle:120,1')->name('metadata');
    Route::post('/register', [McpOAuthController::class, 'register'])->middleware('throttle:20,1')->name('register');
    Route::get('/authorize', [McpOAuthController::class, 'authorizeRequest'])->middleware('throttle:60,1')->name('authorize');
    Route::post('/token', [McpOAuthController::class, 'token'])->middleware('throttle:60,1')->name('token');
    Route::get('/clients/{clientId}', [McpOAuthController::class, 'show'])->middleware('throttle:60,1')->name('client');
    Route::post('/approve', [McpOAuthController::class, 'approve'])->middleware(['auth:sanctum', 'tenant', 'throttle:20,1'])->name('approve');
});

Route::middleware(['auth:sanctum', 'tenant'])->prefix('me')->name('me.')->group(function (): void {
    Route::get('/', [MeController::class, 'show'])->name('show');
    // ACCESS-SECTIONS-001 — the signed-in member's effective role, sections and clients, from the one resolver.
    Route::get('/access', MyAccessController::class)->name('access');
    // ROLE-DASHBOARD-001 — the landing page per role, server-filtered to the member's reach (agency and advertiser portals).
    Route::get('/dashboard', RoleDashboardController::class)->middleware('portal:app,agency')->name('dashboard');
    // DASH-PERF-SPLIT-001 — the performance panels, read on their own so the page is not held for them.
    Route::get('/dashboard/performance', RoleDashboardPerformanceController::class)->middleware('portal:app,agency')->name('dashboard.performance');
    // WATCH-BOARD-001 — the follow-up board: best and weakest campaigns and content of every platform, per client.
    Route::get('/dashboard/watch', RoleDashboardWatchController::class)->middleware('portal:app,agency')->name('dashboard.watch');
    // MCP-SERVER-001 — the person's own tokens for connecting Claude, Gemini or ChatGPT; each shown once, listed and revocable.
    Route::get('/mcp-tokens', [McpTokenController::class, 'index'])->name('mcp-tokens.index');
    Route::post('/mcp-tokens', [McpTokenController::class, 'store'])->middleware('throttle:10,1')->name('mcp-tokens.store');
    Route::delete('/mcp-tokens/{id}', [McpTokenController::class, 'destroy'])->name('mcp-tokens.destroy');
    // MCP-TIER-001 — raise or lower a connection's tier from the signed-in page, without removing the app.
    Route::put('/mcp-tokens/{id}/access', [McpTokenController::class, 'access'])->middleware('throttle:20,1')->name('mcp-tokens.access');
    // AI-PERSONAL-KEY-001 — the person's own AI key for «مساعدك»: theirs in every workspace and on WhatsApp, nobody else's.
    Route::get('/ai-key', [MyAiKeyController::class, 'show'])->name('ai-key.show');
    Route::put('/ai-key', [MyAiKeyController::class, 'save'])->middleware('throttle:20,1')->name('ai-key.save');
    Route::delete('/ai-key', [MyAiKeyController::class, 'destroy'])->middleware('throttle:20,1')->name('ai-key.destroy');
    Route::post('/ai-key/test', [MyAiKeyController::class, 'test'])->middleware('throttle:10,1')->name('ai-key.test');
    Route::patch('/profile', [MeController::class, 'updateProfile'])->name('profile.update');
    Route::get('/sessions', [MeController::class, 'sessions'])->name('sessions');

    /*
     * AUTH-PHONE-001 — proving the mobile number, from Account security.
     *
     * A proved number is a SIGN-IN credential, so these carry the same throttles the sign-in code
     * paths do rather than the gentler profile ones: `otp-request` to send, `otp-check` to answer.
     * `show` is a read and needs only the general limit.
     */
    Route::get('/phone', [PhoneConfirmationController::class, 'show'])->name('phone.show');
    Route::post('/phone/start', [PhoneConfirmationController::class, 'start'])->name('phone.start')
        ->middleware('throttle:otp-request');
    Route::post('/phone/confirm', [PhoneConfirmationController::class, 'confirm'])->name('phone.confirm')
        ->middleware('throttle:otp-check');
    Route::delete('/phone', [PhoneConfirmationController::class, 'revoke'])->name('phone.revoke')
        ->middleware('throttle:6,1');

    /*
     * TWO-STEP-001 — the person's own second-step methods. Codes are sent under `otp-request` and checked under `otp-check`,
     * like every other code; removing a method or turning the step off needs the password or a valid code again.
     */
    Route::prefix('two-factor')->name('two-factor.')->group(function (): void {
        // TWO-STEP-WORKSPACE-REQUIRE-001 — read by every member (the banner), changed by the workspace owner alone.
        Route::get('/workspace', [WorkspaceTwoStepController::class, 'show'])->name('workspace.show');
        Route::put('/workspace', [WorkspaceTwoStepController::class, 'update'])->name('workspace.update')->middleware('throttle:12,1');
        Route::get('/', [TwoFactorSettingsController::class, 'show'])->name('show');
        Route::post('/totp/setup', [TwoFactorSettingsController::class, 'totpSetup'])->name('totp.setup')->middleware('throttle:10,1');
        Route::post('/totp/confirm', [TwoFactorSettingsController::class, 'totpConfirm'])->name('totp.confirm')->middleware('throttle:otp-check');
        Route::post('/{method}/start', [TwoFactorSettingsController::class, 'channelStart'])->name('channel.start')
            ->whereIn('method', ['email', 'sms'])->middleware('throttle:otp-request');
        Route::post('/{method}/confirm', [TwoFactorSettingsController::class, 'channelConfirm'])->name('channel.confirm')
            ->whereIn('method', ['email', 'sms'])->middleware('throttle:otp-check');
        Route::post('/default', [TwoFactorSettingsController::class, 'setDefault'])->name('default')->middleware('throttle:30,1');
        Route::delete('/methods/{method}', [TwoFactorSettingsController::class, 'removeMethod'])->name('methods.remove')
            ->whereIn('method', ['totp', 'email', 'sms'])->middleware('throttle:6,1');
        Route::post('/disable', [TwoFactorSettingsController::class, 'disable'])->name('disable')->middleware('throttle:6,1');
        Route::post('/recovery-codes', [TwoFactorSettingsController::class, 'regenerateRecoveryCodes'])->name('recovery-codes')
            ->middleware('throttle:6,1');
    });

    // Credential-changing actions are rate limited independently of login.
    Route::patch('/password', [MeController::class, 'updatePassword'])->name('password.update')
        ->middleware('throttle:6,1');
    Route::delete('/sessions/others', [MeController::class, 'logoutOtherSessions'])->name('sessions.others')
        ->middleware('throttle:6,1');
});

// Tenant users (for member/team pickers).
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency,influencers'])
    ->get('users', [UserController::class, 'index'])
    ->name('users.index');

/*
 * LEGAL-003 — the binding documents a signed-in user still owes, and accepting them.
 *
 * Here rather than behind a portal gate because it applies to every signed-in person regardless of
 * which portal they are in: a new terms version has to be answerable by an agency operator, an
 * advertiser and a platform owner alike, and gating it per portal would leave one of them unable to
 * clear the prompt blocking them.
 */
Route::middleware('auth:sanctum')->prefix('legal')->name('legal.')->group(function (): void {
    Route::get('/outstanding', [ConsentController::class, 'outstanding'])->name('outstanding');
    Route::post('/accept', [ConsentController::class, 'accept'])->middleware('throttle:10,1')->name('accept');
});
