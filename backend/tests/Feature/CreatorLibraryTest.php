<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Projects\Models\Project;
use App\Domains\Social\Models\SocialConnection;
use App\Domains\Social\Models\SocialPost;
use App\Domains\Social\Models\SocialProfile;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** CREATOR-LIBRARY-001 */
final class CreatorLibraryTest extends TestCase
{
    use RefreshDatabase;

    public function test_synced_figures_are_gathered_by_creator_and_an_unsynced_one_has_none(): void
    {
        $this->withInfluencersEnabled();
        $this->seed(PermissionSeeder::class);
        $tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $tenant->id);
        app(TenantContext::class)->setTenantId($tenant->id);
        $role = Role::create(['tenant_id' => $tenant->id, 'name' => 'Owner', 'slug' => 'owner']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $owner = User::create(['name' => 'O', 'email' => 'o@a.test', 'password' => 'secret123']);
        $this->grantMembership($owner, $tenant, Portal::Influencers, 'member');
        $owner->assignRole($role);
        $client = ClientWorkspace::create(['tenant_id' => $tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $project = Project::create(['tenant_id' => $tenant->id, 'client_workspace_id' => $client->id, 'name' => 'P', 'status' => 'active']);

        $synced = Influencer::create(['tenant_id' => $tenant->id, 'name' => 'A']);
        Influencer::create(['tenant_id' => $tenant->id, 'name' => 'B']);
        $connection = SocialConnection::create(['tenant_id' => $tenant->id, 'project_id' => $project->id, 'provider' => 'youtube', 'access_token' => 't', 'status' => 'connected']);

        foreach (['youtube' => 1000, 'tiktok_account' => null] as $provider => $followers) {
            $profile = SocialProfile::create([
                'tenant_id' => $tenant->id, 'project_id' => $project->id, 'social_connection_id' => $connection->id,
                'influencer_id' => $synced->id, 'provider' => $provider, 'external_id' => $provider, 'followers' => $followers, 'last_synced_at' => now(),
            ]);
            SocialPost::create(['tenant_id' => $tenant->id, 'social_profile_id' => $profile->id, 'external_id' => 'new', 'views' => 40, 'published_at' => now()->subDay(), 'thumbnail_url' => 'https://i.example.test/a.jpg']);
            SocialPost::create(['tenant_id' => $tenant->id, 'social_profile_id' => $profile->id, 'external_id' => 'old', 'views' => 900, 'published_at' => now()->subDays(60)]);
        }

        $list = collect($this->actingAs($owner, 'sanctum')->getJson('/api/v1/influencers/roster')->assertOk()->json('data.influencers'))->keyBy('name');

        $this->assertSame(1000, $list['A']['synced']['followers']);
        $this->assertSame(80, $list['A']['synced']['recent_views']);
        $this->assertCount(2, $list['A']['synced']['stills']);
        $this->assertNull($list['B']['synced']);

        $accounts = $this->actingAs($owner, 'sanctum')->getJson("/api/v1/influencers/roster/{$synced->id}/accounts")->assertOk()->json('data.accounts');
        $this->assertCount(2, $accounts);
        $this->assertCount(2, $accounts[0]['posts']);
    }
}
