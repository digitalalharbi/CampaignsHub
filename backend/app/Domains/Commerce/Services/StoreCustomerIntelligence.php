<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Services;

use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use DateTimeImmutable;
use Illuminate\Support\Carbon;

/**
 * STORE-CUSTOMER-INTELLIGENCE-001 (Owner 2026-12-19) — what the store's own order ledger says about its customers.
 *
 * One reading, four parts, every one of them read from the orders the store recorded and nothing else:
 *
 *  - CLV, the historical value: what each customer has netted the shop up to the end of the window. Never a forecast.
 *  - Retention by cohort: customers grouped by the month of their first order, and the share of each group that ordered again
 *    in each later month. A month that has not happened yet is ABSENT from a cohort's row, never a zero.
 *  - RFM: recency, frequency and monetary value scored 1–5 by the shop's own distribution, then folded into named segments.
 *  - Repurchase timing: the days from a customer's first order to their second.
 *
 * The ledger is the whole history up to the window's end (a customer's first order may long predate the window), so these are
 * the readings that are historical by nature: the window decides which cohorts are drawn and where «now» stands, not which
 * orders exist. A figure that rests on too few customers says so (`insufficient`) instead of printing a number.
 *
 * Every money figure is keyed with «revenue» so `WithholdMoneyForMember` nulls it for a member who may not see money.
 *
 * Orders reach this service through the project's visibility rule (a deselected store is out), cancelled orders are not
 * purchases, an order whose money was withheld adds to a customer's order count but not to their value, and no name, email or
 * phone is ever selected.
 */
final class StoreCustomerIntelligence
{
    /** Below this many buying customers, a segment table is a handful of stories, not a distribution. */
    public const MIN_CUSTOMERS = 20;

    /** Months of cohorts drawn, newest first in the data's own order oldest → newest. */
    public const COHORT_MONTHS = 12;

    /** How many months after the first order a cohort row follows. */
    public const RETENTION_MONTHS = 11;

    /** @var list<string> */
    public const SEGMENTS = ['champions', 'loyal', 'new', 'promising', 'at_risk', 'hibernating', 'steady'];

    /**
     * @return array<string, mixed>
     */
    public function build(string $tenantId, string $projectId, Carbon $from, Carbon $to, bool $excludeDemo = false): array
    {
        $rows = BoundAccountVisibility::apply(
            CommerceOrder::withoutGlobalScopes()
                ->where('project_id', $projectId)
                ->where('tenant_id', $tenantId)
                ->whereNull('cancelled_at')
                ->whereNotNull('commerce_customer_id')
                ->where('placed_at', '<=', $to)
                ->when($excludeDemo, static fn ($q) => $q->where('is_demo', false)),
            'commerce_orders',
        )->toBase()
            ->orderBy('placed_at')
            ->orderBy('id')
            ->select(['commerce_customer_id', 'placed_at', 'total', 'refunded_total'])
            ->get();

        $ledger = [];
        foreach ($rows as $r) {
            $net = $r->total === null ? null : (float) $r->total - (float) ($r->refunded_total ?? 0);
            $ledger[] = [(string) $r->commerce_customer_id, (string) $r->placed_at, $net];
        }

        return self::analyse($ledger, $from->toDateString(), $to->toDateString());
    }

    /**
     * The pure reading. `$ledger` is every kept order up to the window's end: [customer id, placed_at, net or null], oldest first.
     *
     * @param  list<array{0: string, 1: string, 2: float|null}>  $ledger
     * @return array<string, mixed>
     */
    public static function analyse(array $ledger, string $from, string $to): array
    {
        $asOf = new DateTimeImmutable($to.' 23:59:59');
        $customers = [];
        $withoutMoney = 0;
        foreach ($ledger as [$id, $placedAt, $net]) {
            $when = new DateTimeImmutable($placedAt);
            if ($when > $asOf) {
                continue;
            }
            $customers[$id]['dates'][] = $when;
            if ($net === null) {
                $withoutMoney++;
            } else {
                $customers[$id]['net'] = ($customers[$id]['net'] ?? 0.0) + $net;
            }
        }

        $count = count($customers);
        $base = [
            'as_of' => $to,
            'customers' => $count,
            'orders_without_money' => $withoutMoney,
        ];
        if ($count === 0) {
            return ['state' => 'empty'] + $base;
        }

        return [
            'state' => 'ready',
            'clv' => self::clv($customers),
            'repurchase' => self::repurchase($customers),
            'retention' => self::retention($customers, $from, $to),
            'rfm' => self::rfm($customers, $asOf),
        ] + $base;
    }

