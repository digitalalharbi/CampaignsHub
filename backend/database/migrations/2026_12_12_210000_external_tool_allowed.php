<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** MCP-CLIENT-002 — the tools of a connected server a workspace admin allowed to be run. ADDITIVE ONLY: none until allowed. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('external_tool_servers', function (Blueprint $table): void {
            $table->jsonb('allowed_tools')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('external_tool_servers', function (Blueprint $table): void {
            $table->dropColumn('allowed_tools');
        });
    }
};
