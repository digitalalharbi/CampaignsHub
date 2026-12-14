<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** INFLUENCER-APPROVAL-LINK-001 — a link a client answers nominations through, one by one, without an account. Additive. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('influencer_nomination_links', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('token_hash', 64)->unique();
            $table->string('title', 160);
            $table->jsonb('nomination_ids');
            $table->boolean('show_fees')->default(false);
            $table->unsignedBigInteger('created_by')->nullable();
            $table->timestampTz('expires_at');
            $table->timestampTz('revoked_at')->nullable();
            $table->timestampTz('last_opened_at')->nullable();
            $table->timestampsTz();
            $table->index(['tenant_id', 'created_at']);
        });

        Schema::table('influencer_nominations', function (Blueprint $table): void {
            // Set when the answer came through a link: «قرار العميل», not a team member's.
            $table->uuid('decided_via_link_id')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('influencer_nominations', function (Blueprint $table): void {
            $table->dropColumn('decided_via_link_id');
        });
        Schema::dropIfExists('influencer_nomination_links');
    }
};
