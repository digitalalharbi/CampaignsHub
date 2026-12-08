<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MCP-PLANS-007 — several changes are approved as ONE fingerprinted plan: what the person saw is what runs.
 */
final class ChangePlanTest extends TestCase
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
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@decide.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);

        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'meta', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: 'meta'.uniqid());
        $this->account = ExternalAccount::create(['tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account', 'external_id' => 'act_1', 'name' => 'act_1', 'status' => 'active', 'currency' => 'SAR']);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id, 'provider' => 'meta', 'purpose' => 'ads', 'is_active' => true]);
        ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id, 'provider' => 'meta',
            'external_id' => '120001', 'name' => 'Spring', 'status' => 'active', 'currency' => 'SAR', 'daily_budget' => 100,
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

                return ['request' => ['action' => $p->action], 'response' => ['ok' => true, 'mirror' => ['status' => 'paused'], 'request_id' => 'fb-req-1']];
            }
        };
        $this->app->instance('test-executor', $this->executor);
        config()->set('agents.executors', ['test-executor']);
    }

    /** @param array<string, mixed> $body */
    private function token(array $body): TestResponse
    {
        return $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude Desktop'] + $body);
    }

    private function mcp(string $token, string $tool, array $arguments): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => $tool, 'arguments' => $arguments]]);
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    /** @return array<string, mixed> */
    private function answer(TestResponse $res): array
    {
        return (array) json_decode((string) $res->assertOk()->json('result.content.0.text'), true);
    }

    private function readToken(): string
    {
        return (string) $this->token(['read_only' => true])->assertCreated()->json('data.token');
    }

    private function proposal(string $action = 'pause', array $payload = []): ActionProposal
    {
        $p = app(ProposalService::class)->propose($this->project, 'assistant', null, [
            'provider' => 'meta', 'external_account_id' => (string) $this->account->id, 'target_type' => 'campaign', 'target_external_id' => '120001',
            'action' => $action, 'reason' => 'Tidy up', 'allow_auto' => false,
        ] + ($payload !== [] ? ['payload' => $payload] : []));
        $this->assertSame('pending', $p->status, json_encode($p->violations));

        return $p;
    }

    private function decideToken(): string
    {
        return (string) $this->token(['read_only' => false, 'decide' => true])->assertCreated()->json('data.token');
    }

    public function test_the_preview_reads_the_whole_plan_with_budget_totals_and_changes_nothing(): void
    {
        $a = $this->proposal('set_daily_budget', ['daily_budget' => 110]);
        $b = $this->proposal('rename', ['name' => 'Spring 2026']);

        $plan = $this->answer($this->mcp($this->readToken(), 'preview_change_plan', ['project_id' => $this->project->id, 'proposal_ids' => [$a->id, $b->id]]));

        $this->assertSame(2, $plan['count']);
        $this->assertSame(10.0, (float) $plan['totals']['budget_increase']);
        $this->assertSame(64, strlen($plan['plan_hash']));
        $this->assertSame(0, $this->executor->calls);
        $this->assertSame('pending', $a->fresh()->status);
    }

    public function test_approval_is_not_offered_to_a_token_that_may_not_decide(): void
    {
        $read = $this->readToken();
        $this->assertContains('preview_change_plan', $this->tools($read));
        $this->assertNotContains('approve_change_plan', $this->tools($read));
        $propose = (string) $this->token(['read_only' => false])->assertCreated()->json('data.token');
        $this->assertNotContains('approve_change_plan', $this->tools($propose));
        $this->assertContains('approve_change_plan', $this->tools($this->decideToken()));

        $a = $this->proposal();
        $this->mcp($propose, 'approve_change_plan', ['project_id' => $this->project->id, 'proposal_ids' => [$a->id], 'plan_hash' => 'x'])->assertOk()->assertJsonPath('result.isError', true);
        $this->assertSame('pending', $a->fresh()->status);
    }

    public function test_the_plan_that_was_shown_is_the_plan_that_runs(): void
    {
        $a = $this->proposal('rename', ['name' => 'One']);
        $b = $this->proposal('set_daily_budget', ['daily_budget' => 110]);
        $token = $this->decideToken();
        $args = ['project_id' => $this->project->id, 'proposal_ids' => [$a->id, $b->id]];
        $hash = $this->answer($this->mcp($token, 'preview_change_plan', $args))['plan_hash'];

        $out = $this->answer($this->mcp($token, 'approve_change_plan', $args + ['plan_hash' => $hash]));

        $this->assertCount(2, $out['results']);
        $this->assertSame(2, $this->executor->calls);
        $this->assertNotSame('pending', $a->fresh()->status);
        $this->assertNotSame('pending', $b->fresh()->status);
    }

    public function test_an_amended_budget_after_the_preview_refuses_the_whole_plan(): void
    {
        $a = $this->proposal('rename', ['name' => 'One']);
        $b = $this->proposal('set_daily_budget', ['daily_budget' => 110]);
        $token = $this->decideToken();
        $args = ['project_id' => $this->project->id, 'proposal_ids' => [$a->id, $b->id]];
        $hash = $this->answer($this->mcp($token, 'preview_change_plan', $args))['plan_hash'];

        app(ProposalService::class)->amend($b->fresh(), $this->owner, 900, 'bigger');

        $out = $this->answer($this->mcp($token, 'approve_change_plan', $args + ['plan_hash' => $hash]));

        $this->assertStringContainsString('plan changed', $out['error']);
        $this->assertSame(0, $this->executor->calls);
        $this->assertSame('pending', $a->fresh()->status);
    }

    public function test_a_request_added_or_already_decided_refuses_the_plan_and_nothing_runs_twice(): void
    {
        $a = $this->proposal('rename', ['name' => 'One']);
        $token = $this->decideToken();
        $args = ['project_id' => $this->project->id, 'proposal_ids' => [$a->id]];
        $hash = $this->answer($this->mcp($token, 'preview_change_plan', $args))['plan_hash'];

        $this->answer($this->mcp($token, 'approve_change_plan', $args + ['plan_hash' => $hash]));
        $again = $this->answer($this->mcp($token, 'approve_change_plan', $args + ['plan_hash' => $hash]));

        $this->assertArrayHasKey('error', $again);
        $this->assertSame(1, $this->executor->calls, 'the same plan never carries out twice');
    }

    public function test_a_request_from_another_project_is_not_part_of_the_plan(): void
    {
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Other', 'slug' => 'other', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $other = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Other', 'status' => 'active']);
        $foreign = ActionProposal::query()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $other->id, 'agent_key' => 'assistant', 'provider' => 'meta', 'external_account_id' => (string) $this->account->id,
            'target_type' => 'campaign', 'target_external_id' => '9', 'action' => 'pause', 'payload' => [], 'status' => 'pending', 'reason' => 'x', 'idempotency_key' => 'k'.uniqid(),
        ]);
        $token = $this->decideToken();

        $plan = $this->answer($this->mcp($token, 'preview_change_plan', ['project_id' => $this->project->id, 'proposal_ids' => [$foreign->id]]));
        $this->assertSame(0, $plan['count']);
        $this->assertSame('not_in_project', $plan['blocked'][0]['reason']);

        $out = $this->answer($this->mcp($token, 'approve_change_plan', ['project_id' => $this->project->id, 'proposal_ids' => [$foreign->id], 'plan_hash' => $plan['plan_hash']]));
        $this->assertArrayHasKey('error', $out);
        $this->assertSame('pending', $foreign->fresh()->status);
        $this->assertSame(0, $this->executor->calls);
    }
}
