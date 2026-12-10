<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Models\AgentSpendCap;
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
 * SPEND-CAPS-MCP-013 — the owner's spend caps read, set and lifted from the conversation, through the cap routes.
 *
 * Every change is previewed and sent once with the preview's token; only a token made to decide holds it.
 */
final class McpSpendCapsTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@spendcaps.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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
        $preview = $this->answer($this->mcp($token, 'change_spend_cap', $args));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');

        return $this->answer($this->mcp($token, 'change_spend_cap', $args + ['confirm_token' => $preview['confirm_token']]));
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    public function test_a_cap_is_previewed_then_set_listed_and_lifted(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $set = ['action' => 'set', 'scope' => 'project', 'kind' => 'daily', 'amount' => 400, 'currency' => 'USD'];

        $this->assertSame([], $this->answer($this->mcp($token, 'get_spend_caps', []))['caps']);
        $preview = $this->answer($this->mcp($token, 'change_spend_cap', $set));
        $this->assertSame(0, AgentSpendCap::query()->count(), 'a preview sets nothing');
        $this->assertSame(400, $preview['will_send']['values']['amount']);

        $this->assertTrue($this->approve($token, $set)['done']);
        $caps = $this->answer($this->mcp($token, 'get_spend_caps', []))['caps'];
        $this->assertCount(1, $caps);
        $this->assertEquals(400.0, $caps[0]['amount']);

        $this->assertTrue($this->approve($token, ['action' => 'lift', 'cap_id' => $caps[0]['id']])['done']);
        $this->assertSame([], $this->answer($this->mcp($token, 'get_spend_caps', []))['caps']);
    }

    public function test_only_a_token_made_to_decide_holds_the_change(): void
    {
        $proposing = $this->token(['read_only' => false]);
        $this->assertContains('get_spend_caps', $this->tools($proposing));
        $this->assertNotContains('change_spend_cap', $this->tools($proposing));
        $this->assertTrue($this->mcp($proposing, 'change_spend_cap', ['action' => 'lift', 'cap_id' => 'x'])->json('result.isError'));
        $this->assertContains('change_spend_cap', $this->tools($this->token(['read_only' => false, 'decide' => true])));
    }
}
