<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * META-AD-GRAIN-FORM-LEADS-001 — the ad grain keeps the native form's leads.
 *
 * NASEL Riwaq, 2026-12-01: Meta Ads Manager counts 87 instant-form leads on the lead-form campaign for
 * 2 November – 1 December, the report's campaign figures say 87, and every Meta content card read «غير متاح».
 * `MetaConnector::mapInsightRow()` maps `onsite_conversion.lead_grouped` to `form_leads` at every level, and
 * `entity_daily_metrics` had no column for it, so `UpsertEntityDailyMetrics` dropped it at the ad grain.
 *
 * Additive and nullable: existing rows keep «not reported» until the next sync of their window writes the figure.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasColumn('entity_daily_metrics', 'form_leads')) {
            return;
        }

        Schema::table('entity_daily_metrics', function (Blueprint $table): void {
            $table->decimal('form_leads', 24, 6)->nullable();
        });
    }

    public function down(): void
    {
        if (! Schema::hasColumn('entity_daily_metrics', 'form_leads')) {
            return;
        }

        Schema::table('entity_daily_metrics', function (Blueprint $table): void {
            $table->dropColumn('form_leads');
        });
    }
};
