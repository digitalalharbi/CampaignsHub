<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

/** Facebook Pages — Graph API: the Pages the person manages, each read with its own Page token. */
final class FacebookPageReader extends SocialReader
{
    public function profiles(string $token): array
    {
        $pages = $this->read($this->client($token)->get($this->base().'/me/accounts', [
            'fields' => 'id,name,username,followers_count,picture{url},link,access_token', 'limit' => 100,
        ]));

        return array_values(array_map(fn (array $p): array => [
            'external_id' => (string) $p['id'],
            'handle' => $this->text($p['username'] ?? null),
            'name' => $this->text($p['name'] ?? null),
            'avatar_url' => $this->text($p['picture']['data']['url'] ?? null),
            'url' => $this->text($p['link'] ?? null),
            'followers' => $this->count($p['followers_count'] ?? null),
            'posts_count' => null,
            'token' => $this->text($p['access_token'] ?? null),
        ], (array) ($pages['data'] ?? [])));
    }

    public function posts(string $token, string $externalId): array
    {
        $body = $this->read($this->client($token)->get($this->base()."/{$externalId}/published_posts", [
            'fields' => 'id,message,created_time,permalink_url,full_picture,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),insights.metric(post_media_view,post_total_media_view_unique)',
            'limit' => self::RECENT,
        ]));

        return array_values(array_map(function (array $p): array {
            $insights = [];
            foreach ((array) ($p['insights']['data'] ?? []) as $metric) {
                $insights[(string) ($metric['name'] ?? '')] = $metric['values'][0]['value'] ?? null;
            }

            return $this->post([
                'external_id' => (string) $p['id'],
                'kind' => 'post',
                'caption' => $this->text($p['message'] ?? null),
                'url' => $this->text($p['permalink_url'] ?? null),
                'thumbnail_url' => $this->text($p['full_picture'] ?? null),
                'published_at' => $this->at($p['created_time'] ?? null),
                'views' => $this->count($insights['post_media_view'] ?? null),
                'reach' => $this->count($insights['post_total_media_view_unique'] ?? null),
                'likes' => $this->count($p['reactions']['summary']['total_count'] ?? null),
                'comments' => $this->count($p['comments']['summary']['total_count'] ?? null),
                'shares' => $this->count($p['shares']['count'] ?? null),
            ]);
        }, (array) ($body['data'] ?? [])));
    }
}
