<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Support;

/**
 * METRIC-REGISTRY-001 (Owner 2026-11-30) — one reference for what every stored metric MEANS and where each platform's
 * figure for it COMES FROM.
 *
 * It does not compute anything and it is not read on a request path. It is the reference the connectors are held to:
 * `MetricRegistryTest` reads the connectors' own mapping tables and fails when a mapping drifts from what is written
 * here, so a changed field name, a new metric or a remapped key cannot reach the stored rows without this file — and
 * its verification status — changing in the same pull request.
 *
 * Rules the registry records rather than invents:
 *  - A canonical key carries ONE meaning on every platform. Where two platforms report different things under similar
 *    names (Meta messaging «leads» vs a native form), they stay on different keys and the registry says which keys must
 *    never be summed into one another (`DISJOINT`) and which ones may be added because they never carry the same event.
 *  - `conversions` is the product's ORDER (KPI-PARITY-001): a completed purchase where the platform publishes one.
 *    A platform whose own conversion is wider than a purchase (Google `metrics.conversions`) is stated as such.
 *  - A field we have not confirmed against the platform's own reference in this audit is `unverified`, never assumed.
 *
 * Status vocabulary for a source:
 *  - `doc_verified`  the field name and its definition were read in the platform's reference (or a reference that quotes
 *                    it) on the date given;
 *  - `prod_observed` the field was seen carrying data on a real Production account (date and account in the note);
 *  - `unverified`    mapped in code, not yet confirmed in this audit — no figure built on it is called trusted;
 *  - `known_gap`     the mapping is known to differ from what the platform's own UI shows; the note says how.
 */
final class MetricRegistry
{
    /**
     * Canonical keys stored in `daily_metrics` (campaign grain). unit: count | money | ratio.
     *
     * @var array<string, array{ar: string, en: string, unit: string, additive: bool, meaning: string}>
     */
    public const CANONICAL = [
        'spend' => ['ar' => 'الإنفاق', 'en' => 'Spend', 'unit' => 'money', 'additive' => true, 'meaning' => 'Amount the platform billed for delivery, in the account currency at ingest.'],
        'impressions' => ['ar' => 'الظهور', 'en' => 'Impressions', 'unit' => 'count', 'additive' => true, 'meaning' => 'Times the ad was shown.'],
        'clicks' => ['ar' => 'النقرات', 'en' => 'Clicks', 'unit' => 'count', 'additive' => true, 'meaning' => 'The platform\'s own click (Snapchat: swipe up).'],
        'reach' => ['ar' => 'الوصول', 'en' => 'Reach', 'unit' => 'count', 'additive' => false, 'meaning' => 'Unique people reached; never summed across days or platforms (REACH-DEDUP-001).'],
        'landing_page_views' => ['ar' => 'زيارات الصفحة', 'en' => 'Landing page views', 'unit' => 'count', 'additive' => true, 'meaning' => 'The landing page loaded after a click — not the click itself.'],
        'video_views' => ['ar' => 'مشاهدات الفيديو', 'en' => 'Video views', 'unit' => 'count', 'additive' => true, 'meaning' => 'The platform\'s own video view; thresholds differ per platform and are stated per source.'],
        'video_completions' => ['ar' => 'المشاهدات الكاملة', 'en' => 'Completed views', 'unit' => 'count', 'additive' => true, 'meaning' => 'Views to 100%.'],
        'engagements' => ['ar' => 'التفاعلات', 'en' => 'Engagements', 'unit' => 'count', 'additive' => true, 'meaning' => 'The platform\'s own engagement total, where it publishes one.'],
        'add_to_cart' => ['ar' => 'الإضافة للسلة', 'en' => 'Add to cart', 'unit' => 'count', 'additive' => true, 'meaning' => 'Attributed add-to-cart events.'],
        'checkout' => ['ar' => 'بدء الدفع', 'en' => 'Checkouts', 'unit' => 'count', 'additive' => true, 'meaning' => 'Attributed checkout starts.'],
        'purchases' => ['ar' => 'طلبات الشراء', 'en' => 'Purchases', 'unit' => 'count', 'additive' => true, 'meaning' => 'Attributed completed purchases.'],
        'conversions' => ['ar' => 'الطلبات', 'en' => 'Orders', 'unit' => 'count', 'additive' => true, 'meaning' => 'The product\'s order (KPI-PARITY-001); equals purchases where the platform publishes one.'],
        'revenue' => ['ar' => 'المبيعات', 'en' => 'Revenue', 'unit' => 'money', 'additive' => true, 'meaning' => 'Attributed purchase value.'],
        'form_leads' => ['ar' => 'مهتمين نموذج المنصة', 'en' => 'Native form leads', 'unit' => 'count', 'additive' => true, 'meaning' => 'Leads submitted on the platform\'s own instant/lead form.'],
        'leads' => ['ar' => 'العملاء المحتملون', 'en' => 'Leads', 'unit' => 'count', 'additive' => true, 'meaning' => 'Platform-reported leads other than the native form (Meta messaging conversations, LinkedIn one-click).'],
        'qualified_leads' => ['ar' => 'المؤهلون', 'en' => 'Qualified leads', 'unit' => 'count', 'additive' => true, 'meaning' => 'Leads the team qualified; not a platform figure.'],
        'installs' => ['ar' => 'التحميلات', 'en' => 'Installs', 'unit' => 'count', 'additive' => true, 'meaning' => 'Attributed app installs.'],
        'registrations' => ['ar' => 'التسجيلات', 'en' => 'Registrations', 'unit' => 'count', 'additive' => true, 'meaning' => 'Attributed in-app/website registrations.'],
        'in_app_events' => ['ar' => 'أحداث داخل التطبيق', 'en' => 'In-app events', 'unit' => 'count', 'additive' => true, 'meaning' => 'Attributed in-app events.'],
    ];

