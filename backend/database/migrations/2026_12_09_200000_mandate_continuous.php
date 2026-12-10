<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * CONTINUOUS-015 — an owner may let a mandate keep the project's budgets balanced on its own: every N days, with the data of the days
 * already complete, the daily command plans a budget move and starts it, inside everything the mandate and the caps allow.
 * Off unless the owner asked for it when granting.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('agent_execution_mandates', function (Blueprint $table): void {
            $table->boolean('continuous')->default(false);
            $table->unsignedSmallInteger('continuous_every_days')->default(3);
        });
    }

    public function down(): void
    {
        Schema::table('agent_execution_mandates', function (Blueprint $table): void {
            $table->dropColumn(['continuous', 'continuous_every_days']);
        });
    }
};
