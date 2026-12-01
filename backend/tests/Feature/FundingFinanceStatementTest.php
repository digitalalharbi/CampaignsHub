<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Funding\Services\FundingPdf;
use Database\Seeders\MetricDefinitionSeeder;
use DOMDocument;
use DOMXPath;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/**
 * FINANCE-STATEMENT-001 — Owner 2026-12-01: the accountant asked for the month's spend per client and per platform, matched
 * against the platforms' invoices — not budgets, remaining and delivery, which are the projects team's. Same header and footer.
 */
final class FundingFinanceStatementTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(MetricDefinitionSeeder::class);
        $this->bootFunding();
    }

    private function month(): string
    {
        return Carbon::parse($this->day(1))->format('Y-m');
    }

    /** Two clients: Palm (Meta 100$, Snapchat 20$) and Dates (TikTok 10$) — an ad account feeds one budget only. */
    private function spend(): void
    {
        $palm = $this->newProject('Palm store', 'Palm');
        $this->limitSpend($palm, 1, 100.00, 'USD', 'USD', 'meta');
        $this->limitSpend($palm, 1, 20.00, 'USD', 'USD', 'snapchat');
        $this->addBudget($palm, 1_000, 1);
        $dates = $this->newProject('Dates store', 'Dates');
        $this->limitSpend($dates, 1, 10.00, 'USD', 'USD', 'tiktok');
        $this->addBudget($dates, 500, 1);
    }

    private function sheet(string $bytes, string $title): Worksheet
    {
        $path = tempnam(sys_get_temp_dir(), 'fin').'.xlsx';
        file_put_contents($path, $bytes);
        $sheet = IOFactory::load($path)->getSheetByName($title);
        @unlink($path);
        $this->assertNotNull($sheet, "the workbook has «{$title}»");

        return $sheet;
    }

    /** @return array<string, int> the row of each value in column A */
    private function rowsOf(Worksheet $ws): array
    {
        $rows = [];
        foreach ($ws->getRowIterator() as $row) {
            $v = $ws->getCell('A'.$row->getRowIndex())->getValue();
            if (is_string($v) && $v !== '') {
                $rows[$v] = $row->getRowIndex();
            }
        }

        return $rows;
    }

    public function test_the_finance_workbook_is_spend_per_client_and_platform_with_the_invoices_to_match(): void
    {
        $this->spend();
        $res = $this->actingAs($this->finance, 'sanctum')->get('/api/v1/funding/export?format=xlsx&audience=finance&month='.$this->month());
        $res->assertOk();
        $this->assertStringContainsString('financial-statement-', (string) $res->headers->get('Content-Disposition'));
        // EXPORT-FILE-NAME-001 — «اسم الملف - الفترة» for every browser that reads the UTF-8 name.
        $this->assertStringContainsString("filename*=UTF-8''".rawurlencode('البيان المالي - '), (string) $res->headers->get('Content-Disposition'));

        $ws = $this->sheet((string) $res->getContent(), 'الإنفاق حسب العميل');
        $rows = $this->rowsOf($ws);
        $head = $rows['العميل'];
        // Only platforms that spent, in the product's order (Snapchat, TikTok, Meta); no budget or remaining column.
        $this->assertSame(['العميل', 'سناب شات', 'تيك توك', 'ميتا', 'الإجمالي', 'الحصة'], array_values(array_filter($ws->rangeToArray('A'.$head.':G'.$head)[0], static fn ($v) => $v !== null)));
        $this->assertSame(75.0, (float) $ws->getCell('B'.$rows['Palm'])->getValue());
        $this->assertNull($ws->getCell('C'.$rows['Palm'])->getValue(), 'a platform the client did not use is empty, not 0');
        $this->assertSame(375.0, (float) $ws->getCell('D'.$rows['Palm'])->getValue());
        $this->assertSame(450.0, (float) $ws->getCell('E'.$rows['Palm'])->getCalculatedValue());
        $this->assertSame(37.5, (float) $ws->getCell('E'.$rows['Dates'])->getCalculatedValue());
        $this->assertSame(487.5, (float) $ws->getCell('E'.$rows['الإجمالي'])->getCalculatedValue(), 'the totals add up in the sheet itself');
        $this->assertSame(37.5, (float) $ws->getCell('C'.$rows['الإجمالي'])->getCalculatedValue());
        $this->assertLessThan($rows['Dates'], $rows['Palm'], 'the largest spender first');

        $platforms = $this->sheet((string) $res->getContent(), 'ملخص المنصات');
        $p = $this->rowsOf($platforms);
        $this->assertSame(20.0, (float) $platforms->getCell('B'.$p['سناب شات'])->getValue(), 'the dollars the Snapchat invoice carries');
        $this->assertSame('USD', $platforms->getCell('C'.$p['سناب شات'])->getValue());
        $this->assertSame(75.0, (float) $platforms->getCell('E'.$p['سناب شات'])->getValue());

        $match = $this->sheet((string) $res->getContent(), 'مطابقة الفواتير');
        $this->assertSame(487.5, (float) $match->getCell('G'.$this->rowsOf($match)['الإجمالي'])->getValue());
    }

    public function test_the_finance_csv_is_the_matrix_and_the_projects_statement_is_unchanged_when_no_audience_is_named(): void
    {
        $this->spend();
        $csv = (string) $this->actingAs($this->finance, 'sanctum')->get('/api/v1/funding/export?format=csv&audience=finance&month='.$this->month())->assertOk()->getContent();
        $this->assertStringContainsString('العميل,"سناب شات","تيك توك",ميتا,الإجمالي', str_replace("\u{FEFF}", '', $csv));
        $this->assertMatchesRegularExpression('/Palm,75(\.0+)?,0(\.0+)?,375(\.0+)?,450(\.0+)?/', $csv);
        $this->assertMatchesRegularExpression('/الإجمالي,75(\.0+)?,37\.5,375(\.0+)?,487\.5/', $csv);

        $projects = (string) $this->actingAs($this->finance, 'sanctum')->get('/api/v1/funding/export?format=csv&month='.$this->month())->assertOk()->getContent();
        $this->assertStringContainsString('المتبقي آخر الشهر', $projects, 'the projects statement keeps its budget columns');
    }

    public function test_the_finance_pdf_page_is_one_grid_with_the_statement_header_and_the_notes(): void
    {
        $data = [
            'clients' => [
                ['name' => 'Palm', 'platforms' => ['snapchat' => 75.0, 'meta' => 375.0], 'total' => 450.0, 'share' => 450 / 487.5],
                ['name' => 'Dates', 'platforms' => ['snapchat' => 37.5], 'total' => 37.5, 'share' => 37.5 / 487.5],
            ],
            'platforms' => ['snapchat', 'meta'], 'columns' => ['snapchat' => 112.5, 'meta' => 375.0], 'total' => 487.5, 'account_count' => 3,
            'accounts' => [
                ['provider' => 'snapchat', 'sar' => 112.5, 'own' => ['USD' => 30.0], 'rows' => [
                    ['account' => 'palm-snap', 'client' => 'Palm', 'own' => 20.0, 'currency' => 'USD', 'sar' => 75.0, 'rate' => 3.75],
                    ['account' => 'dates-snap', 'client' => 'Dates', 'own' => 10.0, 'currency' => 'USD', 'sar' => 37.5, 'rate' => 3.75],
                ]],
                ['provider' => 'meta', 'sar' => 375.0, 'own' => ['USD' => 100.0], 'rows' => [
                    ['account' => 'palm-meta', 'client' => 'Palm', 'own' => 100.0, 'currency' => 'USD', 'sar' => 375.0, 'rate' => 3.75],
                ]],
            ],
        ];
        $html = app(FundingPdf::class)->financeHtml($data, '2026-12-01', 'ar', [
            'agency' => ['name' => 'SMARTCODE', 'logo' => null], 'period' => '1 نوفمبر – 30 نوفمبر 2026', 'generated_at' => '2026-12-01 14:00', 'generated_by' => 'Finance User',
        ]);
        $doc = new DOMDocument;
        libxml_use_internal_errors(true);
        $doc->loadHTML('<?xml encoding="utf-8"?>'.$html);
        libxml_clear_errors();
        $x = new DOMXPath($doc);

        $this->assertSame('البيان المالي', trim($x->query('//title')->item(0)->textContent));
        $this->assertSame(1, $x->query('//*[@data-block="statement-identity"]')->length, 'the same header as the projects statement');
        $this->assertStringContainsString('SMARTCODE', (string) $x->query('//*[@data-block="statement-identity"]')->item(0)->textContent);

        $grid = $x->query('//table[@data-grid="finance-matrix"]')->item(0);
        $this->assertNotNull($grid);
        $cols = $x->query('./colgroup/col', $grid);
        $widths = 0;
        foreach ($cols as $c) {
            preg_match('/width:(\d+)%/', (string) $c->getAttribute('style'), $m);
            $widths += (int) $m[1];
        }
        $this->assertSame(100, $widths, 'the widths add up to the table');
        $this->assertSame($cols->length, $x->query('./thead/tr/th', $grid)->length);
        foreach ($x->query('./tbody/tr | ./tfoot/tr', $grid) as $tr) {
            $this->assertSame($cols->length, $x->query('./td', $tr)->length, 'every row on the same grid');
        }
        $text = (string) $grid->textContent;
        $this->assertStringContainsString('سناب شات', $text);
        $this->assertStringContainsString('487.50', $text);
        $this->assertStringNotContainsString('المتبقي', $text, 'no budget figure in the accountant\'s table');

        $recon = (string) $x->query('//table[@data-grid="finance-reconciliation"]')->item(0)->textContent;
        $this->assertStringContainsString('palm-meta', $recon);
        $this->assertStringContainsString('100.00', $recon);
        $this->assertSame(1, $x->query('//*[@data-block="financial-notes"]')->length);
        $this->assertStringContainsString('فواتير المنصات', (string) $x->query('//*[@data-block="financial-notes"]')->item(0)->textContent);
    }

    public function test_the_projects_statement_names_a_budget_used_up_inside_its_tolerance_and_says_whether_campaigns_run(): void
    {
        $row = [
            'client' => 'Experts', 'project' => 'Experts Live', 'project_id' => 'p-1', 'payment_method' => 'prepaid', 'payment_mode' => 'direct',
            'approved' => 5_815.21, 'spent' => 5_815.22, 'remaining' => -0.01, 'ceiling' => null, 'to_invoice' => null, 'this_month' => null, 'used_ratio' => 1.0,
            'status' => 'margin', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'planned' => false, 'plan' => null,
            'by_platform' => [], 'invoice_months' => [], 'running' => true, 'days_left' => 12,
        ];
        $html = app(FundingPdf::class)->html([$row], [], '2026-12-01', 'ar', ['live' => true, 'agency' => ['name' => 'A', 'logo' => null]]);
        $this->assertStringContainsString('ضمن الهامش', $html, 'never the raw key «margin»');
        $this->assertStringNotContainsString('>margin<', $html);
        $this->assertStringContainsString('شغّالة', $html);
    }
}
