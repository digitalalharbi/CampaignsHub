<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Funding\Models\FundingMonthSummary;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Funding\Services\FundingMonth;
use App\Domains\Funding\Services\FundingSpendRefresher;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationCredential;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Metrics\Services\HistoricalBackfillPlanner;
use App\Domains\Projects\Models\Project;
use Database\Seeders\MetricDefinitionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/**
 * HISTORY-FLOOR-PROJECT-001 and FUNDING-MONTH-RESTATE-001 — the two disagreements read on Production on 2027-01-01 between a fixed
 * month's remaining and what the next month carried in: a budget whose start a backfill moved forward, and a month fixed while one
 * re-linked account was counted twice.
 */
final class FundingYearHistoryRepairTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-31 12:00', 'Asia/Riyadh'));
        $this->seed(MetricDefinitionSeeder::class);
        $this->bootFunding();
        Queue::fake();
    }

    private function row(Project $p, ExternalAccount $a, string $day, float $usd): void
    {
        $c = ExternalCampaign::query()->where('external_account_id', $a->id)->first() ?? tap(new ExternalCampaign, fn ($c) => $c->forceFill([
            'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $p->id, 'external_account_id' => $a->id,
            'provider' => $a->provider, 'external_id' => 'c-'.$a->id, 'name' => 'c', 'status' => 'active'])->save());
        DailyMetric::withoutGlobalScopes()->create(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $p->id,
            'external_account_id' => $a->id, 'external_campaign_id' => $c->id, 'provider' => $a->provider, 'metric_key' => 'spend',
            'metric_date' => $day, 'value' => $usd * 3.75, 'original_amount' => $usd, 'original_currency' => 'USD', 'project_currency' => 'SAR', 'exchange_rate' => 3.75]);
    }

    private function adAccount(string $provider, string $externalId): ExternalAccount
    {
        $credential = new IntegrationCredential(['provider' => $provider, 'credential_scope' => 'project_only', 'credential_type' => 'oauth', 'status' => 'active']);
        $credential->setPayload('t');
        $credential->save();
        $conn = ProviderConnection::create(['credential_id' => $credential->id, 'provider' => $provider, 'connection_name' => 'c-'.uniqid(), 'scope' => 'project_only', 'status' => 'connected']);

        return tap(new ExternalAccount, fn ($a) => $a->forceFill(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'provider_connection_id' => $conn->getKey(),
            'provider' => $provider, 'account_type' => 'ad_account', 'external_id' => $externalId, 'name' => $externalId, 'status' => 'active', 'currency' => 'USD', 'last_synced_at' => now()])->save());
    }

    private function pay(Project $p, float $amount, string $day): void
    {
        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/payments', ['client_workspace_id' => $p->client_workspace_id, 'project_id' => $p->id,
            'amount' => $amount, 'paid_on' => $day, 'reference' => 'T', 'idempotency_key' => (string) Str::uuid()])->assertCreated();
        $this->holdingTenant((string) $this->tenant->id);
    }

    /** @return array{0: Project, 1: ExternalAccount, 2: ExternalAccount} snapchat from 4 November, meta from 8 November; paid on 10 November */
    private function twoAccounts(): array
    {
        $p = $this->newProject('Palm', 'Palm');
        $snap = $this->adAccount('snapchat', 'snap-1');
        $meta = $this->adAccount('meta', 'act_9');
        $this->row($p, $snap, '2026-11-04', 100);
        $this->row($p, $snap, '2026-11-20', 100);
        $this->row($p, $meta, '2026-11-08', 100);
        $this->pay($p, 10_000, '2026-11-10');

        return [$p, $snap, $meta];
    }

    private function funding(Project $p): ProjectFunding
    {
        return ProjectFunding::query()->where('project_id', $p->id)->firstOrFail();
    }

    public function test_the_floor_is_the_projects_first_spend_not_the_first_planned_accounts(): void
    {
        [$p, , $meta] = $this->twoAccounts();
        app(HistoricalBackfillPlanner::class)->create($meta, (string) $p->id, Carbon::parse('2026-01-01'));

        $this->assertSame('2026-11-04', DB::table('project_history_floors')->where('project_id', $p->id)->value('floor_date'));
        $this->assertSame('2026-11-04', app(FundingSpendRefresher::class)->countsFrom($this->funding($p))?->toDateString());
        $this->assertSame(1125.0, (float) app(FundingBalance::class)->of($this->funding($p))['spent']);
    }

    public function test_a_wrong_floor_is_reported_then_corrected_for_one_project_and_can_be_put_back(): void
    {
        [$p, $snap] = $this->twoAccounts();
        DB::table('project_history_floors')->insert(['project_id' => $p->id, 'tenant_id' => $this->tenant->id, 'floor_date' => '2026-11-08', 'created_at' => now(), 'updated_at' => now()]);
        // A day the backfill fetched after the floor was written is never taken for the budget's start.
        Carbon::setTestNow(now()->addHour());
        $this->row($p, $snap, '2026-03-01', 500);
        $spent = fn (): float => (float) app(FundingBalance::class)->of($this->funding($p))['spent'];
        $this->assertSame(750.0, $spent(), 'the defect: 4 November is missing');

        $this->artisan('funding:history-floor')->expectsOutputToContain('should_be=2026-11-04')->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);
        $this->assertSame(750.0, $spent(), 'a dry run writes nothing');
        $this->artisan('funding:history-floor', ['--apply' => true])->assertExitCode(2);

        $this->artisan('funding:history-floor', ['--apply' => true, '--project' => $p->id])->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);
        $this->assertSame(1125.0, $spent());
        $this->assertDatabaseHas('audit_logs', ['action' => 'funding.history_floor_corrected', 'tenant_id' => $this->tenant->id]);

        $this->artisan('funding:history-floor', ['--revert' => true, '--project' => $p->id])->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);
        $this->assertSame(750.0, $spent());
    }

    public function test_a_floor_a_fixed_month_contradicts_is_never_written(): void
    {
        [$p] = $this->twoAccounts();
        DB::table('project_history_floors')->insert(['project_id' => $p->id, 'tenant_id' => $this->tenant->id, 'floor_date' => '2026-11-08', 'created_at' => now(), 'updated_at' => now()]);
        $this->assertTrue(app(FundingMonth::class)->freeze($this->funding($p), '2026-11'));

        $this->artisan('funding:history-floor', ['--apply' => true, '--project' => $p->id])->assertFailed();
        $this->assertSame('2026-11-08', DB::table('project_history_floors')->where('project_id', $p->id)->value('floor_date'));
    }

    /** November fixed with 1–2 November of one Meta account under two rows ($20 twice), then the ledger corrected. */
    private function fixedTwice(): Project
    {
        $p = $this->newProject('NASEL', 'NASEL');
        $old = $this->adAccount('meta', 'act_1');
        $new = $this->adAccount('meta', 'act_1');
        foreach (['2026-11-01', '2026-11-02'] as $day) {
            $this->row($p, $old, $day, 20);
            $this->row($p, $new, $day, 20);
        }
        $this->row($p, $new, '2026-11-03', 10);
        $this->pay($p, 1_000, '2026-11-01');
        app(FundingSpendRefresher::class)->refresh($this->funding($p));
        $figures = app(FundingMonth::class)->figures($this->funding($p), '2026-11');
        $this->assertSame(187.5, $figures['spent']);
        $wrong = ['spent' => 337.5, 'remaining_end' => 662.5, 'by_platform' => [['provider' => 'meta', 'spent' => 337.5, 'own' => [['currency' => 'USD', 'amount' => 90.0]]]]] + $figures;
        FundingMonthSummary::query()->create(['tenant_id' => $this->tenant->id, 'project_id' => $p->id, 'month' => '2026-11', 'figures' => $wrong]);

        return $p;
    }

    public function test_a_month_fixed_with_an_account_counted_twice_is_restated_beside_the_fixed_row_and_reversible(): void
    {
        $p = $this->fixedTwice();
        $read = fn (): array => app(FundingMonth::class)->read($this->funding($p), '2026-11');

        $this->artisan('funding:restate-month', ['--month' => '2026-11'])->expectsOutputToContain('state=provable')->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);
        $this->assertSame(337.5, (float) $read()['spent'], 'a dry run writes nothing');

        $this->artisan('funding:restate-month', ['--month' => '2026-11', '--apply' => true, '--project' => $p->id])->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);
        $this->assertSame(187.5, (float) $read()['spent']);
        $this->assertTrue($read()['fixed']);
        $this->assertNotNull($read()['restated_at']);
        $dec = $read()['remaining_end'];
        $this->assertSame((float) $dec, (float) app(FundingMonth::class)->read($this->funding($p), '2026-12')['remaining_start'], 'the next month carries in exactly what this one left');
        $this->assertSame(337.5, (float) FundingMonthSummary::query()->firstOrFail()->figures['spent'], 'the fixed row itself is untouched');

        $this->artisan('funding:restate-month', ['--month' => '2026-11', '--revert' => true, '--project' => $p->id])->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);
        $this->assertSame(337.5, (float) $read()['spent']);
    }

    public function test_a_platforms_own_later_change_is_reported_and_never_restated(): void
    {
        $p = $this->newProject('Late', 'Late');
        $a = $this->adAccount('meta', 'act_5');
        $this->row($p, $a, '2026-11-05', 100);
        $this->pay($p, 1_000, '2026-11-01');
        $this->assertTrue(app(FundingMonth::class)->freeze($this->funding($p), '2026-11'));
        DailyMetric::withoutGlobalScopes()->where('project_id', $p->id)->update(['original_amount' => 60, 'value' => 225]);
        app(FundingSpendRefresher::class)->refresh($this->funding($p));

        $this->artisan('funding:restate-month', ['--month' => '2026-11', '--apply' => true, '--project' => $p->id])->expectsOutputToContain('spend_changed_meta')->assertFailed();
        $this->assertSame(0, DB::table('funding_month_restatements')->count());
    }
}
