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
use App\Domains\Campaigns\Management\Eligibility\DeliveryEligibility;
use App\Domains\Metrics\Models\DailyMetric;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * DELIVERY-ELIGIBILITY-001 — «Active» is a status, not a promise to show. One answer says whether a campaign can deliver and WHICH
 * of its schedule, lifetime budget, spending limit, ad sets or ads says no; the gateway refuses a resume or a raise into a dead end.
 */
final class DeliveryEligibilityTest extends TestCase
{    use RefreshDatabase;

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

    private function fresh(array $attrs): void
    {
        $this->campaign->forceFill($attrs + ['last_synced_at' => now()])->save();
    }

    private function spend(float $amount, string $date): void
    {
        DailyMetric::create([
            'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id,
            'external_account_id' => $this->campaign->external_account_id, 'external_campaign_id' => $this->campaign->id,
            'provider' => 'meta', 'metric_key' => 'spend', 'metric_date' => $date, 'value' => $amount, 'original_amount' => $amount,
        ]);
    }

    private function answer(): array
    {
        return app(DeliveryEligibility::class)->forCampaign((string) $this->campaign->id) ?? [];
    }

    private function codes(array $items): array
    {
        return array_column($items, 'code');
    }

    private function propose(array $body): ActionProposal
    {
        return app(ProposalService::class)->propose($this->project, 'campaign', null, $body + [
            'provider' => 'meta', 'external_account_id' => (string) $this->campaign->external_account_id, 'reason' => 'Resume after top-up',
        ]);
    }

    private function member(string $email, Role $role): User
    {
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123']);
        $this->grantMembership($user, $this->tenant);
        $user->assignRole($role);

        return $user;
    }

    public function test_an_active_campaign_inside_its_schedule_and_caps_can_deliver(): void
    {
        $this->fresh(['starts_at' => now()->subDays(3), 'ends_at' => now()->addDays(3), 'lifetime_budget' => 1000]);
        $this->spend(100, now()->subDay()->toDateString());

        $a = $this->answer();

        $this->assertSame('yes', $a['deliverable']);
        $this->assertSame([], $a['blockers']);
        $this->assertSame(900.0, $a['limits']['lifetime_budget']['remaining']);
    }

    public function test_a_passed_end_date_stops_delivery_although_the_status_reads_active(): void
    {
        $this->fresh(['starts_at' => now()->subDays(10), 'ends_at' => now()->subHour()]);

        $a = $this->answer();

        $this->assertTrue($a['status_active']);
        $this->assertSame('no', $a['deliverable']);
        $this->assertContains('schedule_ended', $this->codes($a['blockers']));
        $this->assertSame('Asia/Riyadh', $a['evidence']['timezone']);
    }

    public function test_the_end_date_is_judged_as_an_instant_and_shown_in_the_accounts_timezone(): void
    {
        $this->campaign->externalAccount?->forceFill(['timezone' => 'Asia/Riyadh'])->save();
        Carbon::setTestNow('2026-12-13 10:00:00 UTC');
        $this->fresh(['ends_at' => '2026-12-13 20:30:00']);

        $a = $this->answer();

        $this->assertSame('yes', $a['deliverable']);
        $this->assertSame('2026-12-13 23:30', $a['limits']['schedule']['ends_at_local']);
        $this->assertContains('schedule_ends_today', $this->codes($a['warnings']));

        Carbon::setTestNow('2026-12-13 20:31:00 UTC');
        $this->assertSame('no', $this->answer()['deliverable']);
        Carbon::setTestNow();
    }

    public function test_a_future_start_date_is_not_delivering_yet(): void
    {
        $this->fresh(['starts_at' => now()->addDays(2)]);

        $this->assertContains('not_started', $this->codes($this->answer()['blockers']));
    }

    public function test_an_exhausted_lifetime_budget_blocks_delivery_from_stored_spend(): void
    {
        $this->fresh(['lifetime_budget' => 500, 'starts_at' => now()->subDays(5)]);
        $this->spend(300, now()->subDays(3)->toDateString());
        $this->spend(200, now()->subDays(2)->toDateString());

        $a = $this->answer();

        $this->assertSame('no', $a['deliverable']);
        $this->assertContains('lifetime_budget_exhausted', $this->codes($a['blockers']));
        $this->assertSame(0.0, $a['limits']['lifetime_budget']['remaining']);
    }

    public function test_the_platforms_own_remaining_budget_wins_over_our_arithmetic(): void
    {
        $this->fresh(['lifetime_budget' => 500, 'raw' => ['budget_remaining' => '0']]);

        $a = $this->answer();

        $this->assertContains('lifetime_budget_exhausted', $this->codes($a['blockers']));
        $this->assertSame('platform', $a['limits']['lifetime_budget']['source']);
    }

