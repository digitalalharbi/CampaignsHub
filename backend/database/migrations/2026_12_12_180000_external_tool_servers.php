<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * MCP-CLIENT-001 — the external MCP servers a workspace connected, and what each one says it offers. ADDITIVE ONLY: a new
 * table; nothing existing is changed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('external_tool_servers', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->string('name', 80);
            $table->string('url', 500);
            $table->text('encrypted_token')->nullable();
            $table->string('last_four', 4)->nullable();
            $table->jsonb('tools')->nullable();
            $table->string('last_error', 32)->nullable();
            $table->timestampTz('last_checked_at')->nullable();
            $table->unsignedBigInteger('created_by');
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('external_tool_servers');
    }
};
