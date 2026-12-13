<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * SOCIAL-ACCOUNTS-001 — additive only: four new tables, no existing row or column is touched.
 *
 * A social or creator profile is not an ad account, so it does not live among `provider_connections` and
 * `external_accounts`: every advertising sweep, report and alert reads those. A count the platform did not give is
 * NULL, never zero.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('social_connections', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('project_id');
            $table->string('provider', 32);
            $table->text('access_token')->nullable(); // cleared when the person disconnects; the history stays
            $table->text('refresh_token')->nullable();
            $table->timestampTz('token_expires_at')->nullable();
            $table->jsonb('scopes')->nullable();
            $table->string('status', 16)->default('connected'); // connected | error | disconnected
            $table->text('last_error')->nullable();
            $table->unsignedBigInteger('created_by')->nullable();
            $table->timestampsTz();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('project_id')->references('id')->on('projects')->cascadeOnDelete();
            $table->index(['project_id', 'provider']);
        });

        Schema::create('social_profiles', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('project_id');
            $table->uuid('social_connection_id');
            $table->uuid('influencer_id')->nullable();
            $table->string('provider', 32);
            $table->string('external_id');
            $table->string('handle')->nullable();
            $table->string('name')->nullable();
            $table->text('avatar_url')->nullable();
            $table->text('url')->nullable();
            $table->unsignedBigInteger('followers')->nullable();
            $table->unsignedBigInteger('posts_count')->nullable();
            $table->text('profile_token')->nullable();
            $table->timestampTz('last_synced_at')->nullable();
            $table->text('last_error')->nullable();
            $table->timestampsTz();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('project_id')->references('id')->on('projects')->cascadeOnDelete();
            $table->foreign('social_connection_id')->references('id')->on('social_connections')->cascadeOnDelete();
            $table->foreign('influencer_id')->references('id')->on('influencers')->nullOnDelete();
            $table->unique(['project_id', 'provider', 'external_id'], 'social_profiles_identity_unique');
        });

        Schema::create('social_posts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('social_profile_id');
            $table->string('external_id');
            $table->string('kind', 32)->nullable();
            $table->text('caption')->nullable();
            $table->text('url')->nullable();
            $table->text('thumbnail_url')->nullable();
            $table->timestampTz('published_at')->nullable();
            foreach (['views', 'reach', 'likes', 'comments', 'shares', 'saves'] as $metric) {
                $table->unsignedBigInteger($metric)->nullable();
            }
            $table->timestampsTz();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('social_profile_id')->references('id')->on('social_profiles')->cascadeOnDelete();
            $table->unique(['social_profile_id', 'external_id'], 'social_posts_identity_unique');
            $table->index(['social_profile_id', 'published_at']);
        });

        Schema::create('social_profile_days', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('social_profile_id');
            $table->date('date');
            $table->unsignedBigInteger('followers')->nullable();
            $table->unsignedBigInteger('posts_count')->nullable();
            $table->timestampsTz();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('social_profile_id')->references('id')->on('social_profiles')->cascadeOnDelete();
            $table->unique(['social_profile_id', 'date'], 'social_profile_days_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('social_profile_days');
        Schema::dropIfExists('social_posts');
        Schema::dropIfExists('social_profiles');
        Schema::dropIfExists('social_connections');
    }
};
