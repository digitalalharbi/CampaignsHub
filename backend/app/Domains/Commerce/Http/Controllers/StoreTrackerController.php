<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Http\Controllers;

use App\Domains\Commerce\Models\StoreTouch;
use App\Domains\Commerce\Tracking\StoreTrackerKey;
use App\Domains\Commerce\ValueObjects\Attribution;
use App\Domains\Integrations\Models\ExternalAccount;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Routing\Controller;
use Illuminate\Support\Carbon;

/**
 * STORE-TRAIL-001 (Owner 2026-12-20) — the receiving end of the store's own first-party script.
 *
 * PUBLIC and throttled, because a storefront's visitor has no session here. What makes that safe: the key names a store and carries a
 * signature ({@see StoreTrackerKey}); only the allow-listed fields are read and each is bounded; a landing address is cut to its
 * path (a query string can hold anything, an e-mail among it); no phone, e-mail, name or IP is read or stored; a repeated delivery
 * with the same `id` changes nothing; and the answer is always an empty 204, so the endpoint reveals nothing to a prober.
 */
final class StoreTrackerController extends Controller
{
    private const MAX_EVENTS = 20;

    private const KINDS = ['visit', 'order', 'identify', 'cart', 'checkout'];

    public function collect(Request $request, string $key): Response
    {
        $empty = response()->noContent()->header('Access-Control-Allow-Origin', '*');

        $accountId = StoreTrackerKey::accountOf($key);
        $account = $accountId === null ? null : ExternalAccount::withoutGlobalScopes()->whereKey($accountId)->whereIn('provider', ['salla', 'zid'])->first();
        if ($account === null) {
            return $empty;
        }

        $this->recordAll($request, $account);

        return $empty;
    }

    /**
     * SALLA-SNIPPET-001 — the script as the CampaignsHub app's snippet loads it on every Salla store that installed the app, with no
     * key. The store is named by its Salla id and its events are kept only when the browser sent them from that store's own domain
     * (Origin, else Referer): a page elsewhere cannot write touches against a store by naming its id. A store whose domain is not
     * known yet is not written to. Always the same empty 204.
     */
    public function collectSalla(Request $request, string $storeId): Response
    {
        $empty = response()->noContent()->header('Access-Control-Allow-Origin', '*');

        $from = self::domainOf((string) ($request->headers->get('Origin') ?: $request->headers->get('Referer') ?: ''));
        if ($from === null) {
            return $empty;
        }

        $account = ExternalAccount::withoutGlobalScopes()
            ->where('provider', 'salla')->where('external_id', $storeId)
            ->orderByDesc('updated_at')->get()
            ->first(fn (ExternalAccount $a): bool => self::domainOf((string) ($a->metadata['domain'] ?? '')) === $from);
        if ($account === null) {
            return $empty;
        }

        $this->recordAll($request, $account);

        return $empty;
    }

    private function recordAll(Request $request, ExternalAccount $account): void
    {
        // `sendBeacon` and a no-cors `fetch` can only send text/plain, so the body is read as raw JSON whatever the header says.
        $body = json_decode(mb_substr((string) $request->getContent(), 0, 40000), true);
        $events = is_array($body) ? (array_is_list($body) ? $body : [$body]) : [];

        foreach (array_slice($events, 0, self::MAX_EVENTS) as $event) {
            if (is_array($event)) {
                $this->record($account, $event);
            }
        }
    }

    /** A domain as a bare lower-case host without «www.» («https://www.Shop.sa/x» → «shop.sa»), or null. */
    private static function domainOf(string $value): ?string
    {
        $value = trim($value);
        if ($value === '') {
            return null;
        }
        $host = parse_url(str_contains($value, '://') ? $value : 'https://'.$value, PHP_URL_HOST);
        if (! is_string($host) || $host === '') {
            return null;
        }
        $host = strtolower($host);

        return str_starts_with($host, 'www.') ? substr($host, 4) : $host;
    }

