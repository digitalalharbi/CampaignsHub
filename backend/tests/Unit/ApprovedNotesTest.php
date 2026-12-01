<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Support\ApprovedNotes;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

/** APPROVED-NOTES-001 — the Owner's permanent wording (docs/rules/approved-notes.md) cannot drift. */
final class ApprovedNotesTest extends TestCase
{
    private const SHORT = 'ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء، وقد تختلف النتائج بحسب الفترة والمنصة ومصدر البيانات ونموذج الإسناد ومرحلة تعلّم الحملة.';

    public function test_the_money_notes_are_the_approved_sentences_with_the_carried_sources(): void
    {
        $this->assertSame([
            'الأرقام من بيانات المنصات الإعلانية وقت إعداد هذه الرسالة، للمتابعة التشغيلية فقط (المصادر: سناب شات، ميتا، تيك توك).',
            'فواتير المنصات الرسمية هي المرجع النهائي للتدقيق المالي.',
            'قد تظهر فروقات بسيطة بسبب أسعار الصرف.',
        ], ApprovedNotes::figures('ar', ['سناب شات', 'ميتا', 'تيك توك']));
        $this->assertStringNotContainsString('المصادر', ApprovedNotes::figures('ar')[0], 'no sources → no empty brackets');
    }

    public function test_the_operational_and_unit_and_accounting_lines(): void
    {
        $this->assertSame('مؤشرات استرشادية وغير مرجعية، تُستخدم لإدارة العمليات التشغيلية اليومية للقياس والتحسين.', ApprovedNotes::operational('ar'));
        $this->assertSame('المبالغ بعملة العرض الموحدة؛ الرقم اللي ما وصل ما يظهر في الرسالة، وما يُحسب صفرًا.', ApprovedNotes::moneyUnit('ar'));
        $this->assertSame('الأرقام هنا مأخوذة من المنصات الإعلانية للمتابعة التشغيلية فقط، وليست مستندًا محاسبيًا. المرجع النهائي فواتير المنصات والمحاسبة المالية.', ApprovedNotes::notAccounting('ar'));
    }

    public function test_the_report_note_is_the_same_on_the_server_and_in_the_web_app(): void
    {
        $this->assertSame(self::SHORT, config('disclaimers.sections.short.ar'));
        $footer = File::get(base_path('../frontend/src/features/reports/reportFooter.tsx'));
        $this->assertStringContainsString(self::SHORT, $footer);
        $this->assertStringContainsString((string) config('disclaimers.sections.full.ar'), $footer);
    }
}
