<?php

declare(strict_types=1);

namespace App\Domains\Reports\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\ShareAnalytics;
use App\Domains\Reports\Services\ShareInsights;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * REPORTS-BY-CLIENT-001 (Owner 2026-12-24 20:32) — the project's client links at a glance, and which of them the client holds.
 *
 * The reports page drew a table of twenty reports and asked for one dialog per report to see its links, so «which link did the
 * client get, and is it still open» was answered by opening every row. This answers it for the whole project in one read: per
 * report, its links that were not revoked, newest first, with the facts a card states (live or fixed, views, last opened, paused
 * or expired, marked as sent). Nothing here writes a link or reads a token.
 *
 * Beside the existing controllers, not inside them: the approved report surfaces keep their files as they are.
 */
final class ReportLinksController extends Controller
{
    /** The window «active» is read over: a link with no human view in it is idle. */
    public const RECENT_DAYS = 5;

    public function index(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user()->hasPermission('reports.view'), 403);

        // The project's own reports (the global scopes keep tenant and project), then their links in one query.
        $reportIds = Report::query()->pluck('id')->map(static fn (mixed $id): string => (string) $id)->all();
        if ($reportIds === []) {
            return ApiResponse::success(['links' => (object) []], 'Links retrieved.');
        }

        $shares = ReportShare::query()->whereIn('report_id', $reportIds)->whereNull('revoked_at')->latest()->get();
        $marks = DB::table('report_share_client_marks')
            ->whereIn('share_id', $shares->modelKeys())
            ->pluck('marked_at', 'share_id');
        $now = Carbon::now();
        /*
         * REPORT-LINK-ACTIVITY-001 (Owner 2026-12-24 23:09 «كيف احدد انه عند العميل؟ … حركة تفاعل … اخر 5ايام او يكون خامل»): each
         * link's human views in the last five days and its distinct devices, from the access log, one grouped read. Counts only —
         * the address and browser string stay in the database.
         */
        $activity = ShareAnalytics::humanOnly(DB::table('report_share_access_logs')->whereIn('share_id', $shares->modelKeys())->where('action', 'view')->whereNull('detail'))
            ->selectRaw("share_id, count(*) filter (where created_at >= ?) as recent, count(distinct md5(coalesce(ip, '') || '|' || coalesce(user_agent, ''))) as visitors", [$now->copy()->subDays(self::RECENT_DAYS)])
            ->groupBy('share_id')->get()->keyBy('share_id');
        $links = [];
        foreach ($shares as $s) {
            $expired = $s->expires_at !== null && $now->greaterThan($s->expires_at);
            $links[(string) $s->report_id][] = [
                'id' => (string) $s->getKey(),
                'state' => $s->paused_at !== null ? 'paused' : ($expired ? 'expired' : 'active'),
                'mode' => $s->isLive() ? 'live' : 'snapshot',
                'form' => $s->form,
                'view_count' => (int) $s->view_count,
                'last_viewed_at' => $s->last_viewed_at?->toIso8601String(),
                'expires_at' => $s->expires_at?->toIso8601String(),
                'created_at' => $s->created_at?->toIso8601String(),
                'shared_with_client_at' => self::stamp($marks[$s->getKey()] ?? null),
                'recent_views' => (int) ($activity[$s->getKey()]->recent ?? 0),
                'visitors' => (int) ($activity[$s->getKey()]->visitors ?? 0),
            ];
        }

        return ApiResponse::success(['links' => (object) $links], 'Links retrieved.');
    }

    /** Mark a link as the one the client holds, or take the mark back. The link itself does not change. */
    public function shared(Request $request, AuditLogger $audit, string $project, string $report, string $share): JsonResponse
    {
        abort_unless($request->user()->hasPermission('reports.share'), 403);
        $on = (bool) $request->validate(['shared' => ['required', 'boolean']])['shared'];

        $owner = Report::query()->find($report);
        abort_if($owner === null, 404, 'Report not found.');
        $link = ReportShare::query()->where('report_id', $owner->getKey())->whereKey($share)->first();
        abort_if($link === null, 404, 'Link not found.');
        abort_if($link->revoked_at !== null, 409, 'A revoked link cannot be marked.');

        // Its own table: the link row is never written (Owner 20:40, the links are with the clients).
        $at = $on ? Carbon::now() : null;
        if ($at === null) {
            DB::table('report_share_client_marks')->where('share_id', $link->getKey())->delete();
        } else {
            DB::table('report_share_client_marks')->upsert(
                [['share_id' => $link->getKey(), 'tenant_id' => $link->tenant_id, 'marked_by' => $request->user()->getKey(), 'marked_at' => $at]],
                ['share_id'],
                ['marked_by', 'marked_at'],
            );
        }
        $audit->log(action: $on ? 'report.shared_link_marked_sent' : 'report.shared_link_unmarked_sent', entityType: ReportShare::class, entityId: (string) $link->getKey());

        return ApiResponse::success(['id' => (string) $link->getKey(), 'shared_with_client_at' => $at?->toIso8601String()], 'Link marked.');
    }

    /**
     * REPORT-LINK-INSIGHTS-001 — a link's opens in aggregates and anonymous labels (`ShareInsights`): no address, no browser string,
     * no identity. The same permission as the link's analytics.
     */
    public function insights(Request $request, ShareInsights $insights, string $project, string $report, string $share): JsonResponse
    {
        abort_unless($request->user()->hasPermission('reports.share'), 403);
        $owner = Report::query()->find($report);
        abort_if($owner === null, 404, 'Report not found.');
        $link = ReportShare::query()->where('report_id', $owner->getKey())->whereKey($share)->first();
        abort_if($link === null, 404, 'Link not found.');

        return ApiResponse::success($insights->for($link), 'Link insights.');
    }

    private static function stamp(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        return Carbon::parse((string) $value)->toIso8601String();
    }
}
