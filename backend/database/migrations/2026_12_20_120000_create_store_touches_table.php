<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * STORE-TRAIL-001 (Owner 2026-12-20) — what the store's own first-party script saw: a visit that arrived from an ad, and the order
 * the same visitor completed. Additive: no existing table or column changes, and an order's own stored evidence is never rewritten.
 *
 * What is kept is deliberately small: a random visitor id (never a name, phone or e-mail), the allow-listed UTM and click-id fields,
 * the landing PATH (no query string) and the referring HOST. `event_key` makes a retried delivery a no-op.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('store_touches', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('external_account_id');
            // 'visit' = a landing that carried evidence; 'order' = the thank-you page, which knows the visitor AND the order id.
            $table->string('kind', 12);
            $table->string('visitor_id', 48);
            $table->string('order_external_id', 64)->nullable();
            $table->timestampTz('occurred_at');
            $table->string('utm_source', 190)->nullable();
            $table->string('utm_medium', 190)->nullable();
            $table->string('utm_campaign', 190)->nullable();
            $table->string('utm_content', 190)->nullable();
            $table->string('utm_term', 190)->nullable();
            $table->string('click_id', 190)->nullable();
            $table->string('click_id_provider', 32)->nullable();
            $table->string('landing_path', 300)->nullable();
            $table->string('referrer_host', 190)->nullable();
            $table->string('event_key', 64);
            $table->timestampsTz();

            $table->unique(['external_account_id', 'event_key']);
            $table->index(['external_account_id', 'order_external_id']);
            $table->index(['external_account_id', 'visitor_id', 'occurred_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('store_touches');
    }
};
