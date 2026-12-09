<?php

declare(strict_types=1);

namespace App\Domains\Agents\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/**
 * REBALANCE-011 — one cross-platform budget move: planned, approved as a fingerprint, cut first, read back, then raised.
 * Writing a row moves nothing; `RebalanceRunner` is the only thing that turns it into proposals.
 */
final class AgentRebalancePlan extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    public const PLANNED = 'planned';

    public const EMPTY = 'empty';

    public const DECREASING = 'decreasing';

    public const RAISING = 'raising';

    public const DONE = 'done';

    public const DONE_PARTIAL = 'done_partial';

    public const ABORTED = 'aborted';

    /** Statuses the runner still has to carry forward. */
    public const LIVE = [self::DECREASING, self::RAISING];

    protected $table = 'agent_rebalance_plans';

    protected $fillable = [
        'tenant_id', 'project_id', 'created_by', 'status', 'days', 'shift_percent', 'currency', 'plan_hash', 'plan',
        'freed', 'raised', 'note', 'started_at', 'finished_at',
    ];

    protected $casts = [
        'plan' => 'array', 'days' => 'integer', 'shift_percent' => 'float', 'freed' => 'float', 'raised' => 'float',
        'started_at' => 'datetime', 'finished_at' => 'datetime',
    ];
}
