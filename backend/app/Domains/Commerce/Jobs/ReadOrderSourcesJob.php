<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Jobs;

use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\Services\StoreSyncer;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Carbon;

/**
 * SALLA-SOURCE-BACKLOG-001 (Owner 2026-12-22: «قراءة مصدر كل طلب من تفاصيله محدودة بـ 500 طلب في كل مزامنة. خلّها مهمة خلفية منفصلة
 * تكمل لين تغطي كل الطلبات»).
 *
 * One store's orders whose source was never read, newest first, read from their details a batch at a time. The hourly sweep reads
 * at most 500 details and only for the orders inside its fourteen days, so a store with thousands of orders kept most of them
 * «غير معروف» for good. This job runs every ten minutes until no order of the store is left unread, then finds nothing and stops
 * asking. A throttled or refused call ends the batch: the rest wait for the next run, which is how Salla's limits are kept.
 */
final class ReadOrderSourcesJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    /** How far back an unread order is still worth asking for: the store reports read six months at most. */
    public const LOOKBACK_DAYS = 180;

    public int $tries = 1;

    public int $uniqueFor = 900;

    public function __construct(
        private readonly string $storeId,
        private readonly int $limit = 250,
    ) {
        // PERF-SYNC-ISOLATION-001 — provider reads run on their own, serialised queue, never beside a user's request.
        $this->onQueue('sync');
    }

    public function uniqueId(): string
    {
        return 'read-order-sources:'.$this->storeId;
    }

    public function handle(StoreSyncer $syncer, TenantContext $tenant): void
    {
        $store = ExternalAccount::withoutGlobalScopes()->find($this->storeId);
        if ($store === null) {
            return;
        }

        $ids = self::unread($store)->limit(max(1, min($this->limit, 500)))->pluck('external_id')->map(static fn (mixed $id): string => (string) $id)->all();
        if ($ids === []) {
            return;
        }

        $tenant->setTenantId($store->tenant_id);
        $syncer->readOrders($store, $ids);
    }

    /**
     * The store's orders whose source was never read, newest first, inside the lookback.
     *
     * @return Builder<CommerceOrder>
     */
    public static function unread(ExternalAccount $store): Builder
    {
        return CommerceOrder::withoutGlobalScopes()
            ->where('tenant_id', $store->tenant_id)
            ->where('external_account_id', $store->getKey())
            ->where('provider', 'salla')
            // SALLA-ORDER-LINES-001 — an order whose lines were never read is read too, so the products of every order land.
            ->where(static fn (Builder $q) => $q->whereNull('source_read_at')->orWhere(static fn (Builder $l) => $l->whereNull('lines_read_at')->whereDoesntHave('items', static fn ($i) => $i->withoutGlobalScopes())))
            ->where('placed_at', '>=', Carbon::now()->subDays(self::LOOKBACK_DAYS))
            ->orderByDesc('placed_at');
    }
}
