<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Services;

use App\Domains\Alerts\Models\AlertEvent;
use App\Domains\Alerts\Services\AlertAnatomy;
use App\Domains\Alerts\Services\AlertEvaluator;
use App\Domains\Alerts\Services\AttentionBoard;
use App\Domains\Alerts\Support\CampaignDelivery;
use App\Domains\Campaigns\Enums\CampaignObjective;
use App\Domains\Campaigns\Enums\MarketingPath;
use App\Domains\Campaigns\Enums\ObjectiveFamily;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Support\ObjectiveResult;
use App\Domains\CRM\Access\LeadVisibility;
use App\Domains\CRM\Models\Lead;
use App\Domains\CRM\Services\FollowUpWorkspace;
use App\Domains\Funding\Services\ProjectBudgetReader;
use App\Domains\Integrations\Measurement\Ga4DigestBlock;
use App\Domains\Integrations\Status\AccountDayCoverage;
use App\Domains\Metrics\Models\SpendLimit;
use App\Domains\Metrics\Services\ClientBudgetRollup;
use App\Domains\Metrics\Services\DataFreshnessService;
use App\Domains\Metrics\Services\DeliveryState;
use App\Domains\Metrics\Services\MetricsAggregator;
use App\Domains\Metrics\Services\ObjectivePerformance;
use App\Domains\Metrics\Services\ReportingCurrency;
use App\Domains\Metrics\Services\SpendLimitGovernor;
use App\Domains\Projects\Concerns\ProjectScope;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Services\ReportObjectiveLens;
use App\Domains\Reports\Services\ReportObservations;
use App\Domains\Reports\Services\ReportTemplateEngine;
use App\Domains\Reports\Support\ReportPeriod;
use App\Models\User;
use App\Support\AdPlatforms;
use Illuminate\Support\Carbon;

/**
 * What a person needs to know this morning, and what to do about it — MAIL-001.
 *
 * ## The product promise this serves
 *
 * «كل حملاتك الإعلانية المدفوعة في مكان واحد» is only true if the operator does not have to open
 * the place. A digest exists so that nobody logs in to find out whether anything happened; they log
 * in because the email told them something did.
 *
 * That makes the writing rule as important as the arithmetic: every block answers **what happened,
 * why it matters, what changed, and what to do** — a row of figures with no verdict is a page of
 * numbers delivered by email, which is worse than the page because it cannot be filtered.
 *
 * ## One pipeline, and no exceptions for email
 *
 * Every figure comes from `MetricsAggregator` — the same engine the dashboard, the analytics tab and
 * the client link read (§15.17). A digest that computed its own totals would eventually disagree
 * with the dashboard it links to, and the reader would have no way to know which was lying. So this
 * class contains no SQL at all.
 *
 * ## Objective-aware, and never blended
 *
 * A cost per order across an awareness campaign and a sales campaign divides one objective's money
 * by another objective's events. The arithmetic works and the number is meaningless. So the digest
 * reports per PATH — awareness money beside awareness results — and offers a headline cost only for
 * the conversion path. `MarketingPath::headlineMetrics()` is the same answer the reports use.
 *
 * ## An unreported metric is not a zero
 *
 * `MetricsAggregator::reportedKeys()` says which base metrics any platform actually sent in the
 * window. A key that was never sent is `null` here and renders as «لم ترسله المنصة» in the email —
 * because «Reach 0» in somebody's inbox, over their morning coffee, is a false alarm they cannot
 * check without opening the product the digest exists to save them from opening.
 */
final class DailyDigest
{
    public function __construct(
        private readonly MetricsAggregator $metrics,
        private readonly DataFreshnessService $freshness,
        private readonly ReportObservations $observations,
        private readonly SpendLimitGovernor $limits,
        private readonly ReportTemplateEngine $template,
        private readonly DigestCreatives $creatives,
        private readonly DigestRecommendations $recommendations,
        private readonly FollowUpWorkspace $followUp,
    ) {}

    /**
     * The digest for one recipient over one day.
     *
     * `$projectIds` is the ceiling from {@see DigestScope} and is trusted to be already narrowed —
     * this class never widens it and never resolves permissions of its own.
     *
     * @param  list<string>  $projectIds
     * @return array<string,mixed>
     */
    public function build(User $user, string $tenantId, array $projectIds, Carbon $day): array
    {
        return $this->buildRange($user, $tenantId, $projectIds, $day->copy()->startOfDay(), $day->copy()->endOfDay());
    }

