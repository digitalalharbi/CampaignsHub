<?php

declare(strict_types=1);

namespace App\Domains\Automation\Services;

use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Metrics\Models\EntityDailyMetric;
use App\Domains\Metrics\Services\EntityMetricsAggregator;
use Illuminate\Support\Carbon;

/**
 * The figures a rule reads, per object and window, from the platform's own reported rows.
 *
 * Campaign objects are read from `daily_metrics` by their external campaign row; ad groups and ads from
 * `entity_daily_metrics` through `EntityMetricsAggregator`. Only bound accounts count. A sum over nothing
 * is null — «not reported» — and every ratio over a missing or zero denominator is null, never zero.
 */
final class RuleMetrics
{
    /** RULES-OBJECTIVE-RESULT-001 — the figures each objective's result is read from (`ObjectiveResult::TABLE`); absent stays null, never zero. */
    public const RESULT_KEYS = ['landing_page_views', 'leads', 'form_leads', 'video_views', 'engagements', 'installs'];

    private const BASE = ['spend', 'impressions', 'clicks', 'conversions', 'revenue', ...self::RESULT_KEYS];

    public function __construct(private readonly EntityMetricsAggregator $entities) {}

    /**
     * @param  list<string>  $ids  internal ids of the objects at this level
     * @return array<string, array<string, float|null>> id => figures
     */
    public function window(string $projectId, string $level, array $ids, Carbon $from, Carbon $to): array
    {
        if ($ids === []) {
            return [];
        }

        $raw = $level === 'campaign' ? $this->campaigns($projectId, $ids, $from, $to) : $this->entityRows($projectId, $level, $ids, $from, $to);

        $out = [];
        foreach ($ids as $id) {
            $b = $raw[$id] ?? [];
            $v = static fn (string $k): ?float => isset($b[$k]) ? (float) $b[$k] : null;
            $spend = $v('spend');
            $impr = $v('impressions');
            $clicks = $v('clicks');
            $conv = $v('conversions');
            $rev = $v('revenue');
            /*
             * FX-APPLY-001 — money with a withheld part (a row with no rate for its date) is NOT the sum of the rest: a EUR
             * account's spend with one unconverted day would be read as a smaller number and compared with a limit. The
             * money figures go null and the rule says «no_rate»; counts stay.
             */
            if ((int) ($b['money_withheld_rows'] ?? 0) > 0) {
                $spend = null;
                $rev = null;
            }
            $out[$id] = [
                'money_withheld' => (int) ($b['money_withheld_rows'] ?? 0) > 0 ? 1.0 : null,
                'spend' => $spend, 'impressions' => $impr, 'clicks' => $clicks, 'conversions' => $conv, 'revenue' => $rev,
                ...array_combine(self::RESULT_KEYS, array_map($v, self::RESULT_KEYS)),
                'cpa' => $spend !== null && $conv ? $spend / $conv : null,
                'roas' => $rev !== null && $spend ? $rev / $spend : null,
                'ctr' => $clicks !== null && $impr ? $clicks / $impr * 100 : null,
                'cpc' => $spend !== null && $clicks ? $spend / $clicks : null,
                'cpm' => $spend !== null && $impr ? $spend / ($impr / 1000) : null,
            ];
        }

        return $out;
    }

