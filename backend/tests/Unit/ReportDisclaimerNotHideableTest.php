<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Sections\ReportSectionRegistry;
use PHPUnit\Framework\TestCase;

/**
 * DISCLAIMER-ALWAYS-VISIBLE-001 (Owner 2026-12-19, permanent) — the approved methodology note is not an analytical component:
 * no report section stands for it, so no report setting, template or composition can hide it.
 */
final class ReportDisclaimerNotHideableTest extends TestCase
{
    public function test_no_report_section_stands_for_the_methodology_note(): void
    {
        foreach ((new ReportSectionRegistry)->keys() as $key) {
            $this->assertDoesNotMatchRegularExpression('/footer|disclaimer|methodology|approved_note|report_note/i', (string) $key, "section «{$key}» would let a setting hide the approved note");
        }
    }

    public function test_the_approved_short_note_is_recorded_in_the_permanent_notes_document(): void
    {
        $doc = (string) file_get_contents(dirname(__DIR__, 3).'/docs/rules/approved-notes.md');

        $this->assertStringContainsString('ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء، وقد تختلف النتائج بحسب الفترة والمنصة ومصدر البيانات ونموذج الإسناد ومرحلة تعلّم الحملة.', $doc);
    }
}
