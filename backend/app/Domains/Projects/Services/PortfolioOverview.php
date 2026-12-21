<?php

declare(strict_types=1);

namespace App\Domains\Projects\Services;

use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Services\ReportingCurrency;
use App\Domains\Metrics\Spend\SpendLedger;
use App\Domains\Metrics\Support\SiblingRounding;
use App\Domains\Projects\Access\ProjectReach;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * PORTFOLIO-SCOPE-001 — «جميع المشاريع» as a deliberate product, never as a fallback.
 *
 * ## The distinction this exists to make
 *
 * A PROJECT scope answers about one client. A PORTFOLIO scope answers about the agency. The state
 * that must not exist is the middle one — a surface that widens to every project because nobody
 * chose one, so a figure appears that no reader asked for and cannot attribute to anything.
 *
 * The product already had the correct half of that: with no project selected the analytics queries
 * do not run at all. Fail-closed, and right. What it did not have was the other half, so «all
 * projects» was UNAVAILABLE rather than explicit — and unavailable is not the same answer.
 *
 * ## The ceiling comes first
 *
 * A portfolio is bounded by the projects the READER may reach, and an empty ceiling means an empty
 * portfolio. Never «everything». That inversion — an absent scope read as an unlimited one — is what
 * `ClientScopeResolver` and `DigestScope` were each written to prevent, and an agency-wide endpoint
 * is the third and most tempting place to repeat it.
 *
 * `projects.view.all` is the positive grant for the whole estate, checked rather than inferred; every
 * other reader gets the projects they are an ACTIVE member of. That is the same rule
 * `ProjectController::reachable()` applies to the listing, deliberately, so two agency surfaces
 * cannot disagree about who may see what.
 *
 * ## Money is segmented, never added across currencies
 *
 * Summing 100 SAR and 100 USD into «200» is the classic portfolio lie, and it is worse than useless
 * because it looks precise. Spend is reported per currency with the number of projects reporting in
 * it, and `comparable` says plainly whether a single total would mean anything. There is
 * deliberately no `total` key: a shape that cannot express the lie is stronger than a rule against
 * telling it.
 *
 * ## And no second rulebook
 *
 * Attention states are `ProjectListSummary`'s — `no_accounts`, `never_synced`, `stale` — so the
 * count here and the badge on a project card cannot drift apart.
 */
final class PortfolioOverview
{
    public function __construct(private readonly ProjectListSummary $summary) {}

    /** @return array<string,mixed> */
    public function for(User $user, string $tenantId, Carbon $from, Carbon $to, ?string $clientId = null): array
    {
        $projects = $this->reachableProjects($user, $tenantId, $clientId);

        if ($projects->isEmpty()) {
            return [
                'scope' => 'portfolio',
                'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
                'projects' => ['total' => 0, 'by_status' => [], 'items' => []],
                'spend' => ['by_currency' => [], 'comparable' => true],
                'attention' => ['total' => 0, 'by_state' => []],
                'trend' => ['by_currency' => []],
                'contribution' => ['by_currency' => []],
                'campaigns' => ['total' => 0, 'by_project' => []],
            ];
        }

        $summaries = $this->summary->for($projects);

        $byStatus = [];
        $attention = [];
        $items = [];

        foreach ($projects as $project) {
            $id = (string) $project->getKey();
            $status = (string) $project->status;
            $byStatus[$status] = ($byStatus[$status] ?? 0) + 1;

            $state = $summaries[$id]['attention'] ?? null;
            if ($state !== null) {
                $attention[$state] = ($attention[$state] ?? 0) + 1;
            }

            $items[] = [
                'id' => $id,
                'name' => (string) $project->name,
                'status' => $status,
                'client_workspace_id' => (string) $project->client_workspace_id,
                'client_name' => $project->clientWorkspace?->name !== null
                    ? (string) $project->clientWorkspace->name
                    : null,
                'accounts' => $summaries[$id]['accounts'] ?? 0,
                'providers' => $summaries[$id]['providers'] ?? [],
                'data_last_synced_at' => $summaries[$id]['data_last_synced_at'] ?? null,
                'attention' => $state,
            ];
        }

        return [
            /*
             * Stated in the payload, not inferred by the reader.
             *
             * Every surface that can be either scope has to say which one produced its numbers, and
             * a caller that forgets to draw the label still cannot claim this was one project's
             * figures — the answer carries its own scope.
             */
            'scope' => 'portfolio',
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'projects' => [
                'total' => count($items),
                'by_status' => $byStatus,
                'items' => $items,
            ],
            'spend' => $this->spendByCurrency($projects->modelKeys(), $tenantId, $from, $to),
            'attention' => ['total' => array_sum($attention), 'by_state' => $attention],
            /*
             * PORTFOLIO-VISUAL-001 §9 — what HAPPENED, and where it came from.
             *
             * A portfolio page that states four totals answers «how much» and nothing else: an owner
             * reading it cannot tell a quiet week from a broken integration, or which client moved
             * the number. The three below are the smallest set that turns the same rows into that
             * answer, and each one is per currency for the same reason the totals are — a line
             * whose points are two currencies added together is a shape, not a measurement.
             */
            'trend' => $this->trendByCurrency($projects->modelKeys(), $tenantId, $from, $to),
            'contribution' => $this->contributionByCurrency($projects->modelKeys(), $tenantId, $from, $to, $projects),
            'campaigns' => $this->campaignCounts($projects->modelKeys(), $tenantId),
        ];
    }

