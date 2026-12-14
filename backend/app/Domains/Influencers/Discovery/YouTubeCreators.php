<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Discovery;

use App\Domains\Social\Models\SocialConnection;
use App\Domains\Social\Services\SocialReadFailed;

/** YouTube Data API v3: any public channel. */
final class YouTubeCreators extends CreatorSource
{
    public function platform(): string
    {
        return 'youtube';
    }

    protected function provider(): string
    {
        return 'youtube';
    }

    protected function connected(): bool
    {
        return SocialConnection::query()->where('provider', 'youtube')->where('status', 'connected')->exists();
    }

    public function search(array $filters): array
    {
        $found = $this->get('/search', array_filter([
            'part' => 'snippet', 'type' => 'channel', 'maxResults' => 24,
            'q' => $filters['q'] ?? null, 'regionCode' => $filters['country'] ?? null, 'pageToken' => $filters['page'] ?? null,
        ], static fn ($v) => $v !== null && $v !== ''));
        $ids = array_values(array_filter(array_map(static fn (array $i): ?string => $i['id']['channelId'] ?? null, (array) ($found['items'] ?? []))));
        $channels = $ids === [] ? [] : (array) ($this->get('/channels', ['id' => implode(',', $ids), 'part' => 'snippet,statistics'])['items'] ?? []);
        $min = (int) ($filters['min_followers'] ?? 0);
        $max = (int) ($filters['max_followers'] ?? 0);

        $creators = array_filter(
            array_map(fn (array $c): array => $this->card($c), $channels),
            static fn (array $c): bool => ($min === 0 || (int) $c['followers'] >= $min) && ($max === 0 || (int) $c['followers'] <= $max),
        );
        usort($creators, static fn (array $a, array $b): int => (int) $b['followers'] <=> (int) $a['followers']);

        return ['creators' => $creators, 'next' => $this->text($found['nextPageToken'] ?? null)];
    }

    public function profile(string $handle): array
    {
        // A handle, or the channel's own id for a channel that has none.
        $by = preg_match('/^UC[A-Za-z0-9_-]{22}$/', $handle) === 1 ? ['id' => $handle] : ['forHandle' => $handle];
        $channel = $this->get('/channels', $by + ['part' => 'snippet,statistics,contentDetails'])['items'][0] ?? null;

        if (! is_array($channel)) {
            throw new SocialReadFailed('YouTube has no channel with this name.');
        }

        $posts = [];
        $uploads = $channel['contentDetails']['relatedPlaylists']['uploads'] ?? null;

        if (is_string($uploads)) {
            $items = (array) ($this->get('/playlistItems', ['playlistId' => $uploads, 'part' => 'contentDetails', 'maxResults' => 24])['items'] ?? []);
            $ids = array_values(array_filter(array_map(static fn (array $i): ?string => $i['contentDetails']['videoId'] ?? null, $items)));
            $videos = $ids === [] ? [] : (array) ($this->get('/videos', ['id' => implode(',', $ids), 'part' => 'snippet,statistics'])['items'] ?? []);

            $posts = array_map(fn (array $v): array => $this->post([
                'id' => (string) $v['id'],
                'title' => $this->text($v['snippet']['title'] ?? null),
                'url' => 'https://www.youtube.com/watch?v='.$v['id'],
                'embed' => 'https://www.youtube-nocookie.com/embed/'.$v['id'],
                'thumbnail_url' => $this->text($v['snippet']['thumbnails']['medium']['url'] ?? null),
                'published_at' => $this->text($v['snippet']['publishedAt'] ?? null),
                'views' => $this->count($v['statistics']['viewCount'] ?? null),
                'likes' => $this->count($v['statistics']['likeCount'] ?? null),
                'comments' => $this->count($v['statistics']['commentCount'] ?? null),
            ]), $videos);
        }

        return $this->card($channel) + ['audience' => [], 'posts' => array_values($posts)];
    }

    /** @param array<string,mixed> $c @return array<string,mixed> */
    private function card(array $c): array
    {
        $handle = $this->text($c['snippet']['customUrl'] ?? null);

        return $this->creator([
            'handle' => $handle === null ? (string) $c['id'] : ltrim($handle, '@'),
            'name' => $this->text($c['snippet']['title'] ?? null),
            'avatar_url' => $this->text($c['snippet']['thumbnails']['medium']['url'] ?? $c['snippet']['thumbnails']['default']['url'] ?? null),
            'url' => 'https://www.youtube.com/channel/'.$c['id'],
            'bio' => $this->text($c['snippet']['description'] ?? null),
            'country' => $this->text($c['snippet']['country'] ?? null),
            'followers' => ($c['statistics']['hiddenSubscriberCount'] ?? false) ? null : $this->count($c['statistics']['subscriberCount'] ?? null),
            'posts_count' => $this->count($c['statistics']['videoCount'] ?? null),
        ]);
    }

    /** @param array<string,mixed> $query @return array<string,mixed> */
    private function get(string $path, array $query): array
    {
        $token = $this->socialToken('youtube');

        return $this->json(fn () => $this->http()->withToken($token)->get(rtrim((string) config('social_platforms.platforms.youtube.api_base'), '/').$path, $query));
    }
}
