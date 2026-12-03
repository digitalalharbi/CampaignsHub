<?php

declare(strict_types=1);

namespace App\Domains\Agency\Support;

use App\Domains\Alerts\Models\AlertEvent;
use App\Domains\Alerts\Models\AlertEventDecision;
use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Metrics\Models\SpendLimit;
use App\Domains\Notifications\Followup\Models\FollowupTask;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Cache;

/**
 * DASH-FRESH-AFTER-EDIT-001 — Owner 2026-12-03: «عدلت المشكلة بحد الإنفاق … هل تحدثت بالداشبورد الرئيسية؟ يجب عند التعديلات
 * تختفي الملاحظات». The Home board is held for speed (DASH-INSTANT-001); a change to a budget, a spend limit, a follow-up or an
 * alert in the workspace moves its generation, so the next open reads a fresh board instead of the held one.
 */
final class DashboardFreshness
{
    /** @var list<class-string<Model>> */
    public const WATCHED = [ProjectFunding::class, FundingPayment::class, SpendLimit::class, FollowupTask::class, AlertEvent::class, AlertEventDecision::class];

    public static function generation(string $tenantId): string
    {
        return (string) Cache::get(self::key($tenantId), '0');
    }

    public static function bump(?string $tenantId): void
    {
        if ($tenantId === null || $tenantId === '') {
            return;
        }
        Cache::forever(self::key($tenantId), (string) hrtime(true));
    }

    public static function watch(): void
    {
        foreach (self::WATCHED as $model) {
            $touch = static fn (Model $m) => self::bump(($t = $m->getAttribute('tenant_id')) === null ? null : (string) $t);
            $model::saved($touch);
            $model::deleted($touch);
        }
    }

    private static function key(string $tenantId): string
    {
        return 'role-dash-gen|'.$tenantId;
    }
}
