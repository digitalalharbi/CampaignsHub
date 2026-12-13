<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Influencers\Models\InfluencerCollaboration;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** CREATOR-NETWORK-001 */
final class CreatorNetworkTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withInfluencersEnabled();
        $this->seed(PermissionSeeder::class);
    }

    /** @return array{0: Tenant, 1: User} */
    private function workspace(string $suffix): array
    {
        $tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.$suffix.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        app(TenantContext::class)->setTenantId($tenant->id);
        $role = Role::create(['tenant_id' => $tenant->id, 'name' => 'Owner', 'slug' => 'owner']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $user = User::create(['name' => 'O', 'email' => "o-{$suffix}@a.test", 'password' => 'secret123']);
        $this->grantMembership($user, $tenant, Portal::Influencers, 'member');
        $user->assignRole($role);

        return [$tenant, $user];
    }

    public function test_an_import_fills_the_network_and_importing_again_updates_the_same_creators(): void
    {
        [, $owner] = $this->workspace('a');
        $rows = [
            ['name' => 'Creator 1', 'handle' => '@one', 'platform' => 'snapchat', 'followers' => 1100000, 'views_28d' => 20700000, 'returning_rate' => 52.8, 'category' => 'Beauty', 'audience' => ['gender' => ['male' => 61, 'female' => 37.6]]],
            ['name' => 'Creator 2', 'handle' => 'two', 'platform' => 'tiktok', 'followers' => 500],
        ];

        $this->actingAs($owner, 'sanctum')->postJson('/api/v1/influencers/network/import', ['rows' => $rows])->assertOk()->assertJsonPath('data.created', 2);
        $this->postJson('/api/v1/influencers/network/import', ['rows' => [['name' => 'Creator 1', 'handle' => 'ONE', 'platform' => 'snapchat', 'followers' => 1200000]]])
            ->assertOk()->assertJsonPath('data.updated', 1);

        $found = $this->getJson('/api/v1/influencers/network/creators?platform=snapchat&min_followers=1000')->assertOk()->json('data');
        $this->assertSame(1, $found['total']);
        $this->assertSame(1200000, $found['creators'][0]['followers']);
        // A figure the second file did not carry is kept, and one nobody gave is null.
        $this->assertSame(20700000, $found['creators'][0]['views_28d']);
        $this->assertNull($this->getJson('/api/v1/influencers/network/creators?platform=tiktok')->json('data.creators.0.views_28d'));

        $discover = $this->getJson('/api/v1/influencers/network')->assertOk()->json('data');
        $this->assertSame('Beauty', $discover['industries'][0]['name']);
        $this->assertSame([], $discover['partnership']);
        $this->assertSame(61, $this->getJson('/api/v1/influencers/network/creators/'.$found['creators'][0]['id'])->json('data.audience.gender.male'));
    }

    public function test_partnership_lists_and_searches_stay_inside_their_workspace(): void
    {
        [$tenant, $owner] = $this->workspace('a');
        $creator = Influencer::create(['tenant_id' => $tenant->id, 'name' => 'Creator 1']);
        InfluencerCollaboration::create(['tenant_id' => $tenant->id, 'influencer_id' => $creator->id, 'title' => 'T', 'status' => 'active', 'currency' => 'SAR']);
        $this->actingAs($owner, 'sanctum');

        $this->assertCount(1, $this->getJson('/api/v1/influencers/network')->json('data.partnership'));
        $list = $this->postJson('/api/v1/influencers/network/lists', ['name' => 'Ramadan'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/influencers/network/lists/{$list}/creators", ['influencer_id' => $creator->id])->assertOk();
        $this->postJson("/api/v1/influencers/network/lists/{$list}/creators", ['influencer_id' => $creator->id])->assertOk();
        $this->assertCount(1, $this->getJson("/api/v1/influencers/network/lists/{$list}")->json('data.creators'));
        $this->postJson('/api/v1/influencers/network/searches', ['title' => 'Big', 'filters' => ['min_followers' => 1000]])->assertCreated();

        [, $stranger] = $this->workspace('b');
        $this->app['auth']->forgetGuards();
        $this->actingAs($stranger, 'sanctum');

        $this->assertSame(0, $this->getJson('/api/v1/influencers/network/creators')->json('data.total'));
        $this->getJson("/api/v1/influencers/network/lists/{$list}")->assertNotFound();
        $this->getJson("/api/v1/influencers/network/creators/{$creator->id}")->assertNotFound();
        $this->assertSame([], $this->getJson('/api/v1/influencers/network/searches')->json('data'));
    }

    public function test_the_search_reaches_everything_held_about_a_creator(): void
    {
        [$tenant, $owner] = $this->workspace('s');
        $creator = Influencer::create(['tenant_id' => $tenant->id, 'name' => 'Creator 1', 'primary_platform' => 'tiktok', 'country' => 'SA', 'categories' => ['أزياء']]);
        InfluencerCollaboration::create(['tenant_id' => $tenant->id, 'influencer_id' => $creator->id, 'title' => 'Winter launch', 'status' => 'active', 'currency' => 'SAR']);
        Influencer::create(['tenant_id' => $tenant->id, 'name' => 'Creator 2', 'primary_platform' => 'snapchat']);
        $this->actingAs($owner, 'sanctum');

        foreach (['ازياء', 'تيك توك', 'السعودية', 'winter', 'creator تيك'] as $term) {
            $this->assertSame(1, $this->getJson('/api/v1/influencers/network/creators?q='.urlencode($term))->assertOk()->json('data.total'), $term);
        }
        $this->assertSame(0, $this->getJson('/api/v1/influencers/network/creators?q='.urlencode('ازياء سناب'))->json('data.total'));
    }

    public function test_the_agency_portal_reads_the_network_with_the_same_permissions(): void
    {
        [$tenant] = $this->workspace('g');
        Influencer::create(['tenant_id' => $tenant->id, 'name' => 'Creator 1']);
        $role = Role::create(['tenant_id' => $tenant->id, 'name' => 'R', 'slug' => 'reader']);
        $role->givePermissionTo('influencers.view');
        $reader = User::create(['name' => 'R', 'email' => 'r@a.test', 'password' => 'secret123']);
        $this->grantMembership($reader, $tenant, Portal::Agency, 'member');
        $reader->assignRole($role);
        $without = User::create(['name' => 'N', 'email' => 'n@a.test', 'password' => 'secret123']);
        $this->grantMembership($without, $tenant, Portal::Agency, 'member');
        $advertiser = User::create(['name' => 'Ad', 'email' => 'ad@a.test', 'password' => 'secret123']);
        $this->grantMembership($advertiser, $tenant, Portal::App, 'member');
        $advertiser->assignRole($role);

        $this->actingAs($reader, 'sanctum')->getJson('/api/v1/influencers/network')->assertOk()->assertJsonPath('data.total', 1)->assertJsonPath('data.can_manage', false);
        $this->postJson('/api/v1/influencers/network/lists', ['name' => 'x'])->assertForbidden();
        // The rest of the influencers portal stays behind its own door.
        $this->getJson('/api/v1/influencers/collaborations')->assertForbidden();

        foreach ([$without, $advertiser] as $user) {
            $this->app['auth']->forgetGuards();
            $this->actingAs($user, 'sanctum')->getJson('/api/v1/influencers/network')->assertForbidden();
        }
    }
}
