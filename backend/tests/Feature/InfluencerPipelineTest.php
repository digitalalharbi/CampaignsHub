<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Influencers\Models\InfluencerCollaboration;
use App\Domains\Influencers\Models\InfluencerDeliverable;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** INFLUENCER-PIPELINE-001 */
final class InfluencerPipelineTest extends TestCase
{
    use RefreshDatabase;

    public function test_each_agreement_sits_on_the_step_its_facts_put_it_on_and_payment_is_only_recorded_with_costs_access(): void
    {
        $this->withInfluencersEnabled();
        $this->seed(PermissionSeeder::class);
        $tenant = Tenant::create(['name' => 'A', 'slug' => 'p-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        app(TenantContext::class)->setTenantId($tenant->id);
        $member = function (string $slug, array $keys) use ($tenant): User {
            $role = Role::create(['tenant_id' => $tenant->id, 'name' => $slug, 'slug' => $slug]);
            $role->givePermissionTo(...$keys);
            $user = User::create(['name' => $slug, 'email' => "{$slug}@p.test", 'password' => 'secret123']);
            $this->grantMembership($user, $tenant, Portal::Influencers, 'member');
            $user->assignRole($role);

            return $user;
        };
        $owner = $member('owner', Permission::pluck('key')->all());
        $planner = $member('planner', ['influencers.view', 'influencers.manage']);

        $creator = Influencer::create(['tenant_id' => $tenant->id, 'name' => 'Creator 1']);
        $make = fn (string $status): InfluencerCollaboration => InfluencerCollaboration::create(['tenant_id' => $tenant->id, 'influencer_id' => $creator->id, 'title' => $status, 'status' => $status, 'currency' => 'SAR']);
        $make('negotiating');
        $make('awaiting_creator');
        $make('cancelled');
        $live = $make('active');
        InfluencerDeliverable::create(['tenant_id' => $tenant->id, 'collaboration_id' => $live->id, 'type' => 'reel', 'status' => 'published']);

        $this->actingAs($owner, 'sanctum')->getJson('/api/v1/influencers/collaborations')->assertOk()
            ->assertJsonPath('data.stages', ['draft' => 1, 'awaiting' => 1, 'active' => 0, 'published' => 1, 'paid' => 0]);
        $this->assertSame(['active'], array_column($this->getJson('/api/v1/influencers/collaborations?stage=published')->json('data.collaborations'), 'title'));

        $this->putJson("/api/v1/influencers/collaborations/{$live->id}/paid", ['paid' => true])->assertOk()->assertJsonPath('data.collaboration.stage', 'paid');
        $this->assertDatabaseHas('audit_logs', ['action' => 'influencers.collaboration.paid_recorded']);
        $this->putJson("/api/v1/influencers/collaborations/{$live->id}/paid", ['paid' => false])->assertJsonPath('data.collaboration.stage', 'published');

        $this->app['auth']->forgetGuards();
        $this->actingAs($planner, 'sanctum')->putJson("/api/v1/influencers/collaborations/{$live->id}/paid", ['paid' => true])->assertForbidden();
    }
}
