<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Discovery;

use App\Domains\Campaigns\Services\CoverCache;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\Support\PlatformHttp;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Domains\Social\Models\SocialConnection;
use App\Domains\Social\Services\SocialReadFailed;
use App\Domains\Social\Services\SocialSync;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;

/**
 * CREATOR-DISCOVERY-API-001 — a creator read from the platform's own discovery API, as this workspace's own consent
 * allows. Nothing is scraped, nothing is estimated: a figure the platform did not give is null.
 */
abstract class CreatorSource
{
    public function __construct(protected readonly CoverCache $covers) {}

    /** The platform as a reader knows it: tiktok, instagram, snapchat, youtube. */
    abstract public function platform(): string;

    /** Whose app keys the platform needs. */
    abstract protected function provider(): string;

    abstract protected function connected(): bool;

    /**
     * @param  array{q?:string|null,country?:string|null,min_followers?:int|null,max_followers?:int|null,page?:string|null}  $filters
     * @return array{creators: list<array<string,mixed>>, next: string|null}
     */
    abstract public function search(array $filters): array;

    /** @return array<string,mixed> the profile, with its audience and recent posts where the platform gives them */
    abstract public function profile(string $handle): array;

    /** `needs_keys`, `needs_connect` or `ready`. */
    public function state(): string
    {
        if (! PlatformCredentials::for($this->provider())->isConfigured()) {
            return 'needs_keys';
        }

        return $this->connected() ? 'ready' : 'needs_connect';
    }

    protected function http(): PendingRequest
    {
        return PlatformHttp::client($this->provider());
    }

    /** The newest working consent of this workspace for a social platform, renewed when due. */
    protected function socialToken(string $provider): string
    {
        $connection = SocialConnection::query()->where('provider', $provider)->where('status', 'connected')->latest()->first();

        if ($connection === null) {
            throw new SocialReadFailed('This platform is not connected yet.', true);
        }

        return app(SocialSync::class)->tokenFor($connection);
    }

    /** @return array<string,mixed> */
    protected function json(callable $request): array
    {
        try {
            /** @var Response $response */
            $response = $request();
        } catch (ConnectionException) {
            throw new SocialReadFailed('The platform could not be reached. Try again.');
        }

        $body = (array) $response->json();

        if (! $response->successful()) {
            $said = $body['error']['message'] ?? $body['display_message'] ?? $body['message'] ?? null;

            throw new SocialReadFailed(
                is_string($said) && $said !== '' ? ProviderErrorText::forDisplay($said) : "The platform refused the read ({$response->status()}).",
                $response->status() === 401,
            );
        }

        return $body;
    }

    protected function count(mixed $value): ?int
    {
        return is_numeric($value) && (int) $value >= 0 ? (int) $value : null;
    }

    protected function text(mixed $value): ?string
    {
        return is_string($value) && trim($value) !== '' ? trim($value) : null;
    }

    /** A signed, expiring platform picture is copied into our own storage; any other address is passed on. */
    protected function picture(?string $url): ?string
    {
        if ($url === null || ! CoverCache::isCopyOnlyHost($url)) {
            return $url;
        }

        $key = 'discovery|'.explode('?', $url)[0];

        return Cache::remember('cover:'.hash('sha256', $key), now()->addHours(6), fn (): string => $this->covers->keep($key, $url) ?? '') ?: null;
    }

    /** @param array<string,mixed> $data @return array<string,mixed> */
    protected function creator(array $data): array
    {
        return $data + [
            'platform' => $this->platform(), 'handle' => null, 'name' => null, 'avatar_url' => null, 'url' => null, 'bio' => null,
            'country' => null, 'followers' => null, 'posts_count' => null, 'likes' => null, 'median_views' => null, 'engagement_rate' => null,
        ];
    }

    /** @param array<string,mixed> $data @return array<string,mixed> */
    protected function post(array $data): array
    {
        return $data + [
            'title' => null, 'url' => null, 'embed' => null, 'thumbnail_url' => null, 'published_at' => null,
            'views' => null, 'likes' => null, 'comments' => null, 'shares' => null,
        ];
    }
}
