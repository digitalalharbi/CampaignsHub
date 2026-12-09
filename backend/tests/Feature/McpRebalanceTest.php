<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentRebalancePlan;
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
 * REBALANCE-MCP-011 — a budget move planned and run from the conversation: the plan changes nothing, only a token made to decide runs it,
 * and a project with nothing comparable gets an empty plan that cannot be started.
 */
final class McpRebalanceTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@rebalance.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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

    public function test_a_plan_over_a_project_with_nothing_comparable_is_empty_and_changes_nothing(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $plan = $this->answer($this->mcp($token, 'plan_rebalance', ['days' => 7, 'shift_percent' => 20]));

        $this->assertSame('empty', $plan['status']);
        $this->assertSame([], $plan['cuts']);
        $this->assertSame([], $plan['raises']);
        $this->assertSame(0, ActionProposal::query()->count());
        $this->assertSame(1, AgentRebalancePlan::query()->count());

        $run = $this->mcp($token, 'run_rebalance', ['plan_id' => $plan['plan_id'], 'plan_hash' => $plan['plan_hash']]);
        $this->assertTrue($run->json('result.isError'), 'an empty plan cannot be started');
        $this->assertSame(0, ActionProposal::query()->count());

        $read = $this->answer($this->mcp($token, 'get_rebalance', ['plan_id' => $plan['plan_id']]));
        $this->assertSame('empty', $read['status']);
    }

    /** REBALANCE-012 — a project that allows no raise cannot be rebalanced: a cut could never be put back. */
    public function test_a_project_that_allows_no_raise_gets_no_plan(): void
    {
        $this->project->forceFill(['meta' => ['agent_limits' => ['max_increase_percent' => 0]]])->save();
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $plan = $this->answer($this->mcp($token, 'plan_rebalance', []));

        $this->assertSame('empty', $plan['status']);
        $this->assertSame('increase_limit_is_zero', $plan['note']);
    }

    public function test_only_a_token_made_to_decide_can_run_a_plan(): void
    {
        $proposing = $this->token(['read_only' => false]);
        $tools = $this->tools($proposing);
        $this->assertContains('plan_rebalance', $tools);
        $this->assertContains('get_rebalance', $tools);
        $this->assertNotContains('run_rebalance', $tools);
        $this->assertTrue($this->mcp($proposing, 'run_rebalance', ['plan_id' => 'x', 'plan_hash' => 'y'])->json('result.isError'));

        $readOnly = $this->tools($this->token(['read_only' => true]));
        $this->assertNotContains('plan_rebalance', $readOnly);
        $this->assertNotContains('run_rebalance', $readOnly);

        $this->assertContains('run_rebalance', $this->tools($this->token(['read_only' => false, 'decide' => true])));
    }

    public function test_a_plan_from_another_project_is_not_found(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $other = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Other', 'status' => 'active']);
        $plan = AgentRebalancePlan::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $other->id, 'status' => 'planned', 'days' => 7, 'shift_percent' => 20, 'plan_hash' => str_repeat('a', 64),
            'plan' => ['cuts' => [], 'raises' => []],
        ]);

        $res = $this->mcp($token, 'get_rebalance', ['plan_id' => (string) $plan->getKey()]);

        $this->assertTrue($res->json('result.isError'));
    }
}
