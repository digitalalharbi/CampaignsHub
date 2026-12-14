<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Discovery;

use App\Domains\Social\Models\SocialConnection;
use App\Domains\Social\Services\SocialReadFailed;

/** Snap Public Profile API — Creator Discovery. */
final class SnapchatCreators extends CreatorSource
{
    public function platform(): string
    {
        return 'snapchat';
    }

    protected function provider(): string
    {
        return 'snapchat_profile';
    }

    protected function connected(): bool
    {
        return SocialConnection::query()->where('provider', 'snapchat_profile')->where('status', 'connected')->exists();
    }

    public function search(array $filters): array
    {
        $body = $this->get('/discover', array_filter([
            'query' => $filters['q'] ?? null,
            'creator_l_90_country_codes' => $filters['country'] ?? null,
            'min_followers' => $filters['min_followers'] ?? null,
            'max_followers' => $filters['max_followers'] ?? null,
            'cursor' => $filters['page'] ?? null,
            'limit' => 24,
        ], static fn ($v) => $v !== null && $v !== ''));

        return ['creators' => $this->profiles($body), 'next' => $this->text($body['paging']['next_page_id'] ?? null)];
    }

    public function profile(string $handle): array
    {
        $found = $this->get('/search', ['query' => $handle, 'include_standard' => 'true', 'category' => 'CATEGORY_PERSON', 'tier' => 'TIER_PUBLIC']);
        $match = null;

        foreach ((array) ($found['public_profiles'] ?? []) as $row) {
            $p = (array) ($row['public_profile'] ?? []);

            if (strcasecmp((string) ($p['snap_user_name'] ?? ''), $handle) === 0) {
                $match = $p;
                break;
            }
        }

        if ($match === null) {
            throw new SocialReadFailed('Snapchat has no public profile with this username.');
        }

        return $this->card($match) + ['audience' => [], 'posts' => $this->spotlights((string) $match['id'])];
    }

    /** @return list<array<string,mixed>> Spotlights, without figures: the list gives none. A refusal shows none. */
    private function spotlights(string $profileId): array
    {
        try {
            $body = $this->get("/{$profileId}/spotlights", ['limit' => 24]);
        } catch (SocialReadFailed) {
            return [];
        }

        return array_values(array_map(function (array $row): array {
            $s = (array) ($row['spotlight'] ?? []);

            return $this->post([
                'id' => (string) ($s['id'] ?? ''),
                'title' => $this->text($s['title'] ?? null) ?? $this->text($s['caption'] ?? null),
                'url' => $this->text($s['link'] ?? null),
                'thumbnail_url' => $this->text($s['thumbnail_url'] ?? null),
                'published_at' => $this->text($s['created_at'] ?? null),
            ]);
        }, array_slice((array) ($body['spotlights'] ?? []), 0, 24)));
    }

    /** @param array<string,mixed> $body @return list<array<string,mixed>> */
    private function profiles(array $body): array
    {
        return array_values(array_map(fn (array $row): array => $this->card((array) ($row['public_profile'] ?? [])), (array) ($body['public_profiles'] ?? [])));
    }

    /** @param array<string,mixed> $p @return array<string,mixed> */
    private function card(array $p): array
    {
        $handle = $this->text($p['snap_user_name'] ?? null);

        return $this->creator([
            'handle' => $handle,
            'name' => $this->text($p['display_name'] ?? null),
            'avatar_url' => $this->text($p['logo_urls']['discover_feed_logo_url'] ?? $p['logo_urls']['original_logo_url'] ?? null),
            'url' => $handle === null ? null : 'https://www.snapchat.com/add/'.$handle,
            'bio' => $this->text($p['description'] ?? null),
            'country' => $this->text($p['l_90_country_code'] ?? $p['country'] ?? null),
            'followers' => $this->count($p['subscriber_count'] ?? null),
        ]);
    }

    /** @param array<string,mixed> $query @return array<string,mixed> */
    private function get(string $path, array $query): array
    {
        $token = $this->socialToken('snapchat_profile');
        $base = preg_replace('#/v1$#', '', rtrim((string) config('social_platforms.platforms.snapchat_profile.api_base'), '/'));
        $body = $this->json(fn () => $this->http()->withToken($token)->get($base.'/public/v1/public_profiles'.$path, $query));

        if (strtoupper((string) ($body['request_status'] ?? '')) === 'ERROR') {
            throw new SocialReadFailed('Snapchat: '.($this->text($body['display_message'] ?? null) ?? 'the read was refused.'));
        }

        return $body;
    }
}
