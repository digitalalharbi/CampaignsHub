<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * MANDATE-009 — an owner's standing authorisation for one project: which actions, on which platforms, within which limits,
 * until when. A change that falls inside it is carried out without a person pressing «approve» on each one; the mandate is
 * the approval. Revoking keeps the row (revoked_at) so who allowed what, and when, survives.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('agent_execution_mandates', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('project_id');
            $table->unsignedBigInteger('granted_by');
            $table->timestampTz('granted_at');
            $table->timestampTz('expires_at');
            $table->jsonb('actions');                       // list of ProposalAction values
            $table->jsonb('providers')->nullable();         // null = every platform that execution is enabled for
            $table->decimal('max_increase_percent', 8, 2)->nullable();   // null = the project's own limit
            $table->unsignedInteger('max_ops_per_day');
            $table->text('note')->nullable();
            $table->timestampTz('revoked_at')->nullable();
            $table->unsignedBigInteger('revoked_by')->nullable();
            $table->timestampsTz();
            $table->index(['project_id', 'revoked_at', 'expires_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('agent_execution_mandates');
    }
};
