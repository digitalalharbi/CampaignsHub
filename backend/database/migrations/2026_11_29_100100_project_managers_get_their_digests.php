<?php

declare(strict_types=1);

use App\Domains\Access\Support\WorkspaceRolePresets;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

/**
 * PM-DIGEST-DEFAULTS-001 — Owner 2026-11-29: «احتاج افتراضي يوصل لمدراء المشاريع: ملخص المشاريع عن يوم امس وفق صلاحياتهم،
 * وتنبيهات قرب انتهاء الميزانية واذا انتهت، وملخص كل مشروع وفق صلاحياتهم».
 *
 * The role defaults exist (NOTIFY-ROLE-DEFAULTS-001: daily «ملخص المشاريع» about yesterday, one summary per project, alerts),
 * but they were given only to members enrolled after them; the project managers already in a workspace kept older rows.
 * This runs the existing, audited path — `notifications:enrol-members --apply --role-defaults` — for the project-manager
 * role only: a member with no row is enrolled with the role defaults, and an existing row has ONLY its digest switches
 * aligned, one audit row per person with the before and after (`notifications.role_defaults_applied`). Channels, hour,
 * language and project narrowing are untouched, and `DigestScope` still sends each manager his own projects only.
 *
 * `down()` does nothing on purpose: the before of every row is in its audit record, and a member can switch any digest
 * off again from his notification settings.
 */
return new class extends Migration
{
    public function up(): void
    {
        Artisan::call('notifications:enrol-members', [
            '--apply' => true,
            '--role-defaults' => true,
            '--role' => WorkspaceRolePresets::PROJECT_MANAGER,
        ]);
    }

    public function down(): void
    {
        // Reversal is per person, from the audit record and the member's own settings (see above).
    }
};
