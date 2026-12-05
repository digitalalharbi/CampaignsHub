<?php

declare(strict_types=1);

namespace Tests\Feature;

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
use App\Domains\Settings\Services\Totp;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\PersonalAccessToken;
use Tests\TestCase;

/**
 * MCP-PLATFORM-SCOPE-001 (Owner, 2026-12-05) — «MCP يكون تحكم كامل لنظام ولجميع المساحات والمشاريع والعملاء … وموافقات بالشات».
 *
 * The platform owner connects Claude once through OAuth, with his authenticator code at «سماح», and reaches every workspace from
 * the conversation: `list_workspaces`, then any tool with the workspace it acts in. Each call is answered from that workspace
 * alone and written to its own audit trail; changes still go through a proposal and a decision the person makes in the chat.
 */
final class McpPlatformOwnerTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

    private const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';

    private User $owner;

    private Tenant $alpha;

    private Tenant $beta;

    private Project $alphaProject;

    private Project $betaProject;

    private ExternalAccount $alphaAccount;

    private object $executor;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->alpha = Tenant::create(['name' => 'Alpha Agency', 'slug' => 'alpha-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->beta = Tenant::create(['name' => 'Beta Store', 'slug' => 'beta-'.uniqid(), 'status' => 'active', 'account_type' => 'advertiser']);
        [$this->alphaProject, $this->alphaAccount] = $this->workspaceWithCampaign($this->alpha, 'Rose', '120001');
        [$this->betaProject] = $this->workspaceWithCampaign($this->beta, 'Cedar', '220001');

        $this->owner = User::create(['name' => 'Owner', 'email' => 'owner@platform.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->owner->forceFill(['is_platform_admin' => true])->save();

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

                return ['request' => ['action' => $p->action], 'response' => ['ok' => true, 'mirror' => ['status' => 'paused'], 'request_id' => 'req-1']];
            }
        };
        $this->app->instance('test-executor', $this->executor);
        config()->set('agents.executors', ['test-executor']);
    }

    /** @return array{0: Project, 1: ExternalAccount} */
    private function workspaceWithCampaign(Tenant $tenant, string $name, string $campaignId): array
    {
        app(TenantContext::class)->setTenantId((string) $tenant->id);
        $client = ClientWorkspace::create(['tenant_id' => $tenant->id, 'name' => $name, 'slug' => strtolower($name), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $project = Project::create(['tenant_id' => $tenant->id, 'client_workspace_id' => $client->id, 'name' => $name, 'status' => 'active']);
        $connection = app(TokenVault::class)->open(tenantId: $tenant->id, provider: 'meta', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: 'meta'.uniqid());
        $account = ExternalAccount::create(['tenant_id' => $tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account', 'external_id' => 'act_'.$campaignId, 'name' => 'act_'.$campaignId, 'status' => 'active', 'currency' => 'SAR']);
        ProjectIntegrationBinding::create(['tenant_id' => $tenant->id, 'project_id' => $project->id, 'external_account_id' => $account->id, 'provider' => 'meta', 'purpose' => 'ads', 'is_active' => true]);
        ExternalCampaign::create([
            'tenant_id' => $tenant->id, 'project_id' => $project->id, 'external_account_id' => $account->id, 'provider' => 'meta',
            'external_id' => $campaignId, 'name' => $name.' Spring', 'status' => 'active', 'currency' => 'SAR', 'daily_budget' => 100,
        ]);
        app(TenantContext::class)->forget();

        return [$project, $account];
    }

    private function withAuthenticator(): void
    {
        $this->owner->forceFill(['two_factor_enabled' => true, 'two_factor_secret' => self::SECRET, 'two_factor_totp_confirmed_at' => now()])->save();
    }

    private function code(): string
    {
        return (new Totp)->codeAt(self::SECRET, intdiv(time(), 30));
    }

    private function challenge(string $verifier): string
    {
        return rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
    }

    private function register(): string
    {
        return (string) $this->postJson('/api/v1/mcp/oauth/register', ['client_name' => 'Claude', 'redirect_uris' => [self::REDIRECT]])->assertCreated()->json('client_id');
    }

    /** @param array<string, mixed> $extra */
    private function approve(string $clientId, array $extra = []): TestResponse
    {
        return $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/mcp/oauth/approve', [
            'client_id' => $clientId, 'redirect_uri' => self::REDIRECT, 'code_challenge' => $this->challenge(str_repeat('v', 64)),
            'code_challenge_method' => 'S256', 'state' => 'xyz',
        ] + $extra);
    }

    /** @return array<string, mixed> the token answer */
    private function connect(): array
    {
        $this->withAuthenticator();
        $clientId = $this->register();
        $redirect = (string) $this->approve($clientId, ['two_step_code' => $this->code()])->assertOk()->json('redirect');
        parse_str((string) parse_url($redirect, PHP_URL_QUERY), $query);
        $this->app['auth']->forgetGuards();

        return $this->post('/api/v1/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $query['code'], 'code_verifier' => str_repeat('v', 64),
            'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
        ])->assertOk()->json();
    }

    /** @param array<string, mixed> $params */
    private function rpc(string $token, string $method, array $params = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => $method, 'params' => (object) $params]);
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function tool(string $token, string $tool, array $arguments): array
    {
        $res = $this->rpc($token, 'tools/call', ['name' => $tool, 'arguments' => $arguments])->assertOk();

        return ['error' => (bool) $res->json('result.isError')] + (array) json_decode((string) $res->json('result.content.0.text'), true);
    }

    public function test_the_platform_owner_connects_only_with_an_authenticator_code(): void
    {
        $clientId = $this->register();
        $this->approve($clientId)->assertStatus(422)->assertJsonPath('errors.two_step.0', 'two_step_required');

        $this->withAuthenticator();
        $this->approve($clientId)->assertStatus(422)->assertJsonPath('errors.two_step_code.0', 'invalid');
        $this->approve($clientId, ['two_step_code' => '000000'])->assertStatus(422);

        $redirect = (string) $this->approve($clientId, ['two_step_code' => $this->code()])->assertOk()->json('redirect');
        $this->assertStringStartsWith(self::REDIRECT.'?', $redirect);
        $this->assertTrue((bool) DB::table('mcp_oauth_codes')->value('platform'));
    }

    public function test_the_grant_reaches_every_workspace_decides_and_lives_a_short_day(): void
    {
        $tokens = $this->connect();
        $this->assertSame(12 * 3600, $tokens['expires_in']);
        $row = PersonalAccessToken::findToken((string) $tokens['access_token']);
        $this->assertNotNull($row);
        $this->assertEqualsCanonicalizing(['mcp', 'mcp:platform', 'mcp:decide', 'mcp:rules'], (array) $row->abilities);
        $this->assertTrue((bool) DB::table('mcp_oauth_refresh_tokens')->value('platform'));
        $this->assertTrue(now()->addDays(31)->greaterThan((string) DB::table('mcp_oauth_refresh_tokens')->value('expires_at')));

        $tools = collect($this->rpc((string) $tokens['access_token'], 'tools/list')->assertOk()->json('result.tools'));
        $this->assertSame('list_workspaces', $tools->first()['name']);
        foreach ($tools->slice(1) as $tool) {
            $this->assertContains('workspace_id', (array) $tool['inputSchema']['required'], $tool['name'].' must name its workspace');
        }
        $this->assertContains('decide_proposal', $tools->pluck('name')->all());
        // MCP-LAUNCH-001 — the owner launches a campaign and decides several changes at once, in the workspace each call names.
        foreach (['get_launch_options', 'draft_launch_plan', 'publish_launch_plan', 'propose_changes', 'decide_proposals', 'list_budget_entries', 'change_budget', 'list_clients', 'list_team', 'change_workspace', 'list_reports', 'list_report_links', 'get_report_link', 'get_report_options', 'change_report'] as $name) {
            $this->assertContains($name, $tools->pluck('name')->all());
        }

        $workspaces = $this->tool((string) $tokens['access_token'], 'list_workspaces', []);
        $this->assertFalse($workspaces['error']);
        $this->assertEqualsCanonicalizing([(string) $this->alpha->id, (string) $this->beta->id], array_column($workspaces['workspaces'], 'workspace_id'));
        $this->assertSame([(string) $this->beta->id], array_column($this->tool((string) $tokens['access_token'], 'list_workspaces', ['search' => 'beta'])['workspaces'], 'workspace_id'));
    }

    public function test_each_call_is_answered_from_the_workspace_it_names_and_no_other(): void
    {
        $token = (string) $this->connect()['access_token'];

        $alpha = $this->tool($token, 'list_projects', ['workspace_id' => (string) $this->alpha->id]);
        $this->assertSame([(string) $this->alphaProject->id], array_column($alpha['projects'], 'project_id'));
        $beta = $this->tool($token, 'list_projects', ['workspace_id' => (string) $this->beta->id]);
        $this->assertSame([(string) $this->betaProject->id], array_column($beta['projects'], 'project_id'));

        // No workspace, a made-up one, or a project of another workspace: refused, nothing read.
        $this->assertTrue($this->tool($token, 'list_projects', [])['error']);
        $this->assertTrue($this->tool($token, 'list_projects', ['workspace_id' => 'not-a-workspace'])['error']);
        $crossed = $this->tool($token, 'list_campaigns', ['workspace_id' => (string) $this->alpha->id, 'project_id' => (string) $this->betaProject->id]);
        $this->assertTrue($crossed['error']);

        $campaigns = $this->tool($token, 'list_campaigns', ['workspace_id' => (string) $this->alpha->id, 'project_id' => (string) $this->alphaProject->id]);
        $this->assertFalse($campaigns['error'], (string) json_encode($campaigns));
        $this->assertArrayHasKey('campaigns', $campaigns);

        // Filed against the workspace it named, marked as the platform owner, and the platform's alone (PLATFORM-OWNER-ACCESS-001,
        // Owner 2026-12-05 «يُسجَّل عندي فقط»): no reader scoped to that workspace sees it.
        // Both reads named Alpha — the refused crossing and the answered one — so both are filed under Alpha and nowhere else.
        $audit = AuditLog::withoutGlobalScopes()->where('action', 'mcp.tool.called')->where('entity_id', 'list_campaigns')->get();
        $this->assertCount(2, $audit);
        foreach ($audit as $row) {
            $this->assertSame((string) $this->alpha->id, (string) $row->tenant_id);
            $this->assertTrue((bool) ($row->after['platform_owner'] ?? false));
            $this->assertTrue($row->platform_only);
        }
        $this->assertSame(0, AuditLog::withoutGlobalScopes()->where('action', 'mcp.tool.called')->where('tenant_id', $this->beta->id)->where('entity_id', 'list_campaigns')->count());
    }

    /** MCP-WORKSPACE-001 — the owner's client change lands in the workspace the call names, previewed first, and nowhere else. */
    public function test_a_client_made_from_the_conversation_lands_in_the_workspace_named(): void
    {
        $token = (string) $this->connect()['access_token'];
        $alpha = ['workspace_id' => (string) $this->alpha->id];

        $this->assertSame(['Rose'], array_column($this->tool($token, 'list_clients', $alpha)['clients'], 'name'));
        // Beta is an advertiser: a client roster is an agency's, and the product's own route answers so — nothing invented.
        $this->assertTrue($this->tool($token, 'list_clients', ['workspace_id' => (string) $this->beta->id])['error']);

        $create = $alpha + ['action' => 'create_client', 'name' => 'Gamma', 'mode' => 'managed'];
        $preview = $this->tool($token, 'change_workspace', $create);
        $this->assertFalse($preview['error'], (string) json_encode($preview));
        $this->assertSame(0, ClientWorkspace::withoutGlobalScopes()->where('name', 'Gamma')->count());

        // The token of a preview in one workspace sends nothing in another.
        $crossed = $this->tool($token, 'change_workspace', ['workspace_id' => (string) $this->beta->id] + $create + ['confirm_token' => $preview['confirm_token']]);
        $this->assertTrue($crossed['error']);

        $done = $this->tool($token, 'change_workspace', $create + ['confirm_token' => $preview['confirm_token']]);
        $this->assertFalse($done['error'], (string) json_encode($done));
        $this->assertSame([(string) $this->alpha->id], ClientWorkspace::withoutGlobalScopes()->where('name', 'Gamma')->pluck('tenant_id')->map(fn ($t) => (string) $t)->all());
    }

    public function test_an_approval_in_the_conversation_is_carried_out_in_that_workspace(): void
    {
        $token = (string) $this->connect()['access_token'];
        app(TenantContext::class)->setTenantId((string) $this->alpha->id);
        $proposal = app(ProposalService::class)->propose($this->alphaProject, 'assistant', null, [
            'provider' => 'meta', 'external_account_id' => (string) $this->alphaAccount->id, 'target_type' => 'campaign', 'target_external_id' => '120001',
            'action' => 'pause', 'reason' => 'CPA three times the target', 'allow_auto' => false,
        ]);
        app(TenantContext::class)->forget();
        $this->assertSame('pending', $proposal->status, (string) json_encode($proposal->violations));

        // Another workspace does not find it.
        $elsewhere = $this->tool($token, 'decide_proposal', ['workspace_id' => (string) $this->beta->id, 'project_id' => (string) $this->alphaProject->id, 'proposal_id' => (string) $proposal->id, 'decision' => 'approve']);
        $this->assertTrue($elsewhere['error']);
        $this->assertSame(0, $this->executor->calls);

        $out = $this->tool($token, 'decide_proposal', ['workspace_id' => (string) $this->alpha->id, 'project_id' => (string) $this->alphaProject->id, 'proposal_id' => (string) $proposal->id, 'decision' => 'approve', 'note' => 'approved in chat']);
        $this->assertFalse($out['error'], (string) json_encode($out));
        $this->assertSame('executed', $out['proposal']['status']);
        $this->assertSame(1, $this->executor->calls);
        $this->assertSame((int) $this->owner->id, (int) ActionProposal::withoutGlobalScopes()->find($proposal->id)->decided_by);
    }

    /** MCP-REVOKE-GRANT-001 — ending the connection in the product ends its refresh grant too, for everyone. */
    public function test_revoking_the_connection_ends_its_refresh_grant(): void
    {
        $tokens = $this->connect();
        $row = PersonalAccessToken::findToken((string) $tokens['access_token']);
        $this->assertNotNull($row);
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        $list = $this->actingAs($this->owner, 'sanctum')->getJson('/api/v1/me/mcp-tokens')->assertOk()->json('data.tokens');
        $this->assertTrue((bool) collect($list)->firstWhere('id', (string) $row->id)['platform']);

        $this->actingAs($this->owner, 'sanctum')->deleteJson('/api/v1/me/mcp-tokens/'.$row->id)->assertOk();
        $this->app['auth']->forgetGuards();
        $this->post('/api/v1/mcp/oauth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $tokens['refresh_token']])
            ->assertStatus(400)->assertJsonPath('error', 'invalid_grant');
        $this->assertNull(PersonalAccessToken::findToken((string) $tokens['access_token']));
    }

    public function test_it_opens_the_mcp_door_only_and_stops_when_the_authenticator_goes(): void
    {
        $tokens = $this->connect();
        $token = (string) $tokens['access_token'];

        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$token)->getJson('/api/v1/projects')->assertForbidden();
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$token)->getJson('/api/v1/admin/tenants')->assertForbidden();

        $this->owner->forceFill(['two_factor_enabled' => false, 'two_factor_secret' => null, 'two_factor_totp_confirmed_at' => null])->save();
        $this->assertTrue($this->tool($token, 'list_workspaces', [])['error']);
        $this->assertTrue($this->tool($token, 'list_projects', ['workspace_id' => (string) $this->alpha->id])['error']);

        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        $this->post('/api/v1/mcp/oauth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $tokens['refresh_token']])
            ->assertStatus(400)->assertJsonPath('error', 'invalid_grant');
    }

    /** MCP-PLATFORM-CONSOLE-001 — the console's pages are read and changed from the chat, previewed first, for the owner's connection only. */
    public function test_the_platform_console_is_read_and_changed_with_a_preview_first(): void
    {
        $token = (string) $this->connect()['access_token'];
        $names = collect($this->rpc($token, 'tools/list')->assertOk()->json('result.tools'))->pluck('name')->all();
        $this->assertContains('platform_read', $names);
        $this->assertContains('change_platform', $names);

        $read = $this->tool($token, 'platform_read', ['workspace_id' => (string) $this->alpha->id, 'resource' => 'tenants']);
        $this->assertFalse($read['error'], json_encode($read) ?: '');

        $args = ['workspace_id' => (string) $this->alpha->id, 'action' => 'tenant_status', 'tenant_id' => (string) $this->beta->id, 'status' => 'suspended', 'reason' => 'test of the preview'];
        $preview = $this->tool($token, 'change_platform', $args);
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');
        $this->assertSame('active', $this->beta->fresh()->status);
    }

    public function test_a_workspace_members_token_never_holds_the_platform_console(): void
    {
        $member = User::create(['name' => 'M', 'email' => 'm@platform.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $token = $member->createToken('x', ['mcp', 'mcp:decide'])->plainTextToken;
        $names = collect($this->rpc($token, 'tools/list')->json('result.tools') ?? [])->pluck('name')->all();
        $this->assertNotContains('platform_read', $names);
        $this->assertNotContains('change_platform', $names);
    }
}
