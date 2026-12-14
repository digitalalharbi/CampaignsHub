<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Integrations\Catalogue\SocialProviders;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\OAuth\AuthorizationState;
use App\Domains\Projects\Models\Project;
use App\Domains\Social\Jobs\SyncSocialConnectionJob;
use App\Domains\Social\Models\SocialConnection;
use App\Domains\Social\Models\SocialPost;
use App\Domains\Social\Models\SocialProfile;
use App\Domains\Social\Models\SocialProfileDay;
use App\Domains\Social\Services\SocialSync;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** SOCIAL-ACCOUNTS-001 */
final class SocialAccountsTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Tenant $tenant;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        [$this->tenant, $this->owner, $this->project] = $this->workspace('a');
        config()->set('social_platforms.platforms.youtube.client_id', 'cid');
        config()->set('social_platforms.platforms.youtube.client_secret', 'secret');
    }

    public function test_an_unconfigured_platform_is_listed_as_unavailable_and_refuses_to_start(): void
    {
        $platforms = collect($this->read()->json('data.platforms'))->keyBy('key');

        $this->assertCount(8, $platforms);
        $this->assertTrue($platforms['youtube']['available']);
        $this->assertFalse($platforms['instagram_profile']['available']);
        $this->actingAs($this->owner, 'sanctum')->postJson($this->url('instagram_profile/oauth/start'))->assertStatus(422);
    }

    public function test_the_consent_asks_for_read_scopes_only_and_returns_to_the_project(): void
    {
        $url = $this->actingAs($this->owner, 'sanctum')->postJson($this->url('youtube/oauth/start'))->assertOk()->json('data.authorization_url');
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

        $this->assertSame('https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly', $query['scope']);
        $this->assertSame('offline', $query['access_type']);
        $this->assertStringEndsWith('/api/v1/oauth/social/youtube/callback', $query['redirect_uri']);
    }

    public function test_the_callback_stores_tokens_encrypted_and_reads_the_profile_and_its_posts(): void
    {
        $this->fakeYouTube();
        $state = AuthorizationState::issue($this->tenant->id, 'youtube', $this->owner->id, extra: ['project_id' => $this->project->id]);

        $target = $this->get("/api/v1/oauth/social/youtube/callback?state={$state}&code=c1")->assertRedirect()->headers->get('Location');

        $this->assertStringContainsString('/app/integrations?section=platforms&social=youtube&outcome=connected', (string) $target);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $this->assertNotSame('at', \DB::table('social_connections')->value('access_token'));
        $this->assertSame(1200, SocialProfile::query()->sole()->followers);
        $this->assertSame(50, SocialPost::query()->sole()->views);
        // No share count from this platform: unknown, not zero.
        $this->assertNull(SocialPost::query()->sole()->shares);
        // Nothing of it reaches the advertising side.
        $this->assertSame(0, ProviderConnection::withoutGlobalScopes()->count());

        // A used state opens nothing twice.
        $this->assertStringContainsString('outcome=invalid_state', (string) $this->get("/api/v1/oauth/social/youtube/callback?state={$state}&code=c1")->headers->get('Location'));

        $body = $this->read();
        $this->assertStringNotContainsString('"at"', $body->getContent());
        $this->assertStringNotContainsString('token', strtolower((string) json_encode($body->json('data.profiles'))));
    }

    public function test_reading_again_and_consenting_again_keep_one_profile_and_one_post(): void
    {
        $this->fakeYouTube();
        $this->read();
        $first = $this->connection();
        app(SocialSync::class)->connection($first);
        app(SocialSync::class)->connection($first->fresh());
        app(SocialSync::class)->connection($this->connection());

        $this->assertSame(1, SocialProfile::query()->count());
        $this->assertSame(1, SocialPost::query()->count());
        $this->assertSame(1, SocialProfileDay::query()->count());
    }

    public function test_a_hidden_follower_count_is_unknown_and_a_dead_token_asks_to_reconnect(): void
    {
        $this->fakeYouTube(hidden: true);
        $connection = $this->connection();
        app(SocialSync::class)->connection($connection);
        $this->assertNull(SocialProfile::query()->sole()->followers);

        $this->app->forgetInstance(Factory::class);
        Http::swap(new Factory);
        Http::fake(['*' => Http::response([], 401)]);
        app(SocialSync::class)->connection($connection->fresh());

        $this->assertSame('error', $connection->fresh()->status);
        $this->assertSame(1, SocialPost::query()->count());
    }

    public function test_an_expired_token_is_refreshed_and_the_new_one_is_kept(): void
    {
        $this->fakeYouTube();
        $connection = $this->connection(['token_expires_at' => now()->subMinute(), 'refresh_token' => 'rt-old']);

        app(SocialSync::class)->connection($connection);

        $this->assertSame('at', $connection->fresh()->access_token);
        $this->assertSame('rt', $connection->fresh()->refresh_token);
    }

    public function test_disconnecting_forgets_the_tokens_and_keeps_what_was_read(): void
    {
        $this->fakeYouTube();
        $connection = $this->connection();
        app(SocialSync::class)->connection($connection);

        $this->actingAs($this->owner, 'sanctum')->deleteJson($this->url("connections/{$connection->id}"))->assertOk();

        app(TenantContext::class)->setTenantId($this->tenant->id);
        $this->assertNull(\DB::table('social_connections')->value('access_token'));
        $this->assertSame(1, SocialPost::query()->count());
        $this->assertFalse($this->read()->json('data.profiles.0.connected'));
    }

    public function test_another_workspace_finds_nothing_and_a_member_without_the_permission_is_refused(): void
    {
        $this->fakeYouTube();
        app(SocialSync::class)->connection($this->connection());
        [, $stranger] = $this->workspace('b');

        $this->actingAs($stranger, 'sanctum')->getJson("/api/v1/projects/{$this->project->id}/social")->assertNotFound();

        app(TenantContext::class)->setTenantId($this->tenant->id);
        $member = User::create(['name' => 'M', 'email' => 'm@agency.test', 'password' => 'secret123']);
        $this->grantMembership($member, $this->tenant);
        $this->actingAs($member, 'sanctum')->getJson($this->url(''))->assertForbidden();
    }

    public function test_the_sweep_queues_connected_accounts_only(): void
    {
        Queue::fake();
        $this->connection();
        $this->connection(['status' => 'disconnected']);

        $this->artisan('social:sync')->assertSuccessful();

        Queue::assertPushed(SyncSocialConnectionJob::class, 1);
    }

    public function test_a_creator_connects_from_a_link_once_and_the_profile_arrives_as_theirs(): void
    {
        $this->fakeYouTube();
        $creator = Influencer::create(['tenant_id' => $this->tenant->id, 'name' => 'C']);
        $url = $this->actingAs($this->owner, 'sanctum')->postJson($this->url('youtube/creator-link'), ['influencer_id' => $creator->id])->assertOk()->json('data.url');
        $this->assertStringNotContainsString($creator->id, $url);
        $this->app['auth']->forgetGuards();

        // The creator: no session, only the link.
        $consent = (string) $this->get((string) parse_url($url, PHP_URL_PATH))->assertRedirect()->headers->get('Location');
        parse_str((string) parse_url($consent, PHP_URL_QUERY), $query);
        $this->get("/api/v1/oauth/social/youtube/callback?state={$query['state']}&code=c1")->assertOk()->assertSee('تم الربط');

        app(TenantContext::class)->setTenantId($this->tenant->id);
        $this->assertSame($creator->id, SocialProfile::query()->sole()->influencer_id);

        $this->get((string) parse_url($url, PHP_URL_PATH))->assertStatus(410);
        $this->get('/api/v1/social/creator-link/nonsense')->assertStatus(410);

        $this->travel(8)->days();
        $this->get((string) parse_url($url, PHP_URL_PATH))->assertStatus(410);
    }

    /** Keys typed in the admin console are what puts «ربط» in front of a project, for every one of them. */
    public function test_keys_saved_in_the_admin_console_make_each_platform_linkable_and_are_tested_in_its_own_form(): void
    {
        config()->set('social_platforms.platforms.youtube.client_id', null);
        config()->set('social_platforms.platforms.youtube.client_secret', null);
        $admin = User::create(['name' => 'P', 'email' => 'p@platform.test', 'password' => 'secret123']);
        $admin->forceFill(['is_platform_admin' => true, 'email_verified_at' => now()])->save();

        foreach (array_keys(SocialProviders::SCOPES) as $key) {
            $this->app['auth']->forgetGuards();
            $this->actingAs($admin, 'sanctum')->putJson("/api/v1/admin/settings/integrations/providers/{$key}", [
                'client_id' => "id-{$key}", 'client_secret' => "secret-{$key}-value",
            ])->assertOk();

            $meta = in_array($key, ['instagram_profile', 'instagram_marketplace', 'facebook_page'], true);
            Http::swap(new Factory);
            Http::fake(['*' => Http::response($meta ? ['access_token' => 'app-token'] : ['error' => 'invalid_grant'], $meta ? 200 : 400)]);
            $this->actingAs($admin, 'sanctum')->postJson("/api/v1/admin/settings/integrations/providers/{$key}/test")
                ->assertOk()->assertJsonPath('data.passed', true);

            if ($key === 'tiktok_account') {
                Http::assertSent(fn ($request) => ($request['client_key'] ?? null) === "id-{$key}");
            }
            if ($key === 'x_profile') {
                Http::assertSent(fn ($request) => $request->hasHeader('Authorization'));
            }
        }

        app(TenantContext::class)->setTenantId($this->tenant->id);
        $this->app['auth']->forgetGuards();
        $platforms = collect($this->read()->json('data.platforms'));
        $this->assertSame([], $platforms->where('available', false)->pluck('key')->all());

        foreach ($platforms->pluck('key') as $key) {
            $url = $this->actingAs($this->owner, 'sanctum')->postJson($this->url("{$key}/oauth/start"))->assertOk()->json('data.authorization_url');
            $this->assertStringContainsString("id-{$key}", $url);
        }
    }

    /** @return array{0: Tenant, 1: User, 2: Project} */
    private function workspace(string $suffix): array
    {
        $tenant = Tenant::create(['name' => 'Agency', 'slug' => 'agency-'.$suffix.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($tenant->id);

        $role = Role::create(['tenant_id' => $tenant->id, 'name' => 'Owner', 'slug' => 'owner']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $user = User::create(['name' => 'O', 'email' => "o-{$suffix}@agency.test", 'password' => 'secret123']);
        $this->grantMembership($user, $tenant);
        $user->assignRole($role);

        $client = ClientWorkspace::create([
            'tenant_id' => $tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active',
        ]);
        $project = Project::create(['tenant_id' => $tenant->id, 'client_workspace_id' => $client->id, 'name' => 'P', 'status' => 'active']);

        return [$tenant, $user, $project];
    }

    /** @param array<string,mixed> $with */
    private function connection(array $with = []): SocialConnection
    {
        app(TenantContext::class)->setTenantId($this->tenant->id);

        return SocialConnection::create($with + [
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'provider' => 'youtube',
            'access_token' => 'held', 'status' => 'connected',
        ]);
    }

    private function url(string $path): string
    {
        return rtrim("/api/v1/projects/{$this->project->id}/social/{$path}", '/');
    }

    private function read(): TestResponse
    {
        return $this->actingAs($this->owner, 'sanctum')->getJson($this->url(''))->assertOk();
    }

    private function fakeYouTube(int $subscribers = 1200, bool $hidden = false): void
    {
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'at', 'refresh_token' => 'rt', 'expires_in' => 3600]),
            'www.googleapis.com/youtube/v3/channels?mine=true*' => Http::response(['items' => [[
                'id' => 'UC1', 'snippet' => ['title' => 'Channel', 'customUrl' => '@chan'],
                'statistics' => ['subscriberCount' => (string) $subscribers, 'hiddenSubscriberCount' => $hidden, 'videoCount' => '2'],
            ]]]),
            'www.googleapis.com/youtube/v3/channels?id=*' => Http::response(['items' => [['contentDetails' => ['relatedPlaylists' => ['uploads' => 'UU1']]]]]),
            'www.googleapis.com/youtube/v3/playlistItems*' => Http::response(['items' => [['contentDetails' => ['videoId' => 'v1']]]]),
            'www.googleapis.com/youtube/v3/videos*' => Http::response(['items' => [[
                'id' => 'v1', 'snippet' => ['title' => 'First', 'publishedAt' => '2026-12-01T10:00:00Z'],
                'statistics' => ['viewCount' => '50', 'likeCount' => '4'],
            ]]]),
        ]);
    }
}
