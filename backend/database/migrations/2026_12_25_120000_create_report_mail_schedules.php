<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * REPORT-MAIL-SCHEDULE-001 (Owner 2026-12-25 08:02 «… يوصلها اشعار من كامبينز هب بالتقرير المطلوب والجدولة كذلك») — a report's
 * summary sent on a rhythm (yesterday, the last 7 days, the last month) to the addresses the sender chose, with a button to one link.
 *
 * A table of its own, beside the scheduled reports: `report_schedules`, its dispatcher and its approved message are not altered,
 * and no link row is written. Removing the report or the link removes its rhythm.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('report_mail_schedules', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('project_id');
            $table->uuid('report_id');
            $table->uuid('share_id');
            $table->jsonb('recipients');
            $table->string('cadence', 16);
            $table->unsignedTinyInteger('weekday')->nullable();
            $table->string('locale', 2)->default('ar');
            $table->string('subject', 300)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('active')->default(true);
            $table->timestampTz('next_run_at')->nullable();
            $table->timestampTz('last_run_at')->nullable();
            $table->jsonb('last_result')->nullable();
            $table->timestampsTz();

            $table->index(['active', 'next_run_at']);
            $table->index(['report_id']);
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('project_id')->references('id')->on('projects')->cascadeOnDelete();
            $table->foreign('report_id')->references('id')->on('reports')->cascadeOnDelete();
            $table->foreign('share_id')->references('id')->on('report_shares')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('report_mail_schedules');
    }
};
