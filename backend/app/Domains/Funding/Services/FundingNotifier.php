<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\ClientWorkspaces\Services\NameKey;
use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Support\BudgetFx;
use App\Domains\Funding\Support\FundingDisclaimer;
use App\Domains\Funding\Support\FundingMoney;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Services\DeliveryState;
use App\Domains\Metrics\Spend\SpendLedger;
use App\Domains\Notifications\Control\WorkspaceReplyTo;
use App\Domains\Notifications\Models\AppNotification;
use App\Domains\Notifications\Services\NotificationDispatcher;
use App\Domains\Projects\Access\ProjectAbilities;
use App\Domains\Projects\Access\ProjectCapability;
use App\Domains\Projects\Lifecycle\LiveProjects;
use App\Domains\Projects\Models\Project;
use App\Domains\Projects\Models\ProjectMembership;
use App\Domains\Tenancy\Models\Membership;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/**
 * FIN-LOOP-001 — tells the people who act on a project budget, so nobody has to chase anybody.
 *
 *  - «أُضيفت ميزانية» → the project manager and the project's team: the money is there, start or carry on.
 *  - «قرّبت تخلص» (remaining under the line, default 2,000 SAR, or under 7 days at the real pace)
 *    → the project manager (talks to the client), the workspace administrators and finance (records the renewal).
 *  - «تجاوزت الميزانية» → the same two.
 *
 * Every notice names the client, the figure in SAR, the day the spend was last read, the next step and
 * who takes it — and nothing about anyone's fault. Each state is said ONCE per cycle (the number of
 * approved amounts, `funding_notices`); a renewal starts a new cycle and closes the open notices of the
 * old one. Delivery goes through `NotificationDispatcher`, so each person's switches, importance, quiet
 * hours and the hourly ceiling apply as for every other message.
 *
 * Recipients are agency staff who reach the client and the project by THEIR OWN membership scope, and who
 * hold the money capability on the project — the rule the mail half (SpendAudience) already applies. A failure to notify never undoes the money it is about.
 */
final class FundingNotifier
{
    public const TYPE = 'project_budget';

    /** The mail shell's «used against the whole» bar (`AlertMailItem::viz` shape). */
    private const VIZ = 'pace';

    /** The mail shell's «before → now» bar (`AlertMailItem::viz` shape). */
    private const VIZ_BEFORE_NOW = 'before_now';

    public function __construct(
        private readonly FundingBalance $balance,
        private readonly NotificationDispatcher $dispatcher,
        private readonly ProjectAbilities $abilities,
        private readonly FundingMonth $months,
        private readonly FundingPlan $plans,
    ) {}

    /**
     * An amount was added: close the old cycle's warnings and tell the people who spend it.
     *
     * `$cycle` is the count of amounts INCLUDING this one, taken inside the transaction that added it, so
     * two quick top-ups each announce their own cycle instead of both reading the later count.
     */
    public function added(FundingPayment $payment, ?int $actorId, int $cycle): int
    {
        try {
            if (! LiveProjects::isLive((string) $payment->project_id)) {
                return 0; // PROJECT-LIFECYCLE-001
            }
            $funding = ProjectFunding::query()->where('project_id', $payment->project_id)->firstOrFail();
            $this->closeOpen($funding);

            if (! $this->claim($funding, $cycle, 'added', null)) {
                return 0;
            }
            // BUDGET-ADD-WORDING-001 — the notice names the amount added and the remaining before and after it.
            $figures = $this->balance->of($funding) + [
                'added_amount' => (float) $payment->amount_sar,
                'added_before' => $payment->remaining_before === null ? null : (float) $payment->remaining_before,
            ];
            $users = $this->audience($funding, ['manager', 'team'], $actorId);

            return $this->send($funding, $users, 'added', $figures, $cycle);
        } catch (Throwable $e) {
            report($e);

            return 0;
        }
    }

    /**
     * FIN-ADD-NEW-CLIENT-001 — finance added a budget for a client or project that did not exist yet, so both were created
     * with it. The workspace administrators (and the client's owner, when there is one) are told WHO added it and what is
     * left: link the ad accounts and finish the setup. Once per project; a failed notice never undoes the budget.
     */
    public function setupNeeded(FundingPayment $payment, ?User $actor, bool $newClient): int
    {
        try {
            $funding = ProjectFunding::query()->where('project_id', $payment->project_id)->firstOrFail();
            $users = $this->audience($funding, ['admin', 'manager'], $actor?->id === null ? null : (int) $actor->id);
            if ($users === []) {
                return 0;
            }
            $clientName = (string) (ClientWorkspace::query()->find($funding->client_workspace_id)->name ?? '');
            $projectName = (string) (Project::query()->find($funding->project_id)->name ?? '');
            $label = self::label($projectName, $clientName);
            $who = trim((string) ($actor->name ?? '')) ?: 'المالية';
            $whoEn = trim((string) ($actor->name ?? '')) ?: 'Finance';
            $amount = (float) $payment->amount_sar > 0 ? FundingMoney::format((float) $payment->amount_sar, 'SAR', 0) : null;

            $sent = $this->toEach((string) $funding->tenant_id, $users, fn (User $user, array $cc): ?AppNotification => $this->dispatcher->dispatch([
                'tenant_id' => $funding->tenant_id, 'user_id' => (int) $user->id,
                'client_workspace_id' => $funding->client_workspace_id, 'project_id' => $funding->project_id,
                'type' => 'project_budget', 'severity' => 'warning',
                'title_ar' => ($newClient ? 'عميل جديد بميزانية: ' : 'مشروع جديد بميزانية: ').$label,
                'title' => ($newClient ? 'New client with a budget: ' : 'New project with a budget: ').$label,
                'message_ar' => implode("\n", array_filter([
                    "أضافه {$who} من الميزانيات".($amount !== null ? " · {$amount}" : ''),
                    $projectName,
                    'الخطوة: اربط حسابات الإعلانات وأكمل إعداد المشروع — مدير المساحة',
                ])),
                'message' => implode("\n", array_filter([
                    "Added by {$whoEn} from Budgets".($amount !== null ? " · {$amount}" : ''),
                    $projectName,
                    'Next: link the ad accounts and finish the project setup — workspace admin',
                ])),
                'source' => 'funding', 'entity_type' => 'funding:setup', 'entity_id' => $funding->project_id,
                'dedup_extra' => 'setup',
                'action_url' => '/projects/'.$funding->project_id.'/integrations',
                'cc' => $cc,
            ]));

            return $sent;
        } catch (Throwable $e) {
            report($e);

            return 0;
        }
    }

    /**
     * After the spend is re-read: say «running low» or «over», once per cycle.
     *
     * Decided under the same per-project lock that adding an amount holds, so a renewal committing at
     * this moment is either fully before (new cycle, new balance) or fully after (its own commit closes
     * what this raised) — never a «low» about money that was just topped up.
     */
    public function evaluate(ProjectFunding $funding): int
    {
        // PROJECT-LIFECYCLE-001 — no budget notice for an archived or deleted project.
        if ($funding->payment_method !== 'prepaid' || ! LiveProjects::isLive((string) $funding->project_id)) {
            return 0;
        }

        /*
         * BUDGET-PERFORMANCE-OPEN-001 — Owner 2026-12-04: «ميزانيات مفتوحة غير محددة وفق النتائج … على الأداء». An open budget run on
         * results has no amount to run low, pass or be chased for: no budget notice of any kind. Its spend is still counted.
         */
        if ($funding->onPerformance()) {
            return 0;
        }

        // BUDGET-MODES-001 — a credit budget has no balance to run low: it has a ceiling (if any) and a month to invoice.
        $credit = $funding->payment_mode === 'credit';

        /*
         * QUIET-7D-BUDGET-001 — Owner 2026-12-02: «لا ترسل أي إيميل لحملة تجاوزت 7 أيام منتهية الميزانية، لا يوجد نشاط ولا صرف».
         * A project that spent nothing in the last seven days (today and the six before, Riyadh) gets no budget notice at all —
         * not «انتهت», not «قرّبت تخلص», not a step, not a plan warning. The one exception is the monthly «جاهز للفوترة» of a
         * credit budget: a month that had spend is still invoiced after its campaigns stop.
         */
        if (! $this->spentWithin($funding, DeliveryState::DAYS)) {
            return $credit ? $this->invoice($funding) : 0;
        }

        $sent = $credit ? $this->ceiling($funding) + $this->invoice($funding) : $this->strict($funding) + $this->balanceState($funding) + $this->steps($funding) + $this->chase($funding);

        return $sent + $this->plan($funding);
    }

    /** QUIET-7D-BUDGET-001 — did this budget's own spend rows move in the last `$days` days (Riyadh, today included)? */
    private function spentWithin(ProjectFunding $funding, int $days): bool
    {
        $from = Carbon::today('Asia/Riyadh')->subDays($days - 1)->toDateString();

        return DB::table('funding_spend_days')->where('project_id', $funding->project_id)
            ->where('spend_date', '>=', $from)
            ->where(static fn ($q) => $q->where('original_amount', '>', 0)->orWhere('amount_sar', '>', 0))
            ->exists();
    }

    /*
     * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
     * FINANCE-CHASE-001 — Owner 2026-12-02: «كيف أجبر المحاسب المالي يرجع للنظام ويضيف ميزانية العميل».
     *
     * The campaigns team launches on the project managers' email approval; finance records the approved budget afterwards — or
     * forgets. While money is going out TODAY and the recorded budget is used up (or there is none at all), finance is told,
     * again and again, until the amount is recorded:
     *
     *   - To: the finance members (the `funding.manage` holders who are not the workspace's administrators); CC: the workspace
     *     administrators. With no finance member, the administrators themselves are told, and nobody is copied.
     *   - Subject «كامبينز هَب — مهم: أضف ميزانية للعميل {العميل}»: the spend today so far, the budget and its remaining, the
     *     reminder's number, how much more went out since the first reminder, the responsibility note and the one button —
     *     «أضف الميزانية الآن» — straight to the budget's «add» step.
     *   - When: only while money is going out (spend recorded TODAY, Riyadh), between 08:00 and 22:00 Riyadh, at most once
     *     every two hours, and only when the spend grew since the last reminder (a campaign stopped at noon is not chased).
     *   - How many (NO-BUDGET-REMINDER-CAP-001, Owner 2026-12-04): at most three on the first day, then one on a later day the
     *     spend goes on, then none — «اجعل له حد ثلاث تذكيرات، ثم اليوم التالي مرة، وبعدها لا تذكر». The count is per episode:
     *     an amount recorded is a new cycle and a new episode; a project that spent nothing for a whole week before today starts
     *     a new one on its relaunch.
     *   - Until: an amount is recorded (a new cycle ends it and resolves its bell entries), the spend stops, or the cap is reached.
     *   - Mandatory: sent as `urgent`, so no switch, rhythm, importance or quiet hour holds it back.
     *
     * This is the ONE message about spend with no budget. The daily «صرف بدون ميزانية» (BUDGET-UNFUNDED-001) read the last seven
     * days, so a project stopped for four days was still mailed, and its «once a day» was the dispatcher's 60-minute window, so it
     * went out every hour (Tamayoz, 50 mails in three days). It is retired, and the scan's «مشروع يصرف بلا ميزانية» opens its task
     * without a mail ({@see \App\Domains\Notifications\Internal\InternalScan}).
     * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
     */

