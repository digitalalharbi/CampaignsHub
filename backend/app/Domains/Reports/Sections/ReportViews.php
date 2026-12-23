<?php

declare(strict_types=1);

namespace App\Domains\Reports\Sections;

/**
 * The MAIN sections of a detailed report — REPORT-COMPOSITION-CONTROL-001 (Owner defect 106).
 *
 * The Owner controls a report on two levels: which main sections it has (Summary, Performance
 * dashboard, Platforms, Content, Tables — each a tab of the detailed live link) and which components
 * live inside them (the registry's sections: KPI cards, charts, funnel, platform comparison, daily
 * records…). This class is the first level. The second is `ReportSectionRegistry`, unchanged in
 * shape: a component's `view` says which main section the builder groups it under.
 *
 * ## Stored sparse, and absent means «every view»
 *
 * A report or link saved before this existed has no `views` key and keeps every tab it had. A list
 * is stored only when somebody chose one, and it is never empty — a report with no main section is
 * not a report, so an empty or malformed list reads as absent.
 *
 * ## A view off takes its data with it
 *
 * Hiding a tab is not a CSS rule. A component that NO enabled view draws is resolved as hidden by the
 * operator (`ReportSectionSurfaces::settingsFor`), so its payload keys leave the live JSON, the print
 * route and the files exactly as an unticked component's do. `DRAWS` is that map — deliberately
 * generous: a view lists every component it may draw, so narrowing can never strip a block an
 * enabled view still shows.
 */
final class ReportViews
{
    /** In the order the link's tabs are drawn. */
    public const VIEWS = ['summary', 'dashboard', 'platforms', 'content', 'website', 'store', 'tables'];

    /**
     * WEBSITE-TAB-001 — marker stored with a list that CHOSE «dashboard without website».
     *
     * Before the `website` view existed, the store/site components were drawn by the dashboard, so a stored list with
     * `dashboard` and no `website` is a legacy list and gains `website` when read (otherwise those links would lose the
     * store parts they had). A list somebody saves NOW with the dashboard and without the website is a decision and must
     * survive a re-read: the input paths mark it with this token, which is never a view and never drawn.
     */
    public const WEBSITE_OFF = 'website_off';

    /**
     * STORE-REPORT-TAB-001 — the same device for the store tab (Owner 2026-12-14: the store is its own tab, never blended with the
     * website). Before the `store` view existed the store block was drawn by the website view, so a stored list with `website`
     * and no `store` is a legacy list and gains `store` when read. A list saved NOW with the website and without the store is a
     * decision, marked with this token, which is never a view and never drawn.
     */
    public const STORE_OFF = 'store_off';

    /**
     * The components each view may draw (registry keys). `kpis` is in every view: the header figures
     * and the period strip read it whatever the reader opened.
     *
     * @var array<string, list<string>>
     */
    public const DRAWS = [
        // `ga4_pulse` is the ONE small headline strip the summary carries; every other website component is the website view's alone.
        'summary' => ['kpis', 'trends', 'platform_comparison', 'objective_breakdown', 'content_performance', 'funnel', 'budget_pacing', 'ga4_pulse', 'recommendations'],
        'dashboard' => ['kpis', 'trends', 'platform_comparison', 'budget_pacing', 'funnel', 'content_performance', 'recommendations', 'detailed_tables', 'objective_breakdown', 'advanced_segmentation'],
        'platforms' => ['kpis', 'trends', 'platform_comparison', 'content_performance', 'account_breakdown', 'audience_targeting', 'audience_regions', 'audience_cities', 'audience_gender', 'audience_age', 'audience_devices', 'audience_placements', 'audience_interests', 'audience_professional', 'audience_site', 'audience_spend'],
        'content' => ['kpis', 'content_performance', 'content_format_comparison', 'content_groups'],
        'website' => ['kpis', 'ga4_overview', 'ga4_acquisition', 'ga4_platform_gap', 'ga4_tables', 'ga4_attribution', 'ga4_attribution_platforms', 'ga4_attribution_versus', 'ga4_classification', 'ga4_products', 'ga4_gap_reasons', 'ga4_highlights', 'site_measurement', 'store_analytics'],
        // The store's own tab: its depth block and the store funnel. `store_analytics` stays in the website list too (generous): narrowing never strips a block an enabled view still shows.
        'store' => ['kpis', 'store_analytics', 'store_attribution', 'store_customers', 'store_match', 'store_trail', 'store_trail_totals', 'store_trail_platforms', 'store_trail_versus', 'store_trail_products', 'funnel'],
        'tables' => ['kpis', 'platform_comparison', 'account_breakdown', 'daily_records', 'content_performance', 'detailed_tables'],
    ];

    /**
     * SITE-OR-STORE-001 (Owner 2026-12-22 23:49, «ما راح اظهر لهم بالتقارير الموقع والمتجر، بيكون واحد منهم ظاهر للعميل فقط، لكي لا
     * يكون هناك تضارب بالبيانات والمطابقة») — the summary's commerce headline belongs to the tab it summarises: the store's ledger to
     * the store tab, the website's strip to the website tab. With that tab off the headline goes too, whatever other view draws it, so a
     * report that shows the website never puts the store's figures beside it, nor the other way round.
     *
     * @var array<string, string>
     */
    public const BELONGS = ['store_analytics' => 'store', 'ga4_pulse' => 'website'];

