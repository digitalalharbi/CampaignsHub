<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Integrations\Enums\ConnectorStatus;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Registry\AdvertisingConnectorRegistry;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Integrations\Services\ManualSyncDebounce;
use App\Domains\Metrics\Jobs\HistoricalBackfillJob;
use App\Domains\Metrics\Jobs\SyncAccountMetricsJob;
use App\Domains\Metrics\Models\MetricSyncRun;
use App\Domains\Metrics\Services\HistoricalBackfillPlanner;
use App\Domains\Metrics\Services\SyncRunLog;
use App\Domains\Tenancy\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * SYNC-001 — the operator-facing surface of the sync pipeline: what ran, what it produced, what broke,
 * and the ability to trigger a run.
 *
 * This is the evidence that the integrations are more than a UI: an account either has real runs with
 * real windows, counts and errors behind it, or it honestly reports that it has never synced.
 */
final class SyncRunController extends Controller
{
    /** How many runs the log shows. A cap that says so is not a silent one. */
    private const SHOWN = 100;

    public function __construct(
        private readonly AdvertisingConnectorRegistry $registry,
        private readonly AuditLogger $audit,
        private readonly AccountAssignment $assignment,
        private readonly ManualSyncDebounce $debounce,
        private readonly HistoricalBackfillPlanner $planner,
    ) {}

    /** GET projects/{project}/sync-runs — the sync log for this project's accounts. */
    public function index(Request $request): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.view'), 403);

        $filters = $request->validate([
            'provider' => ['nullable', 'string', 'max:32'],
            'status' => ['nullable', 'string', 'max:32'],
        ]);

        /*
         * OPS-LEDGER-001 — the summary describes every run, not the hundred that fitted.
         *
         * `summary` is the per-status count an operator reads to judge whether the pipeline is
         * healthy, and it was taken from this capped collection. A workspace with four hundred runs
         * in the window was told about a hundred, so «12 failed» meant «12 failed among the most
         * recent hundred» — a different and much more comforting claim, and the failures are exactly
         * the rows an aging log pushes out first.
         *
         * The cap stays: an unbounded run log is what it prevents. The counts are taken over the
         * whole filtered set in one grouped query, and the response says what it is not showing.
         */
        $scope = fn () => MetricSyncRun::query()
            ->when($filters['provider'] ?? null, fn ($q, $v) => $q->where('provider', $v))
            ->when($filters['status'] ?? null, fn ($q, $v) => $q->where('status', $v));

        /*
         * Counted on the ELOQUENT builder — `->getQuery()` returns the underlying query builder and
         * leaves every global scope behind, and `MetricSyncRun` carries two: `BelongsToTenant` and
         * `BelongsToProject`. This summary, and the total derived from it, counted runs belonging to
         * other projects and other TENANTS.
         *
         * The same line caused the campaign status counts to report «20 active» for a project
         * holding three, and it is worse on this surface: «14 failed syncs» attributed to a project
         * that had two is a verdict about somebody else's pipeline, on the page an operator consults
         * to decide whether to trust their own figures.
         */
        $summary = $scope()->reorder()
            ->select('status')
            ->selectRaw('count(*) as c')
            ->groupBy('status')
            ->pluck('c', 'status')
            ->map(static fn (mixed $c): int => (int) $c);

        $total = (int) $summary->sum();

        $runs = $scope()
            ->orderByDesc('started_at')
            ->orderByDesc('created_at')
            ->limit(self::SHOWN)
            ->get();

        $accounts = ExternalAccount::withoutGlobalScopes()
            ->whereIn('id', $runs->pluck('external_account_id')->filter()->unique())
            ->get(['id', 'name', 'external_id'])
            ->keyBy('id');

