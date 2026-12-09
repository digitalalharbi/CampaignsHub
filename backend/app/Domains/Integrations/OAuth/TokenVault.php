<?php

declare(strict_types=1);

namespace App\Domains\Integrations\OAuth;

use App\Domains\Integrations\Models\IntegrationCredential;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\Support\ProviderErrorText;
use Illuminate\Support\Carbon;
use RuntimeException;
use Throwable;

/**
 * INTEG-OAUTH-001 — where platform tokens live, and the only place they are read.
 *
 * ## The rule this class exists to enforce
 *
 * **Nothing calls a platform with a token it has not asked the vault for.** `fresh()` is the only
 * public way to obtain one, and it refreshes before handing anything back. A connector that read the
 * stored token directly would work perfectly for an hour and then fail for every customer at once,
 * which is precisely the failure mode that makes token expiry so expensive to diagnose.
 *
 * ## Storage
 *
 * The token set is JSON inside `integration_credentials.encrypted_payload`, which is cast `encrypted`
 * — so it is ciphertext at rest, hidden from every API resource, and never logged. The CONNECTION row
 * carries only the derived facts an operator needs to see: when the token expires, when it was last
 * checked, and the last error. Nothing secret is duplicated onto it.
 *
 * ## A failed refresh is a connection state, not an exception nobody catches
 *
 * When a refresh fails the connection is stamped `error` with the reason before the throw, so the
 * integrations page shows «انتهت الصلاحية — أعد الربط» rather than a silent zero. A token cannot be
 * refreshed for exactly one interesting reason — the customer revoked it — and that has to be visible.
 */
final class TokenVault
{
    public function __construct(private readonly PlatformOAuth $oauth) {}

    /**
     * The token to actually call the platform with.
     *
     * @throws RuntimeException when there is no usable token and none can be obtained
     */
    public function fresh(ProviderConnection $connection): OAuthTokens
    {
        // META-SAAS-APP-001 — refreshed with the app that ISSUED this token, never the platform's default app.
        $creds = PlatformCredentials::forConnection($connection);
        $tokens = $this->stored($connection);

        if (! $tokens->isExpired()) {
            return $tokens;
        }

        return $this->refreshWith($connection, $creds, $tokens);
    }

    /**
     * STORE-AUTH-REVOKED-001 — refresh now, whatever the stored expiry says.
     *
     * For a provider that has just refused the token it issued (HTTP 401): the expiry it stated may be wrong, and one refresh
     * is the cheap fix to try before a person is asked to reconnect. A failed refresh marks the connection `error`, exactly as
     * an expired token's failed refresh does.
     */
    public function refreshNow(ProviderConnection $connection): OAuthTokens
    {
        return $this->refreshWith($connection, PlatformCredentials::forConnection($connection), $this->stored($connection));
    }

    private function refreshWith(ProviderConnection $connection, PlatformCredentials $creds, OAuthTokens $tokens): OAuthTokens
    {
        try {
            $refreshed = $this->oauth->refresh($creds, $tokens);
        } catch (Throwable $e) {
            $this->markError($connection, $e->getMessage());

            throw new RuntimeException(
                $creds->label().' could not refresh its access token: '.$e->getMessage(),
                previous: $e,
            );
        }

        $this->store($connection, $refreshed);

        return $refreshed;
    }

    /** The token set as stored, with no refresh. Only the refresh command and tests want this. */
    public function stored(ProviderConnection $connection): OAuthTokens
    {
        $credential = IntegrationCredential::withoutGlobalScopes()->find($connection->credential_id);

        if ($credential === null) {
            throw new RuntimeException('The connection has no stored credential.');
        }

        /** @var array<string,mixed>|null $decoded */
        $decoded = json_decode($credential->revealPayload(), true);

        if (! is_array($decoded) || ($decoded['access_token'] ?? '') === '') {
            throw new RuntimeException('The stored credential holds no access token.');
        }

        return OAuthTokens::fromStorage($decoded);
    }

