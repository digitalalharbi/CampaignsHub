<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Services\CoverCache;
use App\Domains\Campaigns\Services\CreativePresenter;
use App\Domains\Campaigns\Services\FilmLink;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Support\ContentCopy;
use App\Domains\Reports\Support\CreativeVisibility;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * MEDIA-FILM-FRESH-001 and MEDIA-PLATFORM-EMBED-001 — Owner, 2026-12-06, on a client's live link: «فيديوهات تيك توك لا
 * تعمل وهي عبارة عن صور فقط غلاف وصور … كل المحتويات تعمل من كل المنصات 100%».
 *
 * Read on that link the same night: 32 of 120 TikTok films drew their cover and no player because the stored film link had
 * lapsed, and 16 Spark posts had no file at all. A film with an expiring link is now handed out as our own address, which
 * renews it from the platform when somebody presses play; a public post the platform will not hand a file for is played
 * by the platform's own embed player.
 */
final class ContentFilmsAlwaysPlayTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        Storage::fake(CoverCache::DISK);
        foreach (['meta', 'tiktok'] as $platform) {
            foreach (PlatformCredentials::for($platform)->requires() as $key) {
                config()->set("ad_platforms.platforms.{$platform}.{$key}", "test-{$key}");
            }
        }
        $this->tenant = Tenant::create(['name' => 'T', 'slug' => 't-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $ws = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
    }

    // ── the payload ──────────────────────────────────────────────────────────────────────────────────────

    public function test_a_lapsed_tiktok_film_with_a_cover_is_still_offered_as_a_film_through_our_address(): void
    {
        $creative = $this->tiktokVideo(['asset_expires_at' => now()->subHour(), 'cover_path' => 'cd/cdef.jpg', 'cover_cached_at' => now()]);

        $preview = app(CreativePresenter::class)->preview($creative);

        $this->assertSame('available', $preview['state']);
        $this->assertSame('/media/covers/cd/cdef.jpg', $preview['thumbnail_url']);
        $this->assertIsString($preview['video_url'], 'the film used to be dropped here, leaving the cover alone');
        $this->assertStringStartsWith('/api/v1/media/films/', (string) $preview['video_url']);
        $this->assertSame((string) $creative->getKey(), FilmLink::open(substr((string) $preview['video_url'], strlen('/api/v1/media/films/'))));
        $this->assertStringNotContainsString((string) $creative->getKey(), (string) $preview['video_url'], 'no internal id travels in a client payload');
        $this->assertStringNotContainsString('tiktokcdn.com', (string) json_encode($preview, JSON_UNESCAPED_SLASHES));
    }

    public function test_a_live_tiktok_link_is_handed_out_as_our_address_too_so_it_cannot_die_mid_session(): void
    {
        $creative = $this->tiktokVideo(['asset_expires_at' => now()->addHours(5), 'cover_path' => 'cd/cdef.jpg', 'cover_cached_at' => now()]);

        $this->assertStringStartsWith('/api/v1/media/films/', (string) app(CreativePresenter::class)->preview($creative)['video_url']);
    }

    public function test_a_film_with_no_expiry_or_no_way_to_renew_keeps_its_direct_link(): void
    {
        $snap = 'https://storage.googleapis.com/ad-manager-creatives-production/film.mp4';
        $snapchat = $this->creative('snapchat', ['format' => 'video', 'video_url' => $snap, 'raw' => ['media_id' => 'm-1']]);

        $this->assertSame($snap, app(CreativePresenter::class)->preview($snapchat)['video_url']);
    }

    public function test_a_spark_post_and_a_youtube_ad_name_the_platform_player_and_nothing_else_does(): void
    {
        $spark = $this->creative('tiktok', ['format' => 'video', 'external_creative_id' => '7432158890123456789', 'raw' => ['media' => 'spark']]);
        $youtube = $this->creative('google', ['format' => 'video', 'external_creative_id' => 'g-1', 'raw' => ['youtube_video_id' => 'dQw4w9WgXcQ']]);
        $library = $this->creative('tiktok', ['format' => 'video', 'external_creative_id' => 'v-9', 'raw' => ['media' => 'video']]);
        $meta = $this->creative('meta', ['format' => 'video', 'external_creative_id' => '120000000000000001']);
        $forged = $this->creative('tiktok', ['format' => 'video', 'external_creative_id' => '74321"><script>', 'raw' => ['media' => 'spark']]);

        $p = app(CreativePresenter::class);
        $this->assertSame('https://www.tiktok.com/player/v1/7432158890123456789', $p->preview($spark)['embed_url']);
        $this->assertSame('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', $p->preview($youtube)['embed_url']);
        $this->assertNull($p->preview($library)['embed_url'], 'an Asset Library video is not a public post');
        $this->assertNull($p->preview($meta)['embed_url']);
        $this->assertNull($p->preview($forged)['embed_url'], 'only an id of the platform\'s own shape');
    }

    /** X-POST-EMBED-001 — X's own embedded post stands in only while we hold no picture of it. */
    public function test_an_x_post_with_no_picture_names_x_own_embedded_post(): void
    {
        $x = fn (string $id, array $over = []): ExternalCreative => $this->creative('x', ['format' => 'text_card', 'external_creative_id' => $id, 'body' => 'احجز مكانك', ...$over]);
        $p = app(CreativePresenter::class);

        $this->assertSame('https://platform.twitter.com/embed/Tweet.html?id=2137319646659584201', $p->preview($x('2137319646659584201'))['embed_url']);
        $this->assertNull($p->preview($x('2137319646659584202', ['cover_path' => 'ab/c.jpg']))['embed_url'], 'our copy is the picture');
        $this->assertNull($p->preview($x('2137319646659584203', ['thumbnail_url' => 'https://pbs.twimg.com/card_img/1/a.jpg']))['embed_url']);
        $this->assertNull($p->preview($x('2137319646659584204', ['raw' => ['media_reason' => 'x_tweet_not_returned']]))['embed_url'], 'usually deleted');
        $this->assertNull($p->preview($x('21"><script>'))['embed_url']);
    }

    public function test_a_client_link_that_hides_the_ad_copy_is_not_given_the_embedded_post(): void
    {
        $preview = ['state' => 'unavailable', 'embed_url' => 'https://platform.twitter.com/embed/Tweet.html?id=2137319646659584201'];
        $film = ['state' => 'available', 'embed_url' => 'https://www.tiktok.com/player/v1/1'];
        $hidden = CreativeVisibility::fromArray(['creatives' => true, 'ad_copy' => false]);

        $this->assertNull(ContentCopy::preview($preview, $hidden)['embed_url']);
        $this->assertSame($film['embed_url'], ContentCopy::preview($film, $hidden)['embed_url']);
        $this->assertSame($preview['embed_url'], ContentCopy::preview($preview, CreativeVisibility::fromArray(['creatives' => true, 'ad_copy' => true]))['embed_url']);
    }

    public function test_a_client_link_with_video_off_carries_no_film_from_anywhere(): void
    {
        $row = ['preview' => ['state' => 'available', 'video_url' => '/api/v1/media/films/x', 'embed_url' => 'https://www.tiktok.com/player/v1/1', 'watch_url' => 'https://fb.me/x']];
        $visibility = CreativeVisibility::fromArray(['creatives' => true, 'video' => false]);

        $out = ContentCopy::media($row, $visibility);

        $this->assertNull($out['preview']['video_url']);
        $this->assertNull($out['preview']['embed_url']);
        $this->assertNull($out['preview']['watch_url']);
    }

    // ── the address ──────────────────────────────────────────────────────────────────────────────────────

    public function test_a_live_stored_link_is_followed_at_once_without_asking_the_platform(): void
    {
        $film = 'https://v16-tt4b.tiktokcdn.com/abc/video.mp4';
        $creative = $this->tiktokVideo(['video_url' => $film, 'asset_expires_at' => now()->addHours(5)]);
        Http::fake();

        $response = $this->get(FilmLink::urlFor((string) $creative->getKey()));

        $response->assertRedirect($film);
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        Http::assertNothingSent();
    }

    public function test_a_lapsed_link_is_renewed_from_tiktok_on_play_and_the_fresh_one_is_kept(): void
    {
        $creative = $this->tiktokVideo(['asset_expires_at' => now()->subHour()]);
        $fresh = 'https://v16m.tiktokcdn.com/fresh.mp4';
        $asked = 0;
        Http::fake(function (Request $request) use ($fresh, &$asked) {
            if (str_contains(urldecode($request->url()), 'file/video/ad/info/')) {
                $asked++;

                return Http::response(['code' => 0, 'message' => 'OK', 'data' => ['list' => [[
                    'video_id' => 'v-1', 'video_cover_url' => 'https://p16-common-sign.tiktokcdn.com/c.jpg', 'preview_url' => $fresh,
                    'preview_url_expire_time' => now()->addHours(6)->format('Y-m-d H:i:s'),
                ]]]]);
            }

            return Http::response('unexpected', 500);
        });

        $url = FilmLink::urlFor((string) $creative->getKey());
        $this->get($url)->assertRedirect($fresh);
        $this->assertSame($fresh, $creative->fresh()?->video_url);
        $this->assertTrue($creative->fresh()?->asset_expires_at?->isFuture());

        $this->get($url)->assertRedirect($fresh);
        $this->assertSame(1, $asked, 'the renewed link serves the next play without another platform call');
    }

    public function test_a_refused_renewal_answers_404_once_and_is_not_asked_again_at_once(): void
    {
        $creative = $this->tiktokVideo(['asset_expires_at' => now()->subHour()]);
        $asked = 0;
        Http::fake(function () use (&$asked) {
            $asked++;

            return Http::response(['code' => 40001, 'message' => 'Insufficient permissions for some videos', 'data' => []]);
        });

        $url = FilmLink::urlFor((string) $creative->getKey());
        $this->get($url)->assertNotFound()->assertJsonPath('success', false);
        $calls = $asked;
        $this->get($url)->assertNotFound();

        $this->assertGreaterThan(0, $calls);
        $this->assertSame($calls, $asked, 'a refusal is remembered for a while, not re-asked on every click');
    }

    public function test_a_forged_damaged_or_old_token_opens_nothing(): void
    {
        $creative = $this->tiktokVideo(['asset_expires_at' => now()->addHours(5)]);
        Http::fake();

        $this->get('/api/v1/media/films/'.str_repeat('A', 40))->assertNotFound();
        $this->assertNull(FilmLink::open((string) $creative->getKey()));

        $old = FilmLink::urlFor((string) $creative->getKey());
        Carbon::setTestNow(now()->addDays(4));
        $this->get($old)->assertNotFound();
        Carbon::setTestNow();
        Http::assertNothingSent();
    }

    /** @param array<string, mixed> $over */
    private function tiktokVideo(array $over = []): ExternalCreative
    {
        $campaign = $this->campaign('tiktok', '7000000000000000001');

        return $this->creative('tiktok', array_merge([
            'external_campaign_id' => $campaign->id, 'external_creative_id' => 'v-1', 'format' => 'video', 'raw' => ['media' => 'video'],
            'video_url' => 'https://v16-tt4b.tiktokcdn.com/old/video.mp4',
        ], $over));
    }

    /** @param array<string, mixed> $over */
    private function creative(string $provider, array $over = []): ExternalCreative
    {
        return ExternalCreative::create(array_merge([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'provider' => $provider,
            'external_creative_id' => $provider.'-1', 'name' => 'Hero', 'format' => 'image', 'status' => 'active',
        ], $over));
    }

    private function campaign(string $provider, string $advertiser): ExternalCampaign
    {
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: $provider, tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDays(30)), connectionName: $provider);
        $account = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->getKey(), 'provider' => $provider,
            'account_type' => 'ad_account', 'external_id' => $advertiser, 'name' => $advertiser, 'status' => 'active', 'discovered_at' => Carbon::now(),
        ]);

        return ExternalCampaign::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id,
            'provider' => $provider, 'external_id' => 'c-'.$advertiser, 'name' => 'C', 'status' => 'active',
        ]);
    }
}
