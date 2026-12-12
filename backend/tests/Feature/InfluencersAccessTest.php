<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Role;
use App\Domains\Subscriptions\Services\SubscriptionService;
use App\Domains\Tenancy\Actions\GrantMembership;
use App\Domains\Tenancy\DTOs\MembershipGrant;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** INFL-ACCESS-001 — only the owner, only for themself, one seat, and nothing while the service is off. */
final class InfluencersAccessTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $agency;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->withInfluencersEnabled();
        $this->agency = Tenant::create([
            'name' => 'Access Agency', 'slug' => 'access-agency', 'status' => 'active', 'account_type' => 'agency',
        ]);
        $this->holdingTenant((string) $this->agency->id);
    }

    private function member(string $email, string $slug): User
    {
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123', 'email_verified_at' => now()]);
        $role = Role::create(['tenant_id' => $this->agency->id, 'name' => $slug, 'slug' => $slug]);
        $role->givePermissionTo('users.view', 'influencers.view');
        $user->assignRole($role);
        app(GrantMembership::class)->execute(new MembershipGrant(user: $user, tenant: $this->agency, portal: Portal::Agency, role: $slug));

        return $user;
    }

    private function seats(): int
    {
        return app(SubscriptionService::class)->usage($this->agency, 'team_members');
    }

    public function test_the_owner_opens_the_section_once_and_keeps_one_seat(): void
    {
        $owner = $this->member('owner@access.dev', 'tenant-owner');
        $seats = $this->seats();

        $this->actingAs($owner, 'sanctum')->getJson('/api/v1/influencers/roster')->assertForbidden();
        $this->actingAs($owner, 'sanctum')->postJson('/api/v1/agency/influencers-access')->assertOk();
        $this->actingAs($owner, 'sanctum')->postJson('/api/v1/agency/influencers-access')->assertOk();

        $rows = Membership::query()->where('user_id', $owner->id)->get();
        $this->assertCount(2, $rows);
        $this->assertSame(Portal::Agency, $rows->firstWhere('is_default', true)?->portal);
        $this->assertSame($seats, $this->seats());
        $this->actingAs($owner, 'sanctum')->getJson('/api/v1/influencers/roster')->assertOk();
    }

    public function test_a_colleague_who_is_not_the_owner_is_refused(): void
    {
        $colleague = $this->member('manager@access.dev', 'account-manager');

        $this->actingAs($colleague, 'sanctum')->postJson('/api/v1/agency/influencers-access')->assertForbidden();
        $this->assertSame(1, Membership::query()->where('user_id', $colleague->id)->count());
    }

    public function test_it_answers_nothing_while_the_service_is_off(): void
    {
        $owner = $this->member('owner2@access.dev', 'tenant-owner');
        config()->set('brand.features.influencers_ugc_enabled', false);

        $this->actingAs($owner, 'sanctum')->postJson('/api/v1/agency/influencers-access')->assertNotFound();
    }
}
