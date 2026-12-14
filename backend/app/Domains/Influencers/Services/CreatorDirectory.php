<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Services;

use App\Domains\Influencers\Models\Influencer;
use App\Domains\Influencers\Models\InfluencerCollaboration;
use App\Domains\Social\Models\SocialPost;
use App\Domains\Social\Models\SocialProfile;
use Illuminate\Support\Collection;

/**
 * CREATOR-NETWORK-001 — the roster read as a directory: filtered, ranked and drawn as creator cards.
 *
 * A figure comes from a connected account first, else from what was imported or entered, and says which. A figure nobody
 * gave is null. «Partnership experience» is this workspace's own collaborations for clients the reader may see — never
 * another workspace's.
 */
final class CreatorDirectory
{
    private const PLATFORM_WORDS = [
        'snapchat' => ['سناب', 'سناب شات'], 'tiktok' => ['تيك توك', 'tik tok'], 'meta' => ['ميتا', 'انستقرام', 'instagram', 'facebook', 'فيسبوك'],
        'youtube' => ['يوتيوب'], 'linkedin' => ['لينكد ان', 'لينكدان'], 'x' => ['اكس', 'تويتر', 'twitter'],
    ];

    public function __construct(private readonly CreatorLibrary $library) {}

    /**
     * Matching creators, most followed first.
     *
     * @param  array<string,mixed>  $filters  q, platform, category, country, min_followers, min_views, partnership, ids
     * @param  list<string>|null  $clientIds  the reader's client ceiling; null is unrestricted
     * @return Collection<int, Influencer>
     */
    public function find(array $filters, ?array $clientIds): Collection
    {
        $query = Influencer::query();

        if (($ids = $filters['ids'] ?? null) !== null) {
            $query->whereKey($ids);
        }
        if (($country = $filters['country'] ?? null) !== null && $country !== '') {
            $query->where('country', $country);
        }
        if (($category = $filters['category'] ?? null) !== null && $category !== '') {
            $query->whereJsonContains('categories', $category);
        }

        $creators = $query->get();
        $synced = SocialProfile::query()->whereIn('influencer_id', $creators->pluck('id')->all())->get(['id', 'influencer_id', 'provider', 'followers', 'handle', 'name'])->toBase()->groupBy('influencer_id');

        $words = array_values(array_filter(preg_split('/\s+/u', self::plain((string) ($filters['q'] ?? ''))) ?: []));
        if ($words !== []) {
            $text = $this->searchable($creators, $synced, $clientIds);
            $creators = $creators->filter(function (Influencer $i) use ($words, $text): bool {
                foreach ($words as $word) {
                    if (! str_contains($text[(string) $i->getKey()] ?? '', $word)) {
                        return false;
                    }
                }

                return true;
            });
        }

        if (($platform = (string) ($filters['platform'] ?? '')) !== '') {
            $creators = $creators->filter(fn (Influencer $i): bool => in_array($platform, $this->platforms($i, $synced->get($i->getKey(), collect())), true));
        }
        if (! empty($filters['partnership'])) {
            $partnered = $this->collaborations($creators->pluck('id')->all(), $clientIds)->keys()->all();
            $creators = $creators->filter(fn (Influencer $i): bool => in_array((string) $i->getKey(), $partnered, true));
        }

        $followers = fn (Influencer $i): ?int => $synced->get($i->getKey(), collect())->pluck('followers')->filter()->sum() ?: $i->followers;

        if (($min = (int) ($filters['min_followers'] ?? 0)) > 0) {
            $creators = $creators->filter(fn (Influencer $i): bool => (int) $followers($i) >= $min);
        }
        if (($views = (int) ($filters['min_views'] ?? 0)) > 0) {
            $summaries = $this->library->summaries($creators->pluck('id')->all());
            $creators = $creators->filter(fn (Influencer $i): bool => (int) ($summaries[(string) $i->getKey()]['recent_views'] ?? $i->metrics['views_28d'] ?? 0) >= $views);
        }

        return $creators->sortByDesc(fn (Influencer $i): int => (int) $followers($i))->values();
    }

    /**
     * Everything a search term may land on, per creator: name, handles, country, categories, platforms, the brands and
     * titles of the work the reader may see, connected profiles and what they posted.
     *
     * @param  Collection<int, Influencer>  $creators
     * @param  Collection<(int|string), Collection<int, SocialProfile>>  $synced
     * @param  list<string>|null  $clientIds
     * @return array<string,string>
     */
    private function searchable(Collection $creators, Collection $synced, ?array $clientIds): array
    {
        $ids = $creators->map(fn (Influencer $i): string => (string) $i->getKey())->all();
        $work = $this->collaborations($ids, $clientIds);
        $profileIds = $synced->flatten(1)->pluck('id')->all();
        $captions = SocialPost::query()->whereIn('social_profile_id', $profileIds)->whereNotNull('caption')->get(['social_profile_id', 'caption'])->groupBy('social_profile_id');

        $out = [];
        foreach ($creators as $i) {
            $profiles = $synced->get($i->getKey(), collect());
            $parts = [$i->name, $i->handle, $i->country, ...($i->categories ?? [])];
            if ($i->country !== null && strlen($i->country) === 2) {
                array_push($parts, \Locale::getDisplayRegion('-'.$i->country, 'ar'), \Locale::getDisplayRegion('-'.$i->country, 'en'));
            }
            foreach ($this->platforms($i, $profiles) as $family) {
                array_push($parts, $family, ...(self::PLATFORM_WORDS[$family] ?? []));
            }
            foreach ($work->get((string) $i->getKey(), collect()) as $c) {
                array_push($parts, $c->title, $c->client?->name);
            }
            foreach ($profiles as $p) {
                array_push($parts, $p->handle, $p->name, ...$captions->get($p->getKey(), collect())->pluck('caption')->all());
            }
            $out[(string) $i->getKey()] = self::plain(implode(' ', array_filter($parts)));
        }

        return $out;
    }

