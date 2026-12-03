<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Coverage;

use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Integrations\Services\SharedAccountIndex;
use App\Domains\Reports\Support\ReportReadMemo;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * AGGREGATION-TRUTH-001 — decides each contributor's state from EVIDENCE, never from a missing row.
 *
 * ## The rule this class exists to enforce
 *
 * «There is no row» is not a fact about the world. It is the absence of a fact, and it is produced
 * equally by a platform that spent nothing, a platform that was switched off, a sync that failed, a
 * sync that has not run, and a connector that does not publish the metric at all. Reading a business
 * zero out of it is the defect; reading anything at all out of it is the mistake underneath.
 *
 * So every state here is proven from something that exists:
 *
 *   - lifecycle    → `external_campaigns.status`, `starts_at`, `ends_at`
 *   - sync         → `metric_sync_runs`: status, window covered, error
 *   - connection   → `provider_connections.status`
 *   - figures      → the rows themselves, which prove presence and never prove absence
 *
 * ## Why the window matters and not just the run
 *
 * A sync that succeeded is not the same as a sync that covered the days being asked about. A provider
 * synced through 24 July has no opinion at all about August, and treating its silence as zero spend
 * for August is how «we spent 1,500» gets published when a third of the money is merely late. The
 * check is therefore whether the run's window REACHES the requested window's end, not whether a run
 * exists or whether it succeeded.
 */
final class ContributorCoverage
{
    /**
     * How far behind the requested window a provider may be before it counts as stale.
     *
     * Zero days: any gap between what was synced and what was asked for is a gap. A tolerance here
     * would be a quiet decision about how much missing money is acceptable, which is not a decision
     * this class is entitled to make on a reader's behalf.
     */
    private const STALE_TOLERANCE_DAYS = 0;

    /**
     * Every provider expected to contribute to this scope, with the state each is actually in.
     *
     * @param  list<string>|null  $providers  restrict to these providers, or null for all in scope
     * @param  list<string>|null  $projectIds  SEC-CLUSTER-2 — the projects a multi-project reader may see. When given it
     *                                         replaces `$projectId`; an empty list means «no scope» and names no contributor.
     *                                         Null with a null `$projectId` is the explicit whole-tenant read (internal sweeps only).
     */
    public function forWindow(
        string $tenantId,
        ?string $projectId,
        Carbon $from,
        Carbon $to,
        ?array $providers = null,
        ?array $projectIds = null,
    ): AggregateCoverage {
        if ($projectIds !== null && $projectIds === []) {
            return AggregateCoverage::complete();
        }
        $scope = $projectIds ?? ($projectId === null ? null : [$projectId]);

        /*
         * Nobody can report a day that has not happened.
         *
         * The window a reader asks for routinely runs past today — «this month», «last 30 days» on the
         * first of the month — and judging a provider against days in the future would mark every such
         * view permanently partial, which is both false and the kind of warning people learn to ignore.
         * Coverage is therefore measured against the last day it is REASONABLE to have figures for.
         *
         * Yesterday, not today: providers close a day before publishing it, and a sync that ran this
         * morning has nothing to say about this afternoon. Expecting today would make every scope
         * partial until tomorrow.
         */
        $expectedThrough = Carbon::yesterday()->startOfDay();
        $to = $to->copy()->startOfDay()->gt($expectedThrough) ? $expectedThrough : $to->copy()->startOfDay();

        $expected = $this->expectedProviders($tenantId, $scope, $from, $to, $providers);

        if ($expected === []) {
            return AggregateCoverage::complete();
        }

        $reported = $this->providersWithFigures($tenantId, $scope, $from, $to);
        $runs = $this->latestRuns($tenantId, array_keys($expected), $scope);

        return $this->decide($expected, $reported, $runs, $to);
    }