    /** Write a token set, and mirror only its non-secret facts onto the connection. */
    public function store(ProviderConnection $connection, OAuthTokens $tokens): void
    {
        $credential = IntegrationCredential::withoutGlobalScopes()->findOrFail($connection->credential_id);

        $credential->forceFill([
            'encrypted_payload' => json_encode($tokens->toStorage(), JSON_THROW_ON_ERROR),
            'status' => 'active',
            'expires_at' => $tokens->expiresAt,
            'last_rotated_at' => Carbon::now(),
        ])->save();

        $connection->forceFill([
            'status' => 'connected',
            'token_expires_at' => $tokens->expiresAt,
            'last_error' => null,
            /*
             * META-APP-SWITCH-GUARD-001 — the app this token now belongs to. A token is only ever stored after the app it is used with
             * issued or refreshed it (Meta refuses another app's token), so the connection's own app is the truthful issuer.
             */
            ...($connection->provider === 'meta' ? ['issuing_app_id' => PlatformCredentials::forConnection($connection)->get('client_id')] : []),
        ])->save();
    }

    /**
     * Open — or RE-open — a connection from a completed authorisation.
     *
     * The credential and the connection are written together because either one alone is unusable: a
     * credential nothing points at is an orphaned secret, and a connection with no credential is a row
     * that claims a link it cannot exercise.
     *
     * ## Re-authorising is the same connection, not a second one
     *
     * Found by the acceptance test, and worth stating plainly because the first version got it wrong:
     * a customer who authorises Meta again — after a password change, a revoked token, or simply
     * pressing connect twice — must land on the SAME `ProviderConnection`. Minting a new one looks
     * harmless until you follow it: `external_accounts` is unique per CONNECTION, so every ad account
     * is discovered a second time, and `daily_metrics` hangs off the account. Two copies of one
     * account means every figure that account reports is counted twice — spend, revenue, conversions —
     * across the dashboard, the reports and the alerts, with nothing anywhere saying why.
     *
     * One connection per (tenant, workspace, platform), therefore, re-credentialed in place. A
     * customer who authorises a DIFFERENT identity on the same platform replaces the tokens, which is
     * what they asked for; the accounts the old identity could see stop being refreshed rather than
     * silently doubling the ones the new identity can.
     */
    public function open(
        string $tenantId,
        string $provider,
        OAuthTokens $tokens,
        string $connectionName,
        ?string $clientWorkspaceId = null,
        ?int $createdBy = null,
        ?string $externalOwnerId = null,
        /*
         * What KIND of credential is being stored, recorded rather than assumed.
         *
         * This column said `oauth2` for every row because every provider was OAuth. A bearer key the
         * advertiser issued is not an OAuth2 grant: it has no refresh token, no authorisation server
         * and no expiry to anticipate, and an operator reading the credentials table has no other way
         * to tell the two apart — the payload shape is identical.
         *
         * Nothing in this class branches on it. It stays a fact about the row, which is the point:
         * a value that decides behaviour becomes a second place where «can this be refreshed» is
         * answered, and that answer already lives in the token's own expiry.
         */
        string $credentialType = 'oauth2',
        /*
         * META-SAAS-APP-001 — which Meta app issued `$tokens`. A connection belongs to ONE app for life, so the existing row this login
         * refreshes is the one of the SAME app; a login through another app opens its own connection and never overwrites the tokens,
         * scopes or accounts of a connection another app issued.
         */
        ?MetaCredentialProfile $appProfile = null,
        /*
         * INTEG-PROJECT-LINK-001 (Owner 2026-11-06) — the ONE project this authorisation was opened for.
         *
         * A link journey starts from a project and signs in at the platform every time, and what that
         * sign-in opens is that project's own connection. Keyed by project as well, two projects signing
         * in to the same platform hold two connections: re-authorising or removing one never re-credentials
         * or hides the other's. NULL is a workspace-wide connection — every row from before this rule, and
         * the centre's own connect — and it is matched only by another NULL, so a project journey never
         * adopts a workspace-wide connection and a workspace-wide connect never adopts a project's.
         *
         * The double-count the paragraph above warns about is still impossible: an account is refused a
         * second project by its REAL id across every connection of the tenant
         * ({@see \App\Domains\Integrations\Services\AccountAssignment::activeBindingElsewhere}).
         */
        ?string $projectId = null,
    ): ProviderConnection {
        $creds = PlatformCredentials::for($provider);
        $profile = $creds->platform === 'meta' ? ($appProfile ?? MetaCredentialProfile::Live) : null;

        $existing = ProviderConnection::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('provider', $creds->platform)
            ->when($profile !== null, fn ($q) => $profile === MetaCredentialProfile::Live
                ? $q->where(fn ($w) => $w->whereNull('app_profile')->orWhere('app_profile', MetaCredentialProfile::Live->value))
                : $q->where('app_profile', $profile->value))
            ->when(
                $clientWorkspaceId === null,
                fn ($q) => $q->whereNull('client_workspace_id'),
                fn ($q) => $q->where('client_workspace_id', $clientWorkspaceId),
            )
            ->when(
                $projectId === null,
                fn ($q) => $q->whereNull('project_id'),
                fn ($q) => $q->where('project_id', $projectId),
            )
            /*
             * ACCOUNT-SCOPE-ISOLATION-002 — a pasted key is scoped to ONE ad account, so the connection
             * it re-credentials is the one holding THAT account, never «the one for this platform».
             *
             * Re-keying in place by (tenant, workspace, platform) is right for OAuth, where a new
             * consent names a new identity and the old identity's accounts stop being refreshed. It
             * was wrong for keys: a second advertiser's key pasted into the same workspace replaced the
             * first advertiser's credential on the SAME row, and every account row on it — still
             * named, still bound to its project — went on syncing with a key that could only answer
             * for the second advertiser. Keyed by the account the provider says the key belongs to,
             * a different account opens its own connection and the first keeps its own key.
             *
             * A connection from before this rule names no owner. It is adopted only when this account
             * is the ONLY one it holds; re-keying one that holds others is the incident itself.
             */
            ->when(
                $credentialType === 'api_key' && $externalOwnerId !== null,
                fn ($q) => $q->where(fn ($w) => $w
                    ->where('external_owner_id', $externalOwnerId)
                    ->orWhere(fn ($legacy) => $legacy
                        ->whereNull('external_owner_id')
                        ->whereExists(fn ($e) => $e->selectRaw('1')->from('external_accounts')
                            ->whereColumn('external_accounts.provider_connection_id', 'provider_connections.id')
                            ->where('external_accounts.external_id', $externalOwnerId))
                        ->whereNotExists(fn ($e) => $e->selectRaw('1')->from('external_accounts')
                            ->whereColumn('external_accounts.provider_connection_id', 'provider_connections.id')
                            ->where('external_accounts.external_id', '!=', $externalOwnerId)))),
            )
            ->first();

        if ($existing !== null) {
            $this->store($existing, $tokens);

            $existing->forceFill(array_filter([
                'connection_name' => $connectionName,
                'external_owner_id' => $externalOwnerId,
                /*
                 * LINKEDIN-SCOPES-001 — `scopes` is the GRANT the provider returned (LinkedIn answers with commas), or
                 * empty when it returned none: unknown, never the request restated as a grant. The request is kept
                 * beside it. Not in the array_filter below on purpose — an empty grant must overwrite an old one.
                 */
                'requested_scopes' => $creds->scopes(),
                'last_health_check_at' => Carbon::now(),
            ], static fn ($v) => $v !== null) + ['scopes' => GrantedScopes::parse($tokens->scope)])->save();

            /*
             * INTEG-SOURCE-REMOVAL-001 — reconnecting a REMOVED source restores this same row.
             *
             * One connection per (tenant, workspace, platform) is what keeps its accounts, and so their stored
             * history, from being discovered a second time under a new id. `store()` has just written a fresh
             * credential and set `connected`; the hide is lifted here. Bindings stay disabled — a reconnect is
             * not a selection.
             */
            if ($existing->removed_at !== null) {
                $existing->forceFill(['removed_at' => null])->save();
            }

            /*
             * META-SESSION-190-001 — a new consent is what an `error` connection was waiting for, so it is connected again. Only `error`:
             * a disconnected or revoked row keeps the status somebody chose for it.
             */
            if ($existing->status === 'error') {
                $existing->forceFill(['status' => 'connected', 'last_error' => null])->save();
            }

            /*
             * A NEW authorisation clears a remembered insights refusal — META-INSIGHTS-GRANT-001.
             *
             * Separate from the `array_filter` above because null is the value being written, and
             * that filter exists to leave unknown facts alone. This is not an unknown fact: somebody
             * has just been through consent, so whatever the previous grant could not do is no
             * longer what this connection holds. If the new one cannot read insights either, the
             * next sync says so and stamps it again.
             *
             * Deliberately NOT done in `store()`: a token REFRESH is not a new grant, and clearing
             * it there would make the warning disappear every hour on its own.
             */
            $existing->forceFill(['insights_denied_at' => null])->save();

            return $existing;
        }

        $credential = new IntegrationCredential;
        $credential->forceFill([
            'tenant_id' => $tenantId,
            'client_workspace_id' => $clientWorkspaceId,
            'provider' => $creds->platform,
            'credential_scope' => $clientWorkspaceId === null ? 'tenant_shared' : 'workspace_shared',
            'credential_type' => $credentialType,
            'encrypted_payload' => json_encode($tokens->toStorage(), JSON_THROW_ON_ERROR),
            'status' => 'active',
            'expires_at' => $tokens->expiresAt,
            'last_rotated_at' => Carbon::now(),
            'created_by' => $createdBy,
        ])->save();

        $connection = new ProviderConnection;
        $connection->forceFill([
            'tenant_id' => $tenantId,
            'client_workspace_id' => $clientWorkspaceId,
            'credential_id' => $credential->getKey(),
            'provider' => $creds->platform,
            // Recorded only for a non-Live Meta app: NULL stays the Live app, as for every connection before this.
            'app_profile' => $profile !== null && $profile !== MetaCredentialProfile::Live ? $profile->value : null,
            // META-APP-SWITCH-GUARD-001 — the App ID that issued these tokens, so a later switch of the Live app can see who depends on it.
            'issuing_app_id' => $profile !== null ? PlatformCredentials::forMeta($profile)->get('client_id') : null,
            'connection_name' => $connectionName,
            'scope' => $projectId !== null ? 'project_only' : ($clientWorkspaceId === null ? 'tenant_shared' : 'workspace_shared'),
            'project_id' => $projectId,
            'external_owner_id' => $externalOwnerId,
            // LINKEDIN-SCOPES-001 — the returned grant only (empty = unknown); the request is recorded apart from it.
            'scopes' => GrantedScopes::parse($tokens->scope),
            'requested_scopes' => $creds->scopes(),
            'status' => 'connected',
            'token_expires_at' => $tokens->expiresAt,
            'last_health_check_at' => Carbon::now(),
            'created_by' => $createdBy,
        ])->save();

        return $connection;
    }

    public function markError(ProviderConnection $connection, string $reason): void
    {
        $connection->forceFill([
            'status' => 'error',
            // The column is a string, and a provider's error body can be a page long.
            'last_error' => ProviderErrorText::forStorage($reason),
            'last_health_check_at' => Carbon::now(),
        ])->save();
    }
}
