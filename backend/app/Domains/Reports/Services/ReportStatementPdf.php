<?php

declare(strict_types=1);

namespace App\Domains\Reports\Services;

use App\Domains\Funding\Services\FundingExport;
use App\Domains\Funding\Support\FundingMoney;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Support\ReportIdentity;
use App\Support\ApprovedNotes;
use App\Support\PeriodLabel;
use Illuminate\Support\HtmlString;
use Illuminate\Support\Facades\View;
use Illuminate\Support\Str;
use RuntimeException;
use Symfony\Component\Process\Process;

/**
 * REPORT-STATEMENT-PDF-001 — Owner 2026-12-09: the report's PDF in the shape of «البيان المالي» — green band, identity boxes, figure
 * tiles and plain tables (summary and platforms, campaigns, content, the daily measure) — instead of the creative slides.
 *
 * Built from the SAME document the CSV and the workbook are built from (`ReportExporter::exportData`), so the file cannot say what the
 * other formats do not: a section the report or the link left out is not here, and a figure nobody reported is «—», never zero.
 * Rendered the way the budgets statement is: Blade → headless Chromium → the Arabic text-layer repair.
 */
final class ReportStatementPdf
{
    /** Ads listed in the content table; the rest are counted, not printed (the full list is in the workbook). */
    private const CONTENT_LIMIT = 15;

    private const TILE_ORDER = ['spend', 'impressions', 'clicks', 'orders', 'conversions', 'revenue', 'roas', 'results'];

    private const LABELS_AR = [
        'spend' => 'الإنفاق', 'impressions' => 'الظهور', 'clicks' => 'النقرات', 'orders' => 'الطلبات', 'conversions' => 'التحويلات',
        'revenue' => 'الإيرادات', 'roas' => 'العائد', 'results' => 'النتائج', 'cost_per_result' => 'تكلفة النتيجة', 'ctr' => 'معدل النقر',
        'cpc' => 'تكلفة النقرة', 'cpm' => 'تكلفة الألف ظهور', 'cpa' => 'تكلفة التحويل', 'aov' => 'متوسط الطلب', 'reach' => 'الوصول',
        'frequency' => 'التكرار', 'add_to_cart' => 'الإضافة للسلة', 'leads' => 'العملاء المحتملون', 'cpl' => 'تكلفة العميل المحتمل',
    ];

    private const LABELS_EN = [
        'spend' => 'Spend', 'impressions' => 'Impressions', 'clicks' => 'Clicks', 'orders' => 'Orders', 'conversions' => 'Conversions',
        'revenue' => 'Revenue', 'roas' => 'ROAS', 'results' => 'Results', 'cost_per_result' => 'Cost per result', 'ctr' => 'CTR',
        'cpc' => 'CPC', 'cpm' => 'CPM', 'cpa' => 'CPA', 'aov' => 'Average order', 'reach' => 'Reach',
        'frequency' => 'Frequency', 'add_to_cart' => 'Add to cart', 'leads' => 'Leads', 'cpl' => 'Cost per lead',
    ];

    private const MONEY_KEYS = ['spend', 'revenue', 'cost_per_result', 'cpc', 'cpm', 'cpa', 'aov', 'cpl'];

    public function __construct(private readonly ChromiumPdfRenderer $chromium) {}

    public function available(): bool
    {
        return (bool) config('reports.chromium.enabled', false);
    }

