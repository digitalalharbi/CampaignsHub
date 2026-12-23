<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Measurement\StoreReportDetail;
use PHPUnit\Framework\TestCase;

/** REPORT-CITY-MONEY-001 — a city's and a payment's sales reach the report as the analytics tab draws them, and leave when money is hidden. */
final class StoreReportDetailCityMoneyTest extends TestCase
{
    /** @return array<string, mixed> */
    private function depth(): array
    {
        $mix = ['rows' => [['key' => 'الرياض', 'orders' => 441, 'net' => 31250.5, 'share' => 0.4], ['key' => 'جدة', 'orders' => 148, 'net' => null, 'share' => 0.13]], 'other' => ['orders' => 30, 'keys' => 9, 'net' => 2100.0, 'share' => 0.03], 'unstated' => 12];

        return ['insights' => ['city_mix' => $mix, 'payment_mix' => $mix]];
    }

    public function test_each_city_carries_its_sales_and_a_city_with_none_stays_null(): void
    {
        $i = StoreReportDetail::from($this->depth(), false)['insights'];

        $this->assertSame(31250.5, $i['city_mix']['rows'][0]['net']);
        $this->assertNull($i['city_mix']['rows'][1]['net'], 'a sum the store could not state is never a zero');
        $this->assertSame(2100.0, $i['city_mix']['other']['net']);
        $this->assertSame(31250.5, $i['payment_mix']['rows'][0]['net']);
        $this->assertSame(441, $i['city_mix']['rows'][0]['orders']);
    }

    public function test_a_link_that_hides_revenue_reads_no_city_or_payment_sales(): void
    {
        foreach ([StoreReportDetail::from($this->depth(), true), StoreReportDetail::withoutMoney(StoreReportDetail::from($this->depth(), false))] as $d) {
            foreach (['city_mix', 'payment_mix'] as $k) {
                $this->assertNull($d['insights'][$k]['rows'][0]['net'], $k);
                $this->assertNull($d['insights'][$k]['other']['net'], $k);
                $this->assertSame(441, $d['insights'][$k]['rows'][0]['orders'], 'orders are not money');
            }
        }
    }
}
