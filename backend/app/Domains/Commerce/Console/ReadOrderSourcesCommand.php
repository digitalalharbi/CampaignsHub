<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Console;

use App\Domains\Commerce\Jobs\ReadOrderSourcesJob;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Ops\Services\ScheduledRunRows;
use Illuminate\Console\Command;

/**
 * SALLA-SOURCE-BACKLOG-001 — queue the source read for every connected Salla store that still has orders whose source was never read.
 * A store with none is not queued, so once the backlog is read this costs one count a store and no call to Salla.
 */
final class ReadOrderSourcesCommand extends Command
{
    protected $signature = 'commerce:read-order-sources {--limit=250 : Orders read from their details per store and run}';

    protected $description = 'Read the source of Salla orders the sweeps left unread, a batch per store.';

    public function handle(): int
    {
        $connections = ProviderConnection::withoutGlobalScopes()
            ->where('status', 'connected')
            ->where('provider', 'salla')
            ->pluck('id');

        $queued = 0;
        if ($connections->isNotEmpty()) {
            ExternalAccount::withoutGlobalScopes()
                ->whereIn('provider_connection_id', $connections)
                ->where('account_type', 'store')
                ->where('status', 'active')
                ->tap(fn ($q) => app(AccountAssignment::class)->scopeToAssigned($q))
                ->orderBy('id')
                ->each(function (ExternalAccount $store) use (&$queued): void {
                    if (ReadOrderSourcesJob::unread($store)->exists()) {
                        ReadOrderSourcesJob::dispatch((string) $store->getKey(), max(1, (int) $this->option('limit')));
                        $queued++;
                    }
                });
        }

        app(ScheduledRunRows::class)->report($queued);
        $this->info("Queued the source read for {$queued} store(s).");

        return self::SUCCESS;
    }
}
