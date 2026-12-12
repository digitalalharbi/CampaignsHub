<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Campaigns\Search\GoogleKeywordWriter;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;
use Throwable;

/**
 * MCP-GOOGLE-KEYWORDS-001 — POST projects/{project}/google-ads/keywords: one keyword or negative-keyword change on the project's own
 * Google account, validated, sent, read back. `campaigns.update` is checked by the route; execution follows the platform switch.
 */
final class GoogleKeywordController extends Controller
{
    public function store(Request $request, GoogleKeywordWriter $writer, AuditLogger $audit, string $project): JsonResponse
    {
        $data = $request->validate([
            'operation' => ['required', 'string'],
            'account_id' => ['sometimes', 'nullable', 'uuid'],
            'ad_group_id' => ['sometimes', 'nullable', 'string', 'max:30'],
            'campaign_id' => ['sometimes', 'nullable', 'string', 'max:30'],
            'criterion_id' => ['sometimes', 'nullable', 'string', 'max:30'],
            'level' => ['sometimes', 'nullable', 'in:campaign,ad_group'],
            'text' => ['sometimes', 'nullable', 'string', 'max:200'],
            'match_type' => ['sometimes', 'nullable', 'string', 'max:10'],
            'status' => ['sometimes', 'nullable', 'string', 'max:10'],
            'enable' => ['sometimes', 'nullable', 'boolean'],
            'cpc_bid' => ['sometimes', 'nullable', 'numeric'],
        ]);

        try {
            $out = $writer->apply($project, array_filter($data, static fn ($v): bool => $v !== null));
        } catch (InvalidArgumentException $e) {
            return ApiResponse::error($e->getMessage(), status: 422);
        } catch (Throwable $e) {
            report($e);

            return ApiResponse::error('Google Ads did not answer. The change was not confirmed; read the keyword before asking again.', status: 502);
        }
        $audit->log(action: 'google_ads.keyword_change', entityType: 'project', entityId: $project, after: ['operation' => $data['operation'], 'status' => $out['status'] ?? null, 'criterion_id' => $out['criterion_id'] ?? null, 'text' => $data['text'] ?? null, 'match_type' => $data['match_type'] ?? null]);

        return ApiResponse::success($out, 'Google Ads keyword change.');
    }
}