        return ApiResponse::success([
            // §8 — the same answer every thirty minutes is said once, with a count. Nothing is
            // hidden: any change at all starts a new row, which is the moment worth noticing.
            'runs' => SyncRunLog::collapse($runs->map(fn (MetricSyncRun $r) => $r->logRow(
                $accounts->get($r->external_account_id)?->name,
                $accounts->get($r->external_account_id)?->external_id,
            ))->all()),
            'summary' => $summary,
            /* What exists, and what this response is not showing — never left to be inferred. */
            'runs_total' => $total,
            'runs_withheld' => max(0, $total - $runs->count()),
        ], 'Sync runs.');
    }

    /**
     * POST projects/{project}/sync-runs — trigger a sync for one account.
     *
     * A connector without credentials is still accepted and still recorded, because "we never tried"
     * is information an operator needs. What it will NOT do is report success.
     */
    public function store(Request $request): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.connect'), 403);

        $data = $request->validate([
            'external_account_id' => ['required', 'uuid'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
        ]);

        $account = ExternalAccount::withoutGlobalScopes()
            ->where('id', $data['external_account_id'])
            ->where('tenant_id', app(TenantContext::class)->tenantId())
            ->firstOrFail();

        /*
         * OWNERSHIP-004 — the account must be ASSIGNED to a project, and that is the only test.
         *
         * This used to ask whether any `external_campaigns` row existed for the account, which is a
         * different question with a worse answer. An account that had just been linked and whose
         * structure sync had not landed yet — the exact state a first sync exists to resolve — was
         * refused with «that ad account does not feed this project», so the one button that could
         * have fixed an empty project was the one button it would not let you press. And a campaign
         * row is not an ownership record: it is a consequence of one, which is precisely the kind of
         * stand-in the ownership rule exists to forbid.
         */
        // ACCOUNT-SCOPE-ISOLATION-001 — assigned to THIS project, not merely to some project.
        abort_if(
            ! $this->assignment->isActivelyAssignedTo($account, (string) $request->route('project')),
            404,
            'That ad account is not selected for this project.',
        );

        $to = isset($data['to']) ? Carbon::parse($data['to']) : Carbon::now();
        $from = isset($data['from']) ? Carbon::parse($data['from']) : $to->copy()->subDays(6);

        /*
         * INTEGRATIONS-CENTRE-001 §4 — the same two-minute window the per-binding button has.
         *
         * The job is unique per (account, window), so a second press used to be dropped at dispatch
         * while this route still answered «Sync queued» — a press that did nothing, reported as done.
         */
        $held = $this->debounce->claim('account', (string) $account->id);

        if ($held !== null) {
            $retryAfter = $this->debounce->retryAfter($held);

            return ApiResponse::error(
                "A sync for this account was already requested at {$held->toIso8601String()}. It can be requested again in {$retryAfter} seconds.",
                ['last_requested_at' => $held->toIso8601String(), 'retry_after_seconds' => $retryAfter],
                status: 429,
            )->header('Retry-After', (string) $retryAfter);
        }

        // HISTORY-YEAR-001 — a long window is read in pieces on the history queue, never on the one every client's sync waits in.
        $history = SyncAccountMetricsJob::isHistory($from, $to)
            ? $this->planner->request($account, (string) $request->route('project'), $from, $to, (int) $request->user()->getKey())
            : null;
        if ($history !== null) {
            if ($history['dispatch']) {
                HistoricalBackfillJob::dispatch((string) $history['backfill']->id);
            }
        } else {
            SyncAccountMetricsJob::dispatch($account->id, $from->toDateString(), $to->toDateString(), [
                'triggered_by' => $request->user()->id,
                'manual' => true,
            ]);
        }

        $this->audit->log('metrics.sync_requested', 'external_account', (string) $account->id, after: [
            'window' => [$from->toDateString(), $to->toDateString()],
        ]);

        $connector = $this->registry->get($account->provider);

        return ApiResponse::success([
            'queued' => true,
            'provider' => $account->provider,
            'window' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            // Null for an ordinary sync; otherwise the backfill reading this window and how many pieces it was cut into.
            'history' => $history === null ? null : ['backfill_id' => (string) $history['backfill']->id, 'windows' => $history['windows']],
            // Told up front, so the UI never promises data a credential-less connector cannot deliver.
            'will_fetch' => $connector !== null && $connector->status() !== ConnectorStatus::AwaitingCredentials,
        ], 'Sync queued.', status: 202);
    }
}
