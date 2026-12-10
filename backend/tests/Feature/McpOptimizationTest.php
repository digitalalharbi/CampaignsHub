<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Models\ActionProposal;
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
 * OPTIMIZE-014 — one command for a whole project: the plan changes nothing and gathers the budget move, the rules and the caps; only a token
 * made to decide runs it; an empty budget move does not stop the rules from running.
 */
final class McpOptimizationTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@optimize.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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

    public function test_a_plan_gathers_the_budget_move_the_rules_and_the_caps_and_changes_nothing(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $plan = $this->answer($this->mcp($token, 'plan_optimization', ['days' => 7]));

        $this->assertSame('empty', $plan['budget_move']['status']);
        $this->assertSame([], $plan['rules']);
        $this->assertSame([], $plan['spend_caps']);
        $this->assertArrayHasKey('next', $plan);
        $this->assertSame(0, ActionProposal::query()->count());
    }

    public function test_an_empty_budget_move_does_not_stop_the_run_and_a_wrong_plan_does(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $plan = $this->answer($this->mcp($token, 'plan_optimization', []))['budget_move'];

        $run = $this->answer($this->mcp($token, 'run_optimization', ['plan_id' => $plan['plan_id'], 'plan_hash' => $plan['plan_hash']]));
        $this->assertSame('budget_move', $run['steps'][0]['step']);
        $this->assertStringStartsWith('nothing to move', $run['steps'][0]['result']);

        $missing = $this->mcp($token, 'run_optimization', ['plan_id' => '00000000-0000-0000-0000-000000000000', 'plan_hash' => 'x']);
        $this->assertTrue($missing->json('result.isError'));
    }

    public function test_only_a_token_made_to_decide_can_run_it(): void
    {
        $proposing = $this->token(['read_only' => false]);
        $tools = $this->tools($proposing);
        $this->assertContains('plan_optimization', $tools);
        $this->assertNotContains('run_optimization', $tools);
        $this->assertTrue($this->mcp($proposing, 'run_optimization', ['plan_id' => 'x', 'plan_hash' => 'y'])->json('result.isError'));
        $this->assertNotContains('plan_optimization', $this->tools($this->token(['read_only' => true])));
        $this->assertContains('run_optimization', $this->tools($this->token(['read_only' => false, 'decide' => true])));
    }
}
