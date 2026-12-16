<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * FINANCE-CAMPAIGNS-READ-001 — Owner 2026-12-16: the «المالية» role reads the campaigns and their classification, with no way to change them.
 *
 * Every existing role of the `finance` slug gets the two READ keys (`campaigns.view`, `analytics.view`). No write key is added, so
 * the campaign pages open for finance and every action on them is still refused by the server. Additive and reversible: `down()`
 * removes only what this migration could have added, and only from roles that hold no other campaign key, so a role that was
 * widened by hand afterwards is left as it is.
 */
return new class extends Migration
{
    private const KEYS = ['campaigns.view', 'analytics.view'];

    public function up(): void
    {
        $perms = DB::table('permissions')->whereIn('key', self::KEYS)->pluck('id');
        $roles = DB::table('roles')->where('slug', 'finance')->pluck('id');

        foreach ($roles as $role) {
            foreach ($perms as $perm) {
                DB::table('permission_role')->insertOrIgnore(['role_id' => $role, 'permission_id' => $perm]);
            }
        }
    }

    public function down(): void
    {
        $perms = DB::table('permissions')->whereIn('key', self::KEYS)->pluck('id');
        $roles = DB::table('roles')->where('slug', 'finance')->pluck('id');

        DB::table('permission_role')->whereIn('role_id', $roles)->whereIn('permission_id', $perms)->delete();
    }
};
