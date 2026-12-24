<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * REPORTS-BY-CLIENT-001 (Owner 2026-12-24) — which link the client holds, remembered beside the links, never on them.
 *
 * Owner 20:40: «لا تغير من التقارير ولا تتآثر ابدا الروابط لانها مع العملاء». So the mark is a table of its own: `report_shares` is
 * not altered, no link row is written, and the public report never reads this. Removing a link removes its mark.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('report_share_client_marks', function (Blueprint $table) {
            $table->uuid('share_id')->primary();
            $table->uuid('tenant_id')->index();
            $table->foreignId('marked_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('marked_at');

            $table->foreign('share_id')->references('id')->on('report_shares')->cascadeOnDelete();
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('report_share_client_marks');
    }
};
