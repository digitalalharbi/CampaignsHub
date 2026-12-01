<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Funding\Support\FundingDisclaimer;
use App\Domains\Funding\Support\FundingMoney;
use App\Support\ApprovedNotes;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\Border;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Worksheet\Drawing;
use PhpOffice\PhpSpreadsheet\Worksheet\PageSetup;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;

/**
 * FIN-LOOP-001 part 3 — the budgets as a file: one row per project (the figures) and one row per
 * approved amount (date, reference, who added it). XLSX carries both as two sheets, every text cell an
 * explicit string; CSV carries the one asked for, with formula-like text prefixed so it stays text.
 */
final class FundingExport
{
    public const SUMMARY_HEAD = ['client', 'project', 'payment_method', 'approved_sar', 'spent_sar', 'remaining_sar', 'status', 'days_left', 'spend_up_to', 'period_start', 'period_end', 'platforms_usd', 'payment_mode', 'ceiling_sar', 'to_invoice_sar', 'this_month_sar', 'plan_vs_actual_usd'];

    /** BUDGET-MODES-001 — a credit budget's spend by month (what is invoiced from), and a planned budget's plan against actual. */
    public const INVOICE_HEAD = ['client', 'project', 'month', 'from', 'to', 'closed', 'spent_sar', 'unconverted_days', 'platforms_sar'];

    public const PLAN_HEAD = ['client', 'project', 'platform', 'planned_pct', 'planned_usd', 'spent_usd', 'share_used_pct', 'flag'];

    public const MOVEMENTS_HEAD = ['date', 'client', 'project', 'kind', 'amount', 'currency', 'amount_sar', 'rate', 'rate_date', 'reference', 'note', 'added_by', 'added_at', 'reason'];

    /**
     * @param  list<list<mixed>>  $summary
     * @param  list<list<mixed>>  $movements
     * @param  list<list<mixed>>  $invoice
     * @param  list<list<mixed>>  $plan
     * @param  array<string, mixed>  $statement  `FundingStatement::block()` — the identity rows that open the first sheet
     */
    public function xlsx(array $summary, array $movements, string $period, string $asOf, array $invoice = [], array $plan = [], array $statement = []): string
    {
        $book = new Spreadsheet;
        $first = $book->getActiveSheet();
        $first->setTitle('summary');
        // The figures are as of today; the period narrows the movements only.
        $lead = [...$this->identity($statement), ['as_of', $asOf], ['movements_period', $period], []];
        $this->rows($first, [...$lead, self::SUMMARY_HEAD, ...$summary]);
        $this->marks($first, self::SUMMARY_HEAD, count($lead));

        $sheet = $book->createSheet();
        $sheet->setTitle('movements');
        $this->rows($sheet, [self::MOVEMENTS_HEAD, ...$movements]);
        // The ledger row states its own currency (`currency` column); the SAR value carries the mark.
        $this->marks($sheet, self::MOVEMENTS_HEAD, 0);

        $byMonth = $book->createSheet();
        $byMonth->setTitle('invoice_months');
        $this->rows($byMonth, [self::INVOICE_HEAD, ...$invoice]);
        $this->marks($byMonth, self::INVOICE_HEAD, 0);

        // BUDGET-DISCLAIMER-001 — every sheet that carries money says it is not an accounting record.
        $lang = (string) ($statement['lang'] ?? 'ar');
        foreach ([$sheet, $byMonth] as $ws) {
            self::writeNotes($ws, [FundingDisclaimer::text($lang)], $ws->getHighestColumn(), $ws->getHighestRow() + 2, $lang !== 'en');
        }
        $planned = $book->createSheet();
        $planned->setTitle('plan_vs_actual');
        $this->rows($planned, [self::PLAN_HEAD, ...$plan]);
        $this->marks($planned, self::PLAN_HEAD, 0);

        self::writeNotes($planned, [FundingDisclaimer::text($lang)], $planned->getHighestColumn(), $planned->getHighestRow() + 2, $lang !== 'en');

        $tmp = tempnam(sys_get_temp_dir(), 'funding');
        (new Xlsx($book))->save($tmp);
        $bytes = (string) file_get_contents($tmp);
        @unlink($tmp);

        return $bytes;
    }

