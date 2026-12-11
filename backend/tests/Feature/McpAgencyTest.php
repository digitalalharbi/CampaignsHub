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
 * MCP-AGENCY-001 — the agency's own money from the conversation, read only, through the finance pages' own routes.
 *
 * Listed to a person who may open the page, answered exactly as the page does, and never changing anything.
 */
final class McpAgencyTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@mcpagy.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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

    public function test_every_view_is_listed_and_read_by_a_token_that_may_only_read(): void
    {
        $token = $this->token(['read_only' => true]);
        $tools = $this->tools($token);
        $this->assertContains('get_agency', $tools);
        $this->assertContains('get_content', $tools);

        foreach (['dashboard', 'overview'] as $view) {
            $out = $this->answer($this->mcp($token, 'get_agency', ['view' => $view]));
            $this->assertSame($view, $out['view']);
            $this->assertArrayNotHasKey('error', $out, $view);
        }
        $this->assertArrayNotHasKey('error', $this->answer($this->mcp($token, 'get_agency', ['view' => 'overview', 'from' => '2026-11-01', 'to' => '2026-11-30'])));
        $this->assertArrayNotHasKey('error', $this->answer($this->mcp($token, 'get_content', [])));
        $this->assertArrayNotHasKey('error', $this->answer($this->mcp($token, 'get_content', ['view' => 'brand_kit'])));
    }

    public function test_a_bad_view_date_or_id_is_refused_with_what_to_send(): void
    {
        $token = $this->token(['read_only' => true]);

        $this->assertStringContainsString('view is one of', (string) $this->answer($this->mcp($token, 'get_agency', ['view' => 'everything']))['error']);
        $this->assertStringContainsString('YYYY-MM-DD', (string) $this->answer($this->mcp($token, 'get_agency', ['view' => 'overview', 'from' => 'yesterday']))['error']);
        $this->assertStringContainsString('view is one of', (string) $this->answer($this->mcp($token, 'get_content', ['view' => 'everything']))['error']);
        $this->assertStringContainsString('needs session_id', (string) $this->answer($this->mcp($token, 'get_content', ['view' => 'session']))['error']);
    }

    public function test_a_person_without_the_permissions_is_not_offered_the_tools(): void
    {
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Viewer', 'slug' => 'viewer-'.uniqid()]);
        $role->givePermissionTo('projects.view');
        $viewer = User::create(['name' => 'v', 'email' => 'v@mcpagy.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($viewer, $this->tenant, Portal::Agency, 'member');
        $viewer->roles()->syncWithoutDetaching([$role->id]);

        $tools = $this->tools($this->token(['read_only' => true], $viewer));

        $this->assertNotContains('get_agency', $tools);
        $this->assertNotContains('get_content', $tools);
    }
}