    /**
     * The same per-day answer as calling {@see forWindow()} once for each day in [$from, $to]
     * (`forWindow($t, $p, $day, $day, $providers)`), from THREE queries for the whole window instead
     * of three per day. Keyed by `Y-m-d`.
     *
     * Same tenant, project and bound-account filters as the per-day lookups; the per-day parts of the
     * rule (campaign overlap, figures on that day, the yesterday clamp) are evaluated in PHP over
     * rows fetched once. Nothing is cached beyond this call.
     *
     * @param  list<string>|null  $providers
     * @return array<string, AggregateCoverage>
     */
    public function forDays(
        string $tenantId,
        ?string $projectId,
        Carbon $from,
        Carbon $to,
        ?array $providers = null,
        ?array $projectIds = null,
    ): array {
        $expectedThrough = Carbon::yesterday()->startOfDay();
        $scope = $projectIds ?? ($projectId === null ? null : [$projectId]);

        $days = [];
        for ($d = $from->copy()->startOfDay(); ! $d->gt($to->copy()->startOfDay()); $d = $d->copy()->addDay()) {
            $days[] = $d;
        }

        if ($days === []) {
            return [];
        }

        $campaigns = $projectIds !== null && $projectIds === [] ? [] : $this->campaignRows($tenantId, $scope, $providers);

        if ($campaigns === []) {
            $out = [];
            foreach ($days as $day) {
                $out[$day->toDateString()] = AggregateCoverage::complete();
            }

            return $out;
        }

        $providerKeys = array_values(array_unique(array_map(static fn (array $c): string => $c['provider'], $campaigns)));

        // Figures: one grouped query over the part of the window that can hold any (≤ yesterday).
        $figuresTo = $to->copy()->startOfDay()->gt($expectedThrough) ? $expectedThrough : $to->copy()->startOfDay();
        $figures = [];
        if (! $from->copy()->startOfDay()->gt($figuresTo)) {
            $q = DB::table('daily_metrics')
                ->where('tenant_id', $tenantId)
                ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
                ->whereBetween('metric_date', [$from->copy()->startOfDay()->toDateString(), $figuresTo->toDateString()]);

            if ($scope !== null) {
                $q->whereIn('project_id', $scope);
            }

            foreach ($q->select('metric_date', 'provider')->groupBy('metric_date', 'provider')->get() as $row) {
                $figures[Carbon::parse((string) $row->metric_date)->toDateString()][] = (string) $row->provider;
            }
        }

        $runs = $this->latestRuns($tenantId, $providerKeys, $scope);

        $out = [];
        foreach ($days as $day) {
            $dayTo = $day->gt($expectedThrough) ? $expectedThrough : $day->copy();

            $expected = $this->lifecycleFor($campaigns, $day, $dayTo);

            $out[$day->toDateString()] = $this->decide(
                $expected,
                $figures[$day->toDateString()] ?? [],
                $runs,
                $dayTo,
            );
        }

        return $out;
    }

    /**
     * @param  array<string, array{active: bool, reason: string}>  $expected
     * @param  list<string>  $reported
     * @param  array<string, object>  $runs
     */
    private function decide(array $expected, array $reported, array $runs, Carbon $to): AggregateCoverage
    {
        $states = [];
        $reasons = [];
        /** @var array<string, string> $through contributor → last covered date (Y-m-d) */
        $through = [];

        foreach ($expected as $provider => $lifecycle) {
            if (! $lifecycle['active']) {
                $states[$provider] = ContributionState::Inactive;
                $reasons[$provider] = $lifecycle['reason'];

                continue;
            }

            $run = $runs[$provider] ?? null;
            /*
             * Compared as DAYS, deliberately.
             *
             * `window_end` is a date and parses to midnight; a window's `to` routinely arrives as an
             * end-of-day instant. Comparing them directly makes a sync that covered the final day look
             * as though it stopped short of it by 23 hours and 59 minutes — the fractional-window
             * off-by-one, and it marks a fully-synced provider partial every single time.
             */
            $covered = $run === null ? null : Carbon::parse((string) $run->window_end)->startOfDay();
            $reachesWindow = $covered !== null
                && ! $covered->lt($to->copy()->startOfDay()->subDays(self::STALE_TOLERANCE_DAYS));

            if (in_array($provider, $reported, true)) {
                /*
                 * Figures arrived — but figures for HOW MUCH of the window?
                 *
                 * This originally stopped here and called any provider with a row `ReportedValue`, and
                 * a rehearsal against real data caught it: every provider had spend through the 18th
                 * and a sync that covered only to the 18th, against a window ending on the 31st. The
                 * total read «complete» while thirteen days were missing from every contributor — the
                 * premature complete total, arrived at from the opposite direction to the one I was
                 * guarding.
                 *
                 * Presence of a figure proves the provider reported SOMETHING. Only the checkpoint says
                 * whether it reported everything asked for.
                 */
                $states[$provider] = $reachesWindow || $run === null
                    ? ContributionState::ReportedValue
                    : ContributionState::Partial;

                if (! $reachesWindow && $run !== null) {
                    $reasons[$provider] = sprintf(
                        'Reported through %s; this window ends %s.',
                        $covered->toDateString(),
                        $to->toDateString(),
                    );
                    $through[$provider] = $covered->toDateString();
                }

                continue;
            }

            // Expected, running, and nothing arrived. The evidence decides which absence this is.
            if ($run === null) {
                $states[$provider] = ContributionState::NotReported;
                $reasons[$provider] = 'No sync run has ever covered this provider for this scope.';

                continue;
            }

            if ($run->status === 'failed') {
                $states[$provider] = ContributionState::Failed;
                $reasons[$provider] = 'The last sync failed: '.($run->error ?? 'no error recorded');

                continue;
            }

            if (! $reachesWindow) {
                $states[$provider] = ContributionState::Stale;
                $reasons[$provider] = sprintf(
                    'Synced only through %s; this window ends %s.',
                    $covered->toDateString(),
                    $to->toDateString(),
                );
                $through[$provider] = $covered->toDateString();

                continue;
            }

            /*
             * Synced through the window, running, and reported nothing. THIS is the case where an
             * absence is finally an answer: the sync covered these days and the provider had nothing
             * to say about them. Still not a zero — the caller decides whether «no activity» renders
             * as a dash or as 0 — but it does not degrade the total.
             */
            $states[$provider] = ContributionState::NoActivity;
        }

        return new AggregateCoverage($states, $reasons, $through);
    }