    /** Hours between two reminders about the same budget. */
    public const CHASE_EVERY_HOURS = 2;

    /** NO-BUDGET-REMINDER-CAP-001 — reminders on the first day of an episode; then one more on a later day, then none. */
    public const CHASE_FIRST_DAY_MAX = 3;

    /** The reminders' day, Riyadh: from 08:00 to before 22:00. */
    public const CHASE_FROM_HOUR = 8;

    public const CHASE_UNTIL_HOUR = 22;

    /** A reminder after the first is sent only when at least this much more (SAR) went out since the last one. */
    public const CHASE_MIN_GROWTH = 1.0;

    /** The chase of a prepaid budget that is used up, or no longer covers one day of spend, while its campaigns spend today. */
    private function chase(ProjectFunding $funding, ?Carbon $now = null): int
    {
        $now = ($now ?? Carbon::now('Asia/Riyadh'))->copy()->setTimezone('Asia/Riyadh');
        if (! self::chaseHour($now)) {
            return 0;
        }
        $decision = DB::transaction(function () use ($funding, $now): ?array {
            DB::select('select pg_advisory_xact_lock(hashtext(?))', ['funding:'.$funding->project_id]);
            $cycle = $this->cycle($funding);
            if ($cycle === 0) {
                return null; // no amount at all: the unfunded chase speaks for it
            }
            $f = $this->balance->of($funding);
            $today = (float) ($f['spent_today'] ?? 0);
            if ($f['remaining'] === null || $today <= 0 || (float) $f['remaining'] > self::dayOfSpend($f)) {
                return null;
            }
            // FIN-ADD-QUIET-001 — an amount recorded under one day of spend is not chased for its opening: finance has just
            // recorded it. The spend must take half of it, or all of it; a budget that opened with more than a day is chased the
            // moment it no longer has one (Fursato, FINANCE-CHASE-DAY-001).
            $opened = $this->openedRemaining($funding);
            if ((float) $f['remaining'] > 0 && $opened !== null && $opened <= self::dayOfSpend($f) && (float) $f['remaining'] > $opened / 2) {
                return null;
            }
            $claim = $this->chaseClaim($funding, $cycle, (float) $f['remaining'], $now);

            return $claim === null ? null : [$claim, $f, $cycle];
        });
        if ($decision === null) {
            return 0;
        }
        [$claim, $f, $cycle] = $decision;

        return $this->sendChase($funding, $cycle, $claim, [
            'funded' => true,
            'approved' => (float) $f['approved'],
            'spent' => (float) $f['spent'],
            'remaining' => (float) $f['remaining'],
            'today' => (float) $f['spent_today'],
            'as_of' => $f['last_spend_day'],
        ]);
    }

    /**
     * FINANCE-CHASE-001 — the chase of a live project that spends TODAY with no budget recorded at all (no budget, a deleted
     * one, or one never given a payment method). Run per workspace by `funding:refresh`.
     */
    public function chaseUnfunded(string $tenantId, ?Carbon $now = null): int
    {
        $now = ($now ?? Carbon::now('Asia/Riyadh'))->copy()->setTimezone('Asia/Riyadh');
        if (! self::chaseHour($now)) {
            return 0;
        }
        $today = Carbon::parse($now->toDateString());
        $q = DB::table('daily_metrics')->where('daily_metrics.tenant_id', $tenantId)->where('daily_metrics.metric_key', 'spend')
            ->whereNotIn('daily_metrics.source_type', ['estimated', 'modeled'])
            ->where('daily_metrics.metric_date', $today->toDateString())
            ->whereRaw('COALESCE(daily_metrics.original_amount, daily_metrics.value) > 0')
            ->whereIn('daily_metrics.project_id', LiveProjects::idsQuery())
            ->whereNotExists(static fn ($b) => $b->from('project_funding as pf')->whereColumn('pf.project_id', 'daily_metrics.project_id')
                ->whereNull('pf.voided_at')->where('pf.payment_method', '!=', 'unset'));
        BoundAccountVisibility::apply($q, 'daily_metrics');

        $sent = 0;
        foreach ($q->distinct()->pluck('daily_metrics.project_id')->all() as $projectId) {
            try {
                $project = Project::query()->find($projectId);
                if ($project === null) {
                    continue;
                }
                $ghost = new ProjectFunding(['tenant_id' => $tenantId, 'client_workspace_id' => $project->client_workspace_id, 'project_id' => $projectId]);
                $todaySpend = $this->sarSpend((string) $projectId, $today, $today);
                if ($todaySpend <= 0) {
                    continue; // a currency with no rate: no figure to chase with, never a guessed one
                }
                $spent7 = $this->sarSpend((string) $projectId, $today->copy()->subDays(DeliveryState::DAYS - 1), $today);
                // With no budget there is no remaining: the reminder keeps −(today's spend), which only grows within the day.
                $claim = DB::transaction(function () use ($ghost, $todaySpend, $now): ?array {
                    DB::select('select pg_advisory_xact_lock(hashtext(?))', ['funding:'.$ghost->project_id]);

                    return $this->chaseClaim($ghost, 0, -$todaySpend, $now);
                });
                if ($claim === null) {
                    continue;
                }
                $claim['since'] = $claim['n'] > 1 ? $this->sarSpend((string) $projectId, Carbon::parse($claim['first_day']), $today) : 0.0;
                $sent += $this->sendChase($ghost, 0, $claim, [
                    'funded' => false, 'approved' => 0.0, 'spent' => $spent7, 'remaining' => -$spent7, 'today' => $todaySpend, 'as_of' => $today->toDateString(),
                ]);
            } catch (Throwable $e) {
                report($e);
            }
        }

        return $sent;
    }

    /**
     * FINANCE-CHASE-001 — while the chase runs (money out today, inside its hours) a finance member is told by the chase alone,
     * not also by «تجاوزت الميزانية — الحملات شغّالة»: one message about one task. The project's managers
     * and administrators keep theirs.
     *
     * @param  list<User>  $users
     * @return list<User>
     */
    private function withoutChased(ProjectFunding $funding, array $users, float $spentToday): array
    {
        if ($spentToday <= 0 || ! self::chaseHour(Carbon::now('Asia/Riyadh'))) {
            return $users;
        }
        $to = array_map(static fn (User $u): int => (int) $u->id, $this->chaseAudience($funding)['to']);
        $keep = array_map(static fn (User $u): int => (int) $u->id, $this->audience($funding, ['manager', 'pm', 'admin'], null));

        return array_values(array_filter($users, static fn (User $u): bool => ! in_array((int) $u->id, $to, true) || in_array((int) $u->id, $keep, true)));
    }

    /**
     * FINANCE-CHASE-DAY-001 — Owner 2026-12-02 (Fursato: 68.96 ر.س left of 6,708, campaigns stopped, to be relaunched on the project
     * managers' approval: «إذا صرفت أبي يوصل للمالية التنبيه مثل 1k»). A budget is chased once its remaining no longer covers one day
     * of spend — the larger of the last seven days' daily average, the last three days' and today's own spend — not only once it
     * is under zero. A relaunch on a nearly-spent budget reaches finance with its first riyal, not after the remainder is gone.
     *
     * @param  array<string, mixed>  $f  {@see FundingBalance::of()}
     */
    private static function dayOfSpend(array $f): float
    {
        return max(0.0, (float) ($f['pace_per_day'] ?? 0), (float) ($f['pace_3d'] ?? 0), (float) ($f['spent_today'] ?? 0));
    }

    /**
     * True while the finance chase speaks for this budget: money out today, in the chase's hours, and the remaining no more than
     * one day of spend ({@see chase()}).
     *
     * @param  array<string, mixed>  $f
     */
    private static function chasing(array $f): bool
    {
        return (float) ($f['spent_today'] ?? 0) > 0 && $f['remaining'] !== null && (float) $f['remaining'] <= self::dayOfSpend($f)
            && self::chaseHour(Carbon::now('Asia/Riyadh'));
    }

    /** FINANCE-CHASE-001 — the reminders' hours, Riyadh. */
    public static function chaseHour(Carbon $now): bool
    {
        $h = (int) $now->copy()->setTimezone('Asia/Riyadh')->hour;

        return $h >= self::CHASE_FROM_HOUR && $h < self::CHASE_UNTIL_HOUR;
    }

    /**
     * Claims the next reminder of this cycle, or says why not: the last one was under two hours ago, or nothing more went out
     * since it. Called inside the project's advisory lock, so two runs never both claim. The row keeps the remaining (−spend
     * for a project with no budget) the reminder was sent at, which is what «spent since the first reminder» is measured from.
     *
     * NO-BUDGET-REMINDER-CAP-001 — and the episode's cap: three on its first day, one on a later day, then nothing. `final` is
     * true for the reminder after which no other is sent.
     *
     * @return array{n: int, first_remaining: float, first_day: string, state: string, final: bool}|null
     */
    private function chaseClaim(ProjectFunding $funding, int $cycle, float $remaining, Carbon $now): ?array
    {
        $today = $now->toDateString();
        $previous = $this->episode($funding, $cycle);
        $last = $previous->last();
        if ($last !== null) {
            $lastAt = Carbon::parse((string) $last->created_at)->setTimezone('Asia/Riyadh');
            // A whole quiet week before today ends the episode: the relaunch is new news, told afresh.
            if ($lastAt->toDateString() < $now->copy()->subDays(DeliveryState::DAYS)->toDateString() && ! $this->spentBefore((string) $funding->project_id, $now)
                && $this->claim($funding, $cycle, 'chase_reset:'.$today, null)) {
                $previous = collect();
                $last = null;
            }
        }
        if ($last !== null) {
            $lastAt = Carbon::parse((string) $last->created_at)->setTimezone('Asia/Riyadh');
            if ($lastAt->gt($now->copy()->subMinutes(self::CHASE_EVERY_HOURS * 60 - 5))) {
                return null;
            }
            // Within the same Riyadh day the spend must have grown since the last reminder (a campaign stopped at noon is not
            // chased all afternoon). On a new day, spend recorded today is itself new money.
            if ($lastAt->toDateString() === $today && $last->remaining !== null && $remaining > (float) $last->remaining - self::CHASE_MIN_GROWTH) {
                return null;
            }
            // The cap: once a later day has had its one reminder the episode is over; the first day takes three at most.
            $days = $previous->map(static fn (object $r): string => Carbon::parse((string) $r->created_at)->setTimezone('Asia/Riyadh')->toDateString())->unique()->values();
            if ($days->count() >= 2 || ($days->first() === $today && $previous->count() >= self::CHASE_FIRST_DAY_MAX)) {
                return null;
            }
        }
        $state = 'chase:'.$now->format('Y-m-d:H');
        if (! $this->claim($funding, $cycle, $state, $remaining)) {
            return null;
        }
        $first = $previous->first();
        $firstDay = $first !== null ? Carbon::parse((string) $first->created_at)->setTimezone('Asia/Riyadh')->toDateString() : $today;

        return [
            'n' => $previous->count() + 1,
            'first_remaining' => $first !== null && $first->remaining !== null ? (float) $first->remaining : $remaining,
            'first_day' => $firstDay,
            'state' => $state,
            'final' => $firstDay !== $today,
        ];
    }

