<?php

declare(strict_types=1);

namespace App\Domains\Reports\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Notifications\Providers\ProviderRegistry;
use App\Domains\Notifications\Services\DigestScope;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\ReportDeliveryAudienceGuard;
use App\Domains\Reports\Services\ReportSummaryMailer;
use App\Domains\Reports\Services\ShareAnalytics;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Membership;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * REPORT-MAIL-NOW-001 (Owner 2026-12-25 01:29) and REPORT-MAIL-SUMMARY-001 (Owner 2026-12-25 08:02 «القالب وفق العادة كملخصات …
 * نقر لفتح تقرير رابط … ليس بالضرورة يكون عضو بالنظام»): send a report by email now, once.
 *
 * The message is the summaries' layout for the report's period and objective, with one button that opens a link of the report the
 * sender picks (`ReportSummaryMailer`). It reaches members whose reach includes the project and outside addresses alike: an outside
 * reader receives the outputs and the link, never an account, a route into the product or the budget. An INTERNAL report still goes to
 * members only (`ReportDeliveryAudienceGuard`). No link, figure, report or approved message is changed by a send.
 */
final class ReportMailController extends Controller
{
    public function __construct(private readonly DigestScope $scope, private readonly ProviderRegistry $providers) {}

    /** The people and links this report can be sent with, and whether mail is ready. */
    public function options(Request $request, string $project, string $report): JsonResponse
    {
        abort_unless($request->user()->hasPermission('reports.export'), 403);
        $model = $this->find($report, $project);
        $tenantId = (string) $model->tenant_id;

        $people = User::query()
            ->whereHas('memberships', fn ($q) => $q->where('tenant_id', $tenantId)->where('status', 'active')
                ->whereIn('portal', [Portal::App->value, Portal::Agency->value]))
            ->whereNull('disabled_at')->orderBy('name')->get(['id', 'uuid', 'name', 'email'])
            ->filter(fn (User $u) => in_array((string) $model->project_id, $this->scope->projectIdsFor($u, $tenantId), true))
            ->map(fn (User $u) => ['id' => (string) $u->uuid, 'name' => (string) $u->name, 'email' => (string) $u->email, 'is_self' => $u->getKey() === $request->user()->getKey()])
            ->values();

        return ApiResponse::success([
            'members' => $people,
            'links' => $this->links($model),
            'mail_ready' => $this->providers->isConfigured('email'),
            'outside_allowed' => ($model->audience ?? 'client') !== 'internal',
            'ready' => $model->status === 'completed' || ! empty(((array) ($model->config ?? []))['live']),
        ], 'Mail options retrieved.');
    }

    /** Send the summary to each address now, with the chosen link; answers each address's outcome. */
    public function send(Request $request, AuditLogger $audit, ReportDeliveryAudienceGuard $guard, ReportSummaryMailer $mailer, string $project, string $report): JsonResponse
    {
        abort_unless($request->user()->hasPermission('reports.export'), 403);
        $model = $this->find($report, $project);
        $data = $request->validate([
            'recipients' => ['required', 'array', 'min:1', 'max:20'],
            'recipients.*' => ['required', 'email:rfc', 'max:190'],
            'subject' => ['nullable', 'string', 'max:300'],
            'share_id' => ['required', 'string'],
        ]);
        abort_unless($this->providers->isConfigured('email'), 422, __('api.report_send_unavailable'));
        $emails = array_values(array_unique(array_map(static fn (string $e): string => Str::lower(trim($e)), $data['recipients'])));
        $guard->assertDeliverable($model, $emails);

        // The link the button opens: one of THIS report's, open now, whose address can be read back. A paused or revoked link is refused.
        $share = ReportShare::query()->where('report_id', $model->getKey())->whereKey($data['share_id'])->first();
        abort_if($share === null, 404, 'Link not found.');
        $url = $this->urlOf($share);
        abort_if($url === null || ! $share->isActive(), 422, __('api.report_mail_link_unavailable'));

        $tenantId = (string) $model->tenant_id;
        $recipients = array_map(fn (string $email): array => ['email' => $email, 'member' => $this->memberOf($tenantId, $email)], $emails);
        $results = $mailer->send($model, $share, $url, $request->user(), $recipients, $data['subject'] ?? null, app()->getLocale() === 'en' ? 'en' : 'ar');

        $audit->log(action: 'report.mailed_now', entityType: Report::class, entityId: (string) $model->getKey(), after: [
            'recipients' => count($emails),
            'outside' => count(array_filter($recipients, static fn (array $r): bool => $r['member'] === null)),
            'share_id' => (string) $share->getKey(),
        ]);

        return ApiResponse::success(['results' => array_map(static fn (string $email): array => ['email' => $email] + ($results[$email] ?? ['state' => 'failed', 'reason' => null]), $emails)], 'Report mail handed over.');
    }

    /**
     * The report's open links, each with whether its address can be put in a message, its views, and the «with the client» mark.
     *
     * @return list<array<string, mixed>>
     */
    private function links(Report $report): array
    {
        $shares = ReportShare::query()->where('report_id', $report->getKey())->whereNull('revoked_at')->orderByDesc('created_at')->get();
        $marked = DB::table('report_share_client_marks')->whereIn('share_id', $shares->pluck('id'))->pluck('marked_at', 'share_id');
        // Page opens by people, as the list counts them (REPORT-LINK-VIEWS-ONE-COUNT-001): not a part fetch, not a crawler.
        $views = ShareAnalytics::humanOnly(DB::table('report_share_access_logs')->whereIn('share_id', $shares->pluck('id'))->where('action', 'view')->whereNull('detail'))
            ->selectRaw('share_id, count(*) as n')->groupBy('share_id')->pluck('n', 'share_id');

        return $shares->filter(fn (ReportShare $s): bool => $s->isActive())->map(fn (ReportShare $s): array => [
            'id' => (string) $s->getKey(),
            'mode' => $s->isLive() ? 'live' : 'snapshot',
            'available' => $s->token_encrypted !== null,
            'with_client' => isset($marked[(string) $s->getKey()]),
            'views' => (int) ($views[(string) $s->getKey()] ?? 0),
            'trace_mark' => (string) ($s->trace_mark ?? ''),
            'created_at' => $s->created_at?->toIso8601String(),
        ])->values()->all();
    }

    private function urlOf(ReportShare $share): ?string
    {
        if ($share->revoked_at !== null || $share->token_encrypted === null) {
            return null;
        }
        try {
            return ShareService::urlFor(Crypt::decryptString((string) $share->token_encrypted));
        } catch (\Throwable) {
            return null;
        }
    }

    /** The member behind this address: app or agency, active, in THIS tenant, whose reach includes this report's project. */
    private function memberOf(string $tenantId, string $email): ?User
    {
        $user = User::query()->whereRaw('lower(email) = ?', [$email])->first();
        if ($user === null) {
            return null;
        }
        $active = Membership::query()->where('tenant_id', $tenantId)->where('user_id', $user->getKey())->where('status', 'active')
            ->whereIn('portal', [Portal::App->value, Portal::Agency->value])->exists();

        return $active ? $user : null;
    }

    private function find(string $report, string $project): Report
    {
        $model = Report::query()->find($report);
        abort_if($model === null || (string) $model->project_id !== $project, 404, 'Report not found.');

        return $model;
    }
}
