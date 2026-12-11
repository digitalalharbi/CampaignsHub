<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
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
 * MCP-INTEGRATIONS-001 — the integrations centre read and synced from the conversation, through its own routes.
 *
 * A sync is previewed and sent once with the preview's token; only a token made to decide holds it. Reading lists no personal field.
 */
final class McpIntegrationsTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@integrations.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);
    }

    /** @param array<string, mixed> $body */
    private function token(array $body): string
    {
        // The token page and the MCP door share the person's per-minute allowance; a fresh minute for each token made here.
        $this->travel(61)->seconds();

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

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function approve(string $token, array $args): array
    {
        $preview = $this->answer($this->mcp($token, 'change_integration', $args));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');

        return $this->answer($this->mcp($token, 'change_integration', $args + ['confirm_token' => $preview['confirm_token']]));
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    public function test_the_connection_board_and_the_client_overview_are_read(): void
    {
        $token = $this->token(['read_only' => true]);

        $connections = $this->answer($this->mcp($token, 'get_integrations', []));
        $this->assertSame('connections', $connections['view']);
        $this->assertSame([], $connections['data']['connections']);

        $clients = $this->answer($this->mcp($token, 'get_integrations', ['view' => 'clients']));
        $this->assertSame('clients', $clients['view']);
        $this->assertSame('Rose', $clients['data'][0]['client_name']);
        $this->assertSame(0, $clients['data'][0]['sources']);
    }

    public function test_a_sync_is_previewed_and_only_a_token_made_to_decide_holds_it(): void
    {
        $reader = $this->token(['read_only' => true]);
        $this->assertContains('get_integrations', $this->tools($reader));
        $this->assertNotContains('change_integration', $this->tools($reader));

        $token = $this->token(['read_only' => false, 'decide' => true]);
        $this->assertContains('change_integration', $this->tools($token));

        $preview = $this->answer($this->mcp($token, 'change_integration', ['action' => 'sync_connector', 'key' => 'meta']));
        $this->assertTrue($preview['preview']);
        $this->assertSame('api/v1/integrations/meta/sync', $preview['will_send']['POST']);
        $this->assertNotEmpty($preview['confirm_token']);
    }

    public function test_an_unknown_action_and_a_missing_id_are_refused_in_words(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $this->assertStringContainsString('Unknown action', $this->answer($this->mcp($token, 'change_integration', ['action' => 'connect']))['error']);
        $this->assertSame('sync_account needs binding_id.', $this->answer($this->mcp($token, 'change_integration', ['action' => 'sync_account']))['error']);
    }
}
