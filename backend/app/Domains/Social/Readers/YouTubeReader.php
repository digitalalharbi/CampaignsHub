<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

/** YouTube Data API v3: the channels of the signed-in identity and their latest uploads. */
final class YouTubeReader extends SocialReader
{
    public function profiles(string $token): array
    {
        $body = $this->read($this->client($token)->get($this->base().'/channels', ['mine' => 'true', 'part' => 'snippet,statistics']));

        return array_values(array_map(function (array $c): array {
            $handle = $this->text($c['snippet']['customUrl'] ?? null);

            return [
                'external_id' => (string) $c['id'],
                'handle' => $handle === null ? null : ltrim($handle, '@'),
                'name' => $this->text($c['snippet']['title'] ?? null),
                'avatar_url' => $this->text($c['snippet']['thumbnails']['default']['url'] ?? null),
                'url' => 'https://www.youtube.com/channel/'.$c['id'],
                // A channel may hide its subscriber count, and then there is none to show.
                'followers' => ($c['statistics']['hiddenSubscriberCount'] ?? false) ? null : $this->count($c['statistics']['subscriberCount'] ?? null),
                'posts_count' => $this->count($c['statistics']['videoCount'] ?? null),
                'token' => null,
            ];
        }, (array) ($body['items'] ?? [])));
    }

    public function posts(string $token, string $externalId): array
    {
        $channel = $this->read($this->client($token)->get($this->base().'/channels', ['id' => $externalId, 'part' => 'contentDetails']));
        $uploads = $channel['items'][0]['contentDetails']['relatedPlaylists']['uploads'] ?? null;

        if (! is_string($uploads)) {
            return [];
        }

        $items = $this->read($this->client($token)->get($this->base().'/playlistItems', [
            'playlistId' => $uploads, 'part' => 'contentDetails', 'maxResults' => self::RECENT,
        ]));
        $ids = array_filter(array_map(static fn (array $i): ?string => $i['contentDetails']['videoId'] ?? null, (array) ($items['items'] ?? [])));

        if ($ids === []) {
            return [];
        }

        $videos = $this->read($this->client($token)->get($this->base().'/videos', ['id' => implode(',', $ids), 'part' => 'snippet,statistics']));

        return array_values(array_map(fn (array $v): array => $this->post([
            'external_id' => (string) $v['id'],
            'kind' => 'video',
            'caption' => $this->text($v['snippet']['title'] ?? null),
            'url' => 'https://www.youtube.com/watch?v='.$v['id'],
            'thumbnail_url' => $this->text($v['snippet']['thumbnails']['medium']['url'] ?? null),
            'published_at' => $this->at($v['snippet']['publishedAt'] ?? null),
            'views' => $this->count($v['statistics']['viewCount'] ?? null),
            'likes' => $this->count($v['statistics']['likeCount'] ?? null),
            'comments' => $this->count($v['statistics']['commentCount'] ?? null),
        ]), (array) ($videos['items'] ?? [])));
    }
}
