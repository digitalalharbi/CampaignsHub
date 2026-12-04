<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Funding\Services\FundingNotifier;
use App\Domains\Funding\Services\ProjectBudgetReader;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationCredential;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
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
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * BUDGET-PERFORMANCE-OPEN-001 — Owner 2026-12-04: «ميزانيات مفتوحة غير محددة وفق النتائج … على الأداء … رزه أفينيو وريسانو وسدادا
 * وتميز كلها على الأداء، لكن بعضهم هناك حد إنفاق يومي فقط ومستمرين».
 *
 * A budget «على الأداء» is recorded with no amount. Its spend is counted and read like any budget's, it has no remaining and no
 * ceiling, it is never asked for an amount — no reminder, no «قرّبت تخلص», no step — and it counts as a budget, so the
 * «set budget» follow-up never opens for it.
 */
final class BudgetOnPerformanceTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $finance;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-12-04 10:00', 'Asia/Riyadh'));
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'Agency', 'slug' => 'agency-'.uniqid(), 'status' => 'active',
            'account_type' => 'agency', 'onboarding_step' => 'done', 'onboarding_completed_at' => now()]);
        app(TenantContext::class)->setTenantId((string) $this->tenant->id);

        $owner = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Owner', 'slug' => 'tenant-owner']);
        $owner->givePermissionTo(...Permission::pluck('key')->all());
        $this->person('admin@agency.test', $owner);
        $fin = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Finance', 'slug' => 'finance']);
        $fin->givePermissionTo(...Permission::query()->whereIn('key', ['funding.manage', 'funding.view', 'clients.view', 'clients.view_all', 'clients.create', 'projects.view.all'])->pluck('key')->all());
        $this->finance = $this->person('finance@agency.test', $fin);
        $this->holdingTenant((string) $this->tenant->id);
    }

    private function person(string $email, Role $role): User
    {
        $user = User::create(['name' => Str::before($email, '@'), 'email' => $email, 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        $this->grantMembership($user, $this->tenant);
        $user->assignRole($role);

        return $user;
    }

    /** @return array{0: Project, 1: string} a project spending through a bound account, and that account */
    private function project(string $client): array
    {
        $c = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => $client, 'slug' => Str::slug($client).'-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $p = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $c->id, 'name' => $client, 'status' => 'active']);
        $credential = IntegrationCredential::create(['provider' => 'tiktok', 'credential_scope' => 'project_only', 'credential_type' => 'oauth', 'status' => 'active', 'encrypted_payload' => 't']);
        $conn = ProviderConnection::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'credential_id' => $credential->id,
            'provider' => 'tiktok', 'connection_name' => 'T', 'status' => 'connected']);
        $account = ExternalAccount::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'provider_connection_id' => $conn->id,
            'provider' => 'tiktok', 'account_type' => 'ad_account', 'external_id' => 'acc-'.Str::random(6), 'name' => 'TikTok '.$client, 'currency' => 'SAR']);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $p->id, 'client_workspace_id' => $p->client_workspace_id,
            'external_account_id' => $account->id, 'provider' => 'tiktok', 'purpose' => 'advertising', 'is_active' => true]);

        return [$p, (string) $account->id];
    }

    private function spend(Project $p, string $account, int $ago, float $amount): void
    {
        DailyMetric::query()->updateOrCreate(
            ['project_id' => $p->id, 'external_account_id' => $account, 'external_campaign_id' => $account,
                'metric_key' => 'spend', 'metric_date' => Carbon::today('Asia/Riyadh')->subDays($ago)->toDateString(), 'attribution_window' => 'default'],
            ['tenant_id' => $this->tenant->id, 'provider' => 'tiktok', 'value' => $amount, 'original_amount' => $amount, 'original_currency' => 'SAR', 'project_currency' => 'SAR'],
        );
    }

    /** @param array<string, mixed> $extra */
    private function open(Project $p, array $extra = []): TestResponse
    {
        $res = $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/payments', [
            'client_workspace_id' => $p->client_workspace_id, 'project_id' => $p->id, 'payment_mode' => 'performance',
            'paid_on' => Carbon::today('Asia/Riyadh')->subDays(10)->toDateString(), 'reference' => 'عقد الأداء', 'idempotency_key' => (string) Str::uuid(),
        ] + $extra);
        $this->holdingTenant((string) $this->tenant->id);

        return $res;
    }

    public function test_an_open_budget_on_performance_needs_no_amount_counts_its_spend_and_is_never_chased(): void
    {
        [$p, $account] = $this->project('ReSano');
        $this->open($p)->assertCreated();

        foreach ([3 => 400, 2 => 380, 1 => 410] as $ago => $amount) {
            $this->spend($p, $account, $ago, $amount);
        }
        $this->spend($p, $account, 0, 150);   // spending today, with no amount recorded: the case the reminder chased
        foreach (['10:20', '12:20', '14:20'] as $hour) {
            $this->travelTo(Carbon::parse('2026-12-04 '.$hour, 'Asia/Riyadh'));
            $this->artisan('funding:refresh')->assertSuccessful();
            $this->holdingTenant((string) $this->tenant->id);
        }

        $f = app(FundingBalance::class)->of(ProjectFunding::query()->where('project_id', $p->id)->firstOrFail());
        $this->assertSame('performance', $f['payment_mode']);
        $this->assertSame('performance', $f['status']);
        $this->assertSame(1340.0, $f['spent'], 'its spend is counted');
        $this->assertNull($f['remaining'], 'nothing «remains» of an open budget');
        $this->assertNull($f['ceiling']);
        $this->assertNull($f['used_ratio']);

        $this->assertSame(0, DB::table('app_notifications')->where('project_id', $p->id)->where('entity_type', 'like', 'funding:%')
            ->where('entity_type', '!=', 'funding:added')->count(), 'no reminder, no step, no «قرّبت تخلص»');
        $this->assertSame(0, app(FundingNotifier::class)->chaseUnfunded((string) $this->tenant->id));

        // It is a budget: the «set budget» follow-up and the «no budget» brief never pick it.
        $this->assertTrue(app(ProjectBudgetReader::class)->forProject((string) $p->id)['has_budget']);

        $board = $this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding')->assertOk()->json('data');
        $row = collect($board)->firstWhere('project_id', $p->id);
        $this->assertSame('performance', $row['status']);
        $this->assertNull($row['remaining']);
    }

    public function test_an_amount_is_refused_on_a_budget_on_performance_at_its_start_and_after(): void
    {
        [$p] = $this->project('SADA');
        $this->open($p, ['amount' => 500])->assertStatus(422)->assertJsonValidationErrors('amount');

        $this->open($p)->assertCreated();
        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/payments', [
            'client_workspace_id' => $p->client_workspace_id, 'project_id' => $p->id, 'amount' => 1_000,
            'paid_on' => Carbon::today('Asia/Riyadh')->toDateString(), 'reference' => 'x', 'idempotency_key' => (string) Str::uuid(),
        ])->assertStatus(422)->assertJsonValidationErrors('amount');
    }
}