    /**
     * NO-BUDGET-REMINDER-CAP-001 — the reminders of this cycle's current episode, oldest first: those after its latest
     * `chase_reset:` mark (a relaunch after a quiet week), or all of them.
     *
     * @return Collection<int, \stdClass>
     */
    private function episode(ProjectFunding $funding, int $cycle): Collection
    {
        $rows = DB::table('funding_notices')->where('project_id', $funding->project_id)->where('cycle', $cycle);
        $reset = (clone $rows)->where('state', 'like', 'chase\_reset:%')->max('created_at');

        return (clone $rows)->where('state', 'like', 'chase:%')
            ->when($reset !== null, static fn ($q) => $q->where('created_at', '>=', $reset))
            ->orderBy('created_at')->get(['remaining', 'created_at']);
    }

    /** NO-BUDGET-REMINDER-CAP-001 — did the project's selected accounts spend anything in the seven days before today (Riyadh)? */
    private function spentBefore(string $projectId, Carbon $now): bool
    {
        $yesterday = Carbon::parse($now->toDateString())->subDay();

        return collect(SpendLedger::accountDays([$projectId], $yesterday->copy()->subDays(DeliveryState::DAYS - 1), $yesterday))
            ->contains(static fn ($d): bool => (float) $d->amount > 0);
    }

    /** SAR spend of a project's selected accounts between two days, converted with the budget's own rates; no rate, no part. */
    private function sarSpend(string $projectId, Carbon $from, Carbon $to): float
    {
        return round((float) collect(SpendLedger::accountDays([$projectId], $from, $to))
            ->sum(static fn ($d): float => $d->currency === null || ($r = app(BudgetFx::class)->rate((string) $d->currency, 'SAR', Carbon::parse($d->date))) === null ? 0.0 : $d->amount * $r['rate']), 2);
    }

    /**
     * The finance members of this budget's project, and its managers (the owner, the head of projects).
     *
     * MAIL-CC-PRIVATE-001 — the managers are no longer one Cc list on finance's copy: each receives his own copy, and finance's
     * copy shows only the workspace manager ({@see toEach()}).
     *
     * @return array{to: list<User>, managers: list<User>}
     */
    private function chaseAudience(ProjectFunding $funding): array
    {
        $admins = $this->audience($funding, ['admin'], null);
        $adminIds = array_map(static fn (User $u): int => (int) $u->id, $admins);
        $finance = array_values(array_filter($this->audience($funding, ['finance'], null), static fn (User $u): bool => ! in_array((int) $u->id, $adminIds, true)));

        return ['to' => $finance, 'managers' => $admins];
    }

    /**
     * MAIL-CC-PRIVATE-001 — Owner 2026-12-02: «الإيميل يوصل إلى الموظف وفق اختصاصه وCC إلى مدير المساحة، لكن ما تضيف كل المدراء؛ كل
     * مدير مساحة يوصله بشكل مستقل بدون ما يطلع على باقي المدراء».
     *
     * One notice to each person, each on their own copy. The workspace manager (its founding owner) is told first; every other
     * reader who is not a manager then sees him in Cc — shown, never delivered twice — and only once his own copy has gone out,
     * so the Cc never claims a copy he did not get. A manager's copy names nobody else, and no copy ever lists two managers.
     * A failure for one person never stops the rest.
     *
     * @param  list<User>  $users
     * @param  callable(User, list<string>, bool): ?AppNotification  $one  the reader, the shown copy, whether the reader is a manager
     */
    private function toEach(string $tenantId, array $users, callable $one): int
    {
        $manager = WorkspaceReplyTo::administrator($tenantId);
        $managers = $this->managerIds($tenantId);
        $first = static fn (User $u): bool => $manager !== null && strcasecmp(trim((string) $u->email), $manager) === 0;
        $ordered = [...array_values(array_filter($users, $first)), ...array_values(array_filter($users, static fn (User $u): bool => ! $first($u)))];

        $shown = [];
        $sent = 0;
        foreach ($ordered as $user) {
            try {
                $own = $first($user) || in_array((int) $user->id, $managers, true);
                $n = $one($user, $own ? [] : $shown, $own);
                $sent += $n === null ? 0 : 1;
                if ($manager !== null && $first($user) && $this->dispatcher->lastMailed()) {
                    $shown = [$manager];
                }
            } catch (Throwable $e) {
                report($e);
            }
        }

        return $sent;
    }

    /** @return list<int> the active members holding a manager preset (the owner, the head of projects) in this workspace */
    private function managerIds(string $tenantId): array
    {
        return DB::table('role_user as ru')
            ->join('roles as r', 'r.id', '=', 'ru.role_id')
            ->join('memberships as m', static fn ($j) => $j->on('m.user_id', '=', 'ru.user_id')->where('m.tenant_id', '=', $tenantId)->where('m.status', '=', 'active'))
            // TEAM-ROLES-NAMED-001 — a role named from the head of projects is a manager here too, as in audience().
            ->where(fn ($q) => $q->whereIn('r.slug', [WorkspaceRolePresets::OWNER, WorkspaceRolePresets::PROJECTS_HEAD])->orWhere('r.based_on', WorkspaceRolePresets::PROJECTS_HEAD))
            ->where(fn ($q) => $q->where('r.tenant_id', $tenantId)->orWhereNull('r.tenant_id'))
            ->pluck('ru.user_id')->map(fn ($i) => (int) $i)->unique()->values()->all();
    }

    /**
     * @param  array{n: int, first_remaining: float, first_day: string, state: string, final?: bool, since?: float}  $claim
     * @param  array{funded: bool, approved: float, spent: float, remaining: float, today: float, as_of: string|null}  $f
     */
    private function sendChase(ProjectFunding $funding, int $cycle, array $claim, array $f): int
    {
        $clientName = (string) (ClientWorkspace::query()->find($funding->client_workspace_id)->name ?? '');
        $projectName = (string) (Project::query()->find($funding->project_id)->name ?? '');
        $label = self::label($projectName, $clientName);
        $money = static fn (float $v): string => ($v < 0 ? '−' : '').FundingMoney::format(abs($v), 'SAR', 0);
        // Since the first reminder: a budget's remaining only falls with spend; with no budget the spend is re-read from that day.
        $since = $f['funded'] ? round($claim['first_remaining'] - $f['remaining'], 2) : round((float) ($claim['since'] ?? 0), 2);
        $where = app(FundingWhere::class)->of((string) $funding->project_id);
        $platsAr = collect($where['campaigns'])->pluck('provider')->unique()->map(fn ($p): string => self::platformName((string) $p, true))->implode('، ');
        $platsEn = collect($where['campaigns'])->pluck('provider')->unique()->map(fn ($p): string => self::platformName((string) $p, false))->implode(', ');

        [$stateAr, $stateEn] = match (true) {
            ! $f['funded'] => ['الحملات تصرف ولا توجد ميزانية مسجّلة', 'The campaigns are spending with no budget recorded'],
            $f['remaining'] > 0 => ['المتبقي من الميزانية المسجّلة ما يكفي يوم صرف والحملات تصرف', 'What is left of the recorded budget does not cover one day of spend, and the campaigns are spending'],
            default => ['الميزانية المسجّلة خلصت والحملات تصرف', 'The recorded budget is used up and the campaigns are spending'],
        };
        $headAr = $stateAr.' — إنفاق اليوم حتى الآن '.$money($f['today']);
        $headEn = $stateEn.' — spent today so far '.$money($f['today']);
        $figAr = $f['funded']
            ? 'الميزانية المسجّلة '.$money($f['approved']).' · الإنفاق '.$money($f['spent']).' · المتبقي '.$money($f['remaining'])
            : 'الإنفاق آخر 7 أيام '.$money($f['spent']).($platsAr !== '' ? ' · تصرف على: '.$platsAr : '');
        $figEn = $f['funded']
            ? 'Recorded budget '.$money($f['approved']).' · spent '.$money($f['spent']).' · remaining '.$money($f['remaining'])
            : 'Spent in the last 7 days '.$money($f['spent']).($platsEn !== '' ? ' · spending on: '.$platsEn : '');
        // NO-BUDGET-REMINDER-CAP-001 — the reader knows how many follow: up to three today, one on the next day the spend goes on, then none.
        $final = $claim['final'] ?? false;
        $grewAr = $claim['n'] > 1 && $since >= 1 ? ' · زاد الإنفاق منذ أول تذكير '.$money($since) : '';
        $grewEn = $claim['n'] > 1 && $since >= 1 ? ' · '.$money($since).' more spent since the first reminder' : '';
        $nAr = $final
            ? 'التذكير رقم '.$claim['n'].' والأخير'.$grewAr.' · لا يتكرر بعده لهذه الحالة'
            : 'التذكير رقم '.$claim['n'].$grewAr.' · بحد أقصى 3 تذكيرات اليوم وتذكير أخير في اليوم التالي إذا استمر الصرف';
        $nEn = $final
            ? 'Reminder '.$claim['n'].', the last'.$grewEn.' · no further reminder for this case'
            : 'Reminder '.$claim['n'].$grewEn.' · at most 3 today and a last one the next day if the spend goes on';
        $dutyAr = 'الحملات أُطلقت بموافقة إدارة المشاريع، والنظام يتابع الصرف ولا يسجّل ميزانية من نفسه؛ تسجيلها من مهام المالية وهو مرجع المتبقي.';
        $dutyEn = "The campaigns run on the project managers' approval; the system follows the spend and never records a budget itself. Recording it is finance's task and the reference for the remaining.";

        ['to' => $to, 'managers' => $managers] = $this->chaseAudience($funding);
        // A manager's own copy says who it went to, since finance's address is not on his message.
        $toFinance = $to === [] ? '' : implode('، ', array_map(static fn (User $u): string => (string) $u->email, $to));
        $toFinanceEn = $to === [] ? '' : implode(', ', array_map(static fn (User $u): string => (string) $u->email, $to));
        $message = static fn (bool $manager, bool $ar): string => implode("\n", $ar
            ? [$headAr, $figAr, $nAr.($manager && $toFinance !== '' ? ' · أُرسل للمالية: '.$toFinance : ''), $dutyAr, FundingDisclaimer::text('ar')]
            : [$headEn, $figEn, $nEn.($manager && $toFinanceEn !== '' ? ' · sent to finance: '.$toFinanceEn : ''), $dutyEn, FundingDisclaimer::text('en')]);
        $url = $f['funded'] ? '/budgets?project='.$funding->project_id.'&add=1' : '/budgets?add=1';

        // One live reminder in the bell per budget: the earlier ones are folded into this one.
        try {
            AppNotification::query()->where('project_id', $funding->project_id)->where('type', self::TYPE)
                ->where('entity_type', 'funding:chase')->whereNull('resolved_at')
                ->update(['resolved_at' => now(), 'status' => 'read', 'read_at' => now()]);
        } catch (Throwable $e) {
            report($e);
        }

        // Finance acts; each manager follows on his own copy. With no finance member the managers are the ones told to act.
        $sent = $this->toEach((string) $funding->tenant_id, [...$managers, ...$to], fn (User $user, array $cc, bool $manager): ?AppNotification => $this->dispatcher->dispatch([
            'tenant_id' => $funding->tenant_id, 'user_id' => (int) $user->id,
            'client_workspace_id' => $funding->client_workspace_id, 'project_id' => $funding->project_id,
            'type' => self::TYPE, 'kind' => 'budget_over', 'severity' => 'critical',
            // The money is the client's, the budget is the project's: finance reads both names where they differ.
            'title_ar' => 'مهم: أضف ميزانية للعميل '.($label === $projectName ? $label : $clientName.' — مشروع '.$projectName),
            'title' => 'Important: add the budget for '.($label === $projectName ? $label : $clientName.' — project '.$projectName),
            'message_ar' => $message($manager, true), 'message' => $message($manager, false),
            'source' => 'funding', 'entity_type' => 'funding:chase', 'entity_id' => $funding->project_id,
            'dedup_extra' => 'chase:'.$cycle.':'.$claim['state'],
            'action_url' => $url,
            'action_label_ar' => 'أضف الميزانية الآن', 'action_label' => 'Add the budget now',
            'steps_ar' => 'افتح الميزانيات ← أضف المبلغ المعتمد ← احفظ', 'steps' => 'Open Budgets → add the approved amount → save',
            'cc' => $cc,
            'urgent' => true,
            'viz' => $f['funded'] && $f['approved'] > 0 ? $this->bar($f['spent'] / $f['approved'], $user->locale !== 'en') : null,
        ]));
        DB::table('funding_notices')->where('project_id', $funding->project_id)->where('cycle', $cycle)->where('state', $claim['state'])->update(['recipients' => $sent]);

        return $sent;
    }

