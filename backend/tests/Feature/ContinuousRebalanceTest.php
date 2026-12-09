<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Jobs\VerifyExecutedProposalJob;
use App\Domains\Agents\Models\ActionLog;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentExecutionMandate;
use App\Domains\Agents\Models\AgentRebalancePlan;
use App\Domains\Agents\Services\ExecutionVerifier;
use App\Domains\Agents\Services\RebalancePlanner;
use App\Domains\Agents\Services\RebalanceRunner;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationCredential;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use DomainException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Bus;
use Tests\TestCase;

/**
 * CONTINUOUS-015 — a mandate that asks for it keeps the project's budgets balanced on its own, every N days, and only then.
 */
final class ContinuousRebalanceTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private ExternalAccount $account;

    private object $executor;

    /** @var array<string, mixed> */
    private array $planned = [];

    protected function setUp(): void
    {
        parent::setUp();
        // The product reads each executed change back two minutes later; here that job must not run by itself, the tests write the verdicts.
        Bus::fake([VerifyExecutedProposalJob::class]);
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'O', 'slug' => 'o']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@continuous.test', 'password' => 'secret123']);
        $this->grantMembership($this->owner, $this->tenant);
        $this->owner->assignRole($role);

        $ws = ClientWorkspace::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
        $credential = new IntegrationCredential(['tenant_id' => $this->tenant->id, 'provider' => 'meta', 'credential_scope' => 'project_only', 'credential_type' => 'oauth', 'status' => 'active']);
        $credential->setPayload('token');
        $credential->save();
        $connection = ProviderConnection::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'credential_id' => $credential->id, 'provider' => 'meta', 'connection_name' => 'm', 'scope' => 'project_only', 'status' => 'connected']);
        $this->account = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account',
            'external_id' => 'act_1', 'name' => 'act_1', 'status' => 'active', 'currency' => 'USD',
        ]);
        ProjectIntegrationBinding::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'project_id' => $this->project->id,
            'external_account_id' => $this->account->id, 'provider' => 'meta', 'purpose' => 'advertising', 'is_active' => true,
        ]);
        foreach (['cmp_weak' => 'Weak', 'cmp_strong' => 'Strong'] as $id => $name) {
            ExternalCampaign::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id,
                'provider' => 'meta', 'external_id' => $id, 'name' => $name, 'status' => 'active', 'daily_budget' => 100,
            ]);
        }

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

                return ['request' => [], 'response' => ['success' => true]];
            }
        };
        $this->app->instance('test-executor', $this->executor);
        config()->set('agents.executors', ['test-executor']);

        // The planner stands in for the data it reads: one weak campaign cut from 100 to 80, one strong raised from 100 to 120.
        $cut = $this->item('cut', 'cmp_weak', 100, 80);
        $raise = $this->item('raise', 'cmp_strong', 100, 120);
        $this->planned = [
            'status' => 'ok', 'currency' => 'USD', 'shift_percent' => 20.0, 'cuts' => [$cut], 'raises' => [$raise], 'freed' => 20.0, 'raised' => 20.0,
            'net_daily_change' => 0.0, 'families' => [], 'skipped' => [], 'window' => null, 'plan_hash' => RebalancePlanner::hash([$cut], [$raise]),
        ];
        $this->standInPlanner();
    }

    /** @return array<string, mixed> */
    private function item(string $phase, string $target, float $from, float $to): array
    {
        return [
            'phase' => $phase, 'family' => 'sales', 'provider' => 'meta', 'external_account_id' => (string) $this->account->id,
            'target_external_id' => $target, 'campaign_id' => $target, 'campaign_name' => $target, 'from' => $from, 'to' => $to,
            'delta' => abs($to - $from), 'reason' => 'cost per result',
        ];
    }

    private function standInPlanner(): void
    {
        $test = $this;
        $this->app->instance(RebalancePlanner::class, new class($test) extends RebalancePlanner
        {
            public function __construct(private readonly ContinuousRebalanceTest $test) {}

            public function plan(Project $project, int $days = 7, float $shiftPercent = 20.0): array
            {
                return $this->test->planned();
            }
        });
    }

    /** @return array<string, mixed> */
    public function planned(): array
    {
        return $this->planned;
    }

    /** @param  array<string, mixed>  $over */
    private function mandate(array $over = []): AgentExecutionMandate
    {
        return AgentExecutionMandate::withoutGlobalScopes()->create($over + [
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'granted_by' => $this->owner->id, 'granted_at' => Carbon::now(),
            'expires_at' => Carbon::now()->addDays(30), 'actions' => ['set_daily_budget'], 'providers' => null, 'max_ops_per_day' => 50, 'max_increase_percent' => 60,
        ]);
    }

    private function runner(): RebalanceRunner
    {
        return $this->app->make(RebalanceRunner::class);
    }

    private function verdict(ActionProposal $p, string $phase): void
    {
        ActionLog::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'proposal_id' => $p->getKey(), 'phase' => $phase, 'api_request' => [], 'api_response' => [], 'note' => 'read back from the platform']);
    }

    private function cutProposal(AgentRebalancePlan $plan): ActionProposal
    {
        return ActionProposal::withoutGlobalScopes()->findOrFail($plan->refresh()->plan['cuts'][0]['proposal_id']);
    }

    public function test_a_continuous_mandate_starts_a_budget_move_on_its_own_and_not_again_before_its_interval(): void
    {
        $this->mandate(['continuous' => true, 'continuous_every_days' => 3]);

        $this->artisan('agents:optimize-continuously')->assertSuccessful();

        $plan = AgentRebalancePlan::withoutGlobalScopes()->sole();
        $this->assertSame(AgentRebalancePlan::DECREASING, $plan->status);
        $this->assertSame(1, ActionProposal::withoutGlobalScopes()->count(), 'the cut ran; the raise waits for its read-back');
        $this->assertSame(1, $this->executor->calls);

        // Not again while one is running, and not again before the interval has passed.
        $this->artisan('agents:optimize-continuously')->assertSuccessful();
        $this->assertSame(1, AgentRebalancePlan::withoutGlobalScopes()->count());
        $plan->forceFill(['status' => AgentRebalancePlan::DONE, 'finished_at' => Carbon::now()])->save();
        $this->artisan('agents:optimize-continuously')->assertSuccessful();
        $this->assertSame(1, AgentRebalancePlan::withoutGlobalScopes()->count());

        $this->travel(4)->days();
        $this->artisan('agents:optimize-continuously')->assertSuccessful();
        $this->assertSame(2, AgentRebalancePlan::withoutGlobalScopes()->count());
    }

    public function test_a_mandate_that_did_not_ask_for_it_and_one_without_the_budget_action_do_nothing(): void
    {
        $this->mandate();   // continuous is off
        $this->artisan('agents:optimize-continuously')->assertSuccessful();
        $this->assertSame(0, AgentRebalancePlan::withoutGlobalScopes()->count());

        AgentExecutionMandate::withoutGlobalScopes()->delete();
        $this->mandate(['continuous' => true, 'actions' => ['pause']]);
        $this->artisan('agents:optimize-continuously')->assertSuccessful();
        $this->assertSame(0, AgentRebalancePlan::withoutGlobalScopes()->count());
    }

    public function test_a_move_that_cannot_start_is_recorded_and_forced_on_nobody(): void
    {
        $this->mandate(['continuous' => true]);
        config()->set('agents.execute_providers', []);   // no platform will execute

        $this->artisan('agents:optimize-continuously')->assertSuccessful();

        $plan = AgentRebalancePlan::withoutGlobalScopes()->sole();
        $this->assertSame(AgentRebalancePlan::PLANNED, $plan->status);
        $this->assertStringStartsWith('not_started: Not ready', (string) $plan->note);
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->count());
    }
}
