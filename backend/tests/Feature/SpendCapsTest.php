<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Jobs\VerifyExecutedProposalJob;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentSpendCap;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationCredential;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Tests\TestCase;

/**
 * SPEND-CAPS-013 — the owner's ceilings on the budgets this product may set: a raise past one is refused, lowering never is, and a
 * cap only counts what its scope uses.
 */
final class SpendCapsTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private ExternalAccount $account;

    protected function setUp(): void
    {
        parent::setUp();
        Bus::fake([VerifyExecutedProposalJob::class]);
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'O', 'slug' => 'o']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@caps.test', 'password' => 'secret123']);
        $this->grantMembership($this->owner, $this->tenant);
        $this->owner->assignRole($role);

        $ws = ClientWorkspace::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
        $credential = new IntegrationCredential(['tenant_id' => $this->tenant->id, 'provider' => 'meta', 'credential_scope' => 'project_only', 'credential_type' => 'oauth', 'status' => 'active']);
        $credential->setPayload('token');
        $credential->save();
        $connection = ProviderConnection::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'credential_id' => $credential->id, 'provider' => 'meta', 'connection_name' => 'm', 'scope' => 'project_only', 'status' => 'connected']);
        $this->account = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account',
            'external_id' => 'act_1', 'name' => 'act_1', 'status' => 'active', 'currency' => 'USD',
        ]);
        ProjectIntegrationBinding::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'project_id' => $this->project->id,
            'external_account_id' => $this->account->id, 'provider' => 'meta', 'purpose' => 'advertising', 'is_active' => true,
        ]);
        foreach (['cmp_a', 'cmp_b'] as $id) {
            ExternalCampaign::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id,
                'provider' => 'meta', 'external_id' => $id, 'name' => $id, 'status' => 'active', 'daily_budget' => 100, 'lifetime_budget' => 1000,
            ]);
        }
    }

    /** @param  array<string, mixed>  $over */
    private function cap(array $over = []): AgentSpendCap
    {
        return AgentSpendCap::withoutGlobalScopes()->create($over + [
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'scope' => 'project', 'kind' => 'daily', 'amount' => 210,
            'currency' => 'USD', 'created_by' => $this->owner->id,
        ]);
    }

    private function raise(string $campaign, float $to, string $action = 'set_daily_budget'): ActionProposal
    {
        return app(ProposalService::class)->propose($this->project, 'caps-test', null, [
            'provider' => 'meta', 'external_account_id' => (string) $this->account->id, 'target_type' => 'campaign', 'target_external_id' => $campaign,
            'action' => $action, 'payload' => [$action === 'set_daily_budget' ? 'daily_budget' : 'lifetime_budget' => $to], 'reason' => 'caps test',
        ]);
    }

    public function test_a_raise_that_would_pass_the_project_cap_is_blocked_and_one_inside_it_is_not(): void
    {
        $this->cap();   // the two campaigns add up to 200 of 210

        $inside = $this->raise('cmp_a', 110);
        $over = $this->raise('cmp_a', 119);

        $this->assertNotContains('above_spend_cap', (array) $inside->violations);
        $this->assertContains('above_spend_cap', (array) $over->violations);
        $this->assertSame('blocked', $over->status);
    }

    public function test_lowering_a_budget_is_never_refused_even_when_the_scope_is_over_its_cap(): void
    {
        $this->cap(['amount' => 150]);   // already 200 against 150

        $this->assertNotContains('above_spend_cap', (array) $this->raise('cmp_a', 80)->violations);
        $this->assertContains('above_spend_cap', (array) $this->raise('cmp_a', 101)->violations);
    }

    public function test_a_platform_cap_for_another_platform_does_not_apply_and_a_campaign_cap_binds_only_its_campaign(): void
    {
        $this->cap(['scope' => 'platform', 'provider' => 'tiktok', 'amount' => 1]);
        $this->assertNotContains('above_spend_cap', (array) $this->raise('cmp_a', 119)->violations);

        $this->cap(['scope' => 'campaign', 'provider' => 'meta', 'target_external_id' => 'cmp_b', 'amount' => 105]);
        $this->assertContains('above_spend_cap', (array) $this->raise('cmp_b', 110)->violations);
        $this->assertNotContains('above_spend_cap', (array) $this->raise('cmp_a', 119)->violations);
    }

    public function test_an_account_cap_counts_only_that_account_and_a_lifetime_cap_reads_the_lifetime_budgets(): void
    {
        $this->cap(['scope' => 'account', 'external_account_id' => (string) $this->account->id, 'amount' => 200]);
        $this->assertContains('above_spend_cap', (array) $this->raise('cmp_a', 101)->violations);

        $this->cap(['kind' => 'lifetime', 'amount' => 2100]);   // 1,000 + 1,000 of 2,100
        $this->assertNotContains('above_spend_cap', (array) $this->raise('cmp_a', 1100, 'set_lifetime_budget')->violations);
        $this->assertContains('above_spend_cap', (array) $this->raise('cmp_a', 1190, 'set_lifetime_budget')->violations);
    }

    public function test_a_cap_in_another_currency_than_the_account_refuses_a_raise_rather_than_guessing(): void
    {
        $this->cap(['currency' => 'SAR', 'amount' => 100000]);

        $this->assertContains('spend_cap_currency_differs', (array) $this->raise('cmp_a', 110)->violations);
    }

    public function test_the_caps_are_set_listed_with_their_use_replaced_and_lifted_through_the_api(): void
    {
        $this->actingAs($this->owner);
        $base = "/api/v1/projects/{$this->project->id}/spend-caps";

        $this->putJson($base, ['scope' => 'project', 'kind' => 'daily', 'amount' => 500, 'currency' => 'usd'])->assertOk();
        $this->putJson($base, ['scope' => 'project', 'kind' => 'daily', 'amount' => 300, 'currency' => 'USD'])->assertOk();

        $list = $this->getJson($base)->assertOk()->json('data.caps');
        $this->assertCount(1, $list, 'a new cap replaces the old one of the same scope and kind');
        $this->assertEquals(300.0, $list[0]['amount']);
        $this->assertEquals(200.0, $list[0]['used']);
        $this->assertSame('USD', $list[0]['currency']);
        $this->assertSame(2, AgentSpendCap::withoutGlobalScopes()->count(), 'the replaced cap stays on record');

        $this->putJson($base, ['scope' => 'platform', 'kind' => 'daily', 'amount' => 10, 'currency' => 'USD'])->assertStatus(422);   // a platform is required
        $this->deleteJson($base.'/'.$list[0]['id'])->assertOk();
        $this->assertSame([], $this->getJson($base)->json('data.caps'));
        $this->assertNotContains('above_spend_cap', (array) $this->raise('cmp_a', 119)->violations);
    }
}
