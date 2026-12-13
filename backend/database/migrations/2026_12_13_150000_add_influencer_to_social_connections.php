<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** SOCIAL-CREATOR-LINK-001 — additive: the creator a consent was asked from, so their profiles arrive as theirs. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('social_connections', function (Blueprint $table) {
            $table->uuid('influencer_id')->nullable();
            $table->foreign('influencer_id')->references('id')->on('influencers')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('social_connections', function (Blueprint $table) {
            $table->dropForeign(['influencer_id']);
            $table->dropColumn('influencer_id');
        });
    }
};
