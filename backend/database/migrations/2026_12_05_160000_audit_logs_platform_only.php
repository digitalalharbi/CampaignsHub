<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * PLATFORM-OWNER-ACCESS-001 — Owner 2026-12-05 13:15 Riyadh: what the platform owner does inside a workspace is recorded in the
 * platform's trail only, not in the workspace's own. A row keeps its tenant (the platform console still names the workspace) and
 * says it is the platform's alone. Additive with a constant default, so Postgres adds it without rewriting the table.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('audit_logs', function (Blueprint $table): void {
            $table->boolean('platform_only')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('audit_logs', function (Blueprint $table): void {
            $table->dropColumn('platform_only');
        });
    }
};
