<?php

declare(strict_types=1);

namespace App\Domains\Funding\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Bootstrap\Support\WorkspaceReadCache;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\ClientWorkspaces\Services\ClientAccess;
use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\AddFundingPayment;
use App\Domains\Funding\Services\FundingAccountGuard;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Funding\Services\FundingExport;
use App\Domains\Funding\Services\FundingFinanceStatement;
use App\Domains\Funding\Services\FundingLedgerActions;
use App\Domains\Funding\Services\FundingMonth;
use App\Domains\Funding\Services\FundingPdf;
use App\Domains\Funding\Services\FundingPeriodReader;
use App\Domains\Funding\Services\FundingReach;
use App\Domains\Funding\Services\FundingSpendRefresher;
use App\Domains\Funding\Services\FundingStatement;
use App\Domains\Funding\Services\FundingWhere;
use App\Domains\Funding\Support\FundingDisclaimer;
use App\Domains\Funding\Support\FundingMoney;
use App\Domains\Metrics\Services\DeliveryState;
use App\Domains\Projects\Lifecycle\LiveProjects;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ApiResponse;
use App\Support\PeriodLabel;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;

/**
 * FIN-LOOP-001 — the approved budget of each project: read by finance, project managers and the
 * campaigns team; added to and renewed by finance only (`funding.manage`).
 *
 * Reach is the agency's own: a member confined to some clients (or some of a client's projects) reads
 * and writes those only, and a project outside the reach answers 404 so its existence is not confirmed.
 */
final class FundingController extends Controller
{
    public function __construct(
        private readonly ClientAccess $access,
        private readonly FundingBalance $balance,
        private readonly FundingSpendRefresher $refresher,
        private readonly FundingReach $reach,
        private readonly FundingMonth $months,
        private readonly FundingLedgerActions $ledger,
        private readonly FundingPeriodReader $periods,
    ) {}

    /** GET funding/disclaimer — the one financial disclaimer, in both languages, for every money surface of the web app. */
    public function disclaimer(): JsonResponse
    {
        return ApiResponse::success($this->disclaimerText(), 'Disclaimer.');
    }

    /**
     * The disclaimer in both languages. PERF-BOOTSTRAP-001 — filed per tenant in {@see WorkspaceReadCache}; the two language files'
     * modification times are in the key, so a deploy that rewords it is read at once, not after the TTL.
     *
     * @return array{ar: string, en: string}
     */
    public function disclaimerText(): array
    {
        $tenantId = app(TenantContext::class)->tenantId();
        $version = (int) @filemtime(lang_path('ar/funding.php')).'-'.(int) @filemtime(lang_path('en/funding.php'));

        return WorkspaceReadCache::remember(
            WorkspaceReadCache::DISCLAIMER,
            (string) $tenantId,
            static fn (): array => FundingDisclaimer::both(),
            variant: $version,
        );
    }

    /** GET funding — every funded project the reader reaches, with its live figures, needing a decision first. */
    public function index(Request $request): JsonResponse
    {
        $user = $this->reader($request);
        $deleted = $request->boolean('deleted');
        [$fundings, $names] = $this->reachable($user, $deleted);
        // CLIENT-SCOPE-001 — the client chosen at the top of the agency portal narrows the board AND its totals to that client.
        // Only ever narrows what `reachable` already allows: an id outside the person's reach returns nothing.
        $client = $request->query('client');
        if (is_string($client) && $client !== '') {
            $fundings = $fundings->filter(static fn (ProjectFunding $f): bool => (string) $f->client_workspace_id === $client)->values();
        }

        $live = $this->delivering($fundings->pluck('project_id')->filter()->unique()->values()->all());
        // BUDGET-MONTH-STATEMENT-001 — the month the board is read for (YYYY-MM, default this month, Riyadh). Each row carries that
        // month's figures: carried in, added, spent, left at its end — one definition (`FundingMonth::figures`) for the board,
        // the drawer and the export.
        $month = $this->monthParam($request);

        $rows = $fundings
            ->map(function (ProjectFunding $f) use ($names, $live, $month): array {
                $b = $this->balance->of($f);
                $m = $this->lens($f, $month, $b);

                return [
                    '_new' => $f->created_at !== null && $m['from'] !== null && $f->created_at->copy()->timezone('Asia/Riyadh')->toDateString() >= (string) $m['from'],
                    'project_name' => $f->project?->name,
                    'client_name' => $names[$f->client_workspace_id] ?? null,
                    // BUDGET-LIVE-001 / BUDGET-STRICT-SPEND-001 — running is the one rule (spend in 7 days on fresh data). It no
                    // longer needs money left: a budget past zero whose campaigns still spend must read «شغّالة», not «واقفة».
                    'delivering' => ($live[(string) $f->project_id] ?? []) !== [] && in_array(true, $live[(string) $f->project_id], true),
                    'delivering_platforms' => $live[(string) $f->project_id] ?? [],
                    'month' => [
                        'month' => $month, 'from' => $m['from'], 'to' => $m['to'],
                        'carried' => $m['remaining_start'], 'added' => $m['added'], 'spent' => $m['spent'],
                        'budget' => $m['remaining_start'] === null ? null : round((float) $m['remaining_start'] + (float) $m['added'], 2),
                        'remaining_end' => $m['remaining_end'], 'by_platform' => $m['by_platform'],
                        'fixed' => (bool) ($m['fixed'] ?? false), 'settles_on' => $m['settles_on'] ?? null,
                    ],
                ] + $b;
            })
            // EMPTY-HIDDEN-001 — Owner 2026-12-01: a budget with nothing in the chosen period (nothing carried in, nothing added,
            // nothing spent) is not listed; it comes back the month it has a figure. The archive view lists everything.
            // A budget created inside the period stays listed even before its first amount or riyal (a credit budget has no amount).
            ->reject(fn (array $r): bool => ! $deleted && ! $r['_new'] && self::emptyLens($r['month']['carried'] ?? null, (float) ($r['month']['added'] ?? 0), (float) ($r['month']['spent'] ?? 0)))
            ->map(static function (array $r): array {
                unset($r['_new']);

                return $r;
            })
            // ORDER-DESC-001 — Owner 2026-12-02: what needs a decision first; inside it the running ones above the stopped ones, the
            // most spent this month first, then the least remaining.
            ->sortBy(fn (array $r): array => [self::NEED[$r['status']] ?? 9, $r['delivering'] ? 0 : 1, -(float) ($r['month']['spent'] ?? 0), $r['remaining'] ?? PHP_FLOAT_MAX])
            ->values();

        // The four tiles: totals of the prepaid budgets (only they have a remaining), and what needs a decision.
        // BUDGET-MODES-001 — only direct budgets are prepaid balances; a credit budget has no remaining, so it is in none of these sums.
        $prepaid = $rows->where('payment_method', 'prepaid')->where('payment_mode', 'direct');
        $credit = $rows->where('payment_method', 'prepaid')->where('payment_mode', 'credit');

        return ApiResponse::success($rows->all(), 'Budgets.', [
            'totals' => [
                'approved' => round((float) $prepaid->sum('approved'), 2),
                'spent' => round((float) $prepaid->sum('spent'), 2),
                'remaining' => round((float) $prepaid->sum('remaining'), 2),
                'needs_attention' => $rows->filter(static fn (array $r): bool => in_array($r['status'], ['over', 'margin', 'low', 'incomplete', 'credit_over', 'credit_near'], true) || $r['plan_alerts'] > 0)->count(),
                'over_running' => $rows->where('over_running', true)->count(),
                // The month lens: what the chosen month carried in, added, spent and left (prepaid balances only).
                'month' => $month,
                'month_carried' => round((float) $prepaid->sum(static fn (array $r): float => (float) ($r['month']['carried'] ?? 0)), 2),
                'month_added' => round((float) $prepaid->sum(static fn (array $r): float => (float) ($r['month']['added'] ?? 0)), 2),
                'month_spent' => round((float) $prepaid->sum(static fn (array $r): float => (float) ($r['month']['spent'] ?? 0)), 2),
                'month_remaining_end' => round((float) $prepaid->sum(static fn (array $r): float => (float) ($r['month']['remaining_end'] ?? 0)), 2),
                'credit_count' => $credit->count(),
                'credit_spent' => round((float) $credit->sum('spent'), 2),
                'credit_to_invoice' => round((float) $credit->sum('to_invoice'), 2),
                'currency' => 'SAR',
            ],
            'can_manage' => $user->hasPermission('funding.manage'),
            'deleted_count' => $deleted ? $rows->count() : $this->reachable($user, true)[0]->count(),
        ]);
    }