    /**
     * @param  array<string, array{dates: list<DateTimeImmutable>, net?: float}>  $customers
     * @return array<string, mixed>
     */
    private static function clv(array $customers): array
    {
        $values = [];
        $repeat = 0;
        foreach ($customers as $c) {
            if (count($c['dates']) >= 2) {
                $repeat++;
            }
            if (isset($c['net'])) {
                $values[] = $c['net'];
            }
        }
        $count = count($customers);
        $stated = count($values);
        sort($values);

        return [
            'average_revenue' => $stated >= self::MIN_CUSTOMERS ? round(array_sum($values) / $stated, 2) : null,
            'median_revenue' => $stated >= self::MIN_CUSTOMERS ? round(self::median($values), 2) : null,
            'customers_with_value' => $stated,
            'repeat_customers' => $repeat,
            'repeat_rate' => round($repeat / $count, 4),
            'reason' => $stated >= self::MIN_CUSTOMERS ? null : 'too_few_customers',
            'predictive' => null,
        ];
    }

    /**
     * @param  array<string, array{dates: list<DateTimeImmutable>, net?: float}>  $customers
     * @return array<string, mixed>
     */
    private static function repurchase(array $customers): array
    {
        $gaps = [];
        foreach ($customers as $c) {
            if (count($c['dates']) >= 2) {
                $gaps[] = (float) floor(($c['dates'][1]->getTimestamp() - $c['dates'][0]->getTimestamp()) / 86400);
            }
        }
        sort($gaps);
        $n = count($gaps);

        return [
            'customers' => $n,
            'median_days' => $n >= self::MIN_CUSTOMERS ? round(self::median($gaps), 1) : null,
            'average_days' => $n >= self::MIN_CUSTOMERS ? round(array_sum($gaps) / $n, 1) : null,
            'reason' => $n >= self::MIN_CUSTOMERS ? null : 'too_few_repeat_customers',
        ];
    }

    /**
     * Cohorts: the months of the window (the newest COHORT_MONTHS of them), the customers whose FIRST order fell in each, and the
     * share of that group that ordered in each month after. A month that has not happened by the window's end is not in the row.
     *
     * @param  array<string, array{dates: list<DateTimeImmutable>, net?: float}>  $customers
     * @return array<string, mixed>
     */
    private static function retention(array $customers, string $from, string $to): array
    {
        $first = self::monthIndex(new DateTimeImmutable($from));
        $last = self::monthIndex(new DateTimeImmutable($to));
        $first = max($first, $last - (self::COHORT_MONTHS - 1));

        /** @var array<int, array{size: int, active: array<int, int>}> $cohorts */
        $cohorts = [];
        foreach ($customers as $c) {
            $start = self::monthIndex($c['dates'][0]);
            if ($start < $first || $start > $last) {
                continue;
            }
            $cohorts[$start]['size'] = ($cohorts[$start]['size'] ?? 0) + 1;
            $months = [];
            foreach ($c['dates'] as $d) {
                $months[self::monthIndex($d) - $start] = true;
            }
            foreach (array_keys($months) as $k) {
                $cohorts[$start]['active'][$k] = ($cohorts[$start]['active'][$k] ?? 0) + 1;
            }
        }

        $out = [];
        for ($m = $first; $m <= $last; $m++) {
            if (! isset($cohorts[$m])) {
                continue;
            }
            $size = $cohorts[$m]['size'];
            $elapsed = min(self::RETENTION_MONTHS, $last - $m);
            $row = [];
            for ($k = 0; $k <= $elapsed; $k++) {
                $row[] = round(($cohorts[$m]['active'][$k] ?? 0) / $size, 4);
            }
            $out[] = ['month' => self::monthKey($m), 'size' => $size, 'retained' => $row];
        }

        $end = new DateTimeImmutable($to);

        return ['cohorts' => $out, 'months' => self::RETENTION_MONTHS + 1, 'last_month_partial' => $end->format('Y-m-d') !== $end->format('Y-m-t')];
    }

