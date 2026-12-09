<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Install;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Support\Carbon;

/**
 * ZID-SUBSCRIPTION-001 — Zid App Market lifecycle events (docs.zid.sa «App Events»).
 *
 * Zid names the event in `event_name` (not `event`) and the store in `store_id`. Every event shares
 * one payload shape: app_id, store_id, store_uuid, plan_name, status, start_date, end_date,
 * amount_paid, plan_type, plan_id, payment_date.
 *
 * Like Salla's, the status is recorded on the tenant that owns the store and does NOT cut access:
 * what an expired app subscription should entitle is a product decision, not an inference from an
 * event name. An event for a store this product does not know changes nothing.
 */
final class ZidSubscriptions
{
    private const PROVIDER = 'zid';

    /** Event name => recorded status. Every event Zid documents under `app.market.*` that concerns the plan or the install. */
    public const STATUS = [
        'app.market.application.authorized' => 'active',
        'app.market.application.install' => 'installed',
        'app.market.application.uninstall' => 'uninstalled',
        'app.market.subscription.active' => 'active',
        'app.market.subscription.renew' => 'active',
        'app.market.subscription.upgrade' => 'active',
        'app.market.subscription.warning' => 'warning',
        'app.market.subscription.suspended' => 'suspended',
        'app.market.subscription.expired' => 'expired',
        'app.market.subscription.refunded' => 'refunded',
    ];

    public static function handles(string $event): bool
    {
        return isset(self::STATUS[$event]);
    }

    /** @param  array<string,mixed>  $payload */
    public function on(array $payload, string $event): void
    {
        $status = self::STATUS[$event] ?? null;
        $store = $payload['store_id'] ?? null;
        if ($status === null || ! is_scalar($store) || (string) $store === '') {
            return;
        }

        $account = ExternalAccount::withoutGlobalScopes()
            ->where('provider', self::PROVIDER)
            ->where('account_type', 'store')
            ->where('external_id', (string) $store)
            ->whereNotNull('provider_connection_id')
            ->latest('updated_at')
            ->first();
        $connection = $account === null ? null : ProviderConnection::withoutGlobalScopes()->find($account->provider_connection_id);
        $tenant = $connection === null ? null : Tenant::withoutGlobalScopes()->find($connection->tenant_id);
        if ($tenant === null) {
            return;
        }

        $settings = (array) ($tenant->settings ?? []);
        $settings['zid_subscription'] = array_filter([
            'status' => $status,
            'event' => $event,
            'plan' => is_scalar($payload['plan_name'] ?? null) ? (string) $payload['plan_name'] : null,
            'plan_type' => is_scalar($payload['plan_type'] ?? null) ? (string) $payload['plan_type'] : null,
            'ends_at' => is_scalar($payload['end_date'] ?? null) ? (string) $payload['end_date'] : null,
            'at' => Carbon::now()->toIso8601String(),
        ], static fn ($v): bool => $v !== null);

        $tenant->forceFill([
            'settings' => $settings,
            'subscription_plan' => 'zid-'.($status === 'active' ? 'subscribed' : $status),
        ])->save();
    }
}
