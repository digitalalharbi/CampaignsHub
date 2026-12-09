<?php

declare(strict_types=1);

namespace App\Domains\Agents\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/**
 * SPEND-CAPS-013 — a ceiling on the budgets the product may set. See `SpendCaps` for how it is read.
 */
final class AgentSpendCap extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    public const SCOPES = ['project', 'platform', 'account', 'campaign'];

    public const KINDS = ['daily', 'lifetime'];

    protected $table = 'agent_spend_caps';

    protected $fillable = [
        'tenant_id', 'project_id', 'scope', 'kind', 'provider', 'external_account_id', 'target_external_id', 'amount', 'currency', 'note',
        'created_by', 'revoked_at', 'revoked_by',
    ];

    protected $casts = ['amount' => 'float', 'revoked_at' => 'datetime'];
}
