<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Services\ReportStatementPdf;
use Tests\TestCase;

/**
 * REPORT-STATEMENT-PDF-001 — the report's PDF is drawn as «البيان المالي»: identity, figure tiles, then plain tables built from the
 * same document the CSV and the workbook carry. A figure nobody reported is «—», a sum needs every row's figure, a section that is
 * not in the document is not drawn.
 */
final class ReportStatementPdfTest extends TestCase
{
    private function html(array $data, array $config = []): string
    {
        $report = new Report(['name' => 'تقرير الأداء الشهري', 'currency' => 'USD', 'config' => $config]);

        return app(ReportStatementPdf::class)->html($report, $data);
    }

    private function data(): array
    {
        return [
            'period' => ['from' => '2026-11-01', 'to' => '2026-11-27'],
            'currency' => 'USD',
            'objective' => 'sales',
            'kpis' => ['spend' => 12091.0, 'impressions' => 5140000.0, 'clicks' => 60100.0, 'orders' => 1530.0, 'revenue' => 98479.0, 'roas' => 8.15],
            'platforms' => [
                ['provider' => 'snapchat', 'spend' => 4280.0, 'revenue' => 47700.0, 'conversions' => 730.0, 'roas' => 11.14, 'spend_share' => 35.4],
                ['provider' => 'tiktok', 'spend' => 2910.0, 'revenue' => 24400.0, 'conversions' => 365.0, 'roas' => 8.38, 'spend_share' => 24.1],
            ],
            'campaigns' => [['campaign_name' => 'حملة المبيعات', 'provider' => 'meta', 'spend' => 100.0, 'revenue' => 500.0, 'conversions' => 5.0, 'roas' => 5.0]],
            'creatives' => [['name' => 'UGC 1', 'provider' => 'snapchat', 'metrics' => ['spend' => 50.0, 'clicks' => 10, 'impressions' => 1000, 'conversions' => 2]]],
            'timeseries' => [['date' => '2026-11-01', 'impressions' => 100, 'clicks' => 5, 'spend' => 10.0], ['date' => '2026-11-02', 'impressions' => 200, 'clicks' => 6, 'spend' => 20.0]],
        ];
    }

    public function test_it_draws_the_identity_the_tiles_and_one_grid_per_section(): void
    {
        $html = $this->html($this->data());

        $this->assertStringContainsString('data-block="report-identity"', $html);
        $this->assertStringContainsString('data-block="figures"', $html);
        foreach (['platforms', 'campaigns', 'content', 'daily'] as $grid) {
            $this->assertStringContainsString('data-grid="'.$grid.'"', $html);
        }
        $this->assertStringContainsString('تقرير الأداء الشهري', $html);
        $this->assertStringContainsString('dir="rtl"', $html);
    }

    public function test_the_platforms_end_in_a_total_row_only_where_every_platform_reported_the_figure(): void
    {
        $data = $this->data();
        $data['platforms'][1]['revenue'] = null;
        $html = $this->html($data);

        // Spend is summed (4280 + 2910); revenue is not — one platform never reported it.
        $this->assertStringContainsString('7,190.00', $html);
        $this->assertStringNotContainsString('72,100.00', $html);
    }

    public function test_a_section_the_document_does_not_carry_is_not_drawn(): void
    {
        $data = $this->data();
        unset($data['campaigns'], $data['creatives'], $data['timeseries']);
        $html = $this->html($data);

        foreach (['campaigns', 'content', 'daily'] as $grid) {
            $this->assertStringNotContainsString('data-grid="'.$grid.'"', $html);
        }
        $this->assertStringContainsString('data-grid="platforms"', $html);
    }

    public function test_an_unreported_figure_is_a_dash_never_zero(): void
    {
        $data = $this->data();
        $data['platforms'][0]['roas'] = null;
        $html = $this->html($data);

        $this->assertStringContainsString('—', $html);
        $this->assertStringNotContainsString('×0.00', $html);
    }
}
