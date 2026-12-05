<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Services;

use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Integrations\Support\AssetExpiry;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;

/**
 * MEDIA-FILM-FRESH-001 — a film whose platform link dies is handed to the browser as OUR address, never as the dying link.
 *
 * Owner, 2026-12-06, on a client's live link: «فيديوهات تيك توك لا تعمل وهي عبارة عن صور فقط». Read on that link the same
 * night: of 120 TikTok films, 32 drew their cover and no player because the stored `preview_url` had lapsed — TikTok signs
 * a film link for hours — and `CreativePresenter` withholds a lapsed film rather than hand over a dead one. The film was
 * there; only its link was old, and nothing renewed it until the next structure pass happened to list that ad again.
 *
 * So a film with an expiring link is offered as `/api/v1/media/films/{token}`: the token names the creative, encrypted and
 * dated (no internal id travels in a client payload), and the address answers with a redirect to a link that plays NOW —
 * the stored one while it lives, a fresh one asked from the platform through {@see CoverSourceRefresher} once it has
 * lapsed. A film is asked for only when somebody presses play, so opening a page still calls no platform.
 *
 * Snapchat's films carry no expiry and keep their direct link; a platform this product cannot ask again keeps the old
 * behaviour exactly.
 */
final class FilmLink
{
    /** How long one handed-out address opens a film: a page left open over a weekend still plays. */
    private const LIFETIME_DAYS = 3;

    /** A link with less than this left is renewed before it is handed over, so it cannot die mid-play. */
    private const MARGIN_SECONDS = 300;

    /**
     * Our address for this creative's film, or null when its stored link is to be handed over as it is.
     *
     * Only for a film whose link is known to expire (a stored expiry, or one written in the link itself) on a platform the
     * product can ask again for the same creative.
     */
    public static function forCreative(ExternalCreative $creative): ?string
    {
        if ((bool) $creative->is_demo || ! is_string($creative->video_url) || $creative->video_url === '') {
            return null;
        }
        if (! self::expires($creative) || ! self::renewable($creative)) {
            return null;
        }

        return self::urlFor((string) $creative->getKey());
    }

    /** The relative address that opens one creative's film until the token's own date. */
    public static function urlFor(string $creativeId): string
    {
        $payload = json_encode(['c' => $creativeId, 'x' => Carbon::now()->addDays(self::LIFETIME_DAYS)->getTimestamp()], JSON_THROW_ON_ERROR);
        $token = rtrim(strtr(base64_encode(Crypt::encryptString($payload)), '+/', '-_'), '=');

        return '/api/v1/media/films/'.$token;
    }

    /** The creative id a token names, or null when it is forged, damaged or past its date. */
    public static function open(string $token): ?string
    {
        if ($token === '' || strlen($token) > 1024 || preg_match('/^[A-Za-z0-9_-]+$/', $token) !== 1) {
            return null;
        }

        $raw = base64_decode(strtr($token, '-_', '+/'), true);
        if ($raw === false) {
            return null;
        }

        try {
            $payload = json_decode(Crypt::decryptString($raw), true, 4, JSON_THROW_ON_ERROR);
        } catch (DecryptException|\JsonException) {
            return null;
        }

        if (! is_array($payload) || ! is_string($payload['c'] ?? null) || ! is_int($payload['x'] ?? null)) {
            return null;
        }

        return $payload['x'] >= Carbon::now()->getTimestamp() ? $payload['c'] : null;
    }

    /** The stored film link when it still plays for long enough, or null. */
    public static function playable(ExternalCreative $creative): ?string
    {
        $url = $creative->video_url;
        if (! is_string($url) || ! str_starts_with($url, 'https://')) {
            return null;
        }

        $expiry = $creative->asset_expires_at ?? AssetExpiry::fromUrl($url);
        if ($expiry !== null && $expiry->lte(Carbon::now()->addSeconds(self::MARGIN_SECONDS))) {
            return null;
        }

        return $url;
    }

    private static function expires(ExternalCreative $creative): bool
    {
        return $creative->asset_expires_at !== null || AssetExpiry::fromUrl((string) $creative->video_url) !== null;
    }

    /** A platform whose film this product can ask for again, for this creative (the cover refresher's own rule). */
    private static function renewable(ExternalCreative $creative): bool
    {
        return in_array(strtolower((string) $creative->provider), ['meta', 'tiktok'], true)
            && CoverSourceRefresher::recoverable($creative);
    }
}
