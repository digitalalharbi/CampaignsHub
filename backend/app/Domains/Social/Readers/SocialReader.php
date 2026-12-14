<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

use App\Domains\Integrations\Support\PlatformHttp;
use App\Domains\Social\Services\SocialReadFailed;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Carbon;

/**
 * SOCIAL-ACCOUNTS-001 — what one platform says about the profiles a consent reaches, and their recent posts.
 *
 * A figure the platform does not give is NULL. Nothing is estimated, and nothing is written from here.
 *
 * Profile: external_id, handle, name, avatar_url, url, followers, posts_count, token (a page's own token, else null).
 * Post: external_id, kind, caption, url, thumbnail_url, published_at, views, reach, likes, comments, shares, saves.
 */
abstract class SocialReader
{
    public const RECENT = 25;

    public function __construct(protected readonly string $provider) {}

    /** @return list<array<string,mixed>> */
    abstract public function profiles(string $token): array;

    /** @return list<array<string,mixed>> */
    abstract public function posts(string $token, string $externalId): array;

    /**
     * Who follows this profile, as shares of 100: `gender`, `ages`, `countries`, and `age_gender` (age → gender → share).
     * Empty where the platform says nothing, which is the default.
     *
     * @return array<string, array<string,mixed>>
     */
    public function audience(string $token, string $externalId): array
    {
        return [];
    }

    protected function base(): string
    {
        return rtrim((string) config("social_platforms.platforms.{$this->provider}.api_base"), '/');
    }

    protected function client(string $token): PendingRequest
    {
        return PlatformHttp::client($this->provider)->withToken($token)->acceptJson();
    }

    /** @return array<string,mixed> */
    protected function read(Response $response): array
    {
        if (! $response->successful()) {
            throw new SocialReadFailed(
                "The {$this->provider} read was refused ({$response->status()}).",
                // Meta answers 400 with code 190 for a dead token.
                $response->status() === 401 || (int) $response->json('error.code') === 190,
            );
        }

        return (array) $response->json();
    }

    protected function count(mixed $value): ?int
    {
        return is_numeric($value) && (int) $value >= 0 ? (int) $value : null;
    }

    protected function text(mixed $value): ?string
    {
        return is_string($value) && $value !== '' ? $value : null;
    }

    protected function at(mixed $value): ?Carbon
    {
        if (is_numeric($value)) {
            return Carbon::createFromTimestamp((int) $value);
        }

        return is_string($value) && $value !== '' ? Carbon::parse($value) : null;
    }

    /**
     * A post's counts, every one unknown until the platform names it.
     *
     * @param  array<string,mixed>  $known
     * @return array<string,mixed>
     */
    protected function post(array $known): array
    {
        return $known + [
            'kind' => null, 'caption' => null, 'url' => null, 'thumbnail_url' => null, 'published_at' => null,
            'views' => null, 'reach' => null, 'likes' => null, 'comments' => null, 'shares' => null, 'saves' => null,
        ];
    }
}
