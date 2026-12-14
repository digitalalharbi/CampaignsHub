<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** INFLUENCER-APPROVAL-LINK-001 — the day chosen when a nomination is approved by «جدولة الموعد». Additive. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('influencer_nominations', function (Blueprint $table): void {
            $table->date('scheduled_on')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('influencer_nominations', function (Blueprint $table): void {
            $table->dropColumn('scheduled_on');
        });
    }
};
