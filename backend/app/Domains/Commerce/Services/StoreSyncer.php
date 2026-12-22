<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Services;

use App\Domains\Commerce\Actions\ImportStoreData;
use App\Domains\Commerce\Contracts\CommerceConnector;
use App\Domains\Commerce\Exceptions\StoreAuthorisationRefused;
use App\Domains\Commerce\Providers\ApiCommerceConnector;
use App\Domains\Commerce\Providers\SallaConnector;
use App\Domains\Commerce\Registry\CommerceConnectorRegistry;
use App\Domains\Integrations\Catalogue\ProviderCatalogue;
use App\Domains\Integrations\Enums\ConnectorStatus;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationRawPayload;
use App\Domains\Integrations\Models\IntegrationSyncRun;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Domains\Integrations\ValueObjects\SyncResult;
use App\Domains\Metrics\Enums\SyncRunStatus;
use App\Domains\Projects\Models\Project;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * COMMERCE-001 — one store, one window, four reads: products, customers, orders, abandoned carts.
 *
 * ## The window is generous on purpose
 *
 * An order is not final when it is placed. It is paid minutes later, fulfilled days later, refunded
 * weeks later, and both providers restate it each time. A sweep that only asked for today would freeze
 * every order at its most provisional state — showing a paid order as pending and a refunded one as
 * revenue — so the window reaches back and the upsert is idempotent.
 *
 * ## Partial is a real outcome
 *
 * A connector that cannot read one of the four streams REFUSES rather than returning an empty list.
 * That refusal is recorded as a problem on the run and reads as `partial`: three of the four reads
 * worked, and the funnel says which data is missing. An empty success would have quietly claimed a
 * perfect checkout rate. (Zid used to refuse carts here; it reads them since ZID-ABANDONED-CARTS-001.)
 */
final class StoreSyncer
{
    /** INTEG-UNIFIED-BOUNDARIES-001 — what a run says when the binding went away while it was reading. */
    private const UNLINKED_MID_RUN = 'The store was unlinked from this project (or syncing was switched off) while this run was reading from the provider, so what it read was not stored.';

    public function __construct(
        private readonly CommerceConnectorRegistry $registry,
        private readonly ImportStoreData $import,
        private readonly AccountAssignment $assignment,
    ) {}

