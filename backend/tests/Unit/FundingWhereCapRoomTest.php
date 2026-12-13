<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Funding\Services\FundingWhere;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;
use ReflectionClass;

/**
 * SPEND-CAP-STATE-001 — what an ad set can still add: a money cap is told apart from a time bound, and an ad set with only an end
 * date is never read as «capped with nothing left».
 */
final class FundingWhereCapRoomTest extends TestCase
{
    private function room(object $set, float $spent = 0.0, string $today = '2026-12-13'): ?array
    {
        $where = (new ReflectionClass(FundingWhere::class))->newInstanceWithoutConstructor();
        $method = new \ReflectionMethod($where, 'setRoom');

        return $method->invoke($where, $set, $spent, Carbon::parse($today));
    }

    public function test_a_lifetime_budget_is_a_money_cap_with_what_is_left(): void
    {
        $this->assertSame(['kind' => 'money', 'room' => 70.0], $this->room((object) ['lifetime_budget' => 100, 'daily_budget' => null, 'ends_at' => null], 30.0));
        $this->assertSame(['kind' => 'money', 'room' => 0.0], $this->room((object) ['lifetime_budget' => 100, 'daily_budget' => null, 'ends_at' => null], 120.0));
    }

    public function test_an_end_date_alone_is_a_time_bound_not_a_cap_with_nothing_left(): void
    {
        $room = $this->room((object) ['lifetime_budget' => null, 'daily_budget' => 50, 'ends_at' => '2026-12-15 23:59:00']);

        $this->assertSame('schedule', $room['kind']);
        $this->assertSame(150.0, $room['room']); // 13, 14 and 15 December at 50 a day
    }

    public function test_an_ad_set_with_neither_a_cap_nor_a_boundable_end_is_unbounded(): void
    {
        $this->assertNull($this->room((object) ['lifetime_budget' => null, 'daily_budget' => null, 'ends_at' => '2026-12-15']));
        $this->assertNull($this->room((object) ['lifetime_budget' => null, 'daily_budget' => 50, 'ends_at' => null]));
        $this->assertNull($this->room((object) ['lifetime_budget' => 0, 'daily_budget' => null, 'ends_at' => null]));
    }

    public function test_a_passed_end_date_leaves_no_room(): void
    {
        $this->assertSame(0.0, $this->room((object) ['lifetime_budget' => null, 'daily_budget' => 50, 'ends_at' => '2026-12-01'])['room']);
    }
}
