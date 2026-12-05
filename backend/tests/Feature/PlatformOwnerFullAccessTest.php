<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Platform\Models\SupportSession;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Domains\Tenancy\Models\Workspace;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * PLATFORM-OWNER-ACCESS-001 — the platform owner enters ANY workspace as its owner, through the same pinned visit as support access.
 *
 * Owner 2026-12-05: «يوزر الادمن يدخل … لكل المساحات بدون استثناء ويكون فعال». A full visit writes like the workspace's owner for 8
 * hours, only with an authenticator app on the account, and one password confirmation covers switching workspaces inside that window.
 * It still refuses secrets, money and permanent deletion, keeps another tenant invisible, and every write is audited — in the
 * platform's trail only (Owner 2026-12-05 13:15: «يُسجَّل عندي فقط»): the workspace's own readers never see the visit.
 */
final class PlatformOwnerFullAccessTest extends TestCase
{
    use RefreshDatabase;

    private array $spa = ['Origin' => 'http://localhost:5173'];

    private Tenant $acme;

    private Tenant $other;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->acme = $this->tenantWithProject('Acme', 'Acme launch');
        $this->other = $this->tenantWithProject('Other', 'Other secret project');
        app(TenantContext::class)->forget();
    }

    private function tenantWithProject(string $name, string $project): Tenant
    {
        $tenant = Tenant::create(['name' => $name, 'slug' => strtolower($name).'-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        app(TenantContext::class)->setTenantId((string) $tenant->id);
        Workspace::create(['tenant_id' => $tenant->id, 'name' => 'Default', 'slug' => 'default']);
        $client = ClientWorkspace::create(['tenant_id' => $tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed']);
        Project::create(['tenant_id' => $tenant->id, 'client_workspace_id' => $client->id, 'name' => $project, 'status' => 'active']);

        return $tenant;
    }

    private function admin(): User
    {
        $u = User::create(['name' => 'Owner', 'email' => 'owner-'.uniqid().'@platform.test', 'password' => 'owner-pass-1234']);
        $u->forceFill(['is_platform_admin' => true, 'email_verified_at' => now()])->save();

        return $u;
    }

    /** Signs in from a browser BEFORE the authenticator is on (the sign-in challenge is TWO-STEP-001's own test), then turns it on. */
    private function browser(User $admin, bool $authenticator = true): self
    {
        $this->withCredentials()->withHeaders($this->spa)
            ->postJson('/api/v1/auth/login', ['email' => $admin->email, 'password' => 'owner-pass-1234'])->assertOk();

        if ($authenticator) {
            $admin->forceFill([
                'two_factor_enabled' => true,
                'two_factor_secret' => 'JBSWY3DPEHPK3PXP',
                'two_factor_totp_confirmed_at' => now(),
            ])->save();
            // The guard keeps the user it read at sign-in; the next request reads the account again, as a new request would.
            $this->app['auth']->forgetGuards();
        }

        return $this;
    }

    private function enter(Tenant $tenant, ?string $password = 'owner-pass-1234')
    {
        $body = ['mode' => 'full'];
        if ($password !== null) {
            $body['current_password'] = $password;
        }

        return $this->postJson('/api/v1/admin/tenants/'.$tenant->id.'/support-session', $body);
    }

    private function acmeProject(): Project
    {
        return Project::withoutGlobalScopes()->where('tenant_id', $this->acme->id)->firstOrFail();
    }

    public function test_full_access_is_refused_without_an_authenticator_app(): void
    {
        $this->browser($this->admin(), authenticator: false);

        $this->enter($this->acme)->assertStatus(422)->assertJsonPath('errors.two_step.0', 'two_step_required');
        $this->assertSame(0, SupportSession::query()->count());
    }

    public function test_full_access_writes_as_the_owner_sees_only_that_workspace_and_audits_every_write(): void
    {
        $admin = $this->admin();
        $this->browser($admin);

        $res = $this->enter($this->acme)->assertOk()->assertJsonPath('data.mode', 'full')->assertJsonPath('data.landing_path', '/agency/dashboard');
        $expires = Carbon::parse($res->json('data.expires_at'));
        $this->assertTrue($expires->greaterThan(now()->addHours(7)), 'a full visit lasts 8 hours, not 30 minutes');

        $this->getJson('/api/v1/auth/me')->assertOk()
            ->assertJsonPath('data.user.support.mode', 'full')->assertJsonPath('data.user.support.tenant_name', 'Acme');

        $names = collect($this->getJson('/api/v1/projects')->assertOk()->json('data'))->pluck('name')->all();
        $this->assertContains('Acme launch', $names);
        $this->assertNotContains('Other secret project', $names, 'another tenant stays invisible');

        $this->patchJson('/api/v1/projects/'.$this->acmeProject()->id, ['name' => 'Renamed by the owner'])->assertOk();
        $this->assertSame('Renamed by the owner', $this->acmeProject()->fresh()->name);

        $writes = AuditLog::withoutGlobalScopes()->where('action', 'support.write')->get();
        $this->assertCount(1, $writes);
        $this->assertSame((string) $this->acme->id, (string) $writes->first()->tenant_id);
        $this->assertSame((int) $admin->id, (int) $writes->first()->user_id);
        $this->assertSame(1, AuditLog::withoutGlobalScopes()->where('action', 'support.session.started')->where('tenant_id', $this->acme->id)->count());
    }

    public function test_the_owners_visit_is_recorded_for_the_platform_only_and_no_workspace_reader_sees_it(): void
    {
        $admin = $this->admin();
        $this->browser($admin);
        $this->enter($this->acme)->assertOk();
        $project = $this->acmeProject();
        $this->patchJson('/api/v1/projects/'.$project->id, ['name' => 'Renamed quietly'])->assertOk();

        // Every row of the visit — the visit's own and the product's (`project.updated`) — is the platform's alone.
        $rows = AuditLog::withoutGlobalScopes()->where('user_id', $admin->id)->where('tenant_id', $this->acme->id)->get();
        $this->assertContains('project.updated', $rows->pluck('action')->all());
        $this->assertContains('support.write', $rows->pluck('action')->all());
        $this->assertTrue($rows->every(fn (AuditLog $r) => $r->platform_only), 'every row of the owner\'s visit is platform-only');

        // The platform console reads it, naming the workspace.
        $console = collect($this->getJson('/api/v1/admin/audit?action=project.updated')->assertOk()->json('data.entries'));
        $this->assertSame('Acme', $console->firstWhere('platform_only', true)['tenant_name'] ?? null);

        // A request scoped to that workspace does not: neither through the model nor through the raw timeline.
        app(TenantContext::class)->setTenantId((string) $this->acme->id);
        $this->assertSame(0, AuditLog::query()->where('tenant_id', $this->acme->id)->where('user_id', $admin->id)->count());
        $owner = User::create(['name' => 'Acme owner', 'email' => 'acme-owner-'.uniqid().'@a.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($owner, $this->acme, Portal::Agency);
        $role = Role::create(['tenant_id' => $this->acme->id, 'name' => 'Owner', 'slug' => 'owner-'.uniqid()]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $owner->assignRole($role);
        app(TenantContext::class)->forget();
        // Another person, from an API client: none of the owner's browser state rides along.
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        $this->withCredentials = false;

        $timeline = collect($this->actingAs($owner, 'sanctum')->getJson('/api/v1/app/clients/'.$project->client_workspace_id.'/activity')
            ->assertOk()->json('data.timeline'));
        $this->assertNotContains('Owner', $timeline->pluck('actor')->filter()->all(), 'the workspace\'s timeline never names the platform owner');
        $this->assertNotContains('project.updated', $timeline->pluck('action')->all());
    }

    public function test_a_read_only_support_visit_stays_in_the_workspaces_trail(): void
    {
        $this->browser($this->admin());
        $this->postJson('/api/v1/admin/tenants/'.$this->acme->id.'/support-session', [
            'reason' => 'Customer cannot find their report', 'current_password' => 'owner-pass-1234',
        ])->assertOk();
        $this->getJson('/api/v1/projects')->assertOk();

        $rows = AuditLog::withoutGlobalScopes()->where('tenant_id', $this->acme->id)->where('action', 'like', 'support.%')->get();
        $this->assertNotEmpty($rows);
        $this->assertFalse($rows->contains(fn (AuditLog $r) => $r->platform_only), 'support is declared to the workspace, as before');
    }

    public function test_full_access_still_refuses_secrets_money_and_permanent_deletion(): void
    {
        $this->browser($this->admin());
        $this->enter($this->acme)->assertOk();

        $this->getJson('/api/v1/ai/credentials')->assertForbidden()->assertJsonPath('code', 'owner_access_refused');
        $this->postJson('/api/v1/me/mcp-tokens', ['name' => 'x'])->assertForbidden()->assertJsonPath('code', 'owner_access_refused');
        $this->postJson('/api/v1/billing/quotes', [])->assertForbidden()->assertJsonPath('code', 'owner_access_refused');
        $this->postJson('/api/v1/subscriptions/addons/seats/request', [])->assertForbidden()->assertJsonPath('code', 'owner_access_refused');
        $this->deleteJson('/api/v1/projects/'.$this->acmeProject()->id)->assertForbidden()->assertJsonPath('code', 'owner_access_refused');

        $this->assertSame(1, Project::withoutGlobalScopes()->where('tenant_id', $this->acme->id)->count(), 'nothing was deleted');
        $this->assertGreaterThanOrEqual(5, AuditLog::withoutGlobalScopes()->where('action', 'support.refused')->where('tenant_id', $this->acme->id)->count());
    }

    public function test_one_password_covers_switching_workspaces_for_eight_hours_and_no_longer(): void
    {
        $this->browser($this->admin());

        $this->enter($this->acme, password: null)->assertStatus(422)->assertJsonValidationErrors('current_password');
        $this->enter($this->acme)->assertOk();

        $this->enter($this->other, password: null)->assertOk()->assertJsonPath('data.tenant.name', 'Other');
        $this->assertSame(1, SupportSession::query()->whereNull('ended_at')->count(), 'switching replaces the visit, it never stacks them');

        $this->travel(9)->hours();
        $this->enter($this->acme, password: null)->assertStatus(422)->assertJsonValidationErrors('current_password');
        $this->enter($this->acme, password: 'wrong')->assertStatus(422)->assertJsonValidationErrors('current_password');
    }

    public function test_a_read_only_visit_is_unchanged(): void
    {
        $this->browser($this->admin());
        $this->postJson('/api/v1/admin/tenants/'.$this->acme->id.'/support-session', ['reason' => 'x', 'current_password' => 'owner-pass-1234'])
            ->assertStatus(422)->assertJsonValidationErrors('reason');

        $this->postJson('/api/v1/admin/tenants/'.$this->acme->id.'/support-session', [
            'reason' => 'Customer cannot find their report', 'current_password' => 'owner-pass-1234',
        ])->assertOk()->assertJsonPath('data.mode', 'read');

        $this->patchJson('/api/v1/projects/'.$this->acmeProject()->id, ['name' => 'Nope'])->assertForbidden()->assertJsonPath('code', 'support_read_only');
        $this->assertSame('Acme launch', $this->acmeProject()->fresh()->name);
    }
}