    /**
     * The same digest over any window — one day, or a week (MAIL-005).
     *
     * The weekly executive digest is this method over seven days, not a second engine. Every rule
     * the daily digest follows — the path split, the absent blended cost, «not reported» rather than
     * zero — is a rule the weekly inherits by construction rather than by being reimplemented and
     * kept in step. The comparison window is always the SAME LENGTH immediately before, so a week is
     * compared with a week and a day with a day.
     *
     * @param  list<string>  $projectIds
     * @return array<string,mixed>
     */
    public function buildRange(User $user, string $tenantId, array $projectIds, Carbon $from, Carbon $to, ?string $kind = null): array
    {
        /*
         * EMAIL-SETTINGS-DEPTH-001 — read once, here, from the recipient's own row.
         *
         * Read from `digests.recommendations`, which already holds this person's daily/weekly/alert
         * opt-ins, so a new column was not needed and a stored map written before this setting existed
         * is simply a map without the key. Absent means OFF: a preference nobody has expressed is not
         * consent to put somebody's approved recommendations into a colleague's inbox.
         */
        $wantsRecommendations = $this->recommendations->enabledFor($user, $tenantId);

        // Nothing reachable → nothing to say. The caller must not send an email at all; an empty
        // digest that says «no data» is indistinguishable from a real day with no spend.
        if ($projectIds === []) {
            return ['sendable' => false, 'reason' => 'no_projects_in_scope', 'projects' => []];
        }

        /*
         * DIGEST-PREV-WINDOW-001 — the comparison window must be the SAME LENGTH as the current one.
         *
         * Two faults compounded here, and both are invisible in the output because an oversized
         * previous window just makes every trend read slightly worse.
         *
         * 1. `$to` is an `endOfDay()`, so `diffInDays` returned a FLOAT — 7.999999999988426 for a
         *    seven-day window. `$days` was then fractional everywhere it was used.
         * 2. `$prevFrom` counted back from `$prevTo` (the day BEFORE the window) instead of from
         *    `$from`, which is one further day again.
         *
         * Together, a seven-day window compared itself against NINE days: 13–19 Aug against 4–12 Aug.
         * Nine days of spend against seven is not a trend, it is a longer ruler — and it applied to
         * every rhythm, daily, weekly and monthly alike.
         *
         * Counting from `startOfDay()` on both sides makes `$days` a whole number of calendar days,
         * and `$prevFrom` is now `$from` minus exactly that many days.
         */
        $days = (int) max(1, $from->copy()->startOfDay()->diffInDays($to->copy()->startOfDay()) + 1);
        $prevTo = $from->copy()->subSecond();
        $prevFrom = $from->copy()->subDays($days)->startOfDay();

        /*
         * EMAIL-CANONICAL-METRICS-001 — a weekly or monthly email compares against the window the web's
         * weekly or monthly report compares against.
         *
         * «The same length immediately before» is right for a rolling span and wrong for a calendar one:
         * November (30 days) against «the 30 days before» is 2–31 October, while the monthly report
         * compares it with October from the 1st, so the same project and month read a different movement
         * in the inbox and on the page. `ReportPeriod` owns that rule; it is asked here rather than
         * restated. It applies only when the email's own window IS that kind's window (a Monday-to-Sunday
         * week, a whole calendar month) — a rolling seven days sent on another weekday keeps the rule above.
         */
        if (in_array($kind, ['weekly', 'monthly'], true)) {
            $canonical = ReportPeriod::resolve($kind, $from->copy()->startOfDay(), $to->copy()->startOfDay(), $to->copy()->addDay());
            if ($canonical['from']->isSameDay($from) && $canonical['to']->isSameDay($to)) {
                $prevFrom = $canonical['previous_from']->copy()->startOfDay();
                $prevTo = $canonical['previous_to']->copy()->endOfDay();
            }
        }

        $projects = Project::query()
            ->live() // PROJECT-LIFECYCLE-001
            ->where('tenant_id', $tenantId)
            ->whereIn('id', $projectIds)
            ->get(['id', 'name', 'client_workspace_id']);

        /*
         * DIGESTS-CADENCE-BUDGETS-001 — the month's budget for EVERY project in ONE pacing read, grouped by the `project_id` the
         * rows carry (the agency budgets screen's arrangement, `ClientBudgetController`). One `budgetPacing()` per project was
         * thirty full passes per reader on a one-CPU host.
         */
        $monthFrom = $to->copy()->startOfMonth()->startOfDay();
        $pacing = $projects->isEmpty() ? collect() : collect(
            $this->metrics->acrossProjects()->forProjects($projects->map(fn (Project $p): string => (string) $p->id)->all())
                ->budgetPacing($monthFrom, $to->copy()->endOfMonth()->endOfDay(), $to->copy()->startOfDay()),
        )->groupBy(static fn (array $r): string => (string) ($r['project_id'] ?? ''));

        $blocks = [];
        foreach ($projects as $project) {
            $block = $this->forProject($tenantId, (string) $project->id, $from, $to, $prevFrom, $prevTo, $wantsRecommendations);
            $block['budget_month'] = $this->monthBudget(array_values($pacing->get((string) $project->id, collect())->all()), $to, (string) $project->id);
            // GA4-DIGEST-001 — one compact GA4 line; the reader's own capability decides whether sales are in it.
            $block['ga4'] = app(Ga4DigestBlock::class)->forProject($user, $tenantId, (string) $project->id, $from, $to);
            $block['project_id'] = (string) $project->id;
            $block['project_name'] = (string) $project->name;
            $blocks[] = $block;
        }

        /*
         * A day where nothing was spent anywhere is not a digest.
         *
         * Sending «0 SAR across 6 projects» every morning is how a daily email becomes a filter
         * rule. The caller records the decision rather than silently skipping, so «why didn't I get
         * one» has an answer in the ledger.
         */
        $anySpend = array_sum(array_map(static fn (array $b): float => $b['totals']['spend'] ?? 0.0, $blocks)) > 0;

        /*
         * EXECUTIVE-DAILY-DIGEST-001 — a lead-generation day is a day, even with no spend recorded.
         *
         * Spend arrives through a sync that can lag by hours; a lead arrives the moment somebody
         * submits a form. Gating the whole email on spend meant a morning with eleven new leads and
         * a late Meta sync sent nothing at all, and the reader learned about the leads a day later.
         * Either signal makes it a day worth reporting.
         */
        $anyLeads = array_sum(array_map(
            static fn (array $b): int => (int) ($b['follow_up']['received'] ?? 0)
                + (int) ($b['follow_up']['overdue'] ?? 0),
            $blocks,
        )) > 0;

        /*
         * DIGESTS-VISUAL-V2-001 — a portfolio where NOTHING arrived is itself the finding, when the operational digest is on.
         *
         * «No activity → no email» is right for a daily summary of money, and exactly wrong for the Owner who replaced his
         * morning review of every account with this mail: thirty silent projects are the day's worst news. So with
         * `mail.operational_digests` on, a source that stopped syncing or went stale makes the day sendable.
         */
        $silentButBroken = (bool) config('mail.operational_digests') && array_filter(
            $blocks,
            static fn (array $b): bool => ($b['freshness']['sync_failed'] ?? false) === true || in_array($b['freshness']['state'] ?? '', ['stale', 'sync_failed'], true),
        ) !== [];
        $anyLeads = $anyLeads || $silentButBroken;

        return [
            'sendable' => $anySpend || $anyLeads,
            'reason' => $anySpend || $anyLeads ? null : 'no_activity',
            'date' => $from->toDateString(),
            'to_date' => $to->toDateString(),
            'days' => $days,
            'previous_date' => $prevFrom->toDateString(),
            // The portfolio's unit is the web overview's: `currencyBasis` over every project in scope at once.
            'currency' => $this->unit($this->metrics->acrossProjects()->forProjects($projects->map(fn (Project $p): string => (string) $p->id)->all()), $from, $to),
            'projects' => $blocks,
            'totals' => $this->rollUp($blocks),
        ];
    }

    /**
     * The unit the web states for these rows: the currency when every row agrees, null when they mix
     * (no single unit is true), and the reporting default when there are no money rows to contradict it
     * — the rule `ReportGenerator` applies to a report's stamp.
     */
    private function unit(MetricsAggregator $scope, Carbon $from, Carbon $to): ?string
    {
        $basis = $scope->currencyBasis($from, $to);

        return $basis['bases'] === 0 ? ReportingCurrency::DEFAULT : $basis['currency'];
    }

