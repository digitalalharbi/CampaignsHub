<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Audit\Models\AuditLog;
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
 * MCP-DECIDE-001 — the request → proposal → approval → execution → outcome cycle from one conversation.
 *
 * A request is read with `list_proposals` and decided with `decide_proposal` through the approval gateway itself. Deciding
 * is offered only to a token the person made to decide; the gateway's own rules (permissions, no approving one's own
 * request, rules read again) hold exactly as on the approvals page.
 */
final class McpDecideTest extends TestCase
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

    /** An agent's request (no person asked for it by hand), as the assistant or a rule files it. */
    private function proposal(string $action = 'pause'): ActionProposal
    {
        $p = app(ProposalService::class)->propose($this->project, 'assistant', null, [
            'provider' => 'meta', 'external_account_id' => (string) $this->account->id, 'target_type' => 'campaign', 'target_external_id' => '120001',
            'action' => $action, 'reason' => 'CPA three times the target', 'allow_auto' => false,
        ] + ($action === 'set_daily_budget' ? ['payload' => ['daily_budget' => 90]] : []));
        $this->assertSame('pending', $p->status, json_encode($p->violations));

        return $p;
    }

    /** @return array<string, mixed> */
    private function answer(TestResponse $res): array
    {
        return (array) json_decode((string) $res->assertOk()->json('result.content.0.text'), true);
    }

    public function test_deciding_is_a_separate_opt_in_and_never_on_a_read_only_token(): void
    {
        $this->token(['read_only' => true, 'decide' => true])->assertStatus(422);

        $propose = $this->token(['read_only' => false])->assertCreated()->json('data.token');
        $this->assertContains('list_proposals', $this->tools($propose));
        $this->assertNotContains('decide_proposal', $this->tools($propose));

        $p = $this->proposal();
        $this->mcp($propose, 'decide_proposal', ['project_id' => $this->project->id, 'proposal_id' => $p->id, 'decision' => 'approve'])
            ->assertOk()->assertJsonPath('result.isError', true);
        $this->assertSame('pending', $p->fresh()->status);
        $this->assertSame(0, $this->executor->calls);

        $decide = $this->token(['read_only' => false, 'decide' => true])->assertCreated();
        $this->assertTrue(collect($decide->json('data.tokens'))->firstWhere('decide', true) !== null);
        $this->assertContains('decide_proposal', $this->tools((string) $decide->json('data.token')));
    }

    public function test_an_approval_from_the_conversation_is_carried_out_and_answers_with_the_platforms_word(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true])->json('data.token');
        $p = $this->proposal();

        $listed = $this->answer($this->mcp($token, 'list_proposals', ['project_id' => $this->project->id, 'status' => 'pending']));
        $this->assertSame([(string) $p->id], array_column($listed['proposals'], 'proposal_id'));
        // OPS-CONTROL-EXEC-VISIBLE-001 — whether the platform will carry it out is said before the decision.
        $this->assertSame('enabled', $listed['proposals'][0]['execution']['state']);

        $out = $this->answer($this->mcp($token, 'decide_proposal', ['project_id' => $this->project->id, 'proposal_id' => $p->id, 'decision' => 'approve', 'note' => 'العميل وافق']));

        $this->assertSame('executed', $out['proposal']['status']);
        $this->assertStringStartsWith('Carried out', $out['outcome']);
        $this->assertSame(['ok' => true, 'mirror' => ['status' => 'paused'], 'request_id' => 'fb-req-1'], $out['proposal']['platform_answer']);
        $this->assertSame(1, $this->executor->calls);
        $this->assertSame('MCP · Claude Desktop — العميل وافق', $p->fresh()->decision_note);
        $this->assertSame((int) $this->owner->id, (int) $p->fresh()->decided_by);
        $this->assertSame(1, AuditLog::query()->where('action', 'mcp.proposal.decided')->count());

        // A decided request is not decided twice.
        $this->assertSame(true, $this->mcp($token, 'decide_proposal', ['project_id' => $this->project->id, 'proposal_id' => $p->id, 'decision' => 'approve'])->json('result.isError'));
        $this->assertSame(1, $this->executor->calls);
    }

    public function test_a_rejection_reaches_no_platform(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true])->json('data.token');
        $p = $this->proposal();

        $out = $this->answer($this->mcp($token, 'decide_proposal', ['project_id' => $this->project->id, 'proposal_id' => $p->id, 'decision' => 'reject']));

        $this->assertSame('rejected', $out['proposal']['status']);
        $this->assertSame(0, $this->executor->calls);
    }

    public function test_the_gateways_own_rules_hold_over_mcp(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true])->json('data.token');

        // A request this person wrote by hand is approved by someone else, from anywhere.
        $mine = app(ProposalService::class)->propose($this->project, 'person', $this->owner, [
            'provider' => 'meta', 'external_account_id' => (string) $this->account->id, 'target_type' => 'campaign', 'target_external_id' => '120001',
            'action' => 'resume', 'reason' => 'r',
        ]);
        $res = $this->mcp($token, 'decide_proposal', ['project_id' => $this->project->id, 'proposal_id' => $mine->id, 'decision' => 'approve']);
        $res->assertJsonPath('result.isError', true);
        $this->assertStringContainsString('someone other', (string) $res->json('result.content.0.text'));

        // Another project's request is not found through this one.
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Other', 'slug' => 'other', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $other = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Other', 'status' => 'active']);
        $p = $this->proposal();
        $this->mcp($token, 'decide_proposal', ['project_id' => $other->id, 'proposal_id' => $p->id, 'decision' => 'approve'])->assertJsonPath('result.isError', true);

        $this->assertSame(0, $this->executor->calls);
        $this->assertSame('pending', $p->fresh()->status);
    }

    public function test_a_person_without_the_permission_this_change_needs_cannot_decide_it(): void
    {
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Analyst', 'slug' => 'analyst-'.uniqid()]);
        $role->givePermissionTo('ai.view', 'ai.use', 'campaigns.view', 'campaigns.manage', 'clients.view', 'clients.view_all');
        $analyst = User::create(['name' => 'a', 'email' => 'a@decide.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($analyst, $this->tenant, Portal::Agency, 'member');
        $analyst->roles()->syncWithoutDetaching([$role->id]);
        $token = $this->actingAs($analyst, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'ChatGPT', 'read_only' => false, 'decide' => true])->assertCreated()->json('data.token');
        $p = $this->proposal();

        $this->mcp($token, 'decide_proposal', ['project_id' => $this->project->id, 'proposal_id' => $p->id, 'decision' => 'approve'])->assertJsonPath('result.isError', true);

        $this->assertSame('pending', $p->fresh()->status);
        $this->assertSame(0, $this->executor->calls);
    }
}
