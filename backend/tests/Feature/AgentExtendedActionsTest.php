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
use App\Domains\Agents\Support\ProposalAction;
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
final class AgentExtendedActionsTest extends TestCase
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

    public function test_an_approved_rename_reaches_meta_once_and_the_mirror_follows(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);

        $id = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'rename', 'payload' => ['name' => '8Dec 2026 ــ Spring ــ Sales']]);

        $this->assertSame('executed', ActionProposal::withoutGlobalScopes()->findOrFail($id)->status);
        Http::assertSentCount(1);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/120001') && $r['name'] === '8Dec 2026 ــ Spring ــ Sales');
        $this->assertSame('8Dec 2026 ــ Spring ــ Sales', $this->campaign->fresh()->name);
    }

    public function test_a_rename_is_verified_only_when_the_platform_shows_the_new_name(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'rename', 'payload' => ['name' => 'Renamed']]);

        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE', 'name' => 'Spring']);
        $this->verify($id);
        $this->assertSame(0, ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'verified')->count());
        $this->assertSame(1, ActionLog::withoutGlobalScopes()->where('proposal_id', $id)->where('phase', 'mismatch')->count());

        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE', 'name' => 'Renamed']);
        $check = app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id));
        $this->assertSame(ExecutionVerifier::VERIFIED, $check['result']);
    }

    public function test_a_platform_that_does_not_answer_the_field_is_unverifiable_never_verified(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedId(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_bid_strategy', 'payload' => ['strategy' => 'LOWEST_COST_WITHOUT_CAP']]);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE']);
        $check = app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id));

        $this->assertSame(ExecutionVerifier::UNVERIFIABLE, $check['result']);
    }

    public function test_an_approved_bid_strategy_is_sent_and_verified_by_reading_it_back(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedId(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_bid_strategy', 'payload' => ['strategy' => 'COST_CAP', 'bid_amount' => 12.5]]);

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/230001') && $r['bid_strategy'] === 'COST_CAP' && $r['bid_amount'] === 1250);
        $this->assertSame('COST_CAP', $this->adSet->fresh()->bid_strategy);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE', 'bid_strategy' => 'COST_CAP']);
        $this->assertSame(ExecutionVerifier::VERIFIED, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE', 'bid_strategy' => 'LOWEST_COST_WITHOUT_CAP']);
        $this->assertSame(ExecutionVerifier::MISMATCH, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);
    }

    public function test_an_approved_schedule_is_sent_and_verified_against_the_dates_asked(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $end = Carbon::now()->addDays(10)->startOfHour();
        $id = $this->executedId(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_schedule', 'payload' => ['ends_at' => $end->toIso8601String()]]);

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/230001') && isset($r['end_time']) && Carbon::parse($r['end_time'])->equalTo($end));

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE', 'end_time' => $end->copy()->utc()->format('Y-m-d\TH:i:sO')]);
        $this->assertSame(ExecutionVerifier::VERIFIED, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE', 'end_time' => $end->copy()->addDay()->toIso8601String()]);
        $this->assertSame(ExecutionVerifier::MISMATCH, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);
    }

    /** @dataProvider badPayloads */
    public function test_a_malformed_payload_is_blocked_before_anything_is_asked_of_a_platform(string $action, array $payload, string $violation): void
    {
        Http::fake();

        $row = $this->propose(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => $action, 'payload' => $payload]);

        $this->assertSame('blocked', $row->status);
        $this->assertContains($violation, (array) $row->violations);
        Http::assertNothingSent();
    }

    /** @return array<string, array{0: string, 1: array<string, mixed>, 2: string}> */
    public static function badPayloads(): array
    {
        return [
            'rename without a name' => ['rename', [], 'name_invalid'],
            'rename to blanks' => ['rename', ['name' => '   '], 'name_invalid'],
            'bid strategy without one' => ['set_bid_strategy', [], 'strategy_invalid'],
            'bid amount that is not a number' => ['set_bid_strategy', ['strategy' => 'COST_CAP', 'bid_amount' => 'free'], 'bid_amount_invalid'],
            'bid amount of zero' => ['set_bid_strategy', ['strategy' => 'COST_CAP', 'bid_amount' => 0], 'bid_amount_invalid'],
            'schedule with no date' => ['set_schedule', [], 'schedule_invalid'],
            'schedule ending before it starts' => ['set_schedule', ['starts_at' => '2030-02-01T00:00:00Z', 'ends_at' => '2030-01-01T00:00:00Z'], 'schedule_invalid'],
            'schedule ending in the past' => ['set_schedule', ['ends_at' => '2001-01-01T00:00:00Z'], 'schedule_invalid'],
        ];
    }

    public function test_an_ad_cannot_be_given_a_bid_strategy_or_a_schedule(): void
    {
        Http::fake();

        $bid = $this->propose(['target_type' => 'ad', 'target_external_id' => '999', 'action' => 'set_bid_strategy', 'payload' => ['strategy' => 'COST_CAP']]);
        $schedule = $this->propose(['target_type' => 'ad', 'target_external_id' => '999', 'action' => 'set_schedule', 'payload' => ['ends_at' => Carbon::now()->addDay()->toIso8601String()]]);

        $this->assertSame('blocked', $bid->status);
        $this->assertContains('action_target_not_supported', (array) $bid->violations);
        $this->assertSame('blocked', $schedule->status);
        Http::assertNothingSent();
    }

    public function test_deciding_a_rename_needs_the_update_permission_not_only_a_membership(): void
    {
        Http::fake();
        $row = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'rename', 'payload' => ['name' => 'X']]);

        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Viewer', 'slug' => 'viewer-x']);
        $role->givePermissionTo('campaigns.view');
        $viewer = $this->member('v@w.test', $role);

        $this->approve($row, $viewer)->assertForbidden();
        Http::assertNothingSent();
        $this->assertSame('pending', $row->fresh()->status);
    }

    public function test_none_of_the_new_actions_can_ever_run_on_its_own(): void
    {
        $ladder = app(TrustLadder::class);

        foreach ([
            ['rename', ['name' => 'X'], 'campaign', '120001'],
            ['set_bid_strategy', ['strategy' => 'COST_CAP'], 'ad_set', '230001'],
            ['set_schedule', ['ends_at' => Carbon::now()->addDay()->toIso8601String()], 'ad_set', '230001'],
        ] as [$action, $payload, $type, $id]) {
            $row = $this->propose(['target_type' => $type, 'target_external_id' => $id, 'action' => $action, 'payload' => $payload]);
            $this->assertSame('pending', $row->status, json_encode($row->violations));
            $this->assertNull($ladder->classOf($row), "{$action} must always wait for a person");
        }
    }

    public function test_an_action_outside_the_vocabulary_is_still_refused(): void
    {
        $row = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'delete']);

        $this->assertSame('blocked', $row->status);
        $this->assertSame(['action_not_allowed'], $row->violations);
    }

    // MCP-LIFETIME-008 — set_lifetime_budget rides the same road as set_daily_budget.
    public function test_the_action_exists_needs_the_budget_permission_and_is_never_a_decrease_class(): void
    {
        $this->assertSame(ProposalAction::SetLifetimeBudget, ProposalAction::from('set_lifetime_budget'));
        $this->assertSame(ProposalAction::SetDailyBudget->permission(), ProposalAction::SetLifetimeBudget->permission());
        $this->assertFalse(ProposalAction::SetLifetimeBudget->lowersSpend());
    }

    public function test_a_lifetime_cap_must_be_a_positive_number(): void
    {
        $this->campaign->forceFill(['lifetime_budget' => 1000])->save();

        foreach ([0, -5, 'abc', null] as $bad) {
            $row = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_lifetime_budget', 'payload' => ['lifetime_budget' => $bad]]);
            $this->assertSame(ActionProposal::BLOCKED, $row->status);
            $this->assertContains('budget_invalid', $row->violations);
        }
    }

    public function test_a_raise_against_an_unknown_cap_is_refused_and_a_lowering_is_judged_against_a_known_one(): void
    {
        $unknown = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_lifetime_budget', 'payload' => ['lifetime_budget' => 500]]);
        $this->assertContains('current_budget_unknown', $unknown->violations);

        $this->campaign->forceFill(['lifetime_budget' => 1000])->save();
        $lower = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_lifetime_budget', 'payload' => ['lifetime_budget' => 800]]);
        $this->assertSame('pending', $lower->status, json_encode($lower->violations));
    }

    public function test_an_ad_cannot_carry_a_lifetime_cap(): void
    {
        $row = $this->propose(['target_type' => 'ad', 'target_external_id' => '999', 'action' => 'set_lifetime_budget', 'payload' => ['lifetime_budget' => 500]]);
        $this->assertSame(ActionProposal::BLOCKED, $row->status);
    }

    /**
     * SPEND-CAP-STATE-001 — «no cap» is not «cap unreadable»: a campaign read from the platform that holds no lifetime cap takes a FIRST
     * cap (it only restricts); one never read stays unknown.
     */
    public function test_a_first_cap_on_a_campaign_the_platform_has_no_cap_for_is_not_unknown(): void
    {
        $this->campaign->forceFill(['last_synced_at' => now()])->save();

        $first = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_lifetime_budget', 'payload' => ['lifetime_budget' => 500]]);

        $this->assertNotContains('current_budget_unknown', (array) $first->violations);
        $this->assertSame('pending', $first->status, json_encode($first->violations));
    }

    /**
     * SPEND-LIMIT-META-001 — Meta's campaign spending limit is its own field: it is sent as `spend_cap` (never as the lifetime budget),
     * read back from the platform, and verified only when the platform shows the figure asked.
     */
    public function test_a_meta_campaign_spending_limit_is_sent_as_spend_cap_and_read_back(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_spend_limit', 'payload' => ['spend_limit' => 5000]]);

        Http::assertSent(fn ($request) => $request->method() === 'POST'
            && str_contains($request->url(), '120001')
            && (string) ($request['spend_cap'] ?? '') === '500000'
            && ! isset($request['lifetime_budget']));

        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE', 'spend_cap' => '100000']);
        $this->assertSame(ExecutionVerifier::MISMATCH, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);

        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE', 'spend_cap' => '500000']);
        $this->assertSame(ExecutionVerifier::VERIFIED, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);

        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE']);
        $this->assertSame(ExecutionVerifier::UNVERIFIABLE, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);
    }

    public function test_a_spending_limit_is_refused_on_an_ad_set_and_on_a_malformed_amount(): void
    {
        $adSet = $this->propose(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_spend_limit', 'payload' => ['spend_limit' => 100]]);
        $this->assertContains('budget_target_not_supported', (array) $adSet->violations);

        $bad = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_spend_limit', 'payload' => ['spend_limit' => -3]]);
        $this->assertContains('budget_invalid', (array) $bad->violations);
    }

    public function test_a_meta_lifetime_budget_is_now_read_back_from_the_platform(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $this->campaign->forceFill(['last_synced_at' => now()])->save();
        $id = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_lifetime_budget', 'payload' => ['lifetime_budget' => 800]]);

        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE', 'daily_budget' => '10000', 'lifetime_budget' => '80000']);

        $this->assertSame(ExecutionVerifier::VERIFIED, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);
    }
}
