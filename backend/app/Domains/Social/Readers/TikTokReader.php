<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

use App\Domains\Social\Services\SocialReadFailed;
use Illuminate\Http\Client\Response;

/** TikTok Display API: one consent is one account. */
final class TikTokReader extends SocialReader
{
    public function profiles(string $token): array
    {
        $user = $this->data($this->client($token)->get($this->base().'/user/info/', [
            'fields' => 'open_id,display_name,avatar_url,username,profile_deep_link,follower_count,video_count',
        ]))['user'] ?? null;

        if (! is_array($user) || ! isset($user['open_id'])) {
            return [];
        }

        return [[
            'external_id' => (string) $user['open_id'],
            'handle' => $this->text($user['username'] ?? null),
            'name' => $this->text($user['display_name'] ?? null),
            'avatar_url' => $this->text($user['avatar_url'] ?? null),
            'url' => $this->text($user['profile_deep_link'] ?? null),
            'followers' => $this->count($user['follower_count'] ?? null),
            'posts_count' => $this->count($user['video_count'] ?? null),
            'token' => null,
        ]];
    }

    public function posts(string $token, string $externalId): array
    {
        $fields = 'id,create_time,cover_image_url,share_url,video_description,view_count,like_count,comment_count,share_count';
        // The most the endpoint gives in one page.
        $data = $this->data($this->client($token)->asJson()->post($this->base().'/video/list/?fields='.$fields, ['max_count' => 20]));

        return array_values(array_map(fn (array $v): array => $this->post([
            'external_id' => (string) $v['id'],
            'kind' => 'video',
            'caption' => $this->text($v['video_description'] ?? null),
            'url' => $this->text($v['share_url'] ?? null),
            'thumbnail_url' => $this->text($v['cover_image_url'] ?? null),
            'published_at' => $this->at($v['create_time'] ?? null),
            'views' => $this->count($v['view_count'] ?? null),
            'likes' => $this->count($v['like_count'] ?? null),
            'comments' => $this->count($v['comment_count'] ?? null),
            'shares' => $this->count($v['share_count'] ?? null),
        ]), (array) ($data['videos'] ?? [])));
    }

    /** @return array<string,mixed> */
    private function data(Response $response): array
    {
        $body = $this->read($response);
        $code = (string) ($body['error']['code'] ?? 'ok');

        // A 200 whose error code is not «ok» is a refusal.
        if ($code !== 'ok') {
            throw new SocialReadFailed("The {$this->provider} read was refused ({$code}).", $code === 'access_token_invalid');
        }

        return (array) ($body['data'] ?? []);
    }
}
