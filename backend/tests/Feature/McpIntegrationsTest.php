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
 * MCP-INTEGRATIONS-001 — what a project has connected, and one account's sync, from the conversation, through the integrations page's own routes.
 *
 * A sync is previewed first and sent once with the preview's token; only a token made to decide holds it.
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@mcpinteg.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    public function test_the_integrations_page_answer_is_read_from_the_conversation(): void
    {
        $token = $this->token(['read_only' => true]);
        $this->assertContains('get_integrations', $this->tools($token));

        $out = $this->answer($this->mcp($token, 'get_integrations', []));
        $this->assertArrayHasKey('platforms', $out);
        $this->assertArrayHasKey('accounts', $out);
        $this->assertSame([], $out['accounts'], 'a project with nothing linked reads nothing');
    }

    public function test_a_sync_is_offered_and_run_only_to_a_token_made_to_decide(): void
    {
        $proposing = $this->token(['read_only' => false]);
        $this->assertNotContains('sync_integration', $this->tools($proposing));
        $this->assertTrue($this->mcp($proposing, 'sync_integration', ['external_account_id' => '00000000-0000-4000-8000-000000000001'])->json('result.isError'));

        $deciding = $this->token(['read_only' => false, 'decide' => true]);
        $this->assertContains('sync_integration', $this->tools($deciding));
    }

    public function test_a_sync_preview_sends_nothing_and_names_exactly_what_it_would(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $id = '00000000-0000-4000-8000-000000000001';

        $preview = $this->answer($this->mcp($token, 'sync_integration', ['external_account_id' => $id, 'from' => '2026-12-01']));

        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');
        $this->assertSame($id, $preview['will_send']['values']['external_account_id']);
        $this->assertSame('2026-12-01', $preview['will_send']['values']['from']);
        $this->assertNotEmpty($preview['confirm_token']);
    }
}
