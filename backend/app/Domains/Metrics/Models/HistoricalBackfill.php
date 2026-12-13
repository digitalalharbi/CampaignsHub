<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** HISTORY-BACKFILL-001 — the plan to read one bound ad account's history, window by window. */
final class HistoricalBackfill extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    protected $fillable = [
        'tenant_id', 'project_id', 'external_account_id', 'provider', 'status', 'horizon_from', 'horizon_to',
        'first_available_date', 'last_available_date', 'paused_at', 'started_at', 'finished_at', 'requested_by', 'meta',
    ];

    protected $casts = [
        'horizon_from' => 'date',
        'horizon_to' => 'date',
        'first_available_date' => 'date',
        'last_available_date' => 'date',
        'paused_at' => 'datetime',
        'started_at' => 'datetime',
        'finished_at' => 'datetime',
        'meta' => 'array',
    ];

    /** @return HasMany<HistoricalBackfillWindow, $this> */
    public function windows(): HasMany
    {
        return $this->hasMany(HistoricalBackfillWindow::class, 'backfill_id');
    }
}
