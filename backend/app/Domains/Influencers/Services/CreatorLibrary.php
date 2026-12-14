<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Services;

use App\Domains\Social\Models\SocialPost;
use App\Domains\Social\Models\SocialProfile;
use Illuminate\Support\Collection;

/**
 * CREATOR-LIBRARY-001 — what the platforms have said about creators on the roster, gathered by person.
 *
 * Only synced profiles contribute. A figure no platform gave is null, never zero, and nothing is estimated. The roster is
 * agency-wide, so a creator's profiles are read across the workspace's projects (tenant scope still applies).
 */
final class CreatorLibrary
{
    public const DAYS = 28;

    /**
     * @param  list<string>  $influencerIds
     * @return array<string, array<string,mixed>> keyed by influencer id; a creator with no profile is absent
     */
    public function summaries(array $influencerIds): array
    {
        $profiles = $this->profiles($influencerIds);
        $recent = SocialPost::query()->whereIn('social_profile_id', $profiles->modelKeys())
            ->where('published_at', '>=', now()->subDays(self::DAYS))
            ->get(['social_profile_id', 'views'])->groupBy('social_profile_id');
        $stills = SocialPost::query()->whereIn('social_profile_id', $profiles->modelKeys())->whereNotNull('thumbnail_url')
            ->orderByDesc('published_at')->limit(600)->get(['social_profile_id', 'thumbnail_url'])->groupBy('social_profile_id');

        return $profiles->groupBy('influencer_id')->map(function (Collection $mine) use ($recent, $stills): array {
            $posts = $mine->flatMap(fn (SocialProfile $p) => $recent->get($p->getKey(), collect()));

            return [
                'accounts' => $mine->map(fn (SocialProfile $p): array => $this->account($p))->values()->all(),
                'followers' => $this->sum($mine->pluck('followers')),
                'recent_views' => $this->sum($posts->pluck('views')),
                'stills' => $mine->flatMap(fn (SocialProfile $p) => $stills->get($p->getKey(), collect())->pluck('thumbnail_url'))->take(3)->values()->all(),
                'synced_at' => $mine->max('last_synced_at')?->toIso8601String(),
            ];
        })->all();
    }

    /** @return list<array<string,mixed>> every account of one creator, each with its recent posts */
    public function accounts(string $influencerId): array
    {
        return $this->profiles([$influencerId])->map(fn (SocialProfile $p): array => $this->account($p) + [
            'posts' => SocialPost::query()->where('social_profile_id', $p->getKey())->orderByDesc('published_at')->limit(12)
                ->get(['id', 'external_id', 'kind', 'caption', 'url', 'thumbnail_url', 'published_at', 'views', 'likes', 'comments', 'shares', 'reach', 'saves', 'avg_watch_ms'])->toArray(),
        ])->values()->all();
    }

    /**
     * One row per platform account, however many projects connected it — the freshest reading wins.
     *
     * @param  list<string>  $influencerIds
     * @return \Illuminate\Database\Eloquent\Collection<int, SocialProfile>
     */
    private function profiles(array $influencerIds)
    {
        return SocialProfile::query()->whereIn('influencer_id', $influencerIds)->orderByDesc('last_synced_at')->get()
            ->unique(fn (SocialProfile $p): string => $p->influencer_id.'|'.$p->provider.'|'.$p->external_id)->values();
    }

    /** @return array<string,mixed> */
    private function account(SocialProfile $p): array
    {
        return [
            'id' => (string) $p->getKey(), 'provider' => $p->provider, 'handle' => $p->handle, 'name' => $p->name,
            'avatar_url' => $p->avatar_url, 'url' => $p->url, 'followers' => $p->followers,
            'synced_at' => $p->last_synced_at?->toIso8601String(),
        ];
    }

    /** @param Collection<int, mixed> $values */
    private function sum(Collection $values): ?int
    {
        $known = $values->filter(static fn ($v): bool => $v !== null);

        return $known->isEmpty() ? null : (int) $known->sum();
    }
}