    /**
     * @param  array<string, mixed>  $data  `ReportExporter::exportData()`
     */
    public function html(Report $report, array $data): string
    {
        $lang = $report->reportLocale() === 'en' ? 'en' : 'ar';
        $ar = $lang === 'ar';
        $currency = strtoupper((string) ($data['currency'] ?? $report->currency ?? 'USD'));
        $from = is_string($data['period']['from'] ?? null) ? $data['period']['from'] : $report->period_start?->toDateString();
        $to = is_string($data['period']['to'] ?? null) ? $data['period']['to'] : $report->period_end?->toDateString();

        $platforms = [];
        foreach (array_values(array_filter((array) ($data['platforms'] ?? []), 'is_array')) as $p) {
            $provider = (string) ($p['provider'] ?? '');
            $platforms[] = [
                'name' => $provider === '' ? '—' : FundingExport::platformLabel($provider, $ar),
                'spend' => $p['spend'] ?? null,
                'revenue' => $p['revenue'] ?? null,
                'conversions' => $p['conversions'] ?? null,
                'roas' => $p['roas'] ?? null,
                'share' => $p['spend_share'] ?? null,
            ];
        }

        $kpis = ReportExporter::kpiRows($data);
        $labels = $ar ? self::LABELS_AR : self::LABELS_EN;
        $tiles = [];
        $tileKeys = [];
        foreach (self::TILE_ORDER as $key) {
            if (count($tiles) >= 4) {
                break;
            }
            if (isset($kpis[$key]) && is_numeric($kpis[$key])) {
                $tiles[] = ['label' => $labels[$key] ?? $key, 'html' => $this->tile($key, (float) $kpis[$key], $currency)];
                $tileKeys[] = $key;
            }
        }
        $indicators = [];
        foreach ($kpis as $key => $value) {
            if (! is_numeric($value) || in_array($key, $tileKeys, true)) {
                continue;
            }
            $indicators[] = ['key' => (string) $key, 'label' => $labels[$key] ?? Str::headline((string) $key), 'value' => $this->plain((string) $key, (float) $value, $currency)];
        }

        $campaigns = [];
        foreach (array_values(array_filter((array) ($data['campaigns'] ?? []), 'is_array')) as $c) {
            $campaigns[] = [
                'name' => (string) ($c['campaign_name'] ?? '—'),
                'platform' => ($c['provider'] ?? '') === '' ? '—' : FundingExport::platformLabel((string) $c['provider'], $ar),
                'spend' => $c['spend'] ?? null, 'revenue' => $c['revenue'] ?? null, 'conversions' => $c['conversions'] ?? null, 'roas' => $c['roas'] ?? null,
            ];
        }

        $creatives = array_values(array_filter((array) ($data['creatives'] ?? []), 'is_array'));
        usort($creatives, static fn (array $a, array $b): int => (float) ($b['metrics']['spend'] ?? 0) <=> (float) ($a['metrics']['spend'] ?? 0));
        $content = array_map(fn (array $c): array => [
            'name' => (string) ($c['name'] ?? '—'),
            'platform' => ($c['provider'] ?? '') === '' ? '—' : FundingExport::platformLabel((string) $c['provider'], $ar),
            'spend' => $c['metrics']['spend'] ?? null, 'clicks' => $c['metrics']['clicks'] ?? null,
            'impressions' => $c['metrics']['impressions'] ?? null, 'conversions' => $c['metrics']['conversions'] ?? null,
        ], array_slice($creatives, 0, self::CONTENT_LIMIT));

        $daily = array_values(array_map(static fn (array $t): array => [
            'date' => (string) ($t['date'] ?? ''), 'impressions' => $t['impressions'] ?? null, 'clicks' => $t['clicks'] ?? null, 'spend' => $t['spend'] ?? null,
        ], array_filter((array) ($data['timeseries'] ?? []), 'is_array')));

        $sources = array_values(array_unique(array_filter(array_map(
            static fn (array $p): string => (string) ($p['provider'] ?? ''), array_filter((array) ($data['platforms'] ?? []), 'is_array'),
        ))));
        $platformNames = array_map(static fn (string $p): string => FundingExport::platformLabel($p, $ar), $sources);

        $logoPath = resource_path('brand/lockup-'.($ar ? 'ar' : 'en').'-light.png');
        $logo = is_file($logoPath) ? 'data:image/png;base64,'.base64_encode((string) file_get_contents($logoPath)) : null;
        $title = $ar ? 'تقرير الأداء' : 'Performance report';

        return View::make('reports.statement', [
            'lang' => $lang,
            'dir' => $ar ? 'rtl' : 'ltr',
            'title' => $title,
            'subject' => ReportIdentity::title($report, $lang),
            'objective' => is_string($data['objective'] ?? null) ? $data['objective'] : '',
            'preparedBy' => $ar ? 'كامبينز هب' : 'CampaignsHub',
            'logo' => $logo,
            'periodLabel' => $from !== null && $to !== null ? PeriodLabel::range($from, $to, $lang) : '—',
            'currency' => $currency,
            'currencyMark' => FundingMoney::mark($currency),
            'generatedAt' => now('Asia/Riyadh')->format('Y-m-d H:i'),
            'platformNames' => $platformNames,
            'tiles' => $tiles,
            'platforms' => $platforms,
            'platformTotal' => $this->total($platforms, ['spend', 'revenue', 'conversions']),
            'indicators' => $indicators,
            'campaigns' => $campaigns,
            'content' => $content,
            'contentMore' => max(0, count($creatives) - self::CONTENT_LIMIT),
            'daily' => $daily,
            'dailyTotal' => $this->total($daily, ['impressions', 'clicks', 'spend']),
            'notes' => ApprovedNotes::figures($lang, $platformNames, $ar ? 'هذا التقرير' : 'this report'),
        ])->render();
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function render(Report $report, array $data): string
    {
        return $this->print($this->html($report, $data));
    }

    /**
     * A total row only where there are two or more rows and EVERY row reported the figure — a sum over a figure some rows never
     * reported would be a number nobody measured.
     *
     * @param  list<array<string, mixed>>  $rows
     * @param  list<string>  $keys
     * @return array<string, float>|null
     */
    private function total(array $rows, array $keys): ?array
    {
        if (count($rows) < 2) {
            return null;
        }
        $out = [];
        foreach ($keys as $key) {
            $values = array_column($rows, $key);
            $out[$key] = count($values) === count($rows) && array_filter($values, static fn ($v): bool => ! is_numeric($v)) === []
                ? round((float) array_sum($values), 2) : null;
        }

        return array_filter($out, static fn ($v): bool => $v !== null) === [] ? null : $out;
    }

    private function tile(string $key, float $value, string $currency): HtmlString
    {
        if (in_array($key, self::MONEY_KEYS, true)) {
            return new HtmlString('<bdi>'.e(FundingMoney::number($value)).'</bdi><span class="cur">'.e(FundingMoney::mark($currency)).'</span>');
        }

        return new HtmlString('<bdi>'.e($key === 'roas' ? '×'.number_format($value, 2) : $this->count($value)).'</bdi>');
    }

    private function plain(string $key, float $value, string $currency): string
    {
        if (in_array($key, self::MONEY_KEYS, true)) {
            return FundingMoney::number($value).' '.FundingMoney::mark($currency);
        }

        return $key === 'roas' ? '×'.number_format($value, 2) : $this->count($value);
    }

    private function count(float $value): string
    {
        return floor($value) === $value ? number_format($value, 0) : number_format($value, 2);
    }

    /** Blade HTML → headless Chromium (landscape A4) → the Arabic text-layer repair. */
    private function print(string $page): string
    {
        if (! $this->available()) {
            throw new RuntimeException('PDF rendering is not enabled on this deployment.');
        }

        $html = tempnam(sys_get_temp_dir(), 'chrep_').'.html';
        $out = tempnam(sys_get_temp_dir(), 'chrep_').'.pdf';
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
            throw new RuntimeException('Report statement PDF render failed: '.Str::limit($err, 400));
        }

        $this->chromium->normalizeArabicTextLayer($out);
        $bytes = (string) file_get_contents($out);
        @unlink($out);

        return $bytes;
    }
}
