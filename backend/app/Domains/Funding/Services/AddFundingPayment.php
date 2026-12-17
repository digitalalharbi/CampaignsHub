<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Audit\AuditLogger;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\ClientWorkspaces\Services\ClientAccess;
use App\Domains\ClientWorkspaces\Services\NameCollisions;
use App\Domains\ClientWorkspaces\Services\NameKey;
use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Metrics\Fx\FxEngine;
use App\Domains\Projects\Models\Project;
use App\Domains\Subscriptions\Services\SubscriptionService;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * FIN-LOOP-001 — finance adds a budget in ONE step, and the loop starts from it.
 *
 * The client and the project may already exist or not. Either is reused when it does — by id, or by the
 * same name (trimmed, case-insensitive) — and created once when it does not, under an advisory lock so
 * two clicks cannot make two (F04). The amount is then appended to the project's record:
 *
 *  - the same `idempotency_key` twice returns the first row and adds nothing (F06: retry, double click);
 *  - the project's budget row is locked while the amount is added, so two renewals at once are both
 *    counted and neither is lost;
 *  - the remaining before and after are stored with the row, as the evidence of what the renewal did;
 *  - a currency other than SAR needs a dated rate; without one the amount is refused, not guessed.
 */
final class AddFundingPayment
{
    public function __construct(
        private readonly ClientAccess $access,
        private readonly FxEngine $fx,
        private readonly FundingBalance $balance,
        private readonly FundingSpendRefresher $refresher,
        private readonly AuditLogger $audit,
        private readonly TenantContext $tenant,
        private readonly FundingReach $reach,
        private readonly FundingAccountGuard $accounts,
        private readonly FundingNotifier $notifier,
        private readonly FundingPlan $plans,
    ) {}

