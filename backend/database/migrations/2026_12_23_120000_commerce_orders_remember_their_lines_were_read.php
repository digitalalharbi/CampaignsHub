<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * SALLA-ORDER-LINES-001 (Owner 2026-12-23) — Salla keeps an order's lines behind their own endpoint. The moment an order's lines
 * were read is kept, so each order is asked for them once, even one that has none. Additive and nullable: no existing row changes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('commerce_orders', function (Blueprint $table): void {
            $table->timestampTz('lines_read_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('commerce_orders', function (Blueprint $table): void {
            $table->dropColumn('lines_read_at');
        });
    }
};
