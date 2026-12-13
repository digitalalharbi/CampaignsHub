<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * HISTORY-FLOOR-001 — additive only: one new table, no existing row is touched.
 *
 * A project's «history floor» is the first day its figures were counted by the product BEFORE any historical backfill
 * existed for it. Budgets with no stated start count from the first day of real spend; once older days are fetched that
 * first day moves back and the remaining of an already-approved budget would silently fall. The floor keeps such a budget
 * counting from where it always counted. A budget with a stated start is unaffected, and a person may set one to count older spend.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('project_history_floors', function (Blueprint $table) {
            $table->uuid('project_id')->primary();
            $table->uuid('tenant_id')->index();
            $table->date('floor_date');
            $table->string('reason', 64)->default('historical_backfill');
            $table->timestampsTz();

            $table->foreign('project_id')->references('id')->on('projects')->cascadeOnDelete();
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('project_history_floors');
    }
};
