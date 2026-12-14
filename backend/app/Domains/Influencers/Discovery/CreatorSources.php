<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Discovery;

/** The platforms whose creators can be read directly, in the product's own order. */
final class CreatorSources
{
    private const CLASSES = [
        'snapchat' => SnapchatCreators::class,
        'tiktok' => TikTokCreators::class,
        'instagram' => InstagramCreators::class,
        'youtube' => YouTubeCreators::class,
    ];

    public static function for(string $platform): CreatorSource
    {
        abort_unless(isset(self::CLASSES[$platform]), 404);

        return app(self::CLASSES[$platform]);
    }

    /** @return list<CreatorSource> */
    public static function all(): array
    {
        return array_values(array_map(static fn (string $class): CreatorSource => app($class), self::CLASSES));
    }
}
