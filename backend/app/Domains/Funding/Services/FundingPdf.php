<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Support\FundingDisclaimer;
use App\Domains\Reports\Services\ChromiumPdfRenderer;
use App\Support\ApprovedNotes;
use Illuminate\Support\Facades\View;
use Illuminate\Support\Str;
use RuntimeException;
use Symfony\Component\Process\Process;

/**
 * BUDGET-PDF-001 — the budgets summary as a PDF: every project the reader reaches, with its period, budget, spend,
 * remaining and the part each platform spent, and (when asked) the ledger entries under each project.
 *
 * The figures are the ones the XLSX and CSV carry — the controller hands the SAME `FundingBalance` rows to all
 * three — so the file cannot disagree with the page. Rendered the way the invoice is: Blade → headless
 * Chromium (which shapes and joins the Arabic) → the report pipeline's fail-closed Arabic text-layer repair,
 * so the Arabic in the file is real text that can be searched and copied.
 */
final class FundingPdf
{
    public function __construct(private readonly ChromiumPdfRenderer $chromium) {}

    public function available(): bool
    {
        return (bool) config('reports.chromium.enabled', false);
    }

    /**
     * @param  list<array<string, mixed>>  $rows  client + project + FundingBalance::of()
     * @param  array<string, list<FundingPayment>>  $history  ledger entries by project id (empty = not asked for)
     * @param  array<string, mixed>  $statement  `FundingStatement::block()` — the identity header of «البيان المالي»
     */
    public function html(array $rows, array $history, string $asOf, string $lang = 'ar', array $statement = []): string
    {
        $lang = $lang === 'en' ? 'en' : 'ar';
        $direct = array_filter($rows, static fn (array $r): bool => $r['payment_method'] === 'prepaid' && ($r['payment_mode'] ?? 'direct') === 'direct');
        $credit = array_filter($rows, static fn (array $r): bool => $r['payment_method'] === 'prepaid' && ($r['payment_mode'] ?? 'direct') === 'credit');
        // BUDGET-PERFORMANCE-OPEN-001 — an open budget on performance adds its spend; it has no amount and nothing to invoice here.
        $performance = array_filter($rows, static fn (array $r): bool => $r['payment_method'] === 'prepaid' && ($r['payment_mode'] ?? 'direct') === 'performance');
        $statement += ['lang' => $lang, 'title' => $lang === 'ar' ? 'البيان المالي' : 'Financial statement', 'agency' => ['name' => '', 'logo' => null],
            'disclaimer' => FundingDisclaimer::text($lang), 'fx_note' => FundingDisclaimer::fxNote($lang), 'currency' => 'SAR', 'period' => $asOf,
            'generated_at' => $asOf, 'generated_by' => '', 'client' => null, 'clients' => count($rows), 'project' => null, 'projects' => count($rows), 'mode' => null, 'budget_period' => null];

        return View::make('funding.document', [
            'rows' => $rows,
            'history' => $history,
            'asOf' => $asOf,
            'lang' => $lang,
            'dir' => $lang === 'ar' ? 'rtl' : 'ltr',
            'statement' => $statement,
            // One grid for the head, the rows and the totals row: the same columns, the same order.
            'totals' => [
                // Prepaid budgets only: a credit ceiling is a limit, not money paid in, and is never added to one.
                'approved' => (float) array_sum(array_column($direct, 'approved')),
                'spent' => (float) array_sum(array_column($direct, 'spent')) + (float) array_sum(array_column($credit, 'spent')) + (float) array_sum(array_column($performance, 'spent')),
                'remaining' => (float) array_sum(array_map(static fn (array $r): float => (float) $r['remaining'], $direct)),
                'to_invoice' => (float) array_sum(array_map(static fn (array $r): float => (float) ($r['this_month'] ?? 0), $credit)),
            ],
        ])->render();
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @param  array<string, list<FundingPayment>>  $history
     * @param  array<string, mixed>  $statement
     * @return string the PDF bytes
     */
    public function render(array $rows, array $history, string $asOf, string $lang = 'ar', array $statement = []): string
    {
        return $this->print($this->html($rows, $history, $asOf, $lang, $statement));
    }

    /**
     * FINANCE-STATEMENT-001 — the accountant's statement: the month's spend per client and platform, and each ad account in the
     * currency its platform invoices. Same identity header and footer as the projects statement.
     *
     * @param  array<string, mixed>  $data  `FundingFinanceStatement::build()`
     * @param  array<string, mixed>  $statement  `FundingStatement::block()`
     */
    public function financeHtml(array $data, string $asOf, string $lang = 'ar', array $statement = []): string
    {
        $lang = $lang === 'en' ? 'en' : 'ar';
        $statement += ['lang' => $lang, 'title' => $lang === 'ar' ? 'البيان المالي' : 'Financial statement', 'agency' => ['name' => '', 'logo' => null],
            'disclaimer' => FundingDisclaimer::text($lang), 'fx_note' => FundingDisclaimer::fxNote($lang), 'currency' => 'SAR', 'period' => $asOf,
            'generated_at' => $asOf, 'generated_by' => '', 'client' => null, 'clients' => count($data['clients']), 'project' => null, 'projects' => 0, 'mode' => null, 'budget_period' => null];
        $names = array_map(static fn (string $p): string => FundingExport::platformLabel($p, $lang !== 'en'), $data['platforms']);

        return View::make('funding.finance', [
            'data' => $data,
            'asOf' => $asOf,
            'lang' => $lang,
            'dir' => $lang === 'ar' ? 'rtl' : 'ltr',
            'statement' => $statement,
            'notes' => ApprovedNotes::figures($lang, $names, $lang === 'ar' ? 'هذا البيان' : 'this statement'),
        ])->render();
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $statement
     * @return string the PDF bytes
     */
    public function renderFinance(array $data, string $asOf, string $lang = 'ar', array $statement = []): string
    {
        return $this->print($this->financeHtml($data, $asOf, $lang, $statement));
    }

    /** Blade HTML → headless Chromium (landscape A4) → the Arabic text-layer repair. */
    private function print(string $page): string
    {
        if (! $this->available()) {
            throw new RuntimeException('PDF rendering is not enabled on this deployment.');
        }

        $html = tempnam(sys_get_temp_dir(), 'chfund_').'.html';
        $out = tempnam(sys_get_temp_dir(), 'chfund_').'.pdf';
        file_put_contents($html, $page);

        $timeout = (int) config('reports.chromium.timeout_ms', 45000);
        $process = new Process(
            [config('reports.chromium.node_bin', 'node'), base_path('scripts/html-pdf.mjs'), json_encode([
                'html' => $html,
                'out' => $out,
                'landscape' => true,
                'timeoutMs' => $timeout,
                'chromiumPath' => config('reports.chromium.chromium_path') ?: null,
                'requireBase' => config('reports.chromium.require_base'),
            ])],
            base_path(),
            ['NODE_ENV' => 'production'],
            null,
            $timeout / 1000 + 15,
        );
        $process->run();
        @unlink($html);

        if (! $process->isSuccessful() || ! is_file($out) || filesize($out) === 0) {
            $err = trim($process->getErrorOutput()) ?: trim($process->getOutput());
            @unlink($out);
            throw new RuntimeException('Budgets PDF render failed: '.Str::limit($err, 400));
        }

        $this->chromium->normalizeArabicTextLayer($out);
        $bytes = (string) file_get_contents($out);
        @unlink($out);

        return $bytes;
    }
}
