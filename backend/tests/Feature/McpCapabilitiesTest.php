<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Models\ActionProposal;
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
 * MCP-CAPABILITIES-003 — what each platform can be asked to do is read from the adapters and told before a request is made.
 *
 * Nothing is hand-written: a capability follows the adapter, is `restricted` while execution is off, and is never `verified`
 * without a recorded test.
 */
final class McpCapabilitiesTest extends TestCase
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

    public function test_the_matrix_is_offered_to_a_read_only_token_and_changes_nothing(): void
    {
        $token = $this->readToken();
        $this->assertContains('get_capabilities', $this->tools($token));

        $out = $this->answer($this->mcp($token, 'get_capabilities', ['project_id' => $this->project->id]));

        $this->assertEqualsCanonicalizing(['meta', 'google', 'snapchat', 'tiktok', 'x', 'linkedin', 'openai_ads'], array_keys($out['platforms']));
        $this->assertSame(0, $this->executor->calls);
    }

    public function test_x_linkedin_and_chatgpt_ads_read_back_and_keep_the_three_kinds_of_no_apart(): void
    {
        config()->set('agents.execute_providers', ['meta', 'google']);
        $matrix = $this->answer($this->mcp($this->readToken(), 'get_capabilities', ['project_id' => $this->project->id]))['platforms'];

        foreach (['x', 'linkedin', 'openai_ads'] as $provider) {
            $this->assertSame('not_enabled', $matrix[$provider]['execution'], $provider);
            $this->assertTrue($matrix[$provider]['read_back'], $provider);
            $this->assertSame('restricted', $matrix[$provider]['actions']['pause']['campaign']['status'], $provider);
            $this->assertSame('pending_review', $matrix[$provider]['create_campaign'], 'creation is our gap, not the platform\'s');
            $this->assertContains('pause', $matrix[$provider]['from_conversation'], $provider);
        }
        $this->assertSame('unsupported', $matrix['linkedin']['actions']['pause']['ad_set']['status'], 'LinkedIn has no ad-set level');
        $this->assertSame('the_platform_does_not_offer_it', $matrix['linkedin']['actions']['pause']['ad_set']['reason']);
        $this->assertSame('unsupported', $matrix['x']['actions']['pause']['ad']['status']);
    }

    public function test_execution_off_reads_restricted_and_on_reads_untested_never_verified(): void
    {
        config()->set('agents.execute_providers', ['google']);
        $matrix = $this->answer($this->mcp($this->readToken(), 'get_capabilities', ['project_id' => $this->project->id]))['platforms'];

        $this->assertSame('not_enabled', $matrix['meta']['execution']);
        $this->assertSame('restricted', $matrix['meta']['actions']['pause']['campaign']['status']);
        $this->assertSame('execution_not_enabled_for_provider', $matrix['meta']['actions']['pause']['campaign']['reason']);
        $this->assertSame('enabled', $matrix['google']['execution']);
        $this->assertSame('untested', $matrix['google']['actions']['pause']['campaign']['status']);

        $statuses = collect($matrix)->flatMap(fn ($p) => collect($p['actions'])->flatMap(fn ($levels) => collect($levels)->pluck('status')))->unique()->all();
        $this->assertNotContains('verified', $statuses, 'no capability may read verified before a recorded real test');
    }

    public function test_the_actions_a_conversation_can_ask_for_follow_the_adapter(): void
    {
        $meta = $this->answer($this->mcp($this->readToken(), 'get_capabilities', ['project_id' => $this->project->id, 'provider' => 'meta']))['platforms']['meta'];

        $this->assertContains('rename', $meta['from_conversation']);
        $this->assertContains('set_bid_strategy', $meta['from_conversation']);
        $this->assertTrue($meta['read_back']);
    }

    public function test_an_unknown_platform_is_refused(): void
    {
        $this->mcp($this->readToken(), 'get_capabilities', ['project_id' => $this->project->id, 'provider' => 'myspace'])
            ->assertOk()->assertJsonPath('result.isError', true);
    }

    public function test_restore_change_is_a_write_tool_never_offered_to_a_read_only_token(): void
    {
        $read = $this->readToken();
        $this->assertNotContains('restore_change', $this->tools($read));

        $write = (string) $this->token(['read_only' => false])->assertCreated()->json('data.token');
        $this->assertContains('restore_change', $this->tools($write));
        $this->mcp($read, 'restore_change', ['project_id' => $this->project->id, 'proposal_id' => 'x'])->assertOk()->assertJsonPath('result.isError', true);
    }

    public function test_restore_change_says_so_when_the_change_is_unknown(): void
    {
        $write = (string) $this->token(['read_only' => false])->assertCreated()->json('data.token');

        $out = $this->answer($this->mcp($write, 'restore_change', ['project_id' => $this->project->id, 'proposal_id' => '00000000-0000-0000-0000-000000000000']));

        $this->assertArrayHasKey('error', $out);
    }
}
