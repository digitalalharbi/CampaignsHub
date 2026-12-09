<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Reports\Services\ReportExporter;
use PHPUnit\Framework\TestCase;

/**
 * REPORT-STATEMENT-PDF-001 follow-up — the browser spec that downloads a client PDF asserts the export row's template version.
 * #1621 raised `ReportExporter::TEMPLATE_VERSION` to '3' while the spec still read '2', and chromium shard 6 failed on every
 * pull request after it. This keeps the spec's literal and the constant one value.
 */
final class ReportPdfSpecVersionTest extends TestCase
{
    public function test_the_pdf_download_spec_expects_the_current_template_version(): void
    {
        $spec = (string) file_get_contents(dirname(__DIR__, 3).'/frontend/e2e/report-pdf-download.spec.ts');

        self::assertSame(1, preg_match("/template_version\\)\\.toBe\\('([^']+)'\\)/", $spec, $m), 'the spec asserts a template version');
        self::assertSame(ReportExporter::TEMPLATE_VERSION, $m[1]);
    }
}
