<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Internal;

/**
 * BUDGET-ARCHIVE-NOTICE-001 — Owner 2026-12-08: stopping a budget is «إيقاف وأرشفة», not a removal, and the reason the person
 * wrote is part of the notice. The dialog offers three ready reasons the person may extend; this reads which one the text
 * starts from so the notice can speak in the right tone (a campaign that simply ended is calm news, a client who stopped is
 * a balance to refund, a budget added by mistake is a correction). Free text that matches none stays «other».
 */
final class BudgetArchiveReason
{
    public const ENDED = 'ended';

    public const CLIENT_STOPPED = 'client_stopped';

    public const MISTAKE = 'mistake';

    public const OTHER = 'other';

    /** The ready reasons exactly as the dialog writes them (frontend `features/funding/labels.ts` → delReasons), both languages. */
    private const PRESETS = [
        self::CLIENT_STOPPED => ['توقف العميل — المتبقي للاسترداد', 'Client stopped — balance to refund'],
        self::ENDED => ['انتهت الحملة', 'Campaign ended'],
        self::MISTAKE => ['أُضيفت بالخطأ', 'Added by mistake'],
    ];

    public static function kind(?string $raw): string
    {
        $text = self::norm((string) $raw);
        foreach (self::PRESETS as $kind => $phrases) {
            foreach ($phrases as $phrase) {
                if ($text !== '' && str_contains($text, self::norm($phrase))) {
                    return $kind;
                }
            }
            // The dialog's chip may be shortened by hand: «توقف العميل» alone still says the client stopped.
            if ($text !== '' && str_contains($text, self::norm(explode(' — ', $phrases[0])[0]))) {
                return $kind;
            }
        }

        return self::OTHER;
    }

    /** True when the person wrote nothing beyond the ready reason, so the note would only repeat the chip. */
    public static function isOnlyPreset(?string $raw): bool
    {
        $text = self::norm((string) $raw);
        foreach (self::PRESETS as $phrases) {
            foreach ($phrases as $phrase) {
                if ($text === self::norm($phrase)) {
                    return true;
                }
            }
        }

        return false;
    }

    /** The mail card's severity: a campaign that ended or a free-text reason is calm; a stopped client or a mistake needs a look. */
    public static function state(string $kind): string
    {
        return in_array($kind, [self::CLIENT_STOPPED, self::MISTAKE], true) ? 'watch' : 'ok';
    }

    /** Chip colours per kind: [background, ink]. Flat, no shadow. */
    public static function colors(string $kind): array
    {
        return match ($kind) {
            self::ENDED => ['#e8f5f1', '#0a6b57'],
            self::CLIENT_STOPPED => ['#fdf1dc', '#8a5a00'],
            self::MISTAKE => ['#e6ecf5', '#31507a'],
            default => ['#e6e2d6', '#5b6b68'],
        };
    }

    private static function norm(string $v): string
    {
        $v = mb_strtolower(trim($v));
        // Damma, kasra, fatha and the like are typing variants of the same reason.
        $v = (string) preg_replace('/[\x{064B}-\x{065F}]/u', '', $v);
        // أ إ آ are one letter to a person typing fast: «أضيفت» and «اضيفت» are the same reason.
        $v = str_replace(['أ', 'إ', 'آ'], 'ا', $v);

        return trim((string) preg_replace('/\s+/u', ' ', $v));
    }
}
