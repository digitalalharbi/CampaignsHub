<?php

declare(strict_types=1);

namespace App\Domains\Reports\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Notifications\Providers\ProviderRegistry;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportMailSchedule;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\ReportDeliveryAudienceGuard;
use App\Domains\Reports\Support\ReportMailAddressing;
use App\Domains\Reports\Support\ReportMailCadence;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * REPORT-MAIL-SCHEDULE-001 (Owner 2026-12-25 08:02 «… والجدولة كذلك») — a report's summary on a rhythm, to addresses the sender
 * chose (outside ones included, for a client report), with a button to one LIVE link of the report: a rhythm sends a new period each
 * time, so its button opens the link that moves with it. Set and removed here; sent by `reports:send-mail-schedules`.
 */
final class ReportMailScheduleController extends Controller
{
    /** A workspace's rhythms are bounded, so an address list cannot become a mailing list (OWNER_NOTIFICATIONS_RULES §8). */
    public const MAX_PER_WORKSPACE = 50;

    public function __construct(private readonly ProviderRegistry $providers) {}

    public function store(Request $request, AuditLogger $audit, ReportDeliveryAudienceGuard $guard, string $project, string $report): JsonResponse
    {
        abort_unless($request->user()->hasPermission('reports.export'), 403);
        $model = $this->find($report, $project);
        $data = $request->validate([
            'recipients' => ['required', 'array', 'min:1', 'max:20'],
            'recipients.*' => ['required', 'email:rfc', 'max:190'],
            'share_id' => ['required', 'string'],
            'cadence' => ['required', Rule::in(ReportMailSchedule::CADENCES)],
            'weekday' => ['nullable', 'integer', 'min:0', 'max:6', 'required_if:cadence,weekly'],
            'subject' => ['nullable', 'string', 'max:300'],
        ]);
        abort_unless($this->providers->isConfigured('email'), 422, __('api.report_send_unavailable'));
        $emails = array_values(array_unique(array_map(static fn (string $e): string => Str::lower(trim($e)), $data['recipients'])));
        $guard->assertDeliverable($model, $emails);

        $share = ReportShare::query()->where('report_id', $model->getKey())->whereKey($data['share_id'])->first();
        abort_if($share === null, 404, 'Link not found.');
        abort_if(ReportMailAddressing::urlOf($share) === null || ! $share->isActive(), 422, __('api.report_mail_link_unavailable'));
        abort_unless($share->isLive(), 422, __('api.report_mail_schedule_needs_live'));
        abort_if(ReportMailSchedule::query()->where('tenant_id', $model->tenant_id)->where('active', true)->count() >= self::MAX_PER_WORKSPACE,
            422, __('api.report_mail_schedule_limit'));

        $cadence = (string) $data['cadence'];
        $weekday = $cadence === 'weekly' ? (int) $data['weekday'] : null;
        $schedule = ReportMailSchedule::query()->create([
            'tenant_id' => $model->tenant_id, 'project_id' => $model->project_id, 'report_id' => $model->getKey(),
            'share_id' => $share->getKey(), 'recipients' => $emails, 'cadence' => $cadence, 'weekday' => $weekday,
            'locale' => app()->getLocale() === 'en' ? 'en' : 'ar', 'subject' => $data['subject'] ?? null,
            'created_by' => $request->user()->getKey(), 'active' => true,
            'next_run_at' => ReportMailCadence::next($cadence, $weekday, Carbon::now()),
        ]);

        $audit->log(action: 'report.mail_scheduled', entityType: Report::class, entityId: (string) $model->getKey(), after: [
            'schedule_id' => (string) $schedule->getKey(), 'cadence' => $cadence, 'recipients' => count($emails), 'share_id' => (string) $share->getKey(),
        ]);

        return ApiResponse::success(self::present($schedule), 'Report mail rhythm saved.', status: 201);
    }

    public function destroy(Request $request, AuditLogger $audit, string $project, string $report, string $schedule): JsonResponse
    {
        abort_unless($request->user()->hasPermission('reports.export'), 403);
        $model = $this->find($report, $project);
        $row = ReportMailSchedule::query()->where('report_id', $model->getKey())->whereKey($schedule)->first();
        abort_if($row === null, 404, 'Rhythm not found.');
        $row->delete();
        $audit->log(action: 'report.mail_schedule_removed', entityType: Report::class, entityId: (string) $model->getKey(), before: [
            'schedule_id' => $schedule, 'cadence' => $row->cadence, 'recipients' => count((array) $row->recipients),
        ]);

        return ApiResponse::success(null, 'Report mail rhythm removed.');
    }

    /**
     * A report's rhythms, as the dialog lists them.
     *
     * @return list<array<string, mixed>>
     */
    public static function forReport(Report $report): array
    {
        return ReportMailSchedule::query()->where('report_id', $report->getKey())->orderBy('created_at')->get()
            ->map(static fn (ReportMailSchedule $s): array => self::present($s))->values()->all();
    }

    /** @return array<string, mixed> */
    private static function present(ReportMailSchedule $s): array
    {
        $by = $s->created_by !== null ? User::query()->whereKey($s->created_by)->value('name') : null;

        return [
            'id' => (string) $s->getKey(),
            'cadence' => $s->cadence,
            'weekday' => $s->weekday,
            'recipients' => array_values((array) $s->recipients),
            'share_id' => (string) $s->share_id,
            'active' => $s->active,
            'next_run_at' => $s->next_run_at?->toIso8601String(),
            'last_run_at' => $s->last_run_at?->toIso8601String(),
            'last_result' => $s->last_result === null ? null : array_intersect_key((array) $s->last_result, array_flip(['at', 'state', 'reason', 'from', 'to'])),
            'created_by' => $by,
        ];
    }

    private function find(string $report, string $project): Report
    {
        $model = Report::query()->find($report);
        abort_if($model === null || (string) $model->project_id !== $project, 404, 'Report not found.');

        return $model;
    }
}