    /** @param array<string,mixed> $meta */
    public function sync(ExternalAccount $store, Carbon $from, Carbon $to, array $meta = []): IntegrationSyncRun
    {
        $projectId = $this->projectIdFor($store);

        /*
         * SALLA-SYNC-RUN-001 — the run row the request already wrote when it queued this job is the
         * one that moves to running; a second row would leave the queued one reading «queued» forever.
         */
        $run = isset($meta['run_id'])
            ? (IntegrationSyncRun::withoutGlobalScopes()->find((string) $meta['run_id']) ?? new IntegrationSyncRun)
            : new IntegrationSyncRun;
        $run->forceFill([
            'tenant_id' => $store->tenant_id,
            'project_id' => $projectId,
            'provider_connection_id' => $store->provider_connection_id,
            'type' => 'commerce',
            'status' => 'running',
            'started_at' => Carbon::now(),
        ])->save();

        /*
         * COMMERCE-PROJECT-001 — a store nobody assigned is not read either.
         *
         * The advertising side was corrected twice for this and commerce was never looked at, because
         * it had no assignment concept AT ALL. `projectIdFor()` filed a store's orders wherever the
         * first sweep happened to put them — `ProjectStores` says so in its own comment: «which
         * project such a store will land in is not knowable until the first sweep files it». For an
         * agency that means one client's revenue landing in another client's funnel, decided by
         * creation order, and then made permanent because the next sweep finds orders already there.
         *
         * A store is assigned the same way an ad account is, through the same binding, or it is not
         * read. `awaiting_assignment` rather than `failed`: nothing broke, and the next move is to
         * choose a project.
         */
        if ($projectId === null) {
            return $this->finish(
                $run,
                SyncRunStatus::AwaitingAssignment->value,
                0,
                'This store is not assigned to a project yet, so nothing was fetched. Assign it to a project first.',
            );
        }

        $connector = $this->registry->get($store->provider);

        if ($connector === null) {
            return $this->finish($run, SyncRunStatus::Failed->value, 0, "No commerce connector is registered for '{$store->provider}'.");
        }

        $connection = null;

        if ($connector instanceof ApiCommerceConnector) {
            $connection = ProviderConnection::withoutGlobalScopes()->find($store->provider_connection_id);

            if ($connection === null) {
                return $this->finish($run, SyncRunStatus::Failed->value, 0, 'The store has no provider connection to sync through.');
            }

            $connector = $connector->withConnection($connection);
        }

        if ($connector->status() === ConnectorStatus::AwaitingCredentials) {
            return $this->finish($run, SyncRunStatus::Failed->value, 0, 'No credentials for '.$connector->label().' — nothing was fetched, and no request was made.');
        }

        /*
         * STORE-AUTH-REVOKED-001 — an authorisation the platform already withdrew is not offered to it again.
         *
         * A store connection is `error` only when its token was refused or could not be refreshed: asking with it again
         * fails the same way, every sweep, and says nothing new. The run says what it is and what to do, and calls out to
         * nobody. A new consent (`TokenVault::open`) is what turns the connection back to `connected`.
         */
        if ($connection !== null && $connection->status === 'error') {
            return $this->finish($run, SyncRunStatus::Failed->value, 0, self::authorisationLost($connector->label(), $connection->last_error));
        }

        /*
         * ACCOUNT-SCOPE-ISOLATION-001 — the token's store must BE the bound store.
         *
         * Salla and Zid take `$storeId` on every fetch and use it on none: the token decides which
         * store answers, because both authorise one store per consent. `TokenVault::open()` keeps one
         * connection per (tenant, provider, client workspace) and replaces its token on each consent,
         * so a merchant connecting a second store puts store B's token on the connection store A is
         * bound through — and A's next sweep would fetch B's orders, customers, products and carts and
         * file them under A and under A's project, with nothing in the payload to say otherwise.
         *
         * `fetchStores()` is the one call that names the store the token reaches. It is asked before
         * anything else, and an answer that is not this store's own id refuses the whole sync: nothing
         * fetched, nothing filed, and the run says which store the token actually reaches so the
         * operator can re-authorise the right one.
         */
        try {
            $profiles = $this->identify($connector, $connection);
            $reached = array_values(array_filter(array_map(
                static fn (array $s): string => (string) ($s['external_id'] ?? ''),
                $profiles,
            )));
        } catch (StoreAuthorisationRefused $e) {
            /*
             * STORE-AUTH-REVOKED-001 — the platform refused the token (HTTP 401) and a fresh one, where one could be had.
             *
             * The connection holds ONE token for every store read through it, so it is the connection that needs a new consent.
             * It is marked `error` here — the one state every surface reads as «يحتاج إعادة الربط» — and the sweep stops asking.
             * Only a `connected` connection is moved: a revoked or disconnected one keeps what somebody made it.
             */
            if ($connection !== null && $connection->status === 'connected') {
                app(TokenVault::class)->markError($connection, $e->getMessage());
            }

            return $this->finish($run, SyncRunStatus::Failed->value, 0, self::authorisationLost($connector->label(), $e->getMessage()));
        } catch (Throwable $e) {
            // An expired token whose refresh was refused marks the connection `error` on the way out: that is the same lost
            // authorisation, and it is said the same way.
            if ($connection !== null && $connection->status === 'error') {
                return $this->finish($run, SyncRunStatus::Failed->value, 0, self::authorisationLost($connector->label(), $e->getMessage()));
            }

            return $this->finish($run, SyncRunStatus::Failed->value, 0, 'The store could not identify itself: '.$e->getMessage().' Nothing was fetched.');
        }

        if (! in_array((string) $store->external_id, $reached, true)) {
            return $this->finish(
                $run,
                SyncRunStatus::Failed->value,
                0,
                $reached === []
                    ? 'The authorisation names no store, so nothing was fetched. Re-authorise this store.'
                    : 'The authorisation reaches a different store than the one bound here, so nothing was fetched. Re-authorise this store, or bind the store the authorisation reaches.',
            );
        }

        /*
         * COMMERCE-ASSIGN-001 — the store profile fills what the card shows.
         *
         * The call above already asked the platform who this store is, so its answer is kept rather
         * than thrown away: a name (the card was blank for a store discovered with none), the
         * currency and the domain. Only what the platform actually sent is written — an empty answer
         * never blanks a value we already hold.
         */
        foreach ($profiles as $profile) {
            if ((string) ($profile['external_id'] ?? '') !== (string) $store->external_id) {
                continue;
            }

            $metadata = (array) $store->metadata;
            if (is_string($profile['domain'] ?? null) && $profile['domain'] !== '') {
                $metadata['domain'] = $profile['domain'];
            }
            $store->forceFill(array_filter([
                'name' => is_string($profile['name'] ?? null) && trim($profile['name']) !== '' ? $profile['name'] : null,
                'currency' => is_string($profile['currency'] ?? null) && $profile['currency'] !== '' ? $profile['currency'] : null,
                'metadata' => $metadata,
            ], static fn ($v) => $v !== null))->save();
        }

        $problems = [];
        $storeId = $store->external_id;
        $window = [$from->toDateString(), $to->toDateString()];

        /*
         * Products first, deliberately.
         *
         * An order line names a product by the platform's id, and the line can only be joined to a
         * product row that already exists. Ordering it the other way leaves every line unjoined until
         * the NEXT sweep, which is a day of a product report showing nothing.
         */
        /*
         * INTEG-UNIFIED-BOUNDARIES-001 — each write re-proves the binding at the moment it is made.
         *
         * A store read takes as long as the platform takes; the merchant may unlink the store, switch syncing off or move it to
         * another project meanwhile. `whileBound()` holds the binding row for the length of one write set, so nothing is filed
         * into a project the store has left, and the reads after the detach are not even attempted.
         */
        $unlinked = false;
        $write = function (callable $import) use ($store, $projectId, &$unlinked): mixed {
            $out = null;
            $held = $this->assignment->whileBound($store, $projectId, function () use (&$out, $import): void {
                $out = $import();
            });
            $unlinked = $unlinked || ! $held;

            return $out;
        };

        // STORE-SYNC-BOUNDED-001 — an older week of a long window reads its orders only; the newest week reads the rest.
        $ordersOnly = (bool) ($meta['orders_only'] ?? false);

        $products = $ordersOnly ? null : $this->attempt(fn () => $connector->syncProducts($storeId), $problems, 'products');
        $productCount = $products === null ? 0 : (int) $write(fn () => $this->import->products($store, $projectId, $products->records));

        $customerCount = 0;
        $orderCounts = ['orders' => 0, 'items' => 0, 'attributed' => 0];
        $cartCount = 0;

        if (! $unlinked && ! $ordersOnly) {
            $customers = $this->attempt(fn () => $connector->syncCustomers($storeId, ...$window), $problems, 'customers');
            $customerCount = $customers === null ? 0 : (int) $write(fn () => $this->import->customers($store, $projectId, $customers->records));
        }

        if (! $unlinked) {
            $orders = $this->attempt(fn () => $connector->syncOrders($storeId, ...$window), $problems, 'orders');
            $orderCounts = $orders === null ? $orderCounts : ($write(fn () => $this->import->orders($store, $projectId, $orders->records)) ?? $orderCounts);
            // STORE-READ-COMPLETE-001 — kept only once the orders of those days landed, so a count never stands beside a read that failed.
            if ($orders !== null && $connector instanceof ApiCommerceConnector) {
                $this->keepDayTotals($store, $connector->takeDayTotals());
            }
        }

        if (! $unlinked && ! $ordersOnly) {
            $carts = $this->attempt(fn () => $connector->syncAbandonedCarts($storeId, ...$window), $problems, 'abandoned carts');
            $cartCount = $carts === null ? 0 : (int) $write(fn () => $this->import->abandonedCarts($store, $projectId, $carts->records));
        }

        if ($unlinked) {
            $problems[] = self::UNLINKED_MID_RUN;
        }

        $records = $productCount + $customerCount + $orderCounts['orders'] + $cartCount;

        if ($connector instanceof ApiCommerceConnector) {
            $this->retainRaw($store, $run, $connector->takeRawResponses(), $from, $to, $records);
        }

        $store->forceFill(['last_synced_at' => Carbon::now()])->save();

        /*
         * INTEG-RUNTIME §8 — a store speaks the same six words as an ad account.
         *
         * `no_data` is the one that had no name here before: a shop that took no orders in the window
         * used to be reported as `success` with a count of zero, which reads on every screen as «we
         * have your sales» over an empty table. It is now stated as what it is, and it is not red.
         */
        $status = match (true) {
            // Cut short by an unlink: not a failure of the provider and not a success of the sync.
            $unlinked && $records === 0 => SyncRunStatus::AwaitingAssignment->value,
            $records === 0 && $problems !== [] => SyncRunStatus::Failed->value,
            $problems !== [] => SyncRunStatus::PartialMapping->value,
            $records === 0 => SyncRunStatus::NoData->value,
            default => SyncRunStatus::Success->value,
        };

        return $this->finish(
            $run,
            $status,
            $records,
            $problems === [] ? null : implode(' ', $problems),
        );
    }

