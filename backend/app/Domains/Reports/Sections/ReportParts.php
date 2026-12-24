<?php

declare(strict_types=1);

namespace App\Domains\Reports\Sections;

/**
 * REPORT-PART-SWITCHES-001 (Owner 2026-12-24, «اعطني كل جزء يكون له إعدادات مخصصة للإظهار والإخفاء 100%») — the cards INSIDE a section.
 *
 * A section often draws several cards under one switch: «تحليلات المتجر» drew nine. Each card is a PART with a switch of its own, under
 * the section that draws it, in the same registry every builder, link, template and tool reads.
 *
 * ## What a part is not
 *
 * A part never appears without its section, and it is on unless somebody switched it off. `report_sections` does not list parts: a
 * payload names only the parts that are OFF (`report_parts_off`), and says nothing when none is. So a document resolved before parts
 * existed, and every link nobody touched, reads exactly as it did.
 *
 * ## Hidden means absent
 *
 * A part switched off takes its data out of the payload here, on the server. A figure two cards share leaves when the last card that
 * draws it is off; until then it is still on the page, in the other card.
 */
final class ReportParts
{
    public const PAYLOAD_KEY = 'report_parts_off';

    /** part => [section, the main section (tab) it is listed under, Arabic, English] — in the order the page draws them. */
    private const PARTS = [
        'summary_platform_cards' => ['platform_comparison', 'summary', 'ملخص المنصات', 'Platforms summary'],
        'summary_trend' => ['trends', 'summary', 'النتائج خلال الفترة', 'Results over the period'],
        'summary_split' => ['platform_comparison', 'summary', 'مصادر النتائج', 'Where results came from'],
        'summary_platform_table' => ['platform_comparison', 'summary', 'مقارنة نتائج المنصات', 'Results by platform'],
        'store_headline' => ['store_analytics', 'summary', 'شريط المتجر في الملخص', 'Store strip in the summary'],

        'trends_compare' => ['trends', 'dashboard', 'المقارنات والاتجاهات', 'Comparisons & trends'],
        'scope_counts' => ['kpis', 'dashboard', 'عدد المنصات والمحتوى والأيام', 'Platform, content and day counts'],
        'trends_chart' => ['trends', 'dashboard', 'الأداء بمرور الوقت', 'Performance over time'],
        'spend_split' => ['platform_comparison', 'dashboard', 'توزيع الإنفاق', 'Spend by platform'],
        'platform_table' => ['platform_comparison', 'dashboard', 'مقارنة أداء المنصات', 'Platform performance comparison'],
        'ads_funnel' => ['funnel', 'dashboard', 'قمع المنصات الإعلانية', 'Ad platforms funnel'],

        'platforms_market' => ['platform_comparison', 'platforms', 'مساهمة المنصات وترتيبها', 'Platform contribution & ranking'],

        'content_best' => ['content_performance', 'content', 'الأفضل أداءً', 'Best performing'],
        'content_weakest' => ['content_performance', 'content', 'الأضعف أداءً', 'Weakest performing'],
        'content_all' => ['content_performance', 'content', 'كل المحتوى', 'All content'],

        'store_kpis' => ['store_analytics', 'store', 'أرقام المتجر الرئيسية', 'Store key figures'],
        'store_sales_trend' => ['store_analytics', 'store', 'المبيعات خلال الفترة', 'Sales over the period'],
        'store_sales_detail' => ['store_analytics', 'store', 'تفاصيل المبيعات', 'Sales detail'],
        'store_status' => ['store_analytics', 'store', 'حالات الطلبات', 'Order statuses'],
        'store_payment' => ['store_analytics', 'store', 'طرق الدفع', 'Payment methods'],
        'store_cities' => ['store_analytics', 'store', 'المدن', 'Cities'],
        'store_products' => ['store_analytics', 'store', 'الأكثر مبيعًا', 'Best sellers'],
        'store_coupons' => ['store_analytics', 'store', 'مبيعات الكوبونات', 'Coupon sales'],
        'store_when_buy' => ['store_analytics', 'store', 'متى يشتري عملاؤك', 'When customers buy'],
        'store_trail_sources' => ['store_trail', 'store', 'من وين جت الطلبات', 'Where the orders came from'],
        'store_trail_why' => ['store_trail_totals', 'store', 'ليش الفرق؟', 'Why the gap?'],
        'store_orders_funnel' => ['funnel', 'store', 'قمع طلبات المتجر', 'Store orders funnel'],

        'daily_chart' => ['daily_records', 'tables', 'القياس اليومي (رسم)', 'Daily measurement (chart)'],
        'daily_table' => ['daily_records', 'tables', 'السجل اليومي (جدول)', 'Daily log (table)'],
        'content_table' => ['content_performance', 'tables', 'كل المحتوى الذي عُرض', 'All content that ran'],
    ];

