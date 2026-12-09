<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Webhooks;

use App\Domains\Integrations\Catalogue\ProviderCatalogue;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationWebhookEvent;
use App\Domains\Integrations\Models\ProviderConnection;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * WEBHOOK-001 — record a verified delivery exactly once, and place it if we can.
 *
 * ## Insert first, work second
 *
 * The row goes in before anything is done with it, and the database's unique index on
 * `(provider, fingerprint)` is what makes a redelivery a no-op. Doing it the other way round — check,
 * then work, then record — leaves a window between the check and the record that is precisely when a
 * provider's retry storm arrives, and two workers both find "not seen yet".
 *
 * A duplicate is a SUCCESS, not an error. Meta retries for 36 hours until it receives a 2xx, so
 * answering an already-processed delivery with a failure keeps it retrying for a day and a half.
 *
 * ## The tenant is derived, never read from the payload
 *
 * A body that could name its own tenant is a body that could name somebody else's. The account id in
 * the payload is looked up against `external_accounts`, and the tenant comes off the row we already
 * hold. A delivery that matches nothing is kept as `unmatched` with a null tenant — evidence of a
 * webhook URL registered against an account nobody here has connected, which is a real
 * misconfiguration and is invisible if the payload is dropped.
 */
final class WebhookIngest
{
    /**
     * `accounts` is every copy of the named account this install holds — one per tenant that
     * authorised it — so the caller can hand each its own sync.
     *
     * @param  array<string,mixed>  $payload
     * @return array{event: IntegrationWebhookEvent, duplicate: bool, accounts: Collection<int, ExternalAccount>}
     */
    public function record(string $provider, string $rawBody, array $payload, bool $verified, ?string $app = null): array
    {
        $definition = ProviderCatalogue::get($provider);
        $externalId = $this->accountIdIn($payload);

        /*
         * ACCOUNT-SCOPE-ISOLATION-001 — every tenant holding the account, not the first row found.
         *
         * A provider sends ONE delivery per app for an event on an ad account, and nothing stops two
         * tenants — an agency and the advertiser it works for — each authorising the same account
         * under their own connection. This resolved `->first()` across every tenant in whatever order
         * Postgres returned the rows: the event was filed under an arbitrary one of them, and only
         * THAT tenant's copy was handed the sync the delivery exists to trigger. No row ever crossed a
         * tenant by it — the job fetches through the chosen copy's own connection into its own
         * project — but a lost trigger and a mis-attributed audit row are both wrong, and both were
         * decided by row order.
         *
         * When exactly one tenant holds the account the event is attributed to it as before. When
         * several do, the row names none of them: filing a delivery two tenants are entitled to under
         * one of them is a guess recorded as a fact.
         */
        $accounts = $this->accountsFor($definition->key, $payload);

        // META-MULTI-APP-001 — a delivery on a per-app endpoint concerns only the accounts that app's connections hold.
        if ($app === 'saas') {
            $accounts = $accounts->filter(static fn (ExternalAccount $a): bool => ProviderConnection::withoutGlobalScopes()
                ->whereKey($a->provider_connection_id)->where('app_profile', 'saas')->exists())->values();
        }

        $account = $accounts->count() === 1 ? $accounts->first() : null;

        $connection = $account === null
            ? null
            : ProviderConnection::withoutGlobalScopes()->find($account->provider_connection_id);

        $attributes = [
            'provider' => $definition->key,
            'kind' => $definition->kind->value,
            'topic' => $this->topicIn($payload),
            'external_event_id' => $this->eventIdIn($payload),
            // A per-app endpoint salts the key with its app so the same body on two apps is two deliveries (64 chars either way).
            'fingerprint' => $app === null ? $this->fingerprint($payload, $rawBody) : hash('sha256', $app.'|'.$this->fingerprint($payload, $rawBody)),
            'tenant_id' => $account?->tenant_id ?? $connection?->tenant_id,
            'provider_connection_id' => $connection?->getKey(),
            'external_account_id' => $account?->getKey(),
            'payload' => WebhookEventFacts::redacted($payload),
            'signature_verified' => $verified,
            'status' => $accounts->isEmpty() ? 'unmatched' : 'received',
            'received_at' => Carbon::now(),
            // INTEG-WEBHOOK-ENGINE-001 — what the inbox needs to answer «what happened to this delivery».
            'verdict' => 'verified',
            'source' => 'webhook',
            'correlation_id' => $this->correlationId(),
            'event_time' => WebhookEventFacts::eventTime($payload),
            'entity_key' => WebhookEventFacts::entityKey($payload, $externalId, $this->topicIn($payload)),
        ];

        try {
            /*
             * Wrapped so the failure is scoped to a SAVEPOINT.
             *
             * Postgres aborts the entire transaction a failed statement was in, so catching the
             * violation and then querying leaves every subsequent statement refused with «current
             * transaction is aborted». Standalone that never bites, because the insert is its own
             * transaction — but the moment this is called inside one (a test's `RefreshDatabase`, or
             * any future consumer that wraps ingestion in a transaction) the recovery path is what
             * breaks. `DB::transaction` opens a savepoint when nested, so the rollback undoes the
             * failed insert and nothing else.
             */
            $event = DB::transaction(static fn () => IntegrationWebhookEvent::create($attributes));
        } catch (UniqueConstraintViolationException) {
            // Already recorded. The provider is retrying because our previous 2xx was lost, or two
            // deliveries raced; either way there is nothing left to do and this is a success.
            $existing = IntegrationWebhookEvent::query()
                ->where('provider', $attributes['provider'])
                ->where('fingerprint', $attributes['fingerprint'])
                ->firstOrFail();

            // INTEG-WEBHOOK-ENGINE-001 — the redelivery is recorded as a duplicate, not just swallowed.
            $existing->forceFill([
                'duplicate_count' => $existing->duplicate_count + 1,
                'last_duplicate_at' => Carbon::now(),
            ])->save();

            return ['event' => $existing, 'duplicate' => true, 'accounts' => new Collection];
        }

        return ['event' => $event, 'duplicate' => false, 'accounts' => $accounts];
    }

