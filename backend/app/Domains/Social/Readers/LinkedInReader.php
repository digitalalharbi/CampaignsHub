<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

use App\Domains\Social\Services\SocialReadFailed;
use Illuminate\Http\Client\PendingRequest;

/** LinkedIn organisation pages — Community Management API: pages administered, followers, posts and their statistics. */
final class LinkedInReader extends SocialReader
{
    public function profiles(string $token): array
    {
        $acls = $this->read($this->client($token)->get($this->base().'/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED'));
        $out = [];

        foreach ((array) ($acls['elements'] ?? []) as $acl) {
            $urn = (string) ($acl['organization'] ?? $acl['organizationTarget'] ?? '');

            if (! preg_match('/^urn:li:organization:(\d+)$/', $urn, $m)) {
                continue;
            }

            $org = $this->read($this->client($token)->get($this->base()."/organizations/{$m[1]}"));
            $followers = $this->read($this->client($token)->get($this->base().'/networkSizes/'.rawurlencode($urn).'?edgeType=COMPANY_FOLLOWED_BY_MEMBER'));
            $vanity = $this->text($org['vanityName'] ?? null);

            $out[] = [
                'external_id' => $m[1],
                'handle' => $vanity,
                'name' => $this->text($org['localizedName'] ?? null),
                // The logo is an image URN that needs a second product to resolve; none is shown.
                'avatar_url' => null,
                'url' => $vanity === null ? null : 'https://www.linkedin.com/company/'.$vanity,
                'followers' => $this->count($followers['firstDegreeSize'] ?? null),
                'posts_count' => null,
                'token' => null,
            ];
        }

        return $out;
    }

    public function posts(string $token, string $externalId): array
    {
        $author = rawurlencode("urn:li:organization:{$externalId}");
        $body = $this->read($this->client($token)->get($this->base()."/posts?q=author&author={$author}&count=".self::RECENT));

        return array_values(array_map(function (array $p) use ($token, $author): array {
            $stats = $this->statistics($token, $author, (string) $p['id']);

            return $this->post([
                'external_id' => (string) $p['id'],
                'kind' => 'post',
                'caption' => $this->text($p['commentary'] ?? null),
                'url' => 'https://www.linkedin.com/feed/update/'.$p['id'],
                'published_at' => isset($p['publishedAt']) ? $this->at(intdiv((int) $p['publishedAt'], 1000)) : null,
                'views' => $this->count($stats['impressionCount'] ?? null),
                'reach' => $this->count($stats['uniqueImpressionsCount'] ?? null),
                'likes' => $this->count($stats['likeCount'] ?? null),
                'comments' => $this->count($stats['commentCount'] ?? null),
                'shares' => $this->count($stats['shareCount'] ?? null),
            ]);
        }, (array) ($body['elements'] ?? [])));
    }

    protected function client(string $token): PendingRequest
    {
        return parent::client($token)->withHeaders([
            'Linkedin-Version' => (string) config("social_platforms.platforms.{$this->provider}.api_version"),
            'X-Restli-Protocol-Version' => '2.0.0',
        ]);
    }

    /** @return array<string,mixed> */
    private function statistics(string $token, string $author, string $urn): array
    {
        $param = str_starts_with($urn, 'urn:li:ugcPost:') ? 'ugcPosts' : 'shares';

        try {
            $body = $this->read($this->client($token)->get($this->base()."/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity={$author}&{$param}=List(".rawurlencode($urn).')'));
        } catch (SocialReadFailed $e) {
            if ($e->authorisationLost) {
                throw $e;
            }

            return [];
        }

        return (array) ($body['elements'][0]['totalShareStatistics'] ?? []);
    }
}
