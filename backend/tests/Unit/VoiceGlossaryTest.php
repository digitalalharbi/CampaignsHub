<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Finder\Finder;

/**
 * VOICE-UNIFY-002 — the retired words never reach a user through the backend either: emails, PDF and report views,
 * notification texts, API messages and config copy. The list is the one in `frontend/src/lib/voice/glossary.json`, the
 * same file the frontend guard reads, so a word retired once is retired everywhere.
 *
 * Comments may name a retired word to explain why it is gone, so they are stripped first.
 */
final class VoiceGlossaryTest extends TestCase
{
    /**
     * Files whose Arabic is INPUT, not output: the external-reply classifier matches what clients write («يرجى الرد»).
     *
     * @var list<string>
     */
    private const INPUT_MATCHERS = [
        'app/Domains/Notifications/External/Recipients/ExternalSettings.php',
        // The assistant's own instructions name a retired word to forbid it («never العتبة»); the model reads it, users never do.
        'app/Domains/Agents/Support/AgentRoles.php',
    ];

    /** @return array<string, mixed> */
    private static function glossary(): array
    {
        $path = dirname(__DIR__, 3).'/frontend/src/lib/voice/glossary.json';
        self::assertFileExists($path, 'The shared glossary moved; point this test at it.');

        return json_decode((string) file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
    }

    /** @return array<string, string> relative path => code without comments */
    private static function sources(): array
    {
        static $sources = null;
        if ($sources !== null) {
            return $sources;
        }
        $root = dirname(__DIR__, 2);
        $finder = (new Finder)->files()->in([$root.'/app', $root.'/lang/ar', $root.'/resources/views', $root.'/config'])->name(['*.php']);
        $sources = [];
        foreach ($finder as $file) {
            $relative = substr($file->getPathname(), strlen($root) + 1);
            if (in_array($relative, self::INPUT_MATCHERS, true)) {
                continue;
            }
            $code = (string) preg_replace(['~\{\{--.*?--\}\}~s', '~/\*.*?\*/~s', '~(^|\s)(//|#)[^\n]*~'], ['', '', '$1'], $file->getContents());
            $sources[$relative] = $code;
        }

        return $sources;
    }

    /** @return array<string, array{string}> */
    public static function retired(): array
    {
        $out = [];
        foreach (self::glossary()['retired'] as $word) {
            $out[$word] = [$word];
        }

        return $out;
    }

    #[DataProvider('retired')]
    public function test_a_retired_word_reaches_no_backend_text(string $word): void
    {
        $offenders = array_keys(array_filter(self::sources(), static fn (string $code): bool => str_contains($code, $word)));

        $this->assertSame([], $offenders, "«{$word}» is retired (glossary.json) but still appears in backend text.");
    }

    public function test_the_glossary_names_the_owner_examples(): void
    {
        $g = self::glossary();

        $this->assertSame('معدل العائد', $g['approved']['roas']);
        $this->assertSame('المحتويات', $g['approved']['contents']);
        $this->assertSame('مساعدك', $g['approved']['assistant']);
        $this->assertSame('تم إطلاق الحملة', $g['messages']['campaign_launched']);
        $this->assertContains('المشتريات', $g['retired']);
    }
}
