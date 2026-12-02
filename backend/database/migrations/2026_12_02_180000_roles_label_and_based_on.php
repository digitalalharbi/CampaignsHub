<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * TEAM-ROLES-NAMED-001 — «تسميات الصلاحيات ابي اسمي آلي … مع وجود افتراضيات مثل الحالية» (Owner, 2026-12-02).
 *
 * `label` — the workspace's own name for a ready-made role («مدير مشروع» → «مسؤول حساب»). Null keeps the product's
 * name. The slug never changes, so everything that routes by the ready-made role keeps working.
 *
 * `based_on` — the ready-made role a role the workspace made was started from. Budget notices, summary defaults and
 * the home board follow it, so a renamed copy of «مدير مشروع» still receives what a project manager receives.
 *
 * Both are additive and nullable: no existing row changes meaning.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('roles', function (Blueprint $table): void {
            $table->string('label', 60)->nullable()->after('name');
            $table->string('based_on', 40)->nullable()->after('slug');
        });
    }

    public function down(): void
    {
        Schema::table('roles', function (Blueprint $table): void {
            $table->dropColumn(['label', 'based_on']);
        });
    }
};
