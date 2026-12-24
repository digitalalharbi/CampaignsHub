<?php

declare(strict_types=1);

namespace App\Domains\Automation\Services;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Automation\Models\AutomationRule;
use App\Domains\Automation\Models\AutomationRuleAction;
use App\Domains\Automation\Models\AutomationRuleRun;
use App\Domains\Automation\Support\RuleAudience;
use App\Domains\Automation\Support\RuleCatalog;
use App\Domains\Automation\Support\RuleReadings;
use App\Domains\Campaigns\Management\WriteCapabilityRegistry;
use App\Domains\Campaigns\Support\ObjectiveResult;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Funding\Support\FundingMoney;
use App\Domains\Metrics\Services\DisplayCurrencyAdapter;
use App\Domains\Metrics\Services\ReportingCurrency;
use App\Domains\Notifications\Services\NotificationDispatcher;
use App\Domains\Projects\Models\Project;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * AUTO-RULES-001 — one evaluation of one rule.
 *
 * Reads the rule's objects and their figures for each condition's window (the rule's own timezone), joins
 * the conditions with AND or OR, and for each match takes the rule's action IN ITS MODE:
 *
 *  - monitor: records the match and notifies the rule's author; nothing is asked of a platform;
 *  - recommend: files a proposal in the approval gateway that a person must decide — even where the
 *    trust ladder would let an agent's proposal run on its own;
 *  - auto: files the proposal and lets the gateway carry it out ONLY where the Owner granted that action
 *    class on the trust ladder and the project's record still qualifies; anything else waits for a person.
 *
 * Safeguards: an object acted on by this rule inside its cooldown is skipped; an object with an open
 * proposal for a different action, or an opposite budget move by any rule inside the cooldown, is
 * skipped as a conflict; a failed write is not retried until the cooldown passes; a run acts on at most
 * MAX_ACTIONS objects. A dry run evaluates and reports and changes nothing.
 */
final class RuleEvaluator
{
    public const MAX_ACTIONS = 50;

    public function __construct(
        private readonly RuleTargets $targets,
        private readonly RuleMetrics $metrics,
        private readonly ProposalService $proposals,
        private readonly NotificationDispatcher $notifications,
        private readonly DisplayCurrencyAdapter $display,
        private readonly FundingBalance $funding,
        private readonly RuleAudience $audience,
    ) {}

    /** @var array<string, array<string, mixed>|null> the project's budget reading, once per run (RULES-BUDGET-END-001) */
    private array $budgets = [];

    /** @return array{run: AutomationRuleRun, results: list<array<string, mixed>>} */
    public function evaluate(AutomationRule $rule, string $trigger = 'schedule', bool $dryRun = false): array
    {
        $this->budgets = []; // a worker keeps this object between runs: a budget read is never carried into the next one
        $run = AutomationRuleRun::withoutGlobalScopes()->create([
            'tenant_id' => $rule->tenant_id, 'rule_id' => $rule->getKey(), 'dry_run' => $dryRun, 'trigger' => $dryRun ? 'dry_run' : $trigger,
            'status' => 'running', 'started_at' => Carbon::now(),
        ]);
        $results = [];

        try {
            $tz = (string) (($rule->schedule['timezone'] ?? null) ?: 'Asia/Riyadh');
            $today = Carbon::now($tz)->startOfDay();
            $targets = $this->targets->for($rule);
            $figures = $this->figures($rule, $targets, $today);
            $acted = 0;

            foreach ($targets as $t) {
                [$row, $matched, $read] = $this->verdict($rule, $t, $figures, $today);

                if (! $matched || $dryRun) {
                    $results[] = $this->said($rule, $row, $t, $matched);

                    continue;
                }
                if ($acted >= self::MAX_ACTIONS) {
                    $results[] = $row + $this->record($rule, $run, $t, $read, 'skipped_run_cap', 'This run reached its limit of '.self::MAX_ACTIONS.' actions.');

                    continue;
                }

                $outcome = $this->act($rule, $run, $t, $read, self::MAX_ACTIONS - $acted);
                if (isset($outcome['acted_count'])) {
                    $acted += (int) $outcome['acted_count'];
                    unset($outcome['acted_count']);
                } elseif (in_array($outcome['status'], AutomationRuleAction::ACTED, true)) {
                    $acted++;
                }
                $results[] = $row + $outcome;
            }

            $count = static fn (callable $f): int => count(array_filter($results, $f));
            $run->forceFill([
                'evaluated' => count($targets),
                'matched' => $count(static fn ($r) => $r['matched']),
                'acted' => $count(static fn ($r) => in_array($r['status'], AutomationRuleAction::ACTED, true)),
                'skipped' => $count(static fn ($r) => str_starts_with((string) $r['status'], 'skipped') || str_starts_with((string) $r['status'], 'unsupported') || $r['status'] === 'awaiting_credentials'),
                'failed' => $count(static fn ($r) => $r['status'] === 'failed'),
                'status' => 'done', 'finished_at' => Carbon::now(),
            ])->save();
            if (! $dryRun) {
                $this->report($rule, $run);
            }
        } catch (Throwable $e) {
            report($e);
            $run->forceFill(['status' => 'failed', 'error' => mb_substr($e->getMessage(), 0, 300), 'finished_at' => Carbon::now()])->save();
        }

        if (! $dryRun) {
            $rule->forceFill([
                'last_run_at' => Carbon::now(),
                'last_result' => $run->status === 'failed' ? 'failed' : ($run->matched === 0 ? 'no_change_required' : ($run->acted > 0 ? 'acted' : 'matched_not_acted')),
            ])->save();
        }

        return ['run' => $run->fresh() ?? $run, 'results' => $results];
    }

    /**
     * OPS-V2-RULE-PREVIEW-001 — what a rule that is not saved yet would match now: the dry run's own judgement of each object, with
     * no run recorded, nothing asked of a platform and nothing written. The builder draws it beside the form as it is filled in.
     *
     * @return list<array<string, mixed>>
     */
    public function preview(AutomationRule $rule): array
    {
        $this->budgets = [];
        $tz = (string) (($rule->schedule['timezone'] ?? null) ?: 'Asia/Riyadh');
        $today = Carbon::now($tz)->startOfDay();
        $targets = $this->targets->for($rule);
        $figures = $this->figures($rule, $targets, $today);

        return array_map(function (array $t) use ($rule, $figures, $today): array {
            [$row, $matched] = $this->verdict($rule, $t, $figures, $today);

            return $this->said($rule, $row, $t, $matched);
        }, $targets);
    }

    /**
     * One object judged, as a person reads it: matched or not, the figures read, the indicator's Arabic name and value, and the
     * exact reason when it was not judged (CONS-I-DRYRUN).
     *
     * @param  array<string, mixed>  $t
     * @param  array<string, mixed>  $figures
     * @return array{0: array<string, mixed>, 1: bool, 2: array<string, mixed>}
     */
    private function verdict(AutomationRule $rule, array $t, array $figures, Carbon $today): array
    {
        [$matched, $read, $why, $readings] = $this->judge($rule, $t, $figures, $today);

        return [['target' => $t, 'matched' => $matched, 'metrics' => $read, 'note' => $why, 'readings' => $readings, 'reason' => $this->reason($rule, $why, $readings, $figures, $t)], $matched, $read];
    }

    /**
     * The status a judged object reads without acting: why it was not matched, or `would_<action>` with the change it would ask.
     *
     * @param  array<string, mixed>  $row
     * @param  array<string, mixed>  $t
     * @return array<string, mixed>
     */
    private function said(AutomationRule $rule, array $row, array $t, bool $matched): array
    {
        if (! $matched) {
            return $row + ['status' => match ($row['note']) {
                null => 'not_matched',
                'no_figure' => 'skipped_no_figure',
                default => 'skipped_insufficient_data',
            }];
        }

        return $row + ['status' => 'would_'.$rule->action['type']] + $this->plan($rule, $t);
    }

    /**
     * Figures per window used by the conditions, plus the previous window when a trend is asked, plus yesterday.
     *
     * @param  list<array<string, mixed>>  $targets
     * @return array<string, array<string, array<string, float|null>>> key => id => figures
     */
    private function figures(AutomationRule $rule, array $targets, Carbon $today): array
    {
        $ids = array_column($targets, 'id');
        $windows = [1];
        $trend = false;
        $active = [];
        $age = false;
        foreach ((array) $rule->conditions as $c) {
            $windows[] = (int) ($c['window_days'] ?? 7);
            $trend = $trend || str_ends_with((string) ($c['metric'] ?? ''), '_change_pct');
            if (($c['metric'] ?? null) === 'active_days') {
                $active[] = (int) ($c['window_days'] ?? 7);
            }
            $age = $age || ($c['metric'] ?? null) === 'age_days';
        }
        $out = [];
        /*
         * RULES-COMPLETE-DAYS-001 — a rule judges COMPLETE days only. Owner 2026-12-03: «يكون فترة كافية للقياس والحكم»;
         * performance is measured on yesterday's completed data, never on a day still running (a 09:00 run read nine hours
         * of today inside its «last 7 days», and a «spend today» against the daily budget at 09:00 is near nothing).
         * Every window therefore ends YESTERDAY in the rule's own timezone: «7 days» is the seven complete days before today.
         */
        $end = $today->copy()->subDay();
        foreach (array_unique($windows) as $w) {
            $from = $end->copy()->subDays($w - 1);
            $out["cur:{$w}"] = $this->metrics->window((string) $rule->project_id, (string) $rule->level, $ids, $from, $end);
            if ($trend) {
                $out["prev:{$w}"] = $this->metrics->window((string) $rule->project_id, (string) $rule->level, $ids, $from->copy()->subDays($w), $from->copy()->subDay());
            }
            if (in_array($w, $active, true)) {
                $out["active:{$w}"] = $this->metrics->activeDays((string) $rule->project_id, (string) $rule->level, $ids, $from, $end);
            }
        }
        if ($age && $rule->level !== 'campaign') {
            $out['first'] = $this->metrics->firstDelivery((string) $rule->project_id, (string) $rule->level, $ids);
        }

        return $out;
    }

    /**
     * @param  array<string, mixed>  $t
     * @return array{0: bool, 1: array<string, mixed>, 2: ?string, 3: list<array<string, mixed>>} matched, figures read, why not judged, readings
     */
    private function judge(AutomationRule $rule, array $t, array $figures, Carbon $today): array
    {
        $read = [];
        $readings = [];
        $results = [];
        $maxWindow = 1;

        foreach ((array) $rule->conditions as $c) {
            $metric = (string) $c['metric'];
            $w = (int) ($c['window_days'] ?? 7);
            $maxWindow = max($maxWindow, $w);
            $value = $this->inRuleCurrency($rule, $metric, $this->value($rule, $metric, $w, $t, $figures, $today), $today);
            $read["{$metric}@{$w}d"] = $value;
            $readings[] = $this->reading($rule, $metric, $w, $value, $t, $figures);
            $results[] = $value === null ? null : $this->compare($value, (string) $c['operator'], $c['value']);
        }

        // Data sufficiency: below the rule's minimum spend nothing is judged — too little to act on (both in the rule's currency).
        $spend = $this->inRuleCurrency($rule, 'spend', $figures["cur:{$maxWindow}"][$t['id']]['spend'] ?? null, $today);
        if ($rule->min_spend !== null && ($spend === null || $spend < (float) $rule->min_spend)) {
            return [false, $read, 'below_min_spend', $readings];
        }

        $matched = $rule->logic === 'any'
            ? in_array(true, $results, true)
            : $results !== [] && ! in_array(false, $results, true) && ! in_array(null, $results, true);

        /*
         * A figure nobody measured is not a miss. When no condition was judged false and at least one had
         * no figure — nothing was reported for this object in the window (missing, delayed or inaccessible
         * data, never a claim that the platform cannot supply the metric) — the object was not judged, and the history says so instead of «not matched».
         */
        if (! $matched && in_array(null, $results, true) && ! in_array(false, $results, true)) {
            return [false, $read, 'no_figure', $readings];
        }

        return [$matched, $read, null, $readings];
    }

    /**
     * FX-APPLY-001 — the currency the rule's money limits are stated in: its own, else the workspace's display currency.
     */
    public function ruleCurrency(AutomationRule $rule): string
    {
        $own = is_string($rule->currency ?? null) && preg_match('/^[A-Z]{3}$/', strtoupper((string) $rule->currency)) === 1 ? strtoupper((string) $rule->currency) : null;

        return $own ?? $this->display->displayCurrency((string) $rule->project_id);
    }

    /**
     * FX-APPLY-001 — every object's money figure is converted INTO the rule's currency BEFORE it is compared with the limit.
     *
     * The figures are the reporting basis (`ReportingCurrency::DEFAULT`, USD): each platform row was converted from its own
     * currency (a EUR account's 12 EUR at 1.12 is 13.44 USD) at ingest by the same engine. A rule in another currency (SAR)
     * converts that figure through FxEngine; no rate → null («no_rate»), never the raw number compared with the limit.
     */
    private function inRuleCurrency(AutomationRule $rule, string $metric, float|string|null $value, Carbon $today): float|string|null
    {
        if (! is_float($value) || (RuleCatalog::METRICS[$metric][2] ?? null) !== 'money') {
            return $value;
        }
        $to = $this->ruleCurrency($rule);
        if ($to === ReportingCurrency::DEFAULT) {
            return $value;
        }

        return $this->display->to($to, $value, ReportingCurrency::DEFAULT, $today)['amount'];
    }

    /** @param array<string, mixed> $t */
    private function value(AutomationRule $rule, string $metric, int $w, array $t, array $figures, Carbon $today): float|string|null
    {
        $cur = $figures["cur:{$w}"][$t['id']] ?? [];

        return match ($metric) {
            'delivery_status' => strtolower((string) ($t['status'] ?? '')) ?: null,
            'age_days' => $this->age($rule, $t, $figures, $today),
            // RULES-ACTIVE-DAYS-001 — nothing reported in the window is not «0 days»: the object was not judged.
            'active_days' => ($cur['spend'] ?? null) === null ? null : (float) ($figures["active:{$w}"][$t['id']] ?? 0),
            'budget_utilization' => $this->budgetUtilization($rule, $t, $figures),
            'result_count', 'cost_per_result' => $this->objectiveResult($metric, $t, $cur),
            'total_budget_utilization', 'days_to_end' => $this->budgetEnd($rule, $metric, $today),
            'spend_change_pct', 'cpa_change_pct', 'roas_change_pct' => $this->change(substr($metric, 0, -11), $cur, $figures["prev:{$w}"][$t['id']] ?? []),
            default => $cur[$metric] ?? null,
        };
    }

    /**
     * RULES-OBJECTIVE-RESULT-001 — «النتيجة» is what the object's own objective buys: orders for sales, landing page views
     * (else clicks) for traffic, leads for leads, impressions for awareness… through the product's ONE table
     * ({@see ObjectiveResult}). An object whose objective nobody classified has no result and is not judged, and neither is one
     * whose platform never sent the figure its objective is read from — «لا تتوفر بيانات», never zero.
     *
     * @param  array<string, mixed>  $t
     * @param  array<string, float|null>  $cur
     */
    private function objectiveResult(string $metric, array $t, array $cur): ?float
    {
        $row = array_filter($cur, static fn ($v): bool => $v !== null);
        if (($cur['money_withheld'] ?? null) !== null) {
            $row['spend_withheld_rows'] = 1;
            unset($row['spend']);
        }
        $r = ObjectiveResult::resolve(ObjectiveResult::familyOf($t['objective'] ?? null), $row);
        $value = $metric === 'result_count' ? $r['result'] : $r['cost_per_result'];

        return $value === null ? null : (float) $value;
    }

    /**
     * RULES-BUDGET-END-001 — how much of the project's WHOLE budget is used, and how many days remain to its planned end,
     * read through the one reading every budget page shares ({@see FundingBalance::of}), never a figure of this engine's own.
     * A project with no recorded budget, one open «على الأداء» or one with no planned end has no such figure: null, which is
     * «no data», never 0 % and never «0 days left» — a rule must not stop a campaign on a number nobody recorded.
     *
     * @return float|null percent for `total_budget_utilization`; whole days (negative once past) for `days_to_end`
     */
    private function budgetEnd(AutomationRule $rule, string $metric, Carbon $today): ?float
    {
        $key = (string) $rule->project_id;
        if (! array_key_exists($key, $this->budgets)) {
            $funding = ProjectFunding::withoutGlobalScopes()->where('project_id', $rule->project_id)->whereNull('voided_at')->first();
            $this->budgets[$key] = $funding === null || $funding->onPerformance() ? null : $this->funding->of($funding, $today);
        }
        $b = $this->budgets[$key];
        if ($b === null) {
            return null;
        }
        if ($metric === 'total_budget_utilization') {
            return ($b['used_ratio'] ?? null) === null ? null : round((float) $b['used_ratio'] * 100, 2);
        }

        return ($b['period_end'] ?? null) === null ? null : (float) $today->copy()->startOfDay()->diffInDays(Carbon::parse((string) $b['period_end'], $today->getTimezone())->startOfDay(), false);
    }

    /**
     * RULES-AD-OWN-AGE-001 — a campaign is as old as its creation on the platform; an ad group or an ad as old as its OWN
     * first delivered day (Owner 2026-12-03: «مضى على الإعلان أكثر من 7 أيام»), never its campaign's.
     *
     * @param  array<string, mixed>  $t
     */
    private function age(AutomationRule $rule, array $t, array $figures, Carbon $today): ?float
    {
        $start = $rule->level === 'campaign' ? $t['started_at'] : ($figures['first'][$t['id']] ?? null);

        return $start !== null ? (float) Carbon::parse($start, $today->getTimezone())->startOfDay()->diffInDays($today->copy()->startOfDay()) : null;
    }

    /**
     * CONS-I-BUDGET — yesterday's spend (the last complete day, RULES-COMPLETE-DAYS-001) over the object's daily budget,
     * both in the DISPLAY currency.
     *
     * Spend is the converted column (the reporting currency); the budget is in the account's own currency, so it is
     * converted through the one adapter before the division — a SAR budget against a USD spend is the 3.75 trap.
     * No budget from the platform, no spend yesterday, or no rate: null, and {@see unavailable()} says which.
     *
     * @param  array<string, mixed>  $t
     */
    private function budgetUtilization(AutomationRule $rule, array $t, array $figures): ?float
    {
        $budget = (float) ($t['daily_budget'] ?? 0);
        $spend = $figures['cur:1'][$t['id']]['spend'] ?? null;
        if ($budget <= 0 || $spend === null) {
            return null;
        }
        // Both figures in the reporting basis before the division: the budget is in the account's own currency.
        $converted = $this->display->to(ReportingCurrency::DEFAULT, $budget, $t['currency'] ?? null);

        return $converted['amount'] !== null && $converted['amount'] > 0 ? $spend / $converted['amount'] * 100 : null;
    }

    /**
     * Why a metric has no value for this object — one code per cause, so the history can say it in words.
     *
     * @param  array<string, mixed>  $t
     */
    private function unavailable(AutomationRule $rule, string $metric, array $t, array $figures, int $w): string
    {
        return match ($metric) {
            'age_days' => $rule->level === 'campaign' ? 'no_creation_date' : 'no_delivery_yet',
            'delivery_status' => 'no_status',
            'total_budget_utilization' => 'no_total_budget',
            'days_to_end' => 'no_budget_end',
            'budget_utilization' => match (true) {
                (float) ($t['daily_budget'] ?? 0) <= 0 => 'no_daily_budget',
                ($figures['cur:1'][$t['id']]['spend'] ?? null) === null => 'no_spend_yesterday',
                default => 'no_rate',
            },
            'spend_change_pct', 'cpa_change_pct', 'roas_change_pct' => 'no_comparison',
            // FX-APPLY-001 — money with a withheld (unconverted) part, or no rate into the rule's currency: never compared raw.
            default => (RuleCatalog::METRICS[$metric][2] ?? null) === 'money'
                && (($figures["cur:{$w}"][$t['id']]['money_withheld'] ?? null) !== null || ($figures["cur:{$w}"][$t['id']][$metric] ?? null) !== null)
                ? 'no_rate_money' : 'not_reported',
        };
    }

    /**
     * One reading, as a person meets it: the Arabic name of the indicator and the window, the value (money already in the
     * display currency), and — when there is none — the exact reason in words instead of «cpa@7d».
     *
     * @param  array<string, mixed>  $t
     * @return array<string, mixed>
     */
    private function reading(AutomationRule $rule, string $metric, int $w, float|string|null $value, array $t, array $figures): array
    {
        $def = RuleCatalog::METRICS[$metric] ?? [$metric, $metric, 'count'];
        $kind = $def[2];
        $code = $value === null ? $this->unavailable($rule, $metric, $t, $figures, $w) : null;
        $currency = $kind === 'money' ? $this->ruleCurrency($rule) : null;

        return [
            'metric' => $metric, 'window_days' => $w,
            'name_ar' => $def[0].($this->windowless($metric) ? '' : ' ('.RuleReadings::window($w).')'),
            'name_en' => $def[1].($this->windowless($metric) ? '' : ' ('.($w === 1 ? 'yesterday' : "last {$w} d to yesterday").')'),
            'kind' => $kind, 'value' => is_float($value) ? round($value, 2) : $value, 'currency' => $currency,
            'text_ar' => RuleReadings::valueText($value, $kind, $currency, $code),
            'reason_code' => $code, 'reason_ar' => $code === null ? null : RuleReadings::reasonAr($code, $this->ruleCurrency($rule)),
        ];
    }

    private function windowless(string $metric): bool
    {
        return in_array($metric, ['age_days', 'delivery_status', 'budget_utilization'], true);
    }

    /**
     * The one sentence for an object nobody judged: «بيانات غير كافية» and WHY — age, status, spend or missing data.
     *
     * @param  list<array<string, mixed>>  $readings
     * @return array{code: string, ar: string}|null
     */
    private function reason(AutomationRule $rule, ?string $why, array $readings, array $figures, array $t): ?array
    {
        if ($why === 'below_min_spend') {
            $w = 1;
            foreach ((array) $rule->conditions as $c) {
                $w = max($w, (int) ($c['window_days'] ?? 7));
            }
            $spend = $this->inRuleCurrency($rule, 'spend', $figures["cur:{$w}"][$t['id']]['spend'] ?? null, Carbon::today());
            $cur = $this->ruleCurrency($rule);
            $has = $spend === null ? 'ما فيه إنفاق مسجّل' : 'الإنفاق '.FundingMoney::withMark(number_format((float) $spend, 2), $cur);

            return ['code' => 'below_min_spend', 'ar' => 'بيانات غير كافية: '.$has.' والحد الأدنى '.FundingMoney::withMark(number_format((float) $rule->min_spend, 2), $cur)];
        }
        if ($why === 'no_figure') {
            foreach ($readings as $r) {
                if ($r['reason_code'] !== null) {
                    return ['code' => (string) $r['reason_code'], 'ar' => 'بيانات غير كافية: '.$r['name_ar'].' — '.$r['reason_ar']];
                }
            }
        }

        return null;
    }

    private function change(string $base, array $cur, array $prev): ?float
    {
        $a = $cur[$base] ?? null;
        $b = $prev[$base] ?? null;

        return $a !== null && $b !== null && $b != 0.0 ? ($a - $b) / $b * 100 : null;
    }

    private function compare(float|string $value, string $op, mixed $target): bool
    {
        if (is_string($value)) {
            return $op === 'eq' && $value === strtolower((string) $target);
        }
        $t = (float) $target;

        return match ($op) {
            'gt' => $value > $t, 'gte' => $value >= $t, 'lt' => $value < $t, 'lte' => $value <= $t,
            'eq' => abs($value - $t) < 1e-9, default => false,
        };
    }

    /**
     * What the action would change: the gateway action and, for a budget, the before and after values.
     *
     * @param  array<string, mixed>  $t
     * @return array{gateway: ?string, before: ?array<string, mixed>, after: ?array<string, mixed>}
     */
    private function plan(AutomationRule $rule, array $t): array
    {
        $type = (string) $rule->action['type'];
        $pct = (float) ($rule->action['percent'] ?? 0);

        $factor = 1 + ($type === 'budget_increase' ? $pct : -$pct) / 100;

        return match ($type) {
            'pause' => ['gateway' => 'pause', 'before' => ['status' => $t['status']], 'after' => ['status' => 'paused']],
            'resume' => ['gateway' => 'resume', 'before' => ['status' => $t['status']], 'after' => ['status' => 'active']],
            'budget_increase', 'budget_decrease' => [
                'gateway' => 'set_daily_budget',
                'before' => ['daily_budget' => $t['daily_budget'], 'currency' => $t['currency']],
                'after' => match (true) {
                    $t['daily_budget'] === null => null,
                    ($t['budget_source'] ?? 'self') === 'self' => ['daily_budget' => round($t['daily_budget'] * $factor, 2), 'currency' => $t['currency']],
                    // AUTO-RULES-SQUAD-BUDGET-001 — the budget lives on the ad sets: each moves by the same percent.
                    ($t['budget_source'] ?? null) === 'ad_sets' && ($t['budget_children'] ?? []) !== [] => $this->adSetPlan($t, $factor),
                    default => null,
                },
            ],
            default => ['gateway' => null, 'before' => null, 'after' => null],
        };
    }

    /**
     * The campaign's new total and, per ad set that holds its money, that ad set's before and after.
     *
     * @param  array<string, mixed>  $t
     * @return array{daily_budget: float, currency: ?string, ad_sets: list<array{external_id: string, name: ?string, before: float, after: float}>}
     */
    private function adSetPlan(array $t, float $factor): array
    {
        $sets = array_map(static fn (array $c): array => [
            'external_id' => (string) $c['external_id'], 'name' => $c['name'] ?? null,
            'before' => (float) $c['daily_budget'], 'after' => round((float) $c['daily_budget'] * $factor, 2),
        ], (array) $t['budget_children']);

        return ['daily_budget' => round(array_sum(array_column($sets, 'after')), 2), 'currency' => $t['currency'], 'ad_sets' => $sets];
    }

    /**
     * @param  array<string, mixed>  $t
     * @param  array<string, mixed>  $read
     * @return array<string, mixed>
     */
    private function act(AutomationRule $rule, AutomationRuleRun $run, array $t, array $read, int $room = self::MAX_ACTIONS): array
    {
        $type = (string) $rule->action['type'];
        $plan = $this->plan($rule, $t);
        $since = Carbon::now()->subHours(max(0, (int) $rule->cooldown_hours));

        $recent = AutomationRuleAction::withoutGlobalScopes()->where('rule_id', $rule->getKey())
            ->where('target_external_id', $t['external_id'])->whereIn('status', AutomationRuleAction::ACTED)->where('created_at', '>=', $since)->exists();
        if ($recent) {
            return $this->record($rule, $run, $t, $read, 'skipped_cooldown', "Acted on inside the last {$rule->cooldown_hours} hours.", $plan);
        }

        if ($type === 'notify' || $rule->mode === 'monitor') {
            $this->notify($rule, $t, $read, $type);

            return $this->record($rule, $run, $t, $read, 'notified', $rule->mode === 'monitor' && $type !== 'notify' ? 'Monitor only: the change was not asked for.' : null, $plan);
        }

        if ($plan['gateway'] === null) {
            return $this->record($rule, $run, $t, $read, 'unsupported_action', 'No platform change of this kind can be asked for through the approval gateway yet.', $plan);
        }
        /*
         * AUTO-RULES-AD-EXEC-001 — an ad is turned off and on like a campaign or an ad group: every write adapter carries
         * pause/resume at the ad level, and the gateway's executor addresses the ad itself. Only a budget has no home on
         * an ad (no platform keeps one there), so a budget action at this level is the one thing refused by level.
         */
        if ($t['level'] === 'ad' && $plan['gateway'] === 'set_daily_budget') {
            return $this->record($rule, $run, $t, $read, 'unsupported_level', 'An ad has no budget of its own; budgets are changed on campaigns and ad groups.', $plan);
        }
        $capability = $plan['gateway'] === 'set_daily_budget' ? 'budget_change' : 'pause_resume';
        $status = collect(WriteCapabilityRegistry::entries())->first(fn (array $e): bool => $e['provider'] === $t['provider'] && $e['capability'] === $capability)['status'] ?? WriteCapabilityRegistry::NOT_IMPLEMENTED;
        if ($status === WriteCapabilityRegistry::AWAITING_CREDENTIALS) {
            return $this->record($rule, $run, $t, $read, 'awaiting_credentials', 'The platform credentials needed for this change are not configured.', $plan);
        }
        if (! in_array($status, [WriteCapabilityRegistry::IMPLEMENTED_NOT_VERIFIED, WriteCapabilityRegistry::VERIFIED], true)) {
            return $this->record($rule, $run, $t, $read, 'unsupported_for_provider', 'This platform does not allow this change through its API here.', $plan);
        }
        if ($plan['gateway'] === 'set_daily_budget' && $plan['after'] === null) {
            return $this->record($rule, $run, $t, $read, 'skipped_no_budget', 'This object has no daily budget at this level.', $plan);
        }
        if ($this->conflicts($rule, $t, $type, $since)) {
            return $this->record($rule, $run, $t, $read, 'skipped_conflict', 'Another rule or an open request moves this object the other way.', $plan);
        }
        if ($plan['gateway'] === 'set_daily_budget' && ($t['budget_source'] ?? null) === 'ad_sets') {
            return $this->actOnAdSets($rule, $run, $t, $read, $plan, $since, $room);
        }

        return $this->propose($rule, $run, $t, $read, $plan);
    }

    /**
     * AUTO-RULES-SQUAD-BUDGET-001 — Production 2026-12-03: 19 Snapchat budget moves were recorded «skipped_no_budget» because
     * the campaigns keep no budget of their own; it sits on their ad squads. A budget action on such a campaign is asked of
     * each active ad set that holds the money, by the rule's own percent, one request per ad set through the same gateway
     * (so the raise cap, the ceiling and the trust ladder judge each one). Each ad set keeps its own cooldown and conflict
     * check, so a rule that runs hourly never compounds a move on the same ad set.
     *
     * @param  array<string, mixed>  $t
     * @param  array<string, mixed>  $read
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private function actOnAdSets(AutomationRule $rule, AutomationRuleRun $run, array $t, array $read, array $plan, Carbon $since, int $room): array
    {
        $type = (string) $rule->action['type'];
        $children = [];
        $acted = 0;

        foreach ((array) $t['budget_children'] as $c) {
            $set = [
                'id' => (string) $c['id'], 'level' => 'ad_set', 'provider' => $t['provider'], 'external_account_id' => $t['external_account_id'],
                'external_id' => (string) $c['external_id'], 'name' => $c['name'] ?? null, 'status' => 'active',
                'daily_budget' => (float) $c['daily_budget'], 'budget_source' => 'self', 'budget_children' => [],
                'currency' => $c['currency'] ?? $t['currency'], 'campaign_id' => $t['campaign_id'] ?? null, 'started_at' => $t['started_at'] ?? null,
                'parent_name' => $t['name'] ?? $t['external_id'],
            ];
            $setPlan = $this->plan($rule, $set);

            $recent = AutomationRuleAction::withoutGlobalScopes()->where('rule_id', $rule->getKey())
                ->where('target_external_id', $set['external_id'])->whereIn('status', AutomationRuleAction::ACTED)->where('created_at', '>=', $since)->exists();
            $outcome = match (true) {
                $recent => $this->record($rule, $run, $set, $read, 'skipped_cooldown', "Acted on inside the last {$rule->cooldown_hours} hours.", $setPlan),
                $this->conflicts($rule, $set, $type, $since) => $this->record($rule, $run, $set, $read, 'skipped_conflict', 'Another rule or an open request moves this object the other way.', $setPlan),
                $acted >= $room => $this->record($rule, $run, $set, $read, 'skipped_run_cap', 'This run reached its limit of '.self::MAX_ACTIONS.' actions.', $setPlan),
                default => $this->propose($rule, $run, $set, $read, $setPlan),
            };
            if (in_array($outcome['status'], AutomationRuleAction::ACTED, true)) {
                $acted++;
            }
            $children[] = ['external_id' => $set['external_id'], 'name' => $set['name']] + $outcome;
        }

        // The campaign's row reads as the strongest thing that happened to its ad sets.
        $statuses = array_column($children, 'status');
        $status = 'skipped_no_budget';
        foreach (['executed', 'proposed', 'blocked', 'failed', 'skipped_run_cap', 'skipped_conflict', 'skipped_cooldown'] as $s) {
            if (in_array($s, $statuses, true)) {
                $status = $s;
                break;
            }
        }

        return [
            'status' => $status, 'note' => 'The budget is held on '.count($children).' ad set(s) of this campaign; each was asked on its own.',
            'before' => $plan['before'], 'after' => $plan['after'], 'proposal_id' => null, 'ad_sets' => $children, 'acted_count' => $acted,
        ];
    }

    /**
     * Files the one request for this object in the approval gateway and records what became of it.
     *
     * @param  array<string, mixed>  $t
     * @param  array<string, mixed>  $read
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private function propose(AutomationRule $rule, AutomationRuleRun $run, array $t, array $read, array $plan): array
    {
        $project = Project::withoutGlobalScopes()->findOrFail($rule->project_id);
        $proposal = $this->proposals->propose($project, 'rules', null, [
            'provider' => $t['provider'], 'external_account_id' => (string) $t['external_account_id'],
            'target_type' => $t['level'], 'target_external_id' => $t['external_id'], 'action' => $plan['gateway'],
            'payload' => $plan['gateway'] === 'set_daily_budget' ? ['daily_budget' => $plan['after']['daily_budget']] : [],
            'reason' => mb_substr("Rule «{$rule->name}»".(isset($t['parent_name']) ? " (campaign «{$t['parent_name']}»)" : '').': '.$this->describe($read), 0, 1000),
            'evidence' => ['rule_id' => (string) $rule->getKey(), 'run_id' => (string) $run->getKey(), 'figures' => $read],
            'allow_auto' => $rule->mode === 'auto',
            'direct_by' => $rule->mode === 'auto' ? ($rule->updated_by ?? $rule->created_by) : null,
        ]);

        $state = match ($proposal->status) {
            ActionProposal::EXECUTED => 'executed',
            ActionProposal::FAILED => 'failed',
            ActionProposal::BLOCKED => 'blocked',
            default => 'proposed',
        };
        $note = match ($state) {
            'proposed' => $rule->mode === 'auto' ? 'Waiting for approval: a resume or a budget raise always needs a person, or the person who set this rule no longer holds the permission.' : 'Waiting for approval.',
            'blocked' => 'Stopped by the gateway: '.implode(', ', (array) ($proposal->violations ?? [])),
            default => null,
        };

        return $this->record($rule, $run, $t, $read, $state, $note, $plan, (string) $proposal->getKey());
    }

    private function conflicts(AutomationRule $rule, array $t, string $type, Carbon $since): bool
    {
        $opposite = ['budget_increase' => 'budget_decrease', 'budget_decrease' => 'budget_increase', 'pause' => 'resume', 'resume' => 'pause'][$type] ?? null;
        if ($opposite !== null && AutomationRuleAction::withoutGlobalScopes()->where('project_id', $rule->project_id)
            ->where('target_external_id', $t['external_id'])->where('action', $opposite)->whereIn('status', ['proposed', 'executed'])
            ->where('created_at', '>=', $since)->exists()) {
            return true;
        }

        $gateway = ['pause' => 'pause', 'resume' => 'resume', 'budget_increase' => 'set_daily_budget', 'budget_decrease' => 'set_daily_budget'][$type] ?? null;

        return ActionProposal::withoutGlobalScopes()->where('project_id', $rule->project_id)->where('target_external_id', $t['external_id'])
            ->whereIn('status', ActionProposal::OPEN)->where('action', '!=', $gateway)->exists();
    }

    private function notify(AutomationRule $rule, array $t, array $read, string $type): void
    {
        // OPS-V2-RULE-NOTIFY-001 — everyone the rule's «يُبلَّغ» names (the person who set it when it names nobody).
        foreach ($this->audience->users($rule) as $userId) {
            $this->notifyOne($rule, $t, $read, $type, $userId);
        }
    }

    /**
     * @param  array<string, mixed>  $t
     * @param  array<string, mixed>  $read
     */
    private function notifyOne(AutomationRule $rule, array $t, array $read, string $type, int $userId): void
    {
        $this->notifications->dispatch([
            'tenant_id' => (string) $rule->tenant_id, 'user_id' => $userId, 'project_id' => (string) $rule->project_id,
            'type' => 'automation_rule', 'severity' => 'warning',
            'title' => "Rule «{$rule->name}» matched: ".($t['name'] ?? $t['external_id']),
            'message' => $this->describe($read).($type !== 'notify' ? ' — action: '.$type.' (monitor only).' : ''),
            // NOTIFICATION-CHANNELS-001 — the email is in the reader's language; the figures are the same.
            'title_ar' => "طابقت القاعدة «{$rule->name}»: ".($t['name'] ?? $t['external_id']),
            'message_ar' => $this->describe($read).($type !== 'notify' ? ' — الإجراء: '.$type.' (مراقبة فقط).' : ''),
            'source' => 'automation', 'entity_type' => 'automation_rule', 'entity_id' => (string) $rule->getKey(),
            'action_url' => '/automation', 'dedup_extra' => $t['external_id'],
        ]);
    }

    /**
     * OPS-V2-RULE-NOTIFY-001 — once a run has changed something on a platform, the rule's «يُبلَّغ» is told what it did, one notice
     * per run, in the manner of a platform's «Automated rule results»: what was done to which object, before → after, what failed
     * or was stopped, and how many requests wait for approval. A run that only filed requests tells nobody here: each request
     * already reaches the people who decide it (its own pending notice). The rows are this run's own records, never a recount.
     */
    private function report(AutomationRule $rule, AutomationRuleRun $run): void
    {
        $rows = AutomationRuleAction::withoutGlobalScopes()->where('run_id', $run->getKey())
            ->whereIn('status', ['executed', 'proposed', 'blocked', 'failed'])->orderBy('created_at')->get();
        $done = $rows->whereIn('status', ['executed', 'blocked', 'failed']);
        if ($done->isEmpty()) {
            return;
        }

        $n = fn (string $status): int => $rows->where('status', $status)->count();
        $parts = array_filter([
            ['تم التنفيذ', 'Done', $n('executed')], ['بانتظار الموافقة', 'Waiting for approval', $n('proposed')],
            ['تعذّر التنفيذ', 'Could not be done', $n('failed') + $n('blocked')],
        ], static fn (array $p): bool => $p[2] > 0);
        $head = static fn (int $i): string => implode(' · ', array_map(static fn (array $p): string => $p[$i].' '.$p[2], $parts));

        $lines = static fn (bool $ar): string => implode("\n", array_merge(
            $done->take(10)->map(fn (AutomationRuleAction $a): string => '• '.($a->target_name ?: $a->target_external_id).' — '.self::happened($a, $ar))->all(),
            $done->count() > 10 ? [$ar ? '• و'.($done->count() - 10).' أخرى' : '• and '.($done->count() - 10).' more'] : [],
        ));

        foreach ($this->audience->users($rule) as $userId) {
            $this->notifications->dispatch([
                'tenant_id' => (string) $rule->tenant_id, 'user_id' => $userId, 'project_id' => (string) $rule->project_id,
                'type' => 'automation_rule', 'severity' => $n('failed') + $n('blocked') > 0 ? 'warning' : 'info',
                'title' => "Rule «{$rule->name}»: ".$head(1),
                'message' => $lines(false),
                'title_ar' => "القاعدة «{$rule->name}»: ".$head(0),
                'message_ar' => $lines(true),
                'source' => 'automation', 'entity_type' => 'automation_rule', 'entity_id' => (string) $rule->getKey(),
                'action_url' => '/automation', 'dedup_extra' => 'run:'.$run->getKey(),
            ]);
        }
    }

    /** What happened to one object, in words: the change and its figures, or why it was not made. */
    private static function happened(AutomationRuleAction $a, bool $ar): string
    {
        if ($a->status === 'failed') {
            return $ar ? 'تعذّر التنفيذ على المنصة' : 'the platform did not make the change';
        }
        if ($a->status === 'blocked') {
            return $ar ? 'أوقفته الضمانات قبل التنفيذ' : 'stopped by the safeguards before it was made';
        }
        $before = (array) ($a->before ?? []);
        $after = (array) ($a->after ?? []);

        return match ($a->action) {
            'pause' => $ar ? 'أُوقف' : 'paused',
            'resume' => $ar ? 'شُغّل' : 'resumed',
            'budget_increase', 'budget_decrease' => ($ar
                ? ($a->action === 'budget_increase' ? 'رُفعت الميزانية اليومية من ' : 'خُفضت الميزانية اليومية من ')
                : ($a->action === 'budget_increase' ? 'daily budget raised from ' : 'daily budget lowered from '))
                .self::money($before['daily_budget'] ?? null).($ar ? ' إلى ' : ' to ').self::money($after['daily_budget'] ?? null)
                .(isset($after['currency']) && $after['currency'] ? ' '.$after['currency'] : ''),
            default => $ar ? 'تم التنفيذ' : 'done',
        };
    }

    private static function money(mixed $v): string
    {
        if (! is_numeric($v)) {
            return '—';
        }
        $f = (float) $v;

        return number_format($f, floor($f) === $f ? 0 : 2);
    }

    /** @param array<string, mixed> $read */
    private function describe(array $read): string
    {
        $parts = [];
        foreach ($read as $k => $v) {
            $parts[] = $k.' = '.(is_float($v) ? round($v, 2) : ($v ?? 'not reported'));
        }

        return implode('; ', $parts);
    }

    /** @return array<string, mixed> */
    private function record(AutomationRule $rule, AutomationRuleRun $run, array $t, array $read, string $status, ?string $note, ?array $plan = null, ?string $proposalId = null): array
    {
        $plan ??= $this->plan($rule, $t);
        AutomationRuleAction::withoutGlobalScopes()->create([
            'tenant_id' => $rule->tenant_id, 'rule_id' => $rule->getKey(), 'run_id' => $run->getKey(), 'project_id' => $rule->project_id,
            'level' => $t['level'], 'provider' => $t['provider'], 'external_account_id' => $t['external_account_id'],
            'target_external_id' => $t['external_id'], 'target_name' => $t['name'], 'action' => (string) $rule->action['type'],
            'status' => $status, 'metrics' => $read, 'before' => $plan['before'], 'after' => $plan['after'], 'proposal_id' => $proposalId, 'note' => $note,
        ]);

        return ['status' => $status, 'note' => $note, 'before' => $plan['before'], 'after' => $plan['after'], 'proposal_id' => $proposalId];
    }
}