    /**
     * Every copy of the account a payload names, one per tenant that holds it (extracted so the worker
     * resolves the same set the receiver did; the lookup itself is unchanged).
     *
     * @param  array<string,mixed>  $payload
     * @return Collection<int, ExternalAccount>
     */
    public function accountsFor(string $provider, array $payload): Collection
    {
        $externalId = $this->accountIdIn($payload);

        return $externalId === null
            ? new Collection
            : ExternalAccount::withoutGlobalScopes()
                ->where('external_id', $externalId)
                ->where('provider', $provider)
                ->orderBy('id')
                ->get();
    }

    private function correlationId(): string
    {
        $id = request()->attributes->get('correlation_id');

        return is_string($id) && $id !== '' ? mb_substr($id, 0, 64) : (string) Str::uuid();
    }

    /**
     * What makes two deliveries the same delivery.
     *
     * The provider's own event id when there is one — that is what a retry preserves. A hash of the
     * raw body when there is not, which de-duplicates an identical redelivery and correctly treats a
     * genuinely different event as different.
     */
    private function fingerprint(array $payload, string $rawBody): string
    {
        $id = $this->eventIdIn($payload);

        return $id !== null ? hash('sha256', $id) : hash('sha256', $rawBody);
    }

    /** @param array<string,mixed> $payload */
    private function eventIdIn(array $payload): ?string
    {
        foreach (['event_id', 'id', 'merchant_event_id', 'delivery_id'] as $key) {
            $value = $payload[$key] ?? null;

            if (is_string($value) && $value !== '') {
                return $value;
            }

            if (is_int($value)) {
                return (string) $value;
            }
        }

        return null;
    }

    /** @param array<string,mixed> $payload */
    private function topicIn(array $payload): ?string
    {
        // ZID-APP-EVENTS-001 — Zid's app events name themselves in `event_name` (`app.market.application.uninstall`).
        foreach (['event', 'event_name', 'topic', 'object', 'type'] as $key) {
            $value = $payload[$key] ?? null;

            if (is_string($value) && $value !== '') {
                return mb_substr($value, 0, 120);
            }
        }

        return null;
    }

    /**
     * The provider's own account/store identifier, wherever that provider puts it.
     *
     * Meta wraps its changes in `entry[].id`; Salla and Zid name the merchant at the top level. Only
     * these known shapes are read — a recursive search for anything that looks like an id would let a
     * crafted payload point a delivery at somebody else's account.
     *
     * @param  array<string,mixed>  $payload
     */
    public function accountIdIn(array $payload): ?string
    {
        foreach (['account_id', 'ad_account_id', 'merchant', 'store_id'] as $key) {
            $value = $payload[$key] ?? null;

            if (is_string($value) || is_int($value)) {
                return (string) $value;
            }
        }

        $entry = $payload['entry'][0]['id'] ?? null;

        return is_string($entry) || is_int($entry) ? (string) $entry : null;
    }
}
