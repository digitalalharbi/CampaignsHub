<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Measurement\Jobs;

use App\Domains\Integrations\Measurement\Ga4NotSelected;
use App\Domains\Integrations\Measurement\Ga4PropertySync;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Tenancy\Context\TenantContext;
use Carbon\CarbonInterface;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

/**
 * GA4-YEAR-HISTORY-001 (Owner 2027-01-01: «غير منطقي جوجل انالتكس يقول 2120 طلب بس لكل السنة») — reads ONE past window of one
 * property, on the history queue.
 *
 * A year asked in one request holds every breakdown of 365 days in memory and was killed half way: the daily figures covered the
 * year and the devices, countries and products did not. In pieces each window is small, complete on its own, and repeatable: the
 * rows are upserted, so a window read twice is the same window.
 */
final class BackfillMeasurementWindowJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    /** Days per window: small enough for the worker's memory and for GA4's row limits on a busy store. */
    public const WINDOW_DAYS = 15;

    public int $tries = 4;

    public int $timeout = 900;

    public int $uniqueFor = 21_600;

    public function __construct(
        private readonly string $accountId,
        private readonly string $from,
        private readonly string $to,
    ) {
        $this->onQueue((string) config('integrations.historical.queue', 'backfill'));
    }

    /**
     * Queue a period as windows, the newest first: the days a reader opens most arrive first.
     *
     * @return int how many windows were queued
     */
    public static function plan(ExternalAccount $account, CarbonInterface $from, CarbonInterface $to): int
    {
        $first = Carbon::parse($from->toDateString());
        $end = Carbon::parse($to->toDateString());
        $queued = 0;

        while ($end->greaterThanOrEqualTo($first)) {
            $start = $end->copy()->subDays(self::WINDOW_DAYS - 1)->max($first);
            self::dispatch((string) $account->getKey(), $start->toDateString(), $end->toDateString());
            $queued++;
            $end = $start->copy()->subDay();
        }

        return $queued;
    }

    public function uniqueId(): string
    {
        return "backfill-ga4-property:{$this->accountId}:{$this->from}:{$this->to}";
    }

    /** @return list<int> minutes, then hours: GA4's allowance refills on its own clock */
    public function backoff(): array
    {
        return [300, 3600, 7200];
    }

    public function handle(Ga4PropertySync $sync, TenantContext $tenant, AccountAssignment $assignment): void
    {
        $account = ExternalAccount::withoutGlobalScopes()->find($this->accountId);

        // Deleted or detached since it was queued: the read is no longer authorised, and nothing is fetched.
        if ($account === null || ! $assignment->isActivelyAssigned($account)) {
            return;
        }

        $tenant->setTenantId($account->tenant_id);

        try {
            $sync->syncWindow($account, Carbon::parse($this->from), Carbon::parse($this->to));
        } catch (Ga4NotSelected) {
            // Detached between the check above and the read.
        }
    }
}
