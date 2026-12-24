<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Sections\ReportSectionRegistry;
use App\Domains\Reports\Sections\ReportViews;
use PHPUnit\Framework\TestCase;

/**
 * REPORT-SECTIONS-AUTO-REGISTER-001 (Owner 2026-12-19, permanent) — a report component is registered once, in the registry, and the
 * report settings, the live link and the saved report all read that one list. This is the guard that keeps it so: a section that no
 * view draws could never be shown or hidden from anywhere, and a view that names a section nobody registered would draw nothing.
 */
final class ReportSectionRegistryParityTest extends TestCase
{
    public function test_every_registered_section_is_drawn_by_a_view(): void
    {
        $drawn = array_unique(array_merge(...array_values(ReportViews::DRAWS)));
        $orphans = array_values(array_diff((new ReportSectionRegistry)->sectionKeys(), $drawn));

        $this->assertSame([], $orphans, 'a section no view draws can never be shown: add it to ReportViews::DRAWS — '.implode(', ', $orphans));
    }

    public function test_every_view_names_only_registered_sections(): void
    {
        $registered = (new ReportSectionRegistry)->keys();
        $unknown = array_values(array_diff(array_unique(array_merge(...array_values(ReportViews::DRAWS))), $registered));

        $this->assertSame([], $unknown, 'a view names a section the registry does not hold: '.implode(', ', $unknown));
    }

    public function test_no_section_is_registered_twice(): void
    {
        $keys = (new ReportSectionRegistry)->keys();

        $this->assertSame(array_values(array_unique($keys)), $keys);
    }
}
