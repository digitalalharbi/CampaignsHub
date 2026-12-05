<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * AI-PLATFORM-AGENT-001 — the model the platform key answers with, stored beside the key and chosen by the operator.
 *
 * A DeepSeek, Kimi, OpenRouter, OpenAI or Gemini key has no model of its own in the code; the operator names it in the
 * admin console. Additive and nullable: an existing Anthropic key keeps its configured models.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('platform_ai_keys', function (Blueprint $table): void {
            $table->string('model', 120)->nullable()->after('last_four');
        });
    }

    public function down(): void
    {
        Schema::table('platform_ai_keys', function (Blueprint $table): void {
            $table->dropColumn('model');
        });
    }
};