    /** «Running low» / «over» of a prepaid (direct) budget. */
    private function balanceState(ProjectFunding $funding): int
    {
        $decision = DB::transaction(function () use ($funding): ?array {
            DB::select('select pg_advisory_xact_lock(hashtext(?))', ['funding:'.$funding->project_id]);

            $cycle = $this->cycle($funding);
            if ($cycle === 0) {
                return null;
            }

            $f = $this->balance->of($funding);
            $state = match (true) {
                // PM-BUDGET-ENDED-001 — Owner 2026-11-29: «اذا انتهت». A remaining of exactly zero after spend is the end of the
                // budget, said with the same strength as over it (its own wording below).
                // BUDGET-TOLERANCE-001 — «over» is past the tolerance with the spend STOPPED (still spending is `strict()`'s
                // «تجاوزت الميزانية — الحملات شغّالة»); inside the tolerance is `strict()`'s «margin».
                $f['remaining'] !== null && $f['remaining'] + (float) $f['tolerance'] < 0 && ! $f['running'] => 'over',
                // BUDGET-ALERT-USED-UP-001 — used up inside the tolerance with the spend stopped is «انتهت الميزانية», never a
                // percentage step: a few hallalas of rounding past zero is the end of the budget, not 90% of it.
                $f['remaining'] !== null && $f['remaining'] <= 0 && (float) $f['spent'] > 0 && ! $f['running'] => 'ended',
                $f['remaining'] !== null && $f['remaining'] <= 0 => null,
                // While the chase is speaking (money out today, not a day of spend left) «قرّبت تخلص» is the weaker word for it.
                $f['remaining'] !== null && $f['spent'] > 0 && ! self::chasing($f) && $this->lowBySpend($funding, $f) => 'low',
                default => null,
            };
            if ($state === null) {
                return null;
            }

            // «Over» outranks «low»: once it is over, being low is old news.
            if (in_array($state, ['low', 'ended'], true) && DB::table('funding_notices')->where('project_id', $funding->project_id)
                ->where('cycle', $cycle)->whereIn('state', ['over', 'over_running', 'margin'])->exists()) {
                return null;
            }

            return $this->claim($funding, $cycle, $state, $f['remaining']) ? [$state, $f, $cycle] : null;
        });

        if ($decision === null) {
            return 0;
        }
        [$state, $f, $cycle] = $decision;

        // BUDGET-ALERT-USED-UP-001 — once the budget is used up, an earlier «وصل الإنفاق …%» step is old news: resolved, not left ringing.
        if (in_array($state, ['over', 'ended'], true)) {
            try {
                AppNotification::query()->where('project_id', $funding->project_id)->where('type', self::TYPE)
                    ->where('entity_type', 'like', 'funding:pct:%')->whereNull('resolved_at')
                    ->update(['resolved_at' => now(), 'status' => 'read', 'read_at' => now()]);
            } catch (Throwable $e) {
                report($e);
            }
        }

        return $this->send($funding, $this->audience($funding, ['manager', 'pm', 'admin', 'finance'], null), $state, $f, $cycle);
    }

    /**
     * BUDGET-STRICT-ALERT-001 — Owner 2026-12-01: «لو فيه تجاوز يجيب التنويه بشكل صارم وواضح ودقيق وين التجاوز».
     *
     *  - «تجاوزت الميزانية — الحملات شغّالة» (`over_running`): the remaining is past the tolerance AND money went out yesterday
     *    or today. Critical, urgent (no quiet hours, no switch-off), with where the money is going ({@see FundingWhere}). Said
     *    at once, then again every day from 09:00 Riyadh, and again each time the overspend grows by a step (the smaller of
     *    500 SAR and 10% of the last amount added, at least 100 SAR) — for as long as the spend goes on. A new amount added is
     *    a new cycle and ends it; two days with no spend end it by itself (the condition no longer holds).
     *  - «خلصت الميزانية — ضمن الهامش» (`margin`): the remaining is at or under zero but inside the tolerance and the spend goes
     *    on. A warning, once per cycle: the next riyals are an overspend.
     *  - «انتهت الفترة المخططة والصرف مستمر» (`planned_end`): the budget's planned end has passed and the spend goes on. Once.
     */
    private function strict(ProjectFunding $funding): int
    {
        $decision = DB::transaction(function () use ($funding): ?array {
            DB::select('select pg_advisory_xact_lock(hashtext(?))', ['funding:'.$funding->project_id]);
            $cycle = $this->cycle($funding);
            if ($cycle === 0) {
                return null;
            }
            $f = $this->balance->of($funding);
            if ($f['remaining'] === null || ! $f['running']) {
                return null;
            }
            $tol = (float) $f['tolerance'];
            $remaining = (float) $f['remaining'];
            $claims = [];
            if ($remaining + $tol < 0) {
                $over = abs($remaining);
                $lastAdded = (float) (FundingPayment::query()->where('project_id', $funding->project_id)->whereIn('kind', ['initial', 'top_up'])
                    ->whereNull('reverses_id')->orderByDesc('seq')->value('amount_sar') ?? 0);
                $step = max(100.0, min(500.0, $lastAdded > 0 ? 0.10 * $lastAdded : 500.0));
                $band = (int) floor($over / $step);
                $now = Carbon::now('Asia/Riyadh');
                if ($this->claim($funding, $cycle, 'over_running', $remaining)) {
                    // The first notice owns the band and the day it was said in: the repeats start after them.
                    $this->claim($funding, $cycle, 'over_running:s:'.$band, $remaining);
                    $this->claim($funding, $cycle, 'over_running:d:'.$now->toDateString(), $remaining);
                    $claims[] = 'over_running';
                } elseif ($this->claim($funding, $cycle, 'over_running:s:'.$band, $remaining)) {
                    $claims[] = 'over_running:s:'.$band;
                } elseif ($now->hour >= 9 && $this->claim($funding, $cycle, 'over_running:d:'.$now->toDateString(), $remaining)) {
                    $claims[] = 'over_running:d:'.$now->toDateString();
                }
            } elseif ($remaining <= 0 && $this->claim($funding, $cycle, 'margin', $remaining)) {
                $claims[] = 'margin';
            }
            // BUDGET-END-SUPERSEDED-001 — said only when all three agree: the budget as recorded now (read again under the lock,
            // so an amount finance just added is seen), its planned end still passed with no money added after it, and real
            // spend after that end in the synced figures — never on a flag alone.
            $funding->refresh();
            $end = $this->balance->of($funding)['period_end'];
            if (is_string($end) && $end < Carbon::today('Asia/Riyadh')->toDateString()
                && DB::table('funding_spend_days')->where('project_id', $funding->project_id)->where('spend_date', '>', $end)->where('amount_sar', '>', 0)->exists()
                && $this->claim($funding, $cycle, 'planned_end', $remaining)) {
                $claims[] = 'planned_end';
            }

            return $claims === [] ? null : [$claims, $f, $cycle];
        });
        if ($decision === null) {
            return 0;
        }
        [$claims, $f, $cycle] = $decision;
        $where = app(FundingWhere::class)->of((string) $funding->project_id);
        $users = $this->withoutChased($funding, $this->audience($funding, ['manager', 'pm', 'admin', 'finance'], null), (float) $f['remaining'] <= 0 ? (float) ($f['spent_today'] ?? 0) : 0.0);
        $sent = 0;
        foreach ($claims as $state) {
            $sent += $this->sendStrict($funding, $users, $state, $f, $where, $cycle);
        }

        return $sent;
    }

