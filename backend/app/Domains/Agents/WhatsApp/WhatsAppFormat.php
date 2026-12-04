<?php

declare(strict_types=1);

namespace App\Domains\Agents\WhatsApp;

/**
 * WHATSAPP-AGENT-001 — the assistant's answer, shaped for WhatsApp.
 *
 * The model is told to write for WhatsApp; this makes it true whatever it wrote:
 * - Markdown that WhatsApp would show as symbols becomes WhatsApp's own: `**bold**` → `*bold*`, a `#` heading → a bold line,
 *   a `[label](url)` → «label: url». A table never reaches the phone: its rows are dropped and replaced by the page's link.
 * - The answer is cut into at most `max` messages of about 1,000 characters on paragraph boundaries. What does not fit is not
 *   sent; the last message ends with the link to the full conversation in the product.
 */
final class WhatsAppFormat
{
    private const CHUNK = 1000;

    /** @return list<string> */
    public static function split(string $text, int $max, string $moreUrl): array
    {
        $text = self::clean($text);
        if ($text === '') {
            return [];
        }

        $hadTable = str_contains($text, "\u{0}TABLE\u{0}");
        $text = trim(str_replace("\u{0}TABLE\u{0}", '', $text));

        $paragraphs = array_values(array_filter(array_map('trim', preg_split('/\n{2,}/u', $text) ?: []), static fn (string $p): bool => $p !== ''));
        $chunks = [];
        $current = '';
        foreach ($paragraphs as $p) {
            foreach (self::pieces($p) as $piece) {
                if ($current !== '' && mb_strlen($current) + 2 + mb_strlen($piece) > self::CHUNK) {
                    $chunks[] = $current;
                    $current = $piece;
                } else {
                    $current = $current === '' ? $piece : $current."\n\n".$piece;
                }
            }
        }
        if ($current !== '') {
            $chunks[] = $current;
        }

        $cut = count($chunks) > $max;
        $chunks = array_slice($chunks, 0, max(1, $max));
        if ($cut || $hadTable) {
            $chunks[count($chunks) - 1] .= "\n\n".'التفاصيل كاملة: '.$moreUrl;
        }

        return $chunks;
    }

    /** Markdown → WhatsApp. A table becomes a marker the splitter turns into a link. */
    public static function clean(string $text): string
    {
        $lines = preg_split('/\R/u', trim($text)) ?: [];
        $out = [];
        $inTable = false;
        foreach ($lines as $line) {
            if (preg_match('/^\s*\|.*\|\s*$/u', $line) === 1) {
                if (! $inTable) {
                    $out[] = "\u{0}TABLE\u{0}";
                }
                $inTable = true;

                continue;
            }
            $inTable = false;
            if (preg_match('/^\s*```/u', $line) === 1) {
                continue;
            }
            if (preg_match('/^\s*#{1,6}\s+(.+)$/u', $line, $m) === 1) {
                $line = '*'.trim(str_replace('*', '', $m[1])).'*';
            }
            if (preg_match('/^\s*[-*_]{3,}\s*$/u', $line) === 1) {
                continue;
            }
            $line = (string) preg_replace('/\*\*(.+?)\*\*/u', '*$1*', $line);
            $line = (string) preg_replace('/__(.+?)__/u', '_$1_', $line);
            $line = (string) preg_replace('/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/u', '$1: $2', $line);
            $line = (string) preg_replace('/^\s*[*•]\s+/u', '- ', $line);
            $out[] = rtrim($line);
        }

        return trim((string) preg_replace('/\n{3,}/u', "\n\n", implode("\n", $out)));
    }

    /** @return list<string> a paragraph longer than one message, cut at line ends (or hard, as a last resort) */
    private static function pieces(string $paragraph): array
    {
        if (mb_strlen($paragraph) <= self::CHUNK) {
            return [$paragraph];
        }
        $out = [];
        $current = '';
        foreach (preg_split('/\n/u', $paragraph) ?: [] as $line) {
            while (mb_strlen($line) > self::CHUNK) {
                if ($current !== '') {
                    $out[] = $current;
                    $current = '';
                }
                $out[] = mb_substr($line, 0, self::CHUNK);
                $line = mb_substr($line, self::CHUNK);
            }
            if ($current !== '' && mb_strlen($current) + 1 + mb_strlen($line) > self::CHUNK) {
                $out[] = $current;
                $current = $line;
            } else {
                $current = $current === '' ? $line : $current."\n".$line;
            }
        }
        if ($current !== '') {
            $out[] = $current;
        }

        return $out;
    }
}
