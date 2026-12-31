<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingSpendRefresher;
use App\Domains\Funding\Services\ProjectHistoryFloor;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Metrics\Jobs\HistoricalBackfillJob;
use App\Domains\Metrics\Jobs\SyncAccountMetricsJob;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Metrics\Models\HistoricalBackfill;
use App\Domains\Metrics\Models\HistoricalBackfillWindow;
use App\Domains\Metrics\Models\MetricSyncRun;
use App\Domains\Metrics\Services\AccountMetricsSyncer;
use App\Domains\Metrics\Services\HistoricalBackfillPlanner;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Queue\TimeoutExceededException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * HISTORY-BACKFILL-001 — the plan reads only what is OLDER than what is stored, newest window first; a second plan never
 * re-reads a settled window; «unavailable» is never counted as read or as zero; a project's budgets keep counting from where
 * they always counted once older days arrive; and a paused or no-longer-authorised backfill fetches nothing.
 */
final class HistoricalBackfillTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Project $project;

    private ExternalAccount $account;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create(['name' => 'Agency', 'slug' => 'ag-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);

        $workspace = ClientWorkspace::create([
            'tenant_id' => $this->tenant->id, 'name' => 'W', 'slug' => 'w-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active',
        ]);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $workspace->id, 'name' => 'P', 'status' => 'active']);

        $connection = app(TokenVault::class)->open(
            tenantId: $this->tenant->id, provider: 'meta', tokens: new OAuthTokens('tok-test-0000', null, null),
            connectionName: 'Meta', credentialType: 'api_key',
        );
        $this->account = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->getKey(), 'provider' => 'meta',
            'account_type' => 'ad_account', 'external_id' => 'act_1', 'name' => 'A', 'currency' => 'USD', 'status' => 'active',
            'discovered_at' => Carbon::now(),
        ]);
        ProjectIntegrationBinding::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $workspace->id, 'project_id' => $this->project->id,
            'external_account_id' => $this->account->id, 'provider' => 'meta', 'purpose' => 'advertising',
            'is_active' => true, 'campaign_management_enabled' => true,
        ]);
    }

    private function day(int $ago): string
    {
        return Carbon::today('Asia/Riyadh')->subDays($ago)->toDateString();
    }

    private function spend(int $ago, float $amount = 10): void
    {
        DailyMetric::query()->updateOrCreate(
            ['project_id' => $this->project->id, 'external_account_id' => $this->account->id, 'external_campaign_id' => '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
                'metric_key' => 'spend', 'metric_date' => $this->day($ago), 'attribution_window' => 'default'],
            ['provider' => 'meta', 'value' => $amount, 'original_amount' => $amount, 'original_currency' => 'USD', 'project_currency' => 'USD'],
        );
    }

    public function test_the_plan_covers_only_days_before_the_first_stored_day_newest_window_first(): void
    {
        $this->spend(60);
        $planner = app(HistoricalBackfillPlanner::class);

        $plan = $planner->preview($this->account, (string) $this->project->id, Carbon::parse($this->day(150)));

        $this->assertNotNull($plan);
        $this->assertSame($this->day(61), $plan['to'], 'nothing from the first stored day onward is re-read');
        $this->assertSame($this->day(150), $plan['from']);
        $this->assertSame($this->day(61), $plan['windows'][0][1], 'the newest window comes first');
        $last = end($plan['windows']);
        $this->assertSame($this->day(150), $last[0]);

        // The windows tile the range exactly: no gap and no overlap.
        $covered = 0;
        foreach ($plan['windows'] as [$f, $t]) {
            $covered += (int) Carbon::parse($f)->diffInDays(Carbon::parse($t)) + 1;
        }
        $this->assertSame(90, $covered);
    }

    public function test_nothing_older_means_no_plan(): void
    {
        $this->spend(400);

        $this->assertNull(app(HistoricalBackfillPlanner::class)->preview($this->account, (string) $this->project->id, Carbon::parse($this->day(200))));
    }

    public function test_creating_a_plan_is_idempotent_and_records_the_floor(): void
    {
        $this->spend(60);
        $planner = app(HistoricalBackfillPlanner::class);

        $a = $planner->create($this->account, (string) $this->project->id, Carbon::parse($this->day(150)));
        $b = $planner->create($this->account, (string) $this->project->id, Carbon::parse($this->day(150)));

        $this->assertNotNull($a);
        $this->assertSame($a->id, $b->id, 'an open backfill is returned as it is');
        $this->assertSame(1, HistoricalBackfill::withoutGlobalScopes()->count());
        $this->assertSame($this->day(60), DB::table('project_history_floors')->where('project_id', $this->project->id)->value('floor_date'));
    }

    public function test_a_settled_window_is_not_planned_again_and_unavailable_is_not_counted_as_read(): void
    {
        $this->spend(60);
        $planner = app(HistoricalBackfillPlanner::class);
        $first = $planner->create($this->account, (string) $this->project->id, Carbon::parse($this->day(150)));
        $first->forceFill(['status' => 'completed'])->save();

        $windows = HistoricalBackfillWindow::withoutGlobalScopes()->where('backfill_id', $first->id)->orderByDesc('window_to')->get();
        $windows[0]->forceFill(['status' => HistoricalBackfillWindow::DONE])->save();
        $windows[1]->forceFill(['status' => HistoricalBackfillWindow::UNAVAILABLE])->save();
        $windows[2]->forceFill(['status' => HistoricalBackfillWindow::FAILED])->save();

        $second = $planner->create($this->account, (string) $this->project->id, Carbon::parse($this->day(150)));
        $this->assertNotNull($second);
        $again = HistoricalBackfillWindow::withoutGlobalScopes()->where('backfill_id', $second->id)->get();
        $this->assertCount(1, $again, 'only the failed window is planned again; done and unavailable are settled');
        $this->assertSame($windows[2]->window_from->toDateString(), $again[0]->window_from->toDateString());

        $coverage = $planner->coverage($this->account, (string) $this->project->id);
        $this->assertSame(30, $coverage['unavailable_days']);
        $this->assertSame(30, $coverage['days']['done']);
        $this->assertSame(0, $coverage['days']['empty']);
        // done (30) of askable (30 done + 30 failed + 30 pending); the 30 unavailable days are in neither part.
        $this->assertEqualsWithDelta(33.3, $coverage['completeness_pct'], 0.1);
    }

    public function test_an_open_budget_keeps_counting_from_the_first_day_it_always_counted(): void
    {
        $this->spend(60);
        $funding = new ProjectFunding;
        $funding->project_id = $this->project->id;
        $funding->starts_on = null;
        $refresher = app(FundingSpendRefresher::class);

        $this->assertSame($this->day(60), $refresher->countsFrom($funding)?->toDateString());

        // Older days arrive, and a floor is recorded: the budget does not start counting earlier.
        $this->spend(120, 500);
        app(ProjectHistoryFloor::class)->ensure((string) $this->tenant->id, (string) $this->project->id, $this->day(60));

        $this->assertSame($this->day(60), $refresher->countsFrom($funding)?->toDateString());
    }

    public function test_a_second_floor_never_moves_the_first(): void
    {
        $floor = app(ProjectHistoryFloor::class);
        $floor->ensure((string) $this->tenant->id, (string) $this->project->id, $this->day(60));
        $floor->ensure((string) $this->tenant->id, (string) $this->project->id, $this->day(10));

        $this->assertSame([(string) $this->project->id => $this->day(60)], $floor->forProjects([(string) $this->project->id]));
    }

    public function test_clamp_only_moves_a_first_day_that_lies_before_the_floor(): void
    {
        $this->assertSame('2026-10-11', ProjectHistoryFloor::clamp('2026-05-07', '2026-10-11'));
        $this->assertSame('2026-11-01', ProjectHistoryFloor::clamp('2026-11-01', '2026-10-11'));
        $this->assertNull(ProjectHistoryFloor::clamp(null, '2026-10-11'));
        $this->assertSame('2026-05-07', ProjectHistoryFloor::clamp('2026-05-07', null));
    }

    public function test_a_paused_backfill_fetches_nothing_and_queues_nothing(): void
    {
        $this->spend(60);
        $backfill = app(HistoricalBackfillPlanner::class)->create($this->account, (string) $this->project->id, Carbon::parse($this->day(150)));
        $backfill->forceFill(['status' => 'paused'])->save();
        Queue::fake();

        (new HistoricalBackfillJob((string) $backfill->id))->handle(
            app(AccountMetricsSyncer::class),
            app(TenantContext::class),
            app(AccountAssignment::class),
        );

        Queue::assertNothingPushed();
        $this->assertSame(0, DB::table('metric_sync_runs')->count());
        $this->assertSame(0, HistoricalBackfillWindow::withoutGlobalScopes()->where('status', '!=', HistoricalBackfillWindow::PENDING)->count());
    }

    public function test_a_backfill_for_an_account_that_is_no_longer_assigned_pauses_and_fetches_nothing(): void
    {
        $this->spend(60);
        $backfill = app(HistoricalBackfillPlanner::class)->create($this->account, (string) $this->project->id, Carbon::parse($this->day(150)));
        ProjectIntegrationBinding::withoutGlobalScopes()->where('external_account_id', $this->account->id)->update(['is_active' => false]);
        Queue::fake();

        (new HistoricalBackfillJob((string) $backfill->id))->handle(
            app(AccountMetricsSyncer::class),
            app(TenantContext::class),
            app(AccountAssignment::class),
        );

        $this->assertSame('paused', $backfill->fresh()->status);
        $this->assertSame('account_not_actively_assigned', $backfill->fresh()->meta['paused_reason']);
        $this->assertSame(0, DB::table('metric_sync_runs')->count());
    }

    public function test_the_job_runs_on_its_own_queue_never_the_sync_queue(): void
    {
        $this->assertSame('backfill', (new HistoricalBackfillJob('x'))->queue);
    }

    // ── HISTORY-YEAR-001 — a whole year on request, on the history queue ───────────────────────────

    private function request(string $from, string $to): ?array
    {
        return app(HistoricalBackfillPlanner::class)->request($this->account, (string) $this->project->id, Carbon::parse($from), Carbon::parse($to));
    }

    /** @return list<array{0: string, 1: string}> */
    private function windows(): array
    {
        return HistoricalBackfillWindow::withoutGlobalScopes()->orderBy('window_from')->get()
            ->map(static fn (HistoricalBackfillWindow $w): array => [$w->window_from->toDateString(), $w->window_to->toDateString()])->all();
    }

    public function test_a_year_long_sync_leaves_the_sync_queue_for_the_history_queue_in_pieces_of_thirty_days(): void
    {
        Queue::fake();
        // 2026-12-31: TikTok refuses a daily report over 30 days, and nine months of Snapchat held every client's sync back.
        (new SyncAccountMetricsJob((string) $this->account->id, $this->day(273), $this->day(1), ['manual' => true]))
            ->handle(app(AccountMetricsSyncer::class), app(TenantContext::class), app(AccountAssignment::class));

        Queue::assertPushedOn('backfill', HistoricalBackfillJob::class);
        $this->assertDatabaseCount('metric_sync_runs', 0);
        $windows = $this->windows();
        $this->assertSame($this->day(273), $windows[0][0]);
        $this->assertSame($this->day(1), end($windows)[1]);
        foreach ($windows as $i => [$f, $t]) {
            $this->assertLessThanOrEqual(30, (int) Carbon::parse($f)->diffInDays(Carbon::parse($t)) + 1);
            if ($i > 0) {
                $this->assertSame(Carbon::parse($windows[$i - 1][1])->addDay()->toDateString(), $f, 'no gap and no overlap');
            }
        }
    }

    public function test_the_first_sync_window_is_still_an_ordinary_sync(): void
    {
        $this->assertFalse(SyncAccountMetricsJob::isHistory(Carbon::parse($this->day(30)), Carbon::parse($this->day(0))));
        $this->assertTrue(SyncAccountMetricsJob::isHistory(Carbon::parse($this->day(31)), Carbon::parse($this->day(0))));
    }

    public function test_a_requested_period_reads_stored_and_settled_days_again_and_records_the_floor(): void
    {
        $this->spend(100);
        $first = $this->request($this->day(40), $this->day(11));
        $this->assertNotNull($first);
        HistoricalBackfillWindow::withoutGlobalScopes()->update(['status' => HistoricalBackfillWindow::DONE]);
        $first['backfill']->forceFill(['status' => 'completed'])->save();

        $again = $this->request($this->day(40), $this->day(11));

        $this->assertNotNull($again);
        $this->assertTrue($again['dispatch']);
        $this->assertSame(1, $again['windows'], 'the person named these days, so they are read again');
        $this->assertSame($this->day(100), app(ProjectHistoryFloor::class)->forProjects([(string) $this->project->id])[(string) $this->project->id]);
    }

    public function test_a_second_request_joins_the_open_backfill_and_starts_no_second_chain(): void
    {
        $first = $this->request($this->day(40), $this->day(11));
        $second = $this->request($this->day(160), $this->day(131));
        $same = $this->request($this->day(40), $this->day(11));

        $this->assertNotNull($first);
        $this->assertNotNull($second);
        $this->assertNotNull($same);
        $this->assertTrue($first['dispatch']);
        $this->assertFalse($second['dispatch']);
        $this->assertSame((string) $first['backfill']->id, (string) $second['backfill']->id);
        $this->assertSame([1, 0], [$second['windows'], $same['windows']]);
        $this->assertSame([[$this->day(160), $this->day(131)], [$this->day(40), $this->day(11)]], $this->windows());
    }

    public function test_a_settled_window_of_an_open_backfill_is_opened_again_when_its_days_are_asked_for(): void
    {
        $asked = $this->request($this->day(40), $this->day(11));
        $this->assertNotNull($asked);
        $this->request($this->day(160), $this->day(131));
        HistoricalBackfillWindow::withoutGlobalScopes()->whereDate('window_from', $this->day(40))->update(['status' => HistoricalBackfillWindow::DONE]);

        $again = $this->request($this->day(40), $this->day(11));

        $this->assertSame(1, $again['windows'] ?? null);
        $this->assertCount(2, $this->windows());
        $this->assertSame(2, HistoricalBackfillWindow::withoutGlobalScopes()->where('status', HistoricalBackfillWindow::PENDING)->count());
    }

    public function test_a_window_that_times_out_is_split_and_the_backfill_goes_on(): void
    {
        Queue::fake();
        $asked = $this->request($this->day(40), $this->day(11));
        $this->assertNotNull($asked);
        HistoricalBackfillWindow::withoutGlobalScopes()->update(['status' => HistoricalBackfillWindow::RUNNING]);
        $asked['backfill']->forceFill(['status' => 'running'])->save();

        (new HistoricalBackfillJob((string) $asked['backfill']->id))->failed(new TimeoutExceededException('timed out'));

        $this->assertSame([[$this->day(40), $this->day(26)], [$this->day(25), $this->day(11)]], $this->windows());
        $this->assertSame(2, HistoricalBackfillWindow::withoutGlobalScopes()->where('status', HistoricalBackfillWindow::PENDING)->count());
        Queue::assertPushed(HistoricalBackfillJob::class, 1);
    }

    public function test_every_bound_account_is_planned_from_a_day_and_a_dry_run_writes_nothing(): void
    {
        Queue::fake();
        $this->spend(20);

        $this->artisan('history:backfill-all', ['--from' => $this->day(100)])->assertSuccessful();
        $this->assertDatabaseCount('historical_backfills', 0);

        $this->artisan('history:backfill-all', ['--from' => $this->day(100), '--apply' => true])->assertSuccessful();
        $windows = $this->windows();
        $this->assertSame([$this->day(100), $this->day(21)], [$windows[0][0], end($windows)[1]]);
        Queue::assertPushedOn('backfill', HistoricalBackfillJob::class);
    }

    public function test_metric_runs_left_running_by_a_dead_worker_are_closed(): void
    {
        $run = new MetricSyncRun;
        $run->forceFill(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id,
            'provider' => 'meta', 'status' => 'running', 'window_start' => $this->day(9), 'window_end' => $this->day(1), 'started_at' => now()->subHours(2)])->save();

        $this->artisan('integrations:close-abandoned-runs', ['--apply' => true])->assertSuccessful();

        $this->assertSame('failed', $run->refresh()->status);
        $this->assertNotNull($run->finished_at);
    }
}
