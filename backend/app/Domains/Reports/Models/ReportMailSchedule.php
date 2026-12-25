<?php

declare(strict_types=1);

namespace App\Domains\Reports\Models;

use App\Domains\Projects\Concerns\BelongsToProject;
use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * REPORT-MAIL-SCHEDULE-001 — a report's summary on a rhythm, to chosen addresses, with a button to one link.
 *
 * @property string $tenant_id
 * @property string $project_id
 * @property string $report_id
 * @property string $share_id
 * @property list<string> $recipients
 * @property string $cadence daily | weekly | monthly
 * @property int|null $weekday 0 = Sunday … 6 = Saturday, for a weekly rhythm
 * @property string $locale
 * @property string|null $subject
 * @property int|null $created_by
 * @property bool $active
 * @property Carbon|null $next_run_at
 * @property Carbon|null $last_run_at
 * @property array<string, mixed>|null $last_result
 */
final class ReportMailSchedule extends Model
{
    use BelongsToProject;
    use BelongsToTenant;
    use HasUuidKey;

    public const CADENCES = ['daily', 'weekly', 'monthly'];

    protected $fillable = [
        'tenant_id', 'project_id', 'report_id', 'share_id', 'recipients', 'cadence', 'weekday', 'locale', 'subject',
        'created_by', 'active', 'next_run_at', 'last_run_at', 'last_result',
    ];

    protected $casts = [
        'recipients' => 'array',
        'weekday' => 'integer',
        'active' => 'boolean',
        'next_run_at' => 'datetime',
        'last_run_at' => 'datetime',
        'last_result' => 'array',
    ];
}
