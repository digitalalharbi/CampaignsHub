<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * SPEND-CAPS-013 — a ceiling the owner puts on the budgets CampaignsHub may set: on a whole project, on one platform, on one ad
 * account or on one campaign, for the daily budgets added together or for the lifetime budgets added together. Revoking keeps the row.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('agent_spend_caps', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('project_id');
            $table->string('scope', 16);                     // project, platform, account, campaign
            $table->string('kind', 16);                      // daily, lifetime
            $table->string('provider', 32)->nullable();
            $table->uuid('external_account_id')->nullable();
            $table->string('target_external_id', 128)->nullable();
            $table->decimal('amount', 14, 2);
            $table->string('currency', 8);
            $table->text('note')->nullable();
            $table->unsignedBigInteger('created_by');
            $table->timestampTz('revoked_at')->nullable();
            $table->unsignedBigInteger('revoked_by')->nullable();
            $table->timestampsTz();
            $table->index(['project_id', 'revoked_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('agent_spend_caps');
    }
};
