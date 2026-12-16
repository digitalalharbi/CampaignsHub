<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Projects\Models\ProjectMembership;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * FINANCE-FULL-REACH-001 (Owner 2026-12-16) — whoever may add budgets reaches every client and project of the workspace in the
 * budgets domain, even when their membership carries a list of named clients saved before a client was added.
 *
 * Reproduced on Production: the accountant's membership named 16 clients, so a client added afterwards never appeared in
 * «أضف ميزانية» and a budget could not be added to it. The options now come from one budgets answer, not the Clients and
 * Projects pages' lists.
 */
final class FundingFinanceFullReachTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $accountant;

    private ClientWorkspace $named;

    private ClientWorkspace $later;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active',
            'account_type' => 'agency', 'onboarding_step' => 'done', 'onboarding_completed_at' => now()]);
        app(TenantContext::class)->setTenantId((string) $this->tenant->id);

        $this->named = $this->client('Named');
        $this->later = $this->client('Added later');

        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Finance', 'slug' => 'finance-'.uniqid()]);
        // The saved role is the one found on Production: it names no `clients.view_all` and no project reach beyond the base.
        $role->givePermissionTo(...Permission::query()->whereIn('key', ['funding.manage', 'funding.view', 'budget.view', 'budget.manage', 'projects.view'])->pluck('key')->all());
        $this->accountant = User::create(['name' => 'Acc', 'email' => 'acc-'.uniqid().'@a.test', 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        $this->grantMembership($this->accountant, $this->tenant, clientIds: [(string) $this->named->id]);
        $this->accountant->assignRole($role);
        $this->holdingTenant((string) $this->tenant->id);
    }

    private function client(string $name): ClientWorkspace
    {
        return ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => $name, 'slug' => Str::slug($name).'-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
    }

    private function project(ClientWorkspace $client, string $name): Project
    {
        return Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => $name, 'status' => 'active']);
    }

    public function test_the_options_list_every_client_and_project_whatever_the_named_list(): void
    {
        $p1 = $this->project($this->named, 'First');
        $p2 = $this->project($this->later, 'Second');

        $data = $this->actingAs($this->accountant, 'sanctum')->getJson('/api/v1/funding/options')->assertOk()->json('data');

        $this->assertEqualsCanonicalizing([(string) $this->named->id, (string) $this->later->id], array_column($data['clients'], 'id'));
        $this->assertEqualsCanonicalizing([(string) $p1->id, (string) $p2->id], array_column($data['projects'], 'id'));
    }

    public function test_a_budget_can_be_added_to_a_client_outside_the_named_list(): void
    {
        $project = $this->project($this->later, 'Second');

        $this->actingAs($this->accountant, 'sanctum')->postJson('/api/v1/funding/payments', [
            'client_workspace_id' => (string) $this->later->id,
            'project_id' => (string) $project->id,
            'amount' => 40000,
            'paid_on' => now('Asia/Riyadh')->toDateString(),
            'idempotency_key' => 'k-'.uniqid(),
        ])->assertCreated();

        $this->assertDatabaseHas('project_funding', ['project_id' => $project->id]);
    }

    /** Widening WHICH clients a budget holder reaches never lifts a membership that withholds money: still closed, and not even named. */
    public function test_a_project_whose_money_is_withheld_stays_closed_and_is_not_offered(): void
    {
        $open = $this->project($this->later, 'Open');
        $closed = $this->project($this->later, 'Closed');
        ProjectMembership::create(['tenant_id' => $this->tenant->id, 'project_id' => $closed->id, 'user_id' => $this->accountant->id,
            'role' => 'viewer', 'status' => 'active', 'denied' => ['money.view']]);

        $ids = array_column($this->actingAs($this->accountant, 'sanctum')->getJson('/api/v1/funding/options')->assertOk()->json('data.projects'), 'id');
        $this->assertContains((string) $open->id, $ids);
        $this->assertNotContains((string) $closed->id, $ids);

        $this->actingAs($this->accountant, 'sanctum')->postJson('/api/v1/funding/payments', [
            'client_workspace_id' => (string) $this->later->id, 'project_id' => (string) $closed->id,
            'amount' => 1000, 'paid_on' => now('Asia/Riyadh')->toDateString(), 'idempotency_key' => 'k-'.uniqid(),
        ])->assertNotFound();
        $this->assertDatabaseMissing('project_funding', ['project_id' => $closed->id]);
    }

    public function test_the_options_are_for_those_who_add_budgets_only(): void
    {
        $viewer = User::create(['name' => 'V', 'email' => 'v-'.uniqid().'@a.test', 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Viewer', 'slug' => 'viewer-'.uniqid()]);
        $role->givePermissionTo(...Permission::query()->whereIn('key', ['funding.view', 'budget.view'])->pluck('key')->all());
        $this->grantMembership($viewer, $this->tenant);
        $viewer->assignRole($role);

        $this->actingAs($viewer, 'sanctum')->getJson('/api/v1/funding/options')->assertForbidden();
    }
}
