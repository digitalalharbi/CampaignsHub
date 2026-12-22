<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * STORE-READ-COMPLETE-001 (Owner 2026-12-22 21:02, «طلبات المتجر من التقارير سلة 5500 لكن بالمزامنة مع كامبينز هب يقول 2168 … برر وقارن
 * واثبت») — how many orders the store itself says it holds for each merchant day, as its own listing reported it when the day was
 * read. Compared with the orders stored for that day, it proves whether the matching reads a whole store or a part of it.
 * A new table, no row elsewhere changes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('commerce_store_day_counts', function (Blueprint $table): void {
            $table->uuid('tenant_id')->index();
            $table->uuid('external_account_id');
            $table->date('day');
            $table->unsignedInteger('reported');
            $table->timestampTz('read_at');

            $table->primary(['external_account_id', 'day']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('commerce_store_day_counts');
    }
};
