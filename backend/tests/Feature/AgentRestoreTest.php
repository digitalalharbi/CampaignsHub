<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Jobs\VerifyExecutedProposalJob;
use App\Domains\Agents\Models\ActionLog;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Services\ExecutionVerifier;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Agents\Services\TrustLadder;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * MCP-ACTIONS-002 — the closed pause / resume / set_daily_budget vocabulary is widened to rename, set_bid_strategy and
 * set_schedule, which every write adapter already carried but nothing could ask for. Each goes through the SAME gateway
 * (validated payload, its own permission, a person's approval, the one write path, a read-back) — never a second road to a platform.
 */
final class AgentRestoreTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $approver;

    private Project $project;

    private ExternalCampaign $campaign;

    private ExternalAdSet $adSet;

    protected function setUp(): void
    {
        parent::setUp();
        Queue::fake([VerifyExecutedProposalJob::class]);
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'W', 'slug' => 'w-'.uniqid(), 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'O', 'slug' => 'o']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->approver = $this->member('a@w.test', $role);

        $ws = ClientWorkspace::create(['name' => 'C', 'slug' => 'c', 'mode' => 'managed']);
        $this->project = Project::create(['client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
        $unified = UnifiedCampaign::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'Launch', 'objective' => 'sales', 'status' => 'active']);

        foreach (PlatformCredentials::for('meta')->requires() as $key) {
            config()->set("ad_platforms.platforms.meta.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'meta', tokens: new OAuthTokens('AT-meta', 'RT', Carbon::now()->addDay()), connectionName: 'meta '.uniqid());
        $account = ExternalAccount::create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account',
            'external_id' => 'act_1', 'name' => 'Meta account', 'status' => 'active', 'currency' => 'SAR',
        ]);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id, 'provider' => 'meta', 'purpose' => 'ads', 'is_active' => true]);

        $this->campaign = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'unified_campaign_id' => $unified->id, 'external_account_id' => $account->id,
            'provider' => 'meta', 'external_id' => '120001', 'name' => 'Spring', 'status' => 'active', 'currency' => 'SAR', 'daily_budget' => 100,
        ]);
        $this->adSet = ExternalAdSet::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_campaign_id' => $this->campaign->id, 'unified_campaign_id' => $unified->id,
            'provider' => 'meta', 'external_id' => '230001', 'name' => 'Set', 'status' => 'active', 'currency' => 'SAR', 'daily_budget' => 50,
        ]);
    }

    private function propose(array $body): ActionProposal
    {
        return app(ProposalService::class)->propose($this->project, 'campaign', null, $body + [
            'provider' => 'meta', 'external_account_id' => (string) $this->campaign->external_account_id, 'reason' => 'Naming and delivery clean-up',
        ]);
    }

    private function approve(ActionProposal $row, ?User $by = null)
    {
        return $this->actingAs($by ?? $this->approver)
            ->postJson("/api/v1/projects/{$this->project->id}/agent-proposals/{$row->getKey()}/approve");
    }

    private function executedId(array $body): string
    {
        $row = $this->propose($body);
        $this->assertSame('pending', $row->status, json_encode($row->violations));
        $this->approve($row)->assertOk();

        return (string) $row->getKey();
    }

    private function member(string $email, Role $role): User
    {
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123']);
        $this->grantMembership($user, $this->tenant);
        $user->assignRole($role);

        return $user;
    }

    private function metaNowShows(array $body): void
    {
        Http::swap(new Factory);
        Http::fake(['graph.facebook.com/*' => Http::response($body)]);
    }

    private function verify(string $id): void
    {
        (new VerifyExecutedProposalJob($id, VerifyExecutedProposalJob::MAX_ATTEMPTS))->handle(app(ExecutionVerifier::class), app(TenantContext::class));
    }

    public function test_a_rename_is_restored_by_a_request_that_waits_for_a_person_and_names_the_old_value(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'rename', 'payload' => ['name' => 'Renamed']]);

        $log = ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'executed')->firstOrFail();
        $this->assertSame('Spring', $log->api_request['before']['name']);

        $out = app(ProposalService::class)->restore($this->project, ActionProposal::withoutGlobalScopes()->findOrFail($id), $this->approver);

        $this->assertTrue($out['ok']);
        $this->assertSame('pending', $out['proposal']->status);
        $this->assertSame('rename', $out['proposal']->action);
        $this->assertSame(['name' => 'Spring'], $out['proposal']->payload);
        $this->assertSame($id, $out['proposal']->evidence['restores']);
        $this->assertNull(app(TrustLadder::class)->classOf($out['proposal']), 'a restore never runs on its own');
    }

    public function test_a_pause_is_restored_by_a_resume_and_a_resume_by_a_pause(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $pause = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);
        $back = app(ProposalService::class)->restore($this->project, ActionProposal::withoutGlobalScopes()->findOrFail($pause), null);
        $this->assertSame('resume', $back['proposal']->action);
        $back['proposal']->forceFill(['status' => 'rejected'])->save();

        $resume = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'resume']);
        $again = app(ProposalService::class)->restore($this->project, ActionProposal::withoutGlobalScopes()->findOrFail($resume), $this->approver);
        $this->assertSame('pause', $again['proposal']->action);
    }

    public function test_an_unknown_previous_value_is_never_guessed(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $this->adSet->forceFill(['bid_strategy' => null])->save();
        $id = $this->executedId(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_bid_strategy', 'payload' => ['strategy' => 'COST_CAP']]);

        $out = app(ProposalService::class)->restore($this->project, ActionProposal::withoutGlobalScopes()->findOrFail($id), $this->approver);

        $this->assertFalse($out['ok']);
        $this->assertSame('previous_strategy_unknown', $out['reason']);
    }

    public function test_a_change_that_did_not_run_is_not_restorable_and_another_project_cannot_restore_it(): void
    {
        $pending = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'rename', 'payload' => ['name' => 'X']]);
        $this->assertFalse(app(ProposalService::class)->restore($this->project, $pending, $this->approver)['ok']);

        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'rename', 'payload' => ['name' => 'Renamed']]);
        $other = Project::create(['client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Other', 'status' => 'active']);

        $out = app(ProposalService::class)->restore($other, ActionProposal::withoutGlobalScopes()->findOrFail($id), $this->approver);

        $this->assertSame(['ok' => false, 'reason' => 'not_found'], $out);
    }

    public function test_an_end_date_that_did_not_exist_cannot_be_put_back(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $this->adSet->forceFill(['ends_at' => null])->save();
        $id = $this->executedId(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_schedule', 'payload' => ['ends_at' => Carbon::now()->addDays(5)->toIso8601String()]]);

        $out = app(ProposalService::class)->restore($this->project, ActionProposal::withoutGlobalScopes()->findOrFail($id), $this->approver);

        $this->assertFalse($out['ok']);
    }
}
