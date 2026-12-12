<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Campaigns\Search\GoogleSearchInsights;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;
use Throwable;

/**
 * MCP-GOOGLE-SEARCH-001 — GET projects/{project}/google-ads/search: keywords, search terms, negatives, bidding strategies and where
 * the spend sits, for the project's own bound Google Ads account. Read only; `campaigns.view` is checked by the route.
 */
final class GoogleSearchController extends Controller
{
    public function show(Request $request, GoogleSearchInsights $insights, AuditLogger $audit, string $project): JsonResponse
    {
        $data = $request->validate([
            'view' => ['required', 'string'],
            'account_id' => ['sometimes', 'nullable', 'uuid'],
            'from' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'to' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
        ]);
        $to = (string) ($data['to'] ?? now()->subDay()->toDateString());
        $from = (string) ($data['from'] ?? now()->subDays(30)->toDateString());
        if ($from > $to) {
            return ApiResponse::error('from must not be after to.', status: 422);
        }

        try {
            $out = $insights->read($project, (string) $data['view'], $data['account_id'] ?? null, $from, $to);
        } catch (InvalidArgumentException $e) {
            return ApiResponse::error($e->getMessage(), status: 422);
        } catch (Throwable $e) {
            report($e);

            return ApiResponse::error('Google Ads did not answer this read. Nothing was changed.', status: 502);
        }
        $audit->log(action: 'google_ads.search_read', entityType: 'project', entityId: $project, after: ['view' => $data['view'], 'from' => $from, 'to' => $to]);

        return ApiResponse::success($out, 'Google Ads search read.');
    }
}
