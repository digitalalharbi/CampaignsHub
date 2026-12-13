<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** INFLUENCER-PIPELINE-001 — when somebody recorded that the creator was paid. A record only; no money moves here. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('influencer_collaborations', function (Blueprint $table): void {
            $table->timestampTz('creator_paid_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('influencer_collaborations', function (Blueprint $table): void {
            $table->dropColumn('creator_paid_at');
        });
    }
};
