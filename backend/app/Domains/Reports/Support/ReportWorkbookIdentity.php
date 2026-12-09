<?php

declare(strict_types=1);

namespace App\Domains\Reports\Support;

use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Border;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Worksheet\Drawing;
use PhpOffice\PhpSpreadsheet\Worksheet\PageSetup;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;

/**
 * REPORT-XLSX-IDENTITY-001 — Owner 2026-12-09: a report's workbook is drawn like the budgets statement («البيان المالي»).
 *
 * Every sheet opens with CampaignsHub's logo and the sheet's title, then four facts (the report, its period, its currency, when
 * it was exported), then the table under a brand-green header with banded rows, thin borders and a frozen header; the sheet is
 * right-to-left in Arabic and one page wide in print. The cells of the data are NOT touched: the rows are moved down together,
 * values stay values, a figure nobody reported stays an empty cell.
 *
 * It is a coat of paint and never a reason to lose a file: every sheet is dressed on its own, and one that cannot be dressed is
 * left exactly as it was. Nothing here reads the database or the report — the caller hands over the words.
 */
final class ReportWorkbookIdentity
{
    /** The rows added above a sheet's own first row: the logo band (3), the four facts, one blank line. */
    public const ROWS_ABOVE = 8;

    private const BRAND = '0D8A6F';

    private const INK = '0B1A16';

    private const BAND = 'FAF8F3';

    private const LINE = 'E4E0D6';

    /**
     * @param  array{report: string, period: string, currency: string, exported_at: string}  $facts
     * @param  list<string>  $totalSheets  titles of the sheets that end in a dark total row
     */
    public static function apply(Spreadsheet $book, array $facts, string $lang, array $totalSheets = []): void
    {
        $ar = $lang !== 'en';
        foreach ($book->getAllSheets() as $ws) {
            try {
                self::dress($ws, $facts, $ar, in_array($ws->getTitle(), $totalSheets, true));
            } catch (\Throwable) {
                // A sheet that cannot be dressed is a plain sheet, not a failed export.
            }
        }
        $book->setActiveSheetIndex(0);
    }

    /** @param array{report: string, period: string, currency: string, exported_at: string} $facts */
    private static function dress(Worksheet $ws, array $facts, bool $ar, bool $total): void
    {
        $columns = Coordinate::columnIndexFromString($ws->getHighestDataColumn());
        $dataRows = $ws->getHighestDataRow();
        if ($dataRows < 1 || $columns < 1) {
            return;
        }
        $ws->insertNewRowBefore(1, self::ROWS_ABOVE);
        $ws->setRightToLeft($ar);
        $ws->setShowGridlines(false);

        $logo = resource_path('brand/lockup-'.($ar ? 'ar' : 'en').'-light.png');
        if (is_file($logo)) {
            $d = new Drawing;
            $d->setPath($logo);
            $d->setHeight(40);
            $d->setCoordinates('A1');
            $d->setWorksheet($ws);
        }
        $ws->getRowDimension(1)->setRowHeight(34);
        $ws->setCellValueExplicit('C1', $ws->getTitle(), DataType::TYPE_STRING);
        $ws->getStyle('C1')->getFont()->setBold(true)->setSize(15)->getColor()->setRGB(self::INK);

        $labels = $ar ? ['التقرير', 'الفترة', 'العملة', 'وقت التصدير'] : ['Report', 'Period', 'Currency', 'Exported at'];
        $values = [$facts['report'], $facts['period'], $facts['currency'], $facts['exported_at'].' Asia/Riyadh'];
        foreach ($labels as $i => $label) {
            $row = 4 + $i;
            $ws->setCellValueExplicit('A'.$row, $label, DataType::TYPE_STRING);
            $ws->setCellValueExplicit('B'.$row, (string) $values[$i], DataType::TYPE_STRING);
            $ws->getStyle('A'.$row)->getFont()->setBold(true)->getColor()->setRGB(self::INK);
        }

        $headRow = self::ROWS_ABOVE + 1;
        $last = $ws->getHighestRow();
        $lastCol = Coordinate::stringFromColumnIndex($columns);
        $head = 'A'.$headRow.':'.$lastCol.$headRow;
        $ws->getStyle($head)->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
        $ws->getStyle($head)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB(self::BRAND);
        $ws->getStyle($head)->getAlignment()->setWrapText(true)->setHorizontal(Alignment::HORIZONTAL_CENTER)->setVertical(Alignment::VERTICAL_CENTER);
        $ws->getRowDimension($headRow)->setRowHeight(30);

        for ($r = $headRow + 1; $r <= $last; $r++) {
            if (($r - $headRow) % 2 === 0) {
                $ws->getStyle('A'.$r.':'.$lastCol.$r)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB(self::BAND);
            }
        }
        if ($total && $last > $headRow) {
            $row = 'A'.$last.':'.$lastCol.$last;
            $ws->getStyle($row)->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
            $ws->getStyle($row)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB(self::INK);
        }
        $ws->getStyle('A'.$headRow.':'.$lastCol.$last)->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB(self::LINE);
        $ws->getStyle('A'.$headRow.':'.$lastCol.$last)->getFont()->setSize(10);

        // A frozen header: rows only, so no column line runs through the notes under the table.
        $ws->freezePane('A'.($headRow + 1));
        self::fit($ws, $columns, $headRow, $last);
        $ws->getPageSetup()->setOrientation(PageSetup::ORIENTATION_LANDSCAPE)->setFitToWidth(1)->setFitToHeight(0);
        $ws->getHeaderFooter()->setOddFooter('&C'.($ar ? 'كامبينز هب — صفحة &P من &N' : 'CampaignsHub — page &P of &N'));
    }

    /** A column as wide as its longest cell (read from the first 400 rows), never narrower than 12 nor wider than 42. */
    private static function fit(Worksheet $ws, int $columns, int $headRow, int $last): void
    {
        $to = min($last, $headRow + 400);
        for ($c = 1; $c <= $columns; $c++) {
            $col = Coordinate::stringFromColumnIndex($c);
            $widest = 0;
            for ($r = $headRow; $r <= $to; $r++) {
                $widest = max($widest, mb_strlen((string) $ws->getCell($col.$r)->getFormattedValue()));
            }
            if ($ws->getColumnDimension($col)->getWidth() < 0) {
                $ws->getColumnDimension($col)->setWidth((float) min(42, max(12, $widest + 3)));
            }
        }
    }
}
