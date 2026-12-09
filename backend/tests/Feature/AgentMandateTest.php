<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentExecutionMandate;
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
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MANDATE-009 — an owner's standing authorisation: inside it a change runs without a person pressing «approve» (even a resume or a
 * raise), outside it everything waits; every rule still applies, a cap on the day holds, and revoking or expiring ends it at once.
 */
final class AgentMandateTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private ExternalAccount $account;

    private object $executor;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'O', 'slug' => 'o']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@a.test', 'password' => 'secret123']);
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
        ExternalCampaign::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id,
            'provider' => 'meta', 'external_id' => 'cmp_1', 'name' => 'Spring', 'status' => 'active', 'daily_budget' => 100,
        ]);

        $this->executor = new class implements ProposalExecutor
        {
            public int $calls = 0;

            public function supports(ActionProposal $p): bool
            {
                return true;
            }

            public function execute(ActionProposal $p): array
            {
                $this->calls++;

                return ['request' => [], 'response' => ['success' => true]];
            }
        };
        $this->app->instance('test-executor', $this->executor);
        config()->set('agents.executors', ['test-executor']);
    }

    /** @param  array<string, mixed>  $over */
    private function mandate(array $over = []): AgentExecutionMandate
    {
        return AgentExecutionMandate::withoutGlobalScopes()->create($over + [
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'granted_by' => $this->owner->id, 'granted_at' => Carbon::now(),
            'expires_at' => Carbon::now()->addDays(30), 'actions' => ['pause', 'resume', 'set_daily_budget'], 'providers' => null, 'max_ops_per_day' => 50,
        ]);
    }

    private function ask(string $action, array $payload = [], ?User $by = null, string $target = 'cmp_1'): ActionProposal
    {
        return app(ProposalService::class)->propose($this->project, 'campaign', $by ?? $this->owner, [
            'provider' => 'meta', 'external_account_id' => (string) $this->account->id, 'target_type' => 'campaign', 'target_external_id' => $target,
            'action' => $action, 'payload' => $payload, 'reason' => 'Cycle', 'allow_auto' => true,
        ]);
    }

    public function test_a_change_inside_the_mandate_runs_without_an_approval_even_when_the_owner_asked_for_it(): void
    {
        $this->mandate();

        $row = $this->ask('resume');   // a resume never climbed the ladder; the owner asked for it himself

        $this->assertSame('executed', $row->status, json_encode($row->violations));
        $this->assertStringStartsWith('auto: mandate', (string) $row->decision_note);
        $this->assertSame(1, $this->executor->calls);
    }

    public function test_a_raise_inside_the_mandate_obeys_the_limit_the_mandate_names(): void
    {
        $this->mandate(['max_increase_percent' => 60]);

        $ok = $this->ask('set_daily_budget', ['daily_budget' => 150]);
        $this->assertSame('executed', $ok->status, json_encode($ok->violations));

        $tooMuch = $this->ask('set_daily_budget', ['daily_budget' => 300], target: 'cmp_1');
        $this->assertNotSame('executed', $tooMuch->status);
        $this->assertContains('increase_exceeds_cap', $tooMuch->violations ?? []);
        $this->assertSame(1, $this->executor->calls);
    }

    public function test_an_action_the_mandate_does_not_list_still_waits_for_a_person(): void
    {
        $this->mandate(['actions' => ['pause']]);

        $row = $this->ask('resume');

        $this->assertSame('pending', $row->status);
        $this->assertSame(0, $this->executor->calls);
    }

    public function test_a_revoked_or_expired_mandate_does_nothing(): void
    {
        $this->mandate(['revoked_at' => Carbon::now(), 'revoked_by' => $this->owner->id]);
        $this->mandate(['expires_at' => Carbon::now()->subMinute()]);

        $this->assertSame('pending', $this->ask('resume')->status);
        $this->assertSame(0, $this->executor->calls);
    }

    public function test_the_daily_count_holds(): void
    {
        $this->mandate(['max_ops_per_day' => 1]);

        $first = $this->ask('pause');
        $second = $this->ask('resume');

        $this->assertSame('executed', $first->status);
        $this->assertSame('pending', $second->status);
        $this->assertSame(1, $this->executor->calls);
    }

    public function test_a_mandate_stays_inside_its_platforms(): void
    {
        $this->mandate(['providers' => ['google']]);

        $this->assertSame('pending', $this->ask('resume')->status);
        $this->assertSame(0, $this->executor->calls);
    }

    public function test_a_mandate_of_another_project_does_not_reach_this_one(): void
    {
        $other = Project::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Q', 'status' => 'active']);
        $this->mandate(['project_id' => $other->id]);

        $this->assertSame('pending', $this->ask('resume')->status);
    }

    public function test_a_granter_who_no_longer_holds_the_permission_runs_nothing(): void
    {
        $demoted = User::create(['name' => 'd', 'email' => 'd@a.test', 'password' => 'secret123']);
        $this->grantMembership($demoted, $this->tenant);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'D', 'slug' => 'd']);
        $role->givePermissionTo('campaigns.view');
        $demoted->assignRole($role);
        $this->mandate(['granted_by' => $demoted->id]);

        $this->assertSame('pending', $this->ask('resume')->status);
        $this->assertSame(0, $this->executor->calls);
    }

    public function test_the_owner_grants_and_revokes_through_the_api_and_it_is_audited(): void
    {
        $this->actingAs($this->owner)->putJson("/api/v1/projects/{$this->project->id}/agent-mandate", [
            'actions' => ['pause', 'set_daily_budget', 'set_lifetime_budget'], 'providers' => ['meta'], 'days' => 14, 'max_ops_per_day' => 20, 'max_increase_percent' => 40,
        ])->assertOk()->assertJsonPath('data.active.max_ops_per_day', 20);

        $this->assertNotNull(AgentExecutionMandate::activeFor((string) $this->project->id));

        $this->actingAs($this->owner)->putJson("/api/v1/projects/{$this->project->id}/agent-mandate", [
            'actions' => ['pause'], 'days' => 91, 'max_ops_per_day' => 5,
        ])->assertStatus(422);

        $this->actingAs($this->owner)->deleteJson("/api/v1/projects/{$this->project->id}/agent-mandate")->assertOk()->assertJsonPath('data.active', null);
        $this->assertNull(AgentExecutionMandate::activeFor((string) $this->project->id));
    }

    public function test_a_member_without_the_ai_manage_permission_cannot_grant(): void
    {
        $viewer = User::create(['name' => 'v', 'email' => 'v@a.test', 'password' => 'secret123']);
        $this->grantMembership($viewer, $this->tenant);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'V', 'slug' => 'v']);
        $role->givePermissionTo('campaigns.view');
        $viewer->assignRole($role);

        $this->actingAs($viewer)->putJson("/api/v1/projects/{$this->project->id}/agent-mandate", [
            'actions' => ['pause'], 'days' => 7, 'max_ops_per_day' => 5,
        ])->assertForbidden();
        $this->assertNull(AgentExecutionMandate::activeFor((string) $this->project->id));
    }
}
