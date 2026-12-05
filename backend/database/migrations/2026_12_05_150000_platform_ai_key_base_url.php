<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * AI-SELF-HOSTED-001 — the address of a self-hosted, OpenAI-compatible model server (vLLM, Ollama, llama.cpp) beside its
 * platform key. Empty for every hosted provider, whose address is fixed in config.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('platform_ai_keys', function (Blueprint $table): void {
            $table->string('base_url', 300)->nullable()->after('model');
        });
    }

    public function down(): void
    {
        Schema::table('platform_ai_keys', function (Blueprint $table): void {
            $table->dropColumn('base_url');
        });
    }
};
