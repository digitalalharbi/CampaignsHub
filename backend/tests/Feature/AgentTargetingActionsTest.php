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
final class AgentTargetingActionsTest extends TestCase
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

    public function test_an_approved_targeting_change_reads_back_the_countries_before_it_is_called_verified(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['targeting' => ['interests' => [['id' => '1']]], 'success' => true])]);
        $id = $this->executedId(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_targeting', 'payload' => ['countries' => ['sa', 'ae'], 'age_min' => 21, 'age_max' => 45]]);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE', 'targeting' => ['geo_locations' => ['countries' => ['AE', 'SA']], 'age_min' => 21, 'age_max' => 45]]);
        $this->assertSame(ExecutionVerifier::VERIFIED, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE', 'targeting' => ['geo_locations' => ['countries' => ['SA']], 'age_min' => 21, 'age_max' => 45]]);
        $this->assertSame(ExecutionVerifier::MISMATCH, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE']);
        $this->assertSame(ExecutionVerifier::UNVERIFIABLE, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);
    }

    public function test_custom_placements_and_an_automatic_reset_are_read_back(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['targeting' => [], 'success' => true])]);
        $id = $this->executedId(['target_type' => 'ad_set', 'target_external_id' => '230001', 'action' => 'set_placements', 'payload' => ['mode' => 'custom', 'platforms' => ['facebook', 'instagram']]]);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE', 'targeting' => ['publisher_platforms' => ['instagram', 'facebook']]]);
        $this->assertSame(ExecutionVerifier::VERIFIED, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);

        $this->metaNowShows(['id' => '230001', 'status' => 'ACTIVE', 'targeting' => []]);
        $this->assertSame(ExecutionVerifier::MISMATCH, app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id))['result']);
    }

    public function test_meta_read_back_asks_only_for_fields_the_level_has(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);
        $id = $this->executedId(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'rename', 'payload' => ['name' => 'Renamed']]);
        $this->metaNowShows(['id' => '120001', 'status' => 'ACTIVE', 'name' => 'Renamed']);
        app(ExecutionVerifier::class)->check(ActionProposal::withoutGlobalScopes()->findOrFail($id));

        Http::assertSent(fn (Request $r) => $r->method() === 'GET' && str_contains((string) $r['fields'], 'stop_time') && ! str_contains((string) $r['fields'], 'end_time') && ! str_contains((string) $r['fields'], 'targeting'));
    }

    /** @dataProvider badPayloads */
    public function test_a_malformed_payload_is_blocked_before_anything_is_asked_of_a_platform(string $type, string $action, array $payload, string $violation): void
    {
        Http::fake();

        $row = $this->propose(['target_type' => $type, 'target_external_id' => $type === 'ad' ? '340001' : '230001', 'action' => $action, 'payload' => $payload]);

        $this->assertSame('blocked', $row->status);
        $this->assertContains($violation, (array) $row->violations);
        Http::assertNothingSent();
    }

    /** @return array<string, array{0: string, 1: string, 2: array<string, mixed>, 3: string}> */
    public static function badPayloads(): array
    {
        return [
            'no countries' => ['ad_set', 'set_targeting', [], 'countries_invalid'],
            'a country that is not a code' => ['ad_set', 'set_targeting', ['countries' => ['Saudi']], 'countries_invalid'],
            'minimum age above maximum' => ['ad_set', 'set_targeting', ['countries' => ['SA'], 'age_min' => 50, 'age_max' => 30], 'age_invalid'],
            'a minor audience' => ['ad_set', 'set_targeting', ['countries' => ['SA'], 'age_min' => 10], 'age_invalid'],
            'an unknown gender' => ['ad_set', 'set_targeting', ['countries' => ['SA'], 'genders' => 'x'], 'genders_invalid'],
            'targeting on a campaign' => ['campaign', 'set_targeting', ['countries' => ['SA']], 'action_target_not_supported'],
            'custom placements without a list' => ['ad_set', 'set_placements', ['mode' => 'custom'], 'placements_invalid'],
            'an unknown placement mode' => ['ad_set', 'set_placements', ['mode' => 'wild'], 'placements_invalid'],
            'placements on an ad' => ['ad', 'set_placements', ['mode' => 'automatic'], 'action_target_not_supported'],
            'a creative without an id' => ['ad', 'set_creative', [], 'creative_invalid'],
            'a creative on an ad set' => ['ad_set', 'set_creative', ['creative_external_id' => '55'], 'action_target_not_supported'],
        ];
    }

    public function test_none_of_these_can_run_on_its_own_and_each_needs_the_update_permission(): void
    {
        $ladder = app(TrustLadder::class);
        foreach ([
            ['ad_set', '230001', 'set_targeting', ['countries' => ['SA']]],
            ['ad_set', '230001', 'set_placements', ['mode' => 'automatic']],
            ['ad', '340001', 'set_creative', ['creative_external_id' => '55']],
        ] as [$type, $target, $action, $payload]) {
            $row = $this->propose(['target_type' => $type, 'target_external_id' => $target, 'action' => $action, 'payload' => $payload]);
            $this->assertSame('pending', $row->status, json_encode($row->violations));
            $this->assertNull($ladder->classOf($row), "{$action} must always wait for a person");
            $this->assertSame('campaigns.update', ProposalAction::from($action)->permission());
        }
    }
}
