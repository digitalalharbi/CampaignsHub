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
 *
 * DASH-GEN-PERSON-ONLY-001 — only a write made while a person's request is being served moves it. The alert sweep, the funding
 * refresh and the follow-up scan save the same models every few minutes; each of those moved the generation, so the held board
 * was thrown away several times an hour and the next open rebuilt it while the person waited (18 s read on Production,
 * 2026-12-03). A background change needs no push: the board is held for two minutes and then refreshed after the response.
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
            $touch = static function (Model $m): void {
                if (self::byAPerson()) {
                    self::bump(($t = $m->getAttribute('tenant_id')) === null ? null : (string) $t);
                }
            };
            $model::saved($touch);
            $model::deleted($touch);
        }
    }

    /** A routed HTTP request is being served: a command or a queued job has a request with no route. */
    private static function byAPerson(): bool
    {
        return app()->bound('request') && request()->route() !== null;
    }

    private static function key(string $tenantId): string
    {
        return 'role-dash-gen|'.$tenantId;
    }
}