    /**
     * One strict notice: the figure, where the money goes (top five campaigns, uncapped first), the most it can still spend,
     * and the one action. Platform names, campaign names and ad names as the platform has them.
     *
     * @param  list<User>  $users
     * @param  array<string, mixed>  $f
     * @param  array<string, mixed>  $where
     */
    private function sendStrict(ProjectFunding $funding, array $users, string $state, array $f, array $where, int $cycle): int
    {
        $clientName = (string) (ClientWorkspace::query()->find($funding->client_workspace_id)->name ?? '');
        $projectName = (string) (Project::query()->find($funding->project_id)->name ?? '');
        $label = self::label($projectName, $clientName);
        $money = static fn (?float $v): string => FundingMoney::format((float) $v, 'SAR', 0);
        $remaining = (float) $f['remaining'];
        $kind = explode(':', $state)[0];

        $lines = static function (bool $ar) use ($where, $money): array {
            $out = [];
            foreach (array_slice($where['campaigns'], 0, 5) as $c) {
                $cap = $c['capped']
                    ? ($c['cap'] !== null && $c['cap']['left_sar'] !== null ? ($ar ? 'عليها حد، المتبقي منه ' : 'capped, left ').$money($c['cap']['left_sar']) : ($ar ? 'عليها تاريخ نهاية' : 'has an end date'))
                    : ($ar ? 'بدون حد إجمالي ⚠' : 'no lifetime cap ⚠');
                $plat = self::platformName($c['provider'], $ar);
                $acct = $c['account_name'] !== '' ? ' · '.$c['account_name'] : '';
                $top = $c['top_ad_set'] !== null ? ($ar ? ' · أعلى مجموعة: ' : ' · top ad set: ').$c['top_ad_set']['name'] : '';
                $ad = $c['top_ad'] !== null && $c['top_ad']['name'] !== '' ? ($ar ? ' · أعلى إعلان: ' : ' · top ad: ').$c['top_ad']['name'] : '';
                $out[] = '• '.$plat.$acct.' · '.$c['name'].': '.($ar ? 'أمس ' : 'yesterday ').$money($c['yesterday']).($ar ? '، اليوم ' : ', today ').$money($c['today']).' · '.$cap.$top.$ad;
            }
            if (count($where['campaigns']) > 5) {
                $out[] = $ar ? '+ '.(count($where['campaigns']) - 5).' حملات أخرى في التفاصيل' : '+ '.(count($where['campaigns']) - 5).' more campaigns in the details';
            }

            return $out;
        };
        $room = $where['unbounded'] ? null : $where['capped_room_sar'];
        $roomAr = $room === null ? 'أقصى صرف ممكن بعد: ما له سقف' : 'أقصى صرف ممكن بعد: '.$money($room);
        $roomEn = $room === null ? 'Most it can still spend: no ceiling' : 'Most it can still spend: '.$money($room);
        $fxPart = (float) ($f['fx_part'] ?? 0);
        $fxAr = abs($fxPart) >= 1 ? ' (منها فرق عملة '.$money($fxPart).')' : '';
        $fxEn = abs($fxPart) >= 1 ? ' (of which exchange rate '.$money($fxPart).')' : '';

        [$severity, $titleAr, $titleEn, $headAr, $headEn, $stepAr, $stepEn] = match ($kind) {
            'over_running' => ['critical', "تجاوزت الميزانية — الحملات شغّالة: {$label}", "Over budget — campaigns still spending: {$label}",
                'المتبقي: '.$money($remaining).$fxAr, 'Remaining: '.$money($remaining).$fxEn,
                'المطلوب: أوقف الحملات أو ضع لها حدًا، أو سجّل إضافة معتمدة', 'Action: stop or cap the campaigns, or record an approved amount'],
            'margin' => ['warning', "خلصت الميزانية — ضمن الهامش والحملات تصرف: {$label}", "Budget used up — within tolerance, still spending: {$label}",
                'المتبقي: '.$money($remaining).' · الهامش '.$money((float) $f['tolerance']), 'Remaining: '.$money($remaining).' · tolerance '.$money((float) $f['tolerance']),
                'المطلوب: أوقف الحملات قبل ما يتعدى الهامش، أو سجّل إضافة معتمدة', 'Action: stop the campaigns before the tolerance is passed, or record an approved amount'],
            default => ['warning', "انتهت الفترة المخططة والصرف مستمر: {$label}", "Planned period ended, spend goes on: {$label}",
                'الفترة المخططة انتهت '.$f['period_end'].' · المتبقي '.$money($remaining), 'The planned period ended '.$f['period_end'].' · remaining '.$money($remaining),
                'المطلوب: أكّد استمرار الحملات مع العميل أو أوقفها', 'Action: confirm with the client or stop the campaigns'],
        };
        $messageAr = implode("\n", array_filter([$headAr, $projectName, ...$lines(true), $where['campaigns'] === [] ? null : $roomAr, $stepAr, FundingDisclaimer::text('ar')]));
        $messageEn = implode("\n", array_filter([$headEn, $projectName, ...$lines(false), $where['campaigns'] === [] ? null : $roomEn, $stepEn, FundingDisclaimer::text('en')]));

        $sent = $this->toEach((string) $funding->tenant_id, $users, fn (User $user, array $cc): ?AppNotification => $this->dispatcher->dispatch([
            'tenant_id' => $funding->tenant_id, 'user_id' => (int) $user->id,
            'client_workspace_id' => $funding->client_workspace_id, 'project_id' => $funding->project_id,
            'type' => 'project_budget', 'kind' => $kind === 'over_running' ? 'budget_over' : 'budget_low',
            'severity' => $severity, 'title' => $titleEn, 'message' => $messageEn, 'title_ar' => $titleAr, 'message_ar' => $messageAr,
            'source' => 'funding', 'entity_type' => 'funding:'.$kind, 'entity_id' => $funding->project_id,
            'dedup_extra' => 'cycle:'.$cycle.':'.$state,
            'action_url' => '/budgets?project='.$funding->project_id,
            // A critical overspend while the campaigns still spend is not a notice a person can switch off or sleep through.
            'urgent' => $kind === 'over_running',
            'viz' => $this->bar($f['used_ratio'] !== null ? (float) $f['used_ratio'] : null, $user->locale !== 'en'),
            'cc' => $cc,
        ]));
        DB::table('funding_notices')->where('project_id', $funding->project_id)->where('cycle', $cycle)->where('state', $state)->update(['recipients' => $sent]);

        return $sent;
    }

    /**
     * PROJECT-IS-THE-UNIT-001 — Owner 2026-12-23: a budget belongs to a PROJECT, so its notices are titled by the project, with the
     * client after it where the two names differ. They were titled by the client alone, so every notice about «ويم ماركت» arrived
     * as «ديوان القهوة 1kcoffee» and read as the other project's.
     */
    private static function label(string $project, string $client): string
    {
        return match (true) {
            $project === '' => $client,
            $client === '' || NameKey::same($project, $client) => $project,
            default => $project.' — '.$client,
        };
    }

    /** Platform names as the product says them (static: also read by {@see sendStrict()}'s line builder). */
    private static function platformName(string $provider, bool $ar): string
    {
        $ar_ = ['snapchat' => 'سناب شات', 'meta' => 'ميتا', 'tiktok' => 'تيك توك', 'google_ads' => 'قوقل', 'google' => 'قوقل', 'x' => 'إكس', 'linkedin' => 'لينكدإن', 'openai_ads' => 'شات جي بي تي', 'chatgpt_ads' => 'شات جي بي تي'];
        $en_ = ['snapchat' => 'Snapchat', 'meta' => 'Meta', 'tiktok' => 'TikTok', 'google_ads' => 'Google', 'google' => 'Google', 'x' => 'X', 'linkedin' => 'LinkedIn', 'openai_ads' => 'ChatGPT Ads', 'chatgpt_ads' => 'ChatGPT Ads'];

        return ($ar ? $ar_ : $en_)[$provider] ?? $provider;
    }

    /**
     * ONE-BUDGET-001 — the budget's own alert steps (50/75/90 by default, `project_funding.alert_thresholds`): the highest
     * step newly reached is announced once per cycle, unless «running low» / «over» was already said in it (the stronger
     * news). 100% and beyond is «over», said by `balanceState`; a renewal is a
     * new cycle, so the steps are judged afresh against the new amount.
     */
    private function steps(ProjectFunding $funding): int
    {
        $decision = DB::transaction(function () use ($funding): ?array {
            DB::select('select pg_advisory_xact_lock(hashtext(?))', ['funding:'.$funding->project_id]);
            $cycle = $this->cycle($funding);
            if ($cycle === 0) {
                return null;
            }
            // «Running low» / «over» already said in this cycle outrank a step: the reader has the stronger news.
            if (DB::table('funding_notices')->where('project_id', $funding->project_id)->where('cycle', $cycle)
                ->whereIn('state', ['low', 'over', 'ended', 'margin', 'over_running'])->exists()) {
                return null;
            }
            $f = $this->balance->of($funding);
            if ($f['used_ratio'] === null || (float) $f['spent'] <= 0) {
                return null;
            }
            // While the finance reminder speaks, a percentage step is the weaker word for the same thing.
            if (self::chasing($f)) {
                return null;
            }
            // BUDGET-ALERT-USED-UP-001 — Owner 2026-12-01 (Experts Live: «وصل الإنفاق 90%» with nothing remaining). A budget at or
            // past 100% is used up: `balanceState` / `strict` say «انتهت» / «ضمن الهامش» / «تجاوزت»; a step never speaks for it.
            if ((float) $f['used_ratio'] >= 1.0 || ($f['remaining'] !== null && (float) $f['remaining'] <= 0)) {
                return null;
            }
            $pct = (float) $f['used_ratio'] * 100;
            // FIN-ADD-QUIET-001 — a step the top-up itself started past is not news: only the steps the spend reached since.
            $opened = $this->openedRemaining($funding);
            $from = $opened !== null && (float) $f['approved'] > 0 ? (1 - $opened / (float) $f['approved']) * 100 : -1.0;
            $reached = array_values(array_filter($funding->thresholdPercents(), static fn (int $s): bool => $s < 100 && $pct >= $s && $s > $from));
            if ($reached === []) {
                return null;
            }
            $state = 'pct:'.max($reached);

            return $this->claim($funding, $cycle, $state, $f['remaining']) ? [$state, $f, $cycle] : null;
        });
        if ($decision === null) {
            return 0;
        }
        [$state, $f, $cycle] = $decision;

        return $this->send($funding, $this->audience($funding, ['manager', 'pm', 'admin', 'finance'], null), $state, $f, $cycle);
    }

