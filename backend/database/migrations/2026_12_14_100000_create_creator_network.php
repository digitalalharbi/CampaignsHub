<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * CREATOR-NETWORK-001 — additive. The roster stays the one creator record; it gains what an import or a hand entry knows
 * (figures and audience, each dated and sourced), and the workspace gains saved lists and saved searches.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('influencers', function (Blueprint $table) {
            $table->jsonb('metrics')->nullable();
            $table->jsonb('audience')->nullable();
        });

        Schema::create('creator_lists', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->string('name');
            $table->unsignedBigInteger('created_by')->nullable();
            $table->timestampsTz();
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
        });

        Schema::create('creator_list_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('creator_list_id');
            $table->uuid('influencer_id');
            $table->timestampsTz();
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('creator_list_id')->references('id')->on('creator_lists')->cascadeOnDelete();
            $table->foreign('influencer_id')->references('id')->on('influencers')->cascadeOnDelete();
            $table->unique(['creator_list_id', 'influencer_id'], 'creator_list_items_unique');
        });

        Schema::create('creator_saved_searches', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->unsignedBigInteger('user_id');
            $table->string('title');
            $table->jsonb('filters');
            $table->timestampsTz();
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('creator_saved_searches');
        Schema::dropIfExists('creator_list_items');
        Schema::dropIfExists('creator_lists');
        Schema::table('influencers', function (Blueprint $table) {
            $table->dropColumn(['metrics', 'audience']);
        });
    }
};