    /**
     * BUDGET-LIVE-001 — a budget with money left can sit under campaigns that stopped. Running or stopped is the one rule
     * ({@see DeliveryState}, DELIVERY-RULE-7D-001): spend in the last 7 days on data refreshed in that window. It used to be
     * a second copy of the rule here; one rule cannot disagree with itself between the budgets page and the dashboard.
     *
     * @param  list<string>  $projectIds
     * @return array<string, array<string, bool>> project id → provider → running
     */
    private function delivering(array $projectIds): array
    {
        return app(DeliveryState::class)->byProject(array_values(array_map('strval', $projectIds)));
    }

    /**
     * GET funding/projects/{project} — one project's figures and every amount added, newest first.
     *
     * BUDGET-PERIOD-CARD-001 — `?month=YYYY-MM` (or `all`, the cumulative total) adds `period`: the card's figures for that period
     * alone, read from one date range (see {@see FundingPeriodReader}). The whole-life keys stay as they were: the status, the
     * limits, the plan and the renewal are decisions about the budget itself, not about a month of it.
     */
    public function show(Request $request, string $funded): JsonResponse
    {
        $user = $this->reader($request);
        $funding = $this->funding($user, $funded);
        $this->refresher->refresh($funding);

        $latest = $this->ledger->latestUndoable((string) $funding->project_id)?->id;
        $balance = $this->balance->of($funding);
        $period = $request->query('month');
        abort_if($period !== null && ! FundingPeriodReader::valid($period), 422, 'month must be YYYY-MM or all.');

        // BUDGET-DRAWER-CLIENT-NAME-001 — the card names the client as well as the project (it came back with no client name, so «العميل:» read empty).
        $clientName = ClientWorkspace::query()->whereKey($funding->client_workspace_id)->value('name');

        return ApiResponse::success(['project_name' => $funding->project?->name, 'client_name' => $clientName] + $balance + [
            'history' => $this->periods->history($funding, null, null, $latest),
            'undo_entry_id' => $latest,
            'series' => $this->balance->series($funding),
            'months' => $this->months->months($funding),
            'invoice_months' => $funding->openEnded() ? $this->months->invoiceMonths($funding) : [],
            'period' => $period === null ? null : $this->periods->read($funding, (string) $period, $balance, $latest),
        ], 'Budget.');
    }

    /**
     * GET funding/options — FINANCE-FULL-REACH-001: every client and project the «add a budget» step may name, for whoever may add budgets.
     * The step used to read the Clients and Projects pages' lists, which answer to a member's named clients and project reach, so a
     * finance member saw nothing there, or never saw a client added after their list was saved. The project is the unit of work:
     * a row is the project, and carries its client only to say whose it is.
     */
    public function options(Request $request): JsonResponse
    {
        $this->manager($request);
        $clients = ClientWorkspace::query()->whereNull('archived_at')->orderBy('name')->get(['id', 'name']);
        $projects = Project::query()->listed()
            ->whereIn('client_workspace_id', $clients->pluck('id')->all())
            ->orderBy('name')->get(['id', 'name', 'client_workspace_id']);
        // A project whose money this member's membership withholds is not offered (and so not named) — the same rule the add step enforces.
        $visible = array_flip($this->reach->moneyVisible($request->user(), $projects->pluck('id')->map(static fn ($id): string => (string) $id)->all()));
        $projects = $projects->filter(static fn ($p): bool => isset($visible[(string) $p->id]));

        return ApiResponse::success([
            'clients' => $clients->map(static fn (ClientWorkspace $c): array => ['id' => (string) $c->id, 'name' => (string) $c->name])->values()->all(),
            'projects' => $projects->map(static fn ($p): array => [
                'id' => (string) $p->id, 'name' => (string) $p->name, 'client_workspace_id' => (string) $p->client_workspace_id,
            ])->values()->all(),
        ], 'Budget options.');
    }

