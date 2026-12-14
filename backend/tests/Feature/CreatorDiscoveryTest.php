<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Models\Project;
use App\Domains\Social\Models\SocialConnection;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** CREATOR-DISCOVERY-API-001 — creators read straight from the platforms' own APIs. */
final class CreatorDiscoveryTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withInfluencersEnabled();
        $this->seed(PermissionSeeder::class);

        foreach (['youtube', 'snapchat_profile', 'instagram_marketplace'] as $p) {
            config()->set("social_platforms.platforms.{$p}.client_id", 'cid');
            config()->set("social_platforms.platforms.{$p}.client_secret", 'secret');
        }
        config()->set('ad_platforms.platforms.tiktok.client_id', 'app');
        config()->set('ad_platforms.platforms.tiktok.client_secret', 'sec');

        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Owner', 'slug' => 'owner']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'O', 'email' => 'o@a.test', 'password' => 'secret123']);
        $this->grantMembership($this->owner, $this->tenant, Portal::Influencers, 'member');
        $this->owner->assignRole($role);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'P', 'status' => 'active']);
        $this->actingAs($this->owner, 'sanctum');
    }

    private function social(string $provider): void
    {
        SocialConnection::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'provider' => $provider, 'access_token' => 'held', 'status' => 'connected']);
    }

    private function tiktok(): void
    {
        app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'tiktok', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: 'tiktok');
    }

    public function test_each_platform_says_what_it_still_needs(): void
    {
        config()->set('social_platforms.platforms.snapchat_profile.client_id', null);
        $this->social('youtube');

        $states = collect($this->getJson('/api/v1/influencers/network/live')->assertOk()->json('data'))->pluck('state', 'platform');

        $this->assertSame('needs_keys', $states['snapchat']);
        $this->assertSame('needs_connect', $states['tiktok']);
        $this->assertSame('needs_connect', $states['instagram']);
        $this->assertSame('ready', $states['youtube']);
    }

    public function test_tiktok_creators_are_read_through_tiktok_one_and_kept_with_the_platforms_figures(): void
    {
        $this->tiktok();
        Http::fake([
            '*tto/oauth2/tcm/*' => Http::response(['code' => 0, 'data' => ['tto_tcm_account_ids' => ['77']]]),
            '*tto/tcm/creator/discover/*' => Http::response(['code' => 0, 'data' => ['creators' => [['handle_name' => 'sara', 'display_name' => 'Sara', 'followers_count' => 5000]], 'page_info' => ['total_page' => 2]]]),
            '*tto/tcm/creator/public/video/list/*' => Http::response(['code' => 0, 'data' => ['posts' => [['video_id' => '9', 'embed_url' => 'https://www.tiktok.com/player/v1/9', 'video_views' => 100, 'likes' => 4]]]]),
            '*tto/tcm/creator/public/*' => Http::response(['code' => 0, 'data' => ['handle_name' => 'sara', 'display_name' => 'Sara', 'followers_count' => 5000, 'engagement_rate' => 0.0425, 'country_code' => 'SA', 'audience_genders' => [['gender' => 'Female', 'percentage' => 0.65]]]]),
        ]);

        $found = $this->getJson('/api/v1/influencers/network/live/tiktok?q=beauty')->assertOk()->json('data');
        $this->assertSame('sara', $found['creators'][0]['handle']);
        $this->assertSame('2', $found['next']);
        Http::assertSent(fn ($r) => str_contains($r->url(), 'discover') && str_contains($r->url(), 'tto_tcm_account_id=77') && str_contains(urldecode($r->url()), 'country_codes=["SA"]') && $r->header('Access-Token') === ['AT']);

        $p = $this->getJson('/api/v1/influencers/network/live/tiktok/sara')->assertOk()->json('data');
        $this->assertSame(4.25, $p['engagement_rate']);
        $this->assertEquals(65, $p['audience']['gender']['female']);
        $this->assertSame(100, $p['posts'][0]['views']);
        $this->assertNull($p['posts'][0]['comments']);

        $id = $this->postJson('/api/v1/influencers/network/live/tiktok/sara')->assertOk()->json('data.id');
        $this->assertSame($id, $this->postJson('/api/v1/influencers/network/live/tiktok/sara')->json('data.id'));
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $this->assertSame(1, Influencer::query()->count());
        $this->assertSame(5000, Influencer::query()->first()->followers);
    }

    public function test_a_tiktok_refusal_is_shown_in_the_platforms_words(): void
    {
        $this->tiktok();
        Http::fake([
            '*tto/oauth2/tcm/*' => Http::response(['code' => 0, 'data' => ['tto_tcm_account_ids' => ['77']]]),
            '*' => Http::response(['code' => 40002, 'message' => 'creator not on TikTok One']),
        ]);

        $this->getJson('/api/v1/influencers/network/live/tiktok/nobody')->assertStatus(422)->assertJsonPath('errors.platform.0', 'TikTok: creator not on TikTok One');
    }

    public function test_youtube_snapchat_and_instagram_are_read_from_their_own_endpoints(): void
    {
        $this->social('youtube');
        $this->social('snapchat_profile');
        $this->social('instagram_marketplace');
        Http::fake([
            '*youtube/v3/channels*' => Http::response(['items' => [['id' => 'UC1', 'snippet' => ['title' => 'Y', 'customUrl' => '@y'], 'statistics' => ['subscriberCount' => '42']]]]),
            '*public_profiles/search*' => Http::response(['request_status' => 'SUCCESS', 'public_profiles' => [['public_profile' => ['id' => 'p1', 'snap_user_name' => 'omar', 'display_name' => 'Omar', 'subscriber_count' => '210']]]]),
            '*public_profiles/p1/spotlights*' => Http::response(['spotlights' => [['spotlight' => ['id' => 's1', 'thumbnail_url' => 'https://cf-st.sc-cdn.net/a.jpg']]]]),
            '*me/accounts*' => Http::response(['data' => [['access_token' => 'PAGE', 'instagram_business_account' => ['id' => '55']]]]),
            '*55/creator_marketplace_creators*' => Http::response(['data' => [['username' => 'lina', 'country' => 'SA', 'insights' => ['data' => [['name' => 'total_followers', 'total_value' => ['value' => 900]]]]]]]),
        ]);

        $this->assertSame(42, $this->getJson('/api/v1/influencers/network/live/youtube/y')->assertOk()->json('data.followers'));
        $snap = $this->getJson('/api/v1/influencers/network/live/snapchat/omar')->assertOk()->json('data');
        $this->assertSame(210, $snap['followers']);
        $this->assertSame('s1', $snap['posts'][0]['id']);
        $this->assertNull($snap['posts'][0]['views']);
        $this->assertSame(900, $this->getJson('/api/v1/influencers/network/live/instagram?q=beauty')->assertOk()->json('data.creators.0.followers'));
        $this->assertSame(900, $this->getJson('/api/v1/influencers/network/live/instagram/lina')->assertOk()->json('data.followers'));
    }

    public function test_an_unknown_platform_is_not_found(): void
    {
        $this->getJson('/api/v1/influencers/network/live/linkedin')->assertNotFound();
    }
}