    /** Lower case, and the Arabic letters people type interchangeably read as one. */
    private static function plain(string $value): string
    {
        return strtr(mb_strtolower(trim($value)), ['أ' => 'ا', 'إ' => 'ا', 'آ' => 'ا', 'ة' => 'ه', 'ى' => 'ي']);
    }

    /**
     * @param  Collection<int, Influencer>  $creators
     * @param  list<string>|null  $clientIds
     * @return list<array<string,mixed>>
     */
    public function cards(Collection $creators, ?array $clientIds, bool $canContact): array
    {
        $ids = $creators->map(fn (Influencer $i): string => (string) $i->getKey())->all();
        $synced = $this->library->summaries($ids);
        $partners = $this->collaborations($ids, $clientIds);

        return $creators->map(fn (Influencer $i): array => $this->card($i, $synced[(string) $i->getKey()] ?? null, $partners->get((string) $i->getKey()), $canContact))->values()->all();
    }

    /**
     * @param  list<string>|null  $clientIds
     * @return Collection<string, Collection<int, InfluencerCollaboration>> keyed by creator id
     */
    public function collaborations(array $ids, ?array $clientIds): Collection
    {
        return InfluencerCollaboration::query()->with('client')->whereIn('influencer_id', $ids)
            ->when($clientIds !== null, fn ($q) => $q->where(fn ($w) => $w->whereNull('client_workspace_id')->orWhereIn('client_workspace_id', $clientIds)))
            ->orderByDesc('created_at')->get()->toBase()->groupBy('influencer_id');
    }

    /** @return list<string> the platform families a creator is on */
    public function platforms(Influencer $i, Collection $profiles): array
    {
        $families = $profiles->map(fn (SocialProfile $p): string => self::family($p->provider))->all();

        if ($i->primary_platform !== null && $i->primary_platform !== '') {
            $families[] = self::family($i->primary_platform);
        }

        return array_values(array_unique($families));
    }

    /** `instagram_profile`, `Instagram` and `facebook_page` are filed under the platform a reader filters by. */
    public static function family(string $provider): string
    {
        $key = mb_strtolower(trim($provider));

        return match (true) {
            str_starts_with($key, 'snap') => 'snapchat',
            str_starts_with($key, 'tiktok') => 'tiktok',
            str_starts_with($key, 'instagram'), str_starts_with($key, 'facebook'), $key === 'meta' => 'meta',
            str_starts_with($key, 'youtube') => 'youtube',
            str_starts_with($key, 'linkedin') => 'linkedin',
            str_starts_with($key, 'x_'), $key === 'x', $key === 'twitter' => 'x',
            default => $key,
        };
    }

    /**
     * @param  array<string,mixed>|null  $synced
     * @param  Collection<int, InfluencerCollaboration>|null  $work
     * @return array<string,mixed>
     */
    private function card(Influencer $i, ?array $synced, ?Collection $work, bool $canContact): array
    {
        $brands = ($work ?? collect())->map(fn (InfluencerCollaboration $c): ?string => $c->client?->name)->filter()->unique()->values();
        $profiles = collect($synced['accounts'] ?? []);
        $avatar = $profiles->pluck('avatar_url')->filter()->first();

        return [
            'id' => (string) $i->getKey(),
            'name' => $i->name,
            'handle' => $i->handle ?? $profiles->pluck('handle')->filter()->first(),
            'country' => $i->country,
            'categories' => $i->categories ?? [],
            'avatar_url' => $avatar ?? ($i->metrics['avatar_url'] ?? null),
            'platforms' => array_values(array_unique(array_merge(
                $profiles->map(fn (array $a): string => self::family($a['provider']))->all(),
                $i->primary_platform ? [self::family($i->primary_platform)] : [],
            ))),
            'partnership' => ($work === null || $work->isEmpty()) ? null : ['brand' => $brands->first(), 'others' => max(0, $brands->count() - 1)],
            'followers' => $synced['followers'] ?? $i->followers,
            'views_28d' => $synced['recent_views'] ?? ($i->metrics['views_28d'] ?? null),
            'returning_rate' => $i->metrics['returning_rate'] ?? null,
            'stills' => $synced['stills'] ?? [],
            'source' => $synced !== null ? 'connected' : 'manual',
            'updated_at' => $synced['synced_at'] ?? ($i->metrics['as_of'] ?? $i->updated_at?->toIso8601String()),
            'email' => $canContact ? $i->contact_email : null,
            'phone' => $canContact ? $i->contact_phone : null,
        ];
    }
}
