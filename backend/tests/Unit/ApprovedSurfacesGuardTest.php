<?php

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * ADDITIVE-GUARD-001 — Owner 2026-12-12: the approved email templates and client report views are added to, never changed
 * (CLAUDE.md, «Additive only»). Each file's fingerprint is recorded; a changed or missing file fails here, before merge.
 *
 * New files are not listed and pass: adding is allowed. A change the Owner approved is recorded by running
 * `APPROVED_SURFACES_UPDATE=1 php artisan test --filter ApprovedSurfacesGuardTest` and committing the manifest, with the
 * approval quoted in the pull request. It reads frontend/ too, so CI's guard job runs it on frontend-only changes.
 */
class ApprovedSurfacesGuardTest extends TestCase
{
    private const MANIFEST = __DIR__.'/fixtures/approved-surfaces.json';

    private const SURFACES = [
        'backend/resources/views/mail',
        'backend/resources/views/reports',
        'backend/app/Domains/Notifications/Mail',
        // What computes and serves a client's report: its figures, formulas, sources and link behaviour.
        'backend/app/Domains/Reports',
        'frontend/src/features/reports/live',
        'frontend/src/features/reports/FormatComparisonInteractive.tsx',
        'frontend/src/features/reports/InteractiveReport.tsx',
        'frontend/src/features/reports/LiveSharedReport.tsx',
        'frontend/src/features/reports/PrintDocument.tsx',
        'frontend/src/features/reports/PrintPlatformDrilldowns.tsx',
        'frontend/src/features/reports/PrintReport.tsx',
        'frontend/src/features/reports/PublicReport.tsx',
        'frontend/src/features/reports/SharedAttributionSection.tsx',
        'frontend/src/features/reports/SharedCreativeSection.tsx',
        'frontend/src/features/reports/printCover.tsx',
    ];

    public function test_the_approved_email_and_report_files_are_unchanged(): void
    {
        $now = $this->fingerprints();
        $this->assertNotEmpty($now, 'no approved surface was found - the paths moved');

        if (getenv('APPROVED_SURFACES_UPDATE') === '1') {
            file_put_contents(self::MANIFEST, json_encode($now, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
        }

        $approved = json_decode((string) file_get_contents(self::MANIFEST), true, 512, JSON_THROW_ON_ERROR);
        $changed = [];
        foreach ($approved as $path => $hash) {
            if (($now[$path] ?? null) !== $hash) {
                $changed[] = $path.(isset($now[$path]) ? ' (changed)' : ' (missing)');
            }
        }

        $this->assertSame([], $changed, "Approved email or report files changed. The rule is additive only: restore them, or record the Owner's approval (see this test's note).");
    }

    /** @return array<string, string> */
    private function fingerprints(): array
    {
        $root = dirname(__DIR__, 3);
        $out = [];
        foreach (self::SURFACES as $surface) {
            $path = $root.'/'.$surface;
            $files = is_dir($path)
                ? new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($path, \FilesystemIterator::SKIP_DOTS))
                : (is_file($path) ? [new \SplFileInfo($path)] : []);
            foreach ($files as $file) {
                $name = substr($file->getPathname(), strlen($root) + 1);
                if (str_contains($name, '.test.')) {
                    continue;
                }
                $out[$name] = hash('sha256', str_replace("\r\n", "\n", (string) file_get_contents($file->getPathname())));
            }
        }
        ksort($out);

        return $out;
    }
}