    /** BUDGET-MONTH-STATEMENT-001 — the monthly statement, in Arabic (Owner 2026-12-01: «التصدير يتبع الشهر، العناوين بالعربي»). */
    public const MONTH_HEAD_AR = ['العميل', 'المشروع', 'المرحّل من الشهر السابق', 'المضاف في الشهر', 'ميزانية الشهر', 'إنفاق ميتا', 'إنفاق سناب شات', 'إنفاق تيك توك', 'إنفاق قوقل', 'إنفاق إكس', 'إنفاق لينكدإن', 'إنفاق شات جي بي تي', 'إجمالي الإنفاق', 'المتبقي آخر الشهر', 'الحالة'];

    public const MONTH_HEAD_EN = ['Client', 'Project', 'Carried in', 'Added in month', 'Month budget', 'Meta spend', 'Snapchat spend', 'TikTok spend', 'Google spend', 'X spend', 'LinkedIn spend', 'ChatGPT Ads spend', 'Total spend', 'Left at month end', 'State'];

    /** The platform columns of the monthly statement, in the order of the head above. */
    public const MONTH_PLATFORMS = ['meta', 'snapchat', 'tiktok', 'google_ads', 'x', 'linkedin', 'openai_ads'];

    public const LEDGER_HEAD_AR = ['التاريخ', 'العميل', 'المشروع', 'النوع', 'المبلغ', 'العملة', 'بالريال', 'المرجع', 'السبب', 'من أضاف', 'وقت الإضافة'];

    public const LEDGER_HEAD_EN = ['Date', 'Client', 'Project', 'Kind', 'Amount', 'Currency', 'SAR', 'Reference', 'Reason', 'Added by', 'Added at'];

    /** Each platform's spend in the month in ITS OWN currency, to the cent — the figure its ads manager shows. */
    public const PLATFORM_HEAD_AR = ['العميل', 'المشروع', 'المنصة', 'الحساب', 'الإنفاق بعملة المنصة', 'العملة', 'بالريال', 'سعر الصرف إلى الريال', 'تاريخ السعر', 'مصدر السعر'];

    public const PLATFORM_HEAD_EN = ['Client', 'Project', 'Platform', 'Account', 'Spend (platform currency)', 'Currency', 'SAR', 'Rate to SAR', 'Rate date', 'Rate source'];

    public const DAILY_HEAD_AR = ['اليوم', 'العميل', 'المشروع', 'المنصة', 'الحساب', 'الإنفاق بعملته', 'العملة', 'بالريال'];

    public const DAILY_HEAD_EN = ['Day', 'Client', 'Project', 'Platform', 'Account', 'Spend (own currency)', 'Currency', 'SAR'];

    /**
     * The four notes every money sheet ends with (Owner standing rule): platform data at export time, the invoices are the
     * final reference, rate differences, and the sources.
     *
     * @return list<string>
     */
    /**
     * APPROVED-NOTES-001 — the Owner's permanent notes (config/disclaimers.php through ApprovedNotes), with the platforms this file
     * actually carries as its sources, then the not-an-accounting-document line.
     *
     * @param  list<string>|null  $providers  provider keys with a figure in the file; null → every platform the statement has a column for
     * @return list<string>
     */
    public static function notes(string $lang, ?array $providers = null): array
    {
        $ar = $lang !== 'en';
        $names = array_map(static fn (string $p): string => self::platformName($p, $ar), $providers ?? self::MONTH_PLATFORMS);

        return [...ApprovedNotes::figures($lang, $names, $ar ? 'هذا الملف' : 'this file'), FundingDisclaimer::text($lang)];
    }

