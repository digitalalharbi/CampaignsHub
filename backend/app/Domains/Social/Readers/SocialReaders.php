<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

use InvalidArgumentException;

/** One reader per platform key of `config/social_platforms.php`. */
final class SocialReaders
{
    public static function for(string $provider): SocialReader
    {
        return match ($provider) {
            'snapchat_profile' => new SnapchatProfileReader($provider),
            'instagram_profile' => new InstagramReader($provider),
            'instagram_marketplace' => new InstagramMarketplaceReader($provider),
            'facebook_page' => new FacebookPageReader($provider),
            'tiktok_account' => new TikTokReader($provider),
            'youtube' => new YouTubeReader($provider),
            'x_profile' => new XReader($provider),
            'linkedin_page' => new LinkedInReader($provider),
            default => throw new InvalidArgumentException("No social reader for '{$provider}'."),
        };
    }
}