    public function test_the_spending_limit_is_judged_on_its_own_beside_the_budgets(): void
    {
        // spend_cap arrives in minor units: 400.00; the daily budget is plentiful and there is no lifetime budget at all.
        $this->fresh(['raw' => ['spend_cap' => '40000'], 'daily_budget' => 100]);
        $this->spend(250, now()->subDays(3)->toDateString());
        $this->spend(160, now()->subDays(2)->toDateString());

        $a = $this->answer();

        $this->assertContains('spend_limit_exhausted', $this->codes($a['blockers']));
        $this->assertNull($a['limits']['lifetime_budget']);
        $this->assertSame(0.0, $a['limits']['spend_limit']['remaining']);
    }

    public function test_conflicting_caps_report_the_tightest_and_warn_about_the_daily_amount(): void
    {
        $this->fresh(['daily_budget' => 100, 'lifetime_budget' => 1000, 'raw' => ['spend_cap' => '30000']]);
        $this->spend(900, now()->subDays(2)->toDateString());

        $a = $this->answer();

        $this->assertSame('spend_limit_exhausted', $this->codes($a['blockers'])[0]);
        $this->assertContains('daily_exceeds_lifetime_remaining', $this->codes($a['warnings']));
        $this->assertSame(0.0, $a['room']['remaining']);
    }

    public function test_a_platform_verdict_other_than_delivering_is_named(): void
    {
        $this->fresh(['raw' => ['effective_status' => 'DISAPPROVED']]);

        $this->assertContains('platform_disapproved', $this->codes($this->answer()['blockers']));
    }

    public function test_a_campaign_whose_only_ad_set_has_ended_has_nothing_deliverable(): void
    {
        $this->fresh([]);
        $this->adSet->forceFill(['ends_at' => now()->subDay()])->save();

        $a = $this->answer();

        $this->assertContains('no_deliverable_ad_set', $this->codes($a['blockers']));
    }

    public function test_a_stale_mirror_is_stated_and_a_never_synced_campaign_is_unknown(): void
    {
        $this->fresh(['last_synced_at' => now()->subDays(3)]);
        $this->assertTrue($this->answer()['evidence']['stale']);
        $this->assertContains('stale_state', $this->codes($this->answer()['warnings']));

        $this->campaign->forceFill(['last_synced_at' => null])->save();
        $this->assertSame('unknown', $this->answer()['deliverable']);
    }

    public function test_a_resume_into_a_passed_end_date_is_refused_with_its_reason(): void
    {
        $this->fresh(['status' => 'paused', 'ends_at' => now()->subDay()]);

        $row = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'resume']);

        $this->assertSame(ActionProposal::BLOCKED, $row->status);
        $this->assertContains('resume_blocked_by_schedule_ended', (array) $row->violations);
    }

    public function test_a_daily_raise_into_an_exhausted_lifetime_budget_is_refused(): void
    {
        $this->fresh(['lifetime_budget' => 100, 'raw' => ['budget_remaining' => '0']]);

        $row = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_daily_budget', 'payload' => ['daily_budget' => 110]]);

        $this->assertContains('raise_blocked_by_lifetime_budget_exhausted', (array) $row->violations);
    }

    public function test_a_resume_is_not_refused_on_evidence_that_is_stale(): void
    {
        $this->fresh(['status' => 'paused', 'ends_at' => now()->subDay(), 'last_synced_at' => now()->subDays(5)]);

        $row = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'resume']);

        $this->assertNotContains('resume_blocked_by_schedule_ended', (array) $row->violations);
    }

    public function test_a_spend_limit_named_by_the_platforms_own_field_or_written_with_separators_is_still_an_amount(): void
    {
        $this->fresh([]);

        foreach (['spend_cap' => '1,000', 'spend_limit' => '٥٠٠ SAR'] as $key => $value) {
            $row = $this->propose(['target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_spend_limit', 'payload' => [$key => $value]]);

            $this->assertNotContains('budget_invalid', (array) $row->violations, $key);
            $this->assertGreaterThan(0, (float) $row->payload['spend_limit']);
        }
    }

    public function test_a_tiktok_style_enabled_ad_counts_as_live(): void
    {
        $this->fresh([]);
        \App\Domains\Campaigns\Models\ExternalAd::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_campaign_id' => $this->campaign->id,
            'external_ad_set_id' => $this->adSet->id, 'provider' => 'meta', 'external_id' => 'ad-1', 'name' => 'Ad', 'status' => 'enable',
        ]);

        $this->assertNotContains('no_active_ad', $this->codes($this->answer()['blockers']));

        \App\Domains\Campaigns\Models\ExternalAd::withoutGlobalScopes()->where('external_id', 'ad-1')->update(['status' => 'disable']);
        $this->assertContains('no_active_ad', $this->codes($this->answer()['blockers']));
    }
}
