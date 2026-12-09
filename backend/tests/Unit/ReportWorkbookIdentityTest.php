<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Support\ReportWorkbookIdentity;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use Tests\TestCase;

/**
 * REPORT-XLSX-IDENTITY-001 — Owner 2026-12-09: a report's workbook is drawn like the budgets statement.
 *
 * What is pinned: the sheet opens with the logo, its title and four facts; the table moves down whole and unchanged; an empty
 * cell stays empty (never a zero); the sheet reads right-to-left in Arabic only; and a total sheet ends in a dark total row.
 */
final class ReportWorkbookIdentityTest extends TestCase
{
    private const FACTS = ['report' => 'تقرير ديسمبر', 'period' => '1 ديسمبر – 31 ديسمبر 2026', 'currency' => 'SAR', 'exported_at' => '2026-12-09 09:00'];

    private function book(): Spreadsheet
    {
        $book = new Spreadsheet;
        $ws = $book->getActiveSheet();
        $ws->setTitle('Platforms');
        $ws->fromArray(['Platform', 'Spend', 'Revenue'], null, 'A1');
        $ws->fromArray(['meta', 100.5, null], null, 'A2');
        $ws->fromArray(['tiktok', 50, 20], null, 'A3');
        $ws->setCellValue('A4', 'Total');
        $ws->setCellValue('B4', '=ROUND(SUM(B2:B3),2)');

        return $book;
    }

    public function test_the_table_moves_down_whole_and_unchanged(): void
    {
        $book = $this->book();
        ReportWorkbookIdentity::apply($book, self::FACTS, 'ar', ['Platforms']);
        $ws = $book->getSheetByName('Platforms');
        $h = ReportWorkbookIdentity::ROWS_ABOVE + 1;

        $this->assertSame('Platform', $ws->getCell('A'.$h)->getValue());
        $this->assertSame(100.5, (float) $ws->getCell('B'.($h + 1))->getValue());
        $this->assertNull($ws->getCell('C'.($h + 1))->getValue(), 'a figure nobody reported stays an empty cell, never a zero');
        $this->assertSame(150.5, (float) $ws->getCell('B'.($h + 3))->getCalculatedValue(), 'the total still adds the rows it was written over');
    }

    public function test_it_opens_with_the_logo_the_title_and_four_facts(): void
    {
        $book = $this->book();
        ReportWorkbookIdentity::apply($book, self::FACTS, 'ar', ['Platforms']);
        $ws = $book->getSheetByName('Platforms');

        $this->assertSame('Platforms', $ws->getCell('C1')->getValue());
        $this->assertCount(1, $ws->getDrawingCollection(), 'the CampaignsHub logo');
        $this->assertSame(['التقرير', 'الفترة', 'العملة', 'وقت التصدير'], array_map(static fn (int $r) => $ws->getCell('A'.$r)->getValue(), [4, 5, 6, 7]));
        $this->assertSame('تقرير ديسمبر', $ws->getCell('B4')->getValue());
        $this->assertSame('SAR', $ws->getCell('B6')->getValue());
        $this->assertSame('2026-12-09 09:00 Asia/Riyadh', $ws->getCell('B7')->getValue());
    }

    public function test_arabic_reads_right_to_left_and_english_does_not(): void
    {
        $ar = $this->book();
        ReportWorkbookIdentity::apply($ar, self::FACTS, 'ar');
        $en = $this->book();
        ReportWorkbookIdentity::apply($en, self::FACTS, 'en');

        $this->assertTrue($ar->getSheetByName('Platforms')->getRightToLeft());
        $this->assertFalse($en->getSheetByName('Platforms')->getRightToLeft());
        $this->assertSame('Report', $en->getSheetByName('Platforms')->getCell('A4')->getValue());
    }

    public function test_the_header_is_brand_green_and_frozen_and_a_total_sheet_ends_dark(): void
    {
        $book = $this->book();
        ReportWorkbookIdentity::apply($book, self::FACTS, 'ar', ['Platforms']);
        $ws = $book->getSheetByName('Platforms');
        $h = ReportWorkbookIdentity::ROWS_ABOVE + 1;

        $this->assertSame('0D8A6F', $ws->getStyle('A'.$h)->getFill()->getStartColor()->getRGB());
        $this->assertSame('A'.($h + 1), $ws->getFreezePane());
        $this->assertSame('0B1A16', $ws->getStyle('A'.($h + 3))->getFill()->getStartColor()->getRGB());
    }

    public function test_a_sheet_that_is_not_a_total_sheet_gets_no_dark_row(): void
    {
        $book = $this->book();
        ReportWorkbookIdentity::apply($book, self::FACTS, 'ar');
        $ws = $book->getSheetByName('Platforms');

        $this->assertNotSame('0B1A16', $ws->getStyle('A'.(ReportWorkbookIdentity::ROWS_ABOVE + 4))->getFill()->getStartColor()->getRGB());
    }
}
