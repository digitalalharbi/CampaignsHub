<?php

declare(strict_types=1);

namespace App\Domains\Social\Services;

use App\Domains\Integrations\Catalogue\ProviderCapability;
use App\Domains\Integrations\Catalogue\ProviderCatalogue;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\Support\PlatformHttp;
use Illuminate\Support\Carbon;

/**
 * SOCIAL-ACCOUNTS-001 — the consent and token half of the seven social platforms. The app's keys, the single-use
 * state and the HTTP client are the ones every other integration uses; only the parameter names differ, and they
 * are declared in `config/social_platforms.php`.
 */
final class SocialOAuth
{
    public function authorizationUrl(PlatformCredentials $creds, string $state, ?string $verifier): string
    {
        $config = $this->config($creds->platform);

        return $creds->authorizeUrl().'?'.http_build_query(array_filter([
            (string) ($config['client_id_param'] ?? 'client_id') => $creds->get('client_id'),
            'redirect_uri' => $creds->redirectUri(),
            'response_type' => 'code',
            'scope' => implode((string) ($config['scope_delimiter'] ?? ' '), $creds->scopes()),
            'state' => $state,
            'code_challenge' => $verifier === null ? null : rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
            'code_challenge_method' => $verifier === null ? null : 'S256',
        ] + (array) ($config['authorize_extra'] ?? [])), '', '&', PHP_QUERY_RFC3986);
    }

    public function verifier(PlatformCredentials $creds): ?string
    {
        return ProviderCatalogue::get($creds->platform)->usesPkce ? bin2hex(random_bytes(32)) : null;
    }

    /** @return array{access_token:string, refresh_token:?string, expires_at:?Carbon, scopes:list<string>} */
    public function exchange(PlatformCredentials $creds, string $code, ?string $verifier): array
    {
        $tokens = $this->token($creds, array_filter([
            'grant_type' => 'authorization_code',
            'code' => $code,
            'redirect_uri' => $creds->redirectUri(),
            'code_verifier' => $verifier,
        ]));

        // Meta's first token lasts hours; the long-lived one is what a schedule can read with.
        if (in_array($creds->platform, ['instagram_profile', 'instagram_marketplace', 'facebook_page'], true)) {
            $tokens = $this->token($creds, ['grant_type' => 'fb_exchange_token', 'fb_exchange_token' => $tokens['access_token']]);
        }

        return $tokens;
    }

    /** @return array{access_token:string, refresh_token:?string, expires_at:?Carbon, scopes:list<string>} */
    public function refresh(PlatformCredentials $creds, string $refreshToken): array
    {
        $tokens = $this->token($creds, ['grant_type' => 'refresh_token', 'refresh_token' => $refreshToken]);
        // TikTok rotates it; Google omits it and the held one stays good.
        $tokens['refresh_token'] ??= $refreshToken;

        return $tokens;
    }

    /** One renewal, however the platform does it; the tokens come back unchanged where it has none. */
    public function renew(PlatformCredentials $creds, OAuthTokens $current): OAuthTokens
    {
        $definition = ProviderCatalogue::get($creds->platform);

        if ($definition->supports(ProviderCapability::TokenExchange)) {
            $tokens = $this->token($creds, ['grant_type' => 'fb_exchange_token', 'fb_exchange_token' => $current->accessToken]);
        } elseif ($definition->supportsRefresh && $current->refreshToken !== null) {
            $tokens = $this->refresh($creds, $current->refreshToken);
        } else {
            return $current;
        }

        return new OAuthTokens($tokens['access_token'], $tokens['refresh_token'] ?? $current->refreshToken, $tokens['expires_at']);
    }

    /**
     * @param  array<string,string|null>  $grant
     * @return array{access_token:string, refresh_token:?string, expires_at:?Carbon, scopes:list<string>}
     */
    private function token(PlatformCredentials $creds, array $grant): array
    {
        $config = $this->config($creds->platform);
        $request = PlatformHttp::client($creds->platform)->asForm()->acceptJson();

        if ($config['basic_auth'] ?? false) {
            $request = $request->withBasicAuth((string) $creds->get('client_id'), (string) $creds->get('client_secret'));
            $grant['client_id'] = $creds->get('client_id');
        } else {
            $grant[(string) ($config['client_id_param'] ?? 'client_id')] = $creds->get('client_id');
            $grant['client_secret'] = $creds->get('client_secret');
        }

        $response = $request->post($creds->tokenUrl(), $grant);
        $body = (array) $response->json();
        $access = (string) ($body['access_token'] ?? '');

        if (! $response->successful() || $access === '') {
            throw new SocialReadFailed($creds->label().' refused the token request ('.$response->status().').', true);
        }

        $scope = $body['scope'] ?? '';

        return [
            'access_token' => $access,
            'refresh_token' => isset($body['refresh_token']) ? (string) $body['refresh_token'] : null,
            'expires_at' => is_numeric($body['expires_in'] ?? null) ? Carbon::now()->addSeconds((int) $body['expires_in']) : null,
            'scopes' => array_values(array_filter(preg_split('/[\s,]+/', is_array($scope) ? implode(' ', $scope) : (string) $scope) ?: [])),
        ];
    }

    /** @return array<string,mixed> */
    private function config(string $platform): array
    {
        return (array) config("social_platforms.platforms.{$platform}", []);
    }
}
