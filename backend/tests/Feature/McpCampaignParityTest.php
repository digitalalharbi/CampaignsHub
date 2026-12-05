<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MCP-PARITY-001 — campaign writes, integrations, sync and alerts from the conversation, through the pages' own routes.
 *
 * Every change is previewed first and sent once with the preview's token; a platform that is not switched on for execution is
 * refused before the preview; removing is not offered; only a token made to decide holds the change tools.
 */
final class McpCampaignParityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private UnifiedCampaign $unified;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@parity.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);
        $this->unified = UnifiedCampaign::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'Rose Sale', 'status' => 'active', 'objective' => 'sales']);
    }

    private function token(bool $decide): string
    {
        $this->travel(61)->seconds();
        $body = $decide ? ['read_only' => false, 'decide' => true] : [];

        return (string) $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude'] + $body)->assertCreated()->json('data.token');
    }

    /** @param array<string, mixed> $arguments */
    private function mcp(string $token, string $tool, array $arguments): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => $tool, 'arguments' => ['project_id' => (string) $this->project->id] + $arguments]]);
    }

    /** @return array<string, mixed> */
    private function answer(TestResponse $res): array
    {
        return (array) json_decode((string) $res->assertOk()->json('result.content.0.text'), true);
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    private function campaign(string $provider): ExternalCampaign
    {
        foreach (PlatformCredentials::for($provider)->requires() as $key) {
            config()->set("ad_platforms.platforms.{$provider}.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: $provider, tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: $provider.' '.uniqid());
        $account = ExternalAccount::create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => $provider, 'account_type' => 'ad_account',
            'external_id' => 'act_1', 'name' => 'Acc', 'status' => 'active', 'currency' => 'SAR',
        ]);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id, 'provider' => $provider, 'purpose' => 'ads', 'is_active' => true]);

        return ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'unified_campaign_id' => $this->unified->id, 'external_account_id' => $account->id,
            'provider' => $provider, 'external_id' => (string) random_int(100000, 999999), 'name' => 'Spring', 'status' => 'active', 'currency' => 'SAR',
        ]);
    }

    public function test_change_tools_are_listed_only_to_a_token_made_to_decide(): void
    {
        $mine = ['change_campaign', 'create_provider_campaign', 'change_integration', 'change_alert'];
        $reads = ['get_campaign_write_options', 'list_integrations', 'list_sync_runs', 'list_alerts'];

        $readOnly = $this->tools($this->token(false));
        foreach ($mine as $t) {
            $this->assertNotContains($t, $readOnly);
        }

        $decide = $this->tools($this->token(true));
        foreach ([...$mine, ...$reads] as $t) {
            $this->assertContains($t, $decide);
        }
    }

    public function test_a_platform_not_switched_on_is_refused_before_any_preview(): void
    {
        config()->set('agents.execute_providers', ['google']);
        $campaign = $this->campaign('meta');

        $out = $this->answer($this->mcp($this->token(true), 'change_campaign', ['campaign_id' => (string) $this->unified->id, 'level' => 'campaign', 'entity_id' => (string) $campaign->id, 'action' => 'rename', 'name' => 'New']));

        $this->assertArrayHasKey('error', $out);
        $this->assertSame('not_enabled', $out['execution']['state']);
        $this->assertArrayNotHasKey('confirm_token', $out);
    }

    public function test_a_change_is_previewed_then_sent_once_with_the_token(): void
    {
        config()->set('agents.execute_providers', ['meta']);
        $campaign = $this->campaign('meta');
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $token = $this->token(true);
        $args = ['campaign_id' => (string) $this->unified->id, 'level' => 'campaign', 'entity_id' => (string) $campaign->id, 'action' => 'pause'];

        $preview = $this->answer($this->mcp($token, 'change_campaign', $args));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');
        $this->assertSame('enabled', $preview['execution']['state']);
        Http::assertNothingSent();

        $done = $this->answer($this->mcp($token, 'change_campaign', $args + ['confirm_token' => $preview['confirm_token']]));
        $this->assertTrue($done['done'] ?? false, json_encode($done) ?: '');
        $this->assertSame('paused', $campaign->fresh()->status);

        $again = $this->answer($this->mcp($token, 'change_campaign', $args + ['confirm_token' => $preview['confirm_token']]));
        $this->assertTrue($again['already_done'] ?? false);
    }

    public function test_removing_is_not_offered(): void
    {
        config()->set('agents.execute_providers', ['meta']);
        $campaign = $this->campaign('meta');

        foreach (['archive', 'delete'] as $action) {
            $out = $this->answer($this->mcp($this->token(true), 'change_campaign', ['campaign_id' => (string) $this->unified->id, 'level' => 'campaign', 'entity_id' => (string) $campaign->id, 'action' => $action]));
            $this->assertArrayHasKey('error', $out);
        }
    }

    public function test_an_entity_of_another_campaign_is_not_found(): void
    {
        config()->set('agents.execute_providers', ['meta']);
        $campaign = $this->campaign('meta');
        $other = UnifiedCampaign::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'Other', 'status' => 'active', 'objective' => 'sales']);

        $out = $this->answer($this->mcp($this->token(true), 'change_campaign', ['campaign_id' => (string) $other->id, 'level' => 'campaign', 'entity_id' => (string) $campaign->id, 'action' => 'pause']));

        $this->assertArrayHasKey('error', $out);
    }

    public function test_the_reads_answer_for_the_project(): void
    {
        $token = $this->token(true);
        foreach (['list_integrations', 'list_sync_runs', 'list_alerts'] as $tool) {
            $res = $this->mcp($token, $tool, []);
            $out = $this->answer($res);
            $this->assertArrayNotHasKey('error', $out, $tool.': '.json_encode($out));
        }
    }
}
