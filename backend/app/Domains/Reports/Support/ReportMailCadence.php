<?php

declare(strict_types=1);

namespace App\Domains\Reports\Support;

use App\Domains\Notifications\Support\DigestSchedule;
use Illuminate\Support\Carbon;

/**
 * REPORT-MAIL-SCHEDULE-001 — the rhythms of a report's summary, measured as every summary is (OWNER_NOTIFICATIONS_RULES §2):
 * daily = yesterday, whole; weekly = the seven complete days that ended yesterday; monthly = the last complete calendar month.
 * Sent at 08:00 Riyadh: a weekly one on the weekday chosen, a monthly one on the 1st. Never a day still running.
 */
final class ReportMailCadence
{
    public const TIMEZONE = 'Asia/Riyadh';

    public const SEND_HOUR = 8;

    /**
     * The days a run at `$now` speaks for, as calendar dates on Riyadh's clock.
     *
     * @return array{0: Carbon, 1: Carbon}
     */
    public static function window(string $cadence, Carbon $now): array
    {
        $yesterday = Carbon::parse($now->copy()->setTimezone(self::TIMEZONE)->toDateString())->subDay();

        return match ($cadence) {
            'monthly' => (static function () use ($yesterday): array {
                $m = DigestSchedule::previousMonth($yesterday->copy()->addDay());

                return [$m['from']->copy()->startOfDay(), $m['to']->copy()->endOfDay()];
            })(),
            'weekly' => [$yesterday->copy()->subDays(6)->startOfDay(), $yesterday->copy()->endOfDay()],
            default => [$yesterday->copy()->startOfDay(), $yesterday->copy()->endOfDay()],
        };
    }

    /** The next 08:00 Riyadh, strictly after `$after`, on the rhythm's day. Returned in UTC for the database. */
    public static function next(string $cadence, ?int $weekday, Carbon $after): Carbon
    {
        $local = $after->copy()->setTimezone(self::TIMEZONE);
        $at = $local->copy()->setTime(self::SEND_HOUR, 0);

        if ($cadence === 'monthly') {
            $at = $at->startOfMonth()->setTime(self::SEND_HOUR, 0);
            if ($at->lessThanOrEqualTo($local)) {
                $at = $at->addMonthNoOverflow()->startOfMonth()->setTime(self::SEND_HOUR, 0);
            }

            return $at->setTimezone('UTC');
        }

        if ($at->lessThanOrEqualTo($local)) {
            $at = $at->addDay();
        }
        if ($cadence === 'weekly') {
            $day = max(0, min(6, $weekday ?? 0));
            while ($at->dayOfWeek !== $day) {
                $at = $at->addDay();
            }
        }

        return $at->setTimezone('UTC');
    }

    /** The period word a subject and the dialog use: «أمس» / «الأسبوع الماضي» / «الشهر الماضي». */
    public static function word(string $cadence, bool $ar): string
    {
        return DigestSchedule::periodWord($cadence, $ar);
    }
}
