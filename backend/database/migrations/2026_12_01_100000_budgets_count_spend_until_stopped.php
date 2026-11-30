<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * BUDGET-STRICT-SPEND-001 / BUDGET-TOLERANCE-001 — Owner 2026-12-01.
 *
 *  - `project_funding.tolerance` (SAR, default 50): how far below zero the remaining may go before it is «تجاوزت الميزانية».
 *  - Every live (not voided) budget whose period had a stated end is OPENED: spend is counted to today whatever the end says,
 *    and an end that still sat on the budget would only mislead. Each opening is one ledger entry (an `adjustment` of 0 with
 *    the period before and after in `meta`, the same shape the period edit writes), so «تراجع» on the budget puts the end back
 *    and the history says when and why it changed. Nothing in `funding_payments` is edited or deleted.
 *
 * down() drops the column and puts each opened end back from the entry's own `meta`; the entries stay (append-only).
 */
return new class extends Migration
{
    private const KEY = 'strict-spend:2026-12-01';

    public function up(): void
    {
        if (! Schema::hasColumn('project_funding', 'tolerance')) {
            Schema::table('project_funding', function (Blueprint $table): void {
                $table->decimal('tolerance', 18, 2)->default(50);
            });
        }

        $today = Carbon::today('Asia/Riyadh')->toDateString();
        $rows = DB::table('project_funding')->whereNull('voided_at')->whereNotNull('ends_on')->get();
        foreach ($rows as $f) {
            if (DB::table('funding_payments')->where('project_id', $f->project_id)->where('idempotency_key', self::KEY)->exists()) {
                continue;
            }
            $start = $f->starts_on === null ? null : Carbon::parse((string) $f->starts_on)->toDateString();
            $end = Carbon::parse((string) $f->ends_on)->toDateString();
            $note = 'فتح الفترة — الإنفاق يُحسب حتى إيقاف الحملات (كانت تنتهي '.$end.')';
            DB::table('funding_payments')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $f->tenant_id,
                'client_workspace_id' => $f->client_workspace_id,
                'project_id' => $f->project_id,
                'kind' => 'adjustment',
                'amount' => 0,
                'currency' => 'SAR',
                'amount_sar' => 0,
                'rate' => 1,
                'rate_date' => $today,
                'rate_source' => 'ledger',
                'paid_on' => $today,
                'reference' => null,
                'note' => $note,
                'reason' => $note,
                'idempotency_key' => self::KEY,
                'meta' => json_encode([
                    'period_before' => ['start' => $start, 'end' => $end],
                    'period_after' => ['start' => $start, 'end' => null],
                    'mode_before' => $f->payment_mode ?? 'direct', 'mode_after' => $f->payment_mode ?? 'direct',
                    'plan_before' => $f->platform_plan === null ? null : json_decode((string) $f->platform_plan, true),
                    'plan_after' => $f->platform_plan === null ? null : json_decode((string) $f->platform_plan, true),
                    'strict_spend' => true,
                ], JSON_UNESCAPED_UNICODE),
                'created_by' => null,
                'created_at' => now(),
            ]);
            DB::table('project_funding')->where('id', $f->id)->update(['ends_on' => null, 'updated_at' => now()]);
        }
    }

    public function down(): void
    {
        $entries = DB::table('funding_payments')->where('idempotency_key', self::KEY)->get(['project_id', 'meta']);
        foreach ($entries as $e) {
            $meta = json_decode((string) $e->meta, true);
            $end = $meta['period_before']['end'] ?? null;
            if (is_string($end)) {
                DB::table('project_funding')->where('project_id', $e->project_id)->update(['ends_on' => $end]);
            }
        }
        if (Schema::hasColumn('project_funding', 'tolerance')) {
            Schema::table('project_funding', function (Blueprint $table): void {
                $table->dropColumn('tolerance');
            });
        }
    }
};
