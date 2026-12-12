<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Mcp\ActionMcpTools;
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
 * MCP-CATALOG-001 — a connection can say what it is offered, what it is not and why, so «I see only N tools» has an answer.
 */
final class McpToolCatalogTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@mcpcat.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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

    public function test_a_read_only_token_is_told_which_tools_it_is_not_offered_and_why(): void
    {
        $token = $this->token(['read_only' => true]);
        $this->assertContains('get_tool_catalog', $this->tools($token));
        $answer = $this->answer($this->mcp($token, 'get_tool_catalog', []));
        $this->assertTrue($answer['token']['read_only']);
        $this->assertSame($answer['offered_count'], count($answer['offered']));
        $hidden = collect($answer['not_offered'])->keyBy('tool');
        $this->assertTrue($hidden->has('propose_change'), json_encode($answer['not_offered']) ?: '');
        $this->assertSame('the token was made read only', $hidden['propose_change']['reason']);
        $this->assertMatchesRegularExpression('/^[0-9a-f]{12}$/', $answer['catalogue_version']);
    }

    public function test_a_token_made_to_decide_is_offered_more_and_the_counts_add_up(): void
    {
        $readOnly = $this->answer($this->mcp($this->token(['read_only' => true]), 'get_tool_catalog', []));
        $decide = $this->answer($this->mcp($this->token(['read_only' => false, 'decide' => true]), 'get_tool_catalog', []));
        $this->assertGreaterThan($readOnly['offered_count'], $decide['offered_count']);
        $this->assertSame($readOnly['offered_count'] + $readOnly['not_offered_count'], $decide['offered_count'] + $decide['not_offered_count'], 'the whole catalogue is the same whatever the tier');
        $this->assertNotSame($readOnly['catalogue_version'], $decide['catalogue_version']);
    }

    public function test_the_catalogue_counts_every_page_action_and_says_why_some_are_not_offered(): void
    {
        $answer = $this->answer($this->mcp($this->token(['read_only' => true]), 'get_tool_catalog', []));
        $actions = $answer['page_actions'];
        $this->assertGreaterThan(100, $actions['total']);
        $this->assertSame($actions['total'], $actions['offered'] + array_sum($actions['not_offered']), 'every action is either offered or refused with a reason');
        $this->assertArrayHasKey('delete_not_offered', $actions['not_offered']);
        foreach (['admin', 'payments', 'oauth'] as $area) {
            $this->assertSame(0, $actions['by_area'][$area]['offered'] ?? 0, "{$area} is never offered");
        }
    }

    public function test_the_register_has_a_line_per_area_and_never_claims_a_client_test(): void
    {
        $register = app(ActionMcpTools::class)->coverage()['register'];

        $this->assertNotEmpty($register);
        foreach ($register as $row) {
            $this->assertSame('untested', $row['chatgpt']);
            $this->assertSame('untested', $row['claude']);
            $this->assertFalse($row['verified']);
            $this->assertContains($row['mcp'], ['none', 'partial', 'full']);
            $this->assertSame($row['actions'], $row['mcp_actions'] + array_sum($row['remaining_limits']));
        }
        $this->assertContains('tasks', array_column($register, 'area'));
    }

    public function test_the_gate_separates_code_coverage_from_operational_and_verified_and_never_claims_a_verification(): void
    {
        $coverage = app(ActionMcpTools::class)->coverage();
        $summary = $coverage['summary'];

        $this->assertGreaterThan(0, $summary['code_coverage_pct']);
        $this->assertLessThanOrEqual(100.0, $summary['code_coverage_pct']);
        $this->assertSame(0.0, $summary['operational_coverage_pct']);
        $this->assertSame(0.0, $summary['verified_end_to_end_pct']);
        foreach ($coverage['register'] as $row) {
            $this->assertContains($row['status'], ['NOT_IMPLEMENTED', 'IMPLEMENTED_NOT_VERIFIED']);
            $this->assertStringStartsNotWith('VERIFIED', $row['status']);
        }
    }
}
