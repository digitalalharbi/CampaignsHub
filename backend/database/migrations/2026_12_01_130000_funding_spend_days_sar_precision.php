<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * FUNDING-SAR-PRECISION-001 — `funding_spend_days.amount_sar` keeps 6 places instead of 2.
 *
 * A day's riyals were rounded to the halala and then added, so an account's month drifted from «its spend × the rate»
 * (November 2026: 0.53 ر.س short across the statement). Widening the column changes no stored figure; the next
 * `funding:refresh` (every 30 minutes) rewrites each row at the new precision from the same synced spend.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('ALTER TABLE funding_spend_days ALTER COLUMN amount_sar TYPE numeric(24,6)');
    }

    public function down(): void
    {
        // Back to halalas: each stored day is rounded to 2 places, as it was before.
        DB::statement('ALTER TABLE funding_spend_days ALTER COLUMN amount_sar TYPE numeric(18,2) USING round(amount_sar, 2)');
    }
};
