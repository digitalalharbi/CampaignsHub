<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Influencers\Support\ContentEmbed;
use App\Domains\Social\Readers\InstagramReader;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** CREATOR-ANALYSIS-001 */
final class CreatorAnalysisTest extends TestCase
{
    public function test_a_player_is_built_only_from_a_platforms_own_address(): void
    {
        $this->assertSame('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ', ContentEmbed::for('https://www.youtube.com/watch?v=aqz-KE-bpKQ'));
        $this->assertSame('https://www.tiktok.com/player/v1/7301234567890123456', ContentEmbed::for(null, '7301234567890123456', 'tiktok_account'));
        $this->assertSame('https://www.instagram.com/reel/AbC_1/embed', ContentEmbed::for('https://www.instagram.com/reel/AbC_1/?igsh=x'));
        $this->assertSame('https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPw/embed', ContentEmbed::for('https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPw?sender=x'));
        $this->assertSame(ContentEmbed::key('https://www.tiktok.com/@a/video/123456?is_from=1'), ContentEmbed::key('https://tiktok.com/@a/video/123456/'));
        $this->assertNull(ContentEmbed::for('https://evil.example/youtube.com/watch?v=aqz-KE-bpKQ'));
        $this->assertNull(ContentEmbed::for('javascript:alert(1)'));
    }

    public function test_a_post_is_an_advertisement_only_when_its_own_words_say_so(): void
    {
        foreach (['تجربتي #إعلان', 'new drop #ad', 'إعلان: عرض اليوم', '#شراكة مع علامة 1'] as $caption) {
            $this->assertTrue(ContentEmbed::saysAd($caption), $caption);
        }
        foreach (['#adventure في الجبل', 'أعلنت النتائج', null] as $caption) {
            $this->assertFalse(ContentEmbed::saysAd($caption), (string) $caption);
        }
    }

    public function test_watch_time_is_asked_apart_so_a_refusal_loses_nothing_else(): void
    {
        Http::fake(function ($request) {
            if (str_contains($request->url(), '/insights')) {
                return str_contains($request->url(), 'ig_reels_avg_watch_time')
                    ? Http::response(['error' => ['code' => 100]], 400)
                    : Http::response(['data' => [['name' => 'views', 'values' => [['value' => 500]]]]]);
            }

            return Http::response(['data' => [['id' => '9', 'media_type' => 'VIDEO', 'like_count' => 4]]]);
        });

        $post = (new InstagramReader('instagram_profile'))->posts('t', '1')[0];

        $this->assertSame(500, $post['views']);
        $this->assertNull($post['avg_watch_ms']);
    }

    public function test_instagram_follower_counts_become_shares_and_a_refusal_says_nothing(): void
    {
        $rows = fn (array $results) => Http::response(['data' => [['total_value' => ['breakdowns' => [['results' => $results]]]]]]);
        Http::fake(fn ($request) => str_contains($request->url(), 'breakdown=country')
            ? $rows([['dimension_values' => ['SA'], 'value' => 90], ['dimension_values' => ['KW'], 'value' => 10]])
            : $rows([['dimension_values' => ['18-24', 'F'], 'value' => 75], ['dimension_values' => ['25-34', 'M'], 'value' => 25]]));

        $audience = (new InstagramReader('instagram_profile'))->audience('t', '1');

        $this->assertEquals(['female' => 75.0, 'male' => 25.0], $audience['gender']);
        $this->assertEquals(['female' => 75.0], $audience['age_gender']['18-24']);
        $this->assertEquals(['SA' => 90.0, 'KW' => 10.0], $audience['countries']);

        Http::swap(new Factory);
        Http::fake(['*' => Http::response(['error' => ['code' => 100]], 400)]);
        $this->assertSame([], (new InstagramReader('instagram_profile'))->audience('t', '1'));
    }
}
