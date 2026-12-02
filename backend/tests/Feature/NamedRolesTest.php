<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Domains\Notifications\Services\EnrolMemberNotifications;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * TEAM-ROLES-NAMED-001 — «تسميات الصلاحيات ابي اسمي آلي وأعطيه خصائص أختارها مع وجود افتراضيات مثل الحالية» (Owner,
 * 2026-12-02). A ready-made role keeps its slug and its routing, takes the workspace's own name and boxes, and goes back
 * to the product's with one reset; a role the workspace makes from one routes as it.
 */
final class NamedRolesTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a', 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $this->owner = $this->member('owner@a.test', WorkspaceRolePresets::ensure((string) $this->tenant->id, WorkspaceRolePresets::OWNER));
    }

    private function member(string $email, Role $role): User
    {
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($user, $this->tenant, Portal::Agency, 'member');
        $user->roles()->syncWithoutDetaching([$role->id]);

        return $user;
    }

    /** @return array<string, mixed> */
    private function category(string $slug): array
    {
        $all = $this->getJson('/api/v1/settings/access')->assertOk()->json('data.categories');

        return collect($all)->firstWhere('slug', $slug);
    }

    public function test_a_ready_made_role_takes_the_workspaces_own_name_and_keeps_its_slug(): void
    {
        Sanctum::actingAs($this->owner);

        $this->putJson('/api/v1/settings/access/categories/project-manager', ['name' => 'مسؤول حساب'])->assertOk();

        $cat = $this->category('project-manager');
        $this->assertSame('مسؤول حساب', $cat['name_ar']);
        $this->assertSame('مسؤول حساب', $cat['name_en']);
        $this->assertTrue($cat['renamed']);
        $this->assertSame('project-manager', $cat['based_on']);
        $this->assertDatabaseHas('roles', ['tenant_id' => $this->tenant->id, 'slug' => 'project-manager', 'label' => 'مسؤول حساب']);
        $this->assertDatabaseHas('audit_logs', ['tenant_id' => $this->tenant->id, 'action' => 'access.category_updated', 'user_id' => $this->owner->id]);

        // Its own product name takes the label away again.
        $this->putJson('/api/v1/settings/access/categories/project-manager', ['name' => 'مدير مشروع'])->assertOk();
        $this->assertFalse($this->category('project-manager')['renamed']);
        $this->assertDatabaseHas('roles', ['tenant_id' => $this->tenant->id, 'slug' => 'project-manager', 'label' => null]);
    }

    public function test_no_two_roles_read_the_same(): void
    {
        Sanctum::actingAs($this->owner);

        $this->putJson('/api/v1/settings/access/categories/project-manager', ['name' => 'المالية'])->assertStatus(422);
        $this->putJson('/api/v1/settings/access/categories/project-manager', ['name' => 'مسؤول حساب'])->assertOk();
        $this->postJson('/api/v1/settings/access/categories', ['name' => 'مسؤول حساب', 'from' => 'viewer'])->assertStatus(422);
        $this->putJson('/api/v1/settings/access/categories/analyst', ['name' => 'مسؤول حساب'])->assertStatus(422);
    }

    public function test_a_ready_made_roles_boxes_are_edited_and_put_back(): void
    {
        Sanctum::actingAs($this->owner);

        $this->putJson('/api/v1/settings/access/categories/project-manager', ['name' => 'مسؤول حساب', 'areas' => ['finance' => 'none']])->assertOk();
        $cat = $this->category('project-manager');
        $this->assertTrue($cat['edited']);
        $this->assertSame('none', $cat['areas']['finance']['level']);

        $this->postJson('/api/v1/settings/access/categories/project-manager/reset')->assertOk();
        $cat = $this->category('project-manager');
        $this->assertFalse($cat['edited']);
        $this->assertFalse($cat['renamed']);
        $this->assertSame('مدير مشروع', $cat['name_ar']);
        $this->assertEqualsCanonicalizing(
            WorkspaceRolePresets::defaults('project-manager'),
            Role::where('tenant_id', $this->tenant->id)->where('slug', 'project-manager')->firstOrFail()->permissions()->pluck('key')->all(),
        );
        $this->assertDatabaseHas('audit_logs', ['tenant_id' => $this->tenant->id, 'action' => 'access.category_reset']);
    }

    public function test_the_agency_manager_is_renamed_only(): void
    {
        Sanctum::actingAs($this->owner);

        $this->putJson('/api/v1/settings/access/categories/tenant-owner', ['areas' => ['finance' => 'none']])->assertStatus(422);
        $this->putJson('/api/v1/settings/access/categories/tenant-owner', ['name' => 'المدير العام'])->assertOk();

        $this->assertSame('المدير العام', $this->category('tenant-owner')['name_ar']);
        $this->assertCount(Permission::count(), Role::where('tenant_id', $this->tenant->id)->where('slug', 'tenant-owner')->firstOrFail()->permissions);
    }

    public function test_only_the_owner_renames_or_resets(): void
    {
        $finance = $this->member('fin@a.test', WorkspaceRolePresets::ensure((string) $this->tenant->id, WorkspaceRolePresets::FINANCE));
        $finance->roles()->first()->givePermissionTo('settings.manage');
        Sanctum::actingAs($finance);

        $this->putJson('/api/v1/settings/access/categories/project-manager', ['name' => 'X role'])->assertForbidden();
        $this->postJson('/api/v1/settings/access/categories/project-manager/reset')->assertForbidden();
    }

    public function test_a_role_made_from_a_ready_made_one_routes_as_it(): void
    {
        Sanctum::actingAs($this->owner);

        $slug = $this->postJson('/api/v1/settings/access/categories', ['name' => 'مشرف حملات', 'from' => 'project-manager'])->assertStatus(201)->json('data.slug');
        $made = Role::where('tenant_id', $this->tenant->id)->where('slug', $slug)->firstOrFail();
        $this->assertSame('project-manager', $made->based_on);
        $this->assertSame('project-manager', $made->preset());
        $this->assertSame('project-manager', $this->category($slug)['based_on']);

        // A copy of a copy keeps the ready-made role behind it.
        $copy = $this->postJson('/api/v1/settings/access/categories', ['name' => 'مشرف ثاني', 'from' => $slug])->assertStatus(201)->json('data.slug');
        $this->assertSame('project-manager', Role::where('slug', $copy)->value('based_on'));

        $member = $this->member('lead@a.test', $made);
        $this->assertSame('project-manager', app(EnrolMemberNotifications::class)->roleKey($member, (string) $this->tenant->id));
        $this->holdingTenant((string) $this->tenant->id);
        $this->assertTrue($member->hasPreset(WorkspaceRolePresets::PROJECT_MANAGER));
        $this->assertFalse($member->hasRole(WorkspaceRolePresets::PROJECT_MANAGER));
    }

    public function test_nothing_is_ever_routed_as_the_agency_manager_by_copy(): void
    {
        Sanctum::actingAs($this->owner);

        $slug = $this->postJson('/api/v1/settings/access/categories', ['name' => 'شبه مدير', 'from' => 'tenant-owner'])->assertStatus(201)->json('data.slug');

        $this->assertNull(Role::where('slug', $slug)->value('based_on'));
        $this->assertNull(Role::presetOf($slug, WorkspaceRolePresets::OWNER));
    }

    public function test_the_members_list_names_the_role_and_never_prints_its_slug(): void
    {
        $this->member('pm@a.test', WorkspaceRolePresets::ensure((string) $this->tenant->id, WorkspaceRolePresets::PROJECT_MANAGER));
        Sanctum::actingAs($this->owner);

        $members = collect($this->withHeader('Accept-Language', 'ar')->getJson('/api/v1/agency/team')->assertOk()->json('data.members'));
        $this->assertSame('مدير مشروع', $members->firstWhere('user.email', 'pm@a.test')['role_name']);
        $this->assertSame('مدير الوكالة', $members->firstWhere('user.email', 'owner@a.test')['role_name']);
    }
}