    /**
     * SALLA-SOURCE-BACKLOG-001 / SALLA-ORDER-WEBHOOK-001 (Owner 2026-12-22) — the named orders of one Salla store read from their
     * own details and filed, source included.
     *
     * The guards are a sweep's: an assigned store, a connected authorisation, the token's store IS this store, and the write held
     * to the binding. No run row is written: this tops up orders a sweep already filed (or files one new order), it is not a sync of
     * the store. Only Salla keeps an order's source on its details; any other platform answers `unsupported`.
     *
     * @param  list<string>  $externalIds
     * @return array{read: int, stopped: bool, refused: ?string}
     */
    public function readOrders(ExternalAccount $store, array $externalIds): array
    {
        $none = static fn (string $why): array => ['read' => 0, 'stopped' => false, 'refused' => $why];
        $projectId = $this->projectIdFor($store);
        if ($projectId === null) {
            return $none('unassigned');
        }
        if ($externalIds === []) {
            return $none('nothing');
        }

        $connector = $this->registry->get($store->provider);
        if (! $connector instanceof SallaConnector) {
            return $none('unsupported');
        }

        $connection = ProviderConnection::withoutGlobalScopes()->find($store->provider_connection_id);
        if ($connection === null || $connection->status !== 'connected') {
            return $none('not_connected');
        }
        $connector = $connector->withConnection($connection);

        try {
            $reached = array_map(static fn (array $s): string => (string) ($s['external_id'] ?? ''), $this->identify($connector, $connection));
        } catch (Throwable) {
            return $none('authorisation');
        }
        if (! in_array((string) $store->external_id, $reached, true)) {
            return $none('other_store');
        }

        try {
            $out = $connector->ordersFromDetails(array_values($externalIds));
        } catch (StoreAuthorisationRefused) {
            return $none('authorisation');
        }

        $read = 0;
        $held = $out['rows'] === [] || $this->assignment->whileBound($store, $projectId, function () use ($store, $projectId, $out, &$read): void {
            $read = $this->import->orders($store, $projectId, $out['rows'])['orders'];
        });

        return ['read' => $read, 'stopped' => $out['stopped'], 'refused' => $held ? null : 'unlinked'];
    }

