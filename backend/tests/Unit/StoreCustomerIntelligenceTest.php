<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Commerce\Services\StoreCustomerIntelligence as Intelligence;
use PHPUnit\Framework\TestCase;

/**
 * STORE-CUSTOMER-INTELLIGENCE-001 — the pure reading: cohorts, value, repurchase timing and RFM, from a ledger of
 * [customer, placed_at, net]. Nothing here touches a database.
 */
final class StoreCustomerIntelligenceTest extends TestCase
{
    /** @return list<array{0: string, 1: string, 2: float|null}> */
    private function ledger(): array
    {
        $l = [];
        foreach (range(1, 30) as $i) {
            $l[] = ["c{$i}", '2026-10-'.sprintf('%02d', min(28, $i)).' 10:00:00', 100.0];
        }
        foreach (range(1, 9) as $i) {
            $l[] = ["c{$i}", '2026-11-15 10:00:00', 50.0];
        }
        foreach (range(1, 3) as $i) {
            $l[] = ["c{$i}", '2026-12-10 10:00:00', 70.0];
        }
        foreach (range(31, 40) as $i) {
            $l[] = ["c{$i}", '2026-11-20 10:00:00', null];
        }
        usort($l, static fn (array $a, array $b): int => strcmp($a[1], $b[1]));

        return $l;
    }

    public function test_cohorts_follow_the_share_of_each_first_month_that_ordered_again(): void
    {
        $r = Intelligence::analyse($this->ledger(), '2026-10-01', '2026-12-19');

        $this->assertSame('ready', $r['state']);
        $this->assertSame(40, $r['customers']);
        $october = $r['retention']['cohorts'][0];
        $this->assertSame('2026-10', $october['month']);
        $this->assertSame(30, $october['size']);
        $this->assertEqualsWithDelta([1.0, 0.3, 0.1], $october['retained'], 0.0001);
        $this->assertSame('2026-11', $r['retention']['cohorts'][1]['month']);
        $this->assertTrue($r['retention']['last_month_partial'], 'the 19th is not the end of December');
    }

    public function test_a_month_that_has_not_happened_is_absent_not_zero(): void
    {
        $r = Intelligence::analyse($this->ledger(), '2026-10-01', '2026-10-31');

        $this->assertCount(1, $r['retention']['cohorts'][0]['retained'], 'the row stops at the first month');
        $this->assertSame(0, $r['clv']['repeat_customers']);
        $this->assertFalse($r['retention']['last_month_partial']);
    }

    public function test_value_is_historical_and_counts_only_orders_whose_money_is_known(): void
    {
        $r = Intelligence::analyse($this->ledger(), '2026-10-01', '2026-12-19');

        $this->assertSame(10, $r['orders_without_money']);
        $this->assertSame(30, $r['clv']['customers_with_value'], 'the ten customers whose money was withheld carry no value');
        $this->assertEqualsWithDelta(122.0, $r['clv']['average_revenue'], 0.01);
        $this->assertEqualsWithDelta(100.0, $r['clv']['median_revenue'], 0.01);
        $this->assertNull($r['clv']['predictive']);
    }

    public function test_a_figure_that_rests_on_too_few_customers_is_stated_as_such(): void
    {
        $r = Intelligence::analyse(array_slice($this->ledger(), 0, 5), '2026-10-01', '2026-12-19');

        $this->assertNull($r['clv']['average_revenue']);
        $this->assertSame('too_few_customers', $r['clv']['reason']);
        $this->assertSame('insufficient', $r['rfm']['state']);
        $this->assertSame('too_few_repeat_customers', $r['repurchase']['reason']);
    }

    public function test_rfm_names_segments_from_the_shops_own_distribution(): void
    {
        $r = Intelligence::analyse($this->ledger(), '2026-10-01', '2026-12-19');
        $segments = array_column($r['rfm']['segments'], null, 'key');

        $this->assertSame('ready', $r['rfm']['state']);
        $this->assertSame(40, array_sum(array_column($r['rfm']['segments'], 'customers')));
        $this->assertSame(9, $segments['champions']['customers'], 'repeat buyers who bought recently');
        $this->assertSame(10, $segments['new']['customers'], 'one order, recent');
        $this->assertSame(16, $segments['hibernating']['customers'], 'one order, long ago');
    }

    public function test_the_segment_rules_are_exclusive_and_ordered(): void
    {
        $this->assertSame('champions', Intelligence::segment(5, 5, 9));
        $this->assertSame('loyal', Intelligence::segment(3, 4, 3));
        $this->assertSame('new', Intelligence::segment(5, 1, 1));
        $this->assertSame('promising', Intelligence::segment(3, 2, 2));
        $this->assertSame('at_risk', Intelligence::segment(1, 3, 3));
        $this->assertSame('hibernating', Intelligence::segment(1, 1, 1));
        $this->assertSame('steady', Intelligence::segment(3, 3, 3));
    }

    public function test_an_empty_ledger_is_an_empty_state_not_zeroes(): void
    {
        $r = Intelligence::analyse([], '2026-10-01', '2026-12-19');

        $this->assertSame('empty', $r['state']);
        $this->assertArrayNotHasKey('clv', $r);
    }
}