    /**
     * EXPORT-NOTES-LAYOUT-001 — Owner 2026-12-01: each note is ONE merged row across the table, right-to-left in Arabic, wrapped,
     * and exactly as tall as its lines (the rows were left hundreds of points tall when the column widths were read before they
     * were set). A sheet narrower than a note is widened to the table's own columns, never past them.
     *
     * @param  list<string>  $notes
     */
    private static function writeNotes(Worksheet $ws, array $notes, string $lastCol, int $row, bool $ar): void
    {
        $cols = max(1, Coordinate::columnIndexFromString($lastCol));
        $width = 0.0;
        for ($c = 1; $c <= $cols; $c++) {
            $w = (float) $ws->getColumnDimension(Coordinate::stringFromColumnIndex($c))->getWidth();
            $width += $w > 0 ? $w : 12.0;
        }
        $perLine = max(40.0, $width * 1.15);
        foreach ($notes as $note) {
            $text = '— '.$note;
            $cell = 'A'.$row;
            $ws->setCellValueExplicit($cell, $text, DataType::TYPE_STRING);
            if ($cols > 1) {
                $ws->mergeCells($cell.':'.$lastCol.$row);
            }
            $ws->getStyle($cell)->getAlignment()->setWrapText(true)->setVertical(Alignment::VERTICAL_CENTER)
                ->setHorizontal($ar ? Alignment::HORIZONTAL_RIGHT : Alignment::HORIZONTAL_LEFT)->setReadOrder($ar ? Alignment::READORDER_RTL : Alignment::READORDER_LTR);
            $ws->getStyle($cell)->getFont()->setSize(9)->getColor()->setRGB('5B6B68');
            $ws->getRowDimension($row)->setRowHeight(14 * max(1, (int) ceil(mb_strlen($text) / $perLine)) + 4);
            $row++;
        }
    }

    /** FINANCE-STATEMENT-001 — the platform's name as every statement says it. */
    public static function platformLabel(string $provider, bool $ar): string
    {
        return self::platformName($provider, $ar);
    }

    private static function platformName(string $provider, bool $ar): string
    {
        $map = [
            'meta' => ['ميتا', 'Meta'], 'snapchat' => ['سناب شات', 'Snapchat'], 'tiktok' => ['تيك توك', 'TikTok'],
            'google_ads' => ['قوقل', 'Google Ads'], 'google' => ['قوقل', 'Google Ads'], 'x' => ['إكس', 'X'],
            'linkedin' => ['لينكدإن', 'LinkedIn'], 'openai_ads' => ['ChatGPT', 'ChatGPT Ads'], 'chatgpt_ads' => ['ChatGPT', 'ChatGPT Ads'],
        ];

        return $map[$provider][$ar ? 0 : 1] ?? $provider;
    }

