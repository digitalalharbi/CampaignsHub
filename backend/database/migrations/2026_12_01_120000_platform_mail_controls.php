<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * MAIL-CONTROL-001 — the platform's email switches, one per group of emails.
 *
 * Purely additive and nullable, and it writes no row. Null reads as every group ON, which is what the platform sends today, so
 * deploying this changes nothing until a Super Admin turns a group off.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('platform_settings', function (Blueprint $table): void {
            $table->json('mail_controls')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('platform_settings', function (Blueprint $table): void {
            $table->dropColumn('mail_controls');
        });
    }
};