    /**
     * The follow-up picture for one project, in counts.
     *
     * Built from the SAME service the follow-up workspace screen uses — a second set of definitions
     * would let the email and the screen disagree about what «contacted» means, and the reader has
     * no way to tell which is right. `FollowUpWorkspace` is handed a scoped query and answers it;
     * this class resolves no permissions and widens no scope.
     *
     * Returns null where the project has no CRM activity at all, so a media-only client's digest
     * does not grow a section of zeroes that says nothing.
     *
     * @return array<string,mixed>|null
     */
    private function followUpFor(string $tenantId, string $projectId, Carbon $from, Carbon $to): ?array
    {
        $scope = Lead::query()
            ->withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('project_id', $projectId)
            ->tap(fn ($q) => LeadVisibility::boundToItsProject($q));

        if (! (clone $scope)->exists()) {
            return null;
        }

        $summary = $this->followUp->summary(clone $scope, $from, $to);

        /*
         * The three that need a person, separated from the twelve that describe the day.
         *
         * A digest that lists every figure equally is a digest nobody acts on. These are the ones
         * where the answer is «somebody has to do something», and the presenter leads with them.
         */
        $summary['attention'] = array_values(array_filter([
            $summary['unassigned'] > 0 ? ['kind' => 'unassigned_leads', 'count' => $summary['unassigned']] : null,
            $summary['overdue'] > 0 ? ['kind' => 'overdue_follow_up', 'count' => $summary['overdue']] : null,
            $summary['not_contacted'] > 0 ? ['kind' => 'never_contacted', 'count' => $summary['not_contacted']] : null,
        ]));

        /*
         * And the same picture per owner, so «the team is slow» can be answered with «who».
         *
         * A team member's NAME is staff, not lead PII — the constraint this section observes is
         * about the client's customers, and blanking a colleague's name would make the block
         * useless without protecting anybody. Owners with no leads in the window are dropped: a
         * roster of zeroes is not a report on the team.
         */
        $names = User::query()
            ->whereIn('id', array_values(array_filter(array_column($this->followUp->byOwner(clone $scope, $from, $to), 'owner_id'))))
            ->pluck('name', 'id');

        $summary['by_owner'] = array_values(array_filter(
            array_map(
                static fn (array $row): array => $row + [
                    'owner_name' => $row['owner_id'] === null ? null : ($names[$row['owner_id']] ?? null),
                ],
                $this->followUp->byOwner(clone $scope, $from, $to),
            ),
            static fn (array $row): bool => ($row['received'] ?? 0) > 0 || ($row['overdue'] ?? 0) > 0,
        ));

        return $summary;
    }

    /**
     * One project's day.
     *
     * @return array<string,mixed>
     */
    private function forProject(string $tenantId, string $projectId, Carbon $from, Carbon $to, Carbon $prevFrom, Carbon $prevTo, bool $withRecommendations): array
    {
        $scoped = $this->metrics->acrossProjects()->forProjects([$projectId]);

        $current = $scoped->totals($from, $to);
        $previous = $scoped->totals($prevFrom, $prevTo);
        $unit = $this->unit($scoped, $from, $to);
        $reported = $scoped->reportedKeys($from, $to);

        $platforms = $scoped->byProvider($from, $to);
        $campaigns = $scoped->byCampaign($from, $to);

        /*
         * What this project's money was FOR — the same lens the reports use (§14.6).
         *
         * It decides which KPI cards lead and which figures the notes are allowed to talk about, so
         * a brand project's digest is not scored on a cost per order it never tried to produce.
         */
        $lens = ReportObjectiveLens::infer($campaigns);
        // DIGESTS-OBJECTIVE-KPIS-001 / DIGESTS-YESTERDAY-BY-OBJECTIVE-001 — the figures per OBJECTIVE group, each from its own campaigns only.
        // Membership from BOTH windows: a campaign that spent only the day before still belongs to its objective's «previous».
        $groups = $this->objectiveGroups(array_merge($campaigns, $scoped->byCampaign($prevFrom, $prevTo)), $from, $to, $prevFrom, $prevTo);
        /*
         * A project whose spend all went to ONE objective is judged on that objective — the campaigns' own, not an inference
         * that skips campaigns the importer classified. A project of several objectives has no single lens: its whole-project
         * figures are never read as one objective's (no ROAS or cost per result over the whole account).
         */
        $mixedObjectives = count($groups) > 1;
        if (count($groups) === 1) {
            $only = (string) $groups[0]['objective'];
            $lens = new ReportObjectiveLens($only === 'engagement' ? 'awareness' : $only);
        }
        // Per PLATFORM — CLIENT-REPORT-ENTITY-BOUNDARY-001. A digest lands in a client's inbox.
        $budget = $scoped->budgetPacingByProvider($from, $to, $to);
        $funnel = $scoped->funnel($from, $to);
        $freshness = $this->freshnessFor($projectId, $from, $to);

        $block = [
            // ALERT-MAIL-DATED-BARS-001 — the two periods every before/now card compares, so each bar names its days.
            'window' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'previous_from' => $prevFrom->toDateString(), 'previous_to' => $prevTo->toDateString()],
            // EMAIL-CANONICAL-METRICS-001 — the unit the web states for this window; null = the rows mix.
            'currency' => $unit,
            'objective' => count($groups) === 1 ? (string) $groups[0]['objective'] : ($mixedObjectives ? 'custom' : $lens->value()),
            'metric_set' => $this->template->metricSet($lens->value()),
            'totals' => $current,
            'previous' => $previous,
            'reported' => $reported,
            'change' => $this->change($current, $previous),
            'paths' => $this->byPath($campaigns),
            /*
             * EMAIL-DIGESTS-OPERATIONAL-001 — every platform's own figures, the window before it, and which
             * keys each platform actually sent. These are the SAME `byProvider()` / `reportedKeysByProvider()`
             * reads the live report's «platforms» section makes, passed through untouched: the operational
             * digest's per-platform rows are this array, not a second computation.
             */
            'platform_rows' => $platforms,
            'platform_previous' => $scoped->byProvider($prevFrom, $prevTo),
            'platform_reported' => $scoped->reportedKeysByProvider($from, $to),
            // The daily spend per platform (for the per-platform bars) and every platform's budget pacing — not only the ones off plan.
            'platform_series' => array_map(
                static fn (array $rows): array => array_values(array_map(
                    static fn (array $point): array => ['date' => (string) $point['date'], 'spend' => is_numeric($point['spend'] ?? null) ? round((float) $point['spend'], 2) : null],
                    $rows,
                )),
                $scoped->timeseriesByProvider($from, $to),
            ),
            'budget_rows' => $budget,
            // DIGESTS-OBJECTIVE-KPIS-001 — the same figures per OBJECTIVE group, so a project with awareness and sales campaigns never averages them.
            'groups' => $groups,
            'best_platform' => $this->pick($platforms, 'provider', best: true),
            'worst_platform' => $this->pick($platforms, 'provider', best: false),
            // EMAIL-DECISION-REPORT-001 — the shape of the window and where the money went, for the email's charts.
            'series' => array_values(array_map(
                static fn (array $point): array => ['date' => (string) $point['date'], 'spend' => is_numeric($point['spend'] ?? null) ? round((float) $point['spend'], 2) : null],
                $scoped->timeseries($from, $to),
            )),
            'platforms' => array_values(array_map(
                static fn (array $row): array => ['provider' => (string) $row['provider'], 'spend' => is_numeric($row['spend'] ?? null) ? round((float) $row['spend'], 2) : 0.0],
                $platforms,
            )),
            /*
             * CLIENT-REPORT-ENTITY-BOUNDARY-001 — no campaign is named in a digest.
             *
             * These picked the best and worst CAMPAIGN by the objective's own metric and the mail
             * printed the name — «Meta — Retargeting · 4,300 SAR · cost/result 61» — in an email a
             * merchant reads. `best_platform` and `worst_platform` above answer the same question on
             * the axis a client may be told about, and the mailer already falls back to them.
             *
             * `$campaigns` is still read: it is what `ReportObjectiveLens::infer()` classifies the
             * project by, and what `byPath()` divides. The classification is ours; the roster is not
             * the reader's business.
             */
            'best_campaign' => null,
            'worst_campaign' => null,
            'budget' => $this->budgetAttention($budget),
            // The funnel STAGES only — `funnel()` returns its own spend beside them and the email has
            // no room for a second spend figure it would then have to reconcile.
            'funnel' => $funnel['stages'],
            'creatives' => $this->creatives->forProject($projectId, $from, $to),
            /*
             * EMAIL-SETTINGS-DEPTH-001 — carried only when this recipient asked for them.
             *
             * An empty list and «switched off» are deliberately the same shape here: the presenter
             * renders nothing either way, and the digest never announces a section the reader turned
             * off. What it must never do is the reverse — silently start mailing a colleague's
             * approved recommendations to somebody who did not ask for them.
             */
            'recommendations' => $withRecommendations
                ? $this->recommendations->forProject($tenantId, $projectId, $from, $to)
                : [],
            'freshness' => $freshness,
            // LINK-HEALTH-YESTERDAY-001 — why a day shows no spend: the link, the campaigns' status, or the platform spent nothing.
            // PROJECT-LIFECYCLE-001 (N4) — judged by N3's coverage rule (per account, its own time zone, settle window), the
            // same one the data-arrival alert uses, so the digest and the alert can never disagree about a link.
            'no_data_state' => app(AccountDayCoverage::class)->noDataState($tenantId, (string) $projectId, $to->copy(), Carbon::now()),
            // …and every bound ad platform read by the same rule: «ملخص الربط» lists only those whose required day did not arrive.
            'link_health' => app(AccountDayCoverage::class)->projectReadings($tenantId, (string) $projectId, Carbon::now()),
            // DIGESTS-VISUAL-V2-001 — the alerts open right now, so a cell says what the in-app board says.
            'open_alerts' => $this->openAlerts($projectId, $from, $to),
            // DIGESTS-YESTERDAY-BY-OBJECTIVE-001 — the open connection alerts, for «ملخص الربط» only.
            'open_link_alerts' => $this->openLinkAlerts($projectId),
            /*
             * EXECUTIVE-DAILY-DIGEST-001 — what happened AFTER the lead arrived.
             *
             * The digest could already say what was spent and what it produced, and stopped exactly
             * where a lead-generation client's day starts. «40 leads» is not an outcome; forty leads
             * of which eleven nobody has called is.
             *
             * **Counts only — never a name, an email or a phone number.** A digest goes to whoever
             * subscribed to it, through an inbox nobody in this product controls, and lead PII may
             * not be mailed by default. The figures below identify no one, and the link into the
             * product is where a person with the permission goes to see who.
             */
            'follow_up' => $this->followUpFor($tenantId, $projectId, $from, $to),
            /*
             * OBJECTIVE-PATHS-001 — one total spend split by what each ad set was bought to do, with each
             * objective's own result; ROAS on the sales path only. Counts and figures, no campaign names.
             */
            'objective_paths' => (new ObjectivePerformance(projectIds: [$projectId]))->objectivePaths($from, $to),
        ];