    /**
     * BUDGET-MODES-001 — «near the ceiling» (90%, the repo's budget-alert ratio) and «over the ceiling», once per cycle each.
     * Over outranks near. A credit budget with no ceiling never says either.
     */
    private function ceiling(ProjectFunding $funding): int
    {
        $decision = DB::transaction(function () use ($funding): ?array {
            DB::select('select pg_advisory_xact_lock(hashtext(?))', ['funding:'.$funding->project_id]);
            $cycle = $this->cycle($funding);
            $f = $this->balance->of($funding);
            if ($cycle === 0 || $f['ceiling'] === null) {
                return null;
            }
            $state = match (true) {
                $f['status'] === 'credit_over' => 'ceiling_over',
                $f['ceiling_ratio'] !== null && $f['ceiling_ratio'] >= FundingPlan::NEAR => 'ceiling_near',
                default => null,
            };
            if ($state === null
                || ($state === 'ceiling_near' && DB::table('funding_notices')->where('project_id', $funding->project_id)->where('cycle', $cycle)->where('state', 'ceiling_over')->exists())) {
                return null;
            }

            return $this->claim($funding, $cycle, $state, null) ? [$state, $f, $cycle] : null;
        });
        if ($decision === null) {
            return 0;
        }
        [$state, $f, $cycle] = $decision;

        return $this->send($funding, $this->audience($funding, ['manager', 'pm', 'admin', 'finance'], null), $state, $f, $cycle);
    }

    /**
     * BUDGET-MODES-001 — a platform's own share of the plan is near (90%) or over (100%): one notice per platform per state
     * per cycle. A reallocation or a renewal is a new cycle, so the new plan is judged afresh and never silenced by the old one.
     * Ahead / behind in time are chips on the page only; they never notify.
     */
    private function plan(ProjectFunding $funding): int
    {
        if (! is_array($funding->platform_plan) || $funding->platform_plan === []) {
            return 0;
        }
        $decision = DB::transaction(function () use ($funding): ?array {
            DB::select('select pg_advisory_xact_lock(hashtext(?))', ['funding:'.$funding->project_id]);
            $cycle = $this->cycle($funding);
            $f = $this->balance->of($funding);
            if ($cycle === 0 || $f['plan'] === null) {
                return null;
            }
            $claimed = [];
            foreach ($this->plans->alerts($f['plan']) as $row) {
                $state = 'plan_'.$row['flag'].':'.$row['provider'];
                if ($row['flag'] === 'near' && DB::table('funding_notices')->where('project_id', $funding->project_id)->where('cycle', $cycle)->where('state', 'plan_over:'.$row['provider'])->exists()) {
                    continue;
                }
                if ($this->claim($funding, $cycle, $state, null)) {
                    $claimed[] = $row;
                }
            }

            return $claimed === [] ? null : [$claimed, $f, $cycle];
        });
        if ($decision === null) {
            return 0;
        }
        [$rows, $f, $cycle] = $decision;
        $users = $this->audience($funding, ['manager', 'pm', 'admin', 'finance'], null);
        $sent = 0;
        foreach ($rows as $row) {
            $sent += $this->sendPlan($funding, $users, $row, $f, $cycle);
        }

        return $sent;
    }

    /**
     * BUDGET-MODES-001 — «جاهز للفوترة»: once a month of a credit budget is over and every day of it has a rate, finance is told its
     * spend (the period's dates and the last day read are stated). Once per month, ever. No invoice is made, no money moves, no one
     * outside the agency is told: it is a pointer to the figure in the drawer and the export.
     */
    private function invoice(ProjectFunding $funding): int
    {
        $closed = array_values(array_filter($this->months->invoiceMonths($funding), static fn (array $m): bool => $m['closed'] && $m['spent'] > 0));
        if ($closed === []) {
            return 0;
        }
        $month = $closed[count($closed) - 1];
        $previous = count($closed) > 1 ? $closed[count($closed) - 2] : null;
        if ($month['unconverted_days'] > 0) {
            return 0; // held, never sent as a figure that is only a floor; the board already says «ناقص سعر صرف»
        }
        if (! $this->claim($funding, 0, 'invoice_'.$month['month'], null)) {
            return 0;
        }

        return $this->sendInvoice($funding, $this->audience($funding, ['finance'], null), $month, $previous);
    }

    /** A new plan ends the warnings about the old one: they are resolved, not left ringing. */
    public function planChanged(ProjectFunding $funding): void
    {
        try {
            AppNotification::query()->where('project_id', $funding->project_id)->where('type', self::TYPE)
                ->where('entity_type', 'funding:plan')->whereNull('resolved_at')
                ->update(['resolved_at' => now(), 'status' => 'read', 'read_at' => now()]);
        } catch (Throwable $e) {
            report($e);
        }
    }

    /** The cycle is how many amounts were approved: each renewal adds one, and nothing is ever removed. */
    /**
     * FIN-ADD-QUIET-001 — Owner 2026-12-02: «تحرّ الدقة عندما يضيف المحاسب الميزانية؛ احذر أنه يوصله إيميل تنبيه».
     *
     * «قرّبت تخلص» is news about the SPEND after a budget was recorded, never the starting position of the amount just added: a
     * 1,000 ر.س top-up on 1kcoffee opens under the 2,000 floor and under a week of spend, and saying «قرّبت تخلص» to the accountant
     * the moment he records it is the alarm he must not receive. The floor speaks when the spend brought the remaining under it;
     * the week of runway speaks when the budget opened with a week or more; a budget that opened under either line speaks once
     * half of what it opened with is spent. With no recorded opening (an older entry) the lines speak as before.
     *
     * @param  array<string, mixed>  $f
     */
    private function lowBySpend(ProjectFunding $funding, array $f): bool
    {
        $remaining = (float) $f['remaining'];
        $floor = (float) $f['alert_floor'];
        $pace = (float) ($f['pace_per_day'] ?? 0);
        $underFloor = $remaining < $floor;
        $shortRunway = $f['days_left'] !== null && (float) $f['days_left'] < 7;
        if (! $underFloor && ! $shortRunway) {
            return false;
        }
        $opened = $this->openedRemaining($funding);
        if ($opened === null || $remaining <= $opened / 2) {
            return true;
        }

        return ($underFloor && $opened >= $floor) || ($shortRunway && $pace > 0 && $opened / $pace >= 7);
    }

    /** What the budget had left the moment its latest entry was recorded (`remaining_after`); null for an entry from before it was kept. */
    private function openedRemaining(ProjectFunding $funding): ?float
    {
        $after = FundingPayment::query()->where('project_id', $funding->project_id)
            ->orderByDesc('created_at')->orderByDesc('id')->value('remaining_after');

        return $after === null ? null : (float) $after;
    }

    private function cycle(ProjectFunding $funding): int
    {
        return FundingPayment::query()->where('project_id', $funding->project_id)->count();
    }

    /** The open warnings of the cycle a renewal just ended are resolved, not left ringing. */
    private function closeOpen(ProjectFunding $funding): void
    {
        AppNotification::query()->where('project_id', $funding->project_id)->where('type', self::TYPE)
            ->whereIn('entity_type', ['funding:low', 'funding:over', 'funding:ended', 'funding:ceiling_near', 'funding:ceiling_over', 'funding:plan', 'funding:chase', 'funding:over_running', 'funding:margin', 'funding:unfunded', 'funding:planned_end'])->whereNull('resolved_at')
            ->update(['resolved_at' => now(), 'status' => 'read', 'read_at' => now()]);
    }

    /** Records the state for the cycle; false when it was already said (the unique key answers, no exception). */
    private function claim(ProjectFunding $funding, int $cycle, string $state, ?float $remaining): bool
    {
        return DB::table('funding_notices')->insertOrIgnore([
            'id' => (string) Str::uuid(), 'tenant_id' => $funding->tenant_id, 'project_id' => $funding->project_id,
            'cycle' => $cycle, 'state' => $state, 'remaining' => $remaining, 'created_at' => now(),
        ]) === 1;
    }

