<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentAutonomyGrant;
use App\Domains\Agents\Services\TrustLadder;
use App\Domains\Automation\Models\AutomationRule;
use App\Domains\Automation\Models\AutomationRuleAction;
use App\Domains\Automation\Models\AutomationRuleRun;
use App\Domains\Automation\Support\RuleSchedule;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Metrics\Models\EntityDailyMetric;
use App\Domains\Notifications\Models\AppNotification;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * AUTO-RULES-001 — Owner-defined rules: what they read, what they match, and what each mode may do.
 *
 * «Loser» spent 600 over three days at ROAS 1.5; «Winner» spent 600 at ROAS 6; «Tiny» spent 20. A rule
 * «spend > 500 AND ROAS < 3 over 3 days» must match Loser only, and every action it takes goes through
 * the approval gateway in the rule's mode.
 */
final class AutomationRulesTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private ExternalAccount $meta;

    /** @var array<string, ExternalCampaign> */
    private array $c = [];

    private object $executor;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'O', 'slug' => 'o']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = $this->member('o@a.test', $role);
        foreach (PlatformCredentials::for('meta')->requires() as $key) {
            config()->set("ad_platforms.platforms.meta.{$key}", "test-{$key}");
        }

        $ws = ClientWorkspace::create(['name' => 'C', 'slug' => 'c', 'mode' => 'managed']);
        $this->project = Project::create(['client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
        $this->meta = $this->account($this->project, 'meta', 'act_1');

        foreach (['Loser' => [600, 900], 'Winner' => [600, 3600], 'Tiny' => [20, 10]] as $name => [$spend, $revenue]) {
            $this->c[$name] = $this->campaign($this->project, $this->meta, $name, $spend, $revenue);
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
    }

    /** @param array<string, mixed> $over */
    private function rule(array $over = []): TestResponse
    {
        return $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules", array_replace_recursive([
            'name' => 'Cut losers', 'enabled' => true, 'mode' => 'recommend', 'level' => 'campaign', 'logic' => 'all',
            'conditions' => [
                ['metric' => 'spend', 'operator' => 'gt', 'value' => 500, 'window_days' => 3],
                ['metric' => 'roas', 'operator' => 'lt', 'value' => 3, 'window_days' => 3],
            ],
            'action' => ['type' => 'pause'], 'schedule' => ['frequency' => 'hourly', 'timezone' => 'Asia/Riyadh'], 'cooldown_hours' => 24,
        ], $over));
    }

    private function runRule(string $id): TestResponse
    {
        return $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/run");
    }

    public function test_a_dry_run_matches_only_what_the_conditions_say_and_changes_nothing(): void
    {
        $id = $this->rule()->assertCreated()->json('data.id');

        $res = $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk();
        $by = collect($res->json('data.results'))->keyBy('name');

        $this->assertTrue($by['Loser']['matched']);
        $this->assertSame('would_pause', $by['Loser']['status']);
        $this->assertEqualsWithDelta(1.5, $by['Loser']['metrics']['roas@3d'], 0.001);
        $this->assertFalse($by['Winner']['matched']);
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->count());
        $this->assertSame(0, AutomationRuleAction::withoutGlobalScopes()->count());
    }

    /**
     * RULES-OBJECTIVE-SCOPE-001 — a rule scoped to objective families judges only the campaigns bought for them.
     * Production 2026-12-08: «orders = 0» was read against traffic and awareness campaigns that were never bought for orders.
     */
    public function test_a_rule_scoped_to_an_objective_never_reaches_campaigns_of_another_objective(): void
    {
        $this->c['Loser']->forceFill(['objective' => 'sales'])->save();
        $this->c['Winner']->forceFill(['objective' => 'traffic'])->save();
        $this->c['Tiny']->forceFill(['objective' => 'awareness'])->save();
        $id = $this->rule(['scope' => ['objectives' => ['sales']]])->assertCreated()->json('data.id');

        $res = $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk();

        $this->assertSame(['Loser'], collect($res->json('data.results'))->pluck('name')->all());
    }

    /**
     * RULES-OBJECTIVE-RESULT-001 — «cost per result» is each object's OWN objective's cost: a sales campaign's cost per order,
     * a traffic campaign's cost per click (no landing page views reported), and nothing at all for an unclassified campaign.
     */
    public function test_cost_per_result_follows_each_campaigns_own_objective(): void
    {
        $this->c['Loser']->forceFill(['objective' => 'sales'])->save();      // 600 spent, 6 orders → 100 each
        $this->c['Winner']->forceFill(['objective' => 'traffic'])->save();   // 600 spent, 300 clicks → 2 each
        $this->c['Tiny']->forceFill(['objective' => null])->save();          // nobody classified it
        $id = $this->rule(['currency' => 'USD', 'conditions' => [['metric' => 'cost_per_result', 'operator' => 'gt', 'value' => 50, 'window_days' => 3]]])->assertCreated()->json('data.id');

        $res = $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk();
        $by = collect($res->json('data.results'))->keyBy('name');

        $this->assertTrue($by['Loser']['matched']);
        $this->assertEqualsWithDelta(100.0, $by['Loser']['metrics']['cost_per_result@3d'], 0.01);
        $this->assertFalse($by['Winner']['matched']);
        $this->assertEqualsWithDelta(2.0, $by['Winner']['metrics']['cost_per_result@3d'], 0.01);
        $this->assertFalse($by['Tiny']['matched']);
        $this->assertNull($by['Tiny']['metrics']['cost_per_result@3d']);
    }

    /**
     * RULES-BUDGET-END-001 — a project with no recorded budget has no «total budget used»: the reading is «no data», never 0 %.
     * A rule must not stop a campaign on a number nobody recorded.
     */
    public function test_total_budget_metrics_are_no_data_for_a_project_with_no_budget(): void
    {
        $id = $this->rule(['conditions' => [
            ['metric' => 'total_budget_utilization', 'operator' => 'gte', 'value' => 100, 'window_days' => 1],
            ['metric' => 'days_to_end', 'operator' => 'lte', 'value' => 0, 'window_days' => 1],
        ]])->assertCreated()->json('data.id');

        $res = $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk();

        foreach ($res->json('data.results') as $row) {
            $this->assertFalse($row['matched'], $row['name']);
            $this->assertNull($row['metrics']['total_budget_utilization@1d']);
            $this->assertNull($row['metrics']['days_to_end@1d']);
        }
    }

    public function test_an_unknown_objective_family_is_refused_when_a_rule_is_saved(): void
    {
        $this->rule(['scope' => ['objectives' => ['bananas']]])->assertStatus(422);
    }

    public function test_recommend_mode_files_a_pending_request_even_where_the_ladder_would_run_it(): void
    {
        AgentAutonomyGrant::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'action_class' => 'pause', 'granted_by' => $this->owner->id, 'granted_at' => Carbon::now()]);
        $id = $this->rule()->json('data.id');

        $this->runRule($id)->assertOk()->assertJsonPath('data.acted', 1);

        $proposal = ActionProposal::withoutGlobalScopes()->sole();
        $this->assertSame('pending', $proposal->status);
        $this->assertSame($this->c['Loser']->external_id, $proposal->target_external_id);
        $action = AutomationRuleAction::withoutGlobalScopes()->where('status', 'proposed')->sole();
        $this->assertSame(['status' => 'active'], $action->before);
        $this->assertSame(['status' => 'paused'], $action->after);
        $this->assertSame(0, $this->executor->calls);
    }

    public function test_auto_mode_executes_a_pause_directly_in_the_name_of_whoever_saved_the_rule(): void
    {
        // RULES-DIRECT-001 — no earned record and no grant: the rule's own owner decided, in advance, that its pauses go ahead.
        $id = $this->rule(['mode' => 'auto'])->json('data.id');

        $this->runRule($id)->assertOk();

        $this->assertSame('executed', AutomationRuleAction::withoutGlobalScopes()->sole()->status);
        $this->assertSame(1, $this->executor->calls);
        $proposal = ActionProposal::withoutGlobalScopes()->sole();
        $this->assertSame('executed', $proposal->status);
        $this->assertSame($this->owner->id, $proposal->decided_by);
        $this->assertSame('auto: rule set to execute directly', $proposal->decision_note);
    }

    public function test_auto_mode_never_raises_a_budget_or_resumes_without_a_person(): void
    {
        $id = $this->rule(['mode' => 'auto', 'action' => ['type' => 'budget_increase', 'percent' => 10]])->json('data.id');

        $this->runRule($id)->assertOk();

        $this->assertSame(0, $this->executor->calls);
        $this->assertSame('pending', ActionProposal::withoutGlobalScopes()->sole()->status);
    }

    public function test_a_direct_run_does_not_count_towards_earning_the_trust_ladder(): void
    {
        $id = $this->rule(['mode' => 'auto'])->json('data.id');
        $this->runRule($id)->assertOk();

        $measure = app(TrustLadder::class)->measure($this->project, 'pause');

        $this->assertSame(0, $measure['decided']);
    }

    public function test_monitor_mode_notifies_the_author_and_asks_for_nothing(): void
    {
        $id = $this->rule(['mode' => 'monitor'])->json('data.id');

        $this->runRule($id);

        $this->assertSame('notified', AutomationRuleAction::withoutGlobalScopes()->sole()->status);
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->count());
        $this->assertSame(1, AppNotification::withoutGlobalScopes()->where('user_id', $this->owner->id)->where('type', 'automation_rule')->count());
    }

    public function test_a_direct_run_tells_whoever_set_it_what_it_did_in_one_notice(): void
    {
        // OPS-V2-RULE-NOTIFY-001 — like a platform's «Automated rule results»: what was done, to which object, once per run.
        $id = $this->rule(['mode' => 'auto'])->json('data.id');
        $this->runRule($id)->assertOk();

        $n = AppNotification::withoutGlobalScopes()->where('user_id', $this->owner->id)->where('type', 'automation_rule')->sole();
        $this->assertSame('القاعدة «Cut losers»: تم التنفيذ 1', $n->title_ar);
        $this->assertSame('• Loser — أُوقف', $n->message_ar);
        $this->assertSame('• Loser — paused', $n->message);
        $this->assertSame('info', $n->severity);
    }

    public function test_a_run_that_only_files_requests_leaves_the_telling_to_the_requests(): void
    {
        $id = $this->rule()->json('data.id');
        $this->runRule($id)->assertOk();

        $this->assertSame(0, AppNotification::withoutGlobalScopes()->where('type', 'automation_rule')->count());
    }

    public function test_the_rule_tells_whom_its_notify_names(): void
    {
        $finance = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Finance', 'slug' => 'finance-x']);
        $finance->givePermissionTo('funding.manage', 'clients.view_all');
        $pm = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'PM', 'slug' => WorkspaceRolePresets::PROJECT_MANAGER]);
        $pm->givePermissionTo('campaigns.view');
        $accountant = $this->member('fin@a.test', $finance);
        $manager = $this->member('pm@a.test', $pm);
        $this->project->forceFill(['account_manager_id' => $manager->id])->save();

        $this->rule(['action' => ['notify' => ['me', 'me']]])->assertStatus(422);
        $this->rule(['action' => ['notify' => ['everyone']]])->assertStatus(422);
        $id = $this->rule(['mode' => 'monitor', 'action' => ['notify' => ['pm', 'finance']]])->json('data.id');
        $this->assertSame(['pm', 'finance'], AutomationRule::withoutGlobalScopes()->findOrFail($id)->action['notify']);
        $this->runRule($id)->assertOk();

        $told = AppNotification::withoutGlobalScopes()->where('type', 'automation_rule')->pluck('user_id')->map(fn ($i) => (int) $i)->sort()->values()->all();
        // The owner's role here holds every permission, finance's included, so finance names him too.
        $this->assertSame([$this->owner->id, $accountant->id, $manager->id], $told);
    }

    public function test_the_cooldown_keeps_the_same_object_from_being_acted_on_twice(): void
    {
        $id = $this->rule()->json('data.id');
        $this->runRule($id);
        $this->runRule($id);

        $this->assertSame(['proposed', 'skipped_cooldown'], AutomationRuleAction::withoutGlobalScopes()->orderBy('created_at')->pluck('status')->all());
    }

    public function test_an_opposite_budget_move_inside_the_cooldown_is_a_conflict(): void
    {
        $up = $this->rule(['name' => 'Up', 'action' => ['type' => 'budget_increase', 'percent' => 10]])->json('data.id');
        $down = $this->rule(['name' => 'Down', 'action' => ['type' => 'budget_decrease', 'percent' => 10]])->json('data.id');
        $this->runRule($up);
        ActionProposal::withoutGlobalScopes()->update(['status' => 'rejected']);   // no open request; the rule history still conflicts

        $this->runRule($down);

        $this->assertSame('skipped_conflict', AutomationRuleAction::withoutGlobalScopes()->where('rule_id', $down)->sole()->status);
    }

    public function test_a_budget_rule_names_the_before_and_after_and_the_gateway_still_caps_it(): void
    {
        $id = $this->rule(['action' => ['type' => 'budget_increase', 'percent' => 50]])->json('data.id');

        $this->runRule($id);

        $a = AutomationRuleAction::withoutGlobalScopes()->sole();
        $this->assertEquals(['daily_budget' => 100, 'currency' => 'USD'], $a->before);
        $this->assertSame(150, (int) $a->after['daily_budget']);
        $this->assertSame('blocked', $a->status, 'a 50% raise is above the gateway cap of 20%');
        $this->assertStringContainsString('increase_exceeds_cap', (string) $a->note);
    }

    public function test_unsupported_actions_and_missing_credentials_are_said_as_such(): void
    {
        $bid = $this->rule(['name' => 'Bid', 'action' => ['type' => 'bid_adjust']])->json('data.id');
        $this->runRule($bid);
        $this->assertSame('unsupported_action', AutomationRuleAction::withoutGlobalScopes()->where('rule_id', $bid)->sole()->status);

        foreach (PlatformCredentials::for('meta')->requires() as $key) {
            config()->set("ad_platforms.platforms.meta.{$key}", null);
        }
        $pause = $this->rule(['name' => 'Pause'])->json('data.id');
        $this->runRule($pause);
        $this->assertSame('awaiting_credentials', AutomationRuleAction::withoutGlobalScopes()->where('rule_id', $pause)->sole()->status);
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->count());
    }

    /**
     * AUTO-RULES-AD-EXEC-001 — Production 2026-12-03: every «إيقاف إعلان» rule (Karam Alnakhil, Fursato, Bardisi) matched
     * ads for days and recorded «unsupported_level» each time; nothing was ever asked of a platform. An ad is turned off
     * like a campaign: the rule files the request on THAT ad, and the gateway carries it out.
     */
    public function test_an_ad_level_pause_rule_asks_for_the_ad_itself_and_the_gateway_carries_it(): void
    {
        [$loser, $winner] = [$this->ad('Loser ad', 600, 900), $this->ad('Winner ad', 600, 3600)];
        $id = $this->rule(['level' => 'ad'])->assertCreated()->json('data.id');

        $this->runRule($id)->assertOk()->assertJsonPath('data.acted', 1);

        $action = AutomationRuleAction::withoutGlobalScopes()->sole();
        $this->assertSame('proposed', $action->status, (string) $action->note);
        $this->assertSame('ad', $action->level);
        $this->assertSame($loser->external_id, $action->target_external_id);
        $this->assertSame(['status' => 'active'], $action->before);
        $this->assertSame(['status' => 'paused'], $action->after);

        $proposal = ActionProposal::withoutGlobalScopes()->sole();
        $this->assertSame('ad', $proposal->target_type);
        $this->assertSame($loser->external_id, $proposal->target_external_id);
        $this->assertSame((string) $this->meta->id, (string) $proposal->external_account_id);
        $this->assertSame([], (array) ($proposal->violations ?? []));
        $this->assertNotSame($winner->external_id, $proposal->target_external_id);

        // The person approves; the gateway hands the AD to the executor.
        $this->actingAs($this->approver())->postJson("/api/v1/projects/{$this->project->id}/agent-proposals/{$proposal->id}/approve")
            ->assertOk()->assertJsonPath('data.status', 'executed');
        $this->assertSame(1, $this->executor->calls);
    }

    public function test_an_ad_level_resume_rule_is_asked_for_too_and_a_budget_on_an_ad_is_still_refused_by_level(): void
    {
        $paused = $this->ad('Paused winner', 600, 3600, 'paused');
        $id = $this->rule(['name' => 'Back on', 'level' => 'ad', 'action' => ['type' => 'resume'], 'conditions' => [
            ['metric' => 'roas', 'operator' => 'gt', 'value' => 3, 'window_days' => 3],
            ['metric' => 'delivery_status', 'operator' => 'eq', 'value' => 'paused', 'window_days' => 1],
        ]])->assertCreated()->json('data.id');

        $this->runRule($id);

        $action = AutomationRuleAction::withoutGlobalScopes()->sole();
        $this->assertSame('proposed', $action->status, (string) $action->note);
        $this->assertSame($paused->external_id, $action->target_external_id);
        $this->assertSame('resume', ActionProposal::withoutGlobalScopes()->sole()->action);

        // The builder never saves a budget rule on ads; a stored one (older rule) is refused by level, never sent.
        $legacy = AutomationRule::withoutGlobalScopes()->findOrFail($id);
        $legacy->forceFill(['action' => ['type' => 'budget_decrease', 'percent' => 10], 'conditions' => [['metric' => 'roas', 'operator' => 'gt', 'value' => 3, 'window_days' => 3]]])->save();
        AutomationRuleAction::withoutGlobalScopes()->delete();
        ActionProposal::withoutGlobalScopes()->delete();

        $this->runRule($id);

        $this->assertSame('unsupported_level', AutomationRuleAction::withoutGlobalScopes()->sole()->status);
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->count());
    }

    /**
     * AUTO-RULES-SQUAD-BUDGET-001 — Production 2026-12-03: 19 Snapchat budget moves were recorded «skipped_no_budget»: the
     * campaigns keep no budget of their own, it sits on their ad squads. The rule's move is asked of each ACTIVE ad set that
     * holds the money, by the rule's own percent, one request per ad set through the same gateway.
     */
    public function test_a_campaign_whose_budget_sits_on_its_ad_sets_is_moved_on_each_ad_set(): void
    {
        $loser = $this->c['Loser'];
        $loser->forceFill(['daily_budget' => null])->save();
        $a = $this->adSet($loser, 'sq-a', 40);
        $b = $this->adSet($loser, 'sq-b', 60);
        $this->adSet($loser, 'sq-paused', 50, 'paused');
        $this->adSet($loser, 'sq-none', 0);
        $id = $this->rule(['action' => ['type' => 'budget_decrease', 'percent' => 10]])->assertCreated()->json('data.id');

        $dry = collect($this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk()->json('data.results'))->keyBy('name');
        $this->assertEquals(['daily_budget' => 100, 'currency' => 'USD'], $dry['Loser']['before']);
        $this->assertEquals(90, $dry['Loser']['after']['daily_budget']);
        $this->assertSame(['sq-a' => 36.0, 'sq-b' => 54.0], collect($dry['Loser']['after']['ad_sets'])->mapWithKeys(fn ($s) => [$s['external_id'] => (float) $s['after']])->all());
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->count());

        $this->runRule($id)->assertOk()->assertJsonPath('data.acted', 1);

        $proposals = ActionProposal::withoutGlobalScopes()->orderBy('target_external_id')->get();
        $this->assertSame(['sq-a', 'sq-b'], $proposals->pluck('target_external_id')->all());
        $this->assertSame(['ad_set', 'ad_set'], $proposals->pluck('target_type')->all());
        $this->assertSame([36.0, 54.0], $proposals->map(fn ($p) => (float) $p->payload['daily_budget'])->all());
        $this->assertSame([[], []], $proposals->map(fn ($p) => (array) ($p->violations ?? []))->all());
        $this->assertStringContainsString('campaign «Loser»', (string) $proposals->first()->reason);

        $actions = AutomationRuleAction::withoutGlobalScopes()->orderBy('target_external_id')->get();
        $this->assertSame(['sq-a', 'sq-b'], $actions->pluck('target_external_id')->all());
        $this->assertSame(['ad_set', 'ad_set'], $actions->pluck('level')->all());
        $this->assertSame(['proposed', 'proposed'], $actions->pluck('status')->all());
        $this->assertEquals(['daily_budget' => 40, 'currency' => 'USD'], $actions->first()->before);
        $this->assertSame(0, AutomationRuleAction::withoutGlobalScopes()->where('status', 'skipped_no_budget')->count());

        // The next run inside the cooldown never compounds the move on the same ad sets.
        $this->runRule($id)->assertOk();
        $this->assertSame(2, ActionProposal::withoutGlobalScopes()->count());
        $this->assertSame(['proposed' => 2, 'skipped_cooldown' => 2], AutomationRuleAction::withoutGlobalScopes()->pluck('status')->countBy()->sortKeys()->all());

        // A person approves one; the gateway hands that ad set to the executor.
        $this->actingAs($this->approver())->postJson("/api/v1/projects/{$this->project->id}/agent-proposals/{$proposals->first()->id}/approve")
            ->assertOk()->assertJsonPath('data.status', 'executed');
        $this->assertSame(1, $this->executor->calls);
        $this->assertSame([40.0, 60.0], [(float) $a->fresh()->daily_budget, (float) $b->fresh()->daily_budget], 'the test executor writes nothing locally');
    }

    public function test_a_raise_spread_over_ad_sets_is_still_capped_by_the_gateway_on_each(): void
    {
        $loser = $this->c['Loser'];
        $loser->forceFill(['daily_budget' => null])->save();
        $this->adSet($loser, 'sq-a', 40);
        $this->adSet($loser, 'sq-b', 60);
        $id = $this->rule(['action' => ['type' => 'budget_increase', 'percent' => 50]])->json('data.id');

        $this->runRule($id);

        $this->assertSame(['blocked', 'blocked'], AutomationRuleAction::withoutGlobalScopes()->orderBy('target_external_id')->pluck('status')->all());
        foreach (ActionProposal::withoutGlobalScopes()->get() as $p) {
            $this->assertContains('increase_exceeds_cap', (array) $p->violations);
        }
        $this->assertSame(0, $this->executor->calls);
    }

    /**
     * RULES-COMPLETE-DAYS-001 — Owner 2026-12-03: «يكون فترة كافية للقياس والحكم». A rule judges complete days only: the day
     * still running is never inside «the last 3 days». «Tiny» spends 900 today at no revenue; on complete days it spent 20.
     */
    public function test_a_rule_judges_complete_days_and_never_the_day_still_running(): void
    {
        foreach (['spend' => 900, 'revenue' => 0] as $k => $v) {
            DailyMetric::withoutGlobalScopes()->create([
                'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->meta->id,
                'external_campaign_id' => $this->c['Tiny']->id, 'provider' => 'meta', 'metric_key' => $k, 'metric_date' => Carbon::now('Asia/Riyadh')->toDateString(), 'value' => $v,
            ]);
        }
        $id = $this->rule()->assertCreated()->json('data.id');

        $by = collect($this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk()->json('data.results'))->keyBy('name');

        $this->assertFalse($by['Tiny']['matched'], 'today\'s 900 is not part of the judged days');
        $this->assertEqualsWithDelta(20.0, $by['Tiny']['metrics']['spend@3d'], 0.001);
        $this->assertTrue($by['Loser']['matched']);
        $this->assertSame('الإنفاق (آخر 3 أيام حتى أمس)', $by['Loser']['readings'][0]['name_ar']);
    }

    /**
     * RULES-ACTIVE-DAYS-001 and RULES-AD-OWN-AGE-001 — Owner 2026-12-03: «آخر 7 أيام بشرط إنها كانت فعالة ومضى على الإعلان أكثر
     * من 7 أيام». «New ad» delivered on the last three days only; «Old ad» on each of the last ten. Their campaign is weeks old:
     * an ad is as old as its own first delivered day, and a week counts only when it delivered through it.
     */
    public function test_an_ad_is_judged_on_its_own_age_and_on_the_days_it_delivered(): void
    {
        $new = $this->ad('New ad', 600, 900);
        $old = $this->ad('Old ad', 600, 900);
        $this->adDays($old, [4, 5, 6, 7, 8, 9, 10]);
        $id = $this->rule(['level' => 'ad', 'conditions' => [
            ['metric' => 'age_days', 'operator' => 'gte', 'value' => 7, 'window_days' => 7],
            ['metric' => 'active_days', 'operator' => 'gte', 'value' => 7, 'window_days' => 7],
            ['metric' => 'roas', 'operator' => 'lt', 'value' => 3, 'window_days' => 7],
        ]])->assertCreated()->json('data.id');

        $by = collect($this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk()->json('data.results'))->keyBy('name');

        $this->assertSame(3.0, (float) $by['New ad']['metrics']['age_days@7d']);
        $this->assertSame(3.0, (float) $by['New ad']['metrics']['active_days@7d']);
        $this->assertFalse($by['New ad']['matched']);
        $this->assertSame(10.0, (float) $by['Old ad']['metrics']['age_days@7d']);
        $this->assertSame(7.0, (float) $by['Old ad']['metrics']['active_days@7d']);
        $this->assertTrue($by['Old ad']['matched']);
        $this->assertSame('would_pause', $by['Old ad']['status']);
    }

    /** RULES-WEEKLY-001 — a weekly rule runs on its day at its time, in its own timezone, and asks for the day. */
    public function test_a_weekly_rule_runs_on_its_day_and_time(): void
    {
        $this->rule(['schedule' => ['frequency' => 'weekly', 'at' => '09:00', 'timezone' => 'Asia/Riyadh']])->assertStatus(422);

        $id = $this->rule(['schedule' => ['frequency' => 'weekly', 'weekday' => 0, 'at' => '09:00', 'timezone' => 'Asia/Riyadh']])->assertCreated()->json('data.id');
        $rule = AutomationRule::withoutGlobalScopes()->findOrFail($id);

        // Thursday 3 December 2026, 22:00 in Riyadh → Sunday 6 December, 09:00 in Riyadh (06:00 UTC).
        $this->assertSame('2026-12-06T06:00:00+00:00', RuleSchedule::next($rule, Carbon::parse('2026-12-03 22:00', 'Asia/Riyadh'))->toIso8601String());
        // Sunday 08:00 → the same Sunday at 09:00; Sunday 10:00 → the next Sunday.
        $this->assertSame('2026-12-06T06:00:00+00:00', RuleSchedule::next($rule, Carbon::parse('2026-12-06 08:00', 'Asia/Riyadh'))->toIso8601String());
        $this->assertSame('2026-12-13T06:00:00+00:00', RuleSchedule::next($rule, Carbon::parse('2026-12-06 10:00', 'Asia/Riyadh'))->toIso8601String());
    }

    public function test_below_the_minimum_spend_nothing_is_judged(): void
    {
        $id = $this->rule(['min_spend' => 1000])->json('data.id');

        $res = $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk();

        $this->assertSame([], collect($res->json('data.results'))->where('matched', true)->values()->all());
        $this->assertSame('skipped_insufficient_data', collect($res->json('data.results'))->firstWhere('name', 'Loser')['status']);
    }

    /** A platform that never sends revenue can never match a ROAS condition — and the history says «no figure». */
    public function test_a_metric_the_platform_never_reported_is_not_judged_and_says_so(): void
    {
        $snap = $this->account($this->project, 'snapchat', 'sn_1');
        $noRevenue = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $snap->id, 'provider' => 'snapchat',
            'external_id' => 'sn-'.random_int(1000, 9999), 'name' => 'Awareness', 'status' => 'active', 'currency' => 'USD', 'daily_budget' => 100,
            'starts_at' => Carbon::now()->subDays(20),
        ]);
        foreach (['spend' => 200, 'impressions' => 40000, 'clicks' => 300] as $k => $v) {
            foreach ([1, 2, 3] as $d) {
                DailyMetric::withoutGlobalScopes()->create([
                    'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $snap->id,
                    'external_campaign_id' => $noRevenue->id, 'provider' => 'snapchat', 'metric_key' => $k, 'metric_date' => Carbon::now('Asia/Riyadh')->subDays($d)->toDateString(), 'value' => $v,
                ]);
            }
        }

        $id = $this->rule(['name' => 'Low ROAS', 'scope' => ['platforms' => ['snapchat']], 'conditions' => [['metric' => 'roas', 'operator' => 'lt', 'value' => 3, 'window_days' => 3]]])->json('data.id');
        $row = collect($this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk()->json('data.results'))->firstWhere('name', 'Awareness');

        $this->assertFalse($row['matched']);
        $this->assertSame('skipped_no_figure', $row['status'], 'no revenue was reported: the campaign was not judged, which is not the same as not matching');
        $this->assertNull($row['metrics']['roas@3d']);
    }

    /** An unmeasured condition does not hide a measured one that already failed: that is an honest miss. */
    public function test_a_measured_miss_is_still_just_not_matched(): void
    {
        $snap = $this->account($this->project, 'snapchat', 'sn_2');
        $c = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $snap->id, 'provider' => 'snapchat',
            'external_id' => 'sn-'.random_int(1000, 9999), 'name' => 'Small', 'status' => 'active', 'currency' => 'USD', 'daily_budget' => 100,
            'starts_at' => Carbon::now()->subDays(20),
        ]);
        foreach ([1, 2, 3] as $d) {
            DailyMetric::withoutGlobalScopes()->create([
                'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $snap->id,
                'external_campaign_id' => $c->id, 'provider' => 'snapchat', 'metric_key' => 'spend', 'metric_date' => Carbon::now('Asia/Riyadh')->subDays($d)->toDateString(), 'value' => 5,
            ]);
        }

        // Spend is 15 over three days (measured, fails «> 500»); ROAS has no figure (revenue never reported).
        $id = $this->rule(['name' => 'Both', 'scope' => ['platforms' => ['snapchat']]])->json('data.id');
        $row = collect($this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk()->json('data.results'))->firstWhere('name', 'Small');

        $this->assertSame('not_matched', $row['status']);
    }

    public function test_the_builder_learns_which_platforms_report_which_figures(): void
    {
        $this->account($this->project, 'tiktok', 'tt_1'); // bound, nothing synced yet
        $other = Project::create(['client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Other', 'status' => 'active']);
        $theirs = $this->account($other, 'google', 'g_1');
        $this->campaign($other, $theirs, 'Elsewhere', 100, 300);

        $data = $this->actingAs($this->owner)->getJson("/api/v1/projects/{$this->project->id}/automation/metric-support")->assertOk()->json('data');

        $this->assertSame(['has_data' => true, 'reported' => ['clicks', 'conversions', 'impressions', 'revenue', 'spend']], $data['providers']['meta']);
        $this->assertSame(['has_data' => false, 'reported' => []], $data['providers']['tiktok'], 'a platform with nothing synced is not known, not unsupported');
        $this->assertArrayNotHasKey('google', $data['providers'], 'another project\'s account never appears');

        $catalog = collect($this->actingAs($this->owner)->getJson("/api/v1/projects/{$this->project->id}/automation/catalog")->assertOk()->json('data.metrics'))->keyBy('key');
        $this->assertSame(['revenue', 'spend'], $catalog['roas']['needs']);
        $this->assertSame([], $catalog['age_days']['needs']);
    }

    public function test_the_scheduler_runs_due_enabled_rules_and_books_the_next_run(): void
    {
        $on = $this->rule()->json('data.id');
        $off = $this->rule(['name' => 'Off', 'enabled' => false])->json('data.id');
        AutomationRule::withoutGlobalScopes()->whereKey($on)->update(['next_run_at' => Carbon::now()->subMinute()]);

        $this->artisan('automation:evaluate')->assertSuccessful();

        $rule = AutomationRule::withoutGlobalScopes()->find($on);
        $this->assertNotNull($rule->last_run_at);
        $this->assertTrue($rule->next_run_at->isFuture());
        $this->assertNull(AutomationRule::withoutGlobalScopes()->find($off)->last_run_at);
    }

    /**
     * OPS-V2-AUTOMATION-BOARD-001 — each rule's card on the board draws what the rule did: its last real runs (a dry run is not
     * one), the changes it executed this week, and the requests that still wait for a person.
     */
    public function test_each_rule_carries_its_recent_runs_what_it_executed_and_what_waits(): void
    {
        $asks = $this->rule(['name' => 'Asks'])->json('data.id');
        // Another campaign, so the two rules never meet on one object (a newer automatic request supersedes an older pending one).
        $acts = $this->rule(['name' => 'Acts', 'mode' => 'auto', 'scope' => ['campaign_ids' => [$this->c['Winner']->id]], 'conditions' => [
            ['metric' => 'spend', 'operator' => 'gt', 'value' => 500, 'window_days' => 3],
            ['metric' => 'roas', 'operator' => 'gt', 'value' => 3, 'window_days' => 3],
        ]])->json('data.id');
        $quiet = $this->rule(['name' => 'Quiet', 'conditions' => [['metric' => 'spend', 'operator' => 'gt', 'value' => 99999, 'window_days' => 3]]])->json('data.id');

        $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$asks}/dry-run")->assertOk();
        $this->runRule($asks)->assertOk();
        $this->runRule($acts)->assertOk();
        $this->runRule($quiet)->assertOk();

        $rules = collect($this->actingAs($this->owner)->getJson("/api/v1/projects/{$this->project->id}/automation/rules")->assertOk()->json('data.rules'))->keyBy('id');

        $this->assertSame(['runs' => ['proposed'], 'executed_7d' => 0, 'waiting' => 1], $rules[$asks]['activity']);
        $this->assertSame(['runs' => ['executed'], 'executed_7d' => 1, 'waiting' => 0], $rules[$acts]['activity']);
        $this->assertSame(['runs' => ['none'], 'executed_7d' => 0, 'waiting' => 0], $rules[$quiet]['activity']);
    }

    /**
     * OPS-V2-RULE-PREVIEW-001 — «لو شُغّلت الآن»: the builder's rule, before it is saved and with no name yet, is judged exactly as a
     * dry run judges it, and nothing is written — no rule, no run, no request.
     */
    public function test_a_rule_not_yet_saved_is_previewed_like_a_dry_run_and_nothing_is_written(): void
    {
        $res = $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/preview", [
            'name' => '', 'enabled' => true, 'mode' => 'auto', 'level' => 'campaign', 'logic' => 'all',
            'conditions' => [
                ['metric' => 'spend', 'operator' => 'gt', 'value' => 500, 'window_days' => 3],
                ['metric' => 'roas', 'operator' => 'lt', 'value' => 3, 'window_days' => 3],
            ],
            'action' => ['type' => 'pause'], 'schedule' => ['frequency' => 'hourly', 'timezone' => 'Asia/Riyadh'], 'cooldown_hours' => 24,
        ])->assertOk();
        $by = collect($res->json('data.results'))->keyBy('name');

        $this->assertTrue($by['Loser']['matched']);
        $this->assertSame('would_pause', $by['Loser']['status']);
        $this->assertEqualsWithDelta(1.5, $by['Loser']['metrics']['roas@3d'], 0.001);
        $this->assertFalse($by['Winner']['matched']);
        $this->assertSame(0, AutomationRule::withoutGlobalScopes()->count());
        $this->assertSame(0, AutomationRuleRun::withoutGlobalScopes()->count());
        $this->assertSame(0, AutomationRuleAction::withoutGlobalScopes()->count());
        $this->assertSame(0, ActionProposal::withoutGlobalScopes()->count());
        $this->assertSame(0, $this->executor->calls);
    }

    public function test_a_rule_never_reaches_another_project(): void
    {
        $other = Project::create(['client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Other', 'status' => 'active']);
        $acct = $this->account($other, 'meta', 'act_2');
        $foreign = $this->campaign($other, $acct, 'Foreign loser', 600, 900);
        $id = $this->rule(['scope' => ['campaign_ids' => [$foreign->id]]])->json('data.id');

        $res = $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/dry-run")->assertOk();

        $this->assertSame([], $res->json('data.results'));
        $this->actingAs($this->owner)->getJson("/api/v1/projects/{$other->id}/automation/rules")->assertOk()->assertJsonCount(0, 'data.rules');
    }

    public function test_writing_rules_needs_the_change_s_own_permission_and_auto_needs_ai_manage(): void
    {
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'M', 'slug' => 'm']);
        $role->givePermissionTo(...Permission::whereNotIn('key', ['campaigns.pause', 'ai.manage'])->pluck('key')->all());
        $user = $this->member('m@a.test', $role);

        $this->actingAs($user)->postJson("/api/v1/projects/{$this->project->id}/automation/rules", [
            'name' => 'x', 'enabled' => true, 'mode' => 'recommend', 'level' => 'campaign', 'logic' => 'all',
            'conditions' => [['metric' => 'spend', 'operator' => 'gt', 'value' => 1, 'window_days' => 3]],
            'action' => ['type' => 'pause'], 'schedule' => ['frequency' => 'hourly'], 'cooldown_hours' => 24,
        ])->assertForbidden();

        $this->actingAs($user)->postJson("/api/v1/projects/{$this->project->id}/automation/rules", [
            'name' => 'x', 'enabled' => true, 'mode' => 'monitor', 'level' => 'campaign', 'logic' => 'all',
            'conditions' => [['metric' => 'spend', 'operator' => 'gt', 'value' => 1, 'window_days' => 3]],
            'action' => ['type' => 'pause'], 'schedule' => ['frequency' => 'hourly'], 'cooldown_hours' => 24,
        ])->assertCreated();
    }

    public function test_the_summary_and_the_change_log_say_what_happened(): void
    {
        $id = $this->rule()->json('data.id');
        $this->runRule($id);
        $this->actingAs($this->owner)->postJson("/api/v1/projects/{$this->project->id}/automation/rules/{$id}/toggle", ['enabled' => false])->assertOk();

        $this->actingAs($this->owner)->getJson("/api/v1/projects/{$this->project->id}/automation/summary")
            ->assertOk()->assertJsonPath('data.all', 1)->assertJsonPath('data.turn_off', 1)->assertJsonPath('data.awaiting_approval', 1)->assertJsonPath('data.rules_disabled', 1);
        $log = $this->actingAs($this->owner)->getJson("/api/v1/projects/{$this->project->id}/automation/change-log")->assertOk()->json('data.changes');
        $this->assertEqualsCanonicalizing(['automation.rule.disabled', 'automation.rule.created'], array_column($log, 'action'));
        $this->actingAs($this->owner)->getJson("/api/v1/projects/{$this->project->id}/automation/actions")->assertOk()->assertJsonPath('data.actions.0.status', 'proposed');
    }

    public function test_the_builder_lists_only_this_project_s_bound_objects(): void
    {
        $other = Project::create(['client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Other', 'status' => 'active']);
        $this->campaign($other, $this->account($other, 'meta', 'act_9'), 'Foreign', 1, 1);

        $data = $this->actingAs($this->owner)->getJson("/api/v1/projects/{$this->project->id}/automation/targets")->assertOk()->json('data');

        $this->assertSame(['Loser', 'Tiny', 'Winner'], array_column($data['campaigns'], 'name'));
        $this->assertSame(['act_1'], array_column($data['accounts'], 'name'));

        // A store bound to the project is not an advertising account a rule can act on.
        $store = $this->account($this->project, 'salla', 'store_1');
        $store->forceFill(['account_type' => 'store'])->save();
        $data = $this->actingAs($this->owner)->getJson("/api/v1/projects/{$this->project->id}/automation/targets")->assertOk()->json('data');
        $this->assertSame(['act_1'], array_column($data['accounts'], 'name'));
    }

    public function test_a_condition_value_must_fit_its_metric(): void
    {
        $this->rule(['conditions' => [['metric' => 'delivery_status', 'operator' => 'gt', 'value' => 'active', 'window_days' => 1]]])->assertStatus(422);
        $this->rule(['action' => ['type' => 'budget_decrease']])->assertStatus(422);
    }

    private function approver(): User
    {
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Approver', 'slug' => 'approver-'.uniqid()]);
        $role->givePermissionTo(...Permission::pluck('key')->all());

        return $this->member('approver-'.uniqid().'@a.test', $role);
    }

    /** More delivered days for an ad, days back from today. @param list<int> $days */
    private function adDays(ExternalAd $ad, array $days): void
    {
        foreach ($days as $d) {
            EntityDailyMetric::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->meta->id, 'provider' => 'meta',
                'entity_type' => EntityDailyMetric::AD, 'entity_id' => $ad->id, 'external_entity_id' => $ad->external_id,
                'external_campaign_id' => $ad->external_campaign_id, 'external_ad_set_id' => $ad->external_ad_set_id,
                'metric_date' => Carbon::now('Asia/Riyadh')->subDays($d)->toDateString(), 'project_currency' => 'USD',
                'spend' => 50, 'revenue' => 50, 'impressions' => 1000, 'clicks' => 10, 'conversions' => 1,
            ]);
        }
    }

    private function adSet(ExternalCampaign $campaign, string $externalId, float $budget, string $status = 'active'): ExternalAdSet
    {
        return ExternalAdSet::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_campaign_id' => $campaign->id,
            'provider' => 'meta', 'external_id' => $externalId, 'name' => 'Set '.$externalId, 'status' => $status, 'currency' => 'USD', 'daily_budget' => $budget,
        ]);
    }

    /** One Meta ad under the «Loser» campaign, with three days of ad-grain figures. */
    private function ad(string $name, float $spend, float $revenue, string $status = 'active'): ExternalAd
    {
        $campaign = $this->c['Loser'];
        $set = ExternalAdSet::withoutGlobalScopes()->firstOrCreate(
            ['project_id' => $this->project->id, 'external_campaign_id' => $campaign->id],
            ['tenant_id' => $this->tenant->id, 'provider' => 'meta', 'external_id' => 'set_'.$campaign->external_id, 'name' => 'Set', 'status' => 'active', 'currency' => 'USD'],
        );
        $ad = ExternalAd::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_ad_set_id' => $set->id, 'external_campaign_id' => $campaign->id,
            'provider' => 'meta', 'external_id' => (string) random_int(1000000, 9999999), 'name' => $name, 'status' => $status,
        ]);
        foreach ([1, 2, 3] as $d) {
            EntityDailyMetric::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->meta->id, 'provider' => 'meta',
                'entity_type' => EntityDailyMetric::AD, 'entity_id' => $ad->id, 'external_entity_id' => $ad->external_id,
                'external_campaign_id' => $campaign->id, 'external_ad_set_id' => $set->id,
                'metric_date' => Carbon::now('Asia/Riyadh')->subDays($d)->toDateString(), 'project_currency' => 'USD',
                'spend' => $spend / 3, 'revenue' => $revenue / 3, 'impressions' => 10000, 'clicks' => 100, 'conversions' => 2,
            ]);
        }

        return $ad;
    }

    private function member(string $email, Role $role): User
    {
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123']);
        $this->grantMembership($user, $this->tenant);
        $user->assignRole($role);

        return $user;
    }

    private function account(Project $project, string $provider, string $externalId): ExternalAccount
    {
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: $provider, tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: $provider.uniqid());
        $account = ExternalAccount::create(['tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => $provider, 'account_type' => 'ad_account', 'external_id' => $externalId, 'name' => $externalId, 'status' => 'active', 'currency' => 'USD']);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'external_account_id' => $account->id, 'provider' => $provider, 'purpose' => 'ads', 'is_active' => true]);

        return $account;
    }

    private function campaign(Project $project, ExternalAccount $account, string $name, float $spend, float $revenue): ExternalCampaign
    {
        $c = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'external_account_id' => $account->id, 'provider' => 'meta',
            'external_id' => (string) random_int(100000, 999999), 'name' => $name, 'status' => 'active', 'currency' => 'USD', 'daily_budget' => 100,
            'starts_at' => Carbon::now()->subDays(20),
        ]);
        foreach ([1, 2, 3] as $d) {
            foreach (['spend' => $spend / 3, 'revenue' => $revenue / 3, 'impressions' => 10000, 'clicks' => 100, 'conversions' => 2] as $k => $v) {
                DailyMetric::withoutGlobalScopes()->create([
                    'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'external_account_id' => $account->id,
                    'external_campaign_id' => $c->id, 'provider' => 'meta', 'metric_key' => $k, 'metric_date' => Carbon::now('Asia/Riyadh')->subDays($d)->toDateString(), 'value' => $v,
                ]);
            }
        }

        return $c;
    }
}
