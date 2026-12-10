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
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Notifications\Models\AppNotification;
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
 * AGENTS-EXEC-META-001 — an approved agent proposal is carried out by the campaign write path, as its
 * approver, and the platform's answer is what the log records.
 */
final class AgentExecutorTest extends TestCase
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
        // AGENTS-VERIFY-001 — the read-back is its own job (tested below); here it must not add calls to the write's.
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

    private function proposeAndApprove(array $body): string
    {
        $row = app(ProposalService::class)->propose($this->project, 'campaign', null, $body + [
            'provider' => 'meta', 'external_account_id' => (string) $this->campaign->external_account_id, 'reason' => 'CPA three times the target',
        ]);
        $this->assertSame('pending', $row->status, json_encode($row->violations));

        return (string) $this->actingAs($this->approver)
            ->postJson("/api/v1/projects/{$this->project->id}/agent-proposals/{$row->getKey()}/approve")
            ->assertOk()->json('data.status');
    }

    public function test_an_approved_pause_reaches_meta_once_and_the_mirror_follows(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);

        $status = $this->proposeAndApprove(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);

        $this->assertSame('executed', $status);
        Http::assertSentCount(1);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/120001') && $r['status'] === 'PAUSED');
        $this->assertSame('paused', $this->campaign->fresh()->status);
        $this->assertSame(['ok' => true, 'mirror' => ['status' => 'paused'], 'request_id' => null], array_intersect_key(
            ActionLog::withoutGlobalScopes()->where('phase', 'executed')->sole()->api_response, array_flip(['ok', 'mirror', 'request_id']),
        ));
    }

    public function test_an_approved_ad_set_budget_is_sent_in_minor_units(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);

        $status = $this->proposeAndApprove(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_daily_budget', 'payload' => ['daily_budget' => 55]]);

        $this->assertSame('executed', $status);
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/230001') && $r['daily_budget'] === 5500);
        $this->assertSame(55.0, (float) $this->adSet->fresh()->daily_budget);
    }

    public function test_a_platform_refusal_ends_failed_with_its_words_and_changes_nothing_locally(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['error' => ['message' => '(#100) Budget is set at the ad set level', 'code' => 100]], 400)]);

        $status = $this->proposeAndApprove(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_daily_budget', 'payload' => ['daily_budget' => 110]]);

        $this->assertSame('failed', $status);
        $this->assertSame(100.0, (float) $this->campaign->fresh()->daily_budget);
        $this->assertStringContainsString('provider_refused', (string) ActionLog::withoutGlobalScopes()->where('phase', 'failed')->sole()->api_response['error']);
    }

    /**
     * AUTO-RULES-AD-EXEC-001 — an approved pause on ONE ad reaches that ad on the platform, not its campaign; the mirror follows.
     * Before: the executor carried campaigns and ad groups only, so an ad proposal ended «execution_not_enabled_for_provider».
     */
    public function test_an_approved_ad_pause_reaches_the_ad_on_meta_and_the_mirror_follows(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $ad = $this->metaAd();

        $status = $this->proposeAndApprove(['target_type' => 'ad', 'target_external_id' => $ad->external_id, 'action' => 'pause']);

        $this->assertSame('executed', $status);
        Http::assertSentCount(1);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/'.$ad->external_id) && $r['status'] === 'PAUSED');
        $this->assertSame('paused', $ad->fresh()->status);
        $this->assertSame('active', $this->campaign->fresh()->status, 'the campaign is untouched');
        $this->assertSame('active', $this->adSet->fresh()->status, 'the ad group is untouched');
    }

    public function test_an_ad_budget_is_refused_by_the_gateway_and_never_sent(): void
    {
        Http::fake();
        $ad = $this->metaAd();

        $row = app(ProposalService::class)->propose($this->project, 'campaign', null, [
            'provider' => 'meta', 'external_account_id' => (string) $this->campaign->external_account_id, 'reason' => 'r',
            'target_type' => 'ad', 'target_external_id' => $ad->external_id, 'action' => 'set_daily_budget', 'payload' => ['daily_budget' => 20],
        ]);

        $this->assertSame('blocked', $row->status);
        $this->assertContains('budget_target_not_supported', (array) $row->violations);
        Http::assertNothingSent();
    }

    /** Snapchat (the agency's main platform): an ad is read, then written back PAUSED under its own ad squad — once enabled for execution. */
    public function test_an_approved_snapchat_ad_pause_writes_the_ad_under_its_squad_when_snapchat_is_enabled(): void
    {
        config()->set('agents.execute_providers', ['meta', 'google', 'snapchat']);
        foreach (PlatformCredentials::for('snapchat')->requires() as $key) {
            config()->set("ad_platforms.platforms.snapchat.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'snapchat', tokens: new OAuthTokens('AT-snap', 'RT', Carbon::now()->addDay()), connectionName: 'snap '.uniqid());
        $account = ExternalAccount::create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'snapchat', 'account_type' => 'ad_account',
            'external_id' => 'snap-acc', 'name' => 'Snap account', 'status' => 'active', 'currency' => 'SAR',
        ]);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id, 'provider' => 'snapchat', 'purpose' => 'ads', 'is_active' => true]);
        $campaign = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'unified_campaign_id' => $this->campaign->unified_campaign_id, 'external_account_id' => $account->id,
            'provider' => 'snapchat', 'external_id' => 'snap-c1', 'name' => 'Snap campaign', 'status' => 'active', 'currency' => 'SAR',
        ]);
        $squad = ExternalAdSet::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_campaign_id' => $campaign->id, 'unified_campaign_id' => $campaign->unified_campaign_id,
            'provider' => 'snapchat', 'external_id' => 'snap-sq1', 'name' => 'Squad', 'status' => 'active', 'currency' => 'SAR',
        ]);
        $ad = ExternalAd::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_ad_set_id' => $squad->id, 'external_campaign_id' => $campaign->id,
            'unified_campaign_id' => $campaign->unified_campaign_id, 'provider' => 'snapchat', 'external_id' => 'snap-ad1', 'name' => 'Snap ad', 'status' => 'active',
        ]);
        Http::fake([
            'adsapi.snapchat.com/v1/ads/snap-ad1' => Http::response(['request_status' => 'SUCCESS', 'ads' => [['ad' => ['id' => 'snap-ad1', 'ad_squad_id' => 'snap-sq1', 'name' => 'Snap ad', 'status' => 'ACTIVE', 'type' => 'SNAP_AD', 'creative_id' => 'cr1', 'review_status' => 'APPROVED']]]]),
            'adsapi.snapchat.com/v1/adsquads/snap-sq1/ads' => Http::response(['request_status' => 'SUCCESS', 'ads' => [['sub_request_status' => 'SUCCESS', 'ad' => ['id' => 'snap-ad1', 'status' => 'PAUSED']]]]),
        ]);

        $row = app(ProposalService::class)->propose($this->project, 'campaign', null, [
            'provider' => 'snapchat', 'external_account_id' => (string) $account->id, 'reason' => 'No orders in 7 days',
            'target_type' => 'ad', 'target_external_id' => 'snap-ad1', 'action' => 'pause',
        ]);
        $this->assertSame('pending', $row->status, json_encode($row->violations));
        $status = $this->actingAs($this->approver)->postJson("/api/v1/projects/{$this->project->id}/agent-proposals/{$row->getKey()}/approve")->assertOk()->json('data.status');

        $this->assertSame('executed', $status);
        Http::assertSent(fn (Request $r) => $r->method() === 'PUT' && str_ends_with($r->url(), '/adsquads/snap-sq1/ads')
            && ($r['ads'][0]['status'] ?? null) === 'PAUSED' && ! array_key_exists('review_status', $r['ads'][0]));
        $this->assertSame('paused', $ad->fresh()->status);
    }

    /** AUTO-RULES-SQUAD-BUDGET-001 — a Snapchat budget lives on the ad squad: the approved amount is written there, in micros. */
    public function test_an_approved_snapchat_squad_budget_is_written_on_the_squad_in_micros(): void
    {
        config()->set('agents.execute_providers', ['meta', 'google', 'snapchat']);
        foreach (PlatformCredentials::for('snapchat')->requires() as $key) {
            config()->set("ad_platforms.platforms.snapchat.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'snapchat', tokens: new OAuthTokens('AT-snap', 'RT', Carbon::now()->addDay()), connectionName: 'snap '.uniqid());
        $account = ExternalAccount::create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'snapchat', 'account_type' => 'ad_account',
            'external_id' => 'snap-acc', 'name' => 'Snap account', 'status' => 'active', 'currency' => 'SAR',
        ]);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id, 'provider' => 'snapchat', 'purpose' => 'ads', 'is_active' => true]);
        $campaign = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'unified_campaign_id' => $this->campaign->unified_campaign_id, 'external_account_id' => $account->id,
            'provider' => 'snapchat', 'external_id' => 'snap-c1', 'name' => 'Snap campaign', 'status' => 'active', 'currency' => 'SAR',
        ]);
        $squad = ExternalAdSet::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_campaign_id' => $campaign->id, 'unified_campaign_id' => $campaign->unified_campaign_id,
            'provider' => 'snapchat', 'external_id' => 'snap-sq1', 'name' => 'Squad', 'status' => 'active', 'currency' => 'SAR', 'daily_budget' => 100,
        ]);
        Http::fake([
            'adsapi.snapchat.com/v1/adsquads/snap-sq1' => Http::response(['request_status' => 'SUCCESS', 'adsquads' => [['adsquad' => [
                'id' => 'snap-sq1', 'campaign_id' => 'snap-c1', 'name' => 'Squad', 'status' => 'ACTIVE', 'daily_budget_micro' => 100000000,
            ]]]]),
            'adsapi.snapchat.com/v1/campaigns/snap-c1/adsquads' => Http::response(['request_status' => 'SUCCESS', 'adsquads' => [['sub_request_status' => 'SUCCESS', 'adsquad' => ['id' => 'snap-sq1', 'daily_budget_micro' => 90000000]]]]),
        ]);

        $row = app(ProposalService::class)->propose($this->project, 'rules', null, [
            'provider' => 'snapchat', 'external_account_id' => (string) $account->id, 'reason' => 'Rule «Cut losers» (campaign «Snap campaign»)',
            'target_type' => 'ad_set', 'target_external_id' => 'snap-sq1', 'action' => 'set_daily_budget', 'payload' => ['daily_budget' => 90],
        ]);
        $this->assertSame('pending', $row->status, json_encode($row->violations));
        $status = $this->actingAs($this->approver)->postJson("/api/v1/projects/{$this->project->id}/agent-proposals/{$row->getKey()}/approve")->assertOk()->json('data.status');

        $this->assertSame('executed', $status);
        Http::assertSent(fn (Request $r) => $r->method() === 'PUT' && str_ends_with($r->url(), '/campaigns/snap-c1/adsquads')
            && ($r['adsquads'][0]['daily_budget_micro'] ?? null) === 90000000);
        $this->assertSame(90.0, (float) $squad->fresh()->daily_budget);
    }

    private function metaAd(): ExternalAd
    {
        return ExternalAd::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_ad_set_id' => $this->adSet->id, 'external_campaign_id' => $this->campaign->id,
            'unified_campaign_id' => $this->campaign->unified_campaign_id, 'provider' => 'meta', 'external_id' => '340001', 'name' => 'Ad', 'status' => 'active',
        ]);
    }

    public function test_a_provider_not_enabled_for_execution_is_blocked_before_any_call(): void
    {
        config()->set('agents.execute_providers', ['google']);
        Http::fake();

        $status = $this->proposeAndApprove(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);

        $this->assertSame('blocked', $status);
        Http::assertNothingSent();
    }

    private function member(string $email, Role $role): User
    {
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123']);
        $this->grantMembership($user, $this->tenant);
        $user->assignRole($role);

        return $user;
    }

    private function runVerification(string $proposalId): void
    {
        (new VerifyExecutedProposalJob($proposalId))->handle(app(ExecutionVerifier::class), app(TenantContext::class));
    }

    /** `Http::fake` called twice only appends (the first match wins): swap the factory to change what Meta answers. */
    private function metaNowShows(array $body): void
    {
        Http::swap(new Factory);
        Http::fake(['graph.facebook.com/*' => Http::response($body)]);
    }

    private function executedProposalId(array $body): string
    {
        $this->proposeAndApprove($body);

        return (string) ActionProposal::withoutGlobalScopes()->where('status', 'executed')->latest('executed_at')->firstOrFail()->getKey();
    }

    /** AGENTS-VERIFY-001 — an executed pause is read back from Meta and recorded as verified only when Meta shows PAUSED. */
    public function test_an_executed_pause_is_verified_by_reading_the_platform_back(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedProposalId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);
        Queue::assertPushed(VerifyExecutedProposalJob::class);

        $this->metaNowShows(['id' => '120001', 'status' => 'PAUSED', 'effective_status' => 'PAUSED']);
        $this->runVerification($id);

        Http::assertSent(fn (Request $r) => $r->method() === 'GET' && str_contains($r->url(), '/120001'));
        $log = ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'verified')->sole();
        $this->assertSame('paused', $log->api_response['observed']['status']);
    }

    /** A pause the platform does not show — still ACTIVE — is a mismatch (after the later re-reads), never verified. */
    public function test_a_change_the_platform_does_not_show_is_a_mismatch_and_counts_against_trust(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedProposalId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);

        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE']);
        (new VerifyExecutedProposalJob($id, VerifyExecutedProposalJob::MAX_ATTEMPTS))->handle(app(ExecutionVerifier::class), app(TenantContext::class));

        $this->assertSame(0, ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'verified')->count());
        $log = ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'mismatch')->sole();
        $this->assertSame('active', $log->api_response['observed']['status']);
        $this->assertSame(1, ActionLog::withoutGlobalScopes()->where('phase', 'mismatch')->count());
        $this->assertSame(1, app(TrustLadder::class)->measure($this->project, 'pause')['failed_recent']);
    }

    /** An ad-set budget is verified against the amount asked, in the account's own unit (Meta answers in cents). */
    public function test_a_budget_change_is_verified_against_the_amount_asked(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedProposalId(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_daily_budget', 'payload' => ['daily_budget' => 55]]);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE', 'daily_budget' => '5500']);
        $this->runVerification($id);

        $this->assertSame(1, ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'verified')->count());
    }

    /**
     * READBACK-META-012 — Graph answers ONE error for the whole read when it dislikes one field; the change used to be recorded
     * «unverifiable» for that. It is asked again for the fields every node has, and a pause then verifies.
     */
    public function test_a_meta_read_that_graph_refuses_is_asked_again_with_fewer_fields(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedProposalId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);

        Http::swap(new Factory);
        Http::fake(['graph.facebook.com/*' => Http::sequence()
            ->push(['error' => ['message' => '(#100) Tried accessing nonexisting field (stop_time)', 'code' => 100]], 400)
            ->push(['id' => '120001', 'status' => 'PAUSED'])]);
        $this->runVerification($id);

        $this->assertSame(1, ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'verified')->count());
        Http::assertSentCount(2);
    }

    /** READBACK-META-012 — when even the smaller read is refused the change stays unreadable, never verified. */
    public function test_a_meta_read_refused_twice_is_never_taken_as_verified(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedProposalId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);

        Http::swap(new Factory);
        Http::fake(['graph.facebook.com/*' => Http::response(['error' => ['message' => '(#10) Application does not have permission', 'code' => 10]], 400)]);
        (new VerifyExecutedProposalJob($id, VerifyExecutedProposalJob::MAX_ATTEMPTS))->handle(app(ExecutionVerifier::class), app(TenantContext::class));

        $this->assertSame(0, ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'verified')->count());
        $this->assertSame(1, ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'unverifiable')->count());
    }

    /** Before the last attempt, a platform that still shows the old state is asked again later, not condemned. */
    public function test_a_first_disagreement_is_retried_later_not_recorded(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedProposalId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);
        Queue::assertPushed(VerifyExecutedProposalJob::class, 1);

        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE']);
        $this->runVerification($id);

        $this->assertSame(0, ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->whereIn('phase', ['verified', 'mismatch', 'unverifiable'])->count());
        Queue::assertPushed(VerifyExecutedProposalJob::class, 2);
    }

    /** AGENTS-VERIFY-001 — Snapchat is read back from the entity's own address, and a still-ACTIVE ad is a mismatch. */
    public function test_a_snapchat_pause_is_read_back_from_the_ad_itself(): void
    {
        config()->set('agents.execute_providers', ['meta', 'google', 'snapchat']);
        foreach (PlatformCredentials::for('snapchat')->requires() as $key) {
            config()->set("ad_platforms.platforms.snapchat.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'snapchat', tokens: new OAuthTokens('AT-snap', 'RT', Carbon::now()->addDay()), connectionName: 'snap '.uniqid());
        $account = ExternalAccount::create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'snapchat', 'account_type' => 'ad_account',
            'external_id' => 'snap-acc', 'name' => 'Snap account', 'status' => 'active', 'currency' => 'SAR',
        ]);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id, 'provider' => 'snapchat', 'purpose' => 'ads', 'is_active' => true]);
        $campaign = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'unified_campaign_id' => $this->campaign->unified_campaign_id, 'external_account_id' => $account->id,
            'provider' => 'snapchat', 'external_id' => 'snap-c1', 'name' => 'Snap campaign', 'status' => 'active', 'currency' => 'SAR',
        ]);
        $squad = ExternalAdSet::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_campaign_id' => $campaign->id, 'unified_campaign_id' => $campaign->unified_campaign_id,
            'provider' => 'snapchat', 'external_id' => 'snap-sq1', 'name' => 'Squad', 'status' => 'active', 'currency' => 'SAR',
        ]);
        ExternalAd::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_ad_set_id' => $squad->id, 'external_campaign_id' => $campaign->id,
            'unified_campaign_id' => $campaign->unified_campaign_id, 'provider' => 'snapchat', 'external_id' => 'snap-ad1', 'name' => 'Snap ad', 'status' => 'active',
        ]);
        $snap = fn (string $status) => ['request_status' => 'SUCCESS', 'ads' => [['sub_request_status' => 'SUCCESS', 'ad' => ['id' => 'snap-ad1', 'ad_squad_id' => 'snap-sq1', 'name' => 'Snap ad', 'status' => $status, 'type' => 'SNAP_AD', 'creative_id' => 'cr1']]]];
        Http::fake(['adsapi.snapchat.com/*' => Http::response($snap('ACTIVE'))]);

        $row = app(ProposalService::class)->propose($this->project, 'campaign', null, [
            'provider' => 'snapchat', 'external_account_id' => (string) $account->id, 'reason' => 'No orders in 7 days',
            'target_type' => 'ad', 'target_external_id' => 'snap-ad1', 'action' => 'pause',
        ]);
        $this->actingAs($this->approver)->postJson("/api/v1/projects/{$this->project->id}/agent-proposals/{$row->getKey()}/approve")->assertOk();
        $id = (string) $row->getKey();

        Http::swap(new Factory);
        Http::fake(['adsapi.snapchat.com/*' => Http::response($snap('PAUSED'))]);
        $this->runVerification($id);

        Http::assertSent(fn (Request $r) => $r->method() === 'GET' && str_ends_with($r->url(), '/v1/ads/snap-ad1'));
        $this->assertSame(1, ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'verified')->count());
    }

    /** @return array{0: ExternalAccount, 1: ExternalCampaign} a bound ad account and one active campaign on it, for a provider the executor can write */
    private function boundPlatformCampaign(string $provider, string $accountExternalId, string $campaignExternalId): array
    {
        config()->set('agents.execute_providers', ['meta', 'google', 'snapchat', 'tiktok']);
        foreach (PlatformCredentials::for($provider)->requires() as $key) {
            config()->set("ad_platforms.platforms.{$provider}.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: $provider, tokens: new OAuthTokens("AT-{$provider}", 'RT', Carbon::now()->addDay()), connectionName: $provider.' '.uniqid());
        $account = ExternalAccount::create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => $provider, 'account_type' => 'ad_account',
            'external_id' => $accountExternalId, 'name' => ucfirst($provider).' account', 'status' => 'active', 'currency' => 'USD',
        ]);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id, 'provider' => $provider, 'purpose' => 'ads', 'is_active' => true]);
        $campaign = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'unified_campaign_id' => $this->campaign->unified_campaign_id, 'external_account_id' => $account->id,
            'provider' => $provider, 'external_id' => $campaignExternalId, 'name' => ucfirst($provider).' campaign', 'status' => 'active', 'currency' => 'USD',
        ]);

        return [$account, $campaign];
    }

    private function approveCampaignPause(string $provider, ExternalAccount $account, string $campaignExternalId): string
    {
        $row = app(ProposalService::class)->propose($this->project, 'campaign', null, [
            'provider' => $provider, 'external_account_id' => (string) $account->id, 'reason' => 'No orders in 7 days',
            'target_type' => 'campaign', 'target_external_id' => $campaignExternalId, 'action' => 'pause',
        ]);
        $this->actingAs($this->approver)->postJson("/api/v1/projects/{$this->project->id}/agent-proposals/{$row->getKey()}/approve")->assertOk();

        return (string) $row->getKey();
    }

    /** AGENTS-VERIFY-001 — TikTok is read back from its own `campaign/get/`; ENABLE/DISABLE are read as active/paused. */
    public function test_a_tiktok_pause_is_read_back_and_a_still_enabled_campaign_is_a_mismatch(): void
    {
        [$account] = $this->boundPlatformCampaign('tiktok', '7000000000001', 'tt-c1');
        Http::fake(['business-api.tiktok.com/*' => Http::response(['code' => 0, 'message' => 'OK', 'data' => []])]);
        $id = $this->approveCampaignPause('tiktok', $account, 'tt-c1');
        $this->assertSame('executed', ActionProposal::withoutGlobalScopes()->findOrFail($id)->status);

        $tiktok = fn (string $operation) => ['code' => 0, 'message' => 'OK', 'data' => ['list' => [['campaign_id' => 'tt-c1', 'operation_status' => $operation, 'budget' => 50, 'budget_mode' => 'BUDGET_MODE_DAY']]]];
        Http::swap(new Factory);
        Http::fake(['business-api.tiktok.com/*' => Http::response($tiktok('DISABLE'))]);
        $this->runVerification($id);

        Http::assertSent(fn (Request $r) => $r->method() === 'GET' && str_contains($r->url(), 'campaign/get/') && str_contains(urldecode($r->url()), 'tt-c1'));
        $log = ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'verified')->sole();
        $this->assertSame('paused', $log->api_response['observed']['status']);
        $this->assertSame(50.0, (float) $log->api_response['observed']['daily_budget']);

        // The same proposal read again after TikTok shows ENABLE: not verified.
        Http::swap(new Factory);
        Http::fake(['business-api.tiktok.com/*' => Http::response($tiktok('ENABLE'))]);
        $check = app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id));
        $this->assertSame(ExecutionVerifier::MISMATCH, $check['result']);
    }

    /** AGENTS-VERIFY-001 — Google Ads is read back with a GAQL query on the campaign; PAUSED reads as paused. */
    public function test_a_google_pause_is_read_back_with_a_gaql_query(): void
    {
        [$account] = $this->boundPlatformCampaign('google', '1234567890', '555001');
        Http::fake(['googleads.googleapis.com/*' => Http::response(['results' => [['resourceName' => 'customers/1234567890/campaigns/555001']]])]);
        $id = $this->approveCampaignPause('google', $account, '555001');
        $this->assertSame('executed', ActionProposal::withoutGlobalScopes()->findOrFail($id)->status);

        $google = fn (string $status) => ['results' => [['campaign' => ['status' => $status], 'campaignBudget' => ['amountMicros' => '75000000']]]];
        Http::swap(new Factory);
        Http::fake(['googleads.googleapis.com/*' => Http::response($google('PAUSED'))]);
        $this->runVerification($id);

        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/customers/1234567890/googleAds:search') && str_contains((string) $r['query'], 'campaign.id = 555001'));
        $log = ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'verified')->sole();
        $this->assertSame('paused', $log->api_response['observed']['status']);
        $this->assertSame(75.0, (float) $log->api_response['observed']['daily_budget']);

        Http::swap(new Factory);
        Http::fake(['googleads.googleapis.com/*' => Http::response($google('ENABLED'))]);
        $check = app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id));
        $this->assertSame(ExecutionVerifier::MISMATCH, $check['result']);
    }

    /** AGENTS-VERIFY-001 — a final mismatch reaches the workspace owners once, and a verified change says nothing. */
    public function test_a_final_mismatch_notifies_the_workspace_owners_once_and_a_verified_change_does_not(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedProposalId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);
        $owner = $this->member('owner-notice@example.test', Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Owner', 'slug' => 'tenant-owner']));

        $this->metaNowShows(['id' => '120001', 'status' => 'PAUSED', 'effective_status' => 'PAUSED']);
        $this->runVerification($id);
        $this->assertSame(0, AppNotification::withoutGlobalScopes()->where('type', 'agents.mismatch')->count());

        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE', 'effective_status' => 'ACTIVE']);
        (new VerifyExecutedProposalJob($id, VerifyExecutedProposalJob::MAX_ATTEMPTS))->handle(app(ExecutionVerifier::class), app(TenantContext::class));
        (new VerifyExecutedProposalJob($id, VerifyExecutedProposalJob::MAX_ATTEMPTS))->handle(app(ExecutionVerifier::class), app(TenantContext::class));

        $rows = AppNotification::withoutGlobalScopes()->where('type', 'agents.mismatch')->where('user_id', $owner->id)->get();
        $this->assertCount(1, $rows);
        $this->assertSame($id, (string) $rows->first()->entity_id);
    }

    /** The approver's list and the MCP list both say what the platform showed afterwards. */
    public function test_the_proposal_list_carries_the_verification_result(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedProposalId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'pause']);
        $this->metaNowShows(['id' => '120001', 'status' => 'PAUSED', 'effective_status' => 'PAUSED']);
        $this->runVerification($id);

        $row = collect($this->actingAs($this->approver)->getJson("/api/v1/projects/{$this->project->id}/agent-proposals?status=executed")->assertOk()->json('data.proposals'))->firstWhere('id', $id);
        $this->assertSame('verified', $row['verification']);
    }
}
