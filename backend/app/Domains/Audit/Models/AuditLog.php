<?php

declare(strict_types=1);

namespace App\Domains\Audit\Models;

use App\Domains\Platform\Support\SupportAccess;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * Append-only audit record. Rows are written once and never updated or deleted through the app.
 *
 * PLATFORM-OWNER-ACCESS-001 — a row marked `platform_only` (the platform owner working inside a workspace) is the platform's alone:
 * a request scoped to a tenant never reads it, the platform console (platform scope) and the system (no tenant) do. Every row
 * written during such a visit is marked, whichever path wrote it (`creating`); a read-only support visit is not. Raw reads of
 * `audit_logs` that a workspace sees filter it themselves (`ClientActivityController`, `AccessCenterController`).
 */
final class AuditLog extends Model
{
    use HasUuidKey;

    public const UPDATED_AT = null; // no updated_at column — records are immutable

    protected $fillable = [
        'tenant_id', 'user_id', 'action', 'entity_type', 'entity_id',
        'before', 'after', 'ip_address', 'user_agent', 'correlation_id', 'reason', 'platform_only',
    ];

    protected $casts = [
        'before' => 'array',
        'after' => 'array',
        'platform_only' => 'boolean',
    ];

    protected static function booted(): void
    {
        self::creating(static function (AuditLog $log): void {
            if ($log->getAttribute('platform_only') === null) {
                $log->setAttribute('platform_only', self::inOwnerVisit());
            }
        });

        self::addGlobalScope('platform_only', static function (Builder $query): void {
            $context = app(TenantContext::class);
            if ($context->hasTenant() && ! $context->isPlatformScope()) {
                $query->where($query->qualifyColumn('platform_only'), false);
            }
        });
    }

    /** The request runs on the platform owner's full visit: its never-saved membership says so (`SupportAccess::membershipFor`). */
    public static function inOwnerVisit(): bool
    {
        $membership = app(MembershipContext::class)->membership();

        return $membership !== null && $membership->getAttribute('support_mode') === SupportAccess::MODE_FULL;
    }
}
