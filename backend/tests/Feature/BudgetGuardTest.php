<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Services\BudgetGuard;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Agents\Support\ProposalRules;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingSpendRefresher;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Ramsey\Uuid\Uuid;
use Tests\TestCase;

/**
 * BUDGET-GUARD-001 — a raise is held to what the approved budget can still carry: after the safety reserve, what the campaigns are
 * already set to spend, and the spend the books have not recorded yet. A stopped campaign is not restarted into an empty budget.
 */
final class BudgetGuardTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $finance;

    private Project $project;

    private ExternalCampaign $campaign;

    private ExternalAccount $account;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-12-13 10:00', 'Asia/Riyadh'));
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency', 'onboarding_step' => 'done', 'onboarding_completed_at' => now()]);
        app(TenantContext::class)->setTenantId((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'R', 'slug' => 'r-'.uniqid()]);
        $role->givePermissionTo(...Permission::query()->pluck('key')->all());
        $this->finance = User::create(['name' => 'F', 'email' => 'f-'.uniqid().'@a.test', 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        $this->grantMembership($this->finance, $this->tenant);
        $this->finance->assignRole($role);
        $this->holdingTenant((string) $this->tenant->id);

        $ws = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
        $unified = UnifiedCampaign::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'Launch', 'objective' => 'sales', 'status' => 'active']);

        foreach (PlatformCredentials::for('meta')->requires() as $key) {
            config()->set("ad_platforms.platforms.meta.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'meta', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: 'meta '.uniqid());
        $this->account = ExternalAccount::create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account',
            'external_id' => 'act_1', 'name' => 'Meta', 'status' => 'active', 'currency' => 'SAR',
        ]);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id, 'provider' => 'meta', 'purpose' => 'ads', 'is_active' => true]);
        $this->campaign = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'unified_campaign_id' => $unified->id, 'external_account_id' => $this->account->id,
            'provider' => 'meta', 'external_id' => '120001', 'name' => 'Spring', 'status' => 'active', 'currency' => 'SAR', 'daily_budget' => 100, 'last_synced_at' => now(),
        ]);
    }

    private function fund(float $amount): ProjectFunding
    {
        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/payments', [
            'client_workspace_id' => $this->project->client_workspace_id, 'project_id' => $this->project->id, 'amount' => $amount,
            'paid_on' => Carbon::today('Asia/Riyadh')->subDays(5)->toDateString(), 'reference' => 'TRX-1', 'idempotency_key' => (string) Str::uuid(),
        ])->assertSuccessful();

        return ProjectFunding::withoutGlobalScopes()->where('project_id', $this->project->id)->firstOrFail();
    }

    private function spend(ProjectFunding $funding, int $daysAgo, float $amount): void
    {
        DailyMetric::query()->updateOrCreate(
            ['project_id' => $this->project->id, 'external_account_id' => (string) $this->account->id, 'external_campaign_id' => Uuid::uuid5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'c1')->toString(),
                'metric_key' => 'spend', 'metric_date' => Carbon::today('Asia/Riyadh')->subDays($daysAgo)->toDateString(), 'attribution_window' => 'default'],
            ['provider' => 'meta', 'value' => $amount, 'original_amount' => $amount, 'original_currency' => 'SAR', 'project_currency' => 'SAR'],
        );
        app(FundingSpendRefresher::class)->refresh($funding);
    }

    public function test_the_reading_names_the_reserve_what_is_committed_what_is_unrecorded_and_what_is_available(): void
    {
        $this->fund(1000);
        $reading = app(BudgetGuard::class)->reading($this->project);

        $this->assertSame('ok', $reading['state']);
        $this->assertSame(50.0, $reading['safety_reserve']);   // 5% of 1,000
        $this->assertSame(100.0, $reading['committed_daily']);
        $this->assertSame(100.0, $reading['unrecorded']);       // at least the day the books have not closed
        $this->assertSame(750.0, $reading['available']);        // 1,000 − 50 − 100 − 100
    }

    public function test_a_raise_that_fits_is_allowed_and_one_that_does_not_is_held(): void
    {
        $this->fund(1000);
        $guard = app(BudgetGuard::class);

        $this->assertSame([], $guard->violationsForDailyRaise($this->project, 700, 'SAR'));
        $this->assertSame(['above_budget_headroom'], $guard->violationsForDailyRaise($this->project, 800, 'SAR'));
    }

    public function test_the_owners_own_reserve_is_what_is_kept_back(): void
    {
        $this->fund(1000);
        $this->project->forceFill(['meta' => ['agent_limits' => ['safety_reserve_percent' => 20]]])->save();

        $this->assertSame(200.0, app(BudgetGuard::class)->reading($this->project->fresh())['safety_reserve']);
    }

    public function test_a_budget_that_cannot_cover_another_day_is_found_and_blocks_a_resume(): void
    {
        $funding = $this->fund(1000);
        $this->spend($funding, 1, 900);
        $guard = app(BudgetGuard::class);

        $this->assertTrue($guard->cannotCoverAnotherDay($guard->reading($this->project)));
        $this->assertContains('budget_exhausted', app(ProposalService::class)->propose($this->project, 'campaign', null, [
            'provider' => 'meta', 'external_account_id' => (string) $this->account->id, 'target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'resume', 'reason' => 'test',
        ])->violations ?? []);
    }

    /** @param  array<string, mixed>  $attrs */
    private function extraCampaign(string $externalId, array $attrs): ExternalCampaign
    {
        return ExternalCampaign::create(array_merge([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'unified_campaign_id' => $this->campaign->unified_campaign_id,
            'external_account_id' => $this->account->id, 'provider' => 'meta', 'external_id' => $externalId, 'name' => 'C '.$externalId,
            'status' => 'active', 'currency' => 'SAR', 'last_synced_at' => now(),
        ], $attrs));
    }

    // BUDGET-GUARD-002 — INC-1763: ended and not-yet-started campaigns still read «active» and used to hold a day's budget, and be asked to pause.
    public function test_a_campaign_that_has_ended_or_not_started_reserves_nothing_and_is_not_asked_to_pause(): void
    {
        $funding = $this->fund(1000);
        $this->extraCampaign('ended-1', ['daily_budget' => 700, 'starts_at' => Carbon::today('Asia/Riyadh')->subDays(40), 'ends_at' => Carbon::today('Asia/Riyadh')->subDay()]);
        $this->extraCampaign('later-1', ['daily_budget' => 500, 'starts_at' => Carbon::today('Asia/Riyadh')->addDays(10)]);

        $reading = app(BudgetGuard::class)->reading($this->project);
        $this->assertSame(100.0, $reading['committed_daily']);
        $this->assertSame(2, $reading['campaigns_not_delivering']);
        $this->assertSame(750.0, $reading['available']);

        $this->spend($funding, 1, 900);
        $this->artisan('agents:protect-budgets')->assertSuccessful();

        $rows = ActionProposal::withoutGlobalScopes()->where('project_id', $this->project->id)->get();
        $this->assertSame(['120001'], $rows->pluck('target_external_id')->all());
    }

    // BUDGET-GUARD-003 — a campaign with a lifetime cap can never spend past it, so it reserves at most the cap's room, not its daily budget.
    public function test_a_campaign_with_a_lifetime_cap_reserves_at_most_what_the_cap_has_left(): void
    {
        $this->fund(1000);
        $this->extraCampaign('capped-1', ['daily_budget' => 500, 'lifetime_budget' => 150]);

        $reading = app(BudgetGuard::class)->reading($this->project);
        $this->assertSame(250.0, $reading['committed_daily']);   // 100 (uncapped) + min(500, 150)
        $this->assertSame(250.0, $reading['committed']);
    }

    // BUDGET-GUARD-003 — a campaign whose ad account is not active cannot deliver, so it holds no budget and is not asked to pause.
    public function test_a_campaign_that_cannot_deliver_holds_no_budget_and_is_not_asked_to_pause(): void
    {
        $this->fund(1000);
        $this->account->forceFill(['status' => 'disabled'])->save();

        $guard = app(BudgetGuard::class);
        $reading = $guard->reading($this->project);
        $this->assertSame(0.0, $reading['committed_daily']);
        $this->assertSame(1, $reading['campaigns_not_delivering']);
        $this->assertCount(0, $guard->deliveringToday($this->project));
    }

    public function test_a_scheduled_campaign_counts_only_the_days_it_runs_inside_the_budgets_period(): void
    {
        $this->fund(1000);
        ProjectFunding::withoutGlobalScopes()->where('project_id', $this->project->id)->update(['ends_on' => Carbon::today('Asia/Riyadh')->addDays(9)->toDateString()]);
        // 100/day over ten days (today .. +9) = 1,000; 50/day from day +5 to the end = five days = 250.
        $this->extraCampaign('sched-1', ['daily_budget' => 50, 'starts_at' => Carbon::today('Asia/Riyadh')->addDays(5)]);

        $reading = app(BudgetGuard::class)->reading($this->project);
        $this->assertSame(10, $reading['days_counted']);
        $this->assertSame(1250.0, $reading['committed']);
        $this->assertSame(100.0, $reading['committed_daily']);   // the scheduled one does not spend today
    }

    public function test_each_day_is_counted_once(): void
    {
        $funding = $this->fund(1000);
        $guard = app(BudgetGuard::class);

        $this->spend($funding, 1, 100);   // books closed yesterday: today sits in `committed` only
        $reading = $guard->reading($this->project);
        $this->assertSame(0, $reading['unrecorded_days']);
        $this->assertSame(0.0, $reading['unrecorded']);
        $this->assertSame(750.0, $reading['available']);          // 900 − 50 − 100

        $this->spend($funding, 0, 50);    // a row for today is not a late day
        $reading = $guard->reading($this->project);
        $this->assertSame(0, $reading['unrecorded_days']);
        $this->assertSame(700.0, $reading['available']);          // 850 − 50 − 100 = 700
    }

    public function test_a_stale_sync_makes_the_reading_more_careful_never_less(): void
    {
        $funding = $this->fund(1000);
        $this->spend($funding, 3, 100);   // books last closed three days ago: the two days between are late, today is in `committed`

        $reading = app(BudgetGuard::class)->reading($this->project);
        $this->assertSame(2, $reading['unrecorded_days']);
        $this->assertSame(200.0, $reading['unrecorded']);
        $this->assertSame(550.0, $reading['available']);          // 900 − 50 − 100 − 200
    }

    public function test_a_first_protective_cap_is_not_held_for_headroom_while_an_unknown_exposure_still_is(): void
    {
        $funding = $this->fund(1000);
        $this->spend($funding, 1, 900);   // remaining 100: available is below zero
        $guard = app(BudgetGuard::class);
        $this->assertSame('over', $guard->reading($this->project)['state']);

        // The campaign's own daily budget (100) is known: a cap can only lower what it may still spend.
        $this->assertSame([], $guard->violationsForFirstLifetimeCap($this->project, $this->campaign, 5000, 'SAR'));

        // No daily budget known anywhere under it: the exposure cannot be shown to shrink, so the face value is judged as before.
        $open = $this->extraCampaign('open-1', ['daily_budget' => null]);
        $this->assertSame(['above_budget_headroom'], $guard->violationsForFirstLifetimeCap($this->project, $open, 5000, 'SAR'));

        // And a real increase is still held.
        $this->assertSame(['above_budget_headroom'], $guard->violationsForDailyRaise($this->project, 10, 'SAR'));
        $this->assertSame(['above_budget_headroom'], $guard->violationsForLifetimeRaise($this->project, 10, 'SAR'));
    }

    public function test_a_pause_request_is_checked_again_at_approval_and_is_blocked_once_its_reason_is_gone(): void
    {
        $funding = $this->fund(1000);
        $this->spend($funding, 1, 900);
        $this->artisan('agents:protect-budgets')->assertSuccessful();
        $proposal = ActionProposal::withoutGlobalScopes()->where('project_id', $this->project->id)->firstOrFail();
        $rules = app(ProposalRules::class);

        $this->assertNotContains('budget_guard_condition_cleared', $rules->violations($proposal->fresh()));

        // The campaign ended before anyone approved: nothing is left to protect, the request must not run.
        $this->campaign->forceFill(['ends_at' => Carbon::today('Asia/Riyadh')->subDay()])->save();
        $this->assertContains('budget_guard_condition_cleared', $rules->violations($proposal->fresh()));
    }

    public function test_a_project_with_no_approved_amount_is_not_judged(): void
    {
        $this->assertSame('no_ceiling', app(BudgetGuard::class)->reading($this->project)['state']);
        $this->assertSame([], app(BudgetGuard::class)->violationsForDailyRaise($this->project, 99999, 'SAR'));
    }

    public function test_the_protect_command_asks_for_a_pause_once_and_never_for_a_raise(): void
    {
        $funding = $this->fund(1000);
        $this->spend($funding, 1, 900);

        $this->artisan('agents:protect-budgets')->assertSuccessful();
        $this->artisan('agents:protect-budgets')->assertSuccessful();

        $rows = ActionProposal::withoutGlobalScopes()->where('project_id', $this->project->id)->get();
        $this->assertCount(1, $rows);
        $this->assertSame('pause', $rows->first()->action);
    }
}
