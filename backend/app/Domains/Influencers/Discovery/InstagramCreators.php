<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Discovery;

use App\Domains\Social\Models\SocialConnection;
use App\Domains\Social\Services\SocialReadFailed;
use Illuminate\Support\Facades\Cache;

/**
 * Instagram Creator Marketplace Discovery API, through the agency's own professional account. Until Meta grants
 * advanced access to the app, it answers with test creators only.
 */
final class InstagramCreators extends CreatorSource
{
    private const FOLLOWER_STEPS = [0, 10000, 25000, 50000, 75000, 100000, 250000, 1000000];

    public function platform(): string
    {
        return 'instagram';
    }

    protected function provider(): string
    {
        return 'instagram_marketplace';
    }

    protected function connected(): bool
    {
        return SocialConnection::query()->where('provider', 'instagram_marketplace')->where('status', 'connected')->exists();
    }

    public function search(array $filters): array
    {
        $min = $filters['min_followers'] ?? null;
        $body = $this->creators(array_filter([
            'fields' => 'id,username,biography,country,profile_picture_url,insights.metrics(total_followers)',
            'query' => $filters['q'] ?? null,
            'creator_countries' => isset($filters['country']) ? json_encode([$filters['country']]) : null,
            // The platform filters by fixed steps.
            'creator_min_followers' => $min === null ? null : max(array_filter(self::FOLLOWER_STEPS, static fn (int $s): bool => $s <= (int) $min)),
            'after' => $filters['page'] ?? null,
        ], static fn ($v) => $v !== null && $v !== ''));

        return [
            'creators' => array_values(array_map(fn (array $c): array => $this->card($c), (array) ($body['data'] ?? []))),
            'next' => isset($body['paging']['next']) ? $this->text($body['paging']['cursors']['after'] ?? null) : null,
        ];
    }

    public function profile(string $handle): array
    {
        $found = $this->creators([
            'username' => $handle,
            'fields' => 'id,username,biography,country,profile_picture_url,insights.metrics(total_followers),'
                .'recent_media{id,permalink,thumbnail_url,creation_time,caption,insights.metrics(views,likes,comments,shares)}',
        ])['data'][0] ?? null;

        if (! is_array($found)) {
            throw new SocialReadFailed('Instagram has no eligible professional account with this username.');
        }

        $media = (array) ($found['recent_media']['data'] ?? $found['recent_media'] ?? []);

        return $this->card($found) + ['audience' => [], 'posts' => array_values(array_map(function (array $m): array {
            $figures = $this->metrics($m['insights'] ?? []);

            return $this->post([
                'id' => (string) ($m['id'] ?? ''),
                'title' => $this->text($m['caption'] ?? null),
                'url' => $this->text($m['permalink'] ?? null),
                'thumbnail_url' => $this->picture($this->text($m['thumbnail_url'] ?? null)),
                'published_at' => $this->text($m['creation_time'] ?? null),
                'views' => $figures['views'] ?? null,
                'likes' => $figures['likes'] ?? null,
                'comments' => $figures['comments'] ?? null,
                'shares' => $figures['shares'] ?? null,
            ]);
        }, array_slice(array_filter($media, 'is_array'), 0, 24)))];
    }

    /** @param array<string,mixed> $c @return array<string,mixed> */
    private function card(array $c): array
    {
        $handle = $this->text($c['username'] ?? null);

        return $this->creator([
            'handle' => $handle,
            'name' => $handle,
            'avatar_url' => $this->picture($this->text($c['profile_picture_url'] ?? null)),
            'url' => $handle === null ? null : 'https://www.instagram.com/'.$handle,
            'bio' => $this->text($c['biography'] ?? null),
            'country' => $this->text($c['country'] ?? null),
            'followers' => $this->metrics($c['insights'] ?? [])['total_followers'] ?? null,
        ]);
    }

    /** @return array<string,int> */
    private function metrics(mixed $insights): array
    {
        $out = [];

        $rows = ((array) $insights)['data'] ?? [];

        foreach ((array) $rows as $row) {
            $value = $row['total_value']['value'] ?? $row['values'][0]['value'] ?? null;

            if (isset($row['name']) && is_numeric($value)) {
                $out[(string) $row['name']] = (int) $value;
            }
        }

        return $out;
    }

    /** @param array<string,mixed> $query @return array<string,mixed> */
    private function creators(array $query): array
    {
        $token = $this->socialToken('instagram_marketplace');
        $base = rtrim((string) config('social_platforms.platforms.instagram_marketplace.api_base'), '/');

        // The endpoint hangs off the agency's Instagram account, and wants the token of the Page that owns it.
        [$account, $page] = Cache::remember('ig-marketplace:'.hash('sha256', $token), now()->addHour(), function () use ($token, $base): array {
            $pages = $this->json(fn () => $this->http()->withToken($token)->get($base.'/me/accounts', ['fields' => 'access_token,instagram_business_account{id}', 'limit' => 100]));

            foreach ((array) ($pages['data'] ?? []) as $p) {
                if (isset($p['instagram_business_account']['id'], $p['access_token'])) {
                    return [(string) $p['instagram_business_account']['id'], (string) $p['access_token']];
                }
            }

            throw new SocialReadFailed('No Instagram professional account is linked to a Page this sign-in manages.', true);
        });

        return $this->json(fn () => $this->http()->withToken($page)->get("{$base}/{$account}/creator_marketplace_creators", $query));
    }
}
