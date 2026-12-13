<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/** HISTORY-BACKFILL-001 — one date range of a backfill and how it ended. `unavailable` is never read as zero. */
final class HistoricalBackfillWindow extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    public const PENDING = 'pending';

    public const RUNNING = 'running';

    public const DONE = 'done';

    public const EMPTY = 'empty';

    public const UNAVAILABLE = 'unavailable';

    public const FAILED = 'failed';

    protected $fillable = [
        'tenant_id', 'backfill_id', 'window_from', 'window_to', 'status', 'attempts', 'rows_found', 'metric_sync_run_id', 'error', 'finished_at',
    ];

    protected $casts = [
        'window_from' => 'date',
        'window_to' => 'date',
        'attempts' => 'integer',
        'rows_found' => 'integer',
        'finished_at' => 'datetime',
    ];
}
