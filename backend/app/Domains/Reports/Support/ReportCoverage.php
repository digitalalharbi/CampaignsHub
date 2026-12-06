<?php

declare(strict_types=1);

namespace App\Domains\Reports\Support;

use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Reports\Models\Report;
use Illuminate\Support\Facades\DB;

/**
 * What a report covers — its campaigns and its platforms — read the same way by every door into it.
 *
 * Moved verbatim out of `ReportShareController` (REPORT-SHARE-CONTENT-SCOPE-001, Owner 2026-12-06). The controller used it to
 * build a link's ceiling; the content views of a link that was made WITHOUT a ceiling need the same answer, and a second copy of
 * these two queries would be a second definition of «what this report covers» waiting to drift from the first.
 */
final class ReportCoverage
{
    /**
     * The campaigns this report covers — its own if it is campaign-scoped, else the ones that SPENT.
     *
     * ## Why this reads the metrics and not the report's own payload
     *
     * It read `data['campaigns']`, and that list is a rendering of the document rather than a fact
     * about what the link may reach. CLIENT-REPORT-ENTITY-BOUNDARY-001 emptied it — a client report
     * does not carry the campaign roster — and this method quietly became «no campaigns», which
     * `MetricsAggregator::forCampaigns([])` reads as its fail-closed «match nothing». Every share
     * built from a project-level report would have opened on a page of zeros.
     *
     * The coupling was the defect, not the emptying. A share's ceiling is an AUTHORISATION fact: it
     * decides what a link may reach, and it must be derived from what exists in the period rather
     * than from what one document chose to print about it. Reading the metrics answers the same
     * question the old list answered — «which campaigns are in this report's scope and window» —
     * from the source both were derived from.
     *
     * The E2E gate is what caught it: four specs on the live link went to zero at once, and no unit
     * test could have, because each half was correct on its own.
     */
    public static function campaigns(Report $model): array
    {
        if ($model->campaign_id !== null) {
            return [(string) $model->campaign_id];
        }

        $projectId = (string) ($model->project_id ?? '');
        if ($projectId === '') {
            return [];
        }

        // The report's own scope bounds the ceiling: a link may be narrower than its report, never wider.
        $scope = ReportScope::fromReport($model->scope);
        $named = $scope->resolvedCampaignIds();
        if ($named !== null && $named !== []) {
            return array_values(array_map(strval(...), $named));
        }

        // The report's own scope bounds the ceiling: a link may be narrower than its report, never wider.
        $scope = ReportScope::fromArray($model->scope);
        $named = $scope->resolvedCampaignIds();
        if ($named !== null && $named !== []) {
            return array_values(array_map(strval(...), $named));
        }

        return DB::table('daily_metrics')
            ->where('project_id', $projectId)
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->when($scope->accountIds !== [], fn ($q) => $q->whereIn('external_account_id', $scope->accountIds))
            ->whereNotNull('unified_campaign_id')
            ->when(
                $model->period_start !== null && $model->period_end !== null,
                fn ($q) => $q->whereBetween('metric_date', [
                    $model->period_start->toDateString(),
                    $model->period_end->toDateString(),
                ]),
            )
            ->distinct()
            ->pluck('unified_campaign_id')
            ->map(static fn ($id): string => (string) $id)
            ->values()
            ->all();
    }

    /**
     * The platforms this report covers — the honest default ceiling for a link built from it.
     *
     * REPORT-PLATFORM-RECONCILE-001 — read from the report's SCOPE and the metrics, like `campaigns()`, not from the platforms its
     * frozen payload happened to list. A saved report generated before Google Ads or ChatGPT Ads had reported kept a three-platform
     * payload, and every link built from it inherited a three-platform ceiling while a link built in the live builder (which reads the
     * metrics) showed them all. Two doors into the same report disagreed about what the report covers.
     */
    public static function providers(Report $model): array
    {
        $scope = ReportScope::fromReport($model->scope);
        if ($scope->providers !== []) {
            return $scope->providers;
        }

        $projectId = (string) ($model->project_id ?? '');
        $fromMetrics = $projectId === '' ? [] : DB::table('daily_metrics')
            ->where('project_id', $projectId)
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->when($scope->accountIds !== [], fn ($q) => $q->whereIn('external_account_id', $scope->accountIds))
            ->when(
                $model->period_start !== null && $model->period_end !== null,
                fn ($q) => $q->whereBetween('metric_date', [$model->period_start->toDateString(), $model->period_end->toDateString()]),
            )
            ->distinct()
            ->pluck('provider')
            ->map(static fn ($p): string => (string) $p)
            ->all();

        if ($fromMetrics !== []) {
            return array_values(array_unique($fromMetrics));
        }

        $scope = ReportScope::fromArray($model->scope);
        if ($scope->providers !== []) {
            return $scope->providers;
        }

        $projectId = (string) ($model->project_id ?? '');
        $fromMetrics = $projectId === '' ? [] : DB::table('daily_metrics')
            ->where('project_id', $projectId)
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->when($scope->accountIds !== [], fn ($q) => $q->whereIn('external_account_id', $scope->accountIds))
            ->when(
                $model->period_start !== null && $model->period_end !== null,
                fn ($q) => $q->whereBetween('metric_date', [$model->period_start->toDateString(), $model->period_end->toDateString()]),
            )
            ->distinct()
            ->pluck('provider')
            ->map(static fn ($p): string => (string) $p)
            ->all();

        if ($fromMetrics !== []) {
            return array_values(array_unique($fromMetrics));
        }

        $rows = (array) (($model->data ?? [])['platforms'] ?? []);

        return array_values(array_unique(array_filter(array_map(
            static fn ($row) => is_array($row) ? ($row['provider'] ?? null) : null,
            $rows,
        ))));
    }
}
