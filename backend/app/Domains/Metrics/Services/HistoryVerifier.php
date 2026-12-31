<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Services;

use App\Domains\Integrations\Enums\ConnectorStatus;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Registry\AdvertisingConnectorRegistry;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Domains\Metrics\DTO\NormalizedMetric;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * HISTORY-VERIFY-001 — asks the platform for a period again and compares it with what is stored for the same days.
 *
 * Reads only: nothing is stored, corrected or marked. Money is compared in the currency the platform billed, before any
 * conversion, so an exchange rate can never look like missing data. A row the platform returned for a campaign we do not hold
 * is reported on its own (`unplaced_rows`): its figures are in neither column, so equal totals beside it are not a match.
 *
 * What it does not prove: a figure the provider's API itself leaves out is absent from both sides. The platform's own screen
 * stays the last word on that.
 */
final class HistoryVerifier
{
    /** The figures a report leads with. */
    public const METRICS = ['spend', 'impressions', 'clicks', 'conversions', 'revenue'];

    /** Rounding only: a hundredth of the currency per stored row would hide a real gap, one hundredth of a percent does not. */
    private const TOLERANCE = 0.0001;

    public function __construct(
        private readonly AdvertisingConnectorRegistry $registry,
        private readonly InsightRowNormaliser $normaliser,
    ) {}

    /** @return array{state: 'match'|'differs'|'unread', reason: ?string, unplaced_rows: int, metrics: array<string, array{platform: float, stored: float, difference: float}>} */
    public function compare(ExternalAccount $account, string $projectId, Carbon $from, Carbon $to): array
    {
        $connector = $this->registry->get((string) $account->provider);
        if ($connector instanceof ApiAdvertisingConnector) {
            $connection = ProviderConnection::withoutGlobalScopes()->find($account->provider_connection_id);
            $connector = $connection === null ? null : $connector->withConnection($connection);
        }
        if ($connector === null || $connector->status() === ConnectorStatus::AwaitingCredentials) {
            return $this->unread('no usable connection');
        }

        /** @var array<string, float> $platform */
        $platform = [];
        $unplaced = 0;
        $windows = [];
        // The same pieces the backfill reads, so no provider's window limit is met here either.
        for ($cursor = $from->copy()->startOfDay(); $cursor->lte($to); $cursor = $end->copy()->addDay()) {
            $end = $cursor->copy()->addDays(max(1, min((int) config('integrations.historical.window_days', 30), 30)) - 1)->min($to->copy()->startOfDay());
            try {
                $answer = $connector->syncInsights((string) $account->external_id, $cursor->toDateString(), $end->toDateString());
            } catch (Throwable $e) {
                return $this->unread((string) ProviderErrorText::forStorage($e->getMessage()));
            }
            if (! $answer->success) {
                return $this->unread((string) ProviderErrorText::forStorage($answer->message));
            }
            if ($connector instanceof ApiAdvertisingConnector && $connector->takeTruncatedReads() !== []) {
                return $this->unread('the platform\'s answer was cut at the page ceiling');
            }

            [$metrics, $skipped] = $this->normaliser->normalise($account, $answer->records, self::METRICS, $projectId);
            $unplaced += $skipped;
            foreach ($metrics as $metric) {
                /** @var NormalizedMetric $metric */
                $platform[$metric->metricKey] = ($platform[$metric->metricKey] ?? 0.0) + (float) ($metric->originalAmount ?? $metric->value ?? 0);
                $windows[$metric->attributionWindow] = true;
            }
        }

        $stored = DB::table('daily_metrics')
            ->where('tenant_id', $account->tenant_id)->where('external_account_id', $account->getKey())->where('is_demo', false)
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
            ->whereIn('metric_key', self::METRICS)
            ->when($windows !== [], static fn ($q) => $q->whereIn('attribution_window', array_map('strval', array_keys($windows))))
            ->groupBy('metric_key')->selectRaw('metric_key, SUM(COALESCE(original_amount, value)) AS total')->pluck('total', 'metric_key');

        $metrics = [];
        $differs = $unplaced > 0;
        foreach (self::METRICS as $key) {
            if (! isset($platform[$key]) && ! $stored->has($key)) {
                continue;
            }
            $p = round($platform[$key] ?? 0.0, 4);
            $s = round((float) ($stored[$key] ?? 0), 4);
            $metrics[$key] = ['platform' => $p, 'stored' => $s, 'difference' => round($s - $p, 4)];
            $differs = $differs || abs($s - $p) > max(0.01, abs($p) * self::TOLERANCE);
        }

        return ['state' => $differs ? 'differs' : 'match', 'reason' => null, 'unplaced_rows' => $unplaced, 'metrics' => $metrics];
    }

    /** @return array{state: 'unread', reason: string, unplaced_rows: int, metrics: array{}} */
    private function unread(string $reason): array
    {
        return ['state' => 'unread', 'reason' => $reason, 'unplaced_rows' => 0, 'metrics' => []];
    }
}
