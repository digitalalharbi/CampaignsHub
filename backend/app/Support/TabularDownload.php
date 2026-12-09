<?php

declare(strict_types=1);

namespace App\Support;

use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * A table as a CSV or XLSX download — the one path every plain table export of the product takes, dressed like the budgets file.
 *
 * - CSV leads with a UTF-8 byte-order mark, so a spreadsheet opens Arabic as Arabic.
 * - XLSX has the budgets file's header (dark ink, white bold), a frozen header row and columns wide enough for their words.
 * - A cell that starts like a formula is quoted as text: a UTM value or a coupon code is typed by whoever built the link,
 *   and a spreadsheet would otherwise run it.
 */
final class TabularDownload
{
    /**
     * @param  list<string>  $head
     * @param  list<list<mixed>>  $rows
     */
    public static function stream(string $name, array $head, array $rows, string $format): StreamedResponse
    {
        $lines = array_map(static fn (array $row): array => array_map(self::safe(...), $row), $rows);

        if ($format === 'xlsx') {
            return response()->streamDownload(static function () use ($head, $lines): void {
                $book = new Spreadsheet;
                $sheet = $book->getActiveSheet();
                $sheet->fromArray([$head, ...$lines], null, 'A1');

                if ($head !== []) {
                    $last = \PhpOffice\PhpSpreadsheet\Cell\Coordinate::stringFromColumnIndex(count($head));
                    $sheet->getStyle("A1:{$last}1")->applyFromArray([
                        'font' => ['bold' => true, 'color' => ['rgb' => 'FFFFFF']],
                        'fill' => ['fillType' => Fill::FILL_SOLID, 'startColor' => ['rgb' => '0B1A16']],
                        'alignment' => ['vertical' => Alignment::VERTICAL_CENTER, 'wrapText' => true],
                    ]);
                    $sheet->freezePane('A2');
                    foreach (range(1, count($head)) as $i) {
                        $col = \PhpOffice\PhpSpreadsheet\Cell\Coordinate::stringFromColumnIndex($i);
                        $width = mb_strlen((string) $head[$i - 1]);
                        foreach (array_slice($lines, 0, 200) as $line) {
                            $width = max($width, mb_strlen((string) ($line[$i - 1] ?? '')));
                        }
                        $sheet->getColumnDimension($col)->setWidth(min(48, max(10, $width + 3)));
                    }
                }

                (new Xlsx($book))->save('php://output');
            }, $name.'.xlsx', ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
        }

        return response()->streamDownload(static function () use ($head, $lines): void {
            $fh = fopen('php://output', 'w');
            fwrite($fh, "\xEF\xBB\xBF");
            fputcsv($fh, $head, ',', '"', '');
            foreach ($lines as $line) {
                fputcsv($fh, $line, ',', '"', '');
            }
            fclose($fh);
        }, $name.'.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    private static function safe(mixed $v): mixed
    {
        return is_string($v) && $v !== '' && ! is_numeric($v) && str_contains("=+-@\t\r", $v[0]) ? "'".$v : $v;
    }
}