    /**
     * Pairs that never carry the same event, so a sum of the two counts nobody twice.
     *
     * @var list<array{0: string, 1: string}>
     */
    public const ADDITIVE_PAIRS = [
        ['leads', 'form_leads'], // LEADS-ALL-SOURCES-001: Meta messaging / LinkedIn one-click vs the native form
    ];

    /**
     * Keys that must never be added together — the same event counted twice, or two different units.
     *
     * @var list<array{0: string, 1: string, why: string}>
     */
    public const DISJOINT = [
        ['conversions', 'purchases', 'why' => 'conversions is the purchase on every platform that publishes one — the same event.'],
        ['clicks', 'landing_page_views', 'why' => 'a click and the page load after it are two moments of one visit.'],
        ['form_leads', 'conversions', 'why' => 'a native form lead is not an order.'],
    ];

    /**
     * Where each platform's figure comes from, campaign grain.
     *
     * @var array<string, array<string, array{field: string, status: string, note: string}>>
     */
    public const SOURCES = [
        'snapchat' => [
            'spend' => ['field' => 'spend', 'status' => 'doc_verified', 'note' => 'micro-currency, divided at the edge'],
            'impressions' => ['field' => 'impressions', 'status' => 'doc_verified', 'note' => ''],
            'clicks' => ['field' => 'swipes', 'status' => 'doc_verified', 'note' => 'Snapchat\'s click is the swipe up'],
            'reach' => ['field' => 'uniques', 'status' => 'doc_verified', 'note' => 'period reach is asked separately (PeriodReachFetcher)'],
            'landing_page_views' => ['field' => 'landing_page_views', 'status' => 'doc_verified', 'note' => 'delivery metric published since 2024-12-10'],
            'video_views' => ['field' => 'video_views', 'status' => 'doc_verified', 'note' => ''],
            'video_completions' => ['field' => 'view_completion', 'status' => 'doc_verified', 'note' => ''],
            'add_to_cart' => ['field' => 'conversion_add_cart', 'status' => 'doc_verified', 'note' => ''],
            'checkout' => ['field' => 'conversion_start_checkout', 'status' => 'doc_verified', 'note' => ''],
            'purchases' => ['field' => 'conversion_purchases', 'status' => 'doc_verified', 'note' => ''],
            'conversions' => ['field' => 'conversion_purchases', 'status' => 'doc_verified', 'note' => 'the order = the purchase'],
            'revenue' => ['field' => 'conversion_purchases_value', 'status' => 'doc_verified', 'note' => 'micro-currency, divided at the edge'],
            'form_leads' => ['field' => 'native_leads', 'status' => 'prod_observed', 'note' => 'Measurement › Additional Metrics; Tamayoz 2026-11-30 (133)'],
        ],
        'tiktok' => [
            'spend' => ['field' => 'spend', 'status' => 'doc_verified', 'note' => ''],
            'impressions' => ['field' => 'impressions', 'status' => 'doc_verified', 'note' => ''],
            'clicks' => ['field' => 'clicks', 'status' => 'doc_verified', 'note' => ''],
            'reach' => ['field' => 'reach', 'status' => 'doc_verified', 'note' => 'per-day reach is not period reach (TIKTOK-PERIOD-REACH-001)'],
            'video_views' => ['field' => 'video_play_actions', 'status' => 'doc_verified', 'note' => 'a play, not a 2s/6s view'],
            'video_completions' => ['field' => 'video_views_p100', 'status' => 'doc_verified', 'note' => ''],
            'add_to_cart' => ['field' => 'web_event_add_to_cart', 'status' => 'doc_verified', 'note' => 'website (page) event'],
            'checkout' => ['field' => 'initiate_checkout', 'status' => 'doc_verified', 'note' => ''],
            'purchases' => ['field' => 'complete_payment', 'status' => 'doc_verified', 'note' => 'Payments completed (page)'],
            'conversions' => ['field' => 'complete_payment', 'status' => 'doc_verified', 'note' => 'TIKTOK-CONVERSIONS-PURCHASES-001: never `conversion`'],
            'revenue' => ['field' => 'total_complete_payment_rate', 'status' => 'doc_verified', 'note' => 'Payment completion value (page); old name time_attr_total_shopping_value'],
            'form_leads' => ['field' => 'onsite_form', 'status' => 'prod_observed', 'note' => 'Instant Form submissions; never `form` (website form)'],
        ],
        'meta' => [
            'spend' => ['field' => 'spend', 'status' => 'doc_verified', 'note' => ''],
            'impressions' => ['field' => 'impressions', 'status' => 'doc_verified', 'note' => ''],
            'clicks' => ['field' => 'clicks', 'status' => 'doc_verified', 'note' => 'all clicks, not link clicks'],
            'reach' => ['field' => 'reach', 'status' => 'doc_verified', 'note' => ''],
            'landing_page_views' => ['field' => 'actions:landing_page_view', 'status' => 'doc_verified', 'note' => ''],
            'video_views' => ['field' => 'video_play_actions', 'status' => 'doc_verified', 'note' => ''],
            'video_completions' => ['field' => 'video_p100_watched_actions', 'status' => 'doc_verified', 'note' => ''],
            'engagements' => ['field' => 'actions:post_engagement', 'status' => 'doc_verified', 'note' => 'page_engagement never added (overlap)'],
            'add_to_cart' => ['field' => 'actions:add_to_cart|omni_add_to_cart|offsite_conversion.fb_pixel_add_to_cart', 'status' => 'doc_verified', 'note' => 'first reported type, never the sum'],
            'checkout' => ['field' => 'actions:initiate_checkout|omni_initiated_checkout|offsite_conversion.fb_pixel_initiate_checkout', 'status' => 'doc_verified', 'note' => 'first reported type'],
            'purchases' => ['field' => 'actions:purchase|omni_purchase|offsite_conversion.fb_pixel_purchase', 'status' => 'doc_verified', 'note' => 'first reported type'],
            'conversions' => ['field' => 'purchases ?? messaging', 'status' => 'known_gap', 'note' => 'a messaging buy\'s conversations are written as conversions (orders) — METRIC-AUDIT finding F2'],
            'revenue' => ['field' => 'action_values:purchase', 'status' => 'doc_verified', 'note' => ''],
            'form_leads' => ['field' => 'actions:onsite_conversion.lead_grouped', 'status' => 'prod_observed', 'note' => 'NASEL 2026-10-28'],
            'leads' => ['field' => 'actions:onsite_conversion.messaging_conversation_started_7d|onsite_conversion.total_messaging_connection', 'status' => 'doc_verified', 'note' => 'messaging conversations; the pixel website lead is NOT read — finding F3'],
        ],
        'google_ads' => [
            'spend' => ['field' => 'metrics.cost_micros', 'status' => 'doc_verified', 'note' => 'micros'],
            'impressions' => ['field' => 'metrics.impressions', 'status' => 'doc_verified', 'note' => ''],
            'clicks' => ['field' => 'metrics.clicks', 'status' => 'doc_verified', 'note' => ''],
            'conversions' => ['field' => 'metrics.conversions', 'status' => 'doc_verified', 'note' => 'every primary conversion action, not only purchases (Owner: Google keeps its conversion-action setting)'],
            'revenue' => ['field' => 'metrics.conversions_value', 'status' => 'doc_verified', 'note' => ''],
            'video_views' => ['field' => 'metrics.video_views', 'status' => 'doc_verified', 'note' => 'optional field; some accounts refuse it'],
            'engagements' => ['field' => 'metrics.engagements', 'status' => 'doc_verified', 'note' => 'optional field'],
        ],
        'linkedin' => [
            'spend' => ['field' => 'costInLocalCurrency', 'status' => 'doc_verified', 'note' => ''],
            'impressions' => ['field' => 'impressions', 'status' => 'doc_verified', 'note' => ''],
            'clicks' => ['field' => 'clicks', 'status' => 'doc_verified', 'note' => ''],
            'reach' => ['field' => 'approximateMemberReach', 'status' => 'doc_verified', 'note' => 'approximate by LinkedIn\'s definition'],
            'engagements' => ['field' => 'totalEngagements', 'status' => 'doc_verified', 'note' => ''],
            'video_views' => ['field' => 'videoViews', 'status' => 'doc_verified', 'note' => ''],
            'video_completions' => ['field' => 'videoCompletions', 'status' => 'doc_verified', 'note' => ''],
            'leads' => ['field' => 'oneClickLeads', 'status' => 'doc_verified', 'note' => 'LinkedIn Lead Gen Form leads'],
            'conversions' => ['field' => 'objective result (impressions|totalEngagements|landingPageClicks|oneClickLeads|videoViews|externalWebsiteConversions)', 'status' => 'known_gap', 'note' => 'LINKEDIN-RESULTS-001 writes the objective\'s key result into conversions (orders) — finding F1'],
        ],
        'x' => [
            'spend' => ['field' => 'billed_charge_local_micro', 'status' => 'unverified', 'note' => 'X Ads access not granted (BLOCKED_EXTERNAL_CREDENTIALS)'],
            'impressions' => ['field' => 'impressions', 'status' => 'unverified', 'note' => ''],
            'clicks' => ['field' => 'clicks', 'status' => 'unverified', 'note' => ''],
            'engagements' => ['field' => 'engagements', 'status' => 'unverified', 'note' => ''],
            'purchases' => ['field' => 'conversion_purchases', 'status' => 'unverified', 'note' => ''],
            'conversions' => ['field' => 'conversion_purchases', 'status' => 'unverified', 'note' => ''],
            'add_to_cart' => ['field' => 'conversion_add_to_cart', 'status' => 'unverified', 'note' => ''],
            'checkout' => ['field' => 'conversion_checkouts_initiated', 'status' => 'unverified', 'note' => ''],
            'revenue' => ['field' => 'conversion_purchases (sale_amount)', 'status' => 'unverified', 'note' => ''],
            'video_views' => ['field' => 'video_total_views', 'status' => 'unverified', 'note' => ''],
            'video_completions' => ['field' => 'video_views_100', 'status' => 'unverified', 'note' => ''],
        ],
        'openai_ads' => [
            'spend' => ['field' => 'spend', 'status' => 'prod_observed', 'note' => 'currency_code fixed 2026-11-05 (#965)'],
            'impressions' => ['field' => 'impressions', 'status' => 'prod_observed', 'note' => ''],
            'clicks' => ['field' => 'clicks', 'status' => 'prod_observed', 'note' => ''],
            'conversions' => ['field' => 'conversions', 'status' => 'unverified', 'note' => 'the platform\'s own conversion; not confirmed to be a purchase'],
            'revenue' => ['field' => 'order_created_attributed_sales', 'status' => 'unverified', 'note' => ''],
        ],
    ];

    /** @return list<string> */
    public static function keys(): array
    {
        return array_keys(self::CANONICAL);
    }

    /** @return array{field: string, status: string, note: string}|null */
    public static function sourceOf(string $provider, string $key): ?array
    {
        return self::SOURCES[$provider][$key] ?? null;
    }

    /**
     * Every mapping not yet confirmed, or known to differ from the platform's UI — the audit's open list.
     *
     * @return list<array{provider: string, key: string, status: string, note: string}>
     */
    public static function open(): array
    {
        $out = [];
        foreach (self::SOURCES as $provider => $keys) {
            foreach ($keys as $key => $source) {
                if (in_array($source['status'], ['unverified', 'known_gap'], true)) {
                    $out[] = ['provider' => $provider, 'key' => $key, 'status' => $source['status'], 'note' => $source['note']];
                }
            }
        }

        return $out;
    }
}
