<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * MCP-PLATFORM-SCOPE-001 — a grant the platform owner approved, recorded on the grant itself.
 *
 * A platform-owner grant is pinned to no membership: it reaches a workspace only when a call names one. Telling it apart from
 * an older grant that also carries no membership must not depend on how the account looks later, so the code and the refresh
 * token each say so. Additive, defaults to false; nothing existing changes meaning.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mcp_oauth_codes', function (Blueprint $table): void {
            $table->boolean('platform')->default(false);
        });
        Schema::table('mcp_oauth_refresh_tokens', function (Blueprint $table): void {
            $table->boolean('platform')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('mcp_oauth_refresh_tokens', function (Blueprint $table): void {
            $table->dropColumn('platform');
        });
        Schema::table('mcp_oauth_codes', function (Blueprint $table): void {
            $table->dropColumn('platform');
        });
    }
};
