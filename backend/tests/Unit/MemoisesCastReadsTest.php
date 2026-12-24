<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Commerce\Models\CommerceOrder;
use Tests\TestCase;

/**
 * REPORT-BUILD-CAST-MEMO-001 — a stored date or amount is parsed once per raw value, and every read still gets its own date.
 */
final class MemoisesCastReadsTest extends TestCase
{
    public function test_reads_are_what_eloquent_gives_and_each_date_read_is_its_own_object(): void
    {
        $order = (new CommerceOrder)->setRawAttributes(['placed_at' => '2026-12-03 21:15:00', 'placed_on' => '2026-12-03', 'total' => '250.5', 'refunded_total' => '0']);

        $first = $order->placed_at;
        $this->assertSame('2026-12-03 21:15:00', $first->toDateTimeString());
        $first->setTimezone('Asia/Riyadh')->addDay();
        $this->assertSame('2026-12-03 21:15:00', $order->placed_at->toDateTimeString(), 'moving one read leaves the next untouched');
        $this->assertNotSame($order->placed_at, $order->placed_at);
        $this->assertSame('2026-12-03 00:00:00', $order->placed_on->toDateTimeString());
        $this->assertSame('250.500000', $order->total);
        $this->assertSame('0.000000', $order->refunded_total);
        $this->assertSame(250.5, $order->netRevenue());

        // A write is read back as written.
        $order->placed_at = '2026-12-04 01:00:00';
        $this->assertSame('2026-12-04 01:00:00', $order->placed_at->toDateTimeString());
        $order->total = '99.1';
        $this->assertSame('99.100000', $order->total);
        $order->cancelled_at = null;
        $this->assertNull($order->cancelled_at);
    }
}
