<?php

declare(strict_types=1);

namespace App\Domains\Reports\Services;

use App\Domains\Notifications\External\Content\ExternalMode;
use App\Domains\Notifications\Mail\ReportSummaryMail;
use App\Domains\Notifications\Services\TransactionalMailer;
use App\Domains\Notifications\Support\MailLinkContext;
use App\Domains\Notifications\Support\OperationalDigestModel;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Support\ReportMailCadence;
use App\Domains\Reports\Support\ReportObjectives;
use App\Domains\Reports\Support\ReportPeriod;
use App\Domains\Tenancy\Context\TenantContext;
use App\Models\User;
use App\Support\PeriodLabel;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * REPORT-MAIL-SUMMARY-001 — a report sent by email now, in the summaries' layout, to members and to outside addresses alike.
 *
 * The figures are the project summary's own (`DailyDigest::buildRange` → `OperationalDigestModel::project`, the path every summary
 * takes), over the REPORT's period and narrowed to the REPORT's objective(s). Then everything a reader without an account must not
 * receive is taken out, for every recipient: the budget, the decisions, the connections, the follow-up and every link into the
 * product (`ExternalMode::digestModel`). The one link left is the report's own: the link the sender picked, which opens the creative
 * view. When that link withholds spend, so does the message: spend and every figure made from it.
 *
 * Nothing here changes a report, a link, a figure or the approved scheduled message: the summary is built beside them.
 */
final class ReportSummaryMailer
{
    /** Figures made from spend: withheld with spend when the link withholds it (the link's own rule, REPORT-SPEND-VISIBILITY-001). */
    private const FROM_SPEND = ['spend', 'cpl', 'cpc', 'cpm', 'cpi', 'cpa', 'roas'];

    /** Figures made from revenue. */
    private const FROM_REVENUE = ['revenue', 'roas', 'aov'];

    public function __construct(
        private readonly ReportSummarySource $source,
        private readonly TransactionalMailer $mailer,
        private readonly TenantContext $tenants,
    ) {}

    /**
     * The window the message speaks for: a fixed report's saved dates; a rolling report from its start to yesterday, a whole
     * day (OWNER_NOTIFICATIONS_RULES §2: a summary is never about a day still running). A report that began today reads today.
     *
     * @return array{0: Carbon, 1: Carbon}
     */
    public static function window(Report $report): array
    {
        $today = Carbon::parse(Carbon::now(ReportMailCadence::TIMEZONE)->toDateString());
        $start = $report->getAttribute('period_start');
        $end = $report->getAttribute('period_end');
        $from = $start !== null ? Carbon::parse($start)->startOfDay() : $today->copy()->subDays(7);
        $to = ReportPeriod::modeOfReport($report) === 'fixed' && $end !== null ? Carbon::parse($end)->endOfDay() : $today->copy()->subDay()->endOfDay();
        if ($to->greaterThan($today->copy()->endOfDay())) {
            $to = $today->copy()->endOfDay();
        }
        if ($to->lessThan($from)) {
            $to = $today->copy()->endOfDay();
        }
        if ($from->greaterThan($to)) {
            $from = $to->copy()->startOfDay();
        }

        return [$from, $to];
    }

    /**
     * The summary's view model, or null when the period has nothing to report (no spend, no impression) — then nothing is sent.
     * A schedule passes its rhythm's window and kind (REPORT-MAIL-SCHEDULE-001); a send now reads the report's own window.
     *
     * @param  array{0: Carbon, 1: Carbon}|null  $window
     * @return array<string, mixed>|null
     */
    public function model(Report $report, ReportShare $share, User $sender, string $locale = 'ar', ?array $window = null, ?string $kind = null): ?array
    {
        $tenantId = (string) $report->tenant_id;
        $projectId = (string) $report->project_id;
        [$from, $to] = $window ?? self::window($report);
        $days = max(1, (int) $from->copy()->startOfDay()->diffInDays($to->copy()->startOfDay()) + 1);
        $kind ??= $days <= 1 ? 'daily' : 'weekly';

        $this->tenants->setTenantId($tenantId);
        MailLinkContext::enterExternal($tenantId);
        try {
            $digest = $this->source->range($sender, $tenantId, [$projectId], $from, $to, $kind);
            $block = (array) (($digest['projects'] ?? [])[0] ?? []);
            if (($digest['sendable'] ?? false) !== true || $block === []) {
                return null;
            }
            $m = OperationalDigestModel::project($block, $locale, $days, $kind);
        } finally {
            MailLinkContext::forget();
            $this->tenants->forget();
        }

        // Outputs only, for every reader: the budget and its strip, decisions, connections and follow-up stay in the product.
        $m = ExternalMode::digestModel($m, $locale === 'ar');
        $m['budget'] = null;
        $m['cells'] = [];
        $m['actions'] = [];

        // The report's objective(s): a report about sales reads its sales block, not the project's every objective.
        $objectives = ReportObjectives::of($report);
        if ($objectives !== [] && ($m['groups'] ?? []) !== []) {
            $kept = array_values(array_filter((array) $m['groups'], static fn (array $g): bool => in_array((string) ($g['objective'] ?? ''), $objectives, true)));
            if ($kept !== []) {
                $m['groups'] = $kept;
                if (is_array($m['objective_paths'] ?? null) && count($kept) === 1) {
                    $m['objective_paths'] = null;
                }
            }
        }

        return $this->withholdForLink($m, $share);
    }

