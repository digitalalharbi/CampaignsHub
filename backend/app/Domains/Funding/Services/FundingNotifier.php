<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Support\BudgetFx;
use App\Domains\Funding\Support\FundingDisclaimer;
use App\Domains\Funding\Support\FundingMoney;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Spend\SpendLedger;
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
            $who = trim((string) ($actor->name ?? '')) ?: 'المالية';
            $whoEn = trim((string) ($actor->name ?? '')) ?: 'Finance';
            $amount = (float) $payment->amount_sar > 0 ? FundingMoney::format((float) $payment->amount_sar, 'SAR', 0) : null;

            $sent = 0;
            foreach ($users as $user) {
                try {
                    $r = $this->dispatcher->dispatch([
                        'tenant_id' => $funding->tenant_id, 'user_id' => (int) $user->id,
                        'client_workspace_id' => $funding->client_workspace_id, 'project_id' => $funding->project_id,
                        'type' => 'project_budget', 'severity' => 'warning',
                        'title_ar' => ($newClient ? 'عميل جديد بميزانية: ' : 'مشروع جديد بميزانية: ').$clientName,
                        'title' => ($newClient ? 'New client with a budget: ' : 'New project with a budget: ').$clientName,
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
                    ]);
                    $sent += $r === null ? 0 : 1;
                } catch (Throwable $e) {
                    report($e);
                }
            }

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

        // BUDGET-MODES-001 — a credit budget has no balance to run low: it has a ceiling (if any) and a month to invoice.
        $credit = $funding->payment_mode === 'credit';
        $sent = $credit ? $this->ceiling($funding) + $this->invoice($funding) : $this->strict($funding) + $this->balanceState($funding) + $this->steps($funding);

        return $sent + $this->plan($funding);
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
                $f['remaining'] !== null && $f['spent'] > 0 && ($f['remaining'] < $f['alert_floor'] || ($f['days_left'] !== null && $f['days_left'] < 7)) => 'low',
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
            $end = $f['period_end'];
            if (is_string($end) && $end < Carbon::today('Asia/Riyadh')->toDateString() && $this->claim($funding, $cycle, 'planned_end', $remaining)) {
                $claims[] = 'planned_end';
            }

            return $claims === [] ? null : [$claims, $f, $cycle];
        });
        if ($decision === null) {
            return 0;
        }
        [$claims, $f, $cycle] = $decision;
        $where = app(FundingWhere::class)->of((string) $funding->project_id);
        $users = $this->audience($funding, ['manager', 'pm', 'admin', 'finance'], null);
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
            'over_running' => ['critical', "تجاوزت الميزانية — الحملات شغّالة: {$clientName}", "Over budget — campaigns still spending: {$clientName}",
                'المتبقي: '.$money($remaining).$fxAr, 'Remaining: '.$money($remaining).$fxEn,
                'المطلوب: أوقف الحملات أو ضع لها حدًا، أو سجّل إضافة معتمدة', 'Action: stop or cap the campaigns, or record an approved amount'],
            'margin' => ['warning', "خلصت الميزانية — ضمن الهامش والحملات تصرف: {$clientName}", "Budget used up — within tolerance, still spending: {$clientName}",
                'المتبقي: '.$money($remaining).' · الهامش '.$money((float) $f['tolerance']), 'Remaining: '.$money($remaining).' · tolerance '.$money((float) $f['tolerance']),
                'المطلوب: أوقف الحملات قبل ما يتعدى الهامش، أو سجّل إضافة معتمدة', 'Action: stop the campaigns before the tolerance is passed, or record an approved amount'],
            default => ['warning', "انتهت الفترة المخططة والصرف مستمر: {$clientName}", "Planned period ended, spend goes on: {$clientName}",
                'الفترة المخططة انتهت '.$f['period_end'].' · المتبقي '.$money($remaining), 'The planned period ended '.$f['period_end'].' · remaining '.$money($remaining),
                'المطلوب: أكّد استمرار الحملات مع العميل أو أوقفها', 'Action: confirm with the client or stop the campaigns'],
        };
        $messageAr = implode("\n", array_filter([$headAr, $projectName, ...$lines(true), $where['campaigns'] === [] ? null : $roomAr, $stepAr, FundingDisclaimer::text('ar')]));
        $messageEn = implode("\n", array_filter([$headEn, $projectName, ...$lines(false), $where['campaigns'] === [] ? null : $roomEn, $stepEn, FundingDisclaimer::text('en')]));

        $sent = 0;
        foreach ($users as $user) {
            try {
                $n = $this->dispatcher->dispatch([
                    'tenant_id' => $funding->tenant_id, 'user_id' => (int) $user->id,
                    'client_workspace_id' => $funding->client_workspace_id, 'project_id' => $funding->project_id,
                    'type' => 'project_budget', 'kind' => $kind === 'over_running' ? 'budget_over' : 'budget_low',
                    'severity' => $severity, 'title' => $titleEn, 'message' => $messageEn, 'title_ar' => $titleAr, 'message_ar' => $messageAr,
                    'source' => 'funding', 'entity_type' => 'funding:'.$kind, 'entity_id' => $funding->project_id,
                    'dedup_extra' => 'cycle:'.$cycle.':'.$state,
                    'action_url' => '/budgets?project='.$funding->project_id.'&fix=1',
                    // A critical overspend while the campaigns still spend is not a notice a person can switch off or sleep through.
                    'urgent' => $kind === 'over_running',
                    'viz' => $this->bar($f['used_ratio'] !== null ? (float) $f['used_ratio'] : null, $user->locale !== 'en'),
                ]);
                $sent += $n === null ? 0 : 1;
            } catch (Throwable $e) {
                report($e);
            }
        }
        DB::table('funding_notices')->where('project_id', $funding->project_id)->where('cycle', $cycle)->where('state', $state)->update(['recipients' => $sent]);

        return $sent;
    }

    /** Platform names as the product says them (static: also read by {@see sendStrict()}'s line builder). */
    private static function platformName(string $provider, bool $ar): string
    {
        $ar_ = ['snapchat' => 'سناب شات', 'meta' => 'ميتا', 'tiktok' => 'تيك توك', 'google_ads' => 'قوقل', 'google' => 'قوقل', 'x' => 'إكس', 'linkedin' => 'لينكدإن', 'openai_ads' => 'شات جي بي تي', 'chatgpt_ads' => 'شات جي بي تي'];
        $en_ = ['snapchat' => 'Snapchat', 'meta' => 'Meta', 'tiktok' => 'TikTok', 'google_ads' => 'Google', 'google' => 'Google', 'x' => 'X', 'linkedin' => 'LinkedIn', 'openai_ads' => 'ChatGPT Ads', 'chatgpt_ads' => 'ChatGPT Ads'];

        return ($ar ? $ar_ : $en_)[$provider] ?? $provider;
    }

    /**
     * BUDGET-UNFUNDED-001 — «صرف بدون ميزانية»: a live project whose selected accounts spent in the last 7 days and which has no
     * budget at all (none, or only a deleted one). Critical, to the workspace administrators and finance, once a day until a
     * budget is added. The money is real; only its approval is missing.
     */
    public function unfunded(string $tenantId, ?Carbon $today = null): int
    {
        $today = Carbon::parse(($today ?? Carbon::today('Asia/Riyadh'))->toDateString());
        $q = DB::table('daily_metrics')->where('daily_metrics.tenant_id', $tenantId)->where('daily_metrics.metric_key', 'spend')
            ->whereNotIn('daily_metrics.source_type', ['estimated', 'modeled'])
            ->where('daily_metrics.metric_date', '>=', $today->copy()->subDays(7)->toDateString())
            ->whereRaw('COALESCE(daily_metrics.original_amount, daily_metrics.value) > 0')
            ->whereIn('daily_metrics.project_id', LiveProjects::idsQuery())
            ->whereNotExists(static fn ($b) => $b->from('project_funding as pf')->whereColumn('pf.project_id', 'daily_metrics.project_id')->whereNull('pf.voided_at'));
        BoundAccountVisibility::apply($q, 'daily_metrics');
        $projects = $q->distinct()->pluck('daily_metrics.project_id')->all();

        $sent = 0;
        foreach ($projects as $projectId) {
            $project = Project::query()->find($projectId);
            if ($project === null) {
                continue;
            }
            $ghost = new ProjectFunding(['tenant_id' => $tenantId, 'client_workspace_id' => $project->client_workspace_id, 'project_id' => $projectId]);
            $clientName = (string) (ClientWorkspace::query()->find($project->client_workspace_id)->name ?? '');
            $where = app(FundingWhere::class)->of((string) $projectId, $today);
            $spent7 = (float) collect(SpendLedger::accountDays([(string) $projectId], $today->copy()->subDays(7), $today))
                ->sum(static fn ($d): float => $d->currency === null || ($r = app(BudgetFx::class)->rate((string) $d->currency, 'SAR', Carbon::parse($d->date))) === null ? 0.0 : $d->amount * $r['rate']);
            $money = static fn (float $v): string => FundingMoney::format($v, 'SAR', 0);
            $plats = collect($where['campaigns'])->pluck('provider')->unique()->map(fn ($p): string => self::platformName((string) $p, true))->implode('، ');
            $platsEn = collect($where['campaigns'])->pluck('provider')->unique()->map(fn ($p): string => self::platformName((string) $p, false))->implode(', ');
            foreach ($this->audience($ghost, ['admin', 'finance'], null) as $user) {
                try {
                    $n = $this->dispatcher->dispatch([
                        'tenant_id' => $tenantId, 'user_id' => (int) $user->id,
                        'client_workspace_id' => $project->client_workspace_id, 'project_id' => $projectId,
                        'type' => 'project_budget', 'kind' => 'budget_over', 'severity' => 'critical',
                        'title' => "Spending with no budget: {$clientName}", 'title_ar' => "صرف بدون ميزانية: {$clientName}",
                        'message' => implode("\n", array_filter(['Spent in the last 7 days: '.$money($spent7), (string) $project->name, $platsEn !== '' ? 'Spending on: '.$platsEn : null, 'Action: add the approved budget or stop the campaigns', FundingDisclaimer::text('en')])),
                        'message_ar' => implode("\n", array_filter(['الإنفاق آخر 7 أيام: '.$money($spent7), (string) $project->name, $plats !== '' ? 'تصرف على: '.$plats : null, 'المطلوب: سجّل الميزانية المعتمدة أو أوقف الحملات', FundingDisclaimer::text('ar')])),
                        'source' => 'funding', 'entity_type' => 'funding:unfunded', 'entity_id' => $projectId,
                        'dedup_extra' => 'unfunded:'.$today->toDateString(),
                        'action_url' => '/budgets?add=1',
                        'urgent' => true,
                    ]);
                    $sent += $n === null ? 0 : 1;
                } catch (Throwable $e) {
                    report($e);
                }
            }
        }

        return $sent;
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
            // BUDGET-ALERT-USED-UP-001 — Owner 2026-12-01 (Experts Live: «وصل الإنفاق 90%» with nothing remaining). A budget at or
            // past 100% is used up: `balanceState` / `strict` say «انتهت» / «ضمن الهامش» / «تجاوزت»; a step never speaks for it.
            if ((float) $f['used_ratio'] >= 1.0 || ($f['remaining'] !== null && (float) $f['remaining'] <= 0)) {
                return null;
            }
            $pct = (float) $f['used_ratio'] * 100;
            $reached = array_values(array_filter($funding->thresholdPercents(), static fn (int $s): bool => $s < 100 && $pct >= $s));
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
    private function cycle(ProjectFunding $funding): int
    {
        return FundingPayment::query()->where('project_id', $funding->project_id)->count();
    }

    /** The open warnings of the cycle a renewal just ended are resolved, not left ringing. */
    private function closeOpen(ProjectFunding $funding): void
    {
        AppNotification::query()->where('project_id', $funding->project_id)->where('type', self::TYPE)
            ->whereIn('entity_type', ['funding:low', 'funding:over', 'funding:ended', 'funding:ceiling_near', 'funding:ceiling_over', 'funding:plan'])->whereNull('resolved_at')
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
        $sar = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);
        $sarEn = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);
        $asOf = $f['last_spend_day'];
        $days = $f['days_left'];
        $short = $f['remaining'] !== null && $f['remaining'] < 0;

        $pctNow = $f['ceiling_ratio'] !== null ? (int) round((float) $f['ceiling_ratio'] * 100) : null;
        [$severity, $titleAr, $titleEn, $lineAr, $lineEn, $stepAr, $stepEn] = match (true) {
            // BUDGET-MODES-001 — a credit budget has nothing «remaining»: it says the ceiling (if any) and that it is invoiced later.
            $state === 'added' && $f['payment_mode'] === 'credit' => ['info', "أُضيفت ميزانية بالأجل: {$clientName}", "Credit budget added: {$clientName}",
                $f['ceiling'] !== null ? 'الحد '.$sar($f['ceiling']).' · تُفوتر لاحقًا بالإنفاق' : 'بلا حد · تُفوتر لاحقًا بالإنفاق',
                $f['ceiling'] !== null ? 'Limit '.$sarEn($f['ceiling']).' · invoiced later by spend' : 'No limit · invoiced later by spend',
                'الخطوة: تابع الحملات — فريق الحملات', 'Next: run the campaigns — campaigns team'],
            $state === 'ceiling_near' => ['warning', "قرّبت من الحد: {$clientName}", "Near the limit: {$clientName}",
                'الإنفاق '.$sar($f['spent']).' من حد '.$sar($f['ceiling']).($pctNow !== null ? " ({$pctNow}%)" : ''),
                'Spent '.$sarEn($f['spent']).' of a '.$sarEn($f['ceiling']).' limit'.($pctNow !== null ? " ({$pctNow}%)" : ''),
                'الخطوة: راجع الحد مع العميل — مدير المشروع، وتعديله — المالية', 'Next: review the limit with the client — project manager; edit it — finance'],
            $state === 'ceiling_over' => ['critical', "تجاوزت الحد: {$clientName}", "Over the limit: {$clientName}",
                'الإنفاق زاد على الحد بـ '.$sar((float) $f['spent'] - (float) $f['ceiling']), 'Spend is '.$sarEn((float) $f['spent'] - (float) $f['ceiling']).' over the limit',
                'الخطوة: راجع الحد مع العميل — مدير المشروع، وتعديله — المالية', 'Next: review the limit with the client — project manager; edit it — finance'],
            $state === 'added' && ! $short => ['info', "أُضيفت ميزانية: {$clientName}", "Budget added: {$clientName}",
                isset($f['added_amount']) && $f['added_before'] !== null
                    ? 'أُضيف '.$sar($f['added_amount']).' · المتبقي قبل '.($f['added_before'] < 0 ? '−' : '').$sar($f['added_before']).' ← بعد '.$sar($f['remaining'])
                    : 'المتبقي '.$sar($f['remaining']),
                isset($f['added_amount']) && $f['added_before'] !== null
                    ? 'Added '.$sarEn($f['added_amount']).' · remaining before '.($f['added_before'] < 0 ? '−' : '').$sarEn($f['added_before']).' → after '.$sarEn($f['remaining'])
                    : 'Remaining '.$sarEn($f['remaining']),
                'الخطوة: تابع الحملات — فريق الحملات', 'Next: run the campaigns — campaigns team'],
            // A top-up that does not cover what was already spent says so, never a positive «remaining».
            $state === 'added' => ['warning', "أُضيفت ميزانية: {$clientName}", "Budget added: {$clientName}",
                'الإنفاق ما زال أعلى من الميزانية بـ '.$sar($f['remaining']), 'Spend is still '.$sarEn($f['remaining']).' over the budget',
                'الخطوة: جدّد الميزانية مع العميل — مدير المشروع، وتسجيلها — المالية', 'Next: renew with the client — project manager; record it — finance'],
            str_starts_with($state, 'pct:') => [(int) substr($state, 4) >= 90 ? 'warning' : 'info',
                'وصل الإنفاق '.substr($state, 4)."% من الميزانية: {$clientName}", 'Spend reached '.substr($state, 4)."% of the budget: {$clientName}",
                'الإنفاق '.$sar($f['spent']).' من '.$sar($f['approved']).' · المتبقي '.$sar($f['remaining']),
                'Spent '.$sarEn($f['spent']).' of '.$sarEn($f['approved']).' · remaining '.$sarEn($f['remaining']),
                'الخطوة: راجع الميزانية مع العميل — مدير المشروع', 'Next: review the budget with the client — project manager'],
            ($state === 'over' && ! $short) || $state === 'ended' => ['critical', "انتهت الميزانية: {$clientName}", "Budget used up: {$clientName}",
                'صُرفت الميزانية كاملة '.$sar($f['approved']).' والمتبقي صفر', 'The whole budget of '.$sarEn($f['approved']).' is spent; nothing remains',
                'الخطوة: جدّد الميزانية مع العميل — مدير المشروع، وتسجيلها — المالية', 'Next: renew with the client — project manager; record it — finance'],
            $state === 'over' => ['critical', "تجاوزت الميزانية: {$clientName}", "Over budget: {$clientName}",
                'الإنفاق زاد على الميزانية بـ '.$sar($f['remaining']), 'Spend is '.$sarEn($f['remaining']).' over the budget',
                'الخطوة: جدّد الميزانية مع العميل — مدير المشروع، وتسجيلها — المالية', 'Next: renew with the client — project manager; record it — finance'],
            default => ['warning', "قرّبت تخلص: {$clientName}", "Running low: {$clientName}",
                'المتبقي '.$sar($f['remaining']).($days !== null ? " · يكفي تقريبًا {$days} يوم" : ''),
                'Remaining '.$sarEn($f['remaining']).($days !== null ? " · about {$days} days left" : ''),
                'الخطوة: جدّد الميزانية مع العميل — مدير المشروع، وتسجيلها — المالية', 'Next: renew with the client — project manager; record it — finance'],
        };

        // The day the spend was last read — or, before any spend arrived, no claim about it at all.
        $messageAr = implode("\n", [$lineAr, $asOf !== null ? "{$projectName} · الإنفاق حتى {$asOf}" : $projectName, $stepAr, FundingDisclaimer::text('ar')]);
        $messageEn = implode("\n", [$lineEn, $asOf !== null ? "{$projectName} · spend up to {$asOf}" : $projectName, $stepEn, FundingDisclaimer::text('en')]);
        $ratio = $f['used_ratio'] !== null ? (float) $f['used_ratio'] : null;

        $sent = 0;
        foreach ($users as $user) {
            try {
                $n = $this->dispatcher->dispatch([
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
                ]);
                $sent += $n === null ? 0 : 1;
            } catch (Throwable $e) {
                report($e);
            }
        }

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
            'title_ar' => "فرق عن الخطة: {$clientName}", 'title_en' => "Off plan: {$clientName}",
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
        $sar = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);
        $sarEn = static fn (?float $v): string => FundingMoney::format(abs((float) $v), 'SAR', 0);

        return $this->push($funding, $users, [
            'severity' => 'info',
            'entity_type' => 'funding:invoice', 'dedup' => 'invoice:'.$month['month'], 'state' => 'invoice_'.$month['month'], 'cycle' => 0,
            'title_ar' => "جاهز للفوترة: {$clientName}", 'title_en' => "Ready to invoice: {$clientName}",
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
        $sent = 0;
        foreach ($users as $user) {
            try {
                $viz = $n['viz']($user->locale !== 'en');
                $r = $this->dispatcher->dispatch([
                    'tenant_id' => $funding->tenant_id, 'user_id' => (int) $user->id,
                    'client_workspace_id' => $funding->client_workspace_id, 'project_id' => $funding->project_id,
                    'type' => 'project_budget', 'severity' => $n['severity'],
                    'title' => $n['title_en'], 'message' => $n['message_en']."\n".FundingDisclaimer::text('en'), 'title_ar' => $n['title_ar'], 'message_ar' => $n['message_ar']."\n".FundingDisclaimer::text('ar'),
                    'source' => 'funding', 'entity_type' => $n['entity_type'], 'entity_id' => $funding->project_id,
                    'dedup_extra' => $n['dedup'], 'action_url' => '/budgets?project='.$funding->project_id, 'viz' => $viz,
                ]);
                $sent += $r === null ? 0 : 1;
            } catch (Throwable $e) {
                report($e);
            }
        }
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
                ->whereIn('r.slug', [WorkspaceRolePresets::OWNER, WorkspaceRolePresets::PROJECTS_HEAD])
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
                ->where('r.slug', WorkspaceRolePresets::PROJECT_MANAGER)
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
