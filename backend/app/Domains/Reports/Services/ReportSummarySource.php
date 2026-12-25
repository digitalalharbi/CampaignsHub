<?php

declare(strict_types=1);

namespace App\Domains\Reports\Services;

use App\Domains\Notifications\Services\DailyDigest;
use App\Models\User;
use Illuminate\Support\Carbon;

/**
 * REPORT-MAIL-SUMMARY-001 — where a report's email takes its figures from: the project summary's own builder, for the report's
 * window. One method, so a test can stand a fixed summary in its place without a ledger of metrics.
 */
class ReportSummarySource
{
    public function __construct(private readonly DailyDigest $daily) {}

    /**
     * @param  list<string>  $projectIds
     * @return array<string, mixed> `DailyDigest::buildRange()`
     */
    public function range(User $reader, string $tenantId, array $projectIds, Carbon $from, Carbon $to, string $kind): array
    {
        return $this->daily->buildRange($reader, $tenantId, $projectIds, $from, $to, $kind);
    }
}
