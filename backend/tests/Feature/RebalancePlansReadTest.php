<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Models\AgentRebalancePlan;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * REBALANCE-UI-018 — a project's cross-platform budget moves are readable, and only read.
 */
final class RebalancePlansReadTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@rebalanceread.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);
    }

    private function plan(string $status): AgentRebalancePlan
    {
        return AgentRebalancePlan::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'created_by' => $this->owner->id, 'status' => $status,
            'days' => 7, 'shift_percent' => 20, 'currency' => 'SAR', 'plan_hash' => hash('sha256', $status),
            'plan' => ['cuts' => [['provider' => 'meta', 'campaign_name' => 'A', 'family' => 'sales', 'from' => 100, 'to' => 80, 'delta' => -20, 'reason' => 'costs more per result']], 'raises' => [['provider' => 'tiktok', 'campaign_name' => 'B', 'family' => 'sales', 'from' => 50, 'to' => 70, 'delta' => 20, 'reason' => 'costs less per result']]],
            'freed' => 20, 'raised' => 20,
        ]);
    }

    public function test_the_latest_plans_are_listed_without_their_fingerprint(): void
    {
        $this->plan(AgentRebalancePlan::DONE);

        $res = $this->actingAs($this->owner, 'sanctum')->getJson('/api/v1/projects/'.$this->project->id.'/rebalance-plans')->assertOk();

        $res->assertJsonPath('data.plans.0.status', 'done');
        $res->assertJsonPath('data.plans.0.cuts.0.provider', 'meta');
        $res->assertJsonPath('data.plans.0.raises.0.provider', 'tiktok');
        $this->assertStringNotContainsString('plan_hash', (string) $res->getContent());
    }

    public function test_a_member_without_the_ai_view_permission_is_refused(): void
    {
        $this->plan(AgentRebalancePlan::PLANNED);
        $other = User::create(['name' => 'x', 'email' => 'x@rebalanceread.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($other, $this->tenant, Portal::Agency, 'member');

        $this->actingAs($other, 'sanctum')->getJson('/api/v1/projects/'.$this->project->id.'/rebalance-plans')->assertForbidden();
    }
}
