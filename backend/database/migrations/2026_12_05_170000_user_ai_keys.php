<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * AI-PERSONAL-KEY-001 — a person's own AI key for «مساعدك» (Owner 2026-12-05 16:01).
 *
 * One row per person, whatever workspace they work in: the key answers that person's assistant turns everywhere (every
 * workspace, WhatsApp) and nobody else's. Not tenant-owned, like the platform key. ADDITIVE ONLY: a new table, nothing
 * existing is changed; a person without a row keeps the workspace's key or the platform's agent as before.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('user_ai_keys', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->unsignedBigInteger('user_id')->unique();
            $table->string('provider', 20);
            $table->text('encrypted_secret');
            $table->string('last_four', 8)->nullable();
            $table->string('model', 120)->nullable();
            $table->boolean('enabled')->default(true);
            $table->timestampTz('last_used_at')->nullable();
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_ai_keys');
    }
};