    /** @param  array<string,mixed>  $event */
    private function record(ExternalAccount $account, array $event): void
    {
        $id = $this->text($event['id'] ?? null, 64);
        $visitor = $this->text($event['v'] ?? null, 48);
        // STORE-JOURNEY-001 — a shopper's steps beside the visit and the order; anything else is a visit.
        $kind = in_array($event['k'] ?? null, self::KINDS, true) ? (string) $event['k'] : 'visit';
        $order = $kind === 'order' ? $this->text($event['o'] ?? null, 64) : null;
        $customer = $this->text($event['c'] ?? null, 64);
        $cart = $this->text($event['ca'] ?? null, 64);
        if ($id === null || $visitor === null || ($kind === 'order' && $order === null) || ($kind === 'identify' && $customer === null)) {
            return;
        }

        $at = isset($event['t']) && is_numeric($event['t']) ? Carbon::createFromTimestampMs((int) $event['t']) : Carbon::now();
        // A clock far from ours is the visitor's device, not a fact: out-of-range moments are taken as «now».
        if ($at->gt(Carbon::now()->addMinutes(10)) || $at->lt(Carbon::now()->subDays(45))) {
            $at = Carbon::now();
        }

        $landing = $this->text($event['u'] ?? null, 2000);
        $read = Attribution::read(is_array($event['utm'] ?? null) ? $event['utm'] : [], $landing, null);

        // A visit that carries no ad evidence is not worth a row; an order event always is (it is what joins the visitor to the order).
        if ($kind === 'visit' && $read->source === null && $read->campaign === null && $read->clickId === null) {
            return;
        }

        StoreTouch::query()->firstOrCreate(
            ['external_account_id' => $account->getKey(), 'event_key' => $id],
            [
                'tenant_id' => $account->tenant_id,
                'kind' => $kind,
                'visitor_id' => $visitor,
                'order_external_id' => $order,
                'occurred_at' => $at,
                'utm_source' => $read->source,
                'utm_medium' => $read->medium,
                'utm_campaign' => $read->campaign,
                'utm_content' => $read->content,
                'utm_term' => $read->term,
                'click_id' => $read->clickId,
                'click_id_provider' => $read->clickIdProvider,
                'landing_path' => $this->path($landing),
                'referrer_host' => $this->host($this->text($event['r'] ?? null, 2000)),
                'customer_external_id' => $customer,
                'cart_external_id' => $cart,
            ] + ($kind === 'order' ? $this->purchase($event) : []),
        );
    }

    /**
     * TRACKER-ORDER-LEDGER-001 — the purchase as the storefront announced it: a value that is a positive number under a ceiling,
     * a three-letter currency, a coupon code and an item count. Anything else is dropped, never guessed.
     *
     * @param  array<string,mixed>  $event
     * @return array<string, mixed>
     */
    private function purchase(array $event): array
    {
        $value = $event['val'] ?? null;
        $currency = is_string($event['cur'] ?? null) ? strtoupper(trim($event['cur'])) : null;
        $items = $event['n'] ?? null;

        return [
            'order_value' => is_numeric($value) && (float) $value >= 0 && (float) $value < 1e9 ? round((float) $value, 2) : null,
            'order_currency' => $currency !== null && preg_match('/^[A-Z]{3}$/', $currency) === 1 ? $currency : null,
            'coupon' => $this->text($event['cp'] ?? null, 64),
            'item_count' => is_numeric($items) && (int) $items > 0 && (int) $items < 10000 ? (int) $items : null,
        ];
    }

    private function text(mixed $value, int $max): ?string
    {
        if (! is_string($value) && ! is_int($value)) {
            return null;
        }
        $value = trim((string) $value);

        return $value === '' ? null : mb_substr($value, 0, $max);
    }

    private function path(?string $url): ?string
    {
        if ($url === null) {
            return null;
        }
        $path = parse_url($url, PHP_URL_PATH);

        return is_string($path) && $path !== '' ? mb_substr($path, 0, 300) : '/';
    }

    private function host(?string $url): ?string
    {
        $host = $url === null ? null : parse_url($url, PHP_URL_HOST);

        return is_string($host) && $host !== '' ? mb_substr(strtolower($host), 0, 190) : null;
    }
}