    /**
     * FIN-WALLET-001 — `$actor` is null for a SYSTEM entry (a confirmed payment of a top-up invoice): no person's reach
     * applies, so the client and the project must be named by id, and the entry records its `source`.
     *
     * @param  array{client_workspace_id?: string|null, client_name?: string|null, project_id?: string|null, project_name?: string|null, amount?: float|int|string|null, payment_mode?: string|null, platform_plan?: array<int, mixed>|null, currency?: string|null, paid_on: string, period_start?: string|null, period_end?: string|null, extend_to?: string|null, reference?: string|null, note?: string|null, idempotency_key: string, source?: array<string, string>|null}  $input
     * @return array{payment: FundingPayment, created: bool}
     */
    public function __invoke(?User $actor, array $input, bool $retried = false): array
    {
        $tenantId = $this->tenant->tenantId();
        $currency = strtoupper((string) ($input['currency'] ?? 'SAR'));
        $paidOn = Carbon::parse($input['paid_on']);
        // BUDGET-MODES-001 — a credit budget may have no amount at all (no ceiling); a direct one is a prepaid balance and needs one.
        $mode = (string) ($input['payment_mode'] ?? 'direct');
        $amount = round((float) ($input['amount'] ?? 0), 2);
        if (! in_array($mode, ProjectFunding::MODES, true) || ($mode === 'direct' && $amount <= 0)) {
            throw ValidationException::withMessages([$mode === 'direct' ? 'amount' : 'payment_mode' => [__('funding.direct_needs_amount')]]);
        }
        // BUDGET-PERFORMANCE-OPEN-001 — an open budget on performance has no amount; one typed in is refused, never kept unread.
        if ($mode === 'performance' && $amount > 0) {
            throw ValidationException::withMessages(['amount' => [__('funding.performance_no_amount')]]);
        }

        if ($actor === null && (empty($input['client_workspace_id']) || empty($input['project_id']))) {
            throw ValidationException::withMessages(['project_id' => [__('validation.exists', ['attribute' => 'project'])]]);
        }

        $rate = $this->fx->rate($currency, 'SAR', $paidOn);
        if ($rate === null) {
            throw ValidationException::withMessages(['currency' => [__('funding.no_rate', ['currency' => $currency])]]);
        }

        try {
            return DB::transaction(function () use ($actor, $input, $tenantId, $currency, $paidOn, $amount, $rate, $mode): array {
                [$client, $newClient] = $this->client($actor, $input, $tenantId);
                [$project, $newProject] = $this->project($actor, $input, $client, $tenantId);
                if ($actor !== null) {
                    // FINANCE-FULL-REACH-001 widens WHICH clients and projects a budget holder reaches; it never lifts a project membership
                    // that withholds money — that stays a refusal for everybody, whatever else they hold.
                    $reaches = $this->reach->seesEverything($actor)
                        || $this->access->projectAllowed($this->access->projectCeilings($actor), (string) $client->id, (string) $project->id);
                    abort_unless($reaches && ! $this->reach->moneyWithheld($actor, (string) $project->id), 404);
                }

                DB::select('select pg_advisory_xact_lock(hashtext(?))', ['funding:'.$project->id]);
                $funding = ProjectFunding::query()->firstOrCreate(
                    ['project_id' => $project->id],
                    ['tenant_id' => $tenantId, 'client_workspace_id' => $client->id, 'payment_method' => 'prepaid', 'created_by' => $actor?->id],
                );

                $existing = FundingPayment::query()->where('project_id', $project->id)
                    ->where('idempotency_key', $input['idempotency_key'])->first();
                if ($existing !== null) {
                    return ['payment' => $existing, 'created' => false];
                }

                // A budget that was deleted starts over: its old entries stay in the ledger, and the new amount is a first one.
                $wasVoid = $funding->voided_at !== null;
                $isFirst = $wasVoid || ! FundingPayment::query()->where('project_id', $project->id)->exists();
                // BUDGET-NEXT-MONTH-001 — only an amount added to a running budget may carry a future date; a first amount
                // dated ahead would push the counted start past real spend.
                if ($isFirst && $paidOn->toDateString() > now('Asia/Riyadh')->toDateString()) {
                    throw ValidationException::withMessages(['paid_on' => [__('funding.first_not_future')]]);
                }

                // One account feeds one budget: a project whose selected accounts already feed another budget
                // cannot START one. A renewal is never blocked — the budget it adds to already exists.
                if ($isFirst) {
                    $taken = $this->accounts->conflict((string) $project->id, $this->accounts->accountsOf((string) $project->id));
                    if ($taken !== null) {
                        throw ValidationException::withMessages(['project_id' => [__('funding.account_taken', ['project' => $taken['project']])]]);
                    }
                }
                $amountSar = round($amount * $rate['rate'], 2);
                $planned = ! empty($input['platform_plan']) && $mode !== 'performance' ? $this->plans->normalise($input['platform_plan'], $amountSar) : null;
                if (! $isFirst && (! empty($input['platform_plan']) || ($input['payment_mode'] ?? $funding->payment_mode) !== $funding->payment_mode)) {
                    // The mode and the plan are set when a budget STARTS; later they are changed by an edit, which is an entry with its own history.
                    throw ValidationException::withMessages(['payment_mode' => [__('funding.mode_via_edit')]]);
                }
                // BUDGET-PERFORMANCE-OPEN-001 — no money is added to an open budget on performance: it has nothing to add to.
                if (! $isFirst && $funding->onPerformance() && $funding->voided_at === null) {
                    throw ValidationException::withMessages(['amount' => [__('funding.performance_no_amount')]]);
                }
                if ($isFirst) {
                    // The period the budget starts with: as stated, else the first day of real spend and open-ended.
                    $funding->forceFill([
                        'starts_on' => $input['period_start'] ?? null, 'ends_on' => $input['period_end'] ?? null,
                        'payment_mode' => $mode, 'platform_plan' => $planned,
                        'voided_at' => null, 'void_reason' => null, 'voided_by' => null,
                    ])->save();
                } else {
                    $this->refresher->refresh($funding);
                }
                $before = $isFirst ? null : $this->balance->of($funding)['remaining'];

                // BUDGET-CARRY-001 — «ترحيل للشهر الجديد»: a renewal may move a CLOSED period's end forward, so what was left
                // carries into the new month and the new month's spend is counted against it. Only forward, only when the
                // budget has an end; the period before and after go in the entry, so undo puts the old end back.
                $periodMeta = [];
                $extendTo = $input['extend_to'] ?? null;
                if (! $isFirst && is_string($extendTo) && $extendTo !== '' && $funding->ends_on !== null
                    && $extendTo > $funding->ends_on->toDateString()) {
                    $periodMeta = [
                        'period_before' => ['start' => $funding->starts_on?->toDateString(), 'end' => $funding->ends_on->toDateString()],
                        'period_after' => ['start' => $funding->starts_on?->toDateString(), 'end' => $extendTo],
                        'carried' => $before,
                    ];
                    $funding->forceFill(['ends_on' => $extendTo])->save();
                }

                $payment = FundingPayment::query()->create([
                    'tenant_id' => $tenantId,
                    'client_workspace_id' => $client->id,
                    'project_id' => $project->id,
                    'kind' => $isFirst ? 'initial' : 'top_up',
                    'amount' => $amount,
                    'currency' => $currency,
                    'amount_sar' => $amountSar,
                    'rate' => $rate['rate'],
                    'rate_date' => $rate['rate_date'],
                    'rate_source' => $rate['source'],
                    'paid_on' => $paidOn->toDateString(),
                    'reference' => $input['reference'] ?? null,
                    'note' => $input['note'] ?? null,
                    'remaining_before' => $before,
                    'remaining_after' => null,
                    'idempotency_key' => $input['idempotency_key'],
                    'created_by' => $actor?->id,
                    // FIN-WALLET-001 — where the money came from: a payment in the system (`source`), else a manual entry and its reference.
                    'meta' => ($isFirst ? ['payment_mode' => $mode, 'platform_plan' => $planned] : $periodMeta)
                        + ['source' => $input['source'] ?? ['type' => 'manual', 'reference' => $input['reference'] ?? null]],
                ]);

                // The amount may move the first counted day (the first one, or one dated earlier), so spend is
                // read again before the remaining after it is known. That figure is written once, here, inside
                // the same transaction — the only write a payment row ever receives after insert.
                $this->refresher->refresh($funding);
                $after = $this->balance->of($funding)['remaining'];
                DB::table('funding_payments')->where('id', $payment->id)->update(['remaining_after' => $after]);
                $payment->setRawAttributes(array_merge($payment->getAttributes(), ['remaining_after' => $after]), true);

                $this->audit->log(
                    action: 'funding.payment.added',
                    entityType: FundingPayment::class,
                    entityId: (string) $payment->id,
                    before: ['remaining' => $before],
                    after: [
                        'project_id' => $project->id, 'kind' => $payment->kind, 'amount' => $amount, 'currency' => $currency,
                        'amount_sar' => $amountSar, 'paid_on' => $paidOn->toDateString(), 'reference' => $payment->reference,
                        'remaining' => $after, 'payment_mode' => $funding->payment_mode, 'platform_plan' => $funding->platform_plan,
                    ] + ($periodMeta === [] ? [] : ['period_before' => $periodMeta['period_before'], 'period_after' => $periodMeta['period_after'], 'carried' => $periodMeta['carried']]),
                    userId: $actor?->id,
                    tenantId: $tenantId,
                );

                // Told only once the money is committed; a failed notice never undoes it.
                $cycle = FundingPayment::query()->where('project_id', $project->id)->count();
                DB::afterCommit(fn () => $this->notifier->added($payment, $actor?->id === null ? null : (int) $actor->id, $cycle));
                // FIN-ADD-NEW-CLIENT-001 — a client or project born with this budget still needs its ad accounts linked:
                // the workspace administrators are told who added it, so they complete the setup.
                if ($newClient || $newProject) {
                    DB::afterCommit(fn () => $this->notifier->setupNeeded($payment, $actor, $newClient));
                }

                return ['payment' => $payment, 'created' => true];
            });
        } catch (UniqueConstraintViolationException $e) {
            // Only the idempotency key is an expected collision: a concurrent request with the same key won.
            // Run once more — the transaction rolled back, so the client and project are resolved again under
            // the same checks, and the short-circuit above answers with that request's row.
            if ($retried || ! str_contains($e->getMessage(), 'funding_payments_project_id_idempotency_key_unique')) {
                throw $e;
            }

            return $this($actor, $input, true);
        }
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array{0: ClientWorkspace, 1: bool} the client, and whether it was created here
     */
    private function client(?User $actor, array $input, string $tenantId): array
    {
        if (! empty($input['client_workspace_id'])) {
            $client = ClientWorkspace::query()->find($input['client_workspace_id']);
            if ($client === null || ($actor !== null && ! $this->reach->seesEverything($actor) && ! $this->access->canAccessClient($actor, $client))) {
                throw ValidationException::withMessages(['client_workspace_id' => [__('funding.client_taken')]]);
            }

            return [$client, false];
        }

        if ($actor === null) {
            throw ValidationException::withMessages(['client_workspace_id' => [__('funding.client_taken')]]);
        }
        $name = trim((string) ($input['client_name'] ?? ''));
        NameCollisions::lockClientName($tenantId, $name);

        // CLIENT-NAME-ONE-001 — the same name is read the way people type it («أفق» is «افق», spaces and case aside).
        $named = NameCollisions::clients($tenantId, $name);
        if ($named->count() > 1) {
            throw ValidationException::withMessages(['client_name' => [__('names.clients_ambiguous', ['name' => $name])]]);
        }
        $same = $named->first() === null ? null : ClientWorkspace::query()->find($named->first()->getKey());
        if ($same !== null) {
            // The same name is the same client — reused, never doubled. One outside the user's reach gets
            // the same answer as an unknown id («choose the client from the list»).
            if (! $this->reach->seesEverything($actor) && ! $this->access->canAccessClient($actor, $same)) {
                throw ValidationException::withMessages(['client_name' => [__('funding.client_outside')]]);
            }

            return [$same, false];
        }

        // CLIENT-NAME-ONE-001 — a name a project of another client carries is not a new client: typed with no other
        // project name (or with its own), it is that project, under its own client; otherwise the step is refused and
        // names the client to choose. A new client of that name is what left «ويم ماركت» empty in the picker.
        $projects = NameCollisions::projects($tenantId, $name);
        if ($projects->isNotEmpty()) {
            $projectName = trim((string) ($input['project_name'] ?? ''));
            $owner = $projects->count() === 1 && ($projectName === '' || NameKey::same($projectName, $name))
                ? ClientWorkspace::query()->find($projects->first()->client_workspace_id) : null;
            if ($owner === null || $owner->archived_at !== null) {
                throw ValidationException::withMessages(['client_name' => [__('names.project_exists', [
                    'name' => $projects->first()->name, 'client' => $projects->first()->getAttribute('client_name'),
                ])]]);
            }
            if (! $this->reach->seesEverything($actor) && ! $this->access->canAccessClient($actor, $owner)) {
                throw ValidationException::withMessages(['client_name' => [__('funding.client_outside')]]);
            }

            return [$owner, false];
        }

        // FIN-ADD-NEW-CLIENT-001 — a new name becomes a new client in the same step. Whoever may add budgets
        // (`funding.manage`, the finance preset) may start one for a client that is not in the list yet; the
        // client and its project then appear in Clients and Projects like any other.
        if (! $actor->hasPermission('clients.create') && ! $actor->hasPermission('workspaces.create') && ! $actor->hasPermission('funding.manage')) {
            throw ValidationException::withMessages(['client_name' => [__('funding.client_cannot_create')]]);
        }
        // One system: the same plan cap the Clients page applies (LAUNCH-LIMITS-001), never a side door around it.
        $this->withinPlan($tenantId, 'clients', 'client_name');

        $client = ClientWorkspace::query()->create([
            'tenant_id' => $tenantId,
            'name' => $name,
            'slug' => $this->uniqueSlug($tenantId, $name),
            'mode' => 'managed',
            'status' => 'active',
            'client_status' => 'active',
            'client_source' => 'finance',
            'owner_id' => $actor->id,
        ]);
        $this->audit->log(action: 'client.created', entityType: ClientWorkspace::class, entityId: (string) $client->id,
            after: ['name' => $name, 'source' => 'funding'], userId: $actor->id, tenantId: $tenantId);

        return [$client, true];
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array{0: Project, 1: bool} the project, and whether it was created here
     */
    private function project(?User $actor, array $input, ClientWorkspace $client, string $tenantId): array
    {
        if (! empty($input['project_id'])) {
            $project = Project::query()->where('client_workspace_id', $client->id)->find($input['project_id']);
            if ($project === null) {
                throw ValidationException::withMessages(['project_id' => [__('validation.exists', ['attribute' => 'project'])]]);
            }

            return [$project, false];
        }

        if ($actor === null) {
            throw ValidationException::withMessages(['project_id' => [__('validation.exists', ['attribute' => 'project'])]]);
        }
        $name = trim((string) ($input['project_name'] ?? ''));
        DB::select('select pg_advisory_xact_lock(hashtext(?))', ['funding-project:'.$client->id.':'.NameKey::of($name)]);

        // The client's own project by that name, read the way people type it; a client reached through a project's
        // name (above) brings that project, whatever spelling of it was typed.
        $same = Project::query()->where('client_workspace_id', $client->id)->get()
            ->first(fn (Project $p): bool => NameKey::same($p->name, $name));
        if ($same !== null) {
            return [$same, false]; // reach and money are checked by the caller for a found project as for a named one
        }
        // CLIENT-NAME-ONE-001 — a new project never takes another live client's name.
        NameCollisions::assertProject($tenantId, $name, (string) $client->id, null, 'project_name');

        $this->withinPlan($tenantId, 'projects', 'project_name');

        // A client born here with a project of its own name is the same «one unit» the Clients page creates
        // (CLIENT-UNIT-001: `meta.internal`), so Clients and Projects show it exactly as if it was added there.
        $firstOfNewClient = ! Project::query()->where('client_workspace_id', $client->id)->exists();
        $project = Project::query()->create([
            'tenant_id' => $tenantId,
            'client_workspace_id' => $client->id,
            'name' => $name,
            'status' => 'active',
            'setup_completion' => 0,
            'meta' => $firstOfNewClient && mb_strtolower(trim((string) $client->name)) === mb_strtolower($name) ? ['internal' => true] : null,
        ]);
        $this->audit->log(action: 'project.created', entityType: Project::class, entityId: (string) $project->id,
            after: ['name' => $name, 'source' => 'funding'], userId: $actor->id, tenantId: $tenantId);

        return [$project, true];
    }

    /** The plan's cap for a new client or project, the same check the Clients and Projects pages run. */
    private function withinPlan(string $tenantId, string $metric, string $field): void
    {
        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        if ($tenant !== null && ! app(SubscriptionService::class)->withinLimit($tenant, $metric)) {
            throw ValidationException::withMessages([$field => [__('funding.plan_limit_'.$metric)]]);
        }
    }

    /** The same readable slug the Clients page gives a client: the name, then -2, -3 … when taken. */
    private function uniqueSlug(string $tenantId, string $name): string
    {
        $base = Str::slug($name) ?: 'client';
        $slug = $base;
        $i = 1;
        while (ClientWorkspace::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('slug', $slug)->exists()) {
            $slug = $base.'-'.(++$i);
        }

        return $slug;
    }
}
