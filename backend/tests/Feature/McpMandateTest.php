<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Models\AgentExecutionMandate;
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
 * MANDATE-MCP-010 — the owner's standing authorisation read, granted and revoked from the conversation, through the mandate route.
 *
 * Every change is previewed and sent once with the preview's token; only a token made to decide holds it; the route's own limits
 * (the 90-day ceiling) still answer.
 */
final class McpMandateTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@mandate.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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
        $preview = $this->answer($this->mcp($token, 'change_mandate', $args));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');

        return $this->answer($this->mcp($token, 'change_mandate', $args + ['confirm_token' => $preview['confirm_token']]));
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    public function test_a_mandate_is_previewed_then_granted_once_and_read_back(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $grant = ['action' => 'grant', 'actions' => ['pause', 'resume'], 'days' => 7, 'max_ops_per_day' => 5, 'providers' => ['meta']];

        $this->assertNull($this->answer($this->mcp($token, 'get_mandate', []))['active']);

        $preview = $this->answer($this->mcp($token, 'change_mandate', $grant));
        $this->assertSame(0, AgentExecutionMandate::query()->count(), 'a preview grants nothing');
        $this->assertSame(['pause', 'resume'], $preview['will_send']['values']['actions']);

        $done = $this->answer($this->mcp($token, 'change_mandate', $grant + ['confirm_token' => $preview['confirm_token']]));
        $this->assertTrue($done['done'], json_encode($done) ?: '');
        $this->assertSame(1, AgentExecutionMandate::query()->count());

        // The token is bound to the mandate as it stood at the preview; once it is in force the same token is refused, never re-sent.
        $this->assertTrue($this->mcp($token, 'change_mandate', $grant + ['confirm_token' => $preview['confirm_token']])->json('result.isError'));
        $this->assertSame(1, AgentExecutionMandate::query()->count());

        $read = $this->answer($this->mcp($token, 'get_mandate', []));
        $this->assertSame(['pause', 'resume'], $read['active']['actions']);
        $this->assertSame(['meta'], $read['active']['providers']);
        $this->assertSame(5, $read['active']['max_ops_per_day']);
    }

    public function test_a_mandate_is_revoked_and_the_token_is_for_those_values_only(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $this->assertTrue($this->approve($token, ['action' => 'grant', 'actions' => ['pause'], 'days' => 3, 'max_ops_per_day' => 2])['done']);

        $preview = $this->answer($this->mcp($token, 'change_mandate', ['action' => 'grant', 'actions' => ['pause'], 'days' => 3, 'max_ops_per_day' => 2, 'note' => 'a']));
        $wider = $this->mcp($token, 'change_mandate', ['action' => 'grant', 'actions' => ['pause', 'set_daily_budget'], 'days' => 3, 'max_ops_per_day' => 2, 'note' => 'a', 'confirm_token' => $preview['confirm_token']]);
        $this->assertTrue($wider->json('result.isError'), 'a token for one grant does not carry a wider one');

        $this->assertTrue($this->approve($token, ['action' => 'revoke'])['done']);
        $this->assertNull(AgentExecutionMandate::activeFor((string) $this->project->id));
        $this->assertSame(1, AgentExecutionMandate::query()->count(), 'a revoked mandate stays on record');
    }

    public function test_the_ninety_day_ceiling_still_answers(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $res = $this->approve($token, ['action' => 'grant', 'actions' => ['pause'], 'days' => 91, 'max_ops_per_day' => 2]);

        $this->assertArrayHasKey('error', $res);
        $this->assertSame(0, AgentExecutionMandate::query()->count());
    }

    public function test_only_a_token_made_to_decide_holds_the_change(): void
    {
        $proposing = $this->token(['read_only' => false]);
        $tools = $this->tools($proposing);
        $this->assertContains('get_mandate', $tools);
        $this->assertNotContains('change_mandate', $tools);
        $this->assertTrue($this->mcp($proposing, 'change_mandate', ['action' => 'revoke'])->json('result.isError'));

        $readOnly = $this->token(['read_only' => true]);
        $this->assertNotContains('change_mandate', $this->tools($readOnly));

        $this->assertContains('change_mandate', $this->tools($this->token(['read_only' => false, 'decide' => true])));
    }
}