    /**
     * Providers with at least one campaign that was ALIVE during the window, and whether it was.
     *
     * Lifecycle is read from the campaign, because that is where a platform stops: an account stays
     * connected long after its last campaign ends, so connection state alone would keep a finished
     * platform permanently «expected» and every total permanently partial.
     *
     * @return array<string, array{active: bool, reason: string}>
     */
    private function expectedProviders(
        string $tenantId,
        ?array $projectIds,
        Carbon $from,
        Carbon $to,
        ?array $providers,
    ): array {
        return $this->lifecycleFor($this->campaignRows($tenantId, $projectIds, $providers), $from, $to);
    }

    /** @param  list<string>|null  $providers */
    private function campaignQuery(string $tenantId, ?array $projectIds, ?array $providers): Builder
    {
        $q = DB::table('external_campaigns')
            ->where('tenant_id', $tenantId)
            ->select('provider', 'status', 'starts_at', 'ends_at');

        if ($projectIds !== null) {
            $q->whereIn('project_id', $projectIds);
        }
        if ($providers !== null) {
            $q->whereIn('provider', $providers);
        }

        /*
         * SANDBOX-PROD-001 — a row the SANDBOX CONNECTOR wrote is a fixture, not delivery.
         *
         * Production, read project-wide (`integrations:diagnose`, 2026-09-08):
         *
         *     snapchat  89   2 flagged `raw->sandbox`
         *     linkedin  24   0 flagged
         *     meta       4   2 flagged
         *     sandbox    2   2 flagged      <- the whole of it
         *
         * Both rows claiming `sandbox` are flagged, and that flag means one thing: the sandbox
         * connector wrote them. They are synthetic. They never carried a riyal of anybody's money,
         * so they cannot owe a figure, and their silence is not a gap in a client's report. Expecting
         * them made the owner's live report permanently `partial` for a platform that does not exist.
         *
         * ## Two earlier repairs failed, and the shape above says why
         *
         * The first excluded flagged rows under a NON-sandbox account, deliberately sparing «a
         * sandbox account's own fixtures». The second expected only providers the tenant holds an
         * account for. Four unlinked sandbox accounts exist, so each rule preserved exactly these
         * rows, for opposite reasons. Both were written against an inferred shape; this one is
         * written against the printed one.
         *
         * ## Why the flag alone, with no account condition
         *
         * The account was never the point. A fixture is a fixture wherever it is filed — and the
         * account-based conditions are what let these two rows through twice. A demo tenant whose
         * rows are ALL synthetic now reports `complete` rather than expecting a platform to answer
         * for made-up data, which is the honest reading of a demo.
         *
         * Real contributors are untouched, and the numbers above show it: snapchat keeps 87 unflagged
         * rows, meta 2, linkedin 24. Only `sandbox`, which is flagged end to end, leaves.
         */
        $q->whereRaw("COALESCE((raw->'sandbox')::jsonb, 'false'::jsonb) <> 'true'::jsonb");

        return $q;
    }

    /**
     * @param  list<object>  $rows
     * @return list<array{provider: string, starts_at: ?Carbon, ends_at: ?Carbon}>
     */
    private function normalise(array $rows): array
    {
        return array_map(static fn (object $row): array => [
            'provider' => (string) $row->provider,
            'starts_at' => $row->starts_at !== null ? Carbon::parse((string) $row->starts_at) : null,
            'ends_at' => $row->ends_at !== null ? Carbon::parse((string) $row->ends_at) : null,
        ], $rows);
    }

