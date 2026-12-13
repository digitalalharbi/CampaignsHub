<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

use App\Domains\Social\Services\SocialReadFailed;

/** Snapchat Public Profile API: the signed-in person's own public profile and its Spotlights. */
final class SnapchatProfileReader extends SocialReader
{
    public function profiles(string $token): array
    {
        $profile = $this->read($this->client($token)->get($this->base().'/public_profiles/my_profile'))['public_profile'] ?? null;

        if (! is_array($profile) || ! isset($profile['id'])) {
            return [];
        }

        $handle = $this->text($profile['snap_user_name'] ?? null);

        return [[
            'external_id' => (string) $profile['id'],
            'handle' => $handle,
            'name' => $this->text($profile['display_name'] ?? null),
            'avatar_url' => $this->text($profile['logo_urls']['original_logo_url'] ?? null),
            'url' => $handle === null ? null : 'https://www.snapchat.com/add/'.$handle,
            'followers' => $this->count($this->lifetime($token, (string) $profile['id'], 'public_profiles/'.$profile['id'], 'PROFILE', 'SUBSCRIBERS')['SUBSCRIBERS'] ?? null),
            'posts_count' => null,
            'token' => null,
        ]];
    }

    public function posts(string $token, string $externalId): array
    {
        $body = $this->read($this->client($token)->get($this->base()."/public_profiles/{$externalId}/spotlights", ['limit' => self::RECENT]));

        $items = array_values(array_filter(array_map(
            static fn (array $row): ?array => is_array($row['spotlight'] ?? null) ? $row['spotlight'] : null,
            (array) ($body['spotlights'] ?? []),
        )));

        return array_map(function (array $s) use ($token, $externalId): array {
            $stats = $this->lifetime($token, $externalId, "public_profiles/{$externalId}/spotlights/{$s['id']}", 'SPOTLIGHT', 'SPOTLIGHT_VIEWS,SPOTLIGHT_SHARES,SPOTLIGHT_FAVORITES');

            return $this->post([
                'external_id' => (string) $s['id'],
                'kind' => 'spotlight',
                'caption' => $this->text($s['title'] ?? null),
                'thumbnail_url' => $this->text($s['thumbnail_url'] ?? null),
                'published_at' => $this->at($s['created_at'] ?? null),
                'views' => $this->count($stats['SPOTLIGHT_VIEWS'] ?? null),
                'shares' => $this->count($stats['SPOTLIGHT_SHARES'] ?? null),
                'saves' => $this->count($stats['SPOTLIGHT_FAVORITES'] ?? null),
            ]);
        }, $items);
    }

    /**
     * Lifetime totals by metric name; empty when Snapchat keeps none for this asset.
     *
     * @return array<string,mixed>
     */
    private function lifetime(string $token, string $profileId, string $path, string $assetType, string $fields): array
    {
        try {
            $body = $this->read($this->client($token)->get($this->base()."/{$path}/stats", [
                'granularity' => 'LIFETIME', 'assetType' => $assetType, 'fields' => $fields,
            ]));
        } catch (SocialReadFailed $e) {
            if ($e->authorisationLost) {
                throw $e;
            }

            return [];
        }

        $out = [];

        foreach ((array) ($body['assets'][0]['timeseries'][0]['fields'] ?? []) as $field) {
            // Values arrive as strings.
            $out[(string) ($field['field']['field_name'] ?? '')] = $field['stats'][0]['value'] ?? null;
        }

        return $out;
    }
}
