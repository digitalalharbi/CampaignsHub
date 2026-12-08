<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Jobs\VerifyExecutedProposalJob;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Services\ExecutionVerifier;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Agents\Services\TrustLadder;
use App\Domains\Agents\Support\ProposalAction;
use App\Domains\Agents\Support\RestorePlanner;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\ExternalCreative;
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
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * MCP-ACTIONS-002 — the closed pause / resume / set_daily_budget vocabulary is widened to rename, set_bid_strategy and
 * set_schedule, which every write adapter already carried but nothing could ask for. Each goes through the SAME gateway
 * (validated payload, its own permission, a person's approval, the one write path, a read-back) — never a second road to a platform.
 */
final class AgentCreateActionsTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $approver;

    private Project $project;

    private ExternalCampaign $campaign;

    private ExternalAdSet $adSet;

    private ExternalAd $ad;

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
        $this->ad = ExternalAd::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_campaign_id' => $this->campaign->id, 'external_ad_set_id' => null, 'unified_campaign_id' => $unified->id, 'provider' => 'meta', 'external_id' => '340001', 'name' => 'Ad', 'status' => 'active']);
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

    public function test_an_approved_ad_set_is_created_paused_mirrored_and_read_back_as_itself(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['id' => '230999', 'success' => true])]);
        $id = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'create_ad_set', 'payload' => [
            'name' => '8Dec 2026 ــ Riyadh ــ Sales', 'optimization_goal' => 'OFFSITE_CONVERSIONS', 'countries' => ['sa'], 'daily_budget' => 50,
        ]]);

        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/act_1/adsets') && $r['status'] === 'PAUSED' && $r['campaign_id'] === '120001');
        $made = ExternalAdSet::withoutGlobalScopes()->where('external_id', '230999')->firstOrFail();
        $this->assertSame('paused', $made->status);

        $this->metaNowShows(['id' => '230999', 'status' => 'PAUSED', 'name' => '8Dec 2026 ــ Riyadh ــ Sales']);
        $this->assertSame(ExecutionVerifier::VERIFIED, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);

        $this->metaNowShows(['id' => '230999', 'status' => 'ACTIVE', 'name' => '8Dec 2026 ــ Riyadh ــ Sales']);
        $this->assertSame(ExecutionVerifier::MISMATCH, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result'], 'a created object found active is a mismatch');
    }

    public function test_an_ad_is_created_paused_under_an_ad_set_with_an_existing_creative(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['id' => '340999', 'success' => true])]);
        $creative = ExternalCreative::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->campaign->external_account_id, 'provider' => 'meta', 'external_creative_id' => 'cr-77', 'name' => 'C']);

        $row = $this->propose(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'create_ad', 'payload' => ['name' => 'New ad', 'creative_external_id' => 'cr-77']]);
        $this->assertSame('pending', $row->status, json_encode($row->violations));
        $this->approve($row)->assertOk();

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/act_1/ads') && $r['status'] === 'PAUSED');
        $this->assertSame('paused', ExternalAd::withoutGlobalScopes()->where('external_id', '340999')->value('status'));
        $this->assertNotNull($creative);
    }

    /** @dataProvider badPayloads */
    public function test_a_malformed_creation_is_blocked_before_anything_is_asked_of_a_platform(string $provider, string $type, string $action, array $payload, string $violation): void
    {
        Http::fake();
        $row = $this->propose(['provider' => $provider, 'target_type' => $type, 'target_external_id' => $type === 'campaign' ? '120001' : '230001', 'action' => $action, 'payload' => $payload]);

        $this->assertSame('blocked', $row->status);
        $this->assertContains($violation, (array) $row->violations);
        Http::assertNothingSent();
    }

    /** @return array<string, array{0: string, 1: string, 2: string, 3: array<string, mixed>, 4: string}> */
    public static function badPayloads(): array
    {
        return [
            'an ad set without a name' => ['meta', 'campaign', 'create_ad_set', ['countries' => ['SA']], 'name_invalid'],
            'an ad set without countries' => ['meta', 'campaign', 'create_ad_set', ['name' => 'X'], 'countries_invalid'],
            'an ad set with a country that is not a code' => ['meta', 'campaign', 'create_ad_set', ['name' => 'X', 'countries' => ['Saudi']], 'countries_invalid'],
            'an ad set with a negative budget' => ['meta', 'campaign', 'create_ad_set', ['name' => 'X', 'countries' => ['SA'], 'daily_budget' => -5], 'budget_invalid'],
            'an ad set under an ad set' => ['meta', 'ad_set', 'create_ad_set', ['name' => 'X', 'countries' => ['SA']], 'action_target_not_supported'],
            'an ad under a campaign' => ['meta', 'campaign', 'create_ad', ['name' => 'X', 'creative_external_id' => '1'], 'action_target_not_supported'],
            'an ad without a creative' => ['meta', 'ad_set', 'create_ad', ['name' => 'X'], 'creative_invalid'],
            'an ad on TikTok, which needs more than a creative' => ['tiktok', 'ad_set', 'create_ad', ['name' => 'X', 'creative_external_id' => '1'], 'create_ad_needs_more_for_provider'],
        ];
    }

    public function test_a_creation_never_runs_on_its_own_and_is_not_restorable_by_a_plain_inverse(): void
    {
        $row = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'create_ad_set', 'payload' => ['name' => 'X', 'countries' => ['SA']]]);
        $this->assertSame('pending', $row->status, json_encode($row->violations));
        $this->assertNull(app(TrustLadder::class)->classOf($row));
        $this->assertSame('campaigns.create', ProposalAction::CreateAd->permission());
        $this->assertSame(['ok' => false, 'reason' => 'not_executed_or_no_snapshot'], RestorePlanner::inverse($row, null));
    }
}
