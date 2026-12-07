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
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Ramsey\Uuid\Uuid;
use Tests\TestCase;

/**
 * BUDGET-PERIOD-CARD-001 — the budget card (drawer) reads ONE period, the same one as the board row and the monthly
 * statement. Reconciles several projects over several months: carried-in = last month's remaining, additions add up
 * to the approved total, months add up to the lifetime spend, platforms add up to the spend, and «الإجمالي التراكمي»
 * equals the lifetime figures.
 *
 * Fixtures are synthetic: no client or project of Production appears here.
 */
final class FundingPeriodCardReconciliationTest extends TestCase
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

    private function add(Project $p, float $amount, int $ago = 0, array $extra = [])
    {
        return $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/payments', $extra + [
            'client_workspace_id' => $p->client_workspace_id, 'project_id' => $p->id, 'amount' => $amount,
            'paid_on' => $this->day($ago), 'idempotency_key' => (string) Str::uuid(),
        ]);
    }

    /** @return array<string, mixed> */
    private function figures(Project $p): array
    {
        return (array) $this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding/projects/'.$p->id)->assertOk()->json('data');
    }

    /** @return array<string, mixed> */
    private function period(Project $p, string $month): array
    {
        $d = (array) $this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding/projects/'.$p->id.'?month='.$month)->assertOk()->json('data');

        return (array) $d['period'];
    }

    /** @return list<array{0: Project, 1: float}> three projects of two clients with different spend, currencies and payments */
    private function world(): array
    {
        $out = [];
        foreach ([[10_000, 5_000, 3_000, 100.0], [20_000, 0, 1_000, 40.0], [8_000, 2_500, 0, 333.33]] as [$a, $b, $c, $usd]) {
            $p = $this->project();
            $acc = (string) Str::uuid();
            $tt = (string) Str::uuid();
            $this->spend($p, $acc, 50, $usd, 'USD', 'snapchat');       // 2026-09-24
            $this->spend($p, $acc, 30, 1_234.56, 'SAR', 'snapchat');   // 2026-10-14
            $this->spend($p, $tt, 29, $usd, 'USD', 'tiktok');          // 2026-10-15
            $this->spend($p, $acc, 10, 777.77, 'SAR', 'snapchat');     // 2026-11-03
            $this->spend($p, $tt, 3, $usd + 0.33, 'USD', 'tiktok');    // 2026-11-10
            $this->add($p, (float) $a, 50)->assertCreated();
            if ($b > 0) {
                $this->add($p, (float) $b, 30)->assertCreated();
            }
            if ($c > 0) {
                $this->add($p, (float) $c, 10)->assertCreated();
            }
            $out[] = [$p, 0.0];
        }

        return $out;
    }

    public function test_the_card_reconciles_across_months_and_the_cumulative_total_for_every_project(): void
    {
        foreach ($this->world() as [$p]) {
            $life = $this->figures($p);
            $months = ['2026-09', '2026-10', '2026-11'];
            $per = array_map(fn (string $m): array => $this->period($p, $m), $months);
            $all = $this->period($p, 'all');

            $addedSum = 0.0;
            $spentSum = 0.0;
            foreach ($per as $i => $m) {
                $this->assertSame($months[$i], $m['key']);
                $this->assertSame('month', $m['kind']);
                $addedSum += (float) $m['added'];
                $spentSum += (float) $m['spent'];
                // one date range for the whole card
                $this->assertSame($months[$i].'-01', $m['from']);
                // the platforms add up to the month's spend, the budget arithmetic closes
                $this->assertEqualsWithDelta((float) $m['spent'], array_sum(array_column($m['by_platform'], 'spent')), 0.011);
                $this->assertEqualsWithDelta((float) $m['carried_in'] + (float) $m['added'] - (float) $m['spent'], (float) $m['remaining'], 0.011);
                $this->assertEqualsWithDelta((float) $m['carried_in'] + (float) $m['added'], (float) $m['budget'], 0.011);
                // the ledger inside the card is the month's own entries
                foreach ($m['history'] as $h) {
                    $this->assertSame($months[$i], substr((string) $h['paid_on'], 0, 7));
                }
                // «when does it run out» is for the running month only; none of these is the running month's remaining past today
                if (! $m['current']) {
                    $this->assertNull($m['run_out_date']);
                }
                // the line's last point is the headline
                if ($m['series'] !== []) {
                    $this->assertEqualsWithDelta((float) $m['remaining'], (float) end($m['series'])['remaining'], 0.011);
                }
            }
            // a month opens with exactly what the previous one closed with
            $this->assertEqualsWithDelta((float) $per[0]['remaining'], (float) $per[1]['carried_in'], 0.0001);
            $this->assertEqualsWithDelta((float) $per[1]['remaining'], (float) $per[2]['carried_in'], 0.0001);
            // nothing counted twice or dropped
            $this->assertEqualsWithDelta((float) $life['approved'], $addedSum, 0.011);
            $this->assertEqualsWithDelta((float) $life['spent'], $spentSum, 0.03, 'months add up to the lifetime spend (rounded once per platform-month)');

            // cumulative total = the budget's whole life
            $this->assertSame('all', $all['kind']);
            $this->assertEqualsWithDelta((float) $life['approved'], (float) $all['budget'], 0.011);
            $this->assertEqualsWithDelta((float) $life['spent'], (float) $all['spent'], 0.011);
            $this->assertEqualsWithDelta((float) $life['remaining'], (float) $all['remaining'], 0.011);
            $this->assertEqualsWithDelta((float) $all['spent'], array_sum(array_column($all['by_platform'], 'spent')), 0.011);
            $this->assertEqualsWithDelta(0.0, (float) ($all['carried_in'] ?? 0), 0.0001, 'the cumulative total starts at the first counted day: nothing is carried in');
            $this->assertEqualsWithDelta((float) $per[2]['remaining'], (float) $all['remaining'], 0.03, 'the last month closes at what is left now');

            // the running month: same as the board row and the monthly statement
            $row = collect($this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding?month=2026-11')->assertOk()->json('data'))->firstWhere('project_id', $p->id);
            $this->assertEqualsWithDelta((float) $row['month']['spent'], (float) $per[2]['spent'], 0.0001);
            $this->assertEqualsWithDelta((float) $row['month']['remaining_end'], (float) $per[2]['remaining'], 0.0001);
            $stmt = $this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding/projects/'.$p->id.'/months/2026-11')->assertOk()->json('data');
            $this->assertEqualsWithDelta((float) $stmt['spent'], (float) $per[2]['spent'], 0.0001);
            $this->assertEqualsWithDelta((float) $stmt['remaining_start'], (float) $per[2]['carried_in'], 0.0001);
        }
    }

    public function test_a_past_month_never_borrows_the_current_months_figures_or_runout(): void
    {
        [[$p]] = $this->world();
        $sep = $this->period($p, '2026-09');
        $nov = $this->period($p, '2026-11');
        $this->assertNull($sep['run_out_date']);
        $this->assertTrue($nov['current']);
        $this->assertNotEquals((float) $sep['spent'], (float) $nov['spent']);
        $this->assertSame('2026-09-30', $sep['to']);
        $this->assertNotSame($sep['by_platform'], $nov['by_platform']);
        $this->assertNull($this->period($p, 'all')['run_out_date']);
    }

    public function test_an_invalid_period_is_refused_and_no_period_keeps_the_legacy_card(): void
    {
        [[$p]] = $this->world();
        $this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding/projects/'.$p->id.'?month=nope')->assertUnprocessable();
        $legacy = $this->figures($p);
        $this->assertNull($legacy['period'] ?? null);
        $this->assertArrayHasKey('approved', $legacy);
        $this->assertArrayHasKey('history', $legacy);
    }

    public function test_an_undone_entry_is_not_counted_twice_in_any_period(): void
    {
        [[$p]] = $this->world();
        $before = $this->period($p, '2026-11');
        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/projects/'.$p->id.'/adjust', ['amount' => 99_000])->assertOk();
        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/projects/'.$p->id.'/undo')->assertOk();
        $after = $this->period($p, '2026-11');
        $life = $this->figures($p);
        $this->assertEqualsWithDelta((float) $before['spent'], (float) $after['spent'], 0.0001);
        $this->assertEqualsWithDelta((float) $life['approved'], array_sum(array_map(fn ($m) => (float) $this->period($p, $m)['added'], ['2026-09', '2026-10', '2026-11'])), 0.011);
    }
}