    /** @return list<ReportSection> */
    public static function definitions(): array
    {
        $out = [];
        foreach (self::PARTS as $key => [$parent, $view, $ar, $en]) {
            $out[] = new ReportSection(key: $key, titleAr: $ar, titleEn: $en, payloadKeys: [], view: $view, parent: $parent);
        }

        return $out;
    }

    /**
     * Take the hidden parts' data out of the document and name them.
     *
     * @param  array<string, mixed>  $payload
     * @param  list<string>  $off  the parts hidden while their section is shown
     * @return array<string, mixed>
     */
    public static function apply(array $payload, array $off): array
    {
        unset($payload[self::PAYLOAD_KEY]);
        if ($off === []) {
            return $payload;
        }
        $hidden = array_fill_keys($off, true);
        $gone = static function (string ...$parts) use ($hidden): bool {
            foreach ($parts as $part) {
                if (! isset($hidden[$part])) {
                    return false;
                }
            }

            return true;
        };
        $empty = static function (string ...$keys) use (&$payload): void {
            foreach ($keys as $key) {
                if (is_array($payload[$key] ?? null)) {
                    $payload[$key] = [];
                }
            }
        };

        if ($gone('content_best')) {
            $empty('ads', 'ads_groups', 'ads_platform_groups', 'top_creatives');
            $payload = self::withoutSlides($payload, ['ads', 'top_creatives']);
        }
        if ($gone('content_weakest')) {
            $empty('ads_weakest', 'worst_creatives');
        }
        // The full list feeds «كل المحتوى», its table and the cards of «المحتوى في كل المنصات» (a section of its own).
        if ($gone('content_all', 'content_table') && ! in_array('content_groups', (array) ($payload[ResolvedSections::PAYLOAD_KEY] ?? []), true)) {
            $empty('ads_roster');
        }
        if ($gone('ads_funnel')) {
            $empty('funnel');
            unset($payload['funnel_spend']);
            $payload = self::withoutSlides($payload, ['funnel']);
        }
        if ($gone('store_orders_funnel')) {
            unset($payload['store_funnel']);
        }
        if (is_array($payload['store_analytics']['store'] ?? null)) {
            $payload['store_analytics']['store'] = self::store($payload['store_analytics']['store'], $gone);
        }

        $payload[self::PAYLOAD_KEY] = array_values($off);

        return $payload;
    }

    /**
     * @param  array<string, mixed>  $store
     * @param  callable(string...): bool  $gone
     * @return array<string, mixed>
     */
    private static function store(array $store, callable $gone): array
    {
        // Sales feed the key figures, the ladder and the summary's strip; the days feed those, the curve and the busiest days.
        if ($gone('store_kpis', 'store_sales_detail', 'store_headline')) {
            $store['sales'] = array_map(static fn (): array => ['current' => null, 'previous' => null, 'change_pct' => null], (array) ($store['sales'] ?? []));
        }
        if ($gone('store_kpis', 'store_sales_trend', 'store_when_buy', 'store_headline')) {
            $store['trend'] = [];
        }
        if ($gone('store_products')) {
            $store['top_products'] = [];
        }
        if (! is_array($store['detail'] ?? null)) {
            return $store;
        }
        if ($gone('store_products')) {
            $store['detail']['most_ordered'] = [];
            $store['detail']['categories'] = [];
        }
        if (is_array($store['detail']['insights'] ?? null)) {
            foreach (['store_status' => ['status_mix', []], 'store_payment' => ['payment_mix', null], 'store_cities' => ['city_mix', null], 'store_coupons' => ['coupons', null], 'store_when_buy' => ['heatmap', null]] as $part => [$key, $blank]) {
                if ($gone($part)) {
                    $store['detail']['insights'][$key] = $blank;
                }
            }
        }

        return $store;
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  list<string>  $types
     * @return array<string, mixed>
     */
    private static function withoutSlides(array $payload, array $types): array
    {
        if (is_array($payload['slides'] ?? null)) {
            $payload['slides'] = array_values(array_filter(
                $payload['slides'],
                static fn ($slide): bool => ! (is_array($slide) && in_array($slide['type'] ?? null, $types, true)),
            ));
        }

        return $payload;
    }
}