    /**
     * Run one read, and let the other three carry on if it fails.
     *
     * @param  callable():SyncResult  $step
     * @param  list<string>  $problems
     */
    private function attempt(callable $step, array &$problems, string $what): ?SyncResult
    {
        try {
            $result = $step();
        } catch (Throwable $e) {
            $problems[] = ucfirst($what).': '.$e->getMessage();

            return null;
        }

        if (! $result->success) {
            $problems[] = ucfirst($what).': '.($result->message ?? 'the provider reported a failure.');

            return null;
        }

        return $result;
    }

    /**
     * Keep the store's own bodies (INTEG-RAW-001).
     *
     * More load-bearing here than for metrics: a dispute about a client's revenue is settled by the
     * order payload, and an order total that includes shipping on one provider and excludes it on the
     * other is only ever caught by reading what actually arrived.
     *
     * @param  list<array<string,mixed>>  $payloads
     */
    /**
     * STORE-READ-COMPLETE-001 — each merchant day's order count as the store's own listing reported it, newest reading wins.
     *
     * @param  array<string,int>  $totals
     */
    private function keepDayTotals(ExternalAccount $store, array $totals): void
    {
        if ($totals === []) {
            return;
        }
        $now = now();
        $rows = [];
        foreach ($totals as $day => $reported) {
            $rows[] = ['tenant_id' => (string) $store->tenant_id, 'external_account_id' => (string) $store->getKey(), 'day' => $day, 'reported' => max(0, (int) $reported), 'read_at' => $now];
        }
        DB::table('commerce_store_day_counts')->upsert($rows, ['external_account_id', 'day'], ['reported', 'read_at']);
    }

