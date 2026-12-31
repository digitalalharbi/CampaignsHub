<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Http\Controllers;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Integrations\Services\AccountHealth;
use App\Domains\Integrations\Services\AccountLabel;
use App\Domains\Integrations\Services\IntegrationStatusResolver;
use App\Domains\Metrics\Jobs\HistoricalBackfillJob;
use App\Domains\Metrics\Models\MetricSyncRun;
use App\Domains\Metrics\Services\HistoricalBackfillPlanner;
use App\Domains\Metrics\Services\SyncRunLog;
use App\Domains\Projects\Access\ProjectCapability;
use App\Domains\Projects\Access\ReachableProjects;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;

/**
 * INTEG-RUNTIME §3 — every account behind every connection, and the ONE thing that is true of each.
 *
 * ## What this answers
 *
 * The wizard answers «I have just authorised Snapchat; which of these 309 feed which project?» —
 * once, during a flow. This answers the question the customer has every day afterwards: **what does
 * CampaignsHub reach, and where is each of them going.** That spans connections and providers, so it
 * cannot be answered from inside one wizard.
 *
 * Eight providers, two shapes — six advertising and two commerce — listed together because the
 * customer has one set of sources, not two, while remaining separate everywhere it matters: a store
 * never counts against the Connected Ad Accounts quota and no store quota is invented.
 *
 * ## There are two states here, not four
 *
 * An account is either **linked to a project** or it is not. That is the whole model, and it is read
 * from `ProjectIntegrationBinding` where `is_active` — the single ownership record — never from a
 * column on the account.
 *
 * This replaced a four-state curation workflow (discovered / enabled / excluded / assigned) with its
 * own column, its own endpoints and its own bulk bar. It was internal bookkeeping promoted to
 * customer-facing vocabulary: «enabled» meant nothing to the person reading it, because enabling an
 * account did not make anything happen — only linking it to a project ever did. The journey is
 * OAuth → discovery → organisation → account → project → confirm → first sync, with no step in the
 * middle whose only effect is to change a word on a chip.
 *
 * ## Paginated, and the counts describe the whole
 *
 * 309 is the real number from one real authorisation. «4 of 309» is only true if the 309 is counted
 * without the filter that produced the 4, so the summary is computed before the filters — and the
 * linked/unlinked split is expressed in SQL rather than filtered in PHP after paginating, because a
 * page cut and then filtered is a page short by however many rows the filter removed.
 */
final class AccountInventoryController extends Controller
{
    /**
     * The source types this page manages — one list, because it was written out four times.
     *
     * GA4-INTEGRATION-001 added the third. A measurement property IS an external thing somebody
     * authorised us to read, behind one connection and one encrypted credential, so it belongs in the
     * same inventory, the same revoke path and the same «linked / unlinked» count as the other two.
     * It was invisible here while the list was a literal: discovery wrote the rows and no screen in
     * the product could show them.
     *
     * It does NOT count toward the ad-account quota — that is decided per row by `account_type`, and
     * stays decided there.
     */
    private const MANAGED_TYPES = ['ad_account', 'store', 'ga4_property'];

    /** How many runs are read before collapsing, and how many survive to the response. */
    private const RUNS_READ = 200;

    private const RUNS_SHOWN = 50;

