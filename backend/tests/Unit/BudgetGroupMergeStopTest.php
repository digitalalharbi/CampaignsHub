<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Notifications\Internal\BudgetGroupMerge;
use PHPUnit\Framework\TestCase;

/**
 * BUDGET-ARCHIVE-NOTICE-001 — a stop and an addition inside one grouping window: the latest of the two speaks, so a budget
 * stopped right after it was added still says «stopped», with its reason, and one added again after a stop says «added».
 */
final class BudgetGroupMergeStopTest extends TestCase
{
    public function test_a_stop_after_an_addition_speaks_with_its_reason(): void
    {
        $merged = BudgetGroupMerge::merge(
            ['variant' => 'created', 'amount_sar' => 7000, 'before_sar' => 0, 'after_sar' => 7000],
            ['variant' => 'deleted', 'reason' => 'ended', 'reason_kind' => 'ended', 'after_sar' => 0],
        );

        $this->assertSame('deleted', $merged['variant']);
        $this->assertSame('ended', $merged['reason_kind']);
        $this->assertSame(0, $merged['before_sar']);
        $this->assertSame(0, $merged['after_sar']);
    }

    public function test_an_addition_after_a_stop_speaks(): void
    {
        $merged = BudgetGroupMerge::merge(
            ['variant' => 'deleted', 'reason_kind' => 'ended'],
            ['variant' => 'added', 'amount_sar' => 500],
        );

        $this->assertSame('added', $merged['variant']);
    }

    public function test_a_correction_never_hides_a_stop(): void
    {
        $merged = BudgetGroupMerge::merge(
            ['variant' => 'deleted', 'reason_kind' => 'ended'],
            ['variant' => 'edited'],
        );

        $this->assertSame('deleted', $merged['variant']);
    }
}
