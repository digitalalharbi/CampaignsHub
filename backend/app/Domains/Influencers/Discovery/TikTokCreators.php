<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Discovery;

use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Social\Services\SocialReadFailed;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * TikTok One Creator Marketplace API. It works on the workspace's own TikTok advertising consent: the same app and the
 * same authorisation URL also grant TikTok One, once that permission is on the app.
 */
final class TikTokCreators extends CreatorSource
{
    public function platform(): string
    {
        return 'tiktok';
    }

    protected function provider(): string
    {
        return 'tiktok';
    }

    protected function connected(): bool
    {
        $latest = ProviderConnection::query()->where('provider', 'tiktok')->where('status', 'connected')->latest('updated_at')->first();

        if ($latest === null) {
            return false;
        }

        // Ready only when TikTok One answers for this consent; a reconnect asks again.
        return Cache::remember('tto-ready:'.$latest->getKey().':'.$latest->updated_at?->getTimestamp(), now()->addMinutes(10), function (): bool {
            try {
                $this->account();

                return true;
            } catch (SocialReadFailed) {
                return false;
            }
        });
    }

    public function search(array $filters): array
    {
        $page = max(1, (int) ($filters['page'] ?? 1));
        // The platform requires a country; the Kingdom is where this product's clients buy.
        $data = $this->call('/tto/tcm/creator/discover/', array_filter([
            'country_codes' => json_encode([$filters['country'] ?? 'SA']),
            'keyword_search' => $filters['q'] ?? null,
            'min_followers' => $filters['min_followers'] ?? null,
            'max_followers' => $filters['max_followers'] ?? null,
            'page' => $page,
            'page_size' => 24,
        ], static fn ($v) => $v !== null && $v !== ''));

        $creators = array_map(fn (array $c): array => $this->creator([
            'handle' => $this->text($c['handle_name'] ?? null),
            'name' => $this->text($c['display_name'] ?? null),
            'avatar_url' => $this->picture($this->text($c['profile_image'] ?? null)),
            'url' => isset($c['handle_name']) ? 'https://www.tiktok.com/@'.$c['handle_name'] : null,
            'followers' => $this->count($c['followers_count'] ?? null),
            'posts_count' => $this->count($c['videos_count'] ?? null),
            'likes' => $this->count($c['likes_count'] ?? null),
        ]), array_values((array) ($data['creators'] ?? [])));

        return ['creators' => $creators, 'next' => $page < (int) ($data['page_info']['total_page'] ?? 0) ? (string) ($page + 1) : null];
    }

    public function profile(string $handle): array
    {
        $c = $this->call('/tto/tcm/creator/public/', ['handle_name' => $handle]);
        $videos = $this->call('/tto/tcm/creator/public/video/list/', ['handle_name' => $handle]);
        $rate = $c['engagement_rate'] ?? null;

        return $this->creator([
            'handle' => $this->text($c['handle_name'] ?? null) ?? $handle,
            'name' => $this->text($c['display_name'] ?? null),
            'avatar_url' => $this->picture($this->text($c['profile_image'] ?? null)),
            'url' => 'https://www.tiktok.com/@'.$handle,
            'bio' => $this->text($c['bio'] ?? null),
            'country' => $this->text($c['country_code'] ?? null),
            'followers' => $this->count($c['followers_count'] ?? null),
            'posts_count' => $this->count($c['videos_count'] ?? null),
            'likes' => $this->count($c['likes_count'] ?? null),
            'median_views' => $this->count($c['median_views'] ?? null),
            // Given as a fraction of one.
            'engagement_rate' => is_numeric($rate) ? round((float) $rate * 100, 2) : null,
            'audience' => array_filter([
                'gender' => $this->shares($c['audience_genders'] ?? [], 'gender', true),
                'ages' => $this->shares($c['audience_ages'] ?? [], 'age'),
                'countries' => $this->shares($c['audience_countries'] ?? [], 'country'),
            ]),
            'posts' => array_map(fn (array $v): array => $this->post([
                'id' => (string) ($v['video_id'] ?? ''),
                'title' => $this->text($v['caption'] ?? null),
                'url' => isset($v['video_id']) ? "https://www.tiktok.com/@{$handle}/video/{$v['video_id']}" : null,
                'embed' => $this->text($v['embed_url'] ?? null),
                'thumbnail_url' => $this->picture($this->text($v['thumbnail_url'] ?? null)),
                'published_at' => $this->text($v['create_time'] ?? null),
                'views' => $this->count($v['video_views'] ?? null),
                'likes' => $this->count($v['likes'] ?? null),
                'comments' => $this->count($v['comments'] ?? null),
                'shares' => $this->count($v['shares'] ?? null),
            ]), array_slice(array_values((array) ($videos['posts'] ?? [])), 0, 24)),
        ]);
    }

    /** @return array<string,float> percentages, from fractions of one */
    private function shares(mixed $rows, string $key, bool $lower = false): array
    {
        $out = [];

        foreach ((array) $rows as $row) {
            if (is_array($row) && isset($row[$key]) && is_numeric($row['percentage'] ?? null)) {
                $out[$lower ? strtolower((string) $row[$key]) : (string) $row[$key]] = round((float) $row['percentage'] * 100, 1);
            }
        }

        return $out;
    }

    /** @param array<string,mixed> $query @return array<string,mixed> */
    private function call(string $path, array $query): array
    {
        [$token, $account] = $this->account();

        return $this->read($token, $path, ['tto_tcm_account_id' => $account] + $query);
    }

    /** @param array<string,mixed> $query @return array<string,mixed> */
    private function read(string $token, string $path, array $query): array
    {
        $body = $this->json(fn () => $this->http()->withHeaders(['Access-Token' => $token])->get(PlatformCredentials::for('tiktok')->apiBase().$path, $query));

        // TikTok answers 200 and says what happened in `code`.
        if ((int) ($body['code'] ?? -1) !== 0) {
            throw new SocialReadFailed('TikTok: '.($this->text($body['message'] ?? null) ?? 'the read was refused.'));
        }

        return (array) ($body['data'] ?? []);
    }

    /** @return array{0:string,1:string} the token and the TikTok One account it reaches */
    private function account(): array
    {
        $creds = PlatformCredentials::for('tiktok');

        $said = null;

        foreach (ProviderConnection::query()->where('provider', 'tiktok')->where('status', 'connected')->latest()->limit(3)->get() as $connection) {
            try {
                $token = app(TokenVault::class)->fresh($connection)->accessToken;
                $account = Cache::remember('tto-account:'.$connection->getKey(), now()->addHour(), function () use ($token, $creds): string {
                    $data = $this->read($token, '/tto/oauth2/tcm/', ['app_id' => $creds->get('client_id'), 'secret' => $creds->get('client_secret')]);

                    return (string) ($data['tto_tcm_account_ids'][0] ?? '');
                });
            } catch (Throwable $e) {
                $said = $e instanceof SocialReadFailed ? $e->getMessage() : null;

                continue;
            }

            if ($account !== '') {
                return [$token, $account];
            }

            Cache::forget('tto-account:'.$connection->getKey());
        }

        throw new SocialReadFailed(__('discovery.tiktok_one').($said === null ? '' : " ({$said})"), true);
    }
}
