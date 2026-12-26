<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ROLE-CONTROL-FULL-001 (Owner 2026-12-26: «احتاج تحكم 100% فيما يظهر ولا يظهر وما يمكن تعديله او لا») — the pages a role
 * shows or hides, as the workspace decided them.
 *
 * Null keeps the product's own page list for the role. A map of page → shown (true) or hidden (false) overrides it page by page;
 * a page not named keeps the product's choice. The keys a role holds are still what the server checks on every route.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('roles', function (Blueprint $table): void {
            $table->jsonb('pages')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('roles', function (Blueprint $table): void {
            $table->dropColumn('pages');
        });
    }
};
