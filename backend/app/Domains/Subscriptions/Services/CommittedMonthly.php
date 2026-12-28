<?php

declare(strict_types=1);

namespace App\Domains\Subscriptions\Services;

/**
 * ADMIN-ANNUAL-REVENUE-001 — what one subscription is worth a month, said once for every console surface.
 *
 * The overview, «الإيراد» and «مسارات المال» each computed it, three ways: two tested `billing_interval === 'yearly'`, a word the
 * product never writes (it writes `annual`), so an annual subscription counted its whole year as one month; the third priced
 * every subscription at its plan's monthly list price. Production read 17,990, 1,799 and 17,990 for one 17,990-a-year
 * subscription.
 *
 * The agreed amount on the subscription comes first (raising a plan's price does not re-price an existing customer); with no
 * agreed amount, the plan's price for the subscription's own interval. An annual amount is a twelfth of itself a month. The
 * money is not collected monthly and this does not claim it is: it makes figures comparable.
 */
final class CommittedMonthly
{
    /** `yearly` is accepted beside `annual` so a row written under either word reads the same. */
    public static function isAnnual(?string $interval): bool
    {
        return in_array($interval, ['annual', 'yearly'], true);
    }

    public static function of(?string $interval, mixed $unitAmount, mixed $planMonthly = null, mixed $planAnnual = null): float
    {
        $annual = self::isAnnual($interval);

        if ($unitAmount !== null && $unitAmount !== '') {
            return $annual ? (float) $unitAmount / 12 : (float) $unitAmount;
        }

        if ($annual && $planAnnual !== null && $planAnnual !== '') {
            return (float) $planAnnual / 12;
        }

        return (float) ($planMonthly ?? 0);
    }
}
