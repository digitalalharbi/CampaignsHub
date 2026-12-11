<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\CRM\Models\Lead;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MCP-OPERATIONS-001 — the lead pipeline and the weekly delivery from the conversation, read only, through the pages' own routes.
 *
 * Both are listed to a person who may open the page, answer exactly as the page does, and never carry how to reach a person.
 */
final class McpOperationsTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@mcpops.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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

    private function lead(): Lead
    {
        $lead = new Lead;
        $lead->forceFill([
            'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id,
            'name' => 'Buyer One', 'email' => 'buyer-one@buyer.test', 'phone' => '+966500001234',
            'source' => 'provider', 'status' => 'new', 'provider' => 'meta', 'provider_lead_id' => (string) Str::uuid(),
            'received_at' => now(), 'created_at' => now(),
        ])->save();

        return $lead;
    }

    public function test_the_pipeline_and_the_delivery_are_listed_and_read_by_a_token_that_may_only_read(): void
    {
        $token = $this->token(['read_only' => true]);
        $tools = $this->tools($token);
        $this->assertContains('get_leads', $tools);
        $this->assertContains('get_delivery', $tools);

        $leads = $this->answer($this->mcp($token, 'get_leads', []));
        $this->assertSame('list', $leads['view']);
        $this->assertArrayNotHasKey('error', $leads);

        $overview = $this->answer($this->mcp($token, 'get_delivery', []));
        $this->assertSame('overview', $overview['view']);
        $this->assertArrayNotHasKey('error', $overview);

        $packs = $this->answer($this->mcp($token, 'get_delivery', ['view' => 'packs']));
        $this->assertSame('packs', $packs['view']);
        $this->assertArrayNotHasKey('error', $packs);
    }

    public function test_how_to_reach_a_person_is_never_returned(): void
    {
        $lead = $this->lead();
        $token = $this->token(['read_only' => true]);

        $text = (string) $this->mcp($token, 'get_leads', ['view' => 'lead', 'lead_id' => (string) $lead->getKey()])->assertOk()->json('result.content.0.text');
        $this->assertStringNotContainsString('buyer-one@buyer.test', $text);
        $this->assertStringNotContainsString('+966500001234', $text);

        $list = (string) $this->mcp($token, 'get_leads', [])->assertOk()->json('result.content.0.text');
        $this->assertStringNotContainsString('buyer-one@buyer.test', $list);
        $this->assertStringNotContainsString('+966500001234', $list);
    }

    public function test_an_unknown_view_or_a_missing_id_is_refused_with_what_to_send(): void
    {
        $token = $this->token(['read_only' => true]);

        $this->assertStringContainsString('view is one of', (string) $this->answer($this->mcp($token, 'get_leads', ['view' => 'everything']))['error']);
        $this->assertStringContainsString('needs lead_id', (string) $this->answer($this->mcp($token, 'get_leads', ['view' => 'lead']))['error']);
        $this->assertStringContainsString('needs opportunity_id', (string) $this->answer($this->mcp($token, 'get_leads', ['view' => 'opportunity']))['error']);
        $this->assertStringContainsString('view is one of', (string) $this->answer($this->mcp($token, 'get_delivery', ['view' => 'everything']))['error']);
        $this->assertStringContainsString('needs pack_id', (string) $this->answer($this->mcp($token, 'get_delivery', ['view' => 'pack']))['error']);
    }

    public function test_a_person_who_may_not_open_the_pages_is_not_offered_the_tools(): void
    {
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Viewer', 'slug' => 'viewer-'.uniqid()]);
        $role->givePermissionTo('projects.view');
        $viewer = User::create(['name' => 'v', 'email' => 'v@mcpops.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($viewer, $this->tenant, Portal::Agency, 'member');
        $viewer->roles()->syncWithoutDetaching([$role->id]);

        $tools = $this->tools($this->token(['read_only' => true], $viewer));

        $this->assertNotContains('get_leads', $tools);
        $this->assertNotContains('get_delivery', $tools);
    }
}