    /**
     * §3 — the most history one request may pull.
     *
     * HISTORY-YEAR-001 (Owner 2026-12-31): a whole year. The cap was 90 days while a request was ONE read on the queue every
     * client's sync waits in; it is now read in 30-day pieces on the history queue, so its length costs nobody else anything.
     */
    private const MAX_BACKFILL_DAYS = 366;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly AccountLabel $label,
        private readonly AccountHealth $health,
        private readonly ReachableProjects $reach,
        private readonly IntegrationStatusResolver $status,
    ) {}

    /**
     * SEC-CLUSTER-2 — the projects this reader may see on the inventory, or null for every project of the tenant.
     *
     * The inventory is a TENANT page (`integrations.view`), and it read every project's name, bound accounts
     * and health for anyone holding that permission — a teammate confined to one client, or a member of one
     * project, saw the whole agency. The ceiling is the one the project routes use ({@see ReachableProjects}):
     * all projects only with `projects.view.all`, otherwise active memberships.
     *
     * @return list<string>|null
     */
    private function reachableProjectIds(Request $request, string $tenantId): ?array
    {
        $reach = $this->reach->for($request->user(), ProjectCapability::DASHBOARD_VIEW);

        if ($reach['only'] === null && $reach['except'] === []) {
            return null;
        }

        $q = Project::withoutGlobalScopes()->where('tenant_id', $tenantId);
        $this->reach->constrain($q, $request->user(), 'id', ProjectCapability::DASHBOARD_VIEW);

        return $q->pluck('id')->map(static fn (mixed $id): string => (string) $id)->all();
    }

    /**
     * Narrow an account query to what a restricted reader may see: accounts actively bound to a project they
     * reach, plus accounts nobody has bound that are tenant-level or belong to a client they reach. Unrestricted
     * readers (`$ids === null`) get the query untouched.
     *
     * @param  list<string>|null  $ids
     */
    private function visibleTo(mixed $query, ?array $ids, string $tenantId): void
    {
        if ($ids === null) {
            return;
        }

        $clients = Project::withoutGlobalScopes()->where('tenant_id', $tenantId)->whereIn('id', $ids)
            ->pluck('client_workspace_id')->filter()->unique()->map(static fn (mixed $c): string => (string) $c)->values()->all();

        $bound = fn () => ProjectIntegrationBinding::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)->where('is_active', true)->select('external_account_id');

        $query->where(function ($q) use ($ids, $clients, $bound, $tenantId): void {
            $q->whereIn('external_accounts.id', $bound()->whereIn('project_id', $ids ?: ['00000000-0000-0000-0000-000000000000']))
                ->orWhere(fn ($u) => $u
                    ->whereNotIn('external_accounts.id', ProjectIntegrationBinding::withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)->where('is_active', true)->select('external_account_id'))
                    ->where(fn ($c) => $c->whereNull('external_accounts.client_workspace_id')
                        ->orWhereIn('external_accounts.client_workspace_id', $clients ?: ['00000000-0000-0000-0000-000000000000'])));
        });
    }

    /**
     * GET /estate — PROJECT-first: what each client's project is fed by, in one glance.
     *
     * INTEGRATION-ESTATE-001 — the hub answered «what is this authorisation» and the inventory «what can we see». The question an operator
     * asks when something is wrong is «what is Razzah Avenue connected to, is it syncing, and how do I take something off it». One row per
     * project that holds at least one linked account: the platforms, how many accounts, the newest successful sync and how many accounts
     * need attention. Linking and removing happen on the row; the per-account detail is the same panel the inventory uses, scoped.
     *
     * Read from ACTIVE bindings only — the single ownership record — so a removed account is never listed as a feeder.
     */
    public function estate(Request $request): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.view'), 403);

        $tenantId = (string) $this->tenant->tenantId();
        $reachable = $this->reachableProjectIds($request, $tenantId);
        $bindings = ProjectIntegrationBinding::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->when($reachable !== null, fn ($q) => $q->whereIn('project_id', $reachable ?: ['00000000-0000-0000-0000-000000000000']))
            ->get(['project_id', 'external_account_id']);

        $accounts = ExternalAccount::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('id', $bindings->pluck('external_account_id')->unique()->all())
            ->get()
            ->keyBy('id');

        $projects = Project::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('id', $bindings->pluck('project_id')->unique()->all())
            ->get()
            ->keyBy('id');

        $rows = [];
        foreach ($bindings->groupBy('project_id') as $projectId => $group) {
            $project = $projects[$projectId] ?? null;
            if ($project === null) {
                continue;
            }
            $own = $group->map(static fn ($b) => $accounts[$b->external_account_id] ?? null)->filter()->values();
            $health = $own->map(fn (ExternalAccount $a): string => $this->health->for($a));
            $rows[] = [
                'project_id' => (string) $projectId,
                'project_name' => (string) $project->name,
                'providers' => $own->pluck('provider')->unique()->sort()->values()->all(),
                'accounts' => $own->count(),
                'last_synced_at' => $own->map(static fn (ExternalAccount $a) => $a->last_synced_at)->filter()->max()?->toIso8601String(),
                // «Needs attention» is anything the health service names as a problem; an account never synced is not a fault, so it is not counted.
                'needs_attention' => $health->filter(static fn (string $h): bool => in_array($h, AccountHealth::NEEDS_ATTENTION, true))->count(),
            ];
        }
        usort($rows, static fn (array $a, array $b): int => strcasecmp($a['project_name'], $b['project_name']));

        return ApiResponse::success(['projects' => $rows], 'Projects and what feeds them.');
    }

    /**
     * GET /integrations/accounts — every source this tenant reaches.
     *
     * Filters are additive and all optional: `provider`, `link` (linked|unlinked), `connection`,
     * `account_type`, `q`.
     */
    public function index(Request $request): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.view'), 403);

        $validated = $request->validate([
            'provider' => ['sometimes', 'nullable', 'string', 'max:40'],
            'connection' => ['sometimes', 'nullable', 'uuid'],
            'account_type' => ['sometimes', 'nullable', Rule::in(self::MANAGED_TYPES)],
            'link' => ['sometimes', 'nullable', Rule::in(['linked', 'unlinked'])],
            /*
             * INTEGRATION-DATASOURCE-WIZARD-001 §17 — «this client's accounts», for the estate row.
             *
             * Expanding a project on the estate asks THIS endpoint rather than a second one, so the
             * per-account health, ordering and paging a reader sees there are the ones they already
             * know from the inventory. A filter, not a new engine.
             */
            'project' => ['sometimes', 'nullable', 'uuid'],
            'q' => ['sometimes', 'nullable', 'string', 'max:120'],
            'per_page' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        $tenantId = (string) $this->tenant->tenantId();
        $reachable = $this->reachableProjectIds($request, $tenantId);

        // SEC-CLUSTER-2 — a project outside the reader's reach is refused, not silently listed.
        abort_if(
            ($validated['project'] ?? null) !== null && $reachable !== null && ! in_array((string) $validated['project'], $reachable, true),
            403,
            'You do not have access to this project.',
        );

        $base = ExternalAccount::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('account_type', self::MANAGED_TYPES)
            // META-SAAS-APP-001 — a row retired by a move between Meta apps is history, not an account anybody manages.
            ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'superseded'))
            // INTEG-SOURCE-REMOVAL-001 — the accounts of a removed source are history, not something to manage or select.
            ->whereNotIn('provider_connection_id', ProviderConnection::withoutGlobalScopes()->where('tenant_id', $tenantId)->whereNotNull('removed_at')->select('id'))
            ->tap(fn ($q) => $this->visibleTo($q, $reachable, $tenantId));

        $summary = $this->summarise($tenantId, $reachable);

        $query = (clone $base)
            ->when(
                ($validated['provider'] ?? null) !== null,
                fn ($q) => $q->where('provider', $validated['provider']),
            )
            ->when(
                ($validated['connection'] ?? null) !== null,
                fn ($q) => $q->where('provider_connection_id', $validated['connection']),
            )
            ->when(
                ($validated['account_type'] ?? null) !== null,
                fn ($q) => $q->where('account_type', $validated['account_type']),
            )
            ->when(($validated['q'] ?? null) !== null, function ($q) use ($validated): void {
                $term = '%'.str_replace('%', '\%', (string) $validated['q']).'%';
                $q->where(fn ($w) => $w->where('name', 'ilike', $term)
                    ->orWhere('external_id', 'ilike', $term)
                    ->orWhere('parent_name', 'ilike', $term));
            });

        $linkedIds = fn () => ProjectIntegrationBinding::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->select('external_account_id');

        if (($validated['project'] ?? null) !== null) {
            $query->whereIn('id', ProjectIntegrationBinding::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('project_id', $validated['project'])
                ->where('is_active', true)
                ->select('external_account_id'));
        }

        if (($validated['link'] ?? null) === 'linked') {
            $query->whereIn('id', $linkedIds());
        } elseif (($validated['link'] ?? null) === 'unlinked') {
            $query->whereNotIn('id', $linkedIds());
        }

        /*
         * INTEGRATION-DATASOURCE-WIZARD-001 §11 — linked first, then live, then the rest.
         *
         * `provider, name` is deterministic and answers the wrong question. A reader opening this
         * list is looking for what this workspace actually uses; on the live Snapchat estate that is
         * a handful of accounts among three hundred, and alphabetical order scatters them through
         * thirteen pages. Ordering by relevance puts the answer on page one and leaves the ordering
         * stable — name and external id still break every tie, so two reads never disagree.
         */
        $page = $query
            ->orderByRaw('CASE WHEN external_accounts.id IN ('.$linkedIds()->toSql().') THEN 0 ELSE 1 END', $linkedIds()->getBindings())
            ->orderByRaw("CASE WHEN external_accounts.status = 'active' THEN 0 ELSE 1 END")
            ->orderBy('provider')->orderBy('name')->orderBy('external_id')
            ->paginate((int) ($validated['per_page'] ?? 25));

        /** @var list<ExternalAccount> $rows */
        $rows = collect($page->items())->all();

        return ApiResponse::success([
            'accounts' => $this->present($rows, $tenantId),
            'summary' => $summary,
            'meta' => [
                'total' => $page->total(),
                'per_page' => $page->perPage(),
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
            ],
        ], __('api.ok'));
    }

    /**
     * POST /integrations/accounts/{account}/backfill — fetch a window of history that already passed.
     *
     * ## Why this is not «sync with different dates»
     *
     * The scheduled sweep is deliberately short: it restates the last few days, because that is what
     * providers still revise. Somebody who connects an account in August and needs June's numbers for
     * a client report is not asking for a sync — they are asking for a window the sweep will never
     * cover, and without this they have no way to get it at all.
     *
     * Refused for an account no project owns, and the refusal names the reason. Backfilling an
     * unlinked account is the same fault this programme closed everywhere else: data with nowhere
     * honest to land, which previously landed in whichever project sorted first.
     */
    public function backfill(Request $request, string $accountId): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.connect'), 403);

        $validated = $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d'],
        ]);

        $account = $this->accountOr404($accountId, $request);

        if (! $this->isLinked($account)) {
            return ApiResponse::error(__('integrations.backfill_unassigned'), status: 409);
        }

        $from = Carbon::parse($validated['from'])->startOfDay();
        $to = Carbon::parse($validated['to'])->startOfDay();

        if ($from->greaterThan($to)) {
            return ApiResponse::error(__('integrations.backfill_window_invalid'), status: 422);
        }

        // `diffInDays` is exclusive of the start day and the window is inclusive of both ends — so a
        // 90-day window is 89 whole days apart, and off-by-one here would silently permit 91.
        if ($from->diffInDays($to) + 1 > self::MAX_BACKFILL_DAYS) {
            return ApiResponse::error(
                __('integrations.backfill_window_too_long', ['days' => self::MAX_BACKFILL_DAYS]),
                status: 422,
            );
        }

        $projectId = app(AccountAssignment::class)->projectIdFor($account);
        $asked = $projectId === null ? null : app(HistoricalBackfillPlanner::class)->request($account, $projectId, $from, $to, (int) $request->user()->getKey());

        if ($asked === null) {
            return ApiResponse::error(__('integrations.backfill_unassigned'), status: 409);
        }
        if ($asked['dispatch']) {
            HistoricalBackfillJob::dispatch((string) $asked['backfill']->id);
        }

        return ApiResponse::success([
            'account_id' => (string) $account->id,
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'queued' => true,
            'backfill_id' => (string) $asked['backfill']->id,
            'windows' => $asked['windows'],
        ], __('api.ok'));
    }

    /**
     * GET /integrations/accounts/{account}/logs — what this account's syncs actually did.
     *
     * Per ACCOUNT, not per provider. The provider-level history already existed and could not answer
     * the only question anybody asks when a number looks wrong: «what happened to THIS account?»
     * With ten accounts behind one authorisation, a provider-level log is nine other accounts' noise.
     *
     * The rows come from `MetricSyncRun::logRow()`, the same serializer the project and campaign logs
     * use, so this log carries the four counts too — «the platform sent 400 rows and we stored 0» is
     * the sentence that makes a zero readable, and it must not be missing from the one log that is
     * about a single account.
     */
    public function logs(Request $request, string $accountId): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.view'), 403);

        $account = $this->accountOr404($accountId, $request);

        /*
         * OPS-LEDGER-001 — two caps stacked here, and neither said so.
         *
         * Two hundred runs are read, collapsed, and then cut to fifty. An account synced every half
         * hour passes two hundred runs in four days, so an operator asking «what has this account
         * been doing» was shown a few days of it with nothing distinguishing that from an account
         * with a short history. The caps stay — an unbounded run log is what they prevent — and the
         * response states how many runs exist.
         */
        $scope = fn () => MetricSyncRun::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->tenantId())
            ->where('external_account_id', $account->id);

        $total = $scope()->count();

        $runs = $scope()
            ->orderByDesc('started_at')
            ->limit(self::RUNS_READ)
            ->get()
            ->map(fn (MetricSyncRun $r): array => $r->logRow())
            ->values()
            ->all();

        // §8 — forty-eight identical answers a day is a log nobody reads, so the one row that is
        // different is the one nobody sees. Every run is still recorded; consecutive identical ones
        // are said once, with a count and a since.
        $runs = SyncRunLog::collapse($runs);

        $shown = array_slice($runs, 0, self::RUNS_SHOWN);

        return ApiResponse::success([
            'account' => $this->present([$account], (string) $this->tenant->tenantId())[0],
            'runs' => $shown,
            /*
             * The total counts RUNS, not collapsed rows: «4,212 runs, showing the most recent 50»
             * is the honest pair. Counting collapsed rows would report a number that depends on how
             * repetitive the log happened to be.
             */
            'runs_total' => $total,
            'runs_withheld' => max(0, $total - count($shown)),
        ], __('api.ok'));
    }

    // ── Presentation ──────────────────────────────────────────────────────────────────────────────

    /**
     * One row per account, with everything resolved in bulk.
     *
     * Assignment, project names and connection names are each ONE query for the whole page. Resolved
     * per row they would be three hundred round trips for a page of a hundred, and the answers would
     * be identical.
     *
     * @param  list<ExternalAccount>  $accounts
     * @return list<array<string, mixed>>
     */
    private function present(array $accounts, string $tenantId): array
    {
        $ids = array_map(static fn (ExternalAccount $a): string => (string) $a->id, $accounts);

        $bindings = ProjectIntegrationBinding::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->whereIn('external_account_id', $ids)
            ->pluck('project_id', 'external_account_id');

        $projectNames = Project::withoutGlobalScopes()
            ->whereIn('id', $bindings->values()->unique()->all())
            ->pluck('name', 'id');

        $connectionModels = ProviderConnection::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('id', array_map(static fn (ExternalAccount $a): string => (string) $a->provider_connection_id, $accounts))
            ->get()->keyBy(static fn (ProviderConnection $c): string => (string) $c->getKey());
        $connectionNames = $connectionModels->map(static fn (ProviderConnection $c): string => (string) $c->connection_name);

        /*
         * INTEG-STATUS-MODEL-001 — «never linked» and «was linked, is not now» are different facts, so the
         * binding is read in both states. `sync_enabled` rides on the active row.
         */
        $anyBinding = ProjectIntegrationBinding::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('external_account_id', $ids)
            ->get(['external_account_id', 'is_active', 'sync_enabled'])
            ->groupBy(fn ($b): string => (string) $b->external_account_id);
        $statusRuns = $this->status->runsByAccount($tenantId, $ids);

        return array_map(function (ExternalAccount $account) use ($bindings, $projectNames, $connectionNames, $connectionModels, $anyBinding, $statusRuns): array {
            $projectId = $bindings[$account->id] ?? null;
            $label = $this->label->describe($account);

            return [
                'id' => (string) $account->id,
                'provider' => $account->provider,
                'provider_label' => __('providers.'.$account->provider),
                'account_type' => $account->account_type,
                'account_type_label' => __('integrations.account_type.'.$account->account_type),

                // §3 — what to READ, and what to MATCH, never merged into one field.
                'name' => $label['name'],
                'reference' => $label['reference'],
                'named_by_provider' => $label['named_by_provider'],

                'parent_name' => $account->parent_name,
                'parent_external_id' => $account->parent_external_id,
                'currency' => $account->currency,
                'timezone' => $account->timezone,

                'connection_id' => (string) $account->provider_connection_id,
                'connection_name' => $connectionNames[$account->provider_connection_id] ?? null,

                // The whole model: linked to a project, or not. Read from the binding, never stored.
                'is_linked' => $projectId !== null,
                'assigned_project_id' => $projectId,
                // A project id is not an answer to «where does this go». The name is.
                'assigned_project_name' => $projectId !== null ? ($projectNames[$projectId] ?? null) : null,

                /*
                 * Health is only reported where syncing is a thing that happens. An account nothing
                 * has ever tried to sync has no health, and inventing one would put a badge on
                 * hundreds of rows that mean nothing by it.
                 */
                'health' => $projectId !== null ? $this->health->for($account) : null,
                'last_synced_at' => $account->last_synced_at?->toIso8601String(),
                'last_sync_attempt_at' => $account->last_sync_attempt_at?->toIso8601String(),
                'last_sync_error_category' => $account->last_sync_error_category,
                'next_sync_at' => $account->next_sync_at?->toIso8601String(),
                'access_lost_at' => $account->access_lost_at?->toIso8601String(),

                /*
                 * Said out loud on the row rather than left to be inferred. A store goes through the
                 * same explicit assignment and costs nothing against the Connected Ad Accounts cap,
                 * and the row that spends a slot should be the row that says so.
                 */
                'counts_toward_ad_account_quota' => $account->account_type === 'ad_account',

                /* INTEG-STATUS-MODEL-001 §1.13 — ADDITIVE: five independent statuses; `health` above is unchanged. */
                ...$this->statusFields($account, $connectionModels->get((string) $account->provider_connection_id), $anyBinding->get((string) $account->getKey(), collect()), $statusRuns),
            ];
        }, $accounts);
    }

    /**
     * @param  Collection<int, object>  $bindings  every binding row of this account
     * @param  Collection<int|string, Collection<int, MetricSyncRun>>  $runs
     * @return array{statuses: array<string, array<string,mixed>>, status_profile: array<string,mixed>}
     */
    private function statusFields(ExternalAccount $account, ?ProviderConnection $connection, Collection $bindings, Collection $runs): array
    {
        $active = $bindings->first(static fn ($b): bool => (bool) $b->is_active);
        $binding = $active !== null ? 'active' : ($bindings->isNotEmpty() ? 'inactive' : 'none');
        $resolved = $this->status->forAccountModel($account, $connection, $binding, $active === null || (bool) $active->sync_enabled, $runs);

        return ['statuses' => $resolved['statuses'], 'status_profile' => $resolved['profile']];
    }

    /**
     * How many of the tenant's accounts are linked, and how many are not.
     *
     * @param  list<string>|null  $reachable
     * @return array<string, int>
     */
    private function summarise(string $tenantId, ?array $reachable = null): array
    {
        $linkedIds = ProjectIntegrationBinding::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->pluck('external_account_id')
            ->unique();

        $base = ExternalAccount::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('account_type', self::MANAGED_TYPES)
            // META-SAAS-APP-001 — a row retired by a move between Meta apps is history, not an account anybody manages.
            ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'superseded'))
            ->tap(fn ($q) => $this->visibleTo($q, $reachable, $tenantId));

        $total = (clone $base)->count();
        $linked = (clone $base)->whereIn('id', $linkedIds)->count();

        return ['linked' => $linked, 'unlinked' => $total - $linked, 'total' => $total];
    }

    private function isLinked(ExternalAccount $account): bool
    {
        return ProjectIntegrationBinding::withoutGlobalScopes()
            ->where('external_account_id', $account->getKey())
            ->where('is_active', true)
            ->exists();
    }

    /** The account, or a 404 — never another tenant's, and never a type this page does not manage. */
    private function accountOr404(string $accountId, Request $request): ExternalAccount
    {
        // SEC-CLUSTER-2 — an account outside the reader's reach does not exist for them (backfill, logs).
        $account = ExternalAccount::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->tenantId())
            ->whereIn('account_type', self::MANAGED_TYPES)
            ->tap(fn ($q) => $this->visibleTo($q, $this->reachableProjectIds($request, (string) $this->tenant->tenantId()), (string) $this->tenant->tenantId()))
            ->find($accountId);

        abort_if($account === null, 404);

        return $account;
    }
}