    private function retainRaw(ExternalAccount $store, IntegrationSyncRun $run, array $payloads, Carbon $from, Carbon $to, int $rows): void
    {
        foreach ($payloads as $index => $payload) {
            IntegrationRawPayload::withoutGlobalScopes()->create([
                'tenant_id' => $store->tenant_id,
                'external_account_id' => $store->getKey(),
                'sync_run_id' => $run->getKey(),
                'provider' => $store->provider,
                'resource' => 'commerce',
                'window_start' => $from->toDateString(),
                'window_end' => $to->toDateString(),
                'payload' => $payload,
                'normalised_rows' => $index === 0 ? $rows : 0,
                'fetched_at' => Carbon::now(),
            ]);
        }
    }

    /**
     * STORE-AUTH-REVOKED-001 — ask the platform which store the token reaches; on a refused token, refresh once and ask again.
     *
     * The stated expiry of a store token is the platform's word and can be wrong, so a 401 is first met with the cheap fix:
     * one refresh, then the same question. A token that is refused again, or that cannot be refreshed, is re-thrown as the
     * refusal it is — the caller marks the connection for reconnecting.
     *
     * @return list<array<string,mixed>>
     */
    private function identify(CommerceConnector $connector, ?ProviderConnection $connection): array
    {
        try {
            return $connector->fetchStores();
        } catch (StoreAuthorisationRefused $refused) {
            if ($connection === null || ! $this->canRefresh($connection)) {
                throw $refused;
            }

            try {
                app(TokenVault::class)->refreshNow($connection);
            } catch (Throwable $e) {
                throw new StoreAuthorisationRefused($refused->getMessage().' A new token could not be obtained either: '.$e->getMessage(), previous: $e);
            }

            // The connector reads its token from the vault on every call, so this answer is the new token's.
            return $connector->fetchStores();
        }
    }

    private function canRefresh(ProviderConnection $connection): bool
    {
        try {
            return ProviderCatalogue::get((string) $connection->provider)->supportsRefresh
                && app(TokenVault::class)->stored($connection)->refreshToken !== null;
        } catch (Throwable) {
            return false;
        }
    }

    /** STORE-AUTH-REVOKED-001 — what a run says when the platform no longer accepts the store's authorisation. */
    private static function authorisationLost(string $label, ?string $reason): string
    {
        return $label.' no longer accepts this store\'s authorisation, so nothing was fetched. Reconnect the store to resume reading it.'
            .($reason !== null && $reason !== '' ? ' ('.$reason.')' : '');
    }

    private function finish(IntegrationSyncRun $run, string $status, int $records, ?string $error): IntegrationSyncRun
    {
        $run->forceFill([
            'status' => $status,
            'records' => $records,
            'error' => ProviderErrorText::forStorage($error),
            'finished_at' => Carbon::now(),
        ])->save();

        return $run;
    }

    /**
     * Where a store's data is filed — COMMERCE-PROJECT-001.
     *
     * ## The third copy of one rule
     *
     * `AccountStructureSyncer` had this bug and was fixed. `AccountMetricsSyncer` had its own copy and
     * was not. This is the third, and it was the worst of the three, because commerce had no
     * assignment concept at all to fall back FROM:
     *
     * ```php
     * return Project::withoutGlobalScopes()
     *     ->where('tenant_id', $store->tenant_id)
     *     ->when($store->client_workspace_id, …)   // a hint, not a decision
     *     ->orderBy('created_at')
     *     ->value('id');                            // the tenant's OLDEST project
     * ```
     *
     * So a Salla or Zid store's orders and revenue were filed into whichever project happened to be
     * created first — and then made permanent, because the next sweep found orders already there and
     * «correctly» kept filing to the same place. For an agency that is one client's revenue in
     * another client's funnel, decided by creation order.
     *
     * The answer is now the one the customer gave, through the same `ProjectIntegrationBinding` an ad
     * account uses, and there is no second answer. A store with no assignment is refused, not filed.
     */
    private function projectIdFor(ExternalAccount $store): ?string
    {
        return $this->assignment->projectIdFor($store);
    }
}
