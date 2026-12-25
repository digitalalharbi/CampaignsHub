<?php

declare(strict_types=1);

namespace App\Domains\Reports\Services;

use App\Domains\Projects\Lifecycle\LiveProjects;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportMailSchedule;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Support\ReportMailAddressing;
use App\Domains\Reports\Support\ReportMailCadence;
use App\Domains\Tenancy\Models\Membership;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/**
 * REPORT-MAIL-SCHEDULE-001 — the due rhythms of report summaries, each sent once for its period.
 *
 * A run is claimed before anything is sent (its `next_run_at` moves on in the same statement that reads it), and each address's
 * message is keyed to the rhythm and the period, so a repeated run never sends a second copy. What stops a rhythm, and only that:
 * the report or the link gone for good, or the person who set it no longer in the workspace. A paused link or a quiet period skips
 * that one run and says why; the rhythm stays.
 */
final class ReportMailScheduleRunner
{
    public function __construct(private readonly ReportSummaryMailer $mailer) {}

    /** @return int the rhythms that ran */
    public function runDue(?Carbon $now = null): int
    {
        $now ??= Carbon::now();
        $due = ReportMailSchedule::withoutGlobalScopes()
            ->where('active', true)
            ->whereIn('project_id', LiveProjects::idsQuery())
            ->whereNotNull('next_run_at')
            ->where('next_run_at', '<=', $now)
            ->orderBy('next_run_at')->limit(200)->get();

        $ran = 0;
        foreach ($due as $schedule) {
            if (! $this->claim($schedule, $now)) {
                continue;
            }
            try {
                $this->runOne($schedule, $now);
            } catch (Throwable $e) {
                report($e);
                $this->result($schedule, $now, ['state' => 'failed', 'reason' => 'could_not_compose']);
            }
            $ran++;
        }

        return $ran;
    }

    /** One run of one rhythm. */
    public function runOne(ReportMailSchedule $schedule, Carbon $now): void
    {
        $report = Report::withoutGlobalScopes()->find($schedule->report_id);
        $share = ReportShare::withoutGlobalScopes()->find($schedule->share_id);
        if ($report === null || $share === null || $share->revoked_at !== null) {
            $this->stop($schedule, $now, $report === null ? 'report_gone' : 'link_gone');

            return;
        }
        $sender = $this->sender($schedule);
        if ($sender === null) {
            $this->stop($schedule, $now, 'sender_gone');

            return;
        }
        $url = ReportMailAddressing::urlOf($share);
        if ($url === null || ! $share->isActive()) {
            // A paused or expired link: this run is skipped, never sent with a button that opens nothing.
            $this->result($schedule, $now, ['state' => 'skipped', 'reason' => 'link_inactive']);

            return;
        }

        $tenantId = (string) $report->tenant_id;
        $internal = ($report->audience ?? 'client') === 'internal';
        $recipients = [];
        $dropped = 0;
        foreach (array_values(array_unique(array_map(static fn ($e): string => Str::lower(trim((string) $e)), (array) $schedule->recipients))) as $email) {
            $member = ReportMailAddressing::memberOf($tenantId, $email);
            if ($internal && $member === null) {
                $dropped++; // An internal report reaches members only, every run (the guard of the send now, applied here per address).

                continue;
            }
            $recipients[] = ['email' => $email, 'member' => $member];
        }
        if ($recipients === []) {
            $this->result($schedule, $now, ['state' => 'skipped', 'reason' => 'internal_audience']);

            return;
        }

        $window = ReportMailCadence::window($schedule->cadence, $now);
        $ar = $schedule->locale !== 'en';
        $title = trim((string) ($schedule->subject ?? '')) !== '' ? trim((string) $schedule->subject) : (string) $report->name;
        $subject = $title.' : '.ReportMailCadence::word($schedule->cadence, $ar);
        $periodKey = 'report-schedule:'.$schedule->getKey().':'.$window[0]->toDateString();

        $results = $this->mailer->send($report, $share, $url, $sender, $recipients, $subject, $ar ? 'ar' : 'en', $window, $schedule->cadence, $periodKey);

        $counts = [];
        foreach ($results as $r) {
            $counts[$r['state']] = ($counts[$r['state']] ?? 0) + 1;
        }
        $reasons = array_values(array_unique(array_filter(array_map(static fn (array $r): ?string => $r['reason'], $results))));
        $this->result($schedule, $now, [
            'state' => ($counts['sending'] ?? 0) > 0 ? 'sent' : 'skipped',
            'reason' => ($counts['sending'] ?? 0) > 0 ? null : ($reasons[0] ?? null),
            'counts' => $counts, 'dropped' => $dropped,
            'from' => $window[0]->toDateString(), 'to' => $window[1]->toDateString(),
        ]);
    }

    /** Claim the run: move `next_run_at` on only if nobody else has. */
    private function claim(ReportMailSchedule $schedule, Carbon $now): bool
    {
        $next = ReportMailCadence::next($schedule->cadence, $schedule->weekday, $now);

        return DB::table('report_mail_schedules')->where('id', $schedule->getKey())->where('active', true)
            ->where('next_run_at', $schedule->getRawOriginal('next_run_at'))
            ->update(['next_run_at' => $next, 'last_run_at' => $now, 'updated_at' => $now]) === 1;
    }

    /** The person who set the rhythm, still an active member of the workspace: the summary is read with their reach. */
    private function sender(ReportMailSchedule $schedule): ?User
    {
        if ($schedule->created_by === null) {
            return null;
        }
        $user = User::query()->whereKey($schedule->created_by)->whereNull('disabled_at')->first();
        if ($user === null) {
            return null;
        }

        return Membership::query()->where('tenant_id', $schedule->tenant_id)->where('user_id', $user->getKey())->where('status', 'active')->exists()
            ? $user : null;
    }

    /** @param  array<string, mixed>  $result */
    private function result(ReportMailSchedule $schedule, Carbon $now, array $result): void
    {
        DB::table('report_mail_schedules')->where('id', $schedule->getKey())
            ->update(['last_result' => json_encode(['at' => $now->toIso8601String()] + $result), 'updated_at' => $now]);
    }

    private function stop(ReportMailSchedule $schedule, Carbon $now, string $reason): void
    {
        DB::table('report_mail_schedules')->where('id', $schedule->getKey())->update([
            'active' => false, 'next_run_at' => null, 'updated_at' => $now,
            'last_result' => json_encode(['at' => $now->toIso8601String(), 'state' => 'stopped', 'reason' => $reason]),
        ]);
    }
}