    /** POST funding/payments — add a budget or renew one, in one step. */
    public function store(Request $request, AddFundingPayment $add): JsonResponse
    {
        $user = $request->user();
        abort_unless($user instanceof User && $user->hasPermission('funding.manage'), 403);

        $data = $request->validate([
            'client_workspace_id' => ['nullable', 'uuid', 'required_without:client_name'],
            'client_name' => ['nullable', 'string', 'max:160', 'required_without:client_workspace_id'],
            'project_id' => ['nullable', 'uuid', 'required_without:project_name'],
            'project_name' => ['nullable', 'string', 'max:160', 'required_without:project_id'],
            // BUDGET-MODES-001 — a credit budget may have no amount (no ceiling); a direct one needs it (the service says so).
            'amount' => ['nullable', 'numeric', 'gte:0', 'max:1000000000', 'required_unless:payment_mode,credit,performance'],
            'payment_mode' => ['nullable', Rule::in(ProjectFunding::MODES)],
            'platform_plan' => ['nullable', 'array', 'max:12'],
            'platform_plan.*' => ['array'],
            'platform_plan.*.provider' => ['required', 'string', 'max:32'],
            'platform_plan.*.amount' => ['nullable', 'numeric'],
            'platform_plan.*.percent' => ['nullable', 'numeric'],
            'currency' => ['nullable', 'string', 'size:3', 'alpha'],
            // BUDGET-NEXT-MONTH-001 — next month's money may be recorded on its own first day (an amount added to an existing
            // budget only; the service refuses a future first amount, so the counted start never skips ahead).
            'paid_on' => ['required', 'date', 'after_or_equal:'.now('Asia/Riyadh')->subYears(3)->toDateString(), 'before_or_equal:'.now('Asia/Riyadh')->addMonthNoOverflow()->startOfMonth()->toDateString()],
            // BUDGET-MODES-001 — a period may start in the future («next month»): spend before it is simply not counted.
            'period_start' => ['nullable', 'date_format:Y-m-d'],
            'period_end' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:period_start'],
            // BUDGET-CARRY-001 — a renewal that carries the remaining into the new month moves the period's end to this day.
            'extend_to' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:'.now('Asia/Riyadh')->addMonths(2)->endOfMonth()->toDateString()],
            'reference' => ['nullable', 'string', 'max:120'],
            'note' => ['nullable', 'string', 'max:500'],
            'idempotency_key' => ['required', 'string', 'max:80'],
        ]);

        ['payment' => $payment, 'created' => $created] = $add($user, $data);
        $funding = ProjectFunding::query()->where('project_id', $payment->project_id)->firstOrFail();

        return ApiResponse::success(
            ['payment_id' => $payment->id, 'created' => $created] + $this->balance->of($funding),
            $created ? 'Budget added.' : 'Already added.',
            status: $created ? 201 : 200,
        );
    }

    /** PATCH funding/projects/{project} — how the project pays, from which day spend counts, the alert line. */
    public function update(Request $request, string $funded, AuditLogger $audit): JsonResponse
    {
        $user = $request->user();
        abort_unless($user instanceof User && $user->hasPermission('funding.manage'), 403);
        $funding = $this->funding($user, $funded);

        $data = $request->validate([
            'payment_method' => ['sometimes', Rule::in(ProjectFunding::METHODS)],
            'starts_on' => ['sometimes', 'nullable', 'date', 'before_or_equal:'.now('Asia/Riyadh')->toDateString()],
            'ends_on' => ['sometimes', 'nullable', 'date', 'after_or_equal:starts_on'],
            'alert_floor' => ['sometimes', 'numeric', 'min:0', 'max:1000000000'],
            // BUDGET-TOLERANCE-001 — how far under zero before «تجاوزت الميزانية» (SAR).
            'tolerance' => ['sometimes', 'numeric', 'min:0', 'max:10000'],
        ]);

        // Switching to a prepaid budget makes the project's accounts exclusive to it.
        if (($data['payment_method'] ?? null) === 'prepaid' && $funding->payment_method !== 'prepaid') {
            $guard = app(FundingAccountGuard::class);
            $taken = $guard->conflict($funding->project_id, $guard->accountsOf($funding->project_id));
            if ($taken !== null) {
                throw ValidationException::withMessages(['payment_method' => [__('funding.account_taken', ['project' => $taken['project']])]]);
            }
        }

        $before = $funding->only(array_keys($data));
        $funding->update($data);
        $audit->log(action: 'funding.settings.updated', entityType: ProjectFunding::class, entityId: (string) $funding->id,
            before: $this->plain($before), after: $this->plain($funding->only(array_keys($data))));
        $this->refresher->refresh($funding);

        return ApiResponse::success($this->balance->of($funding), 'Budget updated.');
    }

    /** POST funding/projects/{funded}/adjust — edit the amount (new total, SAR), the period or the note, as an entry. */
    public function adjust(Request $request, string $funded): JsonResponse
    {
        $user = $this->manager($request);
        $funding = $this->funding($user, $funded);

        $data = $request->validate([
            'amount' => ['sometimes', 'numeric', 'gte:0', 'max:1000000000'],
            'payment_mode' => ['sometimes', Rule::in(ProjectFunding::MODES)],
            'platform_plan' => ['sometimes', 'nullable', 'array', 'max:12'],
            'platform_plan.*' => ['array'],
            'platform_plan.*.provider' => ['required', 'string', 'max:32'],
            'platform_plan.*.amount' => ['nullable', 'numeric'],
            'platform_plan.*.percent' => ['nullable', 'numeric'],
            'period_start' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'period_end' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'note' => ['sometimes', 'nullable', 'string', 'max:300'],
            'idempotency_key' => ['sometimes', 'string', 'max:80'],
        ]);

        $entry = $this->ledger->adjust($user, $funding, $data);

        return ApiResponse::success(['entry_id' => $entry->id] + $this->balance->of($funding->refresh()), 'Budget edited.');
    }

