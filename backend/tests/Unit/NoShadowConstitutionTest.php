<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * NO-SHADOW-001 — Owner 2026-12-01, permanent: no shadow anywhere in the product, on screen or in a PDF.
 *
 * Headless Chromium printed every soft shadow as a grey halo around the report's cover, logos and file details, and in
 * the dark and light themes nested marks read as a shadow. Depth is drawn with a border. This guard holds the three
 * places a shadow could come back from: the shadow tokens, the root rule that neutralises every Tailwind shadow
 * utility, and any literal shadow written in a stylesheet, a component or a server-rendered view.
 */
final class NoShadowConstitutionTest extends TestCase
{
    private function root(): string
    {
        return dirname(__DIR__, 3);
    }

    public function test_every_shadow_token_is_none_in_both_themes(): void
    {
        $tokens = (string) file_get_contents($this->root().'/frontend/src/styles/tokens.css');

        preg_match_all('/--shadow-(small|medium|large):\s*([^;]+);/', $tokens, $m, PREG_SET_ORDER);
        $this->assertNotEmpty($m, 'the shadow tokens moved — this guard is watching nothing');

        foreach ($m as [$line, $name, $value]) {
            $this->assertSame('none', trim($value), "--shadow-{$name} must be none (NO-SHADOW-001): {$line}");
        }
    }

    public function test_the_design_token_copies_carry_no_shadow(): void
    {
        // The email and UI token copies are extracted from tokens.css; a shadow there would come back in every mail.
        foreach (['/frontend/src/lib/designTokens/tokens.json', '/backend/resources/design-tokens/tokens.json'] as $file) {
            $tokens = (string) file_get_contents($this->root().$file);
            preg_match_all('/"shadow-[a-z]+":\s*"([^"]*)"/', $tokens, $m);
            foreach ($m[1] as $value) {
                $this->assertSame('none', $value, "{$file}: shadow tokens must be none (NO-SHADOW-001)");
            }
        }
    }

    public function test_the_root_rule_neutralises_every_shadow_utility(): void
    {
        $css = (string) file_get_contents($this->root().'/frontend/src/index.css');

        $this->assertStringContainsString('--tw-shadow: 0 0 #0000 !important;', $css);
        $this->assertStringContainsString('--tw-inset-shadow: 0 0 #0000 !important;', $css);
        $this->assertStringContainsString('--tw-drop-shadow: initial !important;', $css);
    }

    public function test_no_literal_shadow_is_written_anywhere(): void
    {
        $offenders = [];
        $dirs = [$this->root().'/frontend/src', $this->root().'/backend/resources/views'];

        foreach ($dirs as $dir) {
            $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
            foreach ($it as $file) {
                $path = $file->getPathname();
                if (! preg_match('/\.(css|tsx|ts|php)$/', $path) || preg_match('/\.test\.tsx?$/', $path)) {
                    continue;
                }
                foreach (file($path) ?: [] as $n => $line) {
                    // A drawn shadow: an offset with a blur and a colour. Focus rings (`0 0 0 3px …`, `inset 0 0 0 …`) are outlines, not shadows.
                    $shadow = preg_match('/(box-shadow|boxShadow)\s*[:=]\s*[\'"]?\s*(?!none|var\(|inset\s+0\s+0\s+0|0\s+0\s+0\s|inset\s+0\s+-1px\s+0)[^;\'"]*\d+px\s+\d+px/', $line) === 1
                        || preg_match('/filter:\s*drop-shadow|text-shadow:(?!\s*none)/', $line) === 1;
                    if ($shadow) {
                        $offenders[] = str_replace($this->root().'/', '', $path).':'.($n + 1).'  '.trim($line);
                    }
                }
            }
        }

        $this->assertSame([], $offenders, "NO-SHADOW-001: no shadow anywhere in the product. Draw depth with a border.\n".implode("\n", $offenders));
    }
}
