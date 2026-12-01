<?php

declare(strict_types=1);

namespace App\Support;

use App\Domains\Funding\Support\FundingDisclaimer;

/**
 * APPROVED-NOTES-001 — the ONE reader of the Owner's permanent notes (config/disclaimers.php `sections`), so the wording under
 * every figure that carries money is the same sentence everywhere and is never retyped. docs/rules/approved-notes.md lists where
 * each one goes.
 */
final class ApprovedNotes
{
    /**
     * The three closing lines, with the sources the message actually carries.
     *
     * @param  list<string>  $sources  platform display names, already in the reader's language
     * @return list<string>
     */
    public static function figures(string $lang, array $sources = [], ?string $what = null): array
    {
        $ar = $lang !== 'en';
        $key = $ar ? 'ar' : 'en';
        $sources = array_values(array_unique(array_filter($sources, static fn ($s): bool => is_string($s) && $s !== '')));
        // A Latin name inside Arabic text («ChatGPT») is followed by a right-to-left mark, so the bracket after it closes on the
        // Arabic side instead of jumping to the other end of the line.
        $shown = $ar ? array_map(static fn (string $n): string => preg_match('/[A-Za-z0-9]$/', $n) === 1 ? $n."\u{200F}" : $n, $sources) : $sources;
        $tail = $sources === [] ? '' : ($ar ? ' (المصادر: '.implode('، ', $shown).')' : ' (sources: '.implode(', ', $shown).')');
        $what ??= $ar ? 'هذه الرسالة' : 'this message';
        $lines = (array) config('disclaimers.sections.figures_notes.'.$key, []);

        return array_map(static fn (string $l): string => str_replace(['{what}', '{sources}'], [$what, $tail], $l), array_values($lines));
    }

    public static function moneyUnit(string $lang): string
    {
        return (string) config('disclaimers.sections.money_unit.'.($lang === 'en' ? 'en' : 'ar'));
    }

    public static function notAccounting(string $lang): string
    {
        return FundingDisclaimer::text($lang === 'en' ? 'en' : 'ar');
    }

    public static function operational(string $lang): string
    {
        return (string) config('disclaimers.sections.operational.'.($lang === 'en' ? 'en' : 'ar'));
    }
}
