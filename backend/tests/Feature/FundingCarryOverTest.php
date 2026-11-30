<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Metrics\Models\CurrencyRate;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Ramsey\Uuid\Uuid;
use Tests\TestCase;

/**
 * BUDGET-STRICT-SPEND-001 (supersedes BUDGET-CARRY-001 / BUDGET-AUTO-CARRY-001, Owner 2026-12-01) — a budget counts every
 * riyal its campaigns spend until they stop; a stated end is a planned end only. Nothing needs carrying: what is left (or
 * over) is already the new month's start. Also BUDGET-TOLERANCE-001, BUDGET-STRICT-ALERT-001, BUDGET-OPENING-001 and
 * BUDGET-REFUND-001.
 *
 * Earlier: BUDGET-CARRY-001 — «ترحيل للشهر الجديد». Renewing a budget whose period has ENDED used to add the money but keep the old
 * end, so the new month's spend was never counted against it (the Owner: «جدّد الميزانية غير فعال»). A renewal may now
 * move the end forward: what was left carries into the new month, the entry records the carry and both ends, and undo
 * puts the old end back.
 *
 * Fixtures are synthetic: no client or project of Production appears here.
 */
final class FundingCarryOverTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $finance;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-11-13 10:00', 'Asia/Riyadh'));
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active',
            'account_type' => 'agency', 'onboarding_step' => 'done', 'onboarding_completed_at' => now()]);
        $this->finance = $this->user(['funding.manage', 'funding.view', 'clients.view', 'clients.view_all', 'projects.view.all']);
        $this->holdingTenant((string) $this->tenant->id);
        CurrencyRate::create(['base_currency' => 'USD', 'quote_currency' => 'SAR', 'rate' => 3.75, 'rate_date' => '2026-01-01', 'source' => 'peg']);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    /** @param list<string> $permissions */
    private function user(array $permissions): User
    {
        app(TenantContext::class)->setTenantId((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'R', 'slug' => 'r-'.uniqid()]);
        $role->givePermissionTo(...Permission::query()->whereIn('key', $permissions)->pluck('key')->all());
        $user = User::create(['name' => 'U '.uniqid(), 'email' => 'u-'.uniqid().'@a.test', 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        $this->grantMembership($user, $this->tenant);
        $user->assignRole($role);

        return $user;
    }

    private function project(): Project
    {
        $c = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Client '.uniqid(), 'slug' => 'c-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);

        return Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $c->id, 'name' => 'Project '.uniqid(), 'status' => 'active']);
    }

    private function day(int $ago): string
    {
        return Carbon::today('Asia/Riyadh')->subDays($ago)->toDateString();
    }

    private function spend(Project $p, string $account, int $ago, float $amount, string $currency, string $provider = 'snapchat'): void
    {
        DailyMetric::query()->updateOrCreate(
            ['project_id' => $p->id, 'external_account_id' => $account, 'external_campaign_id' => Uuid::uuid5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', $provider.$account)->toString(),
                'metric_key' => 'spend', 'metric_date' => $this->day($ago), 'attribution_window' => 'default'],
            ['provider' => $provider, 'value' => $amount, 'original_amount' => $amount, 'original_currency' => $currency, 'project_currency' => 'SAR'],
        );
    }

    private function add(Project $p, float $amount, array $extra = [])
    {
        return $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/payments', $extra + [
            'client_workspace_id' => $p->client_workspace_id, 'project_id' => $p->id, 'amount' => $amount,
            'paid_on' => $this->day(0), 'idempotency_key' => (string) Str::uuid(),
        ]);
    }

    /** @return array<string, mixed> */
    private function figures(Project $p): array
    {
        return (array) $this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding/projects/'.$p->id)->assertOk()->json('data');
    }

    /** An October budget with a planned end of 31 October: 4,000 spent in October, 1,000 spent in November. */
    private function octoberBudget(): Project
    {
        $p = $this->project();
        $a = (string) Str::uuid();
        $this->spend($p, $a, 34, 4_000, 'SAR');   // 2026-10-10
        $this->spend($p, $a, 8, 1_000, 'SAR');    // 2026-11-05
        $this->add($p, 10_000, ['period_start' => '2026-10-01', 'period_end' => '2026-10-31'])->assertCreated();

        return $p;
    }

    public function test_spend_after_the_planned_end_is_counted(): void
    {
        $p = $this->octoberBudget();

        $f = $this->figures($p);
        $this->assertSame('2026-10-31', $f['period_end'], 'the planned end is still shown');
        $this->assertEqualsWithDelta(5_000.0, (float) $f['spent'], 0.01, 'the November spend counts');
        $this->assertEqualsWithDelta(5_000.0, (float) $f['remaining'], 0.01);
    }

    public function test_the_month_lens_carries_what_was_left(): void
    {
        $p = $this->project();
        $a = (string) Str::uuid();
        $this->spend($p, $a, 34, 4_000, 'SAR');   // 2026-10-10
        $this->spend($p, $a, 8, 1_000, 'SAR');    // 2026-11-05
        $this->add($p, 10_000, ['paid_on' => '2026-10-01', 'period_start' => '2026-10-01', 'period_end' => '2026-10-31'])->assertCreated();
        $this->add($p, 2_000)->assertCreated();   // 2026-11-13

        $row = collect($this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding?month=2026-11')->assertOk()->json('data'))
            ->firstWhere('project_id', (string) $p->id);
        $this->assertEqualsWithDelta(6_000.0, (float) $row['month']['carried'], 0.01, '10,000 − 4,000 October');
        $this->assertEqualsWithDelta(2_000.0, (float) $row['month']['added'], 0.01);
        $this->assertEqualsWithDelta(8_000.0, (float) $row['month']['budget'], 0.01, 'carried + added, never the running total');
        $this->assertEqualsWithDelta(1_000.0, (float) $row['month']['spent'], 0.01);
        $this->assertEqualsWithDelta(7_000.0, (float) $row['month']['remaining_end'], 0.01);
    }

    public function test_the_remaining_goes_below_zero_while_spend_goes_on(): void
    {
        $p = $this->project();
        $a = (string) Str::uuid();
        $this->add($p, 1_000)->assertCreated();
        $this->spend($p, $a, 2, 800, 'SAR');
        $this->spend($p, $a, 1, 700, 'SAR');

        $f = $this->figures($p);
        $this->assertEqualsWithDelta(-500.0, (float) $f['remaining'], 0.01);
        $this->assertSame('over', $f['status']);
        $this->assertTrue($f['running']);
        $this->assertTrue($f['over_running']);
    }

    public function test_inside_the_tolerance_is_margin_not_over(): void
    {
        $p = $this->project();
        $a = (string) Str::uuid();
        $this->add($p, 1_000)->assertCreated();
        $this->spend($p, $a, 1, 1_030, 'SAR');

        $f = $this->figures($p);
        $this->assertEqualsWithDelta(-30.0, (float) $f['remaining'], 0.01);
        $this->assertSame('margin', $f['status']);
        $this->assertFalse($f['over_running']);
        $this->assertEqualsWithDelta(50.0, (float) $f['tolerance'], 0.01);
    }

    public function test_close_month_writes_no_carry_entry(): void
    {
        $p = $this->octoberBudget();
        $this->artisan('funding:close-month', ['--month' => '2026-10'])->assertSuccessful();

        $this->assertCount(0, collect($this->figures($p)['history'])->where('kind', 'adjustment'));
    }

    public function test_an_overspend_while_spending_is_said_strictly_with_where_and_repeats_on_growth(): void
    {
        $p = $this->project();
        $a = (string) Str::uuid();
        $this->add($p, 1_000)->assertCreated();
        $this->spend($p, $a, 1, 1_600, 'SAR');

        $said = fn (): array => DB::table('funding_notices')->where('project_id', $p->id)
            ->where('state', 'like', 'over_running%')->orderBy('created_at')->pluck('state')->all();

        $this->artisan('funding:refresh')->assertSuccessful();
        $first = $said();
        $this->assertContains('over_running', $first, 'the strict notice is raised');

        $this->artisan('funding:refresh')->assertSuccessful();
        $this->assertSame($first, $said(), 'no repeat without growth');

        $this->holdingTenant((string) $this->tenant->id); // the command leaves the tenant context empty
        $this->spend($p, $a, 0, 600, 'SAR');
        $this->artisan('funding:refresh')->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);
        $this->assertGreaterThan(count($first), count($said()), 'repeats when the overspend grows');
    }

    public function test_opening_balance_counts_from_the_next_day_and_once(): void
    {
        $p = $this->project();
        $a = (string) Str::uuid();
        $this->spend($p, $a, 20, 3_000, 'SAR');      // before the first entry here: inside the previous balance
        $this->add($p, 5_000, ['paid_on' => $this->day(10)])->assertCreated();
        $this->spend($p, $a, 5, 1_000, 'SAR');

        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/projects/'.$p->id.'/opening', ['amount' => -200, 'reference' => 'email 2026-10-30'])->assertCreated();
        $f = $this->figures($p);
        $this->assertSame($this->day(10), $f['period_start']);
        $this->assertEqualsWithDelta(3_800.0, (float) $f['remaining'], 0.01, '−200 + 5,000 − 1,000; the earlier 3,000 is inside the previous balance');

        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/projects/'.$p->id.'/opening', ['amount' => 100, 'reference' => 'again'])->assertUnprocessable();
    }

    public function test_refund_lowers_the_remaining_and_never_below_zero(): void
    {
        $p = $this->project();
        $this->add($p, 2_000)->assertCreated();

        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/projects/'.$p->id.'/refund', ['amount' => 3_000, 'reference' => 'x'])->assertUnprocessable();
        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/projects/'.$p->id.'/refund', ['amount' => 500, 'reference' => 'transfer 77'])->assertCreated();
        $this->assertEqualsWithDelta(1_500.0, (float) $this->figures($p)['remaining'], 0.01);
    }

    /** BUDGET-MONTH-STATEMENT-001 — the monthly statement file: Arabic sheets, the month's figures, every sheet ending with the notes. */
    public function test_the_monthly_statement_exports_by_month(): void
    {
        $p = $this->octoberBudget();
        $res = $this->actingAs($this->finance, 'sanctum')->get('/api/v1/funding/export?format=xlsx&month=2026-11&lang=ar')->assertOk();
        $this->assertStringContainsString('budgets-statement-2026-11.xlsx', (string) $res->headers->get('Content-Disposition'));

        $csv = (string) $this->actingAs($this->finance, 'sanctum')->get('/api/v1/funding/export?format=csv&month=2026-11&lang=ar')->assertOk()->getContent();
        $this->assertStringContainsString('المرحّل من الشهر السابق', $csv);
        $this->assertStringContainsString('الإجمالي', $csv);
        $this->assertNotNull($p);
    }

    /** An amount booked in the wrong month is undone ON ITS OWN DAY and added again on the right one: each month stays exact. */
    public function test_moving_an_amount_to_next_month_leaves_both_months_exact(): void
    {
        $p = $this->project();
        $this->add($p, 50_000, ['paid_on' => '2026-11-04'])->assertCreated();
        $this->add($p, 80_000, ['paid_on' => '2026-11-12', 'reference' => 'december budget'])->assertCreated();
        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/projects/'.$p->id.'/undo', [])->assertSuccessful();
        Carbon::setTestNow(Carbon::parse('2026-12-01 10:00', 'Asia/Riyadh'));
        $this->add($p, 80_000, ['paid_on' => '2026-12-01', 'reference' => 'december budget'])->assertCreated();

        $nov = $this->actingAs($this->finance, 'sanctum')->getJson("/api/v1/funding/projects/{$p->id}/months/2026-11")->assertOk()->json('data');
        $dec = $this->actingAs($this->finance, 'sanctum')->getJson("/api/v1/funding/projects/{$p->id}/months/2026-12")->assertOk()->json('data');
        $this->assertEqualsWithDelta(50_000.0, (float) $nov['added'], 0.01, 'November keeps only its own budget');
        $this->assertEqualsWithDelta(80_000.0, (float) $dec['added'], 0.01, 'December holds the moved amount');
    }
}