    /**
     * @param  array<string, mixed>  $f
     * @param  list<User>  $users
     */
    private function send(ProjectFunding $funding, array $users, string $state, array $f, int $cycle): int
    {
        $project = Project::query()->find($funding->project_id);
        $client = ClientWorkspace::query()->find($funding->client_workspace_id);
        $clientName = (string) ($client->name ?? '');
        $projectName = (string) ($project->name ?? '');
        $label = self::label($projectName, $clientName);
        $sar = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);
        $sarEn = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);
        $asOf = $f['last_spend_day'];
        $days = $f['days_left'];
        $short = $f['remaining'] !== null && $f['remaining'] < 0;

        $pctNow = $f['ceiling_ratio'] !== null ? (int) round((float) $f['ceiling_ratio'] * 100) : null;
        [$severity, $titleAr, $titleEn, $lineAr, $lineEn, $stepAr, $stepEn] = match (true) {
            // BUDGET-MODES-001 — a credit budget has nothing «remaining»: it says the ceiling (if any) and that it is invoiced later.
            $state === 'added' && $f['payment_mode'] === 'performance' => ['info', "ميزانية على الأداء: {$label}", "Budget on performance: {$label}",
                'مفتوحة بلا مبلغ · الإنفاق يُحتسب ولا تُرسل تنبيهات ميزانية', 'Open, with no amount · spend is counted and no budget notice is sent',
                'الخطوة: تابع الحملات — فريق الحملات', 'Next: run the campaigns — campaigns team'],
            $state === 'added' && $f['payment_mode'] === 'credit' => ['info', "أُضيفت ميزانية بالأجل: {$label}", "Credit budget added: {$label}",
                $f['ceiling'] !== null ? 'الحد '.$sar($f['ceiling']).' · تُفوتر لاحقًا بالإنفاق' : 'بلا حد · تُفوتر لاحقًا بالإنفاق',
                $f['ceiling'] !== null ? 'Limit '.$sarEn($f['ceiling']).' · invoiced later by spend' : 'No limit · invoiced later by spend',
                'الخطوة: تابع الحملات — فريق الحملات', 'Next: run the campaigns — campaigns team'],
            $state === 'ceiling_near' => ['warning', "قرّبت من الحد: {$label}", "Near the limit: {$label}",
                'الإنفاق '.$sar($f['spent']).' من حد '.$sar($f['ceiling']).($pctNow !== null ? " ({$pctNow}%)" : ''),
                'Spent '.$sarEn($f['spent']).' of a '.$sarEn($f['ceiling']).' limit'.($pctNow !== null ? " ({$pctNow}%)" : ''),
                'الخطوة: راجع الحد مع العميل — مدير المشروع، وتعديله — المالية', 'Next: review the limit with the client — project manager; edit it — finance'],
            $state === 'ceiling_over' => ['critical', "تجاوزت الحد: {$label}", "Over the limit: {$label}",
                'الإنفاق زاد على الحد بـ '.$sar((float) $f['spent'] - (float) $f['ceiling']), 'Spend is '.$sarEn((float) $f['spent'] - (float) $f['ceiling']).' over the limit',
                'الخطوة: راجع الحد مع العميل — مدير المشروع، وتعديله — المالية', 'Next: review the limit with the client — project manager; edit it — finance'],
            $state === 'added' && ! $short => ['info', "أُضيفت ميزانية: {$label}", "Budget added: {$label}",
                isset($f['added_amount']) && $f['added_before'] !== null
                    ? 'أُضيف '.$sar($f['added_amount']).' · المتبقي قبل '.($f['added_before'] < 0 ? '−' : '').$sar($f['added_before']).' ← بعد '.$sar($f['remaining'])
                    : 'المتبقي '.$sar($f['remaining']),
                isset($f['added_amount']) && $f['added_before'] !== null
                    ? 'Added '.$sarEn($f['added_amount']).' · remaining before '.($f['added_before'] < 0 ? '−' : '').$sarEn($f['added_before']).' → after '.$sarEn($f['remaining'])
                    : 'Remaining '.$sarEn($f['remaining']),
                'الخطوة: تابع الحملات — فريق الحملات', 'Next: run the campaigns — campaigns team'],
            // A top-up that does not cover what was already spent says so, never a positive «remaining».
            $state === 'added' => ['warning', "أُضيفت ميزانية: {$label}", "Budget added: {$label}",
                'الإنفاق ما زال أعلى من الميزانية بـ '.$sar($f['remaining']), 'Spend is still '.$sarEn($f['remaining']).' over the budget',
                'الخطوة: جدّد الميزانية مع العميل — مدير المشروع، وتسجيلها — المالية', 'Next: renew with the client — project manager; record it — finance'],
            str_starts_with($state, 'pct:') => [(int) substr($state, 4) >= 90 ? 'warning' : 'info',
                'وصل الإنفاق '.substr($state, 4)."% من الميزانية: {$label}", 'Spend reached '.substr($state, 4)."% of the budget: {$label}",
                'الإنفاق '.$sar($f['spent']).' من '.$sar($f['approved']).' · المتبقي '.$sar($f['remaining']),
                'Spent '.$sarEn($f['spent']).' of '.$sarEn($f['approved']).' · remaining '.$sarEn($f['remaining']),
                'الخطوة: راجع الميزانية مع العميل — مدير المشروع', 'Next: review the budget with the client — project manager'],
            ($state === 'over' && ! $short) || $state === 'ended' => ['critical', "انتهت الميزانية: {$label}", "Budget used up: {$label}",
                'صُرفت الميزانية كاملة '.$sar($f['approved']).' والمتبقي صفر', 'The whole budget of '.$sarEn($f['approved']).' is spent; nothing remains',
                'الخطوة: جدّد الميزانية مع العميل — مدير المشروع، وتسجيلها — المالية', 'Next: renew with the client — project manager; record it — finance'],
            $state === 'over' => ['critical', "تجاوزت الميزانية: {$label}", "Over budget: {$label}",
                'الإنفاق زاد على الميزانية بـ '.$sar($f['remaining']), 'Spend is '.$sarEn($f['remaining']).' over the budget',
                'الخطوة: جدّد الميزانية مع العميل — مدير المشروع، وتسجيلها — المالية', 'Next: renew with the client — project manager; record it — finance'],
            default => ['warning', "قرّبت تخلص: {$label}", "Running low: {$label}",
                'المتبقي '.$sar($f['remaining']).($days !== null ? " · يكفي تقريبًا {$days} يوم" : ''),
                'Remaining '.$sarEn($f['remaining']).($days !== null ? " · about {$days} days left" : ''),
                'الخطوة: جدّد الميزانية مع العميل — مدير المشروع، وتسجيلها — المالية', 'Next: renew with the client — project manager; record it — finance'],
        };

        // The day the spend was last read — or, before any spend arrived, no claim about it at all.
        $messageAr = implode("\n", [$lineAr, $asOf !== null ? "{$projectName} · الإنفاق حتى {$asOf}" : $projectName, $stepAr, FundingDisclaimer::text('ar')]);
        $messageEn = implode("\n", [$lineEn, $asOf !== null ? "{$projectName} · spend up to {$asOf}" : $projectName, $stepEn, FundingDisclaimer::text('en')]);
        $ratio = $f['used_ratio'] !== null ? (float) $f['used_ratio'] : null;

        $sent = $this->toEach((string) $funding->tenant_id, $users, fn (User $user, array $cc): ?AppNotification => $this->dispatcher->dispatch([
            'tenant_id' => $funding->tenant_id,
            'user_id' => (int) $user->id,
            'client_workspace_id' => $funding->client_workspace_id,
            'project_id' => $funding->project_id,
            'type' => 'project_budget',
            // NOTIF-BELL-001 — «تجاوز حدود الميزانية» only when the spend is actually past the budget or its ceiling.
            'kind' => match ($state) {
                'over', 'ceiling_over' => 'budget_over', 'low', 'ceiling_near' => 'budget_low', default => null
            },
            'severity' => $severity,
            'title' => $titleEn, 'message' => $messageEn,
            'title_ar' => $titleAr, 'message_ar' => $messageAr,
            'source' => 'funding',
            'entity_type' => 'funding:'.$state,
            'entity_id' => $funding->project_id,
            'dedup_extra' => 'cycle:'.$cycle,
            // Portal-relative: the budgets page is mounted in both staff portals.
            'action_url' => '/budgets?project='.$funding->project_id,
            'viz' => $this->bar($ratio, $user->locale !== 'en', str_starts_with($state, 'ceiling') || $f['payment_mode'] === 'credit' ? 'الحد' : 'الميزانية', str_starts_with($state, 'ceiling') || $f['payment_mode'] === 'credit' ? 'Limit' : 'Budget'),
            'cc' => $cc,
        ]));

        DB::table('funding_notices')->where('project_id', $funding->project_id)->where('cycle', $cycle)
            ->where('state', $state)->update(['recipients' => $sent]);

        return $sent;
    }

    /** Platform names as the product says them; an unknown key is shown as it is, never guessed. */
    private function platform(string $provider, bool $ar): string
    {
        $ar_ = ['snapchat' => 'سناب شات', 'meta' => 'ميتا', 'tiktok' => 'تيك توك', 'google_ads' => 'قوقل', 'x' => 'إكس', 'linkedin' => 'لينكدإن', 'openai_ads' => 'شات جي بي تي', 'chatgpt_ads' => 'شات جي بي تي'];
        $en_ = ['snapchat' => 'Snapchat', 'meta' => 'Meta', 'tiktok' => 'TikTok', 'google_ads' => 'Google', 'x' => 'X', 'linkedin' => 'LinkedIn', 'openai_ads' => 'ChatGPT Ads', 'chatgpt_ads' => 'ChatGPT Ads'];

        return ($ar ? $ar_ : $en_)[$provider] ?? $provider;
    }

    /**
     * One platform's own share of the plan reached 90% («near») or 100% («over»). The figure only: no cause.
     *
     * @param  list<User>  $users
     * @param  array<string, mixed>  $row  one `FundingPlan::compare` row
     * @param  array<string, mixed>  $f
     */
    private function sendPlan(ProjectFunding $funding, array $users, array $row, array $f, int $cycle): int
    {
        $clientName = (string) (ClientWorkspace::query()->find($funding->client_workspace_id)->name ?? '');
        $projectName = (string) (Project::query()->find($funding->project_id)->name ?? '');
        $label = self::label($projectName, $clientName);
        $sar = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);
        $sarEn = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);
        // A platform's own figures are in USD (the platforms' one unit); with no USD rate they stay in SAR, never a guess.
        $fig = static fn (?float $usd, ?float $sarValue): string => $usd !== null ? FundingMoney::format($usd, 'USD', 0) : FundingMoney::format($sarValue, 'SAR', 0);
        $pct = (int) round((float) $row['share_used'] * 100);
        $over = $row['flag'] === 'over';
        $nameAr = $this->platform((string) $row['provider'], true);
        $nameEn = $this->platform((string) $row['provider'], false);
        $asOf = $f['last_spend_day'];

        return $this->push($funding, $users, [
            'severity' => $over ? 'critical' : 'warning',
            'entity_type' => 'funding:plan', 'dedup' => 'cycle:'.$cycle.':'.$row['provider'].':'.$row['flag'], 'state' => 'plan_'.$row['flag'].':'.$row['provider'], 'cycle' => $cycle,
            'title_ar' => "فرق عن الخطة: {$label}", 'title_en' => "Off plan: {$label}",
            'message_ar' => implode("\n", [
                "{$nameAr} ".($over ? 'تجاوزت' : 'قرّبت من').' حصتها: '.$fig($row['spent_usd'], $row['spent']).' من '.$fig($row['planned_usd'], $row['planned'])." ({$pct}%)",
                $asOf !== null ? "{$projectName} · الإنفاق حتى {$asOf}" : $projectName,
                'الخطوة: أعد التوزيع — مدير المشروع',
            ]),
            'message_en' => implode("\n", [
                "{$nameEn} is at {$pct}% of its share: ".$fig($row['spent_usd'], $row['spent']).' of '.$fig($row['planned_usd'], $row['planned']),
                $asOf !== null ? "{$projectName} · spend up to {$asOf}" : $projectName,
                'Next: reallocate — project manager',
            ]),
            'viz' => fn (bool $ar): ?array => $this->bar((float) $row['share_used'], $ar, 'الحصة', 'Share'),
        ]);
    }

    /**
     * «Ready to invoice»: one closed month of a credit budget, its spend and the dates it covers. Finance only.
     *
     * @param  list<User>  $users
     * @param  array<string, mixed>  $month  one `FundingMonth::invoiceMonths` row
     * @param  array<string, mixed>|null  $previous
     */
    private function sendInvoice(ProjectFunding $funding, array $users, array $month, ?array $previous): int
    {
        $clientName = (string) (ClientWorkspace::query()->find($funding->client_workspace_id)->name ?? '');
        $projectName = (string) (Project::query()->find($funding->project_id)->name ?? '');
        $label = self::label($projectName, $clientName);
        $sar = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);
        $sarEn = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);

        return $this->push($funding, $users, [
            'severity' => 'info',
            'entity_type' => 'funding:invoice', 'dedup' => 'invoice:'.$month['month'], 'state' => 'invoice_'.$month['month'], 'cycle' => 0,
            'title_ar' => "جاهز للفوترة: {$label}", 'title_en' => "Ready to invoice: {$label}",
            'message_ar' => implode("\n", [
                'الإنفاق '.$sar($month['spent'])." · من {$month['from']} إلى {$month['to']}",
                "{$projectName} · آخر يوم مقروء {$month['last_spend_day']}",
                'الخطوة: جهّز الفاتورة — المالية',
            ]),
            'message_en' => implode("\n", [
                'Spend '.$sarEn($month['spent'])." · {$month['from']} to {$month['to']}",
                "{$projectName} · last day read {$month['last_spend_day']}",
                'Next: prepare the invoice — finance',
            ]),
            'viz' => function (bool $ar) use ($month, $previous, $sar, $sarEn): ?array {
                if ($previous === null) {
                    return null;
                }
                $max = max(1.0, (float) $month['spent'], (float) $previous['spent']);

                return ['type' => self::VIZ_BEFORE_NOW, 'before' => max(6, (int) round((float) $previous['spent'] / $max * 100)), 'now' => max(6, (int) round((float) $month['spent'] / $max * 100)),
                    'before_label' => ($ar ? $sar($previous['spent']) : $sarEn($previous['spent'])).' '.$previous['month'], 'now_label' => ($ar ? $sar($month['spent']) : $sarEn($month['spent'])).' '.$month['month'], 'key' => 'spend'];
            },
        ]);
    }

    /**
     * Sends one prepared notice to each person through the dispatcher (their switches, importance, quiet hours and the hourly
     * ceiling apply), and records how many received it. A failure for one person never stops the rest.
     *
     * @param  list<User>  $users
     * @param  array<string, mixed>  $n
     */
    private function push(ProjectFunding $funding, array $users, array $n): int
    {
        $sent = $this->toEach((string) $funding->tenant_id, $users, function (User $user, array $cc) use ($funding, $n): ?AppNotification {
            $viz = $n['viz']($user->locale !== 'en');

            return $this->dispatcher->dispatch([
                'tenant_id' => $funding->tenant_id, 'user_id' => (int) $user->id,
                'client_workspace_id' => $funding->client_workspace_id, 'project_id' => $funding->project_id,
                'type' => 'project_budget', 'severity' => $n['severity'],
                'title' => $n['title_en'], 'message' => $n['message_en']."\n".FundingDisclaimer::text('en'), 'title_ar' => $n['title_ar'], 'message_ar' => $n['message_ar']."\n".FundingDisclaimer::text('ar'),
                'source' => 'funding', 'entity_type' => $n['entity_type'], 'entity_id' => $funding->project_id,
                'dedup_extra' => $n['dedup'], 'action_url' => '/budgets?project='.$funding->project_id, 'viz' => $viz,
                'cc' => $cc,
            ]);
        });
        DB::table('funding_notices')->where('project_id', $funding->project_id)->where('cycle', $n['cycle'])->where('state', $n['state'])->update(['recipients' => $sent]);

        return $sent;
    }

    /**
     * Spend against the budget as the mail shell's bar. Past the budget the plan mark moves back
     * (100 / ratio), so «over» reads as over and not as a full bar.
     *
     * @return array<string, mixed>|null
     */
    private function bar(?float $ratio, bool $ar, string $planAr = 'الميزانية', string $planEn = 'Budget'): ?array
    {
        if ($ratio === null || $ratio <= 0) {
            return null;
        }
        $used = (int) round(min(1.0, $ratio) * 100);
        $plan = $ratio > 1 ? (int) round(100 / $ratio) : 100;
        $pct = (int) round($ratio * 100);

        return ['type' => self::VIZ, 'used' => $used, 'plan' => $plan,
            'used_label' => ($ar ? 'الإنفاق ' : 'Spent ').$pct.'%', 'plan_label' => ($ar ? $planAr : $planEn)];
    }

    /**
     * The people who act on this budget, each checked against the client they would read about.
     *
     * @param  list<'manager'|'pm'|'team'|'admin'|'finance'>  $who
     * @return list<User>
     */
    private function audience(ProjectFunding $funding, array $who, ?int $exclude): array
    {
        $ids = [];
        $project = Project::query()->find($funding->project_id);
        $client = ClientWorkspace::query()->find($funding->client_workspace_id);

        if (in_array('manager', $who, true)) {
            $ids[] = $project->account_manager_id ?? $client?->owner_id;
        }
        if (in_array('team', $who, true)) {
            array_push($ids, ...ProjectMembership::withoutGlobalScopes()->where('project_id', $funding->project_id)
                ->where('status', 'active')->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()))
                ->pluck('user_id')->all());
        }
        /*
         * BUDGET-NOTICE-AUDIENCE-001 — Owner 2026-11-28: «تخص إدارة المشاريع أي كل مدير مشروع ومدير المساحة وكذلك المالية». The
         * workspace's administrators (the owner preset, `tenant-owner`) are told too, so the renewal is followed at every level.
         * They pass the same reach and money checks below as everyone else.
         */
        if (in_array('admin', $who, true)) {
            array_push($ids, ...DB::table('role_user as ru')
                ->join('roles as r', 'r.id', '=', 'ru.role_id')
                ->join('memberships as m', static fn ($j) => $j->on('m.user_id', '=', 'ru.user_id')->where('m.tenant_id', '=', $funding->tenant_id)->where('m.status', '=', 'active'))
                // MARKETING-ROLES-001 — the head of projects follows every project's budget, like the agency manager.
                // TEAM-ROLES-NAMED-001 — and a role the workspace started from the head of projects (never from the agency manager).
                ->where(fn ($q) => $q->whereIn('r.slug', [WorkspaceRolePresets::OWNER, WorkspaceRolePresets::PROJECTS_HEAD])->orWhere('r.based_on', WorkspaceRolePresets::PROJECTS_HEAD))
                ->where(fn ($q) => $q->where('r.tenant_id', $funding->tenant_id)->orWhereNull('r.tenant_id'))
                ->pluck('ru.user_id')->map(fn ($i) => (int) $i)->all());
        }
        /*
         * PM-BUDGET-NOTICE-001 — Owner 2026-11-29: «تنبيهات قرب انتهاء الميزانية واذا انتهت» reach EVERY project manager of the
         * project, not only the one named as its account manager. A member holding the project-manager preset is a candidate;
         * the reach check below keeps only those whose own clients or projects include this one.
         */
        if (in_array('pm', $who, true)) {
            array_push($ids, ...DB::table('role_user as ru')
                ->join('roles as r', 'r.id', '=', 'ru.role_id')
                ->join('memberships as m', static fn ($j) => $j->on('m.user_id', '=', 'ru.user_id')->where('m.tenant_id', '=', $funding->tenant_id)->where('m.status', '=', 'active'))
                // TEAM-ROLES-NAMED-001 — a role the workspace named itself, started from «مدير مشروع», is told the same.
                ->where(fn ($q) => $q->where('r.slug', WorkspaceRolePresets::PROJECT_MANAGER)->orWhere('r.based_on', WorkspaceRolePresets::PROJECT_MANAGER))
                ->where(fn ($q) => $q->where('r.tenant_id', $funding->tenant_id)->orWhereNull('r.tenant_id'))
                ->pluck('ru.user_id')->map(fn ($i) => (int) $i)->all());
        }
        if (in_array('finance', $who, true)) {
            $finance = DB::table('role_user as ru')
                ->join('roles as r', 'r.id', '=', 'ru.role_id')
                ->join('permission_role as pr', 'pr.role_id', '=', 'r.id')
                ->join('permissions as p', 'p.id', '=', 'pr.permission_id')
                ->where('p.key', 'funding.manage')
                ->where(fn ($q) => $q->where('r.tenant_id', $funding->tenant_id)->orWhereNull('r.tenant_id'))
                ->pluck('ru.user_id')->map(fn ($i) => (int) $i)->all();
            // ACCESS-CENTER-001 — a member given finance on their own is a finance reader too; one denied it is not.
            $overrides = DB::table('member_access_overrides')->where('tenant_id', $funding->tenant_id)->where('permission_key', 'funding.manage')->get(['user_id', 'effect']);
            $finance = array_merge($finance, $overrides->where('effect', 'allow')->pluck('user_id')->map(fn ($i) => (int) $i)->all());
            $denied = $overrides->where('effect', 'deny')->pluck('user_id')->map(fn ($i) => (int) $i)->all();
            array_push($ids, ...array_diff($finance, $denied));
        }

        $ids = array_values(array_unique(array_filter(array_map('intval', array_filter($ids)), static fn (int $id): bool => $id !== $exclude)));
        if ($ids === [] || $client === null) {
            return [];
        }

        return User::query()->inTenant($funding->tenant_id)->whereIn('id', $ids)->get()
            // Their own reach, then the same money rule the mail half applies (SpendAudience): the bell never
            // shows a figure the inbox would refuse.
            ->filter(fn (User $u): bool => $this->reaches($u, $client, $funding->project_id)
                && $this->abilities->allows($u, $funding->project_id, ProjectCapability::MONEY_VIEW))
            ->values()->all();
    }

    /**
     * Reach for a person who is not the one making the request: THEIR membership decides — its named
     * clients and its named projects are each a ceiling — then the explicit grants.
     */
    private function reaches(User $user, ClientWorkspace $client, string $projectId): bool
    {
        $membership = Membership::query()->with('scopes')->where('user_id', $user->id)
            ->where('tenant_id', $client->tenant_id)->where('status', 'active')->first();
        if ($membership === null) {
            return false;
        }

        $projects = $membership->projectScopeIds();
        if ($projects !== [] && ! in_array($projectId, $projects, true)) {
            return false;
        }

        $named = $membership->clientScopeIds();
        if ($named !== []) {
            return in_array((string) $client->id, $named, true);
        }
        if ($projects !== [] || $user->hasPermission('clients.view_all')) {
            return true;
        }
        if ($client->owner_id !== null && (int) $client->owner_id === (int) $user->id) {
            return true;
        }

        return DB::table('client_workspace_user')->where('client_workspace_id', $client->id)->where('user_id', $user->id)->exists();
    }
}