    /**
     * Daily spend per currency across the window.
     *
     * Days with no spend are NOT filled with zeros: a gap in this series is «we have no row for that
     * day», which on a portfolio is usually a sync that has not landed rather than a day nobody
     * spent anything. Inventing a zero there draws a line to the floor and calls a missing
     * measurement a real one.
     *
     * @param  list<string>  $projectIds
     * @return array<string,mixed>
     */
    private function trendByCurrency(array $projectIds, string $tenantId, Carbon $from, Carbon $to): array
    {
        if ($projectIds === []) {
            return ['by_currency' => []];
        }

        $query = DB::table('daily_metrics')
            ->where('tenant_id', $tenantId)
            ->whereIn('project_id', $projectIds)
            ->where('metric_key', 'spend')
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()]);

        BoundAccountVisibility::apply($query, 'daily_metrics');

        $rows = $query
            ->groupBy('project_currency', 'metric_date')
            ->orderBy('metric_date')
            ->get([
                'project_currency',
                'metric_date',
                DB::raw('sum(converted_amount) as spend'),
            ]);

        $series = [];
        $exact = [];
        foreach ($rows as $row) {
            $currency = is_string($row->project_currency) ? $row->project_currency : '';
            if ($currency === '') {
                continue;
            }

            $series[$currency][] = [
                'date' => Carbon::parse((string) $row->metric_date)->toDateString(),
                'spend' => round((float) $row->spend, 2),
            ];
            $exact[$currency][] = (float) $row->spend;
        }

        ksort($series);
        // MONEY-RECON-RUNGS-001 — the days add up to the headline to the cent (see SiblingRounding).
        foreach ($series as $currency => $points) {
            foreach (SiblingRounding::cents($exact[$currency]) as $i => $cents) {
                $series[$currency][$i]['spend'] = $cents / 100;
            }
        }

        return [
            'by_currency' => array_values(array_map(
                static fn (string $currency): array => ['currency' => $currency, 'points' => $series[$currency]],
                array_keys($series),
            )),
        ];
    }

    /**
     * Which projects the spend came from, ranked, per currency.
     *
     * Ranked rather than alphabetical because the question is «who moved it», and the answer is
     * almost always in the first three rows. Every project that reported is returned — the page
     * decides how many to draw, and a server that truncated would make «other» unmeasurable.
     *
     * @param  list<string>  $projectIds
     * @param  Collection<int, Project>  $projects
     * @return array<string,mixed>
     */
    private function contributionByCurrency(array $projectIds, string $tenantId, Carbon $from, Carbon $to, Collection $projects): array
    {
        if ($projectIds === []) {
            return ['by_currency' => []];
        }

        $names = $projects->mapWithKeys(
            static fn (Project $p): array => [(string) $p->getKey() => (string) $p->name],
        )->all();

        $query = DB::table('daily_metrics')
            ->where('tenant_id', $tenantId)
            ->whereIn('project_id', $projectIds)
            ->where('metric_key', 'spend')
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()]);

        BoundAccountVisibility::apply($query, 'daily_metrics');

        $rows = $query
            ->groupBy('project_currency', 'project_id')
            ->get([
                'project_currency',
                'project_id',
                DB::raw('sum(converted_amount) as spend'),
            ]);

        $byCurrency = [];
        $exact = [];
        foreach ($rows as $row) {
            $currency = is_string($row->project_currency) ? $row->project_currency : '';
            $projectId = (string) $row->project_id;
            if ($currency === '' || ! isset($names[$projectId])) {
                continue;
            }

            $byCurrency[$currency][] = [
                'id' => $projectId,
                'name' => $names[$projectId],
                'spend' => round((float) $row->spend, 2),
            ];
            $exact[$currency][] = (float) $row->spend;
        }

        ksort($byCurrency);

        $out = [];
        foreach ($byCurrency as $currency => $items) {
            // MONEY-RECON-RUNGS-001 — the projects add up to the headline to the cent (see SiblingRounding).
            foreach (SiblingRounding::cents($exact[$currency]) as $i => $cents) {
                $items[$i]['spend'] = $cents / 100;
            }
            usort($items, static fn (array $a, array $b): int => $b['spend'] <=> $a['spend']);
            $out[] = ['currency' => $currency, 'projects' => $items];
        }

        return ['by_currency' => $out];
    }

    /**
     * How many campaigns each project actually holds.
     *
     * The canonical rows, not a guess from metrics: a project with spend and no discovered campaign
     * is a real and different state from one with neither, and the page says which. Unlinked rows
     * are excluded because they no longer belong to the project that once held them.
     *
     * @param  list<string>  $projectIds
     * @return array<string,mixed>
     */
    private function campaignCounts(array $projectIds, string $tenantId): array
    {
        if ($projectIds === []) {
            return ['total' => 0, 'by_project' => []];
        }

        $rows = DB::table('external_campaigns')
            ->where('tenant_id', $tenantId)
            ->whereIn('project_id', $projectIds)
            ->whereNull('unlinked_at')
            ->groupBy('project_id')
            ->get(['project_id', DB::raw('count(*) as total')]);

        $byProject = [];
        foreach ($rows as $row) {
            $byProject[(string) $row->project_id] = (int) $row->total;
        }

        return ['total' => array_sum($byProject), 'by_project' => $byProject];
    }

    /**
     * The projects this reader may be answered about.
     *
     * @return Collection<int,Project>
     */
    private function reachableProjects(User $user, string $tenantId, ?string $clientId = null)
    {
        $query = Project::query()->live()->where('tenant_id', $tenantId); // PROJECT-LIFECYCLE-001

        /*
         * Unrestricted access is a POSITIVE grant. Inferring it from the absence of memberships is
         * the exact inversion this product has already paid for once.
         */
        $reachable = app(ProjectReach::class)->idsFor($user);

        if ($reachable !== null) {
            $query->whereIn('id', $reachable);
        }
        if ($clientId !== null) {
            $query->where('client_workspace_id', $clientId);
        }

        /*
         * The client comes with the project, because the card has to name it.
         *
         * «جميع المشاريع» is the one view that crosses clients by definition, so two projects called
         * «Q3 Launch» are only told apart by whose they are. A `client_workspace_id` cannot do that
         * for a human. Ordering by client first then name also stops identical names from landing
         * side by side with nothing between them.
         */
        return $query->with('clientWorkspace:id,name')
            ->orderBy('client_workspace_id')
            ->orderBy('name')
            ->get();
    }

    /**
     * Spend per currency, and whether a single total would mean anything.
     *
     * @param  list<string>  $projectIds
     * @return array<string,mixed>
     */
    private function spendByCurrency(array $projectIds, string $tenantId, Carbon $from, Carbon $to): array
    {
        $query = DB::table('daily_metrics')
            ->where('tenant_id', $tenantId)
            ->whereIn('project_id', $projectIds)
            ->where('metric_key', 'spend')
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()]);

        /*
         * ACCOUNT-SCOPE-ISOLATION-001 — a portfolio total obeys the same rule every figure obeys.
         *
         * `BoundAccountVisibilitySourceGuardTest` caught this on the first CI run, and it was a real
         * defect rather than a formality: without it an agency's spend would include accounts that
         * were deselected from their projects, so the one number an owner uses to judge the whole
         * estate would be the one number quietly counting money that no longer belongs to it.
         *
         * Applied through the shared rule rather than re-expressed here, so a portfolio and a
         * project card cannot come to differ about which accounts are in scope.
         */
        BoundAccountVisibility::apply($query, 'daily_metrics');

        $rows = $query
            ->groupBy('project_currency')
            ->selectRaw('project_currency, sum(converted_amount) as spend, count(distinct project_id) as projects')
            ->get();

        $byCurrency = $rows
            ->filter(static fn (object $r): bool => is_string($r->project_currency) && $r->project_currency !== '')
            ->map(static fn (object $r): array => [
                'currency' => (string) $r->project_currency,
                'spend' => round((float) $r->spend, 2),
                'projects' => (int) $r->projects,
            ])
            ->sortBy('currency')
            ->values()
            ->all();

        return [
            'by_currency' => $byCurrency,
            /*
             * `comparable` is a fact about the estate, not a suggestion.
             *
             * One currency across every reporting project means a reader may add these figures up
             * themselves and be right. Two means they may not, and no exchange rate was supplied to
             * make them wrong quietly.
             */
            'comparable' => count($byCurrency) <= 1,
            /*
             * PROJECT-LIFECYCLE-001 §7, rule 9 — the same window from THE one aggregation (`SpendLedger`): every account-day from
             * its original currency through FxEngine into the reporting currency, live projects only. It is the figure the
             * clients list, the budgets page and the campaigns page read, and it names what it excluded for want of a rate and
             * every old rate used. `by_currency` above keeps its per-basis shape (legacy SAR-basis rows are still segmented).
             */
            'reading' => app(SpendLedger::class)->read(array_map('strval', $projectIds), $from, $to, ReportingCurrency::DEFAULT),
        ];
    }
}