    /** @var array<string, array{ar: string, en: string}> */
    public const LABELS = [
        'summary' => ['ar' => 'الملخص', 'en' => 'Summary'],
        'dashboard' => ['ar' => 'لوحة الأداء', 'en' => 'Performance dashboard'],
        'platforms' => ['ar' => 'المنصات', 'en' => 'Platforms'],
        'content' => ['ar' => 'المحتوى', 'en' => 'Content'],
        'website' => ['ar' => 'الموقع', 'en' => 'Website'],
        'store' => ['ar' => 'المتجر', 'en' => 'Store'],
        'tables' => ['ar' => 'الجداول', 'en' => 'Tables'],
    ];

    /**
     * A stored or submitted list, cleaned: known views only, in canonical order, or null for «every
     * view» (absent, malformed or empty).
     *
     * @return list<string>|null
     */
    public static function normalise(mixed $raw): ?array
    {
        if (! is_array($raw)) {
            return null;
        }
        $wanted = array_filter($raw, 'is_string');
        $views = array_values(array_filter(self::VIEWS, static fn (string $v): bool => in_array($v, $wanted, true)));
        if ($views === []) {
            return null;
        }
        if (in_array('dashboard', $views, true) && ! in_array('website', $views, true)) {
            if (! in_array(self::WEBSITE_OFF, $wanted, true)) {
                // Legacy list: the dashboard used to draw the store parts, so the website view is implied (see WEBSITE_OFF).
                $views = array_values(array_filter(self::VIEWS, static fn (string $v): bool => $v === 'website' || in_array($v, $views, true)));
            } else {
                $views[] = self::WEBSITE_OFF;
            }
        }

        if (in_array('website', $views, true) && ! in_array('store', $views, true)) {
            if (! in_array(self::STORE_OFF, $wanted, true)) {
                // Legacy list: the website view used to draw the store block, so the store view is implied (see STORE_OFF).
                $views = array_values(array_filter(self::VIEWS, static fn (string $v): bool => $v === 'store' || in_array($v, $views, true)));
                if (in_array(self::WEBSITE_OFF, $wanted, true)) {
                    $views[] = self::WEBSITE_OFF;
                }
            } else {
                $views[] = self::STORE_OFF;
            }
        }

        return $views;
    }

    /**
     * The list as a reader sees it: the marker is storage, never a view.
     *
     * @param  list<string>|null  $views
     * @return list<string>|null
     */
    public static function visible(?array $views): ?array
    {
        return $views === null ? null : array_values(array_filter($views, static fn (string $v): bool => $v !== self::WEBSITE_OFF && $v !== self::STORE_OFF));
    }

    /** A list somebody is saving NOW: a «dashboard without website» choice is marked so a re-read does not undo it. */
    public static function explicit(mixed $raw): mixed
    {
        if (is_array($raw) && in_array('dashboard', $raw, true) && ! in_array('website', $raw, true) && ! in_array(self::WEBSITE_OFF, $raw, true)) {
            $raw[] = self::WEBSITE_OFF;
        }
        if (is_array($raw) && in_array('website', $raw, true) && ! in_array('store', $raw, true) && ! in_array(self::STORE_OFF, $raw, true)) {
            $raw[] = self::STORE_OFF;
        }

        return $raw;
    }

    /**
     * A conjunction of two layers — the report's and the link's. A link narrows a report and never
     * widens it; null on either side means that side did not narrow.
     *
     * @param  list<string>|null  $report
     * @param  list<string>|null  $link
     * @return list<string>|null
     */
    public static function narrow(?array $report, ?array $link): ?array
    {
        if ($report === null) {
            return $link;
        }
        if ($link === null) {
            return $report;
        }
        $both = array_values(array_intersect($report, $link));

        // Disjoint layers cannot leave a report with nothing: the report's own choice stands.
        return $both === [] ? $report : $both;
    }

    /**
     * The components no enabled view draws — what a narrowed view set hides.
     *
     * @param  list<string>|null  $views
     * @param  list<string>  $components  every registry key
     * @return list<string>
     */
    public static function undrawn(?array $views, array $components): array
    {
        if ($views === null) {
            return [];
        }
        $drawn = [];
        foreach ($views as $view) {
            foreach (self::DRAWS[$view] ?? [] as $key) {
                $drawn[$key] = true;
            }
        }

        foreach (self::BELONGS as $key => $owner) {
            if (! in_array($owner, $views, true)) {
                unset($drawn[$key]);
            }
        }

        return array_values(array_filter($components, static fn (string $k): bool => ! isset($drawn[$k])));
    }

    /** @return list<array{key: string, title_ar: string, title_en: string}> */
    public static function catalogue(): array
    {
        return array_map(static fn (string $v): array => ['key' => $v, 'title_ar' => self::LABELS[$v]['ar'], 'title_en' => self::LABELS[$v]['en']], self::VIEWS);
    }
}
