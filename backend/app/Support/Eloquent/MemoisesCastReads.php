<?php

declare(strict_types=1);

namespace App\Support\Eloquent;

use Illuminate\Support\Carbon;

/**
 * REPORT-BUILD-CAST-MEMO-001 (Owner 2026-12-24 10:24, «تحقق من سرعة التقرير ثقيل بالتحميل») — a stored date or amount is parsed once,
 * not once per read.
 *
 * Eloquent turns a date column into a Carbon and a `decimal:N` column into a string on every read, and keeps neither. A live
 * report's store parts read each order's `placed_at`, `cancelled_at`, `total` and `refunded_total` in every part (the order sources,
 * the trail's previous window, the trend, the week heat map, the customers), and the trail reads them again on a replica of each
 * order. On the Karam Alnakhil link that was most of a 20 s first build: in a local build over 10,000 orders, `asDateTime` alone was
 * 22% of the time and the decimal casts most of another 8%.
 *
 * This keeps each parsed value per raw string, per model class, for the process:
 *
 *   - a date is handed back as a CLONE of the parsed instance, so every read still gets its own object, exactly as before — a caller
 *     that moves or re-zones the date it was given (`->setTimezone()`, `->startOfDay()` on a mutable Carbon) changes its own copy only;
 *   - an amount is the same string Eloquent would have produced (`BigDecimal::of($value)->toScale(N, HALF_UP)`), keyed by its raw
 *     value and its scale.
 *
 * The key also names the date format and the process timezone, so a value is never read back under another. A raw value that is
 * not a string (a Carbon, a DateTime, a timestamp) goes straight to Eloquent. The memo is bounded (it starts over when full), so a
 * queue worker that lives for days holds at most a few megabytes. Nothing written changes: writes go through Eloquent as before.
 */
trait MemoisesCastReads
{
    /** @var array<string, Carbon> */
    private static array $castDateReads = [];

    /** @var array<string, string> */
    private static array $castDecimalReads = [];

    /**
     * @param  mixed  $value
     * @return Carbon
     */
    protected function asDateTime($value)
    {
        if (! is_string($value) || $value === '') {
            return parent::asDateTime($value);
        }

        $key = $this->getDateFormat().'|'.date_default_timezone_get().'|'.$value;
        $read = self::$castDateReads[$key] ?? null;
        if ($read === null) {
            if (count(self::$castDateReads) >= self::castReadsBound()) {
                self::$castDateReads = [];
            }
            $read = self::$castDateReads[$key] = parent::asDateTime($value);
        }

        return clone $read;
    }

    /**
     * @param  mixed  $value
     * @param  int  $decimals
     * @return string
     */
    protected function asDecimal($value, $decimals)
    {
        if (! is_string($value) && ! is_int($value)) {
            return parent::asDecimal($value, $decimals);
        }

        $key = $decimals.'|'.$value;
        $read = self::$castDecimalReads[$key] ?? null;
        if ($read === null) {
            if (count(self::$castDecimalReads) >= self::castReadsBound()) {
                self::$castDecimalReads = [];
            }
            $read = self::$castDecimalReads[$key] = parent::asDecimal($value, $decimals);
        }

        return $read;
    }

    private static function castReadsBound(): int
    {
        return 20_000;
    }
}
