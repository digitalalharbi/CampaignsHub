<?php

declare(strict_types=1);

namespace App\Domains\Social\Services;

use App\Domains\Campaigns\Services\CoverCache;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Integrations\Catalogue\ProviderCapability;
use App\Domains\Integrations\Catalogue\ProviderCatalogue;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Domains\Social\Models\SocialConnection;
use App\Domains\Social\Models\SocialPost;
use App\Domains\Social\Models\SocialProfile;
use App\Domains\Social\Models\SocialProfileDay;
use App\Domains\Social\Readers\SocialReader;
use App\Domains\Social\Readers\SocialReaders;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * SOCIAL-ACCOUNTS-001 — the one path that writes profiles and posts.
 *
 * A re-read updates the same rows: a profile is one row per (project, platform, id) and a post one row per
 * (profile, id). A figure the platform stopped giving keeps its last read value rather than becoming empty, and a
 * failed read changes no figure at all.
 */
final class SocialSync
{
    public function __construct(private readonly SocialOAuth $oauth, private readonly CoverCache $covers) {}

    /**
     * Every profile this consent reaches, and their recent posts.
     *
     * @return int how many profiles were read
     */
    public function connection(SocialConnection $connection): int
    {
        if ($connection->status === 'disconnected') {
            return 0;
        }

        try {
            $token = $this->tokenFor($connection);
            $reader = SocialReaders::for($connection->provider);
            $found = $reader->profiles($token);
        } catch (Throwable $e) {
            $this->failed($connection, $e);

            return 0;
        }

        $read = 0;
        $errors = [];

        foreach ($found as $data) {
            $profile = SocialProfile::withoutGlobalScopes()->firstOrNew([
                'project_id' => $connection->project_id, 'provider' => $connection->provider, 'external_id' => $data['external_id'],
            ]);

            $profile->fill(array_filter([
                'handle' => $data['handle'], 'name' => $data['name'], 'avatar_url' => $data['avatar_url'], 'url' => $data['url'],
                'followers' => $data['followers'], 'posts_count' => $data['posts_count'], 'profile_token' => $data['token'],
            ], static fn ($v) => $v !== null));
            $profile->tenant_id = $connection->tenant_id;
            // A creator's own consent says whose profile this is; a choice already made on the card is not overwritten.
            $profile->influencer_id ??= $connection->influencer_id;
            $profile->social_connection_id = $connection->getKey();
            $profile->avatar_url = $this->kept('profile|'.$connection->project_id.'|'.$data['external_id'], $profile->avatar_url);
            $profile->save();

            try {
                foreach ($reader->posts($data['token'] ?? $token, $data['external_id']) as $post) {
                    $this->post($profile, $post);
                }
                $this->audience($profile, $reader, $data['token'] ?? $token);
                $profile->forceFill(['last_synced_at' => now(), 'last_error' => null])->save();
                $read++;
            } catch (Throwable $e) {
                $errors[] = ProviderErrorText::forDisplay($e->getMessage());
                $profile->forceFill(['last_error' => end($errors)])->save();
            }

            SocialProfileDay::withoutGlobalScopes()->updateOrCreate(
                ['social_profile_id' => $profile->getKey(), 'date' => now()->toDateString()],
                ['tenant_id' => $connection->tenant_id, 'followers' => $data['followers'], 'posts_count' => $data['posts_count']],
            );
        }

        $connection->forceFill(['status' => 'connected', 'last_error' => $errors[0] ?? null])->save();

        return $read;
    }

    /** @param array<string,mixed> $data */
    private function post(SocialProfile $profile, array $data): void
    {
        $row = SocialPost::withoutGlobalScopes()->firstOrNew([
            'social_profile_id' => $profile->getKey(), 'external_id' => $data['external_id'],
        ]);
        unset($data['external_id']);
        $row->fill(array_filter($data, static fn ($v) => $v !== null));
        $row->tenant_id = $profile->tenant_id;
        $row->thumbnail_url = $this->kept('post|'.$profile->getKey().'|'.$row->external_id, $row->thumbnail_url);
        $row->save();
    }

    /** Who follows them, asked only for a profile that belongs to a creator on the roster. A refusal changes nothing. */
    private function audience(SocialProfile $profile, SocialReader $reader, string $token): void
    {
        if ($profile->influencer_id === null) {
            return;
        }

        try {
            $audience = $reader->audience($token, $profile->external_id);
        } catch (Throwable) {
            return;
        }

        $creator = $audience === [] ? null : Influencer::withoutGlobalScopes()->where('tenant_id', $profile->tenant_id)->find($profile->influencer_id);
        $creator?->forceFill(['audience' => array_merge($creator->audience ?? [], $audience)])->save();
    }

    /** A still whose link dies within hours is copied once; any other link is kept as the platform gave it. */
    private function kept(string $key, ?string $url): ?string
    {
        if ($url === null || ! str_starts_with($url, 'https://') || ! CoverCache::isCopyOnlyHost($url)) {
            return $url;
        }

        return $this->covers->keep($key, $url) ?? $url;
    }

    /** The connection's access token, renewed when due. */
    public function tokenFor(SocialConnection $connection): string
    {
        $expires = $connection->token_expires_at;
        $creds = PlatformCredentials::for($connection->provider);
        // Meta's long-lived token can only be extended while it still works, so it is renewed a week ahead.
        $margin = ProviderCatalogue::get($connection->provider)->supports(ProviderCapability::TokenExchange) ? 7 * 24 * 60 : 5;

        if ($expires === null || $expires->gt(now()->addMinutes($margin))) {
            return (string) $connection->access_token;
        }

        $current = new OAuthTokens((string) $connection->access_token, $connection->refresh_token, Carbon::instance($expires));
        $renewed = $this->oauth->renew($creds, $current);

        if ($renewed === $current) {
            if ($expires->isFuture()) {
                return $current->accessToken;
            }

            throw new SocialReadFailed('The authorisation expired; connect again.', true);
        }

        // Saved at once: a rotated refresh token that is not stored is a connection lost.
        $connection->forceFill([
            'access_token' => $renewed->accessToken,
            'refresh_token' => $renewed->refreshToken,
            'token_expires_at' => $renewed->expiresAt,
        ])->save();

        return $renewed->accessToken;
    }

    private function failed(SocialConnection $connection, Throwable $e): void
    {
        $connection->forceFill([
            // Only a lost authorisation asks the person to act; anything else is retried at the next sweep.
            'status' => $e instanceof SocialReadFailed && $e->authorisationLost ? 'error' : $connection->status,
            'last_error' => ProviderErrorText::forDisplay($e->getMessage()),
        ])->save();
    }
}
