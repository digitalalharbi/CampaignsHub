<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * FUNDING-MONTH-RESTATE-001 — additive only: a correction of a fixed month, written BESIDE it.
 *
 * `funding_month_summaries` stays as it was fixed; nothing here edits it. A restatement holds the corrected figures, the figures it
 * replaces and why. Withdrawing it (`reverted_at`) brings the fixed month back exactly.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('funding_month_restatements', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('project_id');
            $table->char('month', 7);
            $table->jsonb('figures');
            $table->jsonb('replaces');
            $table->string('cause', 64);
            $table->text('reason');
            $table->timestampTz('created_at')->useCurrent();
            $table->timestampTz('reverted_at')->nullable();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('project_id')->references('id')->on('projects')->cascadeOnDelete();
        });
        // One correction in force per project and month.
        DB::statement('CREATE UNIQUE INDEX funding_month_restatements_live ON funding_month_restatements (project_id, month) WHERE reverted_at IS NULL');
    }

    public function down(): void
    {
        Schema::dropIfExists('funding_month_restatements');
    }
};