    /**
     * @param  array<string, array{dates: list<DateTimeImmutable>, net?: float}>  $customers
     * @return array<string, mixed>
     */
    private static function rfm(array $customers, DateTimeImmutable $asOf): array
    {
        $count = count($customers);
        if ($count < self::MIN_CUSTOMERS) {
            return ['state' => 'insufficient', 'reason' => 'too_few_customers', 'segments' => []];
        }

        $rows = [];
        foreach ($customers as $id => $c) {
            $lastOrder = $c['dates'][count($c['dates']) - 1];
            $rows[(string) $id] = [
                'recency' => (int) floor(($asOf->getTimestamp() - $lastOrder->getTimestamp()) / 86400),
                'frequency' => count($c['dates']),
                'net' => $c['net'] ?? null,
            ];
        }

        // Scores come from the shop's own distribution: the value at each fifth, and how many of those a customer's value clears.
        $recencyCuts = self::cuts(array_values(array_map(static fn (array $r): float => (float) $r['recency'], $rows)));
        $frequencyCuts = self::cuts(array_values(array_map(static fn (array $r): float => (float) $r['frequency'], $rows)));
        $valued = array_values(array_filter(array_map(static fn (array $r): ?float => $r['net'], $rows), static fn (?float $v): bool => $v !== null));
        $hasMoney = count($valued) >= self::MIN_CUSTOMERS;

        /** @var array<string, array{customers: int, net: float, valued: int, recency_sum: int}> $segments */
        $segments = array_fill_keys(self::SEGMENTS, ['customers' => 0, 'net' => 0.0, 'valued' => 0, 'recency_sum' => 0]);
        foreach ($rows as $r) {
            // A recent customer is a LOW number of days: the score loses a point for every fifth of the shop's customers they are behind (5 = most recent).
            $recency = 5 - count(array_filter($recencyCuts, static fn (float $cut): bool => (float) $r['recency'] > $cut));
            $frequency = 1 + count(array_filter($frequencyCuts, static fn (float $cut): bool => (float) $r['frequency'] > $cut));
            $key = self::segment((int) max(1, min(5, $recency)), (int) max(1, min(5, $frequency)), $r['frequency']);
            $segments[$key]['customers']++;
            $segments[$key]['recency_sum'] += $r['recency'];
            if ($r['net'] !== null && $hasMoney) {
                $segments[$key]['net'] += $r['net'];
                $segments[$key]['valued']++;
            }
        }

        $list = [];
        foreach (self::SEGMENTS as $key) {
            $s = $segments[$key];
            $list[] = [
                'key' => $key,
                'customers' => $s['customers'],
                'share' => round($s['customers'] / $count, 4),
                'net_revenue' => ! $hasMoney ? null : round($s['net'], 2),
                'average_revenue' => ! $hasMoney || $s['valued'] === 0 ? null : round($s['net'] / $s['valued'], 2),
                'average_recency_days' => $s['customers'] === 0 ? null : round($s['recency_sum'] / $s['customers'], 1),
            ];
        }

        return ['state' => 'ready', 'reason' => null, 'segments' => $list];
    }

    /** The named segment for a recency score (5 = most recent), a frequency score and the raw order count. */
    public static function segment(int $recency, int $frequency, int $orders): string
    {
        return match (true) {
            $recency >= 4 && $frequency >= 4 => 'champions',
            $frequency >= 4 => 'loyal',
            $orders === 1 && $recency >= 4 => 'new',
            $frequency <= 2 && $recency >= 3 => 'promising',
            $recency <= 2 && $frequency >= 3 => 'at_risk',
            $recency <= 2 => 'hibernating',
            default => 'steady',
        };
    }

    /**
     * The four values that cut a distribution into fifths (the 20th, 40th, 60th and 80th percentile, nearest rank).
     *
     * @param  list<float>  $values
     * @return list<float>
     */
    private static function cuts(array $values): array
    {
        sort($values);
        $n = count($values);
        $cuts = [];
        foreach ([0.2, 0.4, 0.6, 0.8] as $p) {
            $cuts[] = $values[(int) max(0, min($n - 1, (int) ceil($p * $n) - 1))];
        }

        return $cuts;
    }

    /** @param  list<float>  $sorted */
    private static function median(array $sorted): float
    {
        $n = count($sorted);
        if ($n === 0) {
            return 0.0;
        }

        return $n % 2 === 1 ? $sorted[intdiv($n, 2)] : ($sorted[$n / 2 - 1] + $sorted[$n / 2]) / 2;
    }

    private static function monthIndex(DateTimeImmutable $d): int
    {
        return ((int) $d->format('Y')) * 12 + ((int) $d->format('n')) - 1;
    }

    private static function monthKey(int $index): string
    {
        return sprintf('%04d-%02d', intdiv($index, 12), ($index % 12) + 1);
    }
}
