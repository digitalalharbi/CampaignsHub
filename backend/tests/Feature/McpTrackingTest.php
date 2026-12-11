<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Mcp\TrackingMcpTools;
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
 * MCP-TRACKING-001 — the agency's own money from the conversation, read only, through the finance pages' own routes.
 *
 * Listed to a person who may open the page, answered exactly as the page does, and never changing anything.
 */
final class McpTrackingTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@mcptrk.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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

    public function test_the_tool_is_listed_and_every_view_answers_or_refuses_plainly(): void
    {
        $token = $this->token(['read_only' => true]);
        $this->assertContains('get_tracking', $this->tools($token));

        foreach ([['view' => 'links'], ['view' => 'summary'], ['view' => 'health']] as $args) {
            $out = $this->answer($this->mcp($token, 'get_tracking', $args));
            $this->assertTrue(isset($out['view']) || isset($out['error']), json_encode($args));
        }
    }

    public function test_a_bad_view_or_id_is_refused_with_what_to_send(): void
    {
        $token = $this->token(['read_only' => true]);

        $this->assertStringContainsString('view is one of', (string) $this->answer($this->mcp($token, 'get_tracking', ['view' => 'everything']))['error']);
        $this->assertStringContainsString('needs link_id', (string) $this->answer($this->mcp($token, 'get_tracking', ['view' => 'link_history', 'link_id' => 'x']))['error']);
        $this->assertStringContainsString('needs project_id', (string) app(TrackingMcpTools::class)->run($this->owner, 'get_tracking', ['view' => 'summary', 'project_id' => 'x'])['error']);
    }

    public function test_a_whatsapp_number_is_never_returned(): void
    {
        $out = TrackingMcpTools::withoutNumber([
            ['kind' => 'whatsapp', 'destination_is_whatsapp' => true, 'shows' => '+966500000000', 'clicks' => 3],
            ['kind' => 'link', 'destination_is_whatsapp' => false, 'shows' => 'https://example.com', 'clicks' => 1],
        ]);

        $this->assertArrayNotHasKey('shows', $out[0]);
        $this->assertSame(3, $out[0]['clicks']);
        $this->assertSame('https://example.com', $out[1]['shows']);
    }

    public function test_a_person_without_the_permission_is_not_offered_the_tool(): void
    {
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Viewer', 'slug' => 'viewer-'.uniqid()]);
        $role->givePermissionTo('projects.view');
        $viewer = User::create(['name' => 'v', 'email' => 'v@mcptrk.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($viewer, $this->tenant, Portal::Agency, 'member');
        $viewer->roles()->syncWithoutDetaching([$role->id]);

        $this->assertNotContains('get_tracking', $this->tools($this->token(['read_only' => true], $viewer)));
    }
}