    /**
     * BUDGET-MONTH-STATEMENT-001 — one month as a workbook: «البيان الشهري» (one row per budget and a total), «حركات الدفتر» (every
     * entry dated in the month, with its reference and who added it) and «الإنفاق اليومي» (day × project × platform × account).
     * Sheets are right-to-left in Arabic; every sheet ends with the notes.
     *
     * @param  list<list<mixed>>  $statementRows
     * @param  list<list<mixed>>  $ledger
     * @param  list<list<mixed>>  $daily
     * @param  list<list<mixed>>  $lead
     */
    public function monthly(array $statementRows, array $ledger, array $daily, array $lead, string $lang, array $platforms = []): string
    {
        $ar = $lang !== 'en';
        $book = new Spreadsheet;
        $sheets = [
            [$ar ? 'البيان الشهري' : 'Monthly statement', $ar ? self::MONTH_HEAD_AR : self::MONTH_HEAD_EN, $statementRows, $lead, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]],
            [$ar ? 'حسب المنصة بعملتها' : 'By platform (own currency)', $ar ? self::PLATFORM_HEAD_AR : self::PLATFORM_HEAD_EN, $platforms, [], [6]],
            [$ar ? 'حركات الدفتر' : 'Ledger', $ar ? self::LEDGER_HEAD_AR : self::LEDGER_HEAD_EN, $ledger, [], [6]],
            [$ar ? 'الإنفاق اليومي' : 'Daily spend', $ar ? self::DAILY_HEAD_AR : self::DAILY_HEAD_EN, $daily, [], [7]],
        ];
        // BUDGET-MONTH-STATEMENT-001 — Owner 2026-12-01: the workbook carries CampaignsHub's identity like the PDF statement: the
        // logo, the brand green header, banded rows, a dark total row, frozen headers, fitted columns and the notes at the end.
        $brand = '0D8A6F';
        $ink = '0B1A16';
        $band = 'FAF8F3';
        $logo = resource_path('brand/lockup-'.($ar ? 'ar' : 'en').'-light.png');
        foreach ($sheets as $i => [$title, $head, $rows, $top, $sarCols]) {
            $ws = $i === 0 ? $book->getActiveSheet() : $book->createSheet();
            $ws->setTitle(mb_substr($title, 0, 31));
            $ws->setRightToLeft($ar);
            $ws->setShowGridlines(false);
            $offset = 3; // the logo band
            if (is_file($logo)) {
                $d = new Drawing;
                $d->setPath($logo);
                $d->setHeight(40);
                $d->setCoordinates('A1');
                $d->setWorksheet($ws);
            }
            $ws->getRowDimension(1)->setRowHeight(34);
            $ws->setCellValueExplicit('C1', $title, DataType::TYPE_STRING);
            $ws->getStyle('C1')->getFont()->setBold(true)->setSize(15)->getColor()->setRGB($ink);
            $this->rows($ws, [...array_fill(0, $offset, []), ...$top, $head, ...$rows]);
            $headRow = $offset + count($top) + 1;
            $lastCol = Coordinate::stringFromColumnIndex(count($head));
            $headRange = 'A'.$headRow.':'.$lastCol.$headRow;
            $ws->getStyle($headRange)->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
            $ws->getStyle($headRange)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB($brand);
            $ws->getStyle($headRange)->getAlignment()->setWrapText(true)->setHorizontal(Alignment::HORIZONTAL_CENTER)->setVertical(Alignment::VERTICAL_CENTER);
            $ws->getRowDimension($headRow)->setRowHeight(30);
            $last = $ws->getHighestRow();
            for ($r = $headRow + 1; $r <= $last; $r++) {
                if (($r - $headRow) % 2 === 0) {
                    $ws->getStyle('A'.$r.':'.$lastCol.$r)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB($band);
                }
            }
            if ($i === 0 && $last > $headRow) {
                $total = 'A'.$last.':'.$lastCol.$last;
                $ws->getStyle($total)->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
                $ws->getStyle($total)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB($ink);
            }
            if ($last >= $headRow) {
                $ws->getStyle('A'.$headRow.':'.$lastCol.$last)->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB('E4E0D6');
            }
            // Rows only: a frozen column drew a line through the notes under the table.
            $ws->freezePane('A'.($headRow + 1));
            foreach ($sarCols as $c) {
                $col = Coordinate::stringFromColumnIndex($c + 1);
                $ws->getStyle($col.($headRow + 1).':'.$col.$last)->getNumberFormat()->setFormatCode(FundingMoney::excelFormat('SAR'));
            }
            $r = $last + 2;
            // The sources are the platforms with a figure in this statement (columns 5… of a statement row).
            $carried = array_values(array_filter(self::MONTH_PLATFORMS, static function (string $p, int $i) use ($statementRows): bool {
                foreach ($statementRows as $row) {
                    if (abs((float) ($row[5 + $i] ?? 0)) >= 0.005) {
                        return true;
                    }
                }

                return false;
            }, ARRAY_FILTER_USE_BOTH));
            // Owner 2026-12-01: «بدون الحاجة لتحريك يمين ويسار» — narrow columns, smaller type, fitted to one page width.
            foreach (range(1, count($head)) as $c) {
                $ws->getColumnDimension(Coordinate::stringFromColumnIndex($c))->setWidth($c === 1 ? 20 : ($c === 2 ? 16 : 10));
            }
            self::writeNotes($ws, self::notes($lang, $carried === [] ? null : $carried), $lastCol, $r, $ar);
            // Owner 2026-12-01: «بدون الحاجة لتحريك يمين ويسار» — narrow columns, smaller type, fitted to one page width.
            foreach (range(1, count($head)) as $c) {
                $ws->getColumnDimension(Coordinate::stringFromColumnIndex($c))->setWidth($c === 1 ? 20 : ($c === 2 ? 16 : 10));
            }
            $ws->getStyle('A'.$headRow.':'.$lastCol.max($headRow, $last))->getFont()->setSize(9);
            $ws->getSheetView()->setZoomScale(90);
            $ws->getPageSetup()->setOrientation(PageSetup::ORIENTATION_LANDSCAPE)->setFitToWidth(1)->setFitToHeight(0);
            $ws->getHeaderFooter()->setOddFooter('&C'.($ar ? 'كامبينز هب — صفحة &P من &N' : 'CampaignsHub — page &P of &N'));
        }
        $book->setActiveSheetIndex(0);

        $tmp = tempnam(sys_get_temp_dir(), 'funding');
        (new Xlsx($book))->save($tmp);
        $bytes = (string) file_get_contents($tmp);
        @unlink($tmp);

