<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Role;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Models\Project;
use App\Domains\Subscriptions\Models\Subscription;
use App\Domains\Subscriptions\Models\SubscriptionPlan;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Models\Tenant;
use App\Domains\Tenancy\Scopes\TenantScope;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * ADMIN-WORKSPACES-002 — the platform owner's workspaces board.
 *
 * One list answers who each workspace is (its owner), how large it is (people, clients, live projects, ad accounts) and
 * whether anybody uses it (the last time a member opened it), ordered three ways and narrowed by the tiles, whose counts
 * cover the whole platform rather than the page in front of the reader. Nobody else can read it.
 */
final class AdminWorkspacesBoardTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertingAcrossTenants();
    }

    private function tenant(string $name, array $over = []): Tenant
    {
        $t = Tenant::create(['name' => $name, 'slug' => strtolower($name).'-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $t->forceFill($over + ['onboarding_completed_at' => now(), 'subscription_plan' => 'solo'])->save();

        return $t->refresh();
    }

    private function admin(): User
    {
        $u = User::create(['name' => 'Operator', 'email' => 'op-'.uniqid().'@platform.test', 'password' => 'operator-pass-1']);
        $u->forceFill(['is_platform_admin' => true, 'email_verified_at' => now()])->save();

        return $u->refresh();
    }

    private function member(Tenant $tenant, string $email, ?string $role = null, ?Carbon $usedAt = null): User
    {
        $u = User::create(['name' => ucfirst(strtok($email, '@')), 'email' => $email, 'password' => 'secret1234']);
        app(TenantContext::class)->setTenantId((string) $tenant->id);
        $membership = $this->grantMembership($u, $tenant);
        if ($usedAt !== null) {
            Membership::query()->whereKey($membership->getKey())->update(['last_used_at' => $usedAt]);
        }
        if ($role !== null) {
            $id = Role::query()->firstOrCreate(['tenant_id' => $tenant->id, 'slug' => $role], ['name' => $role])->id;
            $u->roles()->attach($id);
        }
        app(TenantContext::class)->forget();
        app(TenantContext::class)->enterPlatformScope();

        return $u;
    }

    private function project(Tenant $tenant, string $status = 'active'): Project
    {
        app(TenantContext::class)->setTenantId((string) $tenant->id);
        $ws = ClientWorkspace::create(['name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed']);
        $project = Project::create(['client_workspace_id' => $ws->id, 'name' => 'P '.uniqid(), 'status' => $status]);
        app(TenantContext::class)->forget();
        app(TenantContext::class)->enterPlatformScope();

        return $project;
    }

    /** @return array<string, mixed> */
    private function rowOf(array $tenants, Tenant $tenant): array
    {
        return collect($tenants)->firstWhere('id', (string) $tenant->id);
    }

    public function test_each_row_names_its_owner_its_size_and_when_it_was_last_used(): void
    {
        // The clock stands still for this test: the row is compared with «an hour ago», and a second boundary crossed between
        // writing the member and reading the row made the two differ by one second on CI.
        $this->freezeSecond();
        $acme = $this->tenant('Acme');
        $this->member($acme, 'owner@acme.test', 'tenant-owner', now()->subDays(2));
        $this->member($acme, 'buyer@acme.test', 'media-buyer', now()->subHour());
        $this->project($acme);
        $this->project($acme, 'paused');
        $this->project($acme, 'archived');

        $quiet = $this->tenant('Quiet');

        $res = $this->actingAs($this->admin(), 'sanctum')->getJson('/api/v1/admin/tenants')->assertOk();
        $tenants = $res->json('data.tenants');

        $row = $this->rowOf($tenants, $acme);
        $this->assertSame(['name' => 'Owner', 'email' => 'owner@acme.test'], $row['owner']);
        $this->assertSame(2, $row['people']);
        $this->assertSame(2, $row['projects'], 'Live projects are active and paused; an archived one is not counted.');
        $this->assertSame(0, $row['ad_accounts']);
        $this->assertSame(now()->subHour()->startOfSecond()->toIso8601String(), Carbon::parse($row['last_active_at'])->startOfSecond()->toIso8601String());

        $empty = $this->rowOf($tenants, $quiet);
        $this->assertNull($empty['owner']);
        $this->assertNull($empty['last_active_at'], 'Never used reads as nothing, never as a date.');
        $this->assertSame(0, $empty['projects']);
    }

    /**
     * ADMIN-PLAN-WORDS-001 — the plan a workspace is on is its subscription's plan. The tenant column kept «salla-subscribed» and the
     * board read it as the plan after the owner had moved the workspace to Agency.
     */
    public function test_each_row_names_the_plan_of_its_subscription_and_whether_it_is_complimentary(): void
    {
        $acme = $this->tenant('Acme', ['subscription_plan' => 'salla-subscribed']);
        $plan = SubscriptionPlan::query()->create(['code' => 'agency-test', 'name' => 'Agency', 'name_ar' => 'الوكالة', 'price_monthly' => 100, 'currency' => 'SAR', 'is_active' => true]);
        Subscription::query()->withoutGlobalScope(TenantScope::class)->create(['tenant_id' => $acme->id, 'plan_id' => $plan->id, 'status' => 'active'])
            ->forceFill(['commercial_basis' => 'complimentary'])->save();
        $bare = $this->tenant('Bare');

        $admin = $this->admin();
        $tenants = $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/tenants')->assertOk()->json('data.tenants');

        $this->assertSame(['code' => 'agency-test', 'name' => 'Agency', 'name_ar' => 'الوكالة', 'complimentary' => true], $this->rowOf($tenants, $acme)['plan']);
        $this->assertSame('salla-subscribed', $this->rowOf($tenants, $acme)['subscription_plan']);
        $this->assertNull($this->rowOf($tenants, $bare)['plan']);

        $detail = $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/tenants/'.$acme->id)->assertOk()->json('data.tenant');
        $this->assertSame('الوكالة', $detail['plan']['name_ar']);
    }

    public function test_ad_accounts_are_the_distinct_advertising_accounts_linked_and_active(): void
    {
        $acme = $this->tenant('Acme');
        $one = $this->project($acme);
        $two = $this->project($acme);

        app(TenantContext::class)->setTenantId((string) $acme->id);
        foreach (PlatformCredentials::for('meta')->requires() as $key) {
            config()->set("ad_platforms.platforms.meta.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $acme->id, provider: 'meta', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: 'meta '.uniqid());
        $account = fn (string $id) => ExternalAccount::create([
            'tenant_id' => $acme->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account',
            'external_id' => $id, 'name' => $id, 'status' => 'active', 'currency' => 'SAR',
        ]);
        $shared = $account('act_1');
        $off = $account('act_2');
        foreach ([$one, $two] as $p) {
            ProjectIntegrationBinding::create(['tenant_id' => $acme->id, 'project_id' => $p->id, 'external_account_id' => $shared->id, 'provider' => 'meta', 'purpose' => 'advertising', 'is_active' => true]);
        }
        ProjectIntegrationBinding::create(['tenant_id' => $acme->id, 'project_id' => $one->id, 'external_account_id' => $off->id, 'provider' => 'meta', 'purpose' => 'advertising', 'is_active' => false]);
        ProjectIntegrationBinding::create(['tenant_id' => $acme->id, 'project_id' => $one->id, 'external_account_id' => $off->id, 'provider' => 'meta', 'purpose' => 'analytics', 'is_active' => true]);
        app(TenantContext::class)->forget();
        app(TenantContext::class)->enterPlatformScope();

        $tenants = $this->actingAs($this->admin(), 'sanctum')->getJson('/api/v1/admin/tenants')->assertOk()->json('data.tenants');

        $this->assertSame(1, $this->rowOf($tenants, $acme)['ad_accounts'], 'One account linked to two projects is one account; an inactive or non-advertising link is not one.');
    }

    public function test_the_tiles_count_the_whole_platform_and_narrow_the_list(): void
    {
        $this->tenant('Alpha');
        $this->tenant('Bravo', ['status' => 'suspended']);
        $this->tenant('Charlie', ['subscription_plan' => 'trial', 'onboarding_completed_at' => null]);

        $admin = $this->admin();
        $res = $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/tenants?q=alpha')->assertOk();
        $this->assertSame(['all' => 3, 'active' => 2, 'suspended' => 1, 'trial' => 1, 'onboarding' => 1], $res->json('data.meta.counts'), 'A search narrows the list, never the tiles.');
        $this->assertSame(['Alpha'], array_column($res->json('data.tenants'), 'name'));

        $names = fn (string $qs) => array_column($this->actingAs($admin, 'sanctum')->getJson("/api/v1/admin/tenants?{$qs}")->assertOk()->json('data.tenants'), 'name');
        $this->assertSame(['Bravo'], $names('status=suspended'));
        $this->assertSame(['Charlie'], $names('plan=trial'));
        $this->assertSame(['Charlie'], $names('onboarding=pending'));
    }

    public function test_the_list_orders_by_name_by_newest_and_by_the_latest_use(): void
    {
        Carbon::setTestNow('2026-12-01 10:00:00');
        $old = $this->tenant('Bravo');
        Carbon::setTestNow('2026-12-10 10:00:00');
        $new = $this->tenant('Alpha');
        Carbon::setTestNow('2026-12-20 10:00:00');
        $never = $this->tenant('Charlie');
        Carbon::setTestNow();

        $this->member($old, 'a@b.test', null, now()->subMinute());
        $this->member($new, 'a@a.test', null, now()->subDays(3));

        $admin = $this->admin();
        $names = fn (string $sort) => array_column($this->actingAs($admin, 'sanctum')->getJson("/api/v1/admin/tenants?sort={$sort}")->assertOk()->json('data.tenants'), 'name');

        $this->assertSame(['Alpha', 'Bravo', 'Charlie'], $names('name'));
        $this->assertSame(['Charlie', 'Alpha', 'Bravo'], $names('newest'));
        $this->assertSame(['Bravo', 'Alpha', 'Charlie'], $names('active'), 'A workspace nobody has opened comes last.');
        $this->assertSame(['Alpha', 'Bravo', 'Charlie'], $names('anything-else'));
    }

    /**
     * ADMIN-WORKSPACES-003 — Production read every row «لم تُستخدم»: a person with one workspace never switches into it, so the
     * switch time stayed empty. A member's sign-in recorded in the workspace is use too, and the later of the two is shown.
     */
    public function test_a_members_sign_in_in_the_workspace_counts_as_its_last_use(): void
    {
        $signedIn = $this->tenant('Signed In');
        $switched = $this->tenant('Switched');
        $quiet = $this->tenant('Quiet');
        $person = $this->member($signedIn, 'one@signed.test');
        $this->member($switched, 'two@switched.test', null, now()->subDays(5));
        $this->member($quiet, 'three@quiet.test');

        AuditLog::query()->create(['tenant_id' => $signedIn->id, 'user_id' => $person->id, 'action' => 'user.login', 'created_at' => now()->subHour()]);
        // A platform-only row in another workspace is not a sign-in there.
        AuditLog::query()->create(['tenant_id' => $quiet->id, 'user_id' => $person->id, 'action' => 'mcp.tool.called', 'platform_only' => true]);

        $admin = $this->admin();
        $rows = $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/tenants?sort=active')->assertOk()->json('data.tenants');

        $this->assertSame(['Signed In', 'Switched', 'Quiet'], array_column($rows, 'name'));
        $this->assertNotNull($this->rowOf($rows, $signedIn)['last_active_at']);
        $this->assertNull($this->rowOf($rows, $quiet)['last_active_at'], 'Nobody signed in or switched there.');
    }

    /** ADMIN-WORKSPACES-003 — the workspace panel names each role as the workspace reads it: its own label, else the product's. */
    public function test_the_workspace_detail_names_its_roles_in_both_languages(): void
    {
        $acme = $this->tenant('Acme');
        $this->member($acme, 'owner@acme.test', 'tenant-owner');
        $this->member($acme, 'money@acme.test', 'finance');
        Role::query()->where('tenant_id', $acme->id)->where('slug', 'finance')->update(['label' => 'الحسابات']);

        $roles = collect($this->actingAs($this->admin(), 'sanctum')->getJson("/api/v1/admin/tenants/{$acme->id}")
            ->assertOk()->json('data.available_roles'))->keyBy('slug');

        $this->assertSame('مدير الوكالة', $roles['tenant-owner']['label']['ar']);
        $this->assertSame('Agency manager', $roles['tenant-owner']['label']['en']);
        $this->assertSame('الحسابات', $roles['finance']['label']['ar'], 'A label the workspace chose is its name in either language.');
    }

    public function test_nobody_but_the_platform_owner_reads_it(): void
    {
        $acme = $this->tenant('Acme');
        $owner = $this->member($acme, 'owner@acme.test', 'tenant-owner');

        $this->actingAs($owner, 'sanctum')->getJson('/api/v1/admin/tenants?sort=active')->assertForbidden();
    }
}
