<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Mcp\GoogleKeywordMcpTools;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MCP-GOOGLE-KEYWORDS-001 — a project's Google Ads keywords and negatives changed from the conversation, previewed first, sent once.
 *
 * Offered only to a token made to decide, previewed without sending, and held back while execution is not switched on for the platform.
 */
final class McpGoogleKeywordsTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@mcpgk.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);
    }

    /** @param array<string, mixed> $body */
    private function token(array $body, ?User $as = null): string
    {
        // The token page and the MCP door share the person's per-minute allowance; a fresh minute for each token made here.
        $this->travel(61)->seconds();

        return (string) $this->actingAs($as ?? $this->owner, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude'] + $body)->assertCreated()->json('data.token');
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

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    public function test_the_change_is_offered_only_to_a_token_made_to_decide(): void
    {
        $this->assertNotContains(GoogleKeywordMcpTools::CHANGE, $this->tools($this->token(['read_only' => true])));
        $this->assertContains(GoogleKeywordMcpTools::CHANGE, $this->tools($this->token(['read_only' => false, 'decide' => true])));
    }

    public function test_a_change_is_previewed_first_and_an_unknown_operation_is_refused(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $preview = $this->answer($this->mcp($token, 'change_google_keywords', ['operation' => 'add_negative', 'level' => 'campaign', 'campaign_id' => '123', 'text' => 'free', 'match_type' => 'PHRASE']));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');
        $this->assertSame('free', $preview['will_send']['values']['text']);
        $this->assertArrayHasKey('error', $this->answer($this->mcp($token, 'change_google_keywords', ['operation' => 'remove_keyword'])));
    }

    public function test_nothing_is_sent_while_execution_is_off_for_the_platform(): void
    {
        config(['agents.execute_providers' => ['meta']]);
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $args = ['operation' => 'add_keyword', 'ad_group_id' => '123', 'text' => 'lawyer riyadh', 'match_type' => 'EXACT'];
        $preview = $this->answer($this->mcp($token, 'change_google_keywords', $args));
        $done = $this->answer($this->mcp($token, 'change_google_keywords', $args + ['confirm_token' => $preview['confirm_token']]));
        $this->assertSame('not_executed', $done['result']['status'] ?? null, json_encode($done) ?: '');
    }

    public function test_a_project_without_a_google_account_refuses_a_change(): void
    {
        config(['agents.execute_providers' => ['google']]);
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $args = ['operation' => 'add_keyword', 'ad_group_id' => '123', 'text' => 'lawyer riyadh', 'match_type' => 'EXACT'];
        $preview = $this->answer($this->mcp($token, 'change_google_keywords', $args));
        $done = $this->answer($this->mcp($token, 'change_google_keywords', $args + ['confirm_token' => $preview['confirm_token']]));
        $this->assertArrayHasKey('error', $done, json_encode($done) ?: '');
    }

    public function test_the_connector_mutate_is_a_closed_set(): void
    {
        $connector = app(\App\Domains\Integrations\Registry\AdvertisingConnectorRegistry::class)->get('google_ads');
        $this->expectException(\InvalidArgumentException::class);
        $connector->mutateCriteria('123', 'campaigns', [['remove' => 'customers/1/campaigns/2']]);
    }
}