        return $bytes;
    }

    /**
     * FINANCE-STATEMENT-001 — Owner 2026-12-01: the accountant's workbook. «الإنفاق حسب العميل» (client × platform in riyals, totals
     * as SUM formulas so the sheet adds up in front of him), «ملخص المنصات» (each platform's month in the currency it invoices and in
     * riyals) and «مطابقة الفواتير» (each ad account under its platform, the line an invoice is matched against). Same identity as
     * the projects workbook: logo, brand header, banded rows, dark totals, notes merged across the table.
     *
     * @param  array<string, mixed>  $data  `FundingFinanceStatement::build()`
     * @param  list<list<mixed>>  $lead
     */
    public function finance(array $data, array $lead, string $lang): string
    {
        $ar = $lang !== 'en';
        $book = new Spreadsheet;
        $names = array_map(static fn (string $p): string => self::platformName($p, $ar), $data['platforms']);
        $notes = [...ApprovedNotes::figures($lang, $names, $ar ? 'هذا الملف' : 'this file'), FundingDisclaimer::text($lang)];

        // 1 · client × platform
        $head = [$ar ? 'العميل' : 'Client', ...$names, $ar ? 'الإجمالي' : 'Total', $ar ? 'الحصة' : 'Share'];
        $rows = [];
        foreach ($data['clients'] as $c) {
            $line = [$c['name']];
            foreach ($data['platforms'] as $p) {
                $v = (float) ($c['platforms'][$p] ?? 0);
                $line[] = abs($v) < 0.005 ? null : $v;
            }
            $rows[] = [...$line, $c['total'], $c['share']];
        }
        $ws = $book->getActiveSheet();
        [$headRow, $last] = $this->branded($ws, $ar ? 'الإنفاق حسب العميل' : 'Spend by client', $head, $rows, $lead, $ar);
        $first = $headRow + 1;
        $n = count($data['platforms']);
        $totalRow = $last + 1;
        $ws->setCellValueExplicit('A'.$totalRow, $ar ? 'الإجمالي' : 'Total', DataType::TYPE_STRING);
        for ($c = 2; $c <= $n + 2; $c++) {
            $col = Coordinate::stringFromColumnIndex($c);
            $ws->setCellValue($col.$totalRow, $rows === [] ? 0 : '=ROUND(SUM('.$col.$first.':'.$col.$last.'),2)');
        }
        if ($rows !== []) {
            $totalCol = Coordinate::stringFromColumnIndex($n + 2);
            for ($r = $first; $r <= $last; $r++) {
                $ws->setCellValue(Coordinate::stringFromColumnIndex($n + 2).$r, '=ROUND(SUM(B'.$r.':'.Coordinate::stringFromColumnIndex($n + 1).$r.'),2)');
                $ws->setCellValue(Coordinate::stringFromColumnIndex($n + 3).$r, sprintf('=IF(%1$s=0,0,%2$s/%1$s)', sprintf('$%s$%d', $totalCol, $totalRow), $totalCol.$r));
            }
        }
        $ws->setCellValue(Coordinate::stringFromColumnIndex($n + 3).$totalRow, 1);
        $lastCol = Coordinate::stringFromColumnIndex(count($head));
        $this->moneyRange($ws, 'B'.$first.':'.Coordinate::stringFromColumnIndex($n + 2).$totalRow, 'SAR');
        $ws->getStyle(Coordinate::stringFromColumnIndex($n + 3).$first.':'.$lastCol.$totalRow)->getNumberFormat()->setFormatCode('0%');
        $this->totalRow($ws, 'A'.$totalRow.':'.$lastCol.$totalRow);
        $ws->getStyle(Coordinate::stringFromColumnIndex($n + 2).$first.':'.Coordinate::stringFromColumnIndex($n + 2).$last)->getFont()->setBold(true);
        $this->finish($ws, $headRow, $head, $totalRow, $notes, $ar, [24]);

        // 2 · each platform's month as it invoices it
        $head = [$ar ? 'المنصة' : 'Platform', $ar ? 'المبلغ بعملة الفاتورة' : 'Invoice-currency amount', $ar ? 'العملة' : 'Currency', $ar ? 'عدد الحسابات' : 'Accounts', $ar ? 'بالريال' : 'SAR', $ar ? 'الحصة' : 'Share'];
        $rows = [];
        foreach ($data['accounts'] as $g) {
            foreach ($g['own'] as $cur => $amount) {
                $rows[] = [self::platformName($g['provider'], $ar), $amount, $cur, count(array_filter($g['rows'], static fn (array $a): bool => $a['currency'] === $cur)),
                    count($g['own']) === 1 ? $g['sar'] : null, count($g['own']) === 1 && $data['total'] > 0 ? $g['sar'] / $data['total'] : null];
            }
        }
        $ws = $book->createSheet();
        [$headRow, $last] = $this->branded($ws, $ar ? 'ملخص المنصات' : 'Platforms', $head, $rows, [], $ar);
        $totalRow = $last + 1;
        $ws->setCellValueExplicit('A'.$totalRow, $ar ? 'الإجمالي' : 'Total', DataType::TYPE_STRING);
        $ws->setCellValue('D'.$totalRow, $rows === [] ? 0 : '=SUM(D'.($headRow + 1).':D'.$last.')');
        $ws->setCellValue('E'.$totalRow, $data['total']);
        $ws->setCellValue('F'.$totalRow, 1);
        foreach ($rows as $i => $row) {
            $this->moneyRange($ws, 'B'.($headRow + 1 + $i), (string) $row[2] ?: 'USD');
        }
        $this->moneyRange($ws, 'E'.($headRow + 1).':E'.$totalRow, 'SAR');
        $ws->getStyle('F'.($headRow + 1).':F'.$totalRow)->getNumberFormat()->setFormatCode('0%');
        $this->totalRow($ws, 'A'.$totalRow.':F'.$totalRow);
        $this->finish($ws, $headRow, $head, $totalRow, $notes, $ar, [16, 18, 10, 12, 16, 10]);

        // 3 · each ad account under its platform
        $head = [$ar ? 'المنصة' : 'Platform', $ar ? 'الحساب الإعلاني' : 'Ad account', $ar ? 'العميل' : 'Client', $ar ? 'المبلغ بعملة الفاتورة' : 'Invoice-currency amount',
            $ar ? 'العملة' : 'Currency', $ar ? 'سعر الصرف' : 'Rate', $ar ? 'بالريال' : 'SAR'];
        $rows = [];
        $groupRows = [];
        foreach ($data['accounts'] as $g) {
            $groupRows[] = count($rows);
            $single = count($g['own']) === 1;
            $rows[] = [self::platformName($g['provider'], $ar), $ar ? 'مجموع المنصة' : 'Platform total', '', $single ? array_values($g['own'])[0] : null,
                $single ? (string) array_key_first($g['own']) : ($ar ? 'متعددة' : 'Mixed'), null, $g['sar']];
            foreach ($g['rows'] as $a) {
                $rate = $a['rate'] === null ? null : (is_array($a['rate']) ? $a['rate'][0].' – '.$a['rate'][1] : $a['rate']);
                $rows[] = [self::platformName($g['provider'], $ar), $a['account'], $a['client'], $a['own'], $a['currency'], $rate, $a['sar']];
            }
        }
        $ws = $book->createSheet();
        [$headRow, $last] = $this->branded($ws, $ar ? 'مطابقة الفواتير' : 'Invoice matching', $head, $rows, [], $ar, $groupRows);
        $totalRow = $last + 1;
        $ws->setCellValueExplicit('A'.$totalRow, $ar ? 'الإجمالي' : 'Total', DataType::TYPE_STRING);
        $ws->setCellValue('G'.$totalRow, $data['total']);
        foreach ($rows as $i => $row) {
            $this->moneyRange($ws, 'D'.($headRow + 1 + $i), in_array($row[4], ['', 'متعددة', 'Mixed'], true) ? 'USD' : (string) $row[4]);
        }
        $this->moneyRange($ws, 'G'.($headRow + 1).':G'.$totalRow, 'SAR');
        $this->totalRow($ws, 'A'.$totalRow.':G'.$totalRow);
        $this->finish($ws, $headRow, $head, $totalRow, $notes, $ar, [14, 26, 20, 16, 9, 12, 16]);

        $book->setActiveSheetIndex(0);
        $tmp = tempnam(sys_get_temp_dir(), 'funding');
        (new Xlsx($book))->save($tmp);
        $bytes = (string) file_get_contents($tmp);
        @unlink($tmp);

        return $bytes;
    }

    /** FINANCE-STATEMENT-001 — CSV: the client × platform matrix only (one table, machine-readable, no preamble). */
    public function financeCsv(array $data, string $lang): string
    {
        $ar = $lang !== 'en';
        $head = [$ar ? 'العميل' : 'Client', ...array_map(static fn (string $p): string => self::platformName($p, $ar), $data['platforms']), $ar ? 'الإجمالي' : 'Total'];
        $rows = array_map(static fn (array $c): array => [$c['name'], ...array_map(static fn (string $p): float => (float) ($c['platforms'][$p] ?? 0), $data['platforms']), $c['total']], $data['clients']);
        $rows[] = [$ar ? 'الإجمالي' : 'Total', ...array_values($data['columns']), $data['total']];

        return $this->csv($head, $rows);
    }

    /**
     * The branded sheet of the statements: logo band, title, lead rows, the brand-green header, banded rows, borders, frozen header.
     *
     * @param  list<string>  $head
     * @param  list<list<mixed>>  $rows
     * @param  list<list<mixed>>  $top
     * @param  list<int>  $groupRows  0-based data rows drawn as a group heading
     * @return array{0: int, 1: int} the header row and the last data row
     */
    private function branded(Worksheet $ws, string $title, array $head, array $rows, array $top, bool $ar, array $groupRows = []): array
    {
        $ws->setTitle(mb_substr($title, 0, 31));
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
        $ws->setCellValueExplicit('C1', $title, DataType::TYPE_STRING);
        $ws->getStyle('C1')->getFont()->setBold(true)->setSize(15)->getColor()->setRGB('0B1A16');
        $this->rows($ws, [...array_fill(0, 3, []), ...$top, $head, ...$rows]);
        $headRow = 3 + count($top) + 1;
        $lastCol = Coordinate::stringFromColumnIndex(count($head));
        $range = 'A'.$headRow.':'.$lastCol.$headRow;
        $ws->getStyle($range)->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
        $ws->getStyle($range)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB('0D8A6F');
        $ws->getStyle($range)->getAlignment()->setWrapText(true)->setHorizontal(Alignment::HORIZONTAL_CENTER)->setVertical(Alignment::VERTICAL_CENTER);
        $ws->getRowDimension($headRow)->setRowHeight(30);
        $last = $headRow + count($rows);
        for ($r = $headRow + 1; $r <= $last; $r++) {
            if (in_array($r - $headRow - 1, $groupRows, true)) {
                $ws->getStyle('A'.$r.':'.$lastCol.$r)->getFont()->setBold(true);
                $ws->getStyle('A'.$r.':'.$lastCol.$r)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB('E7F3EF');
            } elseif (($r - $headRow) % 2 === 0) {
                $ws->getStyle('A'.$r.':'.$lastCol.$r)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB('FAF8F3');
            }
        }
        $ws->freezePane('A'.($headRow + 1));

        return [$headRow, $last];
    }

    private function moneyRange(Worksheet $ws, string $range, string $currency): void
    {
        $ws->getStyle($range)->getNumberFormat()->setFormatCode(FundingMoney::excelFormat($currency));
    }

    private function totalRow(Worksheet $ws, string $range): void
    {
        $ws->getStyle($range)->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
        $ws->getStyle($range)->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB('0B1A16');
    }

    /**
     * Borders, widths, the notes merged across the table, one page wide in print, the CampaignsHub footer.
     *
     * @param  list<string>  $head
     * @param  list<string>  $notes
     * @param  list<int>  $widths  column widths from A; the rest 13
     */
    private function finish(Worksheet $ws, int $headRow, array $head, int $lastRow, array $notes, bool $ar, array $widths): void
    {
        $lastCol = Coordinate::stringFromColumnIndex(count($head));
        foreach (range(1, count($head)) as $c) {
            $ws->getColumnDimension(Coordinate::stringFromColumnIndex($c))->setWidth($widths[$c - 1] ?? 13);
        }
        $ws->getStyle('A'.$headRow.':'.$lastCol.$lastRow)->getBorders()->getAllBorders()->setBorderStyle(Border::BORDER_THIN)->getColor()->setRGB('E4E0D6');
        $ws->getStyle('A'.$headRow.':'.$lastCol.$lastRow)->getFont()->setSize(10);
        self::writeNotes($ws, $notes, $lastCol, $lastRow + 2, $ar);
        $ws->getSheetView()->setZoomScale(100);
        $ws->getPageSetup()->setOrientation(PageSetup::ORIENTATION_LANDSCAPE)->setFitToWidth(1)->setFitToHeight(0);
        $ws->getHeaderFooter()->setOddFooter('&C'.($ar ? 'كامبينز هب — صفحة &P من &N' : 'CampaignsHub — page &P of &N'));
    }

    /**
     * BUDGET-CURRENCY-001 — a column whose header ends in `_sar` / `_usd` shows its mark after every number (a spreadsheet number
     * format, so the cell stays a number): ر.س for SAR, $ for USD.
     *
     * @param  list<string>  $head
     */
    private function marks(Worksheet $sheet, array $head, int $headRow): void
    {
        $last = $sheet->getHighestRow();
        foreach ($head as $c => $name) {
            if (preg_match('/_(sar|usd)$/', $name, $m) !== 1) {
                continue;
            }
            $col = Coordinate::stringFromColumnIndex($c + 1);
            $sheet->getStyle($col.($headRow + 1).':'.$col.$last)->getNumberFormat()->setFormatCode(FundingMoney::excelFormat(strtoupper($m[1])));
        }
    }

    /**
     * BUDGET-STATEMENT-001 — the rows that open the first sheet: the statement, who issued it, about whom, when, by whom, the
     * currency and the note of the disclaimer. Only fields that exist; an absent one is simply not a row.
     *
     * @param  array<string, mixed>  $s
     * @return list<list<mixed>>
     */
    private function identity(array $s): array
    {
        if ($s === []) {
            return [['note', FundingDisclaimer::text('ar')], []];
        }
        $rows = [['statement', $s['title']], ['organisation', $s['agency']['name']]];
        foreach ([['client', $s['client']], ['project', $s['project']], ['mode', $s['mode']]] as [$k, $v]) {
            if ($v !== null && $v !== '') {
                $rows[] = [$k, $v];
            }
        }
        $rows[] = ['statement_period', $s['period']];
        $rows[] = ['currency', $s['currency']];
        $rows[] = ['fx_note', $s['fx_note']];
        $rows[] = ['generated_at', $s['generated_at'].' Asia/Riyadh'];
        $rows[] = ['generated_by', $s['generated_by']];
        $rows[] = ['note', $s['disclaimer']];
        $rows[] = [];

        return $rows;
    }

    /**
     * Every text cell is written as an explicit string: Excel never evaluates it, and nothing has to be
     * prefixed (a prefix would show as a literal character in the cell).
     *
     * @param  list<list<mixed>>  $rows
     */
    private function rows(Worksheet $sheet, array $rows): void
    {
        foreach ($rows as $r => $row) {
            foreach (array_values($row) as $c => $value) {
                $cell = Coordinate::stringFromColumnIndex($c + 1).($r + 1);
                if (is_int($value) || is_float($value)) {
                    $sheet->setCellValue($cell, $value);
                } elseif ($value !== null) {
                    $sheet->setCellValueExplicit($cell, (string) $value, DataType::TYPE_STRING);
                }
            }
        }
    }

    /**
     * @param  list<string>  $head
     * @param  list<list<mixed>>  $rows
     */
    public function csv(array $head, array $rows): string
    {
        $fh = fopen('php://temp', 'r+');
        fwrite($fh, "\xEF\xBB\xBF"); // Excel reads Arabic CSV as UTF-8 only with the mark
        fputcsv($fh, $head, ',', '"', '');
        foreach ($rows as $row) {
            fputcsv($fh, array_map($this->cell(...), $row), ',', '"', '');
        }
        rewind($fh);
        $out = (string) stream_get_contents($fh);
        fclose($fh);

        return $out;
    }

    /** CSV only: text that a spreadsheet would read as a formula is prefixed so it stays text. */
    private function cell(mixed $v): mixed
    {
        if (is_string($v) && $v !== '' && in_array($v[0], ['=', '+', '-', '@', "\t", "\r"], true) && ! is_numeric($v)) {
            return "'".$v;
        }

        return $v;
    }
}
