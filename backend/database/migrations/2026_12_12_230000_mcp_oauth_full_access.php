<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * MCP-FULL-001 — the person chose full control when connecting an app. ADDITIVE ONLY: off for every grant already made.
 */
return new class extends Migration
{
    public function up(): void
    {
        foreach (['mcp_oauth_codes', 'mcp_oauth_refresh_tokens'] as $name) {
            Schema::table($name, function (Blueprint $table): void {
                $table->boolean('full_access')->default(false);
            });
        }
    }

    public function down(): void
    {
        foreach (['mcp_oauth_codes', 'mcp_oauth_refresh_tokens'] as $name) {
            Schema::table($name, function (Blueprint $table): void {
                $table->dropColumn('full_access');
            });
        }
    }
};
