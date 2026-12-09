<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Install;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\OAuth\TokenVault;
use Illuminate\Support\Facades\Log;

/**
 * ZID-APP-EVENTS-001 — Zid's app events, in the shape Zid's partner documentation publishes them («App Events»).
 *
 * Zid posts an app event to the webhook the partner registers in its Partner Dashboard, as a flat body naming the event in
 * `event_name` and the store in `store_id` (with `app_id`, `store_url`, the plan and the merchant's contact). It authenticates
 * only with the custom headers the partner sets there, which is why the endpoint's Basic pair (ZID-WEBHOOK-001) is the header
 * to register.
 *
 * ## What an uninstall changes
 *
 * `app.market.application.uninstall` means the merchant removed the app, and Zid withdraws that store's token with it. Before
 * this, nothing here heard it: the connection kept reading «متصل» while every sweep was refused with HTTP 401 (a Zid test store,
 * 2026-12-03 → 2026-12-09). Now the connection whose token it was is marked `error` — the state every surface reads as
 * «يحتاج إعادة الربط» — and the sweep stops asking.
 *
 * A Zid connection holds ONE token, the one its last consent returned, so it is this store's only when no other live store is
 * read through the same connection. When another one is, which store the token reaches is not knowable from the event; nothing
 * is changed on a guess, and the next sweep's own 401 marks it (STORE-AUTH-REVOKED-001). Stored orders and products are kept.
 */
final class ZidAppEvents
{
    /** @param array<string,mixed> $payload */
    public function onUninstall(array $payload): void
    {
        $storeId = $payload['store_id'] ?? null;

        if (! is_string($storeId) && ! is_int($storeId)) {
            return;
        }

        $storeId = trim((string) $storeId);

        if ($storeId === '') {
            return;
        }

        $stores = ExternalAccount::withoutGlobalScopes()
            ->where('provider', 'zid')
            ->where('account_type', 'store')
            ->where('external_id', $storeId)
            ->whereNotNull('provider_connection_id')
            ->get();

        foreach ($stores->groupBy('provider_connection_id') as $connectionId => $held) {
            $connection = ProviderConnection::withoutGlobalScopes()->find($connectionId);

            // Only a working connection is moved: a revoked, disconnected or already-errored one keeps what it says.
            if ($connection === null || $connection->status !== 'connected') {
                continue;
            }

            $sharesTheToken = ExternalAccount::withoutGlobalScopes()
                ->where('provider_connection_id', $connection->getKey())
                ->where('account_type', 'store')
                ->where('status', 'active')
                ->where('external_id', '!=', $storeId)
                ->exists();

            if ($sharesTheToken) {
                Log::info('zid.app_uninstalled.connection_kept', ['connection' => $connection->getKey(), 'store' => $storeId]);

                continue;
            }

            $name = trim((string) ($held->first()?->name ?? ''));

            app(TokenVault::class)->markError(
                $connection,
                'The app was uninstalled from the Zid store'.($name === '' ? '' : ' '.$name).' (app.market.application.uninstall), '
                .'so its authorisation no longer works. Reconnect the store to resume reading it.',
            );
        }
    }
}
