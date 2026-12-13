<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * HISTORY-BACKFILL-001 — additive only: two new tables, no existing row or column is touched.
 *
 * One `historical_backfills` row is the plan for one bound ad account of one project; its `historical_backfill_windows` are the
 * date ranges still to be read, newest first. A window ends in exactly one of: done (rows stored), empty (the provider answered
 * and had nothing — a confirmed zero), unavailable (the provider refuses that far back — NOT a zero), failed (retryable).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('historical_backfills', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('project_id');
            $table->uuid('external_account_id');
            $table->string('provider');
            $table->string('status', 16)->default('pending'); // pending | running | paused | completed | cancelled
            $table->date('horizon_from');
            $table->date('horizon_to');
            $table->date('first_available_date')->nullable();
            $table->date('last_available_date')->nullable();
            $table->timestampTz('paused_at')->nullable();
            $table->timestampTz('started_at')->nullable();
            $table->timestampTz('finished_at')->nullable();
            $table->unsignedBigInteger('requested_by')->nullable();
            $table->jsonb('meta')->nullable();
            $table->timestampsTz();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('project_id')->references('id')->on('projects')->cascadeOnDelete();
            $table->foreign('external_account_id')->references('id')->on('external_accounts')->cascadeOnDelete();
            $table->index(['external_account_id', 'project_id', 'status'], 'historical_backfills_binding_status_idx');
        });

        Schema::create('historical_backfill_windows', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('backfill_id');
            $table->date('window_from');
            $table->date('window_to');
            $table->string('status', 16)->default('pending'); // pending | running | done | empty | unavailable | failed
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->unsignedInteger('rows_found')->nullable();
            $table->uuid('metric_sync_run_id')->nullable();
            $table->text('error')->nullable();
            $table->timestampTz('finished_at')->nullable();
            $table->timestampsTz();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('backfill_id')->references('id')->on('historical_backfills')->cascadeOnDelete();
            $table->foreign('metric_sync_run_id')->references('id')->on('metric_sync_runs')->nullOnDelete();
            $table->unique(['backfill_id', 'window_from'], 'historical_backfill_windows_unique');
            $table->index(['backfill_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('historical_backfill_windows');
        Schema::dropIfExists('historical_backfills');
    }
};
