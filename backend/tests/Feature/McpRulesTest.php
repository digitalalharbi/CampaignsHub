<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\Automation\Models\AutomationRule;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\TokenVault;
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
 * MCP-RULES-001 — automation rules created, changed and switched from the conversation.
 *
 * A request is read with `list_proposals` and decided with `decide_proposal` through the approval gateway itself. Deciding
 * is offered only to a token the person made to decide; the gateway's own rules (permissions, no approving one's own
 * request, rules read again) hold exactly as on the approvals page.
 */
final class McpRulesTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private ExternalAccount $account;

    private object $executor;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@decide.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);

        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'meta', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: 'meta'.uniqid());
        $this->account = ExternalAccount::create(['tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account', 'external_id' => 'act_1', 'name' => 'act_1', 'status' => 'active', 'currency' => 'SAR']);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id, 'provider' => 'meta', 'purpose' => 'ads', 'is_active' => true]);
        ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id, 'provider' => 'meta',
            'external_id' => '120001', 'name' => 'Spring', 'status' => 'active', 'currency' => 'SAR', 'daily_budget' => 100,
        ]);

        $this->executor = new class implements ProposalExecutor
        {
            public int $calls = 0;

            public function supports(ActionProposal $p): bool
            {
                return true;
            }

            public function execute(ActionProposal $p): array
            {
                $this->calls++;

                return ['request' => ['action' => $p->action], 'response' => ['ok' => true, 'mirror' => ['status' => 'paused'], 'request_id' => 'fb-req-1']];
            }
        };
        $this->app->instance('test-executor', $this->executor);
        config()->set('agents.executors', ['test-executor']);
    }

    /** @param array<string, mixed> $body */
    private function token(array $body): TestResponse
    {
        return $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude Desktop'] + $body);
    }

    private function mcp(string $token, string $tool, array $arguments): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => $tool, 'arguments' => $arguments]]);
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    /** @return array<string, mixed> */
    private function rule(array $over = []): array
    {
        return array_replace_recursive([
            'name' => 'Weekly ad pause', 'enabled' => true, 'mode' => 'recommend', 'level' => 'campaign', 'logic' => 'all',
            'conditions' => [['metric' => 'spend', 'operator' => 'gt', 'value' => 20, 'window_days' => 7]],
            'action' => ['type' => 'pause'], 'schedule' => ['frequency' => 'hourly', 'timezone' => 'Asia/Riyadh'], 'cooldown_hours' => 24,
        ], $over);
    }

    public function test_managing_rules_is_a_separate_opt_in_and_never_on_a_read_only_token(): void
    {
        $plain = (string) $this->token(['read_only' => false])->assertCreated()->json('data.token');
        $this->assertNotContains('save_rule', $this->tools($plain));

        $this->token(['read_only' => true, 'rules' => true])->assertStatus(422);

        $managing = (string) $this->token(['read_only' => false, 'rules' => true])->assertCreated()->json('data.token');
        $this->assertContains('save_rule', $this->tools($managing));
        $this->assertContains('set_rule_enabled', $this->tools($managing));
        $this->mcp($plain, 'save_rule', ['project_id' => (string) $this->project->id, 'rule' => $this->rule()])->assertOk()->assertJsonPath('result.isError', true);
        $this->assertSame(0, AutomationRule::query()->count());
    }

    public function test_a_rule_is_created_changed_and_switched_through_the_pages_own_checks(): void
    {
        $t = (string) $this->token(['read_only' => false, 'rules' => true])->assertCreated()->json('data.token');
        $project = (string) $this->project->id;

        $made = $this->mcp($t, 'save_rule', ['project_id' => $project, 'rule' => $this->rule()])->assertOk();
        $made->assertJsonPath('result.isError', false);
        $id = (string) json_decode($made->json('result.content.0.text'), true)['rule']['id'];
        $row = AutomationRule::query()->findOrFail($id);
        $this->assertSame('Weekly ad pause', $row->name);
        $this->assertNotNull($row->next_run_at);
        $this->assertSame(1, AuditLog::query()->where('action', 'automation.rule.created')->where('entity_id', $id)->count());

        $this->mcp($t, 'save_rule', ['project_id' => $project, 'rule_id' => $id, 'rule' => $this->rule(['name' => 'Renamed'])])->assertOk()->assertJsonPath('result.isError', false);
        $this->assertSame('Renamed', $row->fresh()->name);

        $this->mcp($t, 'set_rule_enabled', ['project_id' => $project, 'rule_id' => $id, 'enabled' => false])->assertOk()->assertJsonPath('result.isError', false);
        $this->assertFalse((bool) $row->fresh()->enabled);
        $this->assertNull($row->fresh()->next_run_at);
        $this->assertSame(1, AuditLog::query()->where('action', 'automation.rule.disabled')->where('entity_id', $id)->count());

        $bad = $this->mcp($t, 'save_rule', ['project_id' => $project, 'rule' => $this->rule(['conditions' => [['metric' => 'nonsense', 'operator' => 'gt', 'value' => 1, 'window_days' => 7]]])])->assertOk();
        $bad->assertJsonPath('result.isError', true);
        $this->assertSame(1, AutomationRule::query()->count());
    }

    public function test_a_person_without_the_change_permission_cannot_save_a_rule_that_asks_for_it(): void
    {
        $t = (string) $this->token(['read_only' => false, 'rules' => true])->assertCreated()->json('data.token');
        $role = Role::query()->where('slug', 'tenant-owner')->firstOrFail();
        $role->permissions()->detach(Permission::query()->whereIn('key', ['campaigns.pause', 'ai.manage'])->pluck('id')->all());
        $this->owner->unsetRelation('roles');

        $this->mcp($t, 'save_rule', ['project_id' => (string) $this->project->id, 'rule' => $this->rule(['mode' => 'auto'])])->assertOk()->assertJsonPath('result.isError', true);
        $this->assertSame(0, AutomationRule::query()->count());
        // A rule that only recommends and notifies stays open to them.
        $this->mcp($t, 'save_rule', ['project_id' => (string) $this->project->id, 'rule' => $this->rule(['mode' => 'monitor', 'action' => ['type' => 'notify']])])->assertOk()->assertJsonPath('result.isError', false);
    }
}
