<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * RUNS-LATEST-PROBE-001 — the newest sync run per provider of a WHOLE workspace, read by the alert sweep, the digests and
 * the follow-up scan (no project in the filter).
 *
 * `metric_sync_runs_latest_per_provider_idx` leads with (tenant_id, project_id, provider): it answers one project. Asked
 * without a project, Postgres read every run of the workspace once per provider to keep one row — 254 such reads in six hours
 * on Production (2026-12-03) at about 0.5 s each, on a table that grew from 25 k to 103 k rows in a month. With the project
 * left out of the key the first entry of each provider is the answer: 161 ms → 0.3 ms on a copy shaped like Production
 * (129 k runs).
 *
 * Additive and idempotent; about 7 MB. Not CONCURRENTLY, as its sibling: the table is small and migrations run in a
 * transaction; building it took under a second on the copy.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('CREATE INDEX IF NOT EXISTS metric_sync_runs_latest_per_tenant_provider_idx ON metric_sync_runs (tenant_id, provider, window_end DESC, created_at DESC)');
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS metric_sync_runs_latest_per_tenant_provider_idx');
    }
};