    /**
     * Send the summary to each address, once. Returns each address's outcome in the mail ledger's words.
     *
     * A schedule passes its window, kind and its own key for the period, so a run repeated for the same period never sends twice.
     *
     * @param  list<array{email: string, member: ?User}>  $recipients
     * @param  array{0: Carbon, 1: Carbon}|null  $window
     * @return array<string, array{state: string, reason: ?string}>
     */
    public function send(Report $report, ReportShare $share, string $url, User $sender, array $recipients, ?string $subject, string $locale = 'ar',
        ?array $window = null, ?string $kind = null, ?string $periodKey = null): array
    {
        $model = $this->model($report, $share, $sender, $locale, $window, $kind);
        $out = [];
        if ($model === null) {
            foreach ($recipients as $r) {
                $out[$r['email']] = ['state' => 'refused', 'reason' => 'no_delivery'];
            }

            return $out;
        }

        [$from, $to] = $window ?? self::window($report);
        $title = trim((string) ($subject ?? '')) !== '' ? trim((string) $subject) : (string) $report->name;
        $period = PeriodLabel::range($from, $to, $locale);
        $now = Carbon::now();

        foreach ($recipients as $r) {
            $email = Str::lower($r['email']);
            $member = $r['member'];
            // One press, one message: a second press inside the same minute is the same message, never a second copy.
            $who = substr(hash('sha256', $email.'|'.$share->getKey()), 0, 16);
            $key = $periodKey !== null ? $periodKey.':'.$who : 'report-summary:'.$report->getKey().':'.$who.':'.$now->format('YmdHi');
            $mail = new ReportSummaryMail($model, $title, $period, $url, $locale, $member !== null ? (string) $member->name : '', external: $member === null);
            $status = $this->mailer->queue(recipient: $email, mail: $mail, kind: 'scheduled_report', template: 'mail.report-summary', locale: $locale,
                tenantId: (string) $report->tenant_id, userId: $member === null ? null : (int) $member->getKey(), dedupKey: $key);

            // The report's own delivery history, keyed to the ledger row so the five-minute scheduled run never picks it up again.
            // A period already sent (a schedule's run repeated) wrote its row the first time; it is not written twice.
            if ($status !== 'already_sent') {
                DB::table('report_deliveries')->insert([
                    'id' => (string) Str::uuid(), 'tenant_id' => $report->tenant_id, 'schedule_id' => null, 'report_id' => $report->getKey(),
                    'channel' => 'email', 'recipient' => $email, 'format' => null, 'audience' => (string) ($report->getAttribute('audience') ?: 'client'),
                    // `queued` with a key, as the scheduled path leaves its rows: the ledger row named by the key holds the outcome from here.
                    'subject' => $title, 'status' => in_array($status, ['queued', 'sending', 'sent', 'already_sent'], true) ? 'queued' : 'suppressed',
                    'reason' => in_array($status, ['queued', 'sending', 'sent', 'already_sent'], true) ? null : $status,
                    'mail_dedup_key' => $key, 'created_at' => $now, 'updated_at' => $now,
                ]);
            }

            $out[$email] = in_array($status, ['queued', 'sending', 'sent', 'already_sent'], true)
                ? ['state' => 'sending', 'reason' => null]
                : ['state' => in_array($status, ['awaiting_credentials', 'failed'], true) ? 'failed' : 'refused', 'reason' => $status];
        }

        return $out;
    }

    /**
     * The link's own visibility, applied to the message: what the link withholds, the mail does not carry.
     *
     * @param  array<string, mixed>  $m
     * @return array<string, mixed>
     */
    private function withholdForLink(array $m, ReportShare $share): array
    {
        $drop = array_merge($share->hide_spend ? self::FROM_SPEND : [], $share->hide_revenue ? self::FROM_REVENUE : []);
        if ($drop === []) {
            return $m;
        }
        $keep = static fn (array $figures): array => array_values(array_filter($figures, static fn (array $f): bool => ! in_array((string) ($f['key'] ?? ''), $drop, true)));

        $m['kpis'] = $keep((array) ($m['kpis'] ?? []));
        foreach ((array) ($m['groups'] ?? []) as $i => $g) {
            $m['groups'][$i]['kpis'] = $keep((array) ($g['kpis'] ?? []));
            foreach ((array) ($g['platforms'] ?? []) as $j => $pf) {
                $m['groups'][$i]['platforms'][$j]['figures'] = $keep((array) ($pf['figures'] ?? []));
            }
        }
        foreach ((array) ($m['platforms'] ?? []) as $j => $pf) {
            $m['platforms'][$j]['figures'] = $keep((array) ($pf['figures'] ?? []));
        }
        if ($share->hide_spend) {
            $m['objective_paths'] = null;
            $m['spark'] = [];
            // The headline is spend for a project of several objectives; a link that withholds spend shows none in its place.
            if (in_array((string) ($m['headline']['key'] ?? ''), $drop, true)) {
                $m['headline'] = ['missing' => true] + (array) $m['headline'];
            }
            // A content card's reason quotes a ratio of spend («أعلى معدل العائد (54.21×)»): its name and cover stay, the ratio does not.
            foreach (['top', 'weak'] as $side) {
                foreach ((array) ($m['content'][$side] ?? []) as $k => $c) {
                    $m['content'][$side][$k]['reason'] = '';
                    $m['content'][$side][$k]['why'] = '';
                }
            }
        } elseif (in_array((string) ($m['headline']['key'] ?? ''), $drop, true)) {
            $m['headline'] = ['missing' => true] + (array) $m['headline'];
        }

        return $m;
    }
}
