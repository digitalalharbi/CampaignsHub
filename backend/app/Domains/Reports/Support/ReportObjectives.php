<?php

declare(strict_types=1);

namespace App\Domains\Reports\Support;

use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Services\ReportObjectiveLens;
use App\Domains\Reports\Services\ReportTemplateEngine;

/**
 * REPORT-MULTI-OBJECTIVE-001 — the objectives a report is measured against, read ONE way by the live link, the saved report and the files.
 *
 * Master task 10: «هدف التقرير (قالب القياس)» accepts more than one objective, and the live link honours it as the saved report and its PDF do.
 *
 * Storage needs no migration: `reports.campaign_objective` keeps a single objective exactly as before, and a report measured against several
 * stores `campaign_objective = custom` (the mixed lens: no single headline, no ROAS crowned over traffic spend) and the list itself in
 * `config.objectives`. Every report written before this has no `config.objectives` and reads exactly as it did.
 */
final class ReportObjectives
{
    public const CONFIG_KEY = 'objectives';

    /** Several objectives are a mixed report: operational figures, no single headline. */
    public const MIXED = 'custom';

    /** @return list<string> the report templates the operator may choose */
    public static function allowed(): array
    {
        return array_keys(ReportObjectiveLens::TEMPLATE_MEMBERS);
    }

    /**
     * The report's objectives as stored: the list when several were chosen, else the single objective, else none.
     *
     * @return list<string>
     */
    public static function of(Report $report): array
    {
        $many = array_values(array_intersect(
            array_values(array_filter((array) (((array) ($report->config ?? []))[self::CONFIG_KEY] ?? []), 'is_string')),
            self::allowed(),
        ));
        if (count($many) >= 2) {
            return $many;
        }

        $one = (string) ($report->campaign_objective ?? '');

        return $one !== '' && $one !== self::MIXED ? [$one] : $many;
    }

    /**
     * Whether the report's objective(s) were chosen through this change — several (`config.objectives`), or one picked in the live builder
     * (a live report's `campaign_objective`, which the builder never wrote before). A saved report's inferred objective does not count.
     */
    public static function chosenForLink(Report $report): bool
    {
        $config = (array) ($report->config ?? []);
        if (count((array) ($config[self::CONFIG_KEY] ?? [])) >= 2) {
            return true;
        }

        return ($config['live'] ?? false) === true && self::of($report) !== [];
    }

    /**
     * What to write on a report for these objectives: `campaign_objective` and the `config` key.
     *
     * @param  list<string>  $objectives
     * @return array{campaign_objective: string|null, objectives: list<string>}
     */
    public static function toStore(array $objectives): array
    {
        $objectives = array_values(array_unique(array_intersect($objectives, self::allowed())));

        return match (count($objectives)) {
            0 => ['campaign_objective' => null, 'objectives' => []],
            1 => ['campaign_objective' => $objectives[0], 'objectives' => []],
            default => ['campaign_objective' => self::MIXED, 'objectives' => $objectives],
        };
    }

    /**
     * REPORT-OBJECTIVE-DEFAULTS-001 (Owner 2026-11-30) — the KPI cards a LIVE link opens on for each objective; the same table as the
     * builder's `OBJECTIVE_KPI_TEMPLATES`. Leads = the NASEL link (/r/y5i0…), sales = the Karam Alnakhil link (/r/lfji…).
     *
     * @var array<string, list<string>>
     */
    public const LIVE_KPIS = [
        'leads' => ['spend', 'impressions', 'clicks', 'native_leads'],
        'sales' => ['spend', 'clicks', 'purchases', 'revenue', 'roas'],
        'traffic' => ['spend', 'impressions', 'clicks', 'ctr'],
        'awareness' => ['spend', 'impressions', 'reach', 'cpm'],
        'engagement' => ['spend', 'impressions', 'clicks', 'ctr'],
        'app_installs' => ['spend', 'impressions', 'clicks', 'cpc'],
    ];

    /**
     * The live link's cards for these objectives — each objective's set in order, a key never twice.
     *
     * @param  list<string>  $objectives
     * @return list<string>
     */
    public static function liveKpis(array $objectives): array
    {
        $out = [];
        foreach ($objectives as $objective) {
            foreach (self::LIVE_KPIS[$objective] ?? [] as $key) {
                $out[$key] = true;
            }
        }

        return array_keys($out);
    }

    /**
     * The KPI list the objectives present when nobody chose a list by hand — the union of each objective's preset.
     *
     * @return list<string>
     */
    public static function kpis(Report $report, ?string $destination = null): array
    {
        $objectives = self::of($report);

        return $objectives === [] ? [] : app(ReportTemplateEngine::class)->metricSetForMany($objectives, $destination);
    }
}