    /** POST funding/projects/{funded}/reallocate — «أعد التوزيع»: re-divide the budget among the platforms, as an undoable entry. */
    public function reallocate(Request $request, string $funded): JsonResponse
    {
        $user = $this->manager($request);
        $funding = $this->funding($user, $funded);
        $data = $request->validate([
            'platform_plan' => ['sometimes', 'nullable', 'array', 'max:12'],
            'platform_plan.*' => ['array'],
            'platform_plan.*.provider' => ['required', 'string', 'max:32'],
            'platform_plan.*.amount' => ['nullable', 'numeric'],
            'platform_plan.*.percent' => ['nullable', 'numeric'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:300'],
            'idempotency_key' => ['sometimes', 'string', 'max:80'],
        ]);

        $entry = $this->ledger->reallocate($user, $funding, $data['platform_plan'] ?? null, $data['reason'] ?? null, $data['idempotency_key'] ?? null);

        return ApiResponse::success(['entry_id' => $entry->id] + $this->balance->of($funding->refresh()), 'Budget reallocated.');
    }

    /** POST funding/projects/{funded}/void — delete: hidden, never removed; a reason is required. */
    public function void(Request $request, string $funded): JsonResponse
    {
        $user = $this->manager($request);
        $funding = $this->funding($user, $funded);
        $data = $request->validate(['reason' => ['required', 'string', 'min:2', 'max:300'], 'idempotency_key' => ['sometimes', 'string', 'max:80']]);

        $entry = $this->ledger->void($user, $funding, $data['reason'], $data['idempotency_key'] ?? null);

        return ApiResponse::success(['entry_id' => $entry->id] + $this->balance->of($funding->refresh()), 'Budget deleted.');
    }

    /** POST funding/projects/{funded}/undo — undo the latest action, as a reversal entry. */
    public function undo(Request $request, string $funded): JsonResponse
    {
        $user = $this->manager($request);
        $funding = $this->funding($user, $funded);
        $data = $request->validate(['entry_id' => ['sometimes', 'nullable', 'uuid']]);

        $entry = $this->ledger->undo($user, $funding, $data['entry_id'] ?? null);

        return ApiResponse::success(['entry_id' => $entry->id] + $this->balance->of($funding->refresh()), 'Undone.');
    }

    /** POST funding/projects/{funded}/opening — «رصيد سابق»: the balance before the first entry here, once, with its reference. */
    public function opening(Request $request, string $funded): JsonResponse
    {
        $user = $this->manager($request);
        $funding = $this->funding($user, $funded);
        $data = $request->validate([
            'amount' => ['required', 'numeric', 'min:-1000000000', 'max:1000000000'],
            'reference' => ['required', 'string', 'min:2', 'max:120'],
            'idempotency_key' => ['sometimes', 'string', 'max:80'],
        ]);
        $entry = $this->ledger->opening($user, $funding, (float) $data['amount'], (string) $data['reference'], $data['idempotency_key'] ?? null);

        return ApiResponse::success(['entry_id' => $entry->id] + $this->balance->of($funding->refresh()), 'Previous balance recorded.', status: 201);
    }

    /** POST funding/projects/{funded}/refund — «استرداد للعميل»: money given back out of what is left, with its reference. */
    public function refund(Request $request, string $funded): JsonResponse
    {
        $user = $this->manager($request);
        $funding = $this->funding($user, $funded);
        $data = $request->validate([
            'amount' => ['required', 'numeric', 'gt:0', 'max:1000000000'],
            'reference' => ['required', 'string', 'min:2', 'max:120'],
            'idempotency_key' => ['sometimes', 'string', 'max:80'],
        ]);
        $entry = $this->ledger->refund($user, $funding, (float) $data['amount'], (string) $data['reference'], $data['idempotency_key'] ?? null);

        return ApiResponse::success(['entry_id' => $entry->id] + $this->balance->of($funding->refresh()), 'Refund recorded.', status: 201);
    }

    /**
     * GET funding/attention — BUDGET-FIX-POPUP-001: the budgets that need someone NOW (past the tolerance while the campaigns
     * still spend, or used up inside it while spending), each with where the money goes. Read by the in-app «fix» window on
     * every staff page; the reader's own reach and money rule apply as on the board.
     */
    public function attention(Request $request): JsonResponse
    {
        $user = $this->reader($request);
        [$fundings, $names] = $this->reachable($user, false);
        $out = [];
        foreach ($fundings as $f) {
            if ($f->payment_method !== 'prepaid' || $f->openEnded()) {
                continue;
            }
            $b = $this->balance->of($f);
            if (! ($b['over_running'] || ($b['status'] === 'margin' && $b['running']))) {
                continue;
            }
            $out[] = [
                'project_id' => $f->project_id, 'project_name' => $f->project?->name, 'client_name' => $names[$f->client_workspace_id] ?? null,
                'status' => $b['status'], 'over_running' => $b['over_running'], 'remaining' => $b['remaining'], 'tolerance' => $b['tolerance'],
                'fx_part' => $b['fx_part'], 'spent_yesterday' => $b['spent_yesterday'], 'spent_today' => $b['spent_today'],
                'last_spend_day' => $b['last_spend_day'], 'where' => app(FundingWhere::class)->of((string) $f->project_id),
            ];
        }
        usort($out, static fn (array $a, array $b): int => [(int) ! $a['over_running'], (float) $a['remaining']] <=> [(int) ! $b['over_running'], (float) $b['remaining']]);

        return ApiResponse::success($out, 'Attention.', ['can_manage' => $user->hasPermission('funding.manage')]);
    }

    /**
     * BUDGET-MONTH-STATEMENT-001 — the monthly statement file: one row per budget (carried, added, month budget, spend per platform,
     * total, left at month end, state), a total row, the month's ledger entries and the daily spend — all from the same
     * `FundingMonth` figures and spend rows the board shows.
     *
     * @param  array<string, mixed>  $data
     */
    private function monthlyExport(User $user, array $data, FundingExport $export, AuditLogger $audit): Response
    {
        $month = (string) $data['month'];
        $lang = (string) ($data['lang'] ?? 'ar');
        $ar = $lang !== 'en';
        [$fundings, $names] = $this->reachable($user);
        $fundings = $fundings
            ->when($data['client_id'] ?? null, fn ($c, $id) => $c->where('client_workspace_id', $id))
            ->when($data['project_id'] ?? null, fn ($c, $id) => $c->where('project_id', $id))
            ->values();
        [$from, $to] = $this->lensBounds($month, $fundings->all());

        $rows = [];
        $totals = array_fill(0, 3 + count(FundingExport::MONTH_PLATFORMS) + 2, 0.0);
        // BUDGET-STATE-ONE-001 — the file names a budget's state as the board does: a few riyals past it, inside the budget's
        // tolerance, is «ضمن الهامش», not «تجاوزت الميزانية».
        $state = static fn (array $m, ?float $end, float $tolerance): string => match (true) {
            $end === null => $ar ? 'بالأجل' : 'Credit',
            $end < -$tolerance => $ar ? 'تجاوزت الميزانية' : 'Over budget',
            $end < 0 => $ar ? 'ضمن الهامش' : 'Within margin',
            default => $ar ? 'ضمن الميزانية' : 'On track',
        };
        foreach ($fundings as $f) {
            $m = $this->lens($f, $month);
            if (self::emptyLens($m['remaining_start'], (float) $m['added'], (float) $m['spent'])) {
                continue;
            }
            $byP = collect($m['by_platform'])->mapWithKeys(static fn (array $p): array => [$p['provider'] === 'google' ? 'google_ads' : ($p['provider'] === 'chatgpt_ads' ? 'openai_ads' : $p['provider']) => (float) $p['spent']])->all();
            $carried = $m['remaining_start'] === null ? null : (float) $m['remaining_start'];
            $budget = $carried === null ? null : round($carried + (float) $m['added'], 2);
            $platforms = array_map(static fn (string $k): float => round((float) ($byP[$k] ?? 0), 2), FundingExport::MONTH_PLATFORMS);
            $end = $m['remaining_end'] === null ? null : (float) $m['remaining_end'];
            $line = [$carried, (float) $m['added'], $budget, ...$platforms, (float) $m['spent'], $end];
            foreach ($line as $i => $v) {
                $totals[$i] += (float) ($v ?? 0);
            }
            $rows[] = [(string) ($names[$f->client_workspace_id] ?? ''), (string) ($f->project->name ?? ''), ...$line, $state($m, $end, $this->balance->tolerance($f))
                .((bool) ($m['fixed'] ?? false) ? '' : ($ar ? ' · مبدئي' : ' · provisional'))];
        }
        $rows[] = [$ar ? 'الإجمالي' : 'Total', '', ...array_map(static fn (float $v): float => round($v, 2), $totals), ''];

        $kind = static fn (string $k): string => $ar
            ? (['initial' => 'ميزانية', 'top_up' => 'إضافة', 'adjustment' => 'تصحيح', 'void' => 'أرشفة', 'reversal' => 'تراجع', 'reallocation' => 'إعادة توزيع', 'opening' => 'رصيد سابق', 'refund' => 'استرداد للعميل'][$k] ?? $k)
            : $k;
        $ids = $fundings->pluck('project_id')->all();
        $ledger = FundingPayment::query()->with('author:id,name')->whereIn('project_id', $ids)
            ->whereBetween('paid_on', [$from, $to])->orderBy('paid_on')->orderBy('seq')->get()
            ->map(function (FundingPayment $p) use ($fundings, $names, $kind): array {
                $f = $fundings->firstWhere('project_id', $p->project_id);

                return [$p->paid_on->toDateString(), $names[$p->client_workspace_id] ?? '', $f?->project->name ?? '', $kind((string) $p->kind),
                    (float) $p->amount, $p->currency, (float) $p->amount_sar, $p->reference, $p->reason, $p->author?->name, $p->created_at->setTimezone('Asia/Riyadh')->format('Y-m-d H:i')];
            })->all();

        $accounts = DB::table('external_accounts')->pluck('name', 'id')->all();
        $daily = DB::table('funding_spend_days')->whereIn('project_id', $ids)->whereBetween('spend_date', [$from, $to])
            ->orderBy('spend_date')->get()
            ->map(function (object $d) use ($fundings, $names, $accounts): array {
                $f = $fundings->firstWhere('project_id', $d->project_id);

                return [Carbon::parse((string) $d->spend_date)->toDateString(), $f === null ? '' : ($names[$f->client_workspace_id] ?? ''), $f?->project->name ?? '',
                    (string) $d->provider, (string) ($accounts[$d->external_account_id] ?? ''), (float) $d->original_amount, (string) ($d->original_currency ?? ''),
                    $d->amount_sar === null ? null : round((float) $d->amount_sar, 2)];
            })->all();

        // Each platform account's month in its own currency, to the cent (the figure its ads manager shows), with its SAR value.
        // TWIN-SPEND-ONCE-001 — one line per PLATFORM account: two rows of one account (two connections) are one invoice line.
        $platforms = collect(FundingFinanceStatement::oneLinePerPlatformAccount(DB::table('funding_spend_days')->whereIn('project_id', $ids)->whereBetween('spend_date', [$from, $to])
            ->selectRaw('project_id, provider, external_account_id, original_currency, SUM(original_amount) AS o, SUM(amount_sar) AS s, COUNT(*) FILTER (WHERE amount_sar IS NULL) AS missing, MIN(rate) AS rmin, MAX(rate) AS rmax, MIN(rate_date) AS dmin, MAX(rate_date) AS dmax, MAX(rate_source) AS src')
            ->groupBy('project_id', 'provider', 'external_account_id', 'original_currency')->orderBy('project_id')->orderBy('provider')->get()))
            ->map(function (object $r) use ($fundings, $names, $accounts, $lang): array {
                $f = $fundings->firstWhere('project_id', $r->project_id);

                return [$f === null ? '' : ($names[$f->client_workspace_id] ?? ''), $f?->project->name ?? '', (string) $r->provider,
                    (string) ($accounts[$r->external_account_id] ?? ''), round((float) $r->o, 2), (string) ($r->original_currency ?? ''),
                    (int) $r->missing > 0 ? null : round((float) $r->s, 2),
                    // The rate(s) the SAR figure was made with, and their dates — so a currency difference is stated, not guessed.
                    $r->rmin === null ? '' : ((float) $r->rmin === (float) $r->rmax ? (string) round((float) $r->rmin, 6) : round((float) $r->rmin, 6).' – '.round((float) $r->rmax, 6)),
                    $r->dmin === null ? '' : PeriodLabel::bounds(Carbon::parse((string) $r->dmin)->toDateString(), Carbon::parse((string) $r->dmax)->toDateString(), $lang),
                    (string) ($r->src ?? '')];
            })->all();

        $monthName = $month === self::ALL ? ($ar ? 'الإجمالي التراكمي' : 'Cumulative total') : Carbon::parse($from)->locale($ar ? 'ar' : 'en')->translatedFormat('F Y');
        $lead = [[$ar ? 'البيان المالي الشهري' : 'Monthly statement', $monthName], [$ar ? 'الفترة' : 'Period', PeriodLabel::bounds($from, $to, $lang)],
            [$ar ? 'العملة' : 'Currency', $ar ? 'ريال سعودي' : 'SAR'], [$ar ? 'وقت التصدير' : 'Exported at', now('Asia/Riyadh')->format('Y-m-d H:i')], []];

        $audit->log(action: 'funding.exported', entityType: ProjectFunding::class, entityId: null,
            after: ['format' => $data['format'], 'month' => $month, 'projects' => count($rows) - 1, 'movements' => count($ledger)]);

        if ($data['format'] === 'csv') {
            $csv = $export->csv($ar ? FundingExport::MONTH_HEAD_AR : FundingExport::MONTH_HEAD_EN, $rows);

            return response($csv, 200, [
                'X-Financial-Disclaimer' => FundingDisclaimer::text('en'),
                'Content-Type' => 'text/csv; charset=UTF-8',
                'Content-Disposition' => self::attachment("budgets-statement-{$month}.csv", ($ar ? 'ميزانيات المشاريع - ' : 'Project budgets - ').$monthName.'.csv'),
            ]);
        }

        return response($export->monthly($rows, $ledger, $daily, $lead, $lang, $platforms), 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => self::attachment("budgets-statement-{$month}.xlsx", ($ar ? 'ميزانيات المشاريع - ' : 'Project budgets - ').$monthName.'.xlsx'),
        ]);
    }

