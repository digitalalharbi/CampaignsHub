<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

/** X API v2: the signed-in profile and its own posts. Each read is billed to the app's credits. */
final class XReader extends SocialReader
{
    public function profiles(string $token): array
    {
        $user = $this->read($this->client($token)->get($this->base().'/users/me', [
            'user.fields' => 'name,username,profile_image_url,public_metrics',
        ]))['data'] ?? null;

        if (! is_array($user)) {
            return [];
        }

        return [[
            'external_id' => (string) $user['id'],
            'handle' => $this->text($user['username'] ?? null),
            'name' => $this->text($user['name'] ?? null),
            'avatar_url' => $this->text($user['profile_image_url'] ?? null),
            'url' => isset($user['username']) ? 'https://x.com/'.$user['username'] : null,
            'followers' => $this->count($user['public_metrics']['followers_count'] ?? null),
            'posts_count' => $this->count($user['public_metrics']['tweet_count'] ?? $user['public_metrics']['post_count'] ?? null),
            'token' => null,
        ]];
    }

    public function posts(string $token, string $externalId): array
    {
        $body = $this->read($this->client($token)->get($this->base()."/users/{$externalId}/tweets", [
            'tweet.fields' => 'created_at,text,public_metrics', 'max_results' => self::RECENT,
        ]));

        return array_values(array_map(fn (array $t): array => $this->post([
            'external_id' => (string) $t['id'],
            'kind' => 'post',
            'caption' => $this->text($t['text'] ?? null),
            'url' => "https://x.com/i/web/status/{$t['id']}",
            'published_at' => $this->at($t['created_at'] ?? null),
            'views' => $this->count($t['public_metrics']['impression_count'] ?? null),
            'likes' => $this->count($t['public_metrics']['like_count'] ?? null),
            'comments' => $this->count($t['public_metrics']['reply_count'] ?? null),
            'shares' => $this->count($t['public_metrics']['retweet_count'] ?? $t['public_metrics']['repost_count'] ?? null),
            'saves' => $this->count($t['public_metrics']['bookmark_count'] ?? null),
        ]), (array) ($body['data'] ?? [])));
    }
}
