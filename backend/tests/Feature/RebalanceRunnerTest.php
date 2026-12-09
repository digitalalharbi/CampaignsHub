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
 * REBALANCE-011 — a cross-platform budget move runs in the only order that keeps the project's money whole: the cuts first, each read
 * back from its platform, and the raises only after, never larger in total than what was verified. Anything that goes wrong in the
 * cuts ends the plan before a raise exists.
 */
final class RebalanceRunnerTest extends TestCase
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
        $this->owner = User::create(['name' => 'o', 'email' => 'o@a.test', 'password' => 'secret123']);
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
            public function __construct(private readonly RebalanceRunnerTest $test) {}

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

    private function mandate(): AgentExecutionMandate
    {
        return AgentExecutionMandate::withoutGlobalScopes()->create([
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

    public function test_the_raise_is_asked_for_only_after_the_cut_is_read_back_and_never_for_more_than_was_freed(): void
    {
        $this->mandate();
        $plan = $this->runner()->draft($this->project, $this->owner);
        $this->assertSame(AgentRebalancePlan::PLANNED, $plan->status);

        $plan = $this->runner()->start($plan, $this->owner, $plan->plan_hash);
        $this->assertSame(AgentRebalancePlan::DECREASING, $plan->status);
        $this->assertSame(1, ActionProposal::withoutGlobalScopes()->count(), 'only the cut exists before the read-back');
        $this->assertSame('executed', $this->cutProposal($plan)->status);

        $plan = $this->runner()->advance($plan);
        $this->assertSame(AgentRebalancePlan::DECREASING, $plan->status, 'no verdict yet: nothing is raised');
        $this->assertSame(1, ActionProposal::withoutGlobalScopes()->count());

        $this->verdict($this->cutProposal($plan), ExecutionVerifier::VERIFIED);
        $plan = $this->runner()->advance($plan);

        $this->assertSame(AgentRebalancePlan::DONE, $plan->status, (string) $plan->note);
        $this->assertSame(2, ActionProposal::withoutGlobalScopes()->count());
        $raise = ActionProposal::withoutGlobalScopes()->where('target_external_id', 'cmp_strong')->firstOrFail();
        $this->assertSame('executed', $raise->status);
        $this->assertEquals(120.0, (float) $raise->payload['daily_budget']);
        $this->assertEqualsWithDelta(20.0, $plan->freed, 0.001);
        $this->assertEqualsWithDelta(20.0, $plan->raised, 0.001);
        $this->assertSame(2, $this->executor->calls);
    }

    public function test_a_cut_that_reads_back_differently_ends_the_plan_before_any_raise_exists(): void
    {
        $this->mandate();
        $plan = $this->runner()->draft($this->project, $this->owner);
        $plan = $this->runner()->start($plan, $this->owner, $plan->plan_hash);

        $this->verdict($this->cutProposal($plan), ExecutionVerifier::MISMATCH);
        $plan = $this->runner()->advance($plan);

        $this->assertSame(AgentRebalancePlan::ABORTED, $plan->status);
        $this->assertSame('cut_mismatch', $plan->note);
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->where('target_external_id', 'cmp_strong')->count(), 'no raise was ever asked for');
        $this->assertSame(2, $this->executor->calls, 'the cut and its restore');
    }

    public function test_a_cut_nobody_could_read_back_ends_the_plan_too(): void
    {
        $this->mandate();
        $plan = $this->runner()->draft($this->project, $this->owner);
        $plan = $this->runner()->start($plan, $this->owner, $plan->plan_hash);

        $this->verdict($this->cutProposal($plan), ExecutionVerifier::UNVERIFIABLE);

        $this->assertSame('cut_unverifiable', $this->runner()->advance($plan)->note);
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->where('target_external_id', 'cmp_strong')->count());
    }

    public function test_a_read_back_that_never_answers_stops_the_plan_after_the_wait(): void
    {
        $this->mandate();
        $plan = $this->runner()->draft($this->project, $this->owner);
        $plan = $this->runner()->start($plan, $this->owner, $plan->plan_hash);

        $this->travel(RebalanceRunner::VERIFY_WAIT_MINUTES + 1)->minutes();

        $plan = $this->runner()->advance($plan);
        $this->assertSame(AgentRebalancePlan::ABORTED, $plan->status);
        $this->assertSame('verification_stalled', $plan->note);
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->where('target_external_id', 'cmp_strong')->count());
    }

    public function test_without_a_mandate_the_cut_waits_for_a_person_and_nothing_else_is_asked(): void
    {
        $plan = $this->runner()->draft($this->project, $this->owner);
        $plan = $this->runner()->start($plan, $this->owner, $plan->plan_hash);

        $this->assertSame(AgentRebalancePlan::DECREASING, $plan->status);
        $this->assertSame('pending', $this->cutProposal($plan)->status);
        $this->assertSame(0, $this->executor->calls);
        $this->assertSame(AgentRebalancePlan::DECREASING, $this->runner()->advance($plan)->status);
        $this->assertSame(1, ActionProposal::withoutGlobalScopes()->count());
    }

    public function test_raises_are_scaled_down_to_what_the_verified_cuts_freed(): void
    {
        $this->mandate();
        // A plan that asks to raise 50 while its only cut frees 20: the raise is held to 20.
        $cut = $this->item('cut', 'cmp_weak', 100, 80);
        $raise = $this->item('raise', 'cmp_strong', 100, 150);
        $this->planned['cuts'] = [$cut];
        $this->planned['raises'] = [$raise];
        $this->planned['plan_hash'] = RebalancePlanner::hash([$cut], [$raise]);

        $plan = $this->runner()->draft($this->project, $this->owner);
        $plan = $this->runner()->start($plan, $this->owner, $plan->plan_hash);
        $this->verdict($this->cutProposal($plan), ExecutionVerifier::VERIFIED);
        $plan = $this->runner()->advance($plan);

        $raised = ActionProposal::withoutGlobalScopes()->where('target_external_id', 'cmp_strong')->firstOrFail();
        $this->assertEquals(120.0, (float) $raised->payload['daily_budget']);
        $this->assertSame(AgentRebalancePlan::DONE, $plan->status);
    }

    public function test_a_wrong_fingerprint_a_changed_world_or_a_second_running_plan_is_refused(): void
    {
        $this->mandate();
        $plan = $this->runner()->draft($this->project, $this->owner);

        try {
            $this->runner()->start($plan, $this->owner, str_repeat('0', 64));
            $this->fail('a wrong plan_hash must be refused');
        } catch (DomainException $e) {
            $this->assertStringContainsString('changed since you saw it', $e->getMessage());
        }

        $moved = $this->planned;
        $moved['plan_hash'] = str_repeat('1', 64);
        $this->planned = $moved;
        try {
            $this->runner()->start($plan, $this->owner, $plan->plan_hash);
            $this->fail('numbers that moved since the plan was made must be refused');
        } catch (DomainException $e) {
            $this->assertStringContainsString('moved since this plan was made', $e->getMessage());
        }
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->count());

        $this->planned['plan_hash'] = $plan->plan_hash;
        $this->runner()->start($plan, $this->owner, $plan->plan_hash);
        $second = $this->runner()->draft($this->project, $this->owner);
        $this->expectException(DomainException::class);
        $this->runner()->start($second, $this->owner, $second->plan_hash);
    }

    /** REBALANCE-012 — a platform that cannot carry a change out is found BEFORE the first cut, not after it. */
    public function test_a_platform_that_will_not_execute_stops_the_plan_before_any_cut(): void
    {
        $this->mandate();
        config()->set('agents.execute_providers', ['meta']);
        $this->planned['raises'][0]['provider'] = 'snapchat';
        $this->planned['plan_hash'] = RebalancePlanner::hash($this->planned['cuts'], $this->planned['raises']);
        $plan = $this->runner()->draft($this->project, $this->owner);

        $this->assertNotSame([], $this->runner()->preflight($plan));
        try {
            $this->runner()->start($plan, $this->owner, $plan->plan_hash);
            $this->fail('a plan whose raise platform cannot execute must not start');
        } catch (DomainException $e) {
            $this->assertStringContainsString('snapchat', $e->getMessage());
        }
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->count(), 'nothing was cut');
        $this->assertSame(0, $this->executor->calls);
    }

    /** REBALANCE-012 — a cut that ran is never left lowered with nothing raised: the plan stops, the budget is put back, owners are told. */
    public function test_a_stopped_plan_puts_the_executed_cut_back(): void
    {
        $this->mandate();
        $plan = $this->runner()->draft($this->project, $this->owner);
        $plan = $this->runner()->start($plan, $this->owner, $plan->plan_hash);
        $this->verdict($this->cutProposal($plan), ExecutionVerifier::MISMATCH);

        $plan = $this->runner()->advance($plan);

        $this->assertSame(AgentRebalancePlan::ABORTED, $plan->status);
        $back = ActionProposal::withoutGlobalScopes()->findOrFail($plan->plan['cuts'][0]['restore_proposal_id']);
        $this->assertEquals(100.0, (float) $back->payload['daily_budget'], 'the budget is put back to what it was');
        $this->assertSame('executed', $back->status);
        $this->assertSame(2, ActionProposal::withoutGlobalScopes()->count(), 'the cut and its restore, and never a raise');
    }

    public function test_an_empty_plan_cannot_be_started(): void
    {
        $this->planned = RebalancePlanner::refused('currency_not_single');
        $plan = $this->runner()->draft($this->project, $this->owner);

        $this->assertSame(AgentRebalancePlan::EMPTY, $plan->status);
        $this->expectException(DomainException::class);
        $this->runner()->start($plan, $this->owner, $plan->plan_hash);
    }
}