    /**
     * RULES-ACTIVE-DAYS-001 — how many days of the window each object actually delivered (spend above zero): «كانت فعالة».
     * Owner 2026-12-03: a rule judges an ad on a week only when the ad ran through that week.
     *
     * @param  list<string>  $ids
     * @return array<string, int> id => days with spend
     */
    public function activeDays(string $projectId, string $level, array $ids, Carbon $from, Carbon $to): array
    {
        if ($ids === []) {
            return [];
        }
        $between = [$from->toDateString(), $to->toDateString()];
        if ($level === 'campaign') {
            $q = DailyMetric::withoutGlobalScopes()->where('project_id', $projectId)->whereIn('external_campaign_id', $ids)
                ->where('metric_key', 'spend')->where('value', '>', 0)->whereBetween('metric_date', $between);
            BoundAccountVisibility::apply($q, 'daily_metrics');

            return $q->groupBy('external_campaign_id')->selectRaw('external_campaign_id AS id, COUNT(DISTINCT metric_date) AS days')
                ->pluck('days', 'id')->map(fn ($d) => (int) $d)->all();
        }

        $q = EntityDailyMetric::withoutGlobalScopes()->where('project_id', $projectId)
            ->where('entity_type', $level === 'ad' ? EntityDailyMetric::AD : EntityDailyMetric::AD_SET)
            ->whereIn('entity_id', $ids)->where('spend', '>', 0)->whereBetween('metric_date', $between);
        BoundAccountVisibility::applyToEntityMetrics($q, 'entity_daily_metrics');

        return $q->groupBy('entity_id')->selectRaw('entity_id AS id, COUNT(DISTINCT metric_date) AS days')
            ->pluck('days', 'id')->map(fn ($d) => (int) $d)->all();
    }

    /**
     * RULES-AD-OWN-AGE-001 — the first day an ad group or ad delivered (spend above zero), as stored: its own age, never its
     * campaign's. Owner 2026-12-03: «ومضى على الإعلان أكثر من 7 أيام» — an ad added yesterday to a month-old campaign is one
     * day old. No platform sends an ad's creation date to this store; its first delivered day is the age the data supports.
     *
     * @param  list<string>  $ids
     * @return array<string, string> id => Y-m-d
     */
    public function firstDelivery(string $projectId, string $level, array $ids): array
    {
        if ($ids === [] || $level === 'campaign') {
            return [];
        }
        $q = EntityDailyMetric::withoutGlobalScopes()->where('project_id', $projectId)
            ->where('entity_type', $level === 'ad' ? EntityDailyMetric::AD : EntityDailyMetric::AD_SET)
            ->whereIn('entity_id', $ids)->where('spend', '>', 0);
        BoundAccountVisibility::applyToEntityMetrics($q, 'entity_daily_metrics');

        return $q->groupBy('entity_id')->selectRaw('entity_id AS id, MIN(metric_date) AS first_day')
            ->pluck('first_day', 'id')->map(fn ($d) => substr((string) $d, 0, 10))->all();
    }

    /** @return array<string, array<string, float|null>> */
    private function campaigns(string $projectId, array $ids, Carbon $from, Carbon $to): array
    {
        $q = DailyMetric::withoutGlobalScopes()->where('project_id', $projectId)
            ->whereIn('external_campaign_id', $ids)
            ->whereIn('metric_key', self::BASE)
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()]);
        BoundAccountVisibility::apply($q, 'daily_metrics');

        $out = [];
        foreach ($q->groupBy('external_campaign_id', 'metric_key')->selectRaw('external_campaign_id, metric_key, SUM(value) AS total, COUNT(*) FILTER (WHERE value IS NULL AND original_amount IS NOT NULL) AS withheld')->get() as $r) {
            $total = $r->getAttribute('total');
            $id = (string) $r->external_campaign_id;
            $out[$id][(string) $r->metric_key] = $total !== null ? (float) $total : null;
            if (in_array((string) $r->metric_key, ['spend', 'revenue'], true)) {
                $out[$id]['money_withheld_rows'] = ($out[$id]['money_withheld_rows'] ?? 0) + (int) $r->getAttribute('withheld');
            }
        }

        return $out;
    }

    /** @return array<string, array<string, float|null>> */
    private function entityRows(string $projectId, string $level, array $ids, Carbon $from, Carbon $to): array
    {
        $type = $level === 'ad' ? EntityDailyMetric::AD : EntityDailyMetric::AD_SET;
        $out = [];
        foreach ($this->entities->byEntity($projectId, $type, $from, $to) as $row) {
            if (in_array((string) $row['entity_id'], $ids, true)) {
                $out[(string) $row['entity_id']] = array_intersect_key($row, array_flip(self::BASE))
                    + ['money_withheld_rows' => (int) ($row['spend_withheld_rows'] ?? 0) + (int) ($row['revenue_withheld_rows'] ?? 0)];
            }
        }

        return $out;
    }
}