    /**
     * FINANCE-STATEMENT-001 — the accountant's statement for one month (this month when none is chosen): spend per client and
     * platform, and each ad account in the currency its platform invoices. PDF, XLSX or CSV; the same figures in each.
     *
     * @param  array<string, mixed>  $data
     */
    private function financeExport(User $user, array $data, FundingExport $export, FundingPdf $pdf, FundingStatement $statement, AuditLogger $audit): Response
    {
        if ($data['format'] === 'pdf' && ! $pdf->available()) {
            return ApiResponse::error('PDF rendering is not enabled on this deployment.', status: 503);
        }
        $month = (string) ($data['month'] ?? now('Asia/Riyadh')->format('Y-m'));
        $lang = (string) ($data['lang'] ?? 'ar');
        $ar = $lang !== 'en';
        [$fundings, $names] = $this->reachable($user);
        $fundings = $fundings
            ->when($data['client_id'] ?? null, fn ($c, $id) => $c->where('client_workspace_id', $id))
            ->when($data['project_id'] ?? null, fn ($c, $id) => $c->where('project_id', $id))
            ->values();
        [$from, $to] = $this->lensBounds($month, $fundings->all());
        $built = app(FundingFinanceStatement::class)->build($fundings, $names, fn (ProjectFunding $f): array => $this->lens($f, $month), $from, $to);

        $period = PeriodLabel::bounds($from, $to, $lang);
        $spenders = $fundings->filter(fn (ProjectFunding $f): bool => in_array((string) ($names[$f->client_workspace_id] ?? ''), array_column($built['clients'], 'name'), true));
        $block = $statement->block($user, $spenders->map(static fn (ProjectFunding $f): array => [
            'client' => (string) ($names[$f->client_workspace_id] ?? ''), 'project' => (string) ($f->project->name ?? ''), 'payment_mode' => null, 'period_start' => null, 'period_end' => null,
        ])->values()->all(), $period, $lang);

        $audit->log(action: 'funding.exported', entityType: ProjectFunding::class, entityId: null,
            after: ['format' => $data['format'], 'audience' => 'finance', 'month' => $month, 'clients' => count($built['clients']), 'accounts' => $built['account_count']]);
        $file = "financial-statement-{$month}";
        // EXPORT-FILE-NAME-001 — «اسم الملف - الفترة»: «البيان المالي - نوفمبر 2026».
        $monthName = $month === self::ALL ? ($ar ? 'الإجمالي التراكمي' : 'Cumulative total') : FundingFinanceStatement::monthName($from, $ar);
        $title = ($ar ? 'البيان المالي - ' : 'Financial statement - ').$monthName;

        if ($data['format'] === 'pdf') {
            return response($pdf->renderFinance($built, now('Asia/Riyadh')->toDateString(), $lang, $block), 200, [
                'Content-Type' => 'application/pdf',
                'Content-Disposition' => self::attachment("{$file}.pdf", $title.'.pdf'),
            ]);
        }
        if ($data['format'] === 'csv') {
            return response($export->financeCsv($built, $lang), 200, [
                'X-Financial-Disclaimer' => FundingDisclaimer::text('en'),
                'Content-Type' => 'text/csv; charset=UTF-8',
                'Content-Disposition' => self::attachment("{$file}.csv", $title.'.csv'),
            ]);
        }
        $lead = [[$ar ? 'البيان المالي الشهري' : 'Monthly financial statement', $monthName], [$ar ? 'الفترة' : 'Period', $period],
            [$ar ? 'العملة' : 'Currency', $ar ? 'ريال سعودي' : 'SAR'], [$ar ? 'الجهة' : 'Organisation', (string) ($block['agency']['name'] ?? '')],
            [$ar ? 'وقت التصدير' : 'Exported at', now('Asia/Riyadh')->format('Y-m-d H:i')], []];

        return response($export->finance($built, $lead, $lang), 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => self::attachment("{$file}.xlsx", $title.'.xlsx'),
        ]);
    }

    /**
     * BUDGET-MONTH-STATEMENT-001 — one budget's figures as the chosen month reads them, in the shape the PDF draws: the month's
     * budget (carried in + added), its spend and each platform's part of it, what was left at its end, and the month as the
     * period. A credit budget keeps its own figures (it has no balance to carry). No month: unchanged.
     *
     * @param  array<string, mixed>  $b
     * @return array<string, mixed>
     */
    private function monthView(array $b, ProjectFunding $f, ?string $month): array
    {
        if ($month === null || $f->openEnded()) {
            return $b;
        }
        $m = $this->lens($f, $month, $b);
        $budget = $m['remaining_start'] === null ? null : round((float) $m['remaining_start'] + (float) $m['added'], 2);
        $usd = $b['usd_rate'] ?? null;
        $platforms = array_map(static fn (array $p): array => $p + ['spent_usd' => $usd ? round((float) $p['spent'] / (float) $usd, 2) : null, 'unconverted_days' => 0, 'unconverted' => []], $m['by_platform']);

        return array_merge($b, [
            'approved' => $budget ?? (float) $b['approved'],
            'spent' => (float) $m['spent'],
            'remaining' => $m['remaining_end'],
            'used_ratio' => ($budget !== null && $budget > 0) ? round((float) $m['spent'] / $budget, 4) : null,
            'by_platform' => $platforms,
            'period_start' => $m['from'],
            'period_end' => $m['to'],
            'last_spend_day' => min((string) ($b['last_spend_day'] ?? $m['to']), (string) $m['to']),
        ]);
    }

    /** EXPORT-FILE-NAME-001 — an ASCII name for old clients and the readable UTF-8 name («البيان المالي - نوفمبر 2026») for the rest. */
    private static function attachment(string $ascii, string $name): string
    {
        $name = str_replace(['/', '\\', '"', ':', '*', '?', '<', '>', '|'], ' ', $name);

        return 'attachment; filename="'.$ascii.'"; filename*=UTF-8\'\''.rawurlencode($name);
    }

    /** EMPTY-HIDDEN-001 — nothing carried in, nothing added and nothing spent in the period: no row anywhere. */
    private static function emptyLens(float|int|string|null $carried, float $added, float $spent): bool
    {
        return abs((float) ($carried ?? 0)) < 0.005 && abs($added) < 0.005 && abs($spent) < 0.005;
    }

    /** BUDGET-ALL-PERIODS-001 — «الإجمالي التراكمي»: a budget approved in September and still running is read whole. */
    public const ALL = 'all';

    /** The month a board or export is read for: `?month=YYYY-MM` or `all`, else this month on the Riyadh calendar. */
    private function monthParam(Request $request): string
    {
        $m = $request->query('month');
        if ($m === self::ALL) {
            return self::ALL;
        }

        return is_string($m) && preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $m) === 1 ? $m : now('Asia/Riyadh')->format('Y-m');
    }

    /**
     * One budget through the chosen lens, in `FundingMonth::figures` shape. A month is that month's figures; «الإجمالي التراكمي» is the
     * budget from its first counted day to today: nothing carried in, every amount added, every riyal spent, what is left now.
     *
     * @param  array<string, mixed>|null  $b  the budget's own reading, when the caller already has it
     * @return array<string, mixed>
     */
    private function lens(ProjectFunding $f, string $month, ?array $b = null): array
    {
        if ($month !== self::ALL) {
            return $this->months->read($f, $month);
        }
        $b ??= $this->balance->of($f);
        $prepaid = $f->payment_method === 'prepaid' && ! $f->openEnded();

        return [
            'month' => self::ALL,
            'from' => $b['period_start'] ?? null,
            'to' => now('Asia/Riyadh')->toDateString(),
            'remaining_start' => $prepaid ? 0.0 : null,
            'added' => (float) $b['approved'],
            'spent' => (float) $b['spent'],
            'remaining_end' => $b['remaining'],
            'by_platform' => array_map(static fn (array $p): array => ['provider' => $p['provider'], 'spent' => (float) $p['spent'], 'own' => $p['own'] ?? []], $b['by_platform']),
            'fixed' => false,
            'settles_on' => null,
        ];
    }

    /**
     * The first and last day a lens covers. «الإجمالي التراكمي» runs from the earliest counted day of the budgets in it to today.
     *
     * @param  list<ProjectFunding>  $fundings
     * @return array{0: string, 1: string}
     */
    private function lensBounds(string $month, array $fundings): array
    {
        if ($month !== self::ALL) {
            return [$month.'-01', Carbon::parse($month.'-01')->endOfMonth()->toDateString()];
        }
        $starts = array_filter(array_map(fn (ProjectFunding $f): ?string => $this->refresher->countsFrom($f)?->toDateString(), $fundings));

        return [$starts === [] ? now('Asia/Riyadh')->toDateString() : min($starts), now('Asia/Riyadh')->toDateString()];
    }

    /** GET funding/projects/{funded}/months/{month} — the fixed summary of a closed month, or the live one of this month. */
    public function month(Request $request, string $funded, string $month): JsonResponse
    {
        $user = $this->reader($request);
        $funding = $this->funding($user, $funded);
        abort_unless(preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month) === 1, 404);

        return ApiResponse::success(['project_name' => $funding->project?->name] + $this->months->read($funding, $month), 'Month.');
    }

    /** GET funding/export — the budgets and every ledger entry, as XLSX (two sheets), CSV (one) or a PDF of the summary. */
    public function export(Request $request, FundingExport $export, FundingPdf $pdf, AuditLogger $audit, FundingStatement $statement): Response
    {
        $user = $this->reader($request);
        $data = $request->validate([
            'format' => ['required', Rule::in(['xlsx', 'csv', 'pdf'])],
            'sheet' => ['nullable', Rule::in(['summary', 'movements', 'invoice', 'plan'])],
            'client_id' => ['nullable', 'uuid'],
            'project_id' => ['nullable', 'uuid'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'history' => ['nullable', 'boolean'],
            'lang' => ['nullable', Rule::in(['ar', 'en'])],
            // BUDGET-MONTH-STATEMENT-001 — the month the statement is for; with it, XLSX/CSV are the Arabic monthly statement.
            'month' => ['nullable', 'regex:/^(\d{4}-(0[1-9]|1[0-2])|all)$/'],
            // FINANCE-STATEMENT-001 — who the file is for: the accountant (spend per client and platform, invoice matching) or the
            // projects team (budgets, remaining, delivery). Absent: the projects statement, as before.
            'audience' => ['nullable', Rule::in(['finance', 'projects'])],
        ]);

        if (($data['audience'] ?? null) === 'finance') {
            return $this->financeExport($user, $data, $export, $pdf, $statement, $audit);
        }

        if (($data['month'] ?? null) !== null && $data['format'] !== 'pdf') {
            return $this->monthlyExport($user, $data, $export, $audit);
        }
        // BUDGET-MONTH-STATEMENT-001 — Owner 2026-12-01: the PDF follows the chosen month exactly like the board and the workbook:
        // its movements are the month's, and each budget's figures are the month's (below).
        $month = $data['month'] ?? null;
        if ($month === self::ALL) {
            $month = null; // every period: the budgets' own running figures, every movement
        } elseif ($month !== null) {
            $data['from'] = $month.'-01';
            $data['to'] = Carbon::parse($month.'-01')->endOfMonth()->toDateString();
        }

        if ($data['format'] === 'pdf' && ! $pdf->available()) {
            return ApiResponse::error('PDF rendering is not enabled on this deployment.', status: 503);
        }

        [$fundings, $names] = $this->reachable($user);
        $fundings = $fundings
            ->when($data['client_id'] ?? null, fn ($c, $id) => $c->where('client_workspace_id', $id))
            ->when($data['project_id'] ?? null, fn ($c, $id) => $c->where('project_id', $id))
            ->values();

        $fundings = $fundings->reject(function (ProjectFunding $f) use ($month): bool {
            if ($month === null) {
                $b = $this->balance->of($f);

                return self::emptyLens(0, (float) ($b['approved'] ?? 0), (float) ($b['spent'] ?? 0));
            }
            $m = $this->lens($f, $month);

            return self::emptyLens($m['remaining_start'], (float) $m['added'], (float) $m['spent']);
        })->values();

        $figures = $fundings->map(fn (ProjectFunding $f): array => $this->monthView([
            'client' => (string) ($names[$f->client_workspace_id] ?? ''), 'project' => (string) ($f->project->name ?? ''),
        ] + $this->balance->of($f) + [
            // BUDGET-MODES-001 — the month-by-month spend a credit budget is invoiced from (empty for the others).
            'invoice_months' => $f->openEnded() ? $this->months->invoiceMonths($f) : [],
        ], $f, $month))->all();

        $num = static fn ($v): string => FundingMoney::plain($v === null ? null : (float) $v);
        $summary = array_map(static fn (array $b): array => [
            $b['client'], $b['project'], $b['payment_method'], $b['approved'], $b['spent'], $b['remaining'], $b['status'],
            $b['days_left'], $b['last_spend_day'], $b['period_start'], $b['period_end'],
            implode('; ', array_map(static fn (array $p): string => $p['provider'].':'.($p['spent_usd'] === null ? FundingMoney::plain($p['spent']).' SAR' : FundingMoney::plain($p['spent_usd'])), $b['by_platform'])),
            $b['payment_mode'], $b['ceiling'], $b['to_invoice'], $b['this_month'],
            implode('; ', array_map(static fn (array $r): string => $r['provider'].': '.($r['planned_usd'] === null ? round((float) $r['percent'], 2).'%' : $num($r['planned_usd'])).' / '.$num($r['spent_usd'] ?? 0), $b['plan'] ?? [])),
        ], $figures);

        $invoice = [];
        $plan = [];
        foreach ($figures as $b) {
            foreach ($b['invoice_months'] as $m) {
                $invoice[] = [$b['client'], $b['project'], $m['month'], $m['from'], $m['to'], $m['closed'] ? 'yes' : 'no', $m['spent'], $m['unconverted_days'],
                    implode('; ', array_map(static fn (array $p): string => $p['provider'].':'.FundingMoney::plain($p['spent']), $m['by_platform']))];
            }
            foreach ($b['plan'] ?? [] as $r) {
                $plan[] = [$b['client'], $b['project'], $r['provider'], $r['percent'], $r['planned_usd'], $r['spent_usd'],
                    $r['share_used'] === null ? null : round($r['share_used'] * 100, 2), $r['flag']];
            }
        }

        $history = [];
        $movementsQuery = FundingPayment::query()->with('author:id,name')
            ->whereIn('project_id', $fundings->pluck('project_id')->all())
            ->when($data['from'] ?? null, fn ($q, $d) => $q->where('paid_on', '>=', $d))
            ->when($data['to'] ?? null, fn ($q, $d) => $q->where('paid_on', '<=', $d))
            ->orderBy('paid_on')->orderBy('seq');
        $movementRows = $movementsQuery->get();
        $movements = $movementRows->map(function (FundingPayment $p) use ($fundings, $names): array {
            $f = $fundings->firstWhere('project_id', $p->project_id);

            return [$p->paid_on->toDateString(), $names[$p->client_workspace_id] ?? '', $f?->project->name ?? '', $p->kind,
                (float) $p->amount, $p->currency, (float) $p->amount_sar, (float) $p->rate, $p->rate_date?->toDateString(),
                $p->reference, $p->note, $p->author?->name, $p->created_at->toIso8601String(), $p->reason];
        })->all();

        $today = now('Asia/Riyadh')->toDateString();
        $period = PeriodLabel::bounds($data['from'] ?? null, $data['to'] ?? $today, (string) ($data['lang'] ?? 'ar'));
        $audit->log(action: 'funding.exported', entityType: ProjectFunding::class, entityId: null,
            after: ['format' => $data['format'], 'sheet' => $data['sheet'] ?? null, 'projects' => count($summary), 'movements' => count($movements),
                'client_id' => $data['client_id'] ?? null, 'project_id' => $data['project_id'] ?? null, 'period' => $period]);

        $lang = (string) ($data['lang'] ?? 'ar');
        $block = $statement->block($user, $figures, $period, $lang);
        // FINANCE-STATEMENT-001 — delivery and «how long it lasts» are today's facts: drawn for this month (or every period) only.
        $block['live'] = $month === null || $month === now('Asia/Riyadh')->format('Y-m');
        $stamp = now('Asia/Riyadh')->format('Y-m-d');
        if ($data['format'] === 'pdf') {
            if ($request->boolean('history')) {
                foreach ($movementRows as $p) {
                    $history[(string) $p->project_id][] = $p;
                }
            }

            return response($pdf->render($figures, $history, $today, $lang, $block), 200, [
                'Content-Type' => 'application/pdf',
                'Content-Disposition' => "attachment; filename=\"budgets-{$stamp}.pdf\"",
            ]);
        }
        if ($data['format'] === 'xlsx') {
            return response($export->xlsx($summary, $movements, $period, $today, $invoice, $plan, $block), 200, [
                'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition' => "attachment; filename=\"budgets-{$stamp}.xlsx\"",
            ]);
        }

        $sheet = $data['sheet'] ?? 'movements';

        $csv = match ($sheet) {
            'summary' => $export->csv(FundingExport::SUMMARY_HEAD, $summary),
            'invoice' => $export->csv(FundingExport::INVOICE_HEAD, $invoice),
            'plan' => $export->csv(FundingExport::PLAN_HEAD, $plan),
            default => $export->csv(FundingExport::MOVEMENTS_HEAD, $movements),
        };

        return response($csv, 200, [
            // BUDGET-DISCLAIMER-001 — a CSV stays machine-readable (no preamble rows to break an import), so the note travels as a header.
            'X-Financial-Disclaimer' => FundingDisclaimer::text('en'),
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => "attachment; filename=\"budgets-{$sheet}-{$stamp}.csv\"",
        ]);
    }

    /**
     * The funded projects this reader reaches, and the names of their clients.
     *
     * @return array{0: Collection<int, ProjectFunding>, 1: Collection<string, string>}
     */
    private function reachable(User $user, bool $deleted = false): array
    {
        // PROJECT-LIFECYCLE-001 — budgets of LIVE projects only (rule 5); the client's own state never hides one (rule 4).
        $clients = ClientWorkspace::query();
        $everything = $this->reach->seesEverything($user);
        if (! $everything) {
            $this->access->restrictQuery($clients, $user);
        }
        $names = $clients->pluck('name', 'id');

        $ceilings = $everything ? [] : $this->access->projectCeilings($user);
        $fundings = ProjectFunding::query()->with('project:id,name,client_workspace_id')
            ->whereIn('client_workspace_id', $names->keys()->all())
            ->whereIn('project_id', LiveProjects::idsQuery())
            ->when($deleted, static fn ($q) => $q->whereNotNull('voided_at'), static fn ($q) => $q->whereNull('voided_at'))->get()
            ->filter(fn (ProjectFunding $f): bool => $this->access->projectAllowed($ceilings, $f->client_workspace_id, $f->project_id)
                && ! $this->reach->moneyWithheld($user, $f->project_id))
            ->values();

        return [$fundings, $names];
    }

    /** Lower sorts first: what needs a decision is at the top. */
    // BUDGET-TOLERANCE-001 — «margin» (used up inside the tolerance) needs the same decision as «over»; it was missing here and
    // sorted after every other budget (1kcoffee, 2026-12-02, at the bottom of the board while spending).
    private const NEED = ['over' => 0, 'credit_over' => 0, 'margin' => 0, 'incomplete' => 1, 'low' => 2, 'credit_near' => 2, 'no_budget' => 3, 'ok' => 4, 'credit' => 4, 'performance' => 4, 'unset' => 5, 'direct' => 6];

    private function reader(Request $request): User
    {
        $user = $request->user();
        abort_unless($user instanceof User && (
            $user->hasPermission('funding.view') || $user->hasPermission('funding.manage') || $user->hasPermission('budget.view')
        ), 403);

        return $user;
    }

    private function manager(Request $request): User
    {
        $user = $request->user();
        abort_unless($user instanceof User && $user->hasPermission('funding.manage'), 403);

        return $user;
    }

    private function funding(User $user, string $projectId): ProjectFunding
    {
        $funding = ProjectFunding::query()->with('project:id,name,client_workspace_id')->where('project_id', $projectId)->first();
        abort_if($funding === null, 404);

        $client = ClientWorkspace::query()->find($funding->client_workspace_id);
        // Reach is widened for whoever may add budgets (FINANCE-FULL-REACH-001); a membership that withholds money is never lifted.
        abort_unless($client !== null && ($this->reach->seesEverything($user) || (
            $this->access->canAccessClient($user, $client)
            && $this->access->projectAllowed($this->access->projectCeilings($user), (string) $client->id, $funding->project_id)
        )) && ! $this->reach->moneyWithheld($user, $funding->project_id), 404);

        return $funding;
    }

    /**
     * @param  array<string, mixed>  $values
     * @return array<string, mixed>
     */
    private function plain(array $values): array
    {
        return array_map(static fn ($v) => $v instanceof \DateTimeInterface ? $v->format('Y-m-d') : $v, $values);
    }
}