        /*
         * The notes, from the SAME engine the reports use — MAIL-005.
         *
         * A second set of thresholds would mean the email and the report could disagree about
         * whether a campaign is overspending, and the reader has no way to tell which is right. The
         * detectors read a snapshot-shaped array, so the digest hands them one.
         */
        $block['observations'] = $this->observations->build($lens, [
            // Observations name money in prose and need a word; where the rows mix there is no true one, so the default stands for them only.
            'currency' => $unit ?? ReportingCurrency::DEFAULT,
            'kpis' => $current,
            'delta' => $block['change'],
            'reported' => $reported,
            'metric_set' => $block['metric_set'],
            'platforms' => $platforms,
            'budget' => $budget,
            /*
             * BUDGET-ALERT-EMAIL-001 — the workspace's own ceilings, so a crossing reaches an inbox.
             *
             * `AlertEvaluator` already records the crossing and raises it in-app. The dispatcher
             * builds its findings from THESE observations, so a crossing that never became one was
             * never emailed — which is the half of «budget alerts» that was missing.
             */
            'spend_limits' => $this->spendLimits($projectId, $to),
            'freshness' => $freshness,
        ]);

        if ($mixedObjectives) {
            /*
             * DIGESTS-YESTERDAY-BY-OBJECTIVE-001 — a finding about an OBJECTIVE's figure (return, cost per result, results)
             * computed over a project of several objectives divides one objective's money by another's results. Those are
             * withdrawn here; each objective group carries its own verdicts per platform.
             */
            $block['observations'] = array_values(array_filter(
                (array) $block['observations'],
                static fn (array $n): bool => ! in_array((string) ($n['kind'] ?? ''), ['period_comparison', 'rising_cost', 'falling_rate', 'reallocation'], true),
            ));
        }

