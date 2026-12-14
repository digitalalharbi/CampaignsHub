<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Support;

/**
 * CREATOR-ANALYSIS-001 — the platform's own player for a piece of content, so it is watched without us copying the film.
 *
 * The address is built from an id matched strictly, on the platform's own domain; a link that does not match gets no
 * player, and the reader is offered the link itself instead.
 */
final class ContentEmbed
{
    public static function for(?string $url, ?string $externalId = null, ?string $provider = null): ?string
    {
        $url = (string) $url;

        if (preg_match('#^https://(?:www\.|m\.)?(?:youtube\.com/(?:watch\?v=|shorts/)|youtu\.be/)([A-Za-z0-9_-]{11})#', $url, $m)) {
            return 'https://www.youtube-nocookie.com/embed/'.$m[1];
        }

        if (preg_match('#^https://(?:www\.)?tiktok\.com/@[A-Za-z0-9_.]+/video/(\d{6,25})#', $url, $m)) {
            return 'https://www.tiktok.com/player/v1/'.$m[1];
        }

        if ($provider === 'tiktok_account' && preg_match('#^\d{6,25}$#', (string) $externalId)) {
            return 'https://www.tiktok.com/player/v1/'.$externalId;
        }

        if (preg_match('#^https://(?:www\.)?instagram\.com/(p|reel|tv)/([A-Za-z0-9_-]+)#', $url, $m)) {
            return "https://www.instagram.com/{$m[1]}/{$m[2]}/embed";
        }

        // Snapchat's own embed of a Spotlight.
        if (preg_match('#^https://(?:www\.)?snapchat\.com/(?:@[A-Za-z0-9._-]+/)?spotlight/([A-Za-z0-9_-]{8,})#', $url, $m)) {
            return 'https://www.snapchat.com/spotlight/'.$m[1].'/embed';
        }

        if (preg_match('#^https://(?:www\.)?facebook\.com/[^?\#]+/(?:posts|videos|reel)/#', $url)) {
            return 'https://www.facebook.com/plugins/post.php?href='.rawurlencode($url);
        }

        return null;
    }

    /** One address for one piece of content: without «www», the share query or a trailing slash. YouTube keeps its video id. */
    public static function key(?string $url): string
    {
        $url = preg_replace('#^https?://(www\.|m\.)?#i', '', trim((string) $url)) ?? '';

        if (preg_match('#^(?:youtube\.com/(?:watch\?v=|shorts/)|youtu\.be/)([A-Za-z0-9_-]{11})#', $url, $m)) {
            return 'youtube/'.$m[1];
        }

        return rtrim(strtok($url, '?#') ?: '', '/');
    }

    /** Whether the caption itself says it is an advertisement. Read from its words, and named as such on screen. */
    public static function saysAd(?string $caption): bool
    {
        return preg_match('/(#(ad|ads|sponsored|partnership|paidpartnership|إعلان|اعلان|برعاية|شراكة|إعلاني)(?![\p{L}\p{N}_]))|(^\s*(إعلان|اعلان)\b)/iu', (string) $caption) === 1;
    }
}
