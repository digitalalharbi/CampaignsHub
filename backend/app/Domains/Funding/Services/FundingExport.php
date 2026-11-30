<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Funding\Support\FundingDisclaimer;
use App\Domains\Funding\Support\FundingMoney;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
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
        foreach ([$sheet, $byMonth] as $ws) {
            $ws->setCellValueExplicit('A'.($ws->getHighestRow() + 2), FundingDisclaimer::text((string) ($statement['lang'] ?? 'ar')), DataType::TYPE_STRING);
        }
        $planned = $book->createSheet();
        $planned->setTitle('plan_vs_actual');
        $this->rows($planned, [self::PLAN_HEAD, ...$plan]);
        $this->marks($planned, self::PLAN_HEAD, 0);

        $planned->setCellValueExplicit('A'.($planned->getHighestRow() + 2), FundingDisclaimer::text((string) ($statement['lang'] ?? 'ar')), DataType::TYPE_STRING);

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
    public static function notes(string $lang): array
    {
        return $lang === 'en' ? [
            'Figures are taken from the ad platforms at the time of export.',
            'The platforms\' official invoices are the final reference for financial audit.',
            'Small differences may appear because of exchange rates.',
            'Sources: Meta, TikTok, Snapchat, Google Ads, X, LinkedIn, ChatGPT Ads, and the budgets record in CampaignsHub.',
        ] : [
            'الأرقام مأخوذة من المنصات الإعلانية وقت التصدير.',
            'الفواتير الرسمية للمنصات هي المرجع النهائي للتدقيق المالي.',
            'قد تظهر فروقات بسيطة بسبب أسعار الصرف.',
            'المصادر: Meta، TikTok، Snapchat، Google Ads، X، LinkedIn، ChatGPT Ads، وسجل الميزانيات في كامبينز هب.',
        ];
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
        foreach ($sheets as $i => [$title, $head, $rows, $top, $sarCols]) {
            $ws = $i === 0 ? $book->getActiveSheet() : $book->createSheet();
            $ws->setTitle($title);
            $ws->setRightToLeft($ar);
            $this->rows($ws, [...$top, $head, ...$rows]);
            $headRow = count($top) + 1;
            $ws->getStyle('A'.$headRow.':'.Coordinate::stringFromColumnIndex(count($head)).$headRow)->getFont()->setBold(true);
            $last = $ws->getHighestRow();
            foreach ($sarCols as $c) {
                $col = Coordinate::stringFromColumnIndex($c + 1);
                $ws->getStyle($col.($headRow + 1).':'.$col.$last)->getNumberFormat()->setFormatCode(FundingMoney::excelFormat('SAR'));
            }
            $r = $last + 2;
            foreach (self::notes($lang) as $note) {
                $ws->setCellValueExplicit('A'.$r++, $note, DataType::TYPE_STRING);
            }
            foreach (range(1, count($head)) as $c) {
                $ws->getColumnDimension(Coordinate::stringFromColumnIndex($c))->setAutoSize(true);
            }
        }
        $book->setActiveSheetIndex(0);

        $tmp = tempnam(sys_get_temp_dir(), 'funding');
        (new Xlsx($book))->save($tmp);
        $bytes = (string) file_get_contents($tmp);
        @unlink($tmp);

        return $bytes;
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
