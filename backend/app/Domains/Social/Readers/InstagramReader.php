<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

use App\Domains\Social\Services\SocialReadFailed;

/** Instagram professional accounts, reached through the Facebook Pages the person manages. */
final class InstagramReader extends SocialReader
{
    public function profiles(string $token): array
    {
        $pages = $this->read($this->client($token)->get($this->base().'/me/accounts', [
            'fields' => 'instagram_business_account{id,username,name,profile_picture_url,followers_count,media_count}', 'limit' => 100,
        ]));

        $out = [];

        foreach ((array) ($pages['data'] ?? []) as $page) {
            $account = $page['instagram_business_account'] ?? null;

            if (! is_array($account)) {
                continue;
            }

            $handle = $this->text($account['username'] ?? null);
            $out[] = [
                'external_id' => (string) $account['id'],
                'handle' => $handle,
                'name' => $this->text($account['name'] ?? null),
                'avatar_url' => $this->text($account['profile_picture_url'] ?? null),
                'url' => $handle === null ? null : 'https://www.instagram.com/'.$handle,
                'followers' => $this->count($account['followers_count'] ?? null),
                'posts_count' => $this->count($account['media_count'] ?? null),
                'token' => null,
            ];
        }

        return $out;
    }

    public function posts(string $token, string $externalId): array
    {
        $body = $this->read($this->client($token)->get($this->base()."/{$externalId}/media", [
            'fields' => 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count',
            'limit' => self::RECENT,
        ]));

        return array_values(array_map(function (array $m) use ($token): array {
            $insights = $this->insights($token, (string) $m['id']);
            $video = ($m['media_type'] ?? '') === 'VIDEO';

            // Asked apart: a metric only reels keep would have the whole request refused for any other video.
            $watch = $video ? $this->insights($token, (string) $m['id'], 'ig_reels_avg_watch_time') : [];

            return $this->post([
                'avg_watch_ms' => $this->count($watch['ig_reels_avg_watch_time'] ?? null),
                'external_id' => (string) $m['id'],
                'kind' => $this->text(isset($m['media_type']) ? strtolower((string) $m['media_type']) : null),
                'caption' => $this->text($m['caption'] ?? null),
                'url' => $this->text($m['permalink'] ?? null),
                'thumbnail_url' => $this->text($video ? ($m['thumbnail_url'] ?? null) : ($m['media_url'] ?? null)),
                'published_at' => $this->at($m['timestamp'] ?? null),
                'views' => $this->count($insights['views'] ?? null),
                'reach' => $this->count($insights['reach'] ?? null),
                'likes' => $this->count($m['like_count'] ?? null),
                'comments' => $this->count($m['comments_count'] ?? null),
                'shares' => $this->count($insights['shares'] ?? null),
                'saves' => $this->count($insights['saved'] ?? null),
            ]);
        }, (array) ($body['data'] ?? [])));
    }

    /** Meta gives these only for an account with 100 followers or more, and only as counts; they are turned into shares here. */
    public function audience(string $token, string $externalId): array
    {
        $ask = function (string $breakdown) use ($token, $externalId): array {
            try {
                $body = $this->read($this->client($token)->get($this->base()."/{$externalId}/insights", [
                    'metric' => 'follower_demographics', 'period' => 'lifetime', 'metric_type' => 'total_value', 'breakdown' => $breakdown,
                ]));
            } catch (SocialReadFailed $e) {
                if ($e->authorisationLost) {
                    throw $e;
                }

                return [];
            }

            return (array) ($body['data'][0]['total_value']['breakdowns'][0]['results'] ?? []);
        };

        $genders = ['M' => 'male', 'F' => 'female', 'U' => 'other'];
        $gender = $ages = $both = [];

        foreach ($ask('age,gender') as $row) {
            [$age, $code] = ($row['dimension_values'] ?? []) + [null, null];
            $value = $this->count($row['value'] ?? null);

            if ($age === null || $value === null || ! isset($genders[(string) $code])) {
                continue;
            }

            $sex = $genders[(string) $code];
            $gender[$sex] = ($gender[$sex] ?? 0) + $value;
            $ages[$age] = ($ages[$age] ?? 0) + $value;
            $both[$age][$sex] = $value;
        }

        $countries = [];
        foreach ($ask('country') as $row) {
            $value = $this->count($row['value'] ?? null);
            if ($value !== null && isset($row['dimension_values'][0])) {
                $countries[(string) $row['dimension_values'][0]] = $value;
            }
        }

        $total = array_sum($gender);
        $share = static fn (int $n, int $of): float => round($n / $of * 100, 1);
        $out = [];

        if ($total > 0) {
            $out['gender'] = array_map(fn (int $n): float => $share($n, $total), $gender);
            $out['ages'] = array_map(fn (int $n): float => $share($n, $total), $ages);
            $out['age_gender'] = array_map(fn (array $sexes): array => array_map(fn (int $n): float => $share($n, $total), $sexes), $both);
        }

        if (($all = array_sum($countries)) > 0) {
            arsort($countries);
            $out['countries'] = array_map(fn (int $n): float => $share($n, $all), array_slice($countries, 0, 10, true));
        }

        return $out;
    }

    /** @return array<string,mixed> — empty when the platform keeps no insights for this item. */
    private function insights(string $token, string $mediaId, string $metric = 'views,reach,shares,saved'): array
    {
        try {
            $body = $this->read($this->client($token)->get($this->base()."/{$mediaId}/insights", ['metric' => $metric]));
        } catch (SocialReadFailed $e) {
            if ($e->authorisationLost) {
                throw $e;
            }

            return [];
        }

        $out = [];
        foreach ((array) ($body['data'] ?? []) as $metric) {
            $out[(string) ($metric['name'] ?? '')] = $metric['values'][0]['value'] ?? null;
        }

        return $out;
    }
}
