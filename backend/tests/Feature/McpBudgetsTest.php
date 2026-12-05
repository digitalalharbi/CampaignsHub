<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MCP-BUDGETS-001 — a project's budget managed from the conversation, through the budgets page's own services.
 *
 * Every change is previewed first and recorded only with the preview's token, after the person approved it; the token binds the
 * values and the ledger as it stood, so it records exactly what was shown and nothing else. Only a token made to decide holds it.
 */
final class McpBudgetsTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@budget.test', 'password' => 'secret123', 'email_verified_at' => now()]);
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

    public function test_a_budget_is_previewed_then_recorded_only_with_the_previews_token(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $add = ['action' => 'add', 'amount' => 5000, 'paid_on' => Carbon::today('Asia/Riyadh')->toDateString(), 'reference' => 'TRX-1'];

        $preview = $this->answer($this->mcp($token, 'change_budget', $add));
        $this->assertTrue($preview['preview']);
        $this->assertSame(5000, (int) $preview['will_record']['amount']);
        $this->assertFalse($preview['budget_now']['has_budget']);
        $this->assertSame(0, FundingPayment::query()->count(), 'a preview records nothing');

        // A token for one change records no other: the amount differs, so it is refused and nothing is written.
        $this->assertTrue($this->mcp($token, 'change_budget', ['amount' => 9000, 'confirm_token' => $preview['confirm_token']] + $add)->json('result.isError'));
        $this->assertSame(0, FundingPayment::query()->count());

        $done = $this->answer($this->mcp($token, 'change_budget', $add + ['confirm_token' => $preview['confirm_token']]));
        $this->assertTrue($done['recorded']);
        $this->assertSame(5000.0, (float) $done['budget']['approved']);
        $this->assertSame(1, FundingPayment::query()->count());
        $this->assertSame(1, AuditLog::withoutGlobalScopes()->where('action', 'mcp.budget.changed')->count());

        // The same token again records nothing more: the ledger moved, so it no longer matches.
        $this->assertTrue($this->mcp($token, 'change_budget', $add + ['confirm_token' => $preview['confirm_token']])->json('result.isError'));
        $this->assertSame(1, FundingPayment::query()->count());

        $entries = $this->answer($this->mcp($token, 'list_budget_entries', []));
        $this->assertSame(['initial'], array_column($entries['entries'], 'kind'));
        $this->assertTrue($entries['entries'][0]['can_undo']);
    }

    public function test_an_edit_and_an_undo_go_through_the_ledger(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $add = ['action' => 'add', 'amount' => 5000, 'reference' => 'TRX-1'];
        $this->mcp($token, 'change_budget', $add + ['confirm_token' => $this->answer($this->mcp($token, 'change_budget', $add))['confirm_token']]);

        $adjust = ['action' => 'adjust', 'amount' => 6500, 'note' => 'Client added 1,500'];
        $preview = $this->answer($this->mcp($token, 'change_budget', $adjust));
        $this->assertSame(5000.0, (float) $preview['budget_now']['approved']);
        $done = $this->answer($this->mcp($token, 'change_budget', $adjust + ['confirm_token' => $preview['confirm_token']]));
        $this->assertSame(6500.0, (float) $done['budget']['approved']);

        $undoPreview = $this->answer($this->mcp($token, 'change_budget', ['action' => 'undo']));
        $this->assertSame('adjustment', $undoPreview['will_record']['undo_entry']['kind']);
        $undone = $this->answer($this->mcp($token, 'change_budget', ['action' => 'undo', 'confirm_token' => $undoPreview['confirm_token']]));
        $this->assertSame(5000.0, (float) $undone['budget']['approved']);
        $this->assertSame(['reversal', 'adjustment', 'initial'], FundingPayment::query()->orderByDesc('seq')->pluck('kind')->all());
    }

    public function test_only_a_token_made_to_decide_changes_a_budget(): void
    {
        $read = $this->token(['read_only' => true]);
        $this->assertContains('list_budget_entries', $this->tools($read));
        $this->assertNotContains('change_budget', $this->tools($read));

        $propose = $this->token(['read_only' => false]);
        $this->assertNotContains('change_budget', $this->tools($propose));
        $this->assertTrue($this->mcp($propose, 'change_budget', ['action' => 'add', 'amount' => 100])->json('result.isError'));
        $this->assertSame(0, ProjectFunding::query()->count());

        $this->assertContains('change_budget', $this->tools($this->token(['read_only' => false, 'decide' => true])));
    }
}
