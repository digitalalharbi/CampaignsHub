<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Access\Support\WorkspaceSections;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * WORKSPACE-SECTIONS-OFF-001 — Owner 2026-12-28: an agency with its own finance department sees no invoices and no billing, only
 * the budgets. The console closes a section for a whole workspace: every member is refused it (the owner too), every rail drops it
 * through `/me/access`, the budgets stay, reopening brings it back, and the change is in the workspace's trail with its reason.
 */
final class WorkspaceSectionsOffTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'Fixture Agency', 'slug' => 'fx-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'Owner', 'email' => 'owner@fixture.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'owner');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
    }

    private function admin(): User
    {
        $u = User::create(['name' => 'Operator', 'email' => 'op-'.uniqid().'@platform.test', 'password' => 'secret1234']);
        $u->forceFill(['is_platform_admin' => true, 'email_verified_at' => now()])->save();

        return $u;
    }

    /** @param list<string> $off */
    private function close(array $off, string $reason = 'Their own finance department invoices clients.'): TestResponse
    {
        Sanctum::actingAs($this->admin());

        return $this->putJson("/api/v1/admin/tenants/{$this->tenant->id}/sections", ['off' => $off, 'reason' => $reason]);
    }

    public function test_closing_invoices_and_the_subscription_refuses_them_to_the_owner_and_keeps_the_budgets(): void
    {
        $this->close(['invoices', 'subscription'])->assertOk()
            ->assertJsonPath('data.sections.3.key', 'invoices')
            ->assertJsonPath('data.sections.3.open', false);

        Sanctum::actingAs($this->owner);
        $this->getJson('/api/v1/billing/invoices')->assertForbidden();
        $this->getJson('/api/v1/subscriptions/current')->assertForbidden();
        $this->assertNotSame(403, $this->getJson('/api/v1/funding')->status());

        $me = $this->getJson('/api/v1/me/access')->assertOk();
        $this->assertNotContains('invoices', $me->json('data.sections'));
        $this->assertContains('budgets', $me->json('data.sections'));
        $this->assertSame(['invoices', 'subscription'], $me->json('data.workspace_off'));

        $audit = DB::table('audit_logs')->where('action', 'platform.tenant.sections_set')->where('tenant_id', $this->tenant->id)->first();
        $this->assertNotNull($audit);
        $this->assertSame('Their own finance department invoices clients.', $audit->reason);
    }

    public function test_reopening_shows_the_same_sections_again_on_the_next_request(): void
    {
        $this->close(['invoices'])->assertOk();
        $this->close([])->assertOk()->assertJsonPath('data.sections.3.open', true);

        Sanctum::actingAs($this->owner);
        $this->assertNotSame(403, $this->getJson('/api/v1/billing/invoices')->status());
        $this->assertContains('invoices', $this->getJson('/api/v1/me/access')->json('data.sections'));
        $this->assertSame([], $this->getJson('/api/v1/me/access')->json('data.workspace_off'));
    }

    public function test_a_change_needs_a_reason_and_known_sections_and_the_same_list_writes_nothing(): void
    {
        $this->close(['invoices'], '')->assertUnprocessable();
        $this->close(['payroll'])->assertUnprocessable();

        $this->close(['invoices'])->assertOk();
        $this->close(['invoices'])->assertOk()->assertJson(['message' => 'Nothing changed.']);
        $this->assertSame(1, DB::table('audit_logs')->where('action', 'platform.tenant.sections_set')->count());
        $this->assertSame(['invoices'], WorkspaceSections::of($this->tenant->refresh()));
    }

    public function test_a_workspace_member_cannot_close_or_read_another_workspaces_sections_from_the_console(): void
    {
        Sanctum::actingAs($this->owner);
        $this->putJson("/api/v1/admin/tenants/{$this->tenant->id}/sections", ['off' => ['invoices'], 'reason' => 'Trying it myself.'])->assertForbidden();
        $this->getJson("/api/v1/admin/tenants/{$this->tenant->id}/sections")->assertForbidden();
    }

    public function test_the_workspaces_own_access_center_no_longer_offers_a_closed_section(): void
    {
        $this->close(['invoices'])->assertOk();

        Sanctum::actingAs($this->owner);
        $keys = array_column($this->getJson('/api/v1/settings/access')->assertOk()->json('data.sections'), 'key');
        $this->assertNotContains('invoices', $keys);
        $this->assertContains('budgets', $keys);
    }
}
