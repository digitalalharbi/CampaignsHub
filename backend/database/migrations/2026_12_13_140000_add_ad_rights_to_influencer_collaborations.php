<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** PARTNERSHIP-RIGHTS-001 — additive: the right to promote a creator's content, and the code that grants it. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('influencer_collaborations', function (Blueprint $table) {
            $table->date('ad_rights_from')->nullable();
            $table->date('ad_rights_until')->nullable();
            $table->jsonb('ad_rights_channels')->nullable();
            // A Spark / Partnership Ads code lets whoever holds it run the post as an advertisement: stored encrypted.
            $table->text('partnership_code')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('influencer_collaborations', function (Blueprint $table) {
            $table->dropColumn(['ad_rights_from', 'ad_rights_until', 'ad_rights_channels', 'partnership_code']);
        });
    }
};
