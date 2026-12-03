<?php

declare(strict_types=1);

namespace App\Domains\Automation\Support;

use App\Domains\Funding\Support\FundingMoney;

/**
 * CONS-I-DRYRUN — the words of a rule reading: how a value is written and why a value is missing, in plain Arabic.
 *
 * A dry run used to print the technical key and a bare number («cpa@7d: 0.27»). It now names the indicator, writes the
 * money in the display currency with its mark, and gives «غير متوفرة» plus the exact cause for a figure nobody has.
 */
final class RuleReadings
{
    private const REASONS = [
        'no_daily_budget' => 'المنصة ما زوّدتنا بميزانية يومية لهذي الحملة',
        'no_spend_yesterday' => 'ما فيه إنفاق مسجّل أمس',
        'no_rate' => 'ما فيه سعر صرف لتحويل الميزانية إلى {currency}',
        'no_rate_money' => 'ما فيه سعر صرف لتحويل هذا المبلغ إلى {currency} — لم يُقارَن بالحد',
        'unknown_currency' => 'عملة الميزانية غير معروفة',
        'no_creation_date' => 'المنصة ما أرسلت تاريخ إنشاء الحملة',
        'no_delivery_yet' => 'ما سجّل صرفًا بعد، فعمره غير معروف',
        'no_status' => 'حالة الحملة غير معروفة',
        'no_comparison' => 'ما فيه بيانات في الفترة السابقة للمقارنة',
        'not_reported' => 'المنصة ما أبلغت عن هذا المؤشر في الفترة',
    ];

    public static function reasonAr(string $code, string $currency): string
    {
        return str_replace('{currency}', $currency, self::REASONS[$code] ?? self::REASONS['not_reported']);
    }

    /** RULES-COMPLETE-DAYS-001 — a rule's window is complete days ending yesterday: «أمس», «آخر 7 أيام حتى أمس». */
    public static function window(int $n): string
    {
        return $n === 1 ? 'أمس' : 'آخر '.self::days($n).' حتى أمس';
    }

    public static function days(int $n): string
    {
        return match (true) {
            $n === 1 => 'يوم',
            $n === 2 => 'يومين',
            $n >= 3 && $n <= 10 => $n.' أيام',
            default => $n.' يوم',
        };
    }

    public static function valueText(float|string|null $value, string $kind, ?string $currency, ?string $reasonCode): string
    {
        if ($value === null) {
            return 'غير متوفرة';
        }
        if (is_string($value)) {
            return $value;
        }

        return match ($kind) {
            'money' => FundingMoney::withMark(number_format($value, 2), $currency),
            'percent' => number_format($value, 1).'%',
            'ratio' => number_format($value, 2).'×',
            'days' => number_format($value, 0).' '.($value == 1.0 ? 'يوم' : 'أيام'),
            default => number_format($value, 0),
        };
    }
}