    /**
     * The campaign rows of {@see expectedProviders()}, fetched once for a whole series.
     *
     * @param  list<string>|null  $providers
     * @return list<array{provider: string, starts_at: ?Carbon, ends_at: ?Carbon}>
     */
    private function campaignRows(string $tenantId, ?array $projectIds, ?array $providers): array
    {
        // PERF-RECOVERY-001 — a report build asks this for every window it shows; the campaigns do not depend on the window.
        return ReportReadMemo::remember(
            'coverage-campaigns|'.self::scopeKey($tenantId, $projectIds, $providers),
            fn (): array => $this->normalise($this->campaignQuery($tenantId, $projectIds, $providers)->get()->all()),
        );
    }

    /** What a coverage read depends on besides its window: tenant, projects and providers, order-insensitively. */
    private static function scopeKey(string $tenantId, ?array $projectIds, ?array $providers): string
    {
        $normal = static function (?array $list): string {
            if ($list === null) {
                return '*';
            }
            $list = array_map('strval', $list);
            sort($list);

            return implode(',', $list);
        };

        return $tenantId.'|'.$normal($projectIds).'|'.$normal($providers);
    }

    /**
     * @param  list<array{provider: string, starts_at: ?Carbon, ends_at: ?Carbon}>  $campaigns
     * @return array<string, array{active: bool, reason: string}>
     */
    private function lifecycleFor(array $campaigns, Carbon $from, Carbon $to): array
    {
        $out = [];

        foreach ($campaigns as $row) {
            $provider = $row['provider'];

            /*
             * A campaign is alive for this window if it overlaps it at all. `ends_at` before the
             * window opens is the stopped case; `starts_at` after it closes is the not-yet case. Both
             * are absences that cost the total nothing.
             */
            $endedBefore = $row['ends_at'] !== null && $row['ends_at']->lt($from);
            $startedAfter = $row['starts_at'] !== null && $row['starts_at']->gt($to);
            $alive = ! $endedBefore && ! $startedAfter;

            // One live campaign is enough to make the provider expected; keep the strongest evidence.
            if (($out[$provider]['active'] ?? false) === true) {
                continue;
            }

            $out[$provider] = [
                'active' => $alive,
                'reason' => $endedBefore
                    ? 'Its campaigns ended before this window opened.'
                    : ($startedAfter ? 'Its campaigns start after this window closes.' : ''),
            ];
        }

        return $out;
    }