        return $block;
    }

    /**
     * DIGESTS-CADENCE-BUDGETS-001 — budget, spend to date, remaining and pace for the calendar month `$to` falls in.
     *
     * The month, not the email's window: a budget is planned per month, and «pace» only means something against the share of
     * the month that has passed. For the daily and weekly that is month-to-date as of the last reported day; for the monthly
     * (whose window IS the finished month) it is the whole month. The arithmetic is `ClientBudgetRollup`'s — comparable rows
     * only, one currency or no total, withheld spend never counted as zero — so the mail cannot disagree with the budgets screen.
     *
     * @param  list<array<string,mixed>>  $rows  this project's rows of the one `budgetPacing()` read over the month
     * @return array<string,mixed>
     */
    private function monthBudget(array $rows, Carbon $to, ?string $projectId = null): array
    {
        /*
         * BUDGET-APPROVED-SAR-001 — Owner 2026-11-17: the budgets were written in dollars while the project's budget is in riyals.
         * A project that has an APPROVED budget (the finance loop, always SAR, spend converted once at ingest) reads from it: the one
         * budget finance recorded, never a roll-up of the platforms' own campaign budgets in the account's currency. A project
         * without one keeps the campaign roll-up below.
         */
        if ($projectId !== null && ($approved = $this->approvedBudget($projectId, $to)) !== null) {
            return $approved;
        }
        /*
         * BUDGETS-ONE-SOURCE-001 — Owner 2026-11-28: «الهاجري … المتبقي بالدولار بينما الميزانيات بالريال، ولا يوجد له ميزانيات
         * ولا حدود إنفاق». The fallback below rolled the platforms' OWN campaign budgets up, in the ad account's currency, and the
         * mail printed it as the project's budget — a figure the budgets board never shows. A project with no approved budget has
         * NO budget in any mail: «ما فيه ميزانية مسجّلة», never a platform number (ONE-BUDGET-001).
         */
        if ($projectId !== null) {
            return ['budget' => null, 'spent' => null, 'remaining' => null, 'projected' => null, 'pace' => null, 'currency' => null, 'currencies' => 0,
                'excluded' => 0, 'unmeasured' => 0, 'campaigns' => 0, 'from' => $to->copy()->startOfMonth()->toDateString(),
                'to' => $to->copy()->endOfMonth()->toDateString(), 'through' => $to->toDateString(), 'elapsed' => 0.0, 'outside' => 0, 'outside_reasons' => []];
        }

        $from = $to->copy()->startOfMonth()->startOfDay();
        $roll = app(ClientBudgetRollup::class)->of($rows);
        $elapsed = min(1.0, ((int) round($from->diffInDays($to->copy()->startOfDay())) + 1) / max(1, $from->daysInMonth));

        /*
         * The budgeted campaigns the figure could NOT include, and why — named, never dropped in silence. A campaign whose spend
         * has no figure in the budget's currency (no exchange rate: `partial`, `mixed_currency`; or spend in another currency:
         * `currency_mismatch`) is left out of `ClientBudgetRollup`'s budget, spend and remaining; when every budgeted campaign is,
         * the roll-up has no budget at all, and the mail must say «no figure, because…», not «no budget recorded».
         */
        $outside = array_values(array_filter(
            $rows,
            static fn (array $r): bool => (float) ($r['budget'] ?? 0) > 0 && ! in_array($r['pacing_basis'] ?? null, ['comparable', 'nothing_measured_in_window'], true),
        ));

        return $roll + [
            'from' => $from->toDateString(),
            'to' => $to->copy()->endOfMonth()->toDateString(),
            'through' => $to->toDateString(),
            'elapsed' => round($elapsed, 4),
            'outside' => count($outside),
            'outside_reasons' => array_count_values(array_map(static fn (array $r): string => (string) ($r['pacing_basis'] ?? 'unknown'), $outside)),
        ];
    }

    /**
     * BUDGETS-ONE-SOURCE-001 — the «الميزانيات هذا الشهر» block of «ملخص المشاريع» covers EVERY live project of the reader's scope
     * that has an approved budget, quiet ones included: a project that stopped spending but still has money left is exactly the one
     * to renew or close with the client. Read from the budgets board's one source, in SAR. Projects with no approved budget are
     * not listed (they have no budget to show).
     *
     * @param  list<string>  $projectIds
     * @return list<array{project_id: string, project_name: string, budget_month: array<string,mixed>}>
     */
    public function budgetsFor(string $tenantId, array $projectIds, Carbon $to): array
    {
        if ($projectIds === []) {
            return [];
        }
        $out = [];
        $projects = Project::query()->live()->where('tenant_id', $tenantId)->whereIn('id', $projectIds)->orderBy('name')->get(['id', 'name']);
        $running = app(DeliveryState::class)->byProject(array_map('strval', $projects->pluck('id')->all()));
        foreach ($projects as $project) {
            $approved = $this->approvedBudget((string) $project->id, $to);
            if ($approved === null) {
                continue;
            }
            // EMPTY-HIDDEN-001 — Owner 2026-12-01: nothing left and nothing running → nothing to report about it.
            if (abs((float) ($approved['remaining'] ?? 0)) < 0.005 && ! in_array(true, $running[(string) $project->id] ?? [], true)) {
                continue;
            }
            $out[] = ['project_id' => (string) $project->id, 'project_name' => (string) $project->name, 'budget_month' => $approved];
        }

        return $out;
    }

    /**
     * The project's approved budget in the roll-up's own shape, or null when it has none (or no balance to read).
     *
     * @return array<string,mixed>|null
     */
    private function approvedBudget(string $projectId, Carbon $to): ?array
    {
        $r = app(ProjectBudgetReader::class)->forProject($projectId, $to->copy()->startOfDay());
        if (($r['has_budget'] ?? false) !== true || ! is_numeric($r['approved'] ?? null) || (float) $r['approved'] <= 0) {
            return null;
        }
        $approved = (float) $r['approved'];
        $projected = is_numeric($r['projected'] ?? null) ? (float) $r['projected'] : null;
        $start = ! empty($r['period_start']) ? Carbon::parse((string) $r['period_start'])->startOfDay() : $to->copy()->startOfMonth()->startOfDay();
        $end = ! empty($r['period_end']) ? Carbon::parse((string) $r['period_end'])->startOfDay() : $to->copy()->endOfMonth()->startOfDay();
        $total = max(1, (int) round($start->diffInDays($end)) + 1);
        $elapsed = min(1.0, max(0.0, ((int) round($start->diffInDays($to->copy()->startOfDay())) + 1) / $total));

        return [
            'budget' => $approved,
            'spent' => is_numeric($r['spent'] ?? null) ? (float) $r['spent'] : null,
            'remaining' => is_numeric($r['remaining'] ?? null) ? (float) $r['remaining'] : null,
            'projected' => $projected,
            'pace' => $projected !== null ? round($projected / $approved, 4) : null,
            'currency' => 'SAR',
            'currencies' => 1,
            'excluded' => 0,
            'unmeasured' => 0,
            'campaigns' => 0,
            'from' => $start->toDateString(),
            'to' => $end->toDateString(),
            'through' => $to->toDateString(),
            'elapsed' => round($elapsed, 4),
            'outside' => 0,
            'outside_reasons' => [],
        ];
    }

    /**
     * This project's own spend ceilings, and which threshold each has passed.
     *
     * Read through `SpendLimitGovernor`, the same service the screen and the alert evaluator use —
     * a second reading here would eventually disagree with the panel an operator is looking at while
     * the email says something else.
     *
     * A limit with no comparable figure is returned with `crossed: null` rather than dropped, so the
     * caller can tell «nothing crossed» from «nothing could be computed».
     *
     * @return list<array<string,mixed>>
     */
    private function spendLimits(string $projectId, Carbon $day): array
    {
        $out = [];

        SpendLimit::query()
            ->where('project_id', $projectId)
            ->where('active', true)
            ->whereDate('starts_on', '<=', $day->toDateString())
            ->whereDate('ends_on', '>=', $day->toDateString())
            ->get()
            ->each(function (SpendLimit $limit) use ($day, &$out): void {
                $reading = $this->limits->read($limit, $day->copy()->startOfDay());
                $utilisation = $reading['utilisation'] ?? null;

                $crossed = null;

                if ($utilisation !== null) {
                    $passed = array_filter(
                        $limit->thresholdPercents(),
                        static fn (int $t): bool => (float) $utilisation * 100 >= $t,
                    );
                    $crossed = $passed === [] ? null : max($passed);
                }

                $out[] = [
                    'id' => (string) $limit->getKey(),
                    'scope' => $limit->scope->value,
                    'name' => (string) ($limit->name ?? $limit->scope->value),
                    'currency' => $limit->currency,
                    'amount' => $reading['amount'] ?? null,
                    'consumed' => $reading['consumed'] ?? null,
                    'utilisation' => $utilisation,
                    'crossed' => $crossed,
                ];
            });

        return $out;
    }

    /**
     * Day-over-day change, as a ratio, for the figures a person acts on.
     *
     * `null` where either side is missing or the previous day was zero: «+100% on nothing» is not a
     * change, and an arrow beside it is a claim the data does not support.
     *
     * @param  array<string,mixed>  $current
     * @param  array<string,mixed>  $previous
     * @return array<string,float|null>
     */
    private function change(array $current, array $previous): array
    {
        $keys = ['spend', 'impressions', 'clicks', 'conversions', 'revenue', 'purchases', 'leads', 'cpa', 'roas', 'ctr'];
        $out = [];

        foreach ($keys as $key) {
            $now = $current[$key] ?? null;
            $was = $previous[$key] ?? null;
            $out[$key] = is_numeric($now) && is_numeric($was) && (float) $was != 0.0
                ? round(((float) $now - (float) $was) / abs((float) $was), 4)
                : null;
        }

        return $out;
    }

    /**
     * The day split by marketing path — awareness money beside awareness results.
     *
     * This is the block that keeps the digest honest about objectives. A single «cost per result»
     * over a mixed account divides a brand campaign's spend by a sales campaign's orders; reported
     * per path, each figure answers the question its own money was spent to answer, and the
     * conversion path is the only one that carries a cost per order at all.
     *
     * @param  list<array<string,mixed>>  $campaigns
     * @return array<string,mixed>
     */
    private function byPath(array $campaigns): array
    {
        $ids = array_values(array_filter(array_map(
            static fn (array $c): ?string => isset($c['campaign_id']) ? (string) $c['campaign_id'] : null,
            $campaigns,
        )));

        $objectives = $ids === [] ? [] : UnifiedCampaign::query()
            ->whereIn('id', $ids)
            ->pluck('objective', 'id')
            ->map(static fn ($o): string => (string) $o)
            ->all();

        $buckets = [];
        foreach (MarketingPath::cases() as $path) {
            $buckets[$path->value] = ['spend' => 0.0, 'conversions' => 0.0, 'revenue' => 0.0, 'campaigns' => 0];
        }

        foreach ($campaigns as $row) {
            $id = isset($row['campaign_id']) ? (string) $row['campaign_id'] : null;
            $objective = CampaignObjective::tryFrom((string) ($objectives[$id] ?? '')) ?? CampaignObjective::Other;
            $key = $objective->path()->value;

            $buckets[$key]['spend'] += (float) ($row['spend'] ?? 0);
            $buckets[$key]['conversions'] += (float) ($row['conversions'] ?? 0);
            $buckets[$key]['revenue'] += (float) ($row['revenue'] ?? 0);
            $buckets[$key]['campaigns']++;
        }

        foreach ($buckets as $key => $bucket) {
            $isConversion = $key === MarketingPath::Conversion->value;

            // Only the conversion path gets a cost per result and a return — the other two were
            // never bought to produce one, and printing one anyway is the defect this splits to avoid.
            $buckets[$key]['cost_per_result'] = $isConversion && $bucket['conversions'] > 0
                ? round($bucket['spend'] / $bucket['conversions'], 2)
                : null;
            $buckets[$key]['roas'] = $isConversion && $bucket['spend'] > 0
                ? round($bucket['revenue'] / $bucket['spend'], 2)
                : null;
            $buckets[$key]['headline_metrics'] = MarketingPath::from($key)->headlineMetrics();
        }

        return $buckets;
    }

    /**
     * The best or worst row by cost per result, among rows that HAVE one.
     *
     * Rows with no conversions are excluded rather than ranked last: a campaign that produced
     * nothing has no cost per result, and calling it «the worst» is a comparison against a figure
     * that does not exist. It shows up in the attention list instead, which is where it belongs.
     *
     * @param  list<array<string,mixed>>  $rows
     * @return array<string,mixed>|null
     */
    private function pick(array $rows, string $labelKey, bool $best): ?array
    {
        $comparable = array_values(array_filter(
            $rows,
            static fn (array $r): bool => isset($r['cpa']) && is_numeric($r['cpa']) && (float) $r['spend'] > 0,
        ));

        /*
         * A ranking of one is not a ranking.
         *
         * With a single comparable row, «best» and «weakest» resolve to the SAME platform and the
         * email prints it twice under two contradictory headings — which reads as a bug and, worse,
         * implies a comparison that was never made. Seen in the live render of a single-platform
         * account. Two rows is the minimum at which either word means anything.
         */
        if (count($comparable) < 2) {
            return null;
        }

        usort($comparable, static fn (array $a, array $b): int => $a['cpa'] <=> $b['cpa']);
        $row = $best ? $comparable[0] : $comparable[count($comparable) - 1];

        return [
            'label' => (string) ($row[$labelKey] ?? '—'),
            'spend' => round((float) $row['spend'], 2),
            'conversions' => round((float) ($row['conversions'] ?? 0), 2),
            'cpa' => round((float) $row['cpa'], 2),
            'roas' => isset($row['roas']) && is_numeric($row['roas']) ? round((float) $row['roas'], 2) : null,
        ];
    }

    /**
     * Only the budgets worth waking up for.
     *
     * Everything pacing normally is noise in an inbox. Over 1.4× or under 0.6× of plan is a decision
     * somebody has to make today; the rest is a number they can look at when they choose to.
     *
     * @param  list<array<string,mixed>>  $rows
     * @return list<array<string,mixed>>
     */
    private function budgetAttention(array $rows): array
    {
        $out = [];

        foreach ($rows as $row) {
            $pace = $row['pace'] ?? null;
            if ($pace === null || ((float) $pace <= 1.4 && (float) $pace >= 0.6)) {
                continue;
            }

            $out[] = [
                // The bucket is a PLATFORM now; the key keeps its name so every reader still parses.
                'campaign' => AdPlatforms::name((string) ($row['provider'] ?? ''), 'ar'),
                'provider' => (string) ($row['provider'] ?? ''),
                'pace' => round((float) $pace, 2),
                'spent' => $row['spent'] ?? null,
                'budget' => $row['budget'] ?? null,
                'direction' => (float) $pace > 1.4 ? 'ahead' : 'behind',
            ];
        }

        return array_slice($out, 0, 5);
    }

    /**
     * The project's campaigns grouped by the report objective they were bought for, with each group's own figures.
     *
     * Every figure comes from `MetricsAggregator` narrowed to the group's campaigns — the engine the report link uses — so a group's
     * ROAS is that group's revenue over that group's spend and an awareness group never has one. A campaign that spent nothing in the
     * window does not found a group; one with no declared objective joins the project's own objective (or `custom` when that is mixed).
     *
     * @param  list<array<string,mixed>>  $campaigns  `byCampaign()` rows
     * @return list<array<string,mixed>>
     */
    /** The digest's group key for an objective family (OBJECTIVE-RESULT-001); an unclassified objective is `custom` («أخرى»). */
    public static function groupKey(ObjectiveFamily $family): string
    {
        return match ($family) {
            ObjectiveFamily::App => 'app_installs',
            ObjectiveFamily::Unknown => 'custom',
            default => $family->value,
        };
    }

    private function objectiveGroups(array $campaigns, Carbon $from, Carbon $to, Carbon $prevFrom, Carbon $prevTo): array
    {
        $ids = [];
        foreach ($campaigns as $row) {
            if ((float) ($row['spend'] ?? 0) <= 0 || ! isset($row['campaign_id'])) {
                continue;
            }
            /*
             * DIGESTS-YESTERDAY-BY-OBJECTIVE-001 — every campaign joins the group of ITS OWN objective, 100%: one ad account
             * can hold a sales, a traffic and an awareness campaign, and the sales group (its purchases, revenue and ROAS) is
             * those sales campaigns only. The family comes from OBJECTIVE-RESULT-001's one table. A campaign used to join the
             * project's inferred objective when its source was `unset` — the importer's seed, which IS the platform's mapped
             * objective — so a traffic campaign could be counted in a sales group's ROAS, or land in «أهداف متعددة».
             * An objective nobody can classify is «أخرى», never guessed into a family.
             */
            $key = self::groupKey(ObjectiveResult::familyOf(isset($row['objective']) ? (string) $row['objective'] : null));
            $ids[$key][(string) $row['campaign_id']] = (string) $row['campaign_id'];
        }
        $ids = array_map('array_values', $ids);
        $order = ['sales', 'leads', 'traffic', 'awareness', 'video', 'app_installs', 'engagement', 'custom'];
        uksort($ids, static fn (string $a, string $b): int => (array_search($a, $order, true) === false ? 99 : array_search($a, $order, true)) <=> (array_search($b, $order, true) === false ? 99 : array_search($b, $order, true)));

        $out = [];
        foreach ($ids as $objective => $campaignIds) {
            $scoped = $this->metrics->acrossProjects()->forCampaigns($campaignIds);
            $out[] = [
                'objective' => $objective,
                'campaigns' => count($campaignIds),
                'totals' => $scoped->totals($from, $to),
                'previous' => $scoped->totals($prevFrom, $prevTo),
                'reported' => $scoped->reportedKeys($from, $to),
                'platform_rows' => $scoped->byProvider($from, $to),
                'platform_previous' => $scoped->byProvider($prevFrom, $prevTo),
                'platform_reported' => $scoped->reportedKeysByProvider($from, $to),
                'platform_live' => $this->liveRows($campaignIds, $from, $to),
                'funnel' => $scoped->funnel($from, $to)['stages'] ?? [],
            ];
        }

        return $out;
    }

    /** Figures that add up across judgement windows, for {@see liveRows()}. */
    private const LIVE_SUMS = ['spend', 'impressions', 'clicks', 'conversions', 'purchases', 'revenue', 'leads', 'form_leads', 'installs'];

    /**
     * ALERT-DELIVERING-YESTERDAY-001 — per platform, the figures of the group's campaigns that a decision may be about: running by
     * the platform's latest status and delivering on the period's last day, each over the days since it last started delivering
     * ({@see CampaignDelivery}). «صرف بدون نتائج» in «يحتاج قرارك الآن» is judged on these, so a campaign stopped mid-period, or
     * one «active» that delivered nothing, never makes its platform «spend with no results». A platform with no such campaign
     * has no row, and no «no results» verdict.
     *
     * @param  list<string>  $campaignIds
     * @return array<string, array<string, float>> provider → summed figures
     */
    private function liveRows(array $campaignIds, Carbon $from, Carbon $to): array
    {
        $models = UnifiedCampaign::query()->withoutGlobalScope(ProjectScope::class)->whereIn('id', $campaignIds)->get();
        $days = max(1, (int) $from->copy()->startOfDay()->diffInDays($to->copy()->startOfDay()) + 1);
        $windows = [];
        foreach (app(CampaignDelivery::class)->assess($models, Carbon::now(), $days, $to->toDateString()) as $id => $v) {
            // Only a judged campaign speaks for its platform; one stopped, ended, not delivering or still learning does not.
            if ($v['reason'] === null) {
                $windows[(string) $v['from']][] = $id;
            }
        }

        $out = [];
        foreach ($windows as $since => $ids) {
            foreach ($this->metrics->acrossProjects()->forCampaigns($ids)->byProvider(Carbon::parse($since), $to) as $row) {
                $provider = (string) ($row['provider'] ?? '');
                foreach (self::LIVE_SUMS as $key) {
                    if (is_numeric($row[$key] ?? null)) {
                        $out[$provider][$key] = ($out[$provider][$key] ?? 0.0) + (float) $row[$key];
                    }
                }
            }
        }

        return $out;
    }

    /**
     * Open (or still-snoozed) alert events of the project, with the board's own priority (`AttentionBoard::anatomised`, derived on read
     * for an event written before the anatomy existed): provider when the event names one, priority, severity, snoozed, when it fired.
     *
     * @return list<array{provider: string, priority: string, severity: string, snoozed: bool, fired: int}>
     */
    /**
     * The open connection alerts of the project (token, sync, website measurement, tracking) — «ملخص الربط»'s, never a decision.
     *
     * @return list<array{type: string, provider: string, severity: string, context: array<string,mixed>}>
     */
    private function openLinkAlerts(string $projectId): array
    {
        return AlertEvent::withoutGlobalScopes()
            ->where('project_id', $projectId)
            ->whereIn('status', ['open', 'snoozed'])
            ->whereIn('type', AlertAnatomy::LINK_HEALTH)
            ->limit(20)
            ->get()
            ->map(static fn ($e): array => [
                'type' => (string) $e->type,
                'provider' => is_string($e->context['provider'] ?? null) ? (string) $e->context['provider'] : '',
                'severity' => (string) $e->severity,
                'context' => (array) $e->context,
            ])->values()->all();
    }

    private function openAlerts(string $projectId, Carbon $from, Carbon $to): array
    {
        $now = Carbon::now();
        $board = app(AttentionBoard::class);

        $events = AlertEvent::withoutGlobalScopes()
            ->where('project_id', $projectId)
            ->whereIn('status', ['open', 'snoozed'])
            // DIGESTS-YESTERDAY-BY-OBJECTIVE-001 — a connection alert is the «ملخص الربط» section's, never a performance decision.
            ->whereNotIn('type', AlertAnatomy::LINK_HEALTH)
            ->limit(200)
            ->get();
        // …and an alert on a campaign that is no longer running (paused, completed, past its end date) is history, not a decision.
        $campaignIds = $events->where('entity_type', UnifiedCampaign::class)->pluck('entity_id')->map(fn ($id): string => (string) $id)->unique()->values()->all();
        $running = $campaignIds === [] ? [] : UnifiedCampaign::withoutGlobalScopes()->whereIn('id', $campaignIds)->get()
            ->filter(static fn (UnifiedCampaign $c): bool => AlertEvaluator::running($c, $now))
            ->map(static fn (UnifiedCampaign $c): string => (string) $c->id)->values()->all();
        // …and that DELIVERED in the measured period (spend or impressions, or spend withheld for want of a rate).
        if ($running !== []) {
            $figures = $this->metrics->acrossProjects()->forCampaigns($running)->figuresByCampaign($from, $to);
            $running = array_values(array_filter($running, static fn (string $id): bool => (float) ($figures[$id]['spend'] ?? 0) > 0
                || (float) ($figures[$id]['impressions'] ?? 0) > 0 || (int) ($figures[$id]['spend_withheld_rows'] ?? 0) > 0));
        }

        return $events
            ->filter(static fn ($e): bool => $e->entity_type !== UnifiedCampaign::class || in_array((string) $e->entity_id, $running, true))
            ->values()
            ->map(static function ($e) use ($board, $now): array {
                $e = $board->anatomised($e);

                return [
                    'provider' => is_string($e->context['provider'] ?? null) ? (string) $e->context['provider'] : '',
                    'priority' => (string) ($e->priority ?? 'P3'),
                    'severity' => (string) $e->severity,
                    'snoozed' => $e->status === 'snoozed' && ($e->snoozed_until === null || $e->snoozed_until->greaterThan($now)),
                    'fired' => (int) ($e->last_triggered_at?->getTimestamp() ?? 0),
                ];
            })->all();
    }

    /**
     * How old the figures are, and whether anything failed.
     *
     * A digest that quotes yesterday's spend from a source that stopped syncing three days ago is
     * confidently wrong, and the reader has no way to tell. Freshness travels with the numbers.
     *
     * @return array<string,mixed>
     */
    private function freshnessFor(string $projectId, Carbon $from, Carbon $to): array
    {
        $tenantId = (string) (Project::query()->whereKey($projectId)->value('tenant_id') ?? '');

        if ($tenantId === '') {
            return ['state' => 'unknown', 'sources' => [], 'sync_failed' => false];
        }

        $state = $this->freshness->state($tenantId, [$projectId], $from, $to, null);

        return [
            'state' => $state['state'] ?? 'unknown',
            'last_sync_at' => $state['last_sync_at'] ?? null,
            'missing_days' => $state['missing_days'] ?? null,
            'sync_failed' => (bool) ($state['sync_failed'] ?? false),
            // DIGESTS-VISUAL-V2-001 — every ad platform the project has and its source state: a platform that sent no figures still gets its cell.
            'sources' => array_values(array_map(
                static fn (array $s): array => ['provider' => (string) ($s['provider'] ?? ''), 'kind' => (string) ($s['kind'] ?? ''), 'state' => (string) ($s['state'] ?? '')],
                array_filter($state['sources'] ?? [], static fn (array $s): bool => ($s['kind'] ?? '') === 'ad_platform'),
            )),
            'failing' => array_values(array_filter(
                array_map(
                    static fn (array $s): ?array => ($s['state'] ?? null) === 'failed'
                        ? ['name' => $s['name'] ?? $s['provider'], 'provider' => $s['provider']]
                        : null,
                    $state['sources'] ?? [],
                ),
            )),
        ];
    }

    /**
     * The account-wide line at the top.
     *
     * Spend and results sum across projects because they are counts of the same thing. A cost per
     * result deliberately does NOT: it would divide one client's money by another client's orders.
     *
     * @param  list<array<string,mixed>>  $blocks
     * @return array<string,mixed>
     */
    private function rollUp(array $blocks): array
    {
        $spend = 0.0;
        $conversions = 0.0;
        $revenue = 0.0;

        $prevSpend = 0.0;
        $prevConversions = 0.0;
        $prevRevenue = 0.0;

        foreach ($blocks as $block) {
            $spend += (float) ($block['totals']['spend'] ?? 0);
            $conversions += (float) ($block['totals']['conversions'] ?? 0);
            $revenue += (float) ($block['totals']['revenue'] ?? 0);

            $prevSpend += (float) ($block['previous']['spend'] ?? 0);
            $prevConversions += (float) ($block['previous']['conversions'] ?? 0);
            $prevRevenue += (float) ($block['previous']['revenue'] ?? 0);
        }

        /*
         * EMAIL-DASHBOARD-UX-001 — a KPI without its movement is half a fact.
         *
         * «41,923 ر.س» tells a reader what was spent and nothing about whether that is the usual
         * amount. The previous window is the same length and immediately before, so the comparison
         * is one a person would make themselves.
         *
         * Null where the previous window is zero: every rise from nothing is infinite, and «up ∞%»
         * is not a movement anybody set a threshold on.
         */
        // The portfolio's daily shape and its spend by platform: sums of the blocks, day by day and provider by provider.
        $series = [];
        $byProvider = [];
        foreach ($blocks as $block) {
            foreach ((array) ($block['series'] ?? []) as $point) {
                if (is_numeric($point['spend'] ?? null)) {
                    $series[(string) $point['date']] = ($series[(string) $point['date']] ?? 0.0) + (float) $point['spend'];
                }
            }
            foreach ((array) ($block['platforms'] ?? []) as $row) {
                $byProvider[(string) $row['provider']] = ($byProvider[(string) $row['provider']] ?? 0.0) + (float) ($row['spend'] ?? 0);
            }
        }
        ksort($series);
        arsort($byProvider);
        $change = static function (float $now, float $before): ?float {
            return $before <= 0.0 ? null : round(($now - $before) / $before, 4);
        };

        return [
            'series' => array_map(static fn (string $date, float $spend): array => ['date' => $date, 'spend' => round($spend, 2)], array_keys($series), array_values($series)),
            'platforms' => array_map(static fn (string $provider, float $spend): array => ['provider' => $provider, 'spend' => round($spend, 2)], array_keys($byProvider), array_values($byProvider)),
            'projects' => count($blocks),
            'spend' => round($spend, 2),
            'conversions' => round($conversions, 2),
            'revenue' => round($revenue, 2),
            'previous' => [
                'spend' => round($prevSpend, 2),
                'conversions' => round($prevConversions, 2),
                'revenue' => round($prevRevenue, 2),
            ],
            'change' => [
                'spend' => $change($spend, $prevSpend),
                'conversions' => $change($conversions, $prevConversions),
                'revenue' => $change($revenue, $prevRevenue),
            ],
            /*
             * Deliberately absent: a blended cost per result and a blended return.
             *
             * Across projects they would divide one client's money by another client's orders. The
             * per-path figures inside each project block are where a cost per result legitimately
             * appears, and this roll-up carries none.
             */
        ];
    }
}
