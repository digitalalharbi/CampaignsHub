<?php

declare(strict_types=1);

use App\Domains\Access\Support\WorkspaceRolePresets;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * PM-TWO-JOBS-001 — Owner 2026-11-29: «عدل الافتراضيات لمدراء المشاريع».
 *
 * A tenant's `project-manager` role was created from the preset of its day, and `WorkspaceRolePresets::ensure` never
 * rewrites a role that exists. The Smart Code role still carried campaign writes, reports, tasks, requests and
 * conversations, so a project manager met pages full of «ليس لديك صلاحية» and screens he was never meant to see.
 *
 * Every tenant's `project-manager` role is set to the current preset. The keys each role held before are written to
 * `audit_logs` (action `access.role_preset_reapplied`, `before` / `after`), and `down()` restores exactly those keys
 * from that record, so the change is reversible role by role. Nothing else is touched: other roles, memberships,
 * client scopes and per-member overrides stay as they are.
 */
return new class extends Migration
{
    private const ACTION = 'access.role_preset_reapplied';

    public function up(): void
    {
        $permissionIds = DB::table('permissions')->whereIn('key', WorkspaceRolePresets::PROJECT_MANAGER_KEYS)->pluck('id', 'key');
        $after = $permissionIds->keys()->sort()->values()->all();

        $roles = DB::table('roles')->where('slug', WorkspaceRolePresets::PROJECT_MANAGER)->whereNotNull('tenant_id')->get(['id', 'tenant_id']);

        foreach ($roles as $role) {
            DB::transaction(function () use ($role, $permissionIds, $after): void {
                $before = DB::table('permission_role as pr')->join('permissions as p', 'p.id', '=', 'pr.permission_id')
                    ->where('pr.role_id', $role->id)->orderBy('p.key')->pluck('p.key')->all();
                if ($before === $after) {
                    return;
                }

                DB::table('permission_role')->where('role_id', $role->id)->delete();
                DB::table('permission_role')->insert($permissionIds->values()->map(static fn ($id): array => ['role_id' => $role->id, 'permission_id' => $id])->all());

                DB::table('audit_logs')->insert([
                    'id' => (string) Str::uuid(),
                    'tenant_id' => $role->tenant_id,
                    'user_id' => null,
                    'action' => self::ACTION,
                    'entity_type' => 'role',
                    'entity_id' => (string) $role->id,
                    'before' => json_encode(['permissions' => $before]),
                    'after' => json_encode(['permissions' => $after, 'preset' => WorkspaceRolePresets::PROJECT_MANAGER]),
                    'reason' => 'PM-TWO-JOBS-001',
                    'created_at' => now(),
                ]);
            });
        }
    }

    public function down(): void
    {
        $rows = DB::table('audit_logs')->where('action', self::ACTION)->where('reason', 'PM-TWO-JOBS-001')->orderByDesc('created_at')->get(['entity_id', 'before']);
        $done = [];

        foreach ($rows as $row) {
            $roleId = (int) $row->entity_id;
            if (isset($done[$roleId]) || ! DB::table('roles')->where('id', $roleId)->exists()) {
                continue;
            }
            $done[$roleId] = true;
            $keys = (array) (json_decode((string) $row->before, true)['permissions'] ?? []);

            DB::transaction(function () use ($roleId, $keys): void {
                DB::table('permission_role')->where('role_id', $roleId)->delete();
                $ids = DB::table('permissions')->whereIn('key', $keys)->pluck('id');
                DB::table('permission_role')->insert($ids->map(static fn ($id): array => ['role_id' => $roleId, 'permission_id' => $id])->all());
            });
        }
    }
};