    /** Providers that actually put figures in this window. Proves presence only — never absence. */
    private function providersWithFigures(string $tenantId, ?array $projectIds, Carbon $from, Carbon $to): array
    {
        // PERF-RECOVERY-001 — the same window is judged for the total, the pace and the comparison; it is read once per window.
        return ReportReadMemo::remember(
            'coverage-figures|'.self::scopeKey($tenantId, $projectIds, null).'|'.$from->toDateString().'|'.$to->toDateString(),
            function () use ($tenantId, $projectIds, $from, $to): array {
                $q = DB::table('daily_metrics')
                    ->where('tenant_id', $tenantId)
                    ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
                    ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()]);

                if ($projectIds !== null) {
                    $q->whereIn('project_id', $projectIds);
                }

                return $q->distinct()->pluck('provider')->map(static fn ($p): string => (string) $p)->all();
            },
        );
    }

    /**
     * The most recent sync run per provider — the checkpoint that says what was actually covered.
     *
     * @return array<string, object>
     */
    private function latestRuns(string $tenantId, array $providers, ?array $projectIds): array
    {
        if ($providers === []) {
            return [];
        }

        /*
         * SEC-CLUSTER-2 — only the runs of the projects in scope.
         *
         * This read the newest run per provider for the whole TENANT, so a reader of project P1 got the
         * `error` text, the window end and the failed/stale verdict of a run that belonged to project P2
         * (another client's) whenever both used the same provider. A run is also only evidence while its
         * account is still bound to the project the run was made for — the same rule the figures obey.
         */
        /*
         * PERF — the newest run per provider, one index walk per provider.
         *
         * This was a DISTINCT ON over every run of the project: Production's plan fetched 12,176 rows and sorted them
         * to keep 7 (97 ms in one report build, and 5,520 runs at about 320 ms each from the console in 24 hours), so
         * `metric_sync_runs_latest_per_provider_idx` could not stop early. Asking per provider lets it: the first
         * visible row in that index's order is the answer. Same filters, same ordering, so the same row.
         */
        $providers = array_values(array_unique($providers));

        /*
         * SHARED-ACCOUNT-FRESHNESS-001 — an account a project reads as SHARED is fetched under its home project, so its runs
         * carry that project's id. Asked by project id alone, the shared project had «no sync run ever» for a platform whose
         * figures were on its page, and every window without a row read as not reported: the period comparison was withheld
         * as «the previous period is incomplete». Those accounts' runs (by account, never the home project's others) count.
         */
        $shared = $projectIds === null ? [] : app(SharedAccountIndex::class)->accountIds($tenantId, $projectIds);

        /*
         * RUNS-LATEST-PROBE-001 — one index probe per place a run can be, never a walk over the workspace's runs.
         *
         * The read above stopped early only for ONE project. With several projects (`project_id IN (…)`), with a shared
         * account (`OR external_account_id IN (…)`) or with no project at all (the sweep, the digests), no index gave the order
         * and Postgres read every run of the scope per provider. Read on Production 2026-12-03, six hours, 103 k runs: 254
         * whole-workspace reads at about 0.5 s each and 34 several-project reads at 1.3–2.5 s. On a copy shaped like it (129 k
         * runs, 52 accounts, 12 projects): whole workspace 161 ms → 0.3 ms, twelve projects 105 ms → 2 ms, two projects 18 ms
         * → 2 ms.
         *
         * A run is in scope in exactly three ways, and each has an index that ends in `window_end DESC, created_at DESC`:
         *   - the whole workspace → (tenant_id, provider, …), one probe per provider;
         *   - a project in scope → (tenant_id, project_id, provider, …), one probe per provider and project;
         *   - a shared account → its own runs (an account has one provider), one probe per account.
         * The newest of those candidates per provider is the row the single statement used to return: same filters, same order.
         */
        $providerValues = '(values '.implode(', ', array_fill(0, count($providers), '(?::text)')).') as wanted(provider)';
        $uuidValues = static fn (array $ids, string $alias): string => '(values '.implode(', ', array_fill(0, count($ids), '(?::uuid)')).') as '.$alias;
        $newest = static fn (): Builder => DB::table('metric_sync_runs')
            ->select('metric_sync_runs.provider', 'metric_sync_runs.status', 'metric_sync_runs.window_end', 'metric_sync_runs.error', 'metric_sync_runs.created_at')
            ->where('metric_sync_runs.tenant_id', $tenantId)
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'metric_sync_runs'))
            ->orderByDesc('metric_sync_runs.window_end')
            ->orderByDesc('metric_sync_runs.created_at')
            ->limit(1);

        $rows = ReportReadMemo::remember(
            'coverage-runs|'.self::scopeKey($tenantId, $projectIds, $providers),
            static function () use ($providers, $projectIds, $shared, $providerValues, $uuidValues, $newest) {
                $branches = [];

                if ($projectIds === null) {
                    $branches[] = DB::query()
                        ->fromRaw($providerValues, $providers)
                        ->joinLateral($newest()->whereColumn('metric_sync_runs.provider', 'wanted.provider'), 'run')
                        ->select('run.*');
                } else {
                    $projects = array_values(array_unique(array_map('strval', $projectIds)));

                    if ($projects !== []) {
                        $branches[] = DB::query()
                            ->fromRaw($providerValues.' cross join '.$uuidValues($projects, 'scope(project_id)'), [...$providers, ...$projects])
                            ->joinLateral(
                                $newest()
                                    ->whereColumn('metric_sync_runs.project_id', 'scope.project_id')
                                    ->whereColumn('metric_sync_runs.provider', 'wanted.provider'),
                                'run',
                            )
                            ->select('run.*');
                    }

                    if ($shared !== []) {
                        $accounts = array_values(array_unique(array_map('strval', $shared)));
                        $branches[] = DB::query()
                            ->fromRaw($uuidValues($accounts, 'shared(account_id)'), $accounts)
                            ->joinLateral(
                                $newest()
                                    ->whereColumn('metric_sync_runs.external_account_id', 'shared.account_id')
                                    ->whereIn('metric_sync_runs.provider', $providers),
                                'run',
                            )
                            ->select('run.*');
                    }
                }

                $candidates = null;
                foreach ($branches as $branch) {
                    $candidates = $candidates === null ? $branch : $candidates->unionAll($branch);
                }

                if ($candidates === null) {
                    return collect();
                }

                return DB::query()
                    ->fromSub($candidates, 'candidate')
                    ->selectRaw('distinct on (candidate.provider) candidate.provider, candidate.status, candidate.window_end, candidate.error')
                    ->orderBy('candidate.provider')
                    ->orderByDesc('candidate.window_end')
                    ->orderByDesc('candidate.created_at')
                    ->get();
            },
        );

        $out = [];
        foreach ($rows as $row) {
            $out[(string) $row->provider] ??= $row;
        }

        return $out;
    }
}
