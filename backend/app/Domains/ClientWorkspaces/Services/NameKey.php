<?php

declare(strict_types=1);

namespace App\Domains\ClientWorkspaces\Services;

/**
 * CLIENT-NAME-ONE-001 — the one comparison of two client or project names.
 *
 * People type the same name in more than one way: «أفق» and «افق», «ماركت» with a trailing space, «1K» and «1k», a
 * name pasted with an invisible direction mark. Each of those used to read as a different name, so a second client of
 * the «same» name could be made beside the first. Two names are the same when their keys are equal; the key is never
 * stored or shown.
 */
final class NameKey
{
    private const LETTERS = [
        'أ' => 'ا', 'إ' => 'ا', 'آ' => 'ا', 'ٱ' => 'ا',
        'ة' => 'ه', 'ى' => 'ي',
        '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4', '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
        '۰' => '0', '۱' => '1', '۲' => '2', '۳' => '3', '۴' => '4', '۵' => '5', '۶' => '6', '۷' => '7', '۸' => '8', '۹' => '9',
    ];

    public static function of(?string $name): string
    {
        $s = (string) $name;
        // Invisible marks a paste carries (direction marks, joiners, the byte-order mark), the tatweel and the vowel marks.
        $s = (string) preg_replace('/[\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}\x{0640}\x{064B}-\x{065F}\x{0670}]/u', '', $s);
        $s = strtr($s, self::LETTERS);
        $s = mb_strtolower($s);
        $s = (string) preg_replace('/\s+/u', ' ', $s);

        return trim($s);
    }

    public static function same(?string $a, ?string $b): bool
    {
        $ka = self::of($a);

        return $ka !== '' && $ka === self::of($b);
    }
}
