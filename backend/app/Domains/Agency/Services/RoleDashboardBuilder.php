<?php

declare(strict_types=1);

namespace App\Domains\Agency\Services;

use App\Domains\Access\Models\Role;
use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Domains\Agency\Support\DashboardFreshness;
use App\Domains\Alerts\Models\AlertEvent;
use App\Domains\Billing\Models\Invoice;
use App\Domains\Billing\Services\BillingReach;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\ClientWorkspaces\Models\ContentApproval;
use App\Domains\ClientWorkspaces\Services\ClientAccess;
use App\Domains\ClientWorkspaces\Services\NameKey;
use App\Domains\Funding\Services\FundingReach;
use App\Domains\Funding\Services\ProjectBudgetReader;
use App\Domains\Funding\Support\BudgetFx;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Fx\FxDisplay;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Metrics\Models\SpendLimit;
use App\Domains\Metrics\Services\ClientBudgetRollup;
use App\Domains\Metrics\Services\DeliveryState;
use App\Domains\Metrics\Services\MetricsAggregator;
use App\Domains\Metrics\Services\PeriodResolver;
use App\Domains\Metrics\Services\SpendLimitGovernor;
use App\Domains\Metrics\Spend\SpendLedger;
use App\Domains\Projects\Access\ProjectReach;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Services\ReportAds;
use App\Domains\Tasks\Models\Task;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Services\ClientScopeResolver;
use App\Models\User;
use App\Support\AdPlatforms;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * ROLE-DASHBOARD-001 — one landing page per role, from facts the product already computes.
 *
 * Nothing here is a new metric. Budgets, spend, remaining and run-out are the APPROVED project budgets
 * (`ProjectBudgetReader`, ONE-BUDGET-001 — the same reading as /agency/budgets, over each budget's own period); the
 * campaign budgets set inside the platforms ride along as `money.platform_campaign_budgets`, informational only. Results and cost per result are the objective's own
 * (`byCampaign()`); invoices come through `BillingReach`, tasks and approvals through the clients the reader reaches.
 *
 * ## Reach is decided once, here, and nothing widens it
 *
 * The project set is the intersection of three ceilings — the client roster the reader may open (`ClientAccess`), the
 * project allow-list inside a client, and `ProjectReach` (membership and project membership). Every figure below is
 * computed over that set only, so a person scoped to three clients totals three clients. A section whose key the
 * reader lacks is not computed at all (`null`), never computed and hidden.
 *
 * ## Honest absences
 *
 *  - A figure the aggregator withholds (no FX rate, nothing measured) stays `null`; it is never turned into a zero.
 *  - Two currencies inside one roll-up refuse the total, exactly as the budgets list does.
 *  - The run-out date is `remaining ÷ the average daily spend of the last three COMPLETE days`; today is left out
 *    because a day in progress under-counts. No spend in those days means no date, not «never».
 *  - «Best» and «worst» campaigns are ranked only against campaigns of the SAME objective family: a cost per lead and
 *    a cost per visit are not on one scale.
 */
final class RoleDashboardBuilder
{
    /** The share of a budget at which a unit reads «near»; at or beyond 1 it reads «exceeded». */
    public const NEAR = 0.8;

    public const VIEWS = ['manager', 'pm', 'finance', 'marketer'];

    private const OWING = ['issued', 'sent', 'partially_paid', 'overdue'];

    public function __construct(
        private readonly ClientAccess $access,
        private readonly ClientScopeResolver $scopes,
        private readonly ProjectReach $reach,
        private readonly ClientBudgetRollup $rollup,
        private readonly BillingReach $billing,
        private readonly ProjectBudgetReader $budgets,
        private readonly FundingReach $fundingReach,
    ) {}

    /** @return array<string, mixed> */
    /** DASH-PERIOD-001 — the windows the page offers; anything else falls back to the default. */
    public const WINDOWS = [7, 14, 30, 90];

    public const DEFAULT_DAYS = 30;

    /** DASH-DATE-RANGE-001 — the longest range the page reads at once. */
    public const MAX_RANGE_DAYS = 366;

    /** @var array{0: string, 1: string}|null an explicit from–to chosen on the page; null = the last `days` days */
    private ?array $range = null;

    /**
     * DASH-DATE-RANGE-001 — Owner 2026-11-20: the dashboard reads the period chosen in the shared date picker (this month by
     * default, last 7 days, since launch, any from–to), not only a fixed number of days. A malformed, reversed, future-ending
     * or over-long range is ignored and the page falls back to its days.
     */
    public function withRange(?string $from, ?string $to): static
    {
        $this->range = null;
        $ok = static fn (?string $d): bool => is_string($d) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) === 1 && strtotime($d) !== false;
        if ($ok($from) && $ok($to)) {
            $today = PeriodResolver::today()->toDateString();
            $end = min((string) $to, $today);
            if ($from <= $end && Carbon::parse($from)->diffInDays(Carbon::parse($end)) < self::MAX_RANGE_DAYS) {
                $this->range = [(string) $from, $end];
            }
        }

        return $this;
    }

    /** @return array{0: Carbon, 1: Carbon, 2: int} from, to and the number of days between them, inclusive */
    private function window(int $days, Carbon $today): array
    {
        if ($this->range !== null) {
            $from = Carbon::parse($this->range[0], $today->getTimezone())->startOfDay();
            $to = Carbon::parse($this->range[1], $today->getTimezone())->startOfDay();

            return [$from, $to, (int) $from->diffInDays($to) + 1];
        }
        $to = $today->copy();

        return [$to->copy()->subDays($days - 1), $to, $days];
    }

    public function build(User $user, ?string $requested = null, int $days = self::DEFAULT_DAYS, ?string $client = null, ?string $project = null): array
    {
        $days = in_array($days, self::WINDOWS, true) ? $days : self::DEFAULT_DAYS;
        $role = $user->rolesInCurrentTenant()->sortBy('id')->first();
        $slug = $role instanceof Role ? (string) $role->slug : null;
        $isOwner = (bool) $user->is_platform_admin || $user->hasRole(WorkspaceRolePresets::OWNER);

        // TEAM-ROLES-NAMED-001 — a role the workspace made opens the board of the ready-made role it was started from.
        $default = $this->defaultView($user, $role instanceof Role ? ($role->preset() ?? $slug) : null, $isOwner);
        // Only the workspace manager may look at another role's page; for anyone else the request is ignored.
        $view = $isOwner && in_array($requested, self::VIEWS, true) ? (string) $requested : $default;

        // RIYADH-DAY-001 — ONE «today», the Riyadh day: the run-out's rate (ProjectBudgetReader) is already counted on it,
        // so a date added to a UTC «today» landed a day early from 00:00 to 03:00 Riyadh.
        $today = PeriodResolver::today();
        [$from, $to, $days] = $this->window($days, $today);

        $scope = $this->scope($user);
        // DASH-CLIENT-FILTER-001 — Owner 2026-11-18: every figure on the page follows the chosen client, the budget included.
        // A client outside the member's reach is ignored: the page stays on what they may see, never wider.
        $scope = $this->narrow($scope, $client, $project);
        $projectIds = array_keys($scope['projects']);
        $sections = $user->accessSections();
        $money = $user->hasPermission('budget.view') || $user->hasPermission('billing.view');

        /*
         * DASH-INSTANT-001 — Owner 2026-11-29 «النظام بطيء جدًا»: this page took 3.5–5s on every open (20s while the scope
         * settled), with every box empty until then. Held two minutes and served up to fifteen while a fresh copy is read
         * after the response. The key carries everything that decides what this member may see (role, sections, money,
         * reachable projects), so a narrowed member never reads a copy built for wider access.
         */
        $tenant = (string) app(TenantContext::class)->tenantId();
        $fingerprint = md5((string) json_encode([
            $slug, $isOwner, $view, $sections, $money,
            $user->hasPermission('campaigns.view'), $user->hasPermission('tasks.view'), $user->hasPermission('content.view'),
            $this->fundingReach->moneyVisible($user, array_map('strval', $projectIds)),
            $projectIds, array_keys($scope['clients']), $scope['restricted'],
        ]));
        // DASH-FRESH-AFTER-EDIT-001 — the workspace's generation, moved by every edit, so a fixed limit never shows as a note.
        $key = 'role-dash|by-project|'.$tenant.'|'.DashboardFreshness::generation($tenant).'|'.$user->getKey().'|'.$from->toDateString().'~'.$to->toDateString().'|'.$today->toDateString().'|'.$fingerprint;

        $membership = app(MembershipContext::class)->membership();

        $out = Cache::flexible($key, [120, 900], fn (): array => $this->withinScope($tenant, $membership, fn (): array => $this->assemble(
            $user, $view, $default, $isOwner, $today, $from, $to, $days, $scope, $projectIds, $sections, $money,
        )));

        // TODAY-SPEND-LIVE-001 — today's spend shows the moment it is synced, so it is read live on every open, never from
        // the held copy. One small read over the money units' projects.
        return $this->withTodaySpend($out);
    }

    /**
     * @param  array<string, mixed>  $out
     * @return array<string, mixed>
     */
    private function withTodaySpend(array $out): array
    {
        if (($out['delivery'] ?? []) === []) {
            return $out;
        }
        $money = [];
        foreach ($out['units'] ?? [] as $u) {
            $money[(string) $u['id']] = $u;
        }
        $today = $this->todaySpend(array_values(array_unique(array_merge(...array_map(
            static fn (array $u): array => array_map(static fn (array $p): string => (string) $p['id'], $u['projects'] ?? []),
            array_values($money) ?: [[]],
        )))));
        foreach ($out['delivery'] as $i => $row) {
            $out['delivery'][$i] = array_merge($row, $this->todayOf($money[(string) $row['id']] ?? null, $today));
        }

        return $out;
    }

    /**
     * DASH-INSTANT-001 — a stale copy is refreshed AFTER the response, and by then `ResolveMembership::terminate` has torn
     * the request's scope down: every scoped query would read nothing (or, in a long-lived worker, another tenant). The
     * refresh puts back exactly this request's tenant and membership, and takes them down again when it is done.
     *
     * @template T
     *
     * @param  callable(): T  $read
     * @return T
     */
    private function withinScope(string $tenant, ?Membership $membership, callable $read): mixed
    {
        $tenants = app(TenantContext::class);
        $memberships = app(MembershipContext::class);
        if ($tenants->tenantId() === $tenant && ($membership === null || $memberships->membership()?->is($membership))) {
            return $read();
        }

        $tenants->setTenantId($tenant);
        if ($membership !== null) {
            $memberships->set($membership);
        }
        try {
            return $read();
        } finally {
            $memberships->forget();
            $tenants->forget();
        }
    }

    /**
     * @param  array<string, mixed>  $scope
     * @param  list<string>  $projectIds
     * @param  list<string>  $sections
     * @return array<string, mixed>
     */
    private function assemble(
        User $user, string $view, string $default, bool $isOwner, Carbon $today, Carbon $from, Carbon $to, int $days,
        array $scope, array $projectIds, array $sections, bool $money,
    ): array {
        $out = [
            'view' => $view,
            'default_view' => $default,
            'available_views' => $isOwner ? self::VIEWS : [$default],
            'window' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'days' => $days, 'today' => $today->toDateString()],
            'thresholds' => ['near' => self::NEAR],
            'scope' => ['clients' => count($scope['clients']), 'projects' => count($projectIds), 'restricted' => $scope['restricted']],
            'can_money' => $money,
            // WATCH-BOARD-001 — the follow-up board is the campaigns' own figures: offered to whoever may open the campaigns.
            'can_watch' => $user->hasPermission('campaigns.view'),
            'sections' => $sections,
        ];

        $agg = $projectIds === [] ? null : app(MetricsAggregator::class)->forProjects($projectIds);
        // DASH-METRICS-CURRENCY-001 — what the platforms' figures (spend, cost, the daily line) are summed in: the reporting
        // currency of the rows, never the budgets' SAR. Null when the rows hold none or more than one.
        $out['metrics_currency'] = $agg === null ? null : $agg->currencyBasis($from, $to)['currency'];

        $pacing = $money && $agg !== null ? $agg->budgetPacing($from, $to, $today) : [];
        // ONE-BUDGET-001 — the approved budgets, never the 30-day window above; a project whose membership withholds money is left out.
        $approved = $money ? $this->budgets->forProjects($this->fundingReach->moneyVisible($user, array_map('strval', $projectIds))) : [];
        $units = $money ? $this->units($scope, $approved, $today) : [];

        $out['money'] = $money ? $this->reading(array_values($approved)) + [
            'rows' => count(array_filter($approved, static fn (array $r): bool => $r['has_budget'])),
            'source' => 'approved_budget',
            'platform_campaign_budgets' => $this->rollup->of($pacing),
        ] : null;
        $out['units'] = $units;
        // DELIVERY-ALL-ROLES-001 — Owner 2026-11-21: running or stopped concerns every member (finance, project managers, the
        // platform, marketers): read for the whole reach; the money beside it only for those who may see money.
        $out['delivery'] = $this->delivery($scope, $units);
        $out['daily_spend'] = $money && $agg !== null ? $this->dailySpend($agg, $today) : [];

        if ($view === 'manager') {
            $out['alerts'] = $this->alerts($user, $projectIds);
            $out['integrations'] = in_array('integrations', $sections, true) ? $this->integrations($scope) : null;
            $out['campaigns'] = $this->campaignCounts($projectIds, null, $from, $to);
            /*
             * DASH-PERF-SPLIT-001 — the manager's performance (every reachable campaign) is read by its own request,
             * `GET /me/dashboard/performance`: over hundreds of campaigns it took the whole page from ~5s to ~30s.
             */
            $out['performance_deferred'] = true;
        }

        if ($view === 'pm') {
            $out['campaigns'] = $this->campaignCounts($projectIds, null, $from, $to);
            $out['tasks'] = $user->hasPermission('tasks.view') ? $this->tasks($user, $scope, $today) : null;
            $out['approvals'] = $user->hasPermission('content.view') ? $this->approvals($scope) : null;
        }

        if ($view === 'finance') {
            $out['invoices'] = $user->hasPermission('billing.view') ? $this->invoices($user, $today) : null;
            // FINANCE-DASH-001 — the money and only the money: how the spend splits across the platforms, and the spend limits.
            $visible = $money ? $this->fundingReach->moneyVisible($user, array_map('strval', $projectIds)) : [];
            $out['platforms'] = $visible !== [] ? $this->platformSplit($visible, $from, $to) : [];
            $out['spend_limits'] = $visible !== [] ? $this->spendLimits($visible, $today) : [];
        }

        if ($view === 'marketer') {
            $out += $this->marketer($user, $agg, $projectIds, $from, $to, $today, $money);
        }

        return $out;
    }

    /**
     * FINANCE-DASH-001 — the window's spend per platform and its share of the whole, over the projects whose money this
     * person may see.
     *
     * @param  list<string>  $projectIds
     * @return list<array{provider: string, spend: float, share: float|null}>
     */
    private function platformSplit(array $projectIds, Carbon $from, Carbon $to): array
    {
        $rows = array_map(static fn ($r): array => (array) $r, app(MetricsAggregator::class)->forProjects($projectIds)->byProvider($from, $to));
        $total = array_sum(array_map(static fn (array $r): float => (float) ($r['spend'] ?? 0), $rows));

        return array_values(array_map(static fn (array $r): array => [
            'provider' => (string) ($r['provider'] ?? ''),
            'spend' => round((float) ($r['spend'] ?? 0), 2),
            'share' => $total > 0 ? round((float) ($r['spend'] ?? 0) / $total, 4) : null,
        ], $rows));
    }

    /**
     * FINANCE-DASH-001 — every active spend limit on those projects, read the way the spend-limits page reads it.
     *
     * @param  list<string>  $projectIds
     * @return list<array<string, mixed>>
     */
    private function spendLimits(array $projectIds, Carbon $today): array
    {
        $governor = app(SpendLimitGovernor::class);
        $names = Project::query()->whereIn('id', $projectIds)->pluck('name', 'id');

        return SpendLimit::query()->whereIn('project_id', $projectIds)->where('active', true)
            ->orderBy('ends_on')->limit(20)->get()
            ->map(function (SpendLimit $limit) use ($governor, $today, $names): array {
                $read = $governor->read($limit, $today);

                return [
                    'id' => (string) $limit->getKey(),
                    'project' => $names[$limit->project_id] ?? null,
                    'amount' => $limit->amount,
                    'currency' => $limit->currency,
                    'consumed' => $read['consumed'],
                    'remaining' => $read['remaining'],
                    'utilisation' => $read['utilisation'],
                    'ends_on' => $limit->ends_on->toDateString(),
                ];
            })->values()->all();
    }

    private function defaultView(User $user, ?string $slug, bool $isOwner): string
    {
        if ($isOwner) {
            return 'manager';
        }

        return match (true) {
            // MARKETING-ROLES-001 — the oversight roles read the project manager's board (budgets left, campaign performance) over every project.
            in_array($slug, [WorkspaceRolePresets::PROJECT_MANAGER, WorkspaceRolePresets::MARKETING_MANAGER, WorkspaceRolePresets::PROJECTS_HEAD], true) => 'pm',
            $slug === WorkspaceRolePresets::FINANCE => 'finance',
            $slug === WorkspaceRolePresets::MEDIA_BUYER => 'marketer',
            // A custom or read-only role follows what its keys open: money without campaigns reads as finance.
            $user->hasPermission('campaigns.view') && ! $user->hasPermission('settings.manage') => 'marketer',
            $user->hasPermission('billing.view') || $user->hasPermission('budget.manage') => 'finance',
            default => 'marketer',
        };
    }

    /**
     * @return array{clients: array<int|string, string>, projects: array<int|string, array{name: string, client_id: string|null}>, restricted: bool}
     */
    private function scope(User $user): array
    {
        // PROJECT-LIFECYCLE-001 rule 4 — the client's own state never hides its live projects' figures (project state decides).
        $clientQuery = ClientWorkspace::query();
        $this->access->restrictQuery($clientQuery, $user);
        $clients = $clientQuery->get(['id', 'name'])->mapWithKeys(fn (ClientWorkspace $c): array => [(string) $c->id => (string) $c->name])->all();

        $restricted = $this->scopes->reachableClientIds($user) !== null;
        $ceilings = $this->access->projectCeilings($user);
        $own = $this->reach->dataIdsFor($user);

        $query = Project::query()->live()->where(function ($q) use ($clients, $restricted): void { // PROJECT-LIFECYCLE-001
            $q->whereIn('client_workspace_id', array_keys($clients));
            // A workspace with no client roster (the advertiser's own) has client-less projects; a confined agency member has none.
            if (! $restricted) {
                $q->orWhereNull('client_workspace_id');
            }
        });
        if ($own !== null) {
            $query->whereIn('id', $own);
        }

        $projects = [];
        foreach ($query->get(['id', 'name', 'client_workspace_id']) as $p) {
            $client = $p->client_workspace_id === null ? null : (string) $p->client_workspace_id;
            if ($client !== null && ! $this->access->projectAllowed($ceilings, $client, (string) $p->getKey())) {
                continue;
            }
            $projects[(string) $p->getKey()] = ['name' => (string) $p->name, 'client_id' => $client];
        }

        return ['clients' => $clients, 'projects' => $projects, 'restricted' => $restricted];
    }

    /**
     * PROJECT-IS-THE-UNIT-001 — the client's name as a project's second name; null when there is no client or both read the same,
     * so one name is never written twice.
     *
     * @param  array{clients: array<int|string, string>, projects: array<int|string, array{name: string, client_id: string|null}>, restricted: bool}  $scope
     */
    private function clientNameOf(array $scope, string $projectId): ?string
    {
        $project = $scope['projects'][$projectId] ?? null;
        $client = $project === null || $project['client_id'] === null ? '' : (string) ($scope['clients'][$project['client_id']] ?? '');

        return $client === '' || NameKey::same($client, $project['name']) ? null : $client;
    }

    /**
     * The approved budgets added together, in the budget-reading shape the views draw. SAR only, so it always adds.
     *
     * @param  list<array<string, mixed>>  $readings
     * @return array<string, mixed>
     */
    private function reading(array $readings): array
    {
        $t = ProjectBudgetReader::total($readings);
        /*
         * PROJECT-LIFECYCLE-001 §7 — the denominator IS the budgets page's budget (SAR, the same ledger), and in the workspace's
         * display currency it is that same figure converted by the central engine — never a sum of the platforms' campaign
         * budgets. The spend carries the same exclusions and old-rate labels as the budgets page (`fx`).
         */
        $display = FxDisplay::forRequest();
        $to = $display->currencyFor((string) app(TenantContext::class)->tenantId());
        $today = PeriodResolver::today()->toDateString();

        return [
            'budget' => $t['approved'], 'spent' => $t['spent'], 'remaining' => $t['remaining'], 'projected' => null, 'pace' => null,
            'currency' => $t['approved'] === null ? null : 'SAR', 'currencies' => $t['approved'] === null ? 0 : 1,
            'excluded' => $t['unbudgeted'], 'unmeasured' => 0, 'campaigns' => 0,
            'daily_rate_3d' => $t['pace_per_day'], 'cover_days' => $t['cover_days'],
            'budgeted' => $t['budgeted'], 'unbudgeted' => $t['unbudgeted'],
            'budget_fx' => $t['approved'] === null ? null : $display->one($t['approved'], 'SAR', $today, $to, 'dashboard.budget'),
            'spent_fx' => $t['spent'] === null ? null : $display->one($t['spent'], 'SAR', $today, $to, 'dashboard.spent'),
            'fx' => $t['fx'],
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $readings
     */
    private function overOf(array $readings): ?bool
    {
        $statuses = array_values(array_filter(array_map(static fn (array $r): ?string => isset($r['status']) ? (string) $r['status'] : null, $readings)));

        return $statuses === [] ? null : in_array('over', $statuses, true);
    }

    /**
     * PROJECT-IS-THE-UNIT-001 — Owner 2026-12-23: «كل مشروع هو الأساس»: a project has its own sources, budget, reports and notices.
     * One row per PROJECT, never per client: rows used to be added together under the client, so «ويم ماركت» was swallowed by
     * «ديوان القهوة 1kcoffee» and «رحاب الحرمين» by «جمعية افق». The client travels beside it as a second name only.
     *
     * From the project's approved budget: spent of approved, remaining, and the run-out date from the last three complete days
     * (`ProjectBudgetReader`). A project with no budget is listed with no figure («بدون ميزانية»), never with a platform number.
     *
     * @param  array{clients: array<int|string, string>, projects: array<int|string, array{name: string, client_id: string|null}>, restricted: bool}  $scope
     * @param  array<string, array<string, mixed>>  $approved
     * @return list<array<string, mixed>>
     */
    private function units(array $scope, array $approved, Carbon $today): array
    {
        $byUnit = [];
        $names = [];
        $projectsOf = [];
        foreach ($approved as $pid => $reading) {
            $project = $scope['projects'][$pid] ?? null;
            if ($project === null) {
                continue;
            }
            $unit = (string) $pid;
            $byUnit[$unit][] = $reading;
            $names[$unit] = $project['name'];
            $projectsOf[$unit][(string) $pid] = $project['name'];
        }

        // DELIVERY-STATE-001 / DELIVERY-RULE-7D-001 — running or stopped per unit, by the one rule (spend in 7 days on fresh data).
        $live = app(DeliveryState::class)->byProject(array_values(array_map('strval', array_keys($approved))));

        $units = [];
        foreach ($byUnit as $unit => $readings) {
            $r = $this->reading($readings);
            $platformsLive = [];
            foreach (array_keys($projectsOf[$unit]) as $pid) {
                foreach ($live[$pid] ?? [] as $provider => $on) {
                    $platformsLive[$provider] = ($platformsLive[$provider] ?? false) || $on;
                }
            }
            ksort($platformsLive);
            // EMPTY-HIDDEN-001 — no budget, no spend and nothing running: left out of the board.
            if (! in_array(true, $platformsLive, true) && abs((float) ($r['budget'] ?? 0)) < 0.005 && abs((float) ($r['spent'] ?? 0)) < 0.005) {
                continue;
            }
            $days = $r['cover_days'];
            $units[] = [
                'id' => (string) $unit,
                'kind' => 'project',
                'name' => $names[$unit],
                'client' => $this->clientNameOf($scope, (string) $unit),
                'projects' => array_map(static fn (string $id, string $name): array => ['id' => $id, 'name' => $name], array_keys($projectsOf[$unit]), array_values($projectsOf[$unit])),
                'ratio' => $r['budget'] !== null && $r['spent'] !== null && $r['budget'] > 0 ? round($r['spent'] / $r['budget'], 4) : null,
                // BUDGET-ALERT-USED-UP-001 — «تجاوز» is the budgets board's own word: past the tolerance. A budget used up inside
                // it (status «margin») is not counted as over on the home board; null when no project of the unit has a budget.
                'over' => $this->overOf($readings),
                'days_left' => $days,
                'run_out_on' => $days === null ? null : $today->copy()->addDays($days)->toDateString(),
                'delivering' => in_array(true, $platformsLive, true),
                'delivering_platforms' => $platformsLive,
            ] + $r;
        }

        // Closest to running out first; units with no budget last.
        usort($units, static fn (array $a, array $b): int => ($b['ratio'] ?? -1) <=> ($a['ratio'] ?? -1));

        return $units;
    }

    /**
     * DELIVERY-ALL-ROLES-001 / PROJECT-IS-THE-UNIT-001 — one row per project of the member's reach: running or stopped
     * by the one rule ({@see DeliveryState}: spend in the last 7 days, on data refreshed in that window, budget not run out),
     * each platform's own state, and the one reason the row reads as it does. The budget, spent and remaining come from
     * the money units ONLY (so a member without money, or a project whose money is withheld, carries none). A unit with no
     * platform reading and no budget is left out: nothing to say about it.
     *
     * @param  array{clients: array<int|string, string>, projects: array<int|string, array{name: string, client_id: string|null}>, restricted: bool}  $scope
     * @param  list<array<string, mixed>>  $units
     * @return list<array<string, mixed>>
     */
    private function delivery(array $scope, array $units): array
    {
        $pids = array_map('strval', array_keys($scope['projects']));
        if ($pids === []) {
            return [];
        }
        $detail = app(DeliveryState::class)->detail($pids);
        $money = [];
        foreach ($units as $u) {
            $money[(string) $u['id']] = $u;
        }

        $rows = [];
        foreach ($scope['projects'] as $pid => $project) {
            $pid = (string) $pid;
            $id = $pid;
            $rows[$id] = [
                'id' => $id,
                'kind' => 'project',
                'name' => (string) $project['name'],
                'client' => $this->clientNameOf($scope, $pid),
                'platforms' => [],
                'states' => [],
                'last_spend' => null,
            ];
            foreach ($detail[$pid] ?? [] as $provider => $d) {
                $on = $d['state'] === DeliveryState::RUNNING;
                $rows[$id]['platforms'][$provider] = $on;
                $rows[$id]['states'][$provider] = $d['state'];
                if ($d['last_spend'] !== null && ($rows[$id]['last_spend'] === null || $d['last_spend'] > $rows[$id]['last_spend'])) {
                    $rows[$id]['last_spend'] = $d['last_spend'];
                }
            }
        }

        // DELIVERY-TODAY-001 — today's spend so far, from the same SAR ledger the budget is drawn from, for money units only.
        $today = $this->todaySpend(array_values(array_unique(array_merge(...array_map(
            static fn (array $u): array => array_map(static fn (array $p): string => (string) $p['id'], $u['projects'] ?? []),
            array_values($money) ?: [[]],
        )))));

        $out = [];
        foreach ($rows as $id => $r) {
            $m = $money[$id] ?? null;
            if ($r['platforms'] === [] && ($m === null || $m['budget'] === null)) {
                continue;
            }
            // EMPTY-HIDDEN-001 — Owner 2026-12-01: a project with no running platform, no budget and no spend has nothing to say.
            // Only where the member sees the money: without the money key the row is judged by its platforms alone.
            if ($m !== null && ! in_array(true, $r['platforms'], true) && abs((float) ($m['budget'] ?? 0)) < 0.005 && abs((float) ($m['spent'] ?? 0)) < 0.005) {
                continue;
            }
            ksort($r['platforms']);
            $reason = DeliveryState::reason(array_values($r['states']), isset($m['remaining']) && $m['budget'] !== null ? (float) $m['remaining'] : null);
            $out[] = [
                'id' => $r['id'],
                'kind' => $r['kind'],
                'name' => $r['name'],
                'client' => $r['client'],
                // RUNNING-BEATS-BUDGET-001 — spending today or yesterday is running, even past the recorded budget (an overspend the
                // budget notices and the finance chase speak about); a used-up budget is the reason only when nothing is spending.
                'delivering' => $reason === DeliveryState::RUNNING,
                'reason' => $reason,
                'last_spend' => $r['last_spend'],
                'delivering_platforms' => $r['platforms'],
                'budget' => $m['budget'] ?? null,
                'spent' => $m['spent'] ?? null,
                'remaining' => $m['remaining'] ?? null,
                'ratio' => $m['ratio'] ?? null,
                'currency' => $m['currency'] ?? null,
            ] + $this->todayOf($m, $today);
        }

        return $out;
    }

    /**
     * DELIVERY-TODAY-001 — Owner 2026-11-21: «إنفاق اليوم حتى الآن» beside the budget, for credibility.
     *
     * TODAY-SPEND-LIVE-001 — Owner 2026-11-21: «انفاق اليوم غير صحيح! ليش صفر». It was read from `funding_spend_days`, the
     * budget ledger, which is rebuilt by a scheduled job; when that job stalled the column said 0 while TikTok and Meta were
     * spending. It now reads the synced platform rows themselves through the ONE spend definition the ledger is built from
     * ({@see SpendLedger::accountDays()}) and converts each account-day with the same rate the ledger uses ({@see BudgetFx}),
     * so it is as fresh as the last platform sync and can never disagree with the budget once the ledger catches up.
     *
     * Missing is never zero: 0 only when an account of the project was synced today and reported nothing; a currency with no
     * rate withholds the sum (null). `as_of` is the latest successful platform sync of the project's selected accounts.
     *
     * @param  list<string>  $projectIds
     * @return array<string, array{amount: float|null, as_of: string|null}> project id → today so far
     */
    private function todaySpend(array $projectIds): array
    {
        $projectIds = array_values(array_filter($projectIds, static fn (string $id): bool => $id !== ''));
        if ($projectIds === []) {
            return [];
        }
        $day = now('Asia/Riyadh')->startOfDay();
        $dayStart = $day->copy()->utc();
        $date = Carbon::parse($day->toDateString());

        $synced = DB::table('project_integration_bindings as b')
            ->join('external_accounts as a', 'a.id', '=', 'b.external_account_id')
            ->whereIn('b.project_id', $projectIds)->where('b.is_active', true)->where('b.purpose', 'advertising')
            ->groupBy('b.project_id')->selectRaw('b.project_id, MAX(a.last_synced_at) AS at')->pluck('at', 'project_id')->all();

        $fx = app(BudgetFx::class);
        $sum = [];
        $withheld = [];
        foreach (SpendLedger::accountDays($projectIds, $date, $date) as $d) {
            $rate = $d->currency === null ? null : $fx->rate($d->currency, 'SAR', $date);
            if ($rate === null) {
                $withheld[$d->projectId] = true;

                continue;
            }
            $sum[$d->projectId] = ($sum[$d->projectId] ?? 0.0) + $d->amount * $rate['rate'];
        }

        $out = [];
        foreach ($projectIds as $id) {
            $at = isset($synced[$id]) ? Carbon::parse($synced[$id]) : null;
            $amount = match (true) {
                isset($withheld[$id]) => null,
                isset($sum[$id]) => round($sum[$id], 2),
                $at !== null && $at->greaterThanOrEqualTo($dayStart) => 0.0,
                default => null,
            };
            $out[$id] = ['amount' => $amount, 'as_of' => $at?->toIso8601String()];
        }

        return $out;
    }

    /**
     * @param  array<string, mixed>|null  $unit  the money unit, or null for a member without the money key
     * @param  array<string, array{amount: float|null, as_of: string|null}>  $today
     * @return array{today_spend: float|null, today_as_of: string|null}
     */
    private function todayOf(?array $unit, array $today): array
    {
        if ($unit === null) {
            return ['today_spend' => null, 'today_as_of' => null];
        }
        $sum = 0.0;
        $known = false;
        $asOf = null;
        foreach ($unit['projects'] ?? [] as $p) {
            $t = $today[(string) $p['id']] ?? ['amount' => null, 'as_of' => null];
            if ($t['amount'] === null) {
                // One project with no figure withholds the client's sum: a part shown as the whole would read as the whole.
                return ['today_spend' => null, 'today_as_of' => null];
            }
            $sum += $t['amount'];
            $known = true;
            if ($t['as_of'] !== null && ($asOf === null || $t['as_of'] < $asOf)) {
                $asOf = $t['as_of'];   // the oldest refresh is how fresh the sum is
            }
        }

        return ['today_spend' => $known ? round($sum, 2) : null, 'today_as_of' => $known ? $asOf : null];
    }

    /** @return list<array{date: string, spend: float}> the last 14 complete days of the scope's spend */
    private function dailySpend(MetricsAggregator $agg, Carbon $today): array
    {
        $rows = $agg->timeseries($today->copy()->subDays(14), $today->copy()->subDay());

        return array_map(static fn (array $r): array => ['date' => (string) $r['date'], 'spend' => (float) ($r['spend'] ?? 0)], $rows);
    }

    /**
     * @param  list<string>  $projectIds
     * @return array<string, int>
     */
    private function campaignCounts(array $projectIds, ?User $mine, ?Carbon $from = null, ?Carbon $to = null): array
    {
        $base = UnifiedCampaign::query()->whereIn('project_id', $projectIds);
        if ($mine !== null) {
            $base->where(fn ($q) => $q->where('owner_id', $mine->getKey())->orWhere('created_by', $mine->getKey()));
        }
        /*
         * DASH-COUNTS-PERIOD-001 — Owner 2026-12-08: the counts follow the chosen period. Only a campaign that spent or showed
         * an impression on some day of the window is counted; a draft or pending one has not started, so it stays. Active and
         * stopped are still read as of now (DELIVERY-STATE-001), over that narrowed set.
         */
        if ($from !== null && $to !== null && $projectIds !== []) {
            $delivered = BoundAccountVisibility::apply(DailyMetric::withoutGlobalScopes(), 'daily_metrics')
                ->whereIn('daily_metrics.project_id', $projectIds)
                ->whereBetween('daily_metrics.metric_date', [$from->toDateString(), $to->toDateString()])
                ->whereIn('daily_metrics.metric_key', ['spend', 'impressions'])
                ->where('daily_metrics.value', '>', 0)
                ->whereNotNull('daily_metrics.unified_campaign_id')
                ->select('daily_metrics.unified_campaign_id');
            $base->where(fn ($q) => $q->whereIn('id', $delivered)->orWhereIn('status', ['draft', 'pending']));
        }
        $counts = $projectIds === [] ? [] : $base->clone()->selectRaw('status, count(*) as c')->groupBy('status')->pluck('c', 'status')->all();

        $out = ['active' => 0, 'paused' => 0, 'draft' => 0, 'completed' => 0, 'other' => 0];
        foreach ($counts as $status => $c) {
            $key = array_key_exists((string) $status, $out) ? (string) $status : 'other';
            $out[$key] += (int) $c;
        }

        /*
         * DELIVERY-STATE-001 — Owner 2026-11-20: «حملات نشطة» must be exact. Active is a campaign that spent in the last
         * 7 days (DELIVERY-RULE-7D-001), whatever status its platform last sent; one the platform still calls active but that
         * delivered nothing is stopped («idle», counted with the paused). The buckets still add up to the total.
         */
        if ($projectIds !== []) {
            $running = app(DeliveryState::class)->runningCampaigns($projectIds);
            $rest = $base->clone()->when($running !== [], fn ($q) => $q->whereNotIn('id', $running))
                ->selectRaw('status, count(*) as c')->groupBy('status')->pluck('c', 'status')->all();
            $activeNow = 0;
            if ($running !== []) {
                $activeNow = $base->clone()->whereIn('id', $running)->count();
            }
            $out = ['active' => $activeNow, 'paused' => 0, 'draft' => 0, 'completed' => 0, 'other' => 0, 'idle' => 0];
            foreach ($rest as $status => $c) {
                $status = (string) $status;
                $n = (int) $c;
                if ($status === 'active') {
                    $out['idle'] += $n;
                    $out['paused'] += $n;

                    continue;
                }
                $key = in_array($status, ['paused', 'draft', 'completed'], true) ? $status : 'other';
                $out[$key] += $n;
            }
        }

        $out['total'] = array_sum(array_intersect_key($out, array_flip(['active', 'paused', 'draft', 'completed', 'other'])));

        return $out;
    }

    /**
     * @param  list<string>  $projectIds
     * @return array{open: int, critical: int, warning: int}|null
     */
    private function alerts(User $user, array $projectIds): ?array
    {
        if (! $user->hasPermission('alerts.view') || $projectIds === []) {
            return $user->hasPermission('alerts.view') ? ['open' => 0, 'critical' => 0, 'warning' => 0] : null;
        }
        $by = AlertEvent::query()->whereIn('project_id', $projectIds)->where('status', 'open')
            ->selectRaw('severity, count(*) as c')->groupBy('severity')->pluck('c', 'severity')->all();
        $critical = (int) ($by['critical'] ?? 0) + (int) ($by['high'] ?? 0);
        $total = (int) array_sum($by);

        return ['open' => $total, 'critical' => $critical, 'warning' => $total - $critical];
    }

    /**
     * Connections by platform: healthy, needing attention, or still being set up.
     *
     * @param  array{clients: array<int|string, string>, projects: array<int|string, mixed>, restricted: bool}  $scope
     * @return array{ok: int, attention: int, pending: int, platforms: list<array{platform: string, ok: int, attention: int}>}
     */
    private function integrations(array $scope): array
    {
        $rows = ProviderConnection::query()
            ->where(function ($q) use ($scope): void {
                $q->whereIn('client_workspace_id', array_keys($scope['clients']));
                if (! $scope['restricted']) {
                    $q->orWhereNull('client_workspace_id');
                }
            })
            ->whereNotIn('status', ['revoked', 'disconnected'])
            ->get(['provider', 'status', 'token_expires_at']);

        $ok = $attention = $pending = 0;
        $by = [];
        foreach ($rows as $c) {
            $platform = AdPlatforms::canonical((string) $c->provider);
            $by[$platform] ??= ['platform' => $platform, 'ok' => 0, 'attention' => 0];
            $expired = $c->token_expires_at !== null && $c->token_expires_at->isPast();
            $status = (string) $c->status;
            if ($status === 'pending') {
                $pending++;
            } elseif ($expired || in_array($status, ['error', 'failed'], true)) {
                $attention++;
                $by[$platform]['attention']++;
            } else {
                $ok++;
                $by[$platform]['ok']++;
            }
        }

        $ordered = [];
        foreach (AdPlatforms::sort(array_keys($by)) as $key) {
            $ordered[] = $by[$key];
        }

        return ['ok' => $ok, 'attention' => $attention, 'pending' => $pending, 'platforms' => $ordered];
    }

    /**
     * @param  array{clients: array<int|string, string>, projects: array<int|string, mixed>, restricted: bool}  $scope
     * @return array<string, int>
     */
    private function tasks(User $user, array $scope, Carbon $today): array
    {
        $open = ['backlog', 'todo', 'in_progress', 'waiting_client', 'blocked', 'review'];
        $base = Task::query()->whereIn('status', $open)->where(function ($q) use ($scope, $user): void {
            $q->whereIn('client_workspace_id', array_keys($scope['clients']))->orWhere('assignee_id', $user->getKey());
        });
        // A confined reader reads tasks of the projects they reach, or tasks with no project at all.
        if ($scope['restricted']) {
            $base->where(fn ($q) => $q->whereNull('project_id')->orWhereIn('project_id', array_keys($scope['projects'])));
        }

        return [
            'open' => (clone $base)->count(),
            'overdue' => (clone $base)->whereDate('due_date', '<', $today->toDateString())->count(),
            'blocked' => (clone $base)->where('status', 'blocked')->count(),
            'mine' => (clone $base)->where('assignee_id', $user->getKey())->count(),
        ];
    }

    /**
     * @param  array{clients: array<int|string, string>, projects: array<int|string, mixed>, restricted: bool}  $scope
     * @return array{pending: int, changes_requested: int}
     */
    private function approvals(array $scope): array
    {
        $by = ContentApproval::query()
            ->whereIn('client_workspace_id', array_keys($scope['clients']))
            ->whereIn('project_id', array_keys($scope['projects']))
            ->whereIn('status', ['pending', 'changes_requested'])
            ->selectRaw('status, count(*) as c')->groupBy('status')->pluck('c', 'status')->all();

        return ['pending' => (int) ($by['pending'] ?? 0), 'changes_requested' => (int) ($by['changes_requested'] ?? 0)];
    }

    /**
     * Receivables through the finance centre's own reach, in the currency most of the money is in.
     *
     * @return array<string, mixed>
     */
    private function invoices(User $user, Carbon $today): array
    {
        $rows = $this->billing->constrain(Invoice::query(), $user)
            ->whereIn('status', [...self::OWING, 'paid'])
            ->get(['status', 'total', 'amount_paid', 'due_date', 'currency']);

        $currencies = $rows->pluck('currency')->filter()->unique()->values();
        $dominant = $rows->groupBy('currency')->map->count()->sortDesc()->keys()->first();
        $use = $rows->where('currency', $dominant);

        $owed = 0.0;
        $overdue = 0.0;
        $overdueCount = 0;
        $dueSoon = 0;
        foreach ($use->whereIn('status', self::OWING) as $inv) {
            $due = max(0.0, (float) $inv->total - (float) $inv->amount_paid);
            if ($due <= 0) {
                continue;
            }
            $owed += $due;
            if ($inv->due_date !== null && $inv->due_date->lt($today)) {
                $overdue += $due;
                $overdueCount++;
            } elseif ($inv->due_date !== null && $inv->due_date->lte($today->copy()->addDays(7))) {
                $dueSoon++;
            }
        }

        return [
            'currency' => $dominant === null ? null : (string) $dominant,
            'mixed_currency' => $currencies->count() > 1,
            'invoiced' => round((float) $use->sum('total'), 2),
            'collected' => round((float) $use->sum('amount_paid'), 2),
            'owed' => round($owed, 2),
            'overdue' => round($overdue, 2),
            'overdue_count' => $overdueCount,
            'due_soon_count' => $dueSoon,
            'by_status' => $use->groupBy('status')->map->count()->all(),
        ];
    }

    /**
     * The marketer's page: his campaigns, what they bought, and how the platforms compare.
     *
     * @param  list<string>  $projectIds
     * @return array<string, mixed>
     */
    /**
     * DASH-MANAGER-PERFORMANCE-001 / DASH-PERF-SPLIT-001 — the performance of EVERY campaign the member can reach, the way
     * the marketer's page reads his own: the leading campaigns, the platform comparison, the spend share by platform and
     * the window's headline against the window before it. The same reader, so the same money rules (no spend, cost or
     * ROAS without the money key). Held for two minutes per member, window and day: the page refetches every two.
     *
     * @return array<string, mixed>
     */
    /**
     * HOME-SCOPE-ISOLATION-001 — Owner 2026-11-20: «يجب أن يكون هناك عزل 100%».
     *
     * The client and the project chosen at the top narrow every figure on Home, the deferred performance panels and the
     * watch board included. Those panels read the member's whole reach: with «Experts Live Saudi 2026» chosen, the page
     * printed $23.5K of spend, 1.83K orders and other clients' best campaigns. One narrowing, applied by all three reads.
     * A client or project outside the member's reach is ignored — the page stays on what they may see, never wider — and a
     * project outside the chosen client is ignored too.
     *
     * @param  array{clients: array<int|string, string>, projects: array<int|string, array{name: string, client_id: string|null}>, restricted: bool}  $scope
     * @return array{clients: array<int|string, string>, projects: array<int|string, array{name: string, client_id: string|null}>, restricted: bool}
     */
    private function narrow(array $scope, ?string $client, ?string $project): array
    {
        if ($client !== null && array_key_exists($client, $scope['clients'])) {
            $scope['clients'] = [$client => $scope['clients'][$client]];
            $scope['projects'] = array_filter($scope['projects'], static fn (array $p): bool => $p['client_id'] === $client);
        }
        if ($project !== null && array_key_exists($project, $scope['projects'])) {
            $scope['projects'] = [$project => $scope['projects'][$project]];
        }

        return $scope;
    }

    public function performanceFor(User $user, int $days = self::DEFAULT_DAYS, ?string $client = null, ?string $project = null): array
    {
        $days = in_array($days, self::WINDOWS, true) ? $days : self::DEFAULT_DAYS;
        $today = PeriodResolver::today();
        [$from, $to, $days] = $this->window($days, $today);
        $tenant = (string) app(TenantContext::class)->tenantId();
        $key = 'role-dash-perf|'.$tenant.'|'.$user->getKey().'|'.$from->toDateString().'~'.$to->toDateString().'|'.($client ?? '*').'|'.($project ?? '*').'|'.$today->toDateString();

        return Cache::remember($key, 120, function () use ($user, $days, $today, $from, $to, $client, $project): array {
            $scope = $this->narrow($this->scope($user), $client, $project);
            $projectIds = array_keys($scope['projects']);
            $money = $user->hasPermission('budget.view') || $user->hasPermission('billing.view');
            $agg = $projectIds === [] ? null : app(MetricsAggregator::class)->forProjects($projectIds);

            return ['window' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'days' => $days, 'today' => $today->toDateString()],
                'metrics_currency' => $agg === null ? null : $agg->currencyBasis($from, $to)['currency']]
                + array_intersect_key(
                    $this->marketer($user, $agg, $projectIds, $from, $to, $today, $money, false),
                    array_flip(['campaign_rows', 'families', 'rank_family', 'best', 'worst', 'platforms', 'performance']),
                );
        });
    }

    /**
     * WATCH-BOARD-001 — «لوحة المتابعة»: one board to follow a client without opening each platform.
     *
     * Over the member's own reach (`scope()`), narrowed to one client (or one client-less project) when asked:
     *  - the window's headline against the window before it, and the daily trend;
     *  - the leading and the weakest campaigns of every platform together, ranked inside one objective;
     *  - the platform comparison and spend share;
     *  - the leading and the weakest content (the report's own ranker, `ReportAds`).
     * A unit outside the member's reach is ignored (the board reads all of his reach). Held two minutes.
     *
     * @return array<string, mixed>
     */
    public function watchFor(User $user, int $days = self::DEFAULT_DAYS, ?string $unit = null, ?string $project = null): array
    {
        $days = in_array($days, self::WINDOWS, true) ? $days : self::DEFAULT_DAYS;
        $today = PeriodResolver::today();
        [$from, $to, $days] = $this->window($days, $today);
        $tenant = (string) app(TenantContext::class)->tenantId();
        $key = 'role-dash-watch|by-project|'.$tenant.'|'.$user->getKey().'|'.$from->toDateString().'~'.$to->toDateString().'|'.($unit ?? '*').'|'.($project ?? '*').'|'.$today->toDateString();

        return Cache::remember($key, 120, function () use ($user, $days, $unit, $project, $today, $from, $to): array {
            $scope = $this->scope($user);
            // PROJECT-IS-THE-UNIT-001 — every project is offered by its own name; its client rides along as the second name.
            $units = [];
            foreach ($scope['projects'] as $pid => $p) {
                $units[] = [
                    'id' => (string) $pid,
                    'kind' => 'project',
                    'name' => $p['name'],
                    'client' => $this->clientNameOf($scope, (string) $pid),
                    'client_id' => $p['client_id'],
                    'projects' => 1,
                ];
            }
            usort($units, static fn (array $a, array $b): int => strcmp((string) $a['name'], (string) $b['name']));

            // `unit` is a project, or a client (the top bar's stored choice, an older link): a client reads all of its projects.
            $projectIds = [];
            foreach ($scope['projects'] as $pid => $p) {
                if ($unit !== null && ((string) $pid === $unit || $p['client_id'] === $unit)) {
                    $projectIds[] = (string) $pid;
                }
            }
            $chosen = $projectIds === [] ? null : $unit;
            if ($chosen === null) {
                $projectIds = array_map('strval', array_keys($scope['projects']));
            }

            // HOME-SCOPE-ISOLATION-001 — the project chosen at the top narrows the board too, inside the chosen unit only.
            if ($project !== null && in_array($project, $projectIds, true)) {
                $projectIds = [$project];
            }
            // The board names the one project it is reading, whichever way it was chosen.
            if (count($projectIds) === 1 && ($chosen !== null || $project !== null)) {
                $chosen = $projectIds[0];
            }

            $money = $user->hasPermission('budget.view') || $user->hasPermission('billing.view');
            $agg = $projectIds === [] ? null : app(MetricsAggregator::class)->forProjects($projectIds);
            $perf = $this->marketer($user, $agg, $projectIds, $from, $to, $today, $money, false, 5);

            return [
                'window' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'days' => $days, 'today' => $today->toDateString()],
                'units' => $units,
                'unit' => $chosen,
                'can_money' => $money,
                'currency' => $agg === null ? null : $agg->currencyBasis($from, $to)['currency'],
                'trend' => $agg === null ? [] : $this->trend($agg, $from, $to, $money),
                'content' => $projectIds === [] ? null : $this->content($projectIds, $from, $to, $money),
                // HOME-CONTENT-REPORT-001 — the ad platforms' funnel over the scope, as the report draws it (cost per stage only with the money key).
                'funnel' => $agg === null ? [] : array_map(static fn (array $st): array => $money ? $st : ['cost_per' => null] + $st, (array) ($agg->funnel($from, $to)['stages'] ?? [])),
            ] + array_intersect_key($perf, array_flip(['campaigns', 'families', 'rank_family', 'best', 'worst', 'platforms', 'performance', 'campaign_rows']));
        });
    }

    /**
     * The window day by day: spend (with the money key), impressions, clicks and conversions as the platforms reported them.
     *
     * @return list<array<string, mixed>>
     */
    private function trend(MetricsAggregator $agg, Carbon $from, Carbon $to, bool $money): array
    {
        return array_map(static fn (array $r): array => [
            'date' => (string) $r['date'],
            'spend' => $money ? (float) ($r['spend'] ?? 0) : null,
            'impressions' => (int) ($r['impressions'] ?? 0),
            'clicks' => (int) ($r['clicks'] ?? 0),
            'conversions' => isset($r['conversions']) ? (float) $r['conversions'] : null,
        ], $agg->timeseries($from, $to));
    }

    /**
     * The leading and the weakest content of the scope, by the report's own ranker. Never fatal: a board without its
     * content row is still a board, so a failure here reads as «nothing to show» (`null`), and is logged.
     *
     * @param  list<string>  $projectIds
     * @return array<string, mixed>|null
     */
    /**
     * The best and weakest content over projects, the way the report ranks it. Public for the client portal
     * (CLIENT-CONTENT-001), which reads the same shelves for the client's own projects.
     *
     * @param  list<string>  $projectIds
     * @return array<string, mixed>|null
     */
    public function content(array $projectIds, Carbon $from, Carbon $to, bool $money): ?array
    {
        try {
            $built = app(ReportAds::class)->for('custom', $from, $to, ['project_ids' => $projectIds], 'executive_summary');
        } catch (\Throwable $e) {
            report($e);

            return null;
        }
        $lean = static fn (array $r): array => [
            'id' => isset($r['id']) ? (string) $r['id'] : null,
            'name' => $r['name'] ?? null,
            'provider' => isset($r['provider']) ? AdPlatforms::canonical((string) $r['provider']) : null,
            'preview' => $r['preview'] ?? null,
            'spend' => $money ? ($r['spend'] ?? null) : null,
            'impressions' => $r['impressions'] ?? null,
            'clicks' => $r['clicks'] ?? null,
            'conversions' => $r['conversions'] ?? null,
            'ctr' => $r['ctr'] ?? null,
            'cpa' => $money ? ($r['cpa'] ?? null) : null,
            'roas' => $money ? ($r['roas'] ?? null) : null,
        ];
        // DASH-CONTENT-STRICT-001 — an ad that delivered nothing in the window (no spend, impressions, clicks or results) is
        // not content «as it ran»; a stopped or never-run ad is never listed on Home, ranked or not.
        $ran = static fn (array $r): bool => (float) ($r['spend'] ?? 0) > 0 || (float) ($r['impressions'] ?? 0) > 0
            || (float) ($r['clicks'] ?? 0) > 0 || (float) ($r['conversions'] ?? 0) > 0;
        $pick = static fn (mixed $rows, int $n): array => array_slice(array_values(array_filter(array_filter((array) $rows, 'is_array'), $ran)), 0, $n);
        $best = array_map($lean, $pick($built['ads'] ?? [], 6));
        $bestIds = array_filter(array_column($best, 'id'));

        return [
            'best' => $best,
            'worst' => array_values(array_filter(
                array_map($lean, $pick($built['worst'] ?? [], 4)),
                static fn (array $r): bool => $r['id'] === null || ! in_array($r['id'], $bestIds, true),
            )),
            'basis' => isset($built['basis']) && is_array($built['basis']) ? array_intersect_key($built['basis'], array_flip(['metric', 'label_ar', 'label_en', 'family'])) : null,
            'in_scope' => (int) ($built['creatives_in_scope'] ?? 0),
            // HOME-CONTENT-REPORT-001 — the report's own per-objective shelves (sales by ROAS, traffic by CTR …), lean rows.
            'groups' => array_values(array_map(static fn (array $g): array => [
                'family' => $g['family'] ?? null,
                'label_ar' => $g['label_ar'] ?? null,
                'label_en' => $g['label_en'] ?? null,
                'metric' => $g['metric'] ?? null,
                'metric_label_ar' => $g['metric_label_ar'] ?? null,
                'metric_label_en' => $g['metric_label_en'] ?? null,
                'ranked' => (bool) ($g['ranked'] ?? false),
                'total' => (int) ($g['total'] ?? count((array) ($g['ads'] ?? []))),
                'ads' => array_map($lean, $pick($g['ads'] ?? [], 3)),
            ], array_filter((array) ($built['groups'] ?? []), 'is_array'))),
        ];
    }

    private function marketer(User $user, ?MetricsAggregator $agg, array $projectIds, Carbon $from, Carbon $to, Carbon $today, bool $money, bool $preferMine = true, int $limit = 3): array
    {
        $mineQuery = UnifiedCampaign::query()->whereIn('project_id', $projectIds)
            ->where(fn ($q) => $q->where('owner_id', $user->getKey())->orWhere('created_by', $user->getKey()));
        $mine = $projectIds === [] ? [] : $mineQuery->pluck('id')->map(fn ($id): string => (string) $id)->all();
        // Without any campaign of his own, the page reads the campaigns he can reach and says so.
        $own = $preferMine && $mine !== [];
        $ids = $own ? $mine : ($projectIds === [] ? [] : UnifiedCampaign::query()->whereIn('project_id', $projectIds)->pluck('id')->map(fn ($id): string => (string) $id)->all());

        $out = [
            'mine' => $own,
            'campaigns' => $this->campaignCounts($projectIds, $own ? $user : null, $from, $to),
            'campaign_rows' => [], 'families' => [], 'best' => [], 'worst' => [], 'platforms' => [],
            'performance' => null,
        ];
        if ($agg === null || $ids === []) {
            return $out;
        }

        $scoped = $agg->forCampaigns($ids);
        // DASH-PERIOD-001 — the window of the same length just before, so each campaign carries its previous spend.
        $prevTo = $from->copy()->subDay();
        $prevFrom = $prevTo->copy()->subDays((int) $from->diffInDays($to));
        // DASH-PERIOD-STRICT-001 — Owner 2026-12-08: the board reads ONLY campaigns that delivered inside the chosen period.
        // A campaign dark all period still has a row of zeros for every day, and ranking it beside live ones put stopped,
        // months-old X campaigns under «أفضل الحملات». `last_active_on` is the last day in the window with a positive value.
        $rows = array_values(array_filter(
            $scoped->byCampaign($from, $to, $prevFrom, $prevTo),
            static fn (array $r): bool => ($r['last_active_on'] ?? null) !== null,
        ));
        // The detail page of a campaign is addressed by its project as well.
        $projectOf = UnifiedCampaign::query()->whereIn('id', $ids)->pluck('project_id', 'id')->map(fn ($v): string => (string) $v)->all();

        $out['campaign_rows'] = array_map(static fn (array $r): array => [
            'id' => (string) $r['campaign_id'],
            'project_id' => $projectOf[(string) $r['campaign_id']] ?? null,
            'name' => (string) $r['campaign_name'],
            'status' => $r['status'],
            'family' => (string) ($r['result_family'] ?? 'unknown'),
            'platform' => AdPlatforms::canonical((string) ($r['provider'] ?? '')),
            'spend' => $money && (int) ($r['spend_withheld_rows'] ?? 0) === 0 ? (float) $r['spend'] : null,
            'result' => $r['result'] ?? null,
            'result_label' => $r['result_label'] ?? null,
            'cost_per_result' => $money ? ($r['cost_per_result'] ?? null) : null,
            'cost_label' => $r['cost_per_result_label'] ?? null,
            'roas' => $money ? ($r['roas'] ?? null) : null,
        ], array_slice($rows, 0, 40));

        // Families by spend, each with the campaigns that can be ranked inside it.
        $families = [];
        foreach ($rows as $r) {
            $f = (string) ($r['result_family'] ?? 'unknown');
            if ($f === 'unknown') {
                continue;
            }
            $families[$f]['spend'] = ($families[$f]['spend'] ?? 0.0) + (float) ($r['spend'] ?? 0);
            $families[$f]['rows'][] = $r;
        }
        uasort($families, static fn (array $a, array $b): int => $b['spend'] <=> $a['spend']);

        foreach ($families as $f => $info) {
            $out['families'][] = ['family' => $f, 'campaigns' => count($info['rows']), 'spend' => $money ? round($info['spend'], 2) : null];
        }

        $top = array_key_first($families);
        if ($top !== null && $money) {
            $sales = $top === 'sales';
            // A sales campaign is ranked by its return: one with no return measured is not «the weakest», it is unranked.
            $ranked = array_values(array_filter($families[$top]['rows'], static fn (array $r): bool => ($r['result'] ?? null) !== null && (float) $r['result'] > 0 && ($r['cost_per_result'] ?? null) !== null
                // A campaign with no spend measured has no cost to rank: «التكلفة 0» is not the weakest, it is unranked.
                && (float) $r['cost_per_result'] > 0
                && (! $sales || ($r['roas'] ?? null) !== null)));
            usort($ranked, static fn (array $a, array $b): int => $sales
                ? (float) ($b['roas'] ?? 0) <=> (float) ($a['roas'] ?? 0)
                : (float) $a['cost_per_result'] <=> (float) $b['cost_per_result']);
            $shape = static fn (array $r): array => [
                'id' => (string) $r['campaign_id'], 'project_id' => $projectOf[(string) $r['campaign_id']] ?? null, 'name' => (string) $r['campaign_name'], 'family' => $top,
                'platform' => AdPlatforms::canonical((string) ($r['provider'] ?? '')), 'spend' => (int) ($r['spend_withheld_rows'] ?? 0) === 0 ? (float) $r['spend'] : null,
                'cost_per_result' => $r['cost_per_result'], 'cost_label' => $r['cost_per_result_label'] ?? null,
                'result' => $r['result'], 'result_label' => $r['result_label'] ?? null, 'roas' => $sales ? ($r['roas'] ?? null) : null,
            ];
            if (count($ranked) >= 2) {
                // WATCH-BOARD-001 — never the same campaign on both lists: each takes at most half of what was ranked.
                $take = min($limit, intdiv(count($ranked) + 1, 2));
                $out['best'] = array_map($shape, array_slice($ranked, 0, $take));
                $out['worst'] = array_map($shape, array_slice(array_reverse($ranked), 0, min($take, count($ranked) - $take)));
            }
            $out['rank_family'] = $top;
            $out['platforms'] = $this->platformRows($scoped, $families[$top]['rows'], $top, $from, $to);
        }

        $out['performance'] = $this->performance($rows, $families, $top, $money, $prevFrom, $prevTo);

        return $out;
    }

    /**
     * DASH-PERIOD-001 — the window's headline over EVERY row (the table shows 40): spend against the window before it,
     * and the results and cost per result of the objective that carries the most spend. A campaign whose spend is
     * withheld is left out of both spends and counted, so a partial total says so instead of reading as the whole.
     *
     * @param  list<array<string, mixed>>  $rows
     * @param  array<string, array{spend: float, rows: list<array<string, mixed>>}>  $families
     * @return array<string, mixed>
     */
    private function performance(array $rows, array $families, ?string $top, bool $money, Carbon $prevFrom, Carbon $prevTo): array
    {
        $known = array_values(array_filter($rows, static fn (array $r): bool => (int) ($r['spend_withheld_rows'] ?? 0) === 0));
        $withPrevious = array_values(array_filter($known, static fn (array $r): bool => ($r['previous_spend'] ?? null) !== null));

        $results = null;
        $cost = null;
        $resultLabel = null;
        $costLabel = null;
        if ($top !== null) {
            $resulted = array_values(array_filter($families[$top]['rows'], static fn (array $r): bool => ($r['result'] ?? null) !== null));
            if ($resulted !== []) {
                $results = (float) array_sum(array_map(static fn (array $r): float => (float) $r['result'], $resulted));
                $resultLabel = $resulted[0]['result_label'] ?? null;
                $costLabel = $resulted[0]['cost_per_result_label'] ?? null;
                $spendOfResulted = array_sum(array_map(static fn (array $r): float => (int) ($r['spend_withheld_rows'] ?? 0) === 0 ? (float) ($r['spend'] ?? 0) : 0.0, $resulted));
                // DASH-COST-PER-THOUSAND-001 — awareness is priced per 1,000 reached (ObjectiveResult `per`), like every campaign row;
                // dividing by the raw reach printed «تكلفة الألف وصول 0 $» for 789 $ over 753K.
                $per = $top === 'awareness' ? 1000.0 : 1.0;
                $cost = $money && $results > 0 ? round($spendOfResulted / $results * $per, 2) : null;
            }
        }

        return [
            'spend' => $money ? round((float) array_sum(array_map(static fn (array $r): float => (float) ($r['spend'] ?? 0), $known)), 2) : null,
            'previous_spend' => $money && $withPrevious !== [] ? round((float) array_sum(array_map(static fn (array $r): float => (float) $r['previous_spend'], $withPrevious)), 2) : null,
            'previous' => ['from' => $prevFrom->toDateString(), 'to' => $prevTo->toDateString()],
            'withheld' => count($rows) - count($known),
            'campaigns' => count($rows),
            'family' => $top,
            'results' => $results,
            'result_label' => $resultLabel,
            'cost_per_result' => $cost,
            'cost_label' => $costLabel,
        ];
    }

    /**
     * Platform comparison for the objective that carries the most spend: spend share, result and cost per result.
     *
     * @param  list<array<string, mixed>>  $familyRows
     * @return list<array<string, mixed>>
     */
    private function platformRows(MetricsAggregator $scoped, array $familyRows, string $family, Carbon $from, Carbon $to): array
    {
        $ids = array_map(static fn (array $r): string => (string) $r['campaign_id'], $familyRows);
        $objective = (string) ($familyRows[0]['objective'] ?? '');
        $inFamily = $scoped->forCampaigns($ids);
        $spendTotal = 0.0;
        $rows = [];
        foreach ($inFamily->byProvider($from, $to) as $p) {
            $key = AdPlatforms::canonical((string) $p['provider']);
            $totals = $inFamily->forProviders([(string) $p['provider']])->totals($from, $to);
            $res = $inFamily->forProviders([(string) $p['provider']])->resultOfTotals($objective === '' ? null : $objective, $totals, $from, $to);
            $withheld = (int) ($p['spend_withheld_rows'] ?? 0) > 0;
            $spend = $withheld ? null : (float) ($p['spend'] ?? 0);
            $spendTotal += $spend ?? 0.0;
            $rows[] = [
                'platform' => $key, 'spend' => $spend, 'result' => $res['result'] ?? null, 'result_label' => $res['result_label'] ?? null,
                'cost_per_result' => $res['cost_per_result'] ?? null, 'cost_label' => $res['cost_per_result_label'] ?? null,
                'roas' => $family === 'sales' ? ($p['roas'] ?? null) : null, 'ctr' => $p['ctr'] ?? null,
            ];
        }
        foreach ($rows as &$r) {
            $r['share'] = $r['spend'] !== null && $spendTotal > 0 ? round($r['spend'] / $spendTotal, 4) : null;
        }
        unset($r);
        usort($rows, static fn (array $a, array $b): int => AdPlatforms::rank($a['platform']) <=> AdPlatforms::rank($b['platform']));

        return $rows;
    }
}
