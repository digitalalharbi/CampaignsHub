<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Support\TabularDownload;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Tests\TestCase;

final class TabularDownloadTest extends TestCase
{
    private function body(StreamedResponse $r): string
    {
        ob_start();
        $r->sendContent();

        return (string) ob_get_clean();
    }

    public function test_the_csv_leads_with_a_utf8_mark_and_keeps_a_formula_like_cell_as_text(): void
    {
        $out = $this->body(TabularDownload::stream('t', ['الاسم', 'القيمة'], [['=SUM(A1)', 5], ['-x', 7]], 'csv'));

        $this->assertStringStartsWith("\xEF\xBB\xBF", $out);
        $this->assertStringContainsString("'=SUM(A1)", $out);
        $this->assertStringContainsString("'-x", $out);
    }

    public function test_the_xlsx_has_a_styled_frozen_header_and_keeps_numbers_numeric(): void
    {
        $out = $this->body(TabularDownload::stream('t', ['Name', 'Value'], [['a', 5]], 'xlsx'));
        $file = tempnam(sys_get_temp_dir(), 'tab').'.xlsx';
        file_put_contents($file, $out);
        $sheet = IOFactory::load($file)->getActiveSheet();

        $this->assertSame('Name', $sheet->getCell('A1')->getValue());
        $this->assertTrue($sheet->getStyle('A1')->getFont()->getBold());
        $this->assertSame('A2', $sheet->getFreezePane());
        $this->assertSame(5, $sheet->getCell('B2')->getValue());
        unlink($file);
    }
}
