<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * SALLA-ORDER-SOURCE-001 (Owner 2026-12-22) — Salla's order list carries no `source_details`; only the order's details do. The
 * moment an order's source was read from its details is kept, so each order is read for its source once and never again.
 * Additive and nullable: no existing row changes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('commerce_orders', function (Blueprint $table): void {
            $table->timestampTz('source_read_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('commerce_orders', function (Blueprint $table): void {
            $table->dropColumn('source_read_at');
        });
    }
};
