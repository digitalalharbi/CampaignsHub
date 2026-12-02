<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * UNSUBSCRIBE-MANDATORY-001 — a queued message that nobody's switch or unsubscribe may hold back.
 *
 * An urgent budget notice (FINANCE-CHASE-001, BUDGET-STRICT-ALERT-001) is mailed under its type's kind (`project_budget`),
 * and the worker that sends it read only the kind: a reader who had once left «ميزانية المشروع» from a link never received
 * the mandatory chase. The row now says so itself, so the worker needs nothing but the row.
 *
 * Additive, with a constant default: Postgres 11+ adds it without rewriting the table, and every existing row reads false —
 * what it was.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mail_deliveries', function (Blueprint $table): void {
            $table->boolean('mandatory')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('mail_deliveries', function (Blueprint $table): void {
            $table->dropColumn('mandatory');
        });
    }
};
