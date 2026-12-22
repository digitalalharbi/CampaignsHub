<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * TRACKER-ORDER-LEDGER-001 (Owner 2026-12-22) — a store with no Salla or Zid app (most clients) is read through its tag manager
 * only, so the order event carries what the storefront announced at the purchase: value, currency, coupon and item count.
 * Additive and nullable: no row changes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('store_touches', function (Blueprint $table): void {
            $table->decimal('order_value', 14, 2)->nullable();
            $table->string('order_currency', 3)->nullable();
            $table->string('coupon', 64)->nullable();
            $table->unsignedSmallInteger('item_count')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('store_touches', function (Blueprint $table): void {
            $table->dropColumn(['order_value', 'order_currency', 'coupon', 'item_count']);
        });
    }
};
