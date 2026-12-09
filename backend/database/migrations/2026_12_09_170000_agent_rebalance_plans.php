<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * REBALANCE-011 — a cross-platform budget move kept as ONE record: what was planned (cuts then raises), the fingerprint the
 * person approved, where it stands, and how much was freed and raised. The raises are only created once the cuts are read back
 * from the platforms, so the record is what makes the order and the conservation checkable afterwards.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('agent_rebalance_plans', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('project_id')->index();
            $table->unsignedBigInteger('created_by')->nullable();
            $table->string('status', 24);                    // planned, empty, decreasing, raising, done, done_partial, aborted
            $table->unsignedSmallInteger('days');
            $table->decimal('shift_percent', 6, 2);
            $table->string('currency', 8)->nullable();
            $table->string('plan_hash', 64);
            $table->jsonb('plan');                           // cuts, raises, skipped families, proposal ids once started
            $table->decimal('freed', 14, 2)->default(0);
            $table->decimal('raised', 14, 2)->default(0);
            $table->string('note', 255)->nullable();
            $table->timestampTz('started_at')->nullable();
            $table->timestampTz('finished_at')->nullable();
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('agent_rebalance_plans');
    }
};
