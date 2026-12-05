<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MCP-WORKSPACE-001 — a workspace's clients, projects and team managed from the conversation, through the product's own routes.
 *
 * Every change is previewed first and sent only with the preview's token, after the person approved it: the token binds the action,
 * the target and every value, is spent once, and is refused once the record moved. Only a token made to decide holds the change.
 */
final class McpWorkspaceTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private ClientWorkspace $client;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@workspace.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $this->client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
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
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => $tool, 'arguments' => $arguments]]);
    }

    /** @return array<string, mixed> */
    private function answer(TestResponse $res): array
    {
        return (array) json_decode((string) $res->assertOk()->json('result.content.0.text'), true);
    }

    /**
     * Preview, then send with the preview's token.
     *
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function approve(string $token, array $args): array
    {
        $preview = $this->answer($this->mcp($token, 'change_workspace', $args));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');

        return $this->answer($this->mcp($token, 'change_workspace', $args + ['confirm_token' => $preview['confirm_token']]));
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    public function test_a_client_is_previewed_then_created_once_with_the_previews_token(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $create = ['action' => 'create_client', 'name' => 'Palm', 'mode' => 'managed'];

        $preview = $this->answer($this->mcp($token, 'change_workspace', $create));
        $this->assertTrue($preview['preview']);
        $this->assertSame(['mode' => 'managed', 'name' => 'Palm'], $preview['will_send']['values']);
        $this->assertSame(1, ClientWorkspace::query()->count(), 'a preview changes nothing');

        // A token for one change sends no other: the name differs, so it is refused and nothing is created.
        $this->assertTrue($this->mcp($token, 'change_workspace', ['name' => 'Other'] + $create + ['confirm_token' => $preview['confirm_token']])->json('result.isError'));
        $this->assertSame(1, ClientWorkspace::query()->count());

        $done = $this->answer($this->mcp($token, 'change_workspace', $create + ['confirm_token' => $preview['confirm_token']]));
        $this->assertTrue($done['done']);
        $this->assertSame('Palm', $done['result']['name']);
        $this->assertSame(1, ClientWorkspace::query()->where('name', 'Palm')->count());
        $this->assertSame(1, AuditLog::withoutGlobalScopes()->where('action', 'mcp.workspace.changed')->count());

        // The same token again answers what the first send did and creates nothing more.
        $again = $this->answer($this->mcp($token, 'change_workspace', $create + ['confirm_token' => $preview['confirm_token']]));
        $this->assertTrue($again['already_done']);
        $this->assertSame(1, ClientWorkspace::query()->where('name', 'Palm')->count());

        $clients = $this->answer($this->mcp($token, 'list_clients', []));
        $this->assertEqualsCanonicalizing(['Rose', 'Palm'], array_column($clients['clients'], 'name'));
    }

    public function test_a_project_is_created_paused_resumed_archived_and_restored_through_its_own_routes(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $made = $this->approve($token, ['action' => 'create_project', 'client_workspace_id' => (string) $this->client->id, 'name' => 'Rose Ramadan', 'status' => 'active']);
        $this->assertTrue($made['done'], json_encode($made) ?: '');
        $project = Project::query()->where('name', 'Rose Ramadan')->firstOrFail();
        $id = ['project_id' => (string) $project->id];

        $paused = $this->approve($token, ['action' => 'pause_project'] + $id);
        $this->assertTrue($paused['done'] ?? false, json_encode($paused) ?: '');
        $this->assertSame('paused', $project->refresh()->status);
        $this->assertTrue($this->approve($token, ['action' => 'resume_project'] + $id)['done']);
        $this->assertSame('active', $project->refresh()->status);

        $this->assertTrue($this->approve($token, ['action' => 'archive_project', 'reason' => 'season ended'] + $id)['done']);
        $this->assertNotNull($project->refresh()->archived_at);
        $this->assertTrue($this->approve($token, ['action' => 'restore_project'] + $id)['done']);
        $this->assertNull($project->refresh()->archived_at);
        $this->assertSame(1, Project::query()->whereKey($project->id)->count(), 'nothing is ever deleted');
    }

    public function test_a_preview_is_refused_once_the_record_moved(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->client->id, 'name' => 'Rose', 'status' => 'active']);
        $rename = ['action' => 'update_project', 'project_id' => (string) $project->id, 'name' => 'Rose KSA'];

        $preview = $this->answer($this->mcp($token, 'change_workspace', $rename));
        $this->assertSame('Rose', $preview['record_now']['name']);

        // Someone changes the project on the page after the preview: the token no longer describes what would happen.
        $this->travel(2)->seconds();
        $project->forceFill(['name' => 'Rose 2026'])->save();
        $this->assertTrue($this->mcp($token, 'change_workspace', $rename + ['confirm_token' => $preview['confirm_token']])->json('result.isError'));
        $this->assertSame('Rose 2026', $project->refresh()->name);
    }

    public function test_a_client_archive_sends_the_name_it_read_and_restores(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $id = ['client_id' => (string) $this->client->id];

        $done = $this->approve($token, ['action' => 'archive_client'] + $id);
        $this->assertTrue($done['done'], json_encode($done) ?: '');
        $this->assertNotNull($this->client->refresh()->archived_at);

        $this->assertTrue($this->approve($token, ['action' => 'restore_client'] + $id)['done']);
        $this->assertNull($this->client->refresh()->archived_at);
    }

    public function test_a_member_is_invited_through_the_access_center(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $team = $this->answer($this->mcp($token, 'list_team', []));
        $this->assertContains('o@workspace.test', array_column($team['members'], 'email'));
        $category = (string) collect($team['categories'])->pluck('slug')->first(fn ($s) => $s !== 'tenant-owner');
        $this->assertNotSame('', $category);

        $done = $this->approve($token, ['action' => 'invite_member', 'email' => 'new@workspace.test', 'category' => $category]);
        $this->assertTrue($done['done'], json_encode($done) ?: '');
        $this->assertSame(1, DB::table('workspace_invitations')->where('tenant_id', $this->tenant->id)->where('email', 'new@workspace.test')->count());
    }

    public function test_only_a_token_made_to_decide_holds_the_change(): void
    {
        $proposing = $this->token(['read_only' => false]);
        $tools = $this->tools($proposing);
        $this->assertContains('list_clients', $tools);
        $this->assertContains('list_team', $tools);
        $this->assertNotContains('change_workspace', $tools);
        $this->assertTrue($this->mcp($proposing, 'change_workspace', ['action' => 'create_client', 'name' => 'X', 'mode' => 'managed'])->json('result.isError'));

        $readOnly = $this->token(['read_only' => true]);
        $this->assertNotContains('change_workspace', $this->tools($readOnly));
        $this->assertSame(1, ClientWorkspace::query()->count());
    }

    public function test_an_action_outside_the_list_is_refused(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->client->id, 'name' => 'Rose', 'status' => 'active']);

        $this->assertTrue($this->mcp($token, 'change_workspace', ['action' => 'purge_project', 'project_id' => (string) $project->id])->json('result.isError'));
        $this->assertTrue($this->mcp($token, 'change_workspace', ['action' => 'update_project', 'project_id' => '../../billing'])->json('result.isError'));
        $this->assertSame(1, Project::query()->whereKey($project->id)->count());
    }
}
