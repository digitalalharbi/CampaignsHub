<?php

declare(strict_types=1);

namespace App\Domains\Reports\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Notifications\Providers\ProviderRegistry;
use App\Domains\Notifications\Services\DigestScope;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Services\ReportDeliveryAudienceGuard;
use App\Domains\Reports\Services\ScheduledReportMailer;
use App\Domains\Tenancy\Enums\Portal;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * REPORT-MAIL-NOW-001 (Owner 2026-12-25 01:29 «الارسال بالبريد يقول غير متاح») — send a report by email now, through the path
 * scheduled reports already take: a `report_deliveries` row per recipient, mailed by `ScheduledReportMailer` in the approved
 * «scheduled report» message. Nothing about that mailer, its message or its rules changes; this only asks it now instead of in
 * five minutes.
 *
 * Who may receive it is the mailer's own rule: a member of this workspace whose reach includes the report's project; anyone else
 * only when the platform allows outside recipients (`reports.schedule_mail.outside_recipients`), and then with a new link of
 * their own (spend and campaign names hidden). Existing links are not read or changed.
 */
final class ReportMailController extends Controller
{
    public function __construct(private readonly DigestScope $scope, private readonly ProviderRegistry $providers) {}

    /** The people this report can be sent to, whether mail is ready, and whether outside addresses are allowed. */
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
            'mail_ready' => $this->providers->isConfigured('email'),
            'outside_allowed' => config('reports.schedule_mail.outside_recipients') === true && ($model->audience ?? 'client') !== 'internal',
            'ready' => $model->status === 'completed',
        ], 'Mail options retrieved.');
    }

    /** Queue one delivery per address and hand them to the mailer now; answers each address's outcome. */
    public function send(Request $request, AuditLogger $audit, ReportDeliveryAudienceGuard $guard, ScheduledReportMailer $mailer, string $project, string $report): JsonResponse
    {
        abort_unless($request->user()->hasPermission('reports.export'), 403);
        $model = $this->find($report, $project);
        $data = $request->validate([
            'recipients' => ['required', 'array', 'min:1', 'max:20'],
            'recipients.*' => ['required', 'email:rfc', 'max:190'],
            'subject' => ['nullable', 'string', 'max:300'],
        ]);
        abort_unless($this->providers->isConfigured('email'), 422, __('api.report_send_unavailable'));
        $emails = array_values(array_unique(array_map(static fn (string $e): string => Str::lower(trim($e)), $data['recipients'])));
        $guard->assertDeliverable($model, $emails);

        $now = Carbon::now();
        $ids = [];
        foreach ($emails as $email) {
            $id = (string) Str::uuid();
            $ids[$email] = $id;
            DB::table('report_deliveries')->insert([
                'id' => $id, 'tenant_id' => $model->tenant_id, 'schedule_id' => null, 'report_id' => $model->getKey(),
                'channel' => 'email', 'recipient' => $email, 'format' => null, 'audience' => $model->audience ?? 'client',
                'subject' => $data['subject'] ?? $model->name, 'status' => 'queued', 'created_at' => $now, 'updated_at' => $now,
            ]);
        }
        $audit->log(action: 'report.mailed_now', entityType: Report::class, entityId: (string) $model->getKey(), after: ['recipients' => count($emails)]);

        // The report is ready: the mailer reads it now. Not ready yet: the five-minute run sends it once it is.
        if ($model->status === 'completed') {
            $mailer->sendReady();
        }

        $rows = DB::table('report_deliveries')->whereIn('id', array_values($ids))->get(['id', 'recipient', 'status', 'reason', 'mail_dedup_key'])->keyBy('id');

        return ApiResponse::success(['results' => array_map(function (string $email, string $id) use ($rows): array {
            $row = $rows->get($id);
            $status = $row === null ? 'failed' : (string) $row->status;

            return [
                'email' => $email,
                // Handed to the mail ledger, or waiting for the report to finish: both are on their way.
                'state' => in_array($status, ['queued', 'sending', 'sent'], true) ? 'sending' : ($status === 'suppressed' ? 'refused' : 'failed'),
                'reason' => $row?->reason,
            ];
        }, array_keys($ids), array_values($ids))], 'Report mail handed over.');
    }

    private function find(string $report, string $project): Report
    {
        $model = Report::query()->find($report);
        abort_if($model === null || (string) $model->project_id !== $project, 404, 'Report not found.');

        return $model;
    }
}
