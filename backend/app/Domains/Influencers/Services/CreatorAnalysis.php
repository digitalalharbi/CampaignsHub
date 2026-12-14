<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Services;

use App\Domains\Influencers\Models\Influencer;
use App\Domains\Influencers\Models\InfluencerDeliverable;
use App\Domains\Influencers\Models\InfluencerDeliverableResult;
use App\Domains\Influencers\Support\ContentEmbed;
use App\Domains\Social\Models\SocialPost;
use App\Domains\Social\Models\SocialProfile;
use App\Domains\Social\Models\SocialProfileDay;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Carbon;

/**
 * CREATOR-ANALYSIS-001 — one creator's advertisements and follower movement, from what is actually on record.
 *
 * «Advertisements» are two honest things and nothing guessed: posts whose caption says so, and work this workspace
 * published with them. A figure nobody measured is absent.
 */
final class CreatorAnalysis
{
    /**
     * Posts gain `embed` and `ad`.
     *
     * @param  list<array<string,mixed>>  $accounts
     * @return list<array<string,mixed>>
     */
    public function accounts(array $accounts): array
    {
        return array_map(static function (array $a): array {
            $a['posts'] = array_map(static fn (array $p): array => $p + [
                'embed' => ContentEmbed::for($p['url'] ?? null, $p['external_id'] ?? null, $a['provider']),
                'ad' => ContentEmbed::saysAd($p['caption'] ?? null),
            ], $a['posts']);

            return $a;
        }, $accounts);
    }

    /**
     * Published work with this creator, newest first, within the clients the reader reaches.
     *
     * @param  list<string>  $collaborationIds
     * @param  array<string,array{title:string,brand:?string}>  $work
     * @return list<array<string,mixed>>
     */
    public function ads(array $collaborationIds, array $work): array
    {
        $done = InfluencerDeliverable::query()->whereIn('collaboration_id', $collaborationIds)
            ->where('status', 'published')->orderByDesc('published_at')->limit(12)->get();
        $results = InfluencerDeliverableResult::query()->whereIn('deliverable_id', $done->modelKeys())
            ->orderBy('measured_at')->get()->toBase()->groupBy('deliverable_id');

        return $done->map(function (InfluencerDeliverable $d) use ($results, $work): array {
            // The latest reading of each figure; a later one that lacks a figure does not blank an earlier one.
            $figures = [];
            foreach ($results->get((string) $d->getKey(), collect()) as $r) {
                foreach (['impressions', 'reach', 'engagements', 'clicks', 'conversions'] as $key) {
                    if ($r->{$key} !== null) {
                        $figures[$key] = (int) $r->{$key};
                    }
                }
            }
            $url = is_string($d->submitted_url) && str_starts_with($d->submitted_url, 'https://') ? $d->submitted_url : null;

            return [
                'id' => (string) $d->getKey(),
                'title' => $work[(string) $d->collaboration_id]['title'] ?? null,
                'brand' => $work[(string) $d->collaboration_id]['brand'] ?? null,
                'provider' => $d->platform,
                'url' => $url,
                'embed' => ContentEmbed::for($url),
                'published_at' => $d->published_at?->toIso8601String(),
                'figures' => (object) $figures,
            ];
        })->all();
    }

    /**
     * What each piece of owed work looks like, for a library of it: the platform's player, a picture and the figures —
     * taken from the creator's synced post at the same address, and from the results somebody recorded. Nothing matched,
     * nothing shown.
     *
     * @param  Collection<int, InfluencerDeliverable>  $deliverables
     * @return array<string, array{embed: ?string, thumbnail_url: ?string, figures: object}> keyed by deliverable id
     */
    public function media(Collection $deliverables, ?string $influencerId): array
    {
        // Matched by the content, not the exact text: a shared link carries tracking that the platform's own does not.
        $posts = ($influencerId === null || $deliverables->pluck('submitted_url')->filter()->isEmpty()) ? collect() : SocialPost::query()
            ->whereIn('social_profile_id', SocialProfile::query()->where('influencer_id', $influencerId)->select('id'))
            ->whereNotNull('url')->orderByDesc('published_at')->limit(300)->get()->keyBy(fn (SocialPost $p): string => ContentEmbed::key($p->url));
        $results = InfluencerDeliverableResult::query()->whereIn('deliverable_id', $deliverables->modelKeys())
            ->orderBy('measured_at')->get()->toBase()->groupBy('deliverable_id');

        return $deliverables->mapWithKeys(function (InfluencerDeliverable $d) use ($posts, $results): array {
            $url = (string) $d->submitted_url;
            $post = $url === '' ? null : $posts->get(ContentEmbed::key($url));
            $figures = [];
            foreach (['views', 'likes', 'comments', 'shares'] as $key) {
                if ($post?->{$key} !== null) {
                    $figures[$key] = (int) $post->{$key};
                }
            }
            foreach ($results->get((string) $d->getKey(), collect()) as $r) {
                foreach (['impressions', 'reach', 'engagements', 'clicks', 'conversions'] as $key) {
                    if ($r->{$key} !== null) {
                        $figures[$key] = (int) $r->{$key};
                    }
                }
            }
            $youtube = preg_match('#^https://(?:www\.|m\.)?(?:youtube\.com/(?:watch\?v=|shorts/)|youtu\.be/)([A-Za-z0-9_-]{11})#', $url, $m) === 1
                ? 'https://i.ytimg.com/vi/'.$m[1].'/hqdefault.jpg' : null;

            return [(string) $d->getKey() => [
                'embed' => ContentEmbed::for($url),
                'thumbnail_url' => $post->thumbnail_url ?? $youtube,
                'figures' => (object) $figures,
            ]];
        })->all();
    }

    /**
     * Followers at the newest reading against the oldest inside the last 28 days, with the days really between them;
     * null without two readings. The span is said with the figure, so twelve days are never called a month.
     *
     * @return array{percent: float, days: int}|null
     */
    public function followerChange(Influencer $creator): ?array
    {
        $profiles = SocialProfile::query()->where('influencer_id', $creator->getKey())->orderByDesc('last_synced_at')->get()
            ->unique(fn (SocialProfile $p): string => $p->provider.'|'.$p->external_id);
        $then = $now = $days = 0;

        foreach ($profiles as $profile) {
            $read = SocialProfileDay::query()->where('social_profile_id', $profile->getKey())->whereNotNull('followers')
                ->where('date', '>=', now()->subDays(CreatorLibrary::DAYS)->toDateString())->orderBy('date')->get();

            if ($read->count() < 2) {
                continue;
            }

            $then += $read->first()->followers;
            $now += $read->last()->followers;
            $days = max($days, (int) round(Carbon::parse($read->first()->date)->diffInDays(Carbon::parse($read->last()->date), true)));
        }

        return $then > 0 ? ['percent' => round(($now - $then) / $then * 100, 1), 'days' => $days] : null;
    }
}
