<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * STORE-JOURNEY-001 (Owner 2026-12-22) — the store's script reports the shopper's steps (sign-in, add to cart, checkout, order),
 * each with the store's own customer id and cart id when the storefront knows them, so an order joins its visitor by the order id,
 * by the customer or by the cart. Additive and nullable: no row changes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('store_touches', function (Blueprint $table): void {
            $table->string('customer_external_id', 64)->nullable();
            $table->string('cart_external_id', 64)->nullable();
            $table->index(['external_account_id', 'customer_external_id']);
        });
    }

    public function down(): void
    {
        Schema::table('store_touches', function (Blueprint $table): void {
            $table->dropIndex(['external_account_id', 'customer_external_id']);
            $table->dropColumn(['customer_external_id', 'cart_external_id']);
        });
    }
};
