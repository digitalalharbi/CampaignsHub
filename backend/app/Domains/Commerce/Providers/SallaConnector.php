<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Providers;

use App\Domains\Commerce\Exceptions\StoreAuthorisationRefused;
use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\ValueObjects\Attribution;
use Carbon\CarbonImmutable;

/**
 * Salla Admin API v2 (`api.salla.dev/admin/v2`).
 *
 * Two things shape everything below. Money arrives as `{ "amount": 199.5, "currency": "SAR" }` rather
 * than a number, so every total goes through `money()` — reading `amounts.total` as a float yields
 * zero, silently, for every order. And pagination is `pagination.currentPage / totalPages`, so a
 * single-page read would quietly report a busy store's first fifteen orders as its whole month.
 *
 * Awaiting credentials on this install: no app is registered with Salla here, and every response the
 * tests exercise is faked — which proves this parsing and says nothing about their API.
 */
final class SallaConnector extends ApiCommerceConnector
{
    /** Salla refuses a larger page; asking for more returns the default rather than an error. */
    /** Order-details reads per sync — Salla no longer expands items into the list. */
    private const MAX_DETAIL_CALLS = 500;

    /** Seconds one sync may spend on order details (STORE-SYNC-BOUNDED-001); the worker's timeout is 900. */
    private const DETAIL_SECONDS = 360;

    private const PER_PAGE = 30;

    /** A stop the paginator cannot pass, so a broken `totalPages` cannot spin a worker for ever. */
    private const MAX_PAGES = 60;

    protected function platform(): string
    {
        return 'salla';
    }

    public function fetchStores(): array
    {
        $body = $this->read($this->api()->get($this->url('store/info')), 'store information');

        /** @var array<string,mixed> $store */
        $store = (array) ($body['data'] ?? []);

        if (($store['id'] ?? null) === null) {
            return [];
        }

        return [[
            'external_id' => (string) $store['id'],
            // SALLA-SYNC-RUN-001 — a store Salla sends with an empty name (a demo store does) is named by
            // its domain, then by its id; an empty string is not a name and left the card blank.
            'name' => self::nameOf($store),
            'domain' => $this->str($store['domain'] ?? null),
            'currency' => $this->str($store['currency'] ?? null),
            'timezone' => $this->str($store['timezone'] ?? null),
            'status' => $this->str($store['status'] ?? null) ?? 'active',
            'plan' => $this->str($store['plan'] ?? null),
            'raw' => $store,
        ]];
    }

    /** @param  array<string,mixed>  $store */
    private static function nameOf(array $store): string
    {
        $name = self::str($store['name'] ?? null) ?? '';
        if ($name !== '') {
            return $name;
        }

        $host = is_string($store['domain'] ?? null) ? (string) parse_url((string) $store['domain'], PHP_URL_HOST) : '';
        if ($host === '' && is_string($store['domain'] ?? null)) {
            $host = trim((string) $store['domain']);
        }

        return $host !== '' ? $host : 'Salla store '.$store['id'];
    }

    protected function fetchProducts(string $storeId): array
    {
        $products = [];

        foreach ($this->pages('products', ['per_page' => self::PER_PAGE], 'products') as $p) {
            if (($p['id'] ?? null) === null) {
                continue;
            }

            $products[] = [
                'external_id' => (string) $p['id'],
                'name' => (string) ($p['name'] ?? $p['id']),
                'sku' => $this->str($p['sku'] ?? null),
                'status' => $this->str($p['status'] ?? null) ?? 'active',
                'price' => $this->money($p['price'] ?? null),
                'currency' => $this->currency($p['price'] ?? null),
                'quantity' => isset($p['quantity']) ? (int) $p['quantity'] : null,
                'category' => $this->firstCategory($p['categories'] ?? null),
                'url' => $this->str($p['urls']['customer'] ?? null),
                'image_url' => $this->str($p['main_image'] ?? null),
                'raw' => (array) $p,
            ];
        }

        return $products;
    }

    protected function fetchOrders(string $storeId, string $from, string $to): array
    {
        $orders = [];

        /*
         * SALLA-ORDERS-EXPANDED-001 — Production refused every orders page with «Please remove expanded from the
         * request parameters, as it has been deprecated.» The list is asked plainly; an order whose list row
         * carries no items is read once more from its own details endpoint, which is where Salla keeps them now.
         * Capped per sync so a large store cannot turn one page into thousands of calls.
         */
        $detailCalls = 0;
        $detailsStopped = false;
        // STORE-SYNC-BOUNDED-001 — the details have a time budget as well as a count, so one sync always finishes inside
        // the worker's timeout. Orders left unread keep their list source and are read by the next sync (`source_read_at`).
        $detailsUntil = microtime(true) + self::DETAIL_SECONDS;
        $listed = array_values(array_filter($this->ordersByDay($from, $to), static fn (array $o): bool => ($o['id'] ?? null) !== null));
        $sourceKnown = $this->ordersWithSourceRead(array_map(static fn (array $o): string => (string) $o['id'], $listed));
        $withLines = $this->ordersWithLines(array_map(static fn (array $o): string => (string) $o['id'], $listed));

        foreach ($listed as $o) {
            /*
             * SALLA-ORDER-AMOUNTS-001 — a list row that carries no money block (or no total in it) is read once more from
             * the order's own details, the same way a row with no items is: an order must never land with a zero total.
             *
             * SALLA-ORDER-SOURCE-001 (Owner 2026-12-22, «كل الاعلانات فيها utm لكن ليش ما تسجل») — Salla's order LIST carries
             * no `source_details`; only the order's details do. A row that held items and a total was never read further, so
             * every UTM Salla recorded was dropped and 1,801 orders read «غير معروف». An order is now read once from its
             * details until its source has been read (`source_read_at`), then never again for that.
             */
            $hasMoney = is_array($o['total'] ?? null) || (is_array($o['amounts'] ?? null) && is_array($o['amounts']['total'] ?? null));
            $hasSource = is_array($o['source_details'] ?? null);
            // SALLA-ORDER-LINES-001 — a row with no items asks for the details only until the order's lines are read.
            $needsDetail = (! array_key_exists('items', $o) && ! isset($withLines[(string) $o['id']])) || ! $hasMoney || (! $hasSource && ! isset($sourceKnown[(string) $o['id']]));
            if ($needsDetail && ! $detailsStopped && $detailCalls < self::MAX_DETAIL_CALLS && microtime(true) < $detailsUntil) {
                $detailCalls++;
                try {
                    $detail = $this->read($this->api()->get($this->url('orders/'.rawurlencode((string) $o['id']))), 'order details');
                    if (is_array($detail['data'] ?? null)) {
                        $o = $detail['data'] + $o;
                        $hasSource = is_array($o['source_details'] ?? null);
                    }
                } catch (StoreAuthorisationRefused $e) {
                    throw $e;
                } catch (\Exception) {
                    // A refused or throttled details read stops the details for this sweep; the list rows still land, and
                    // the orders left unread keep the source they already hold until the next sweep reads them.
                    $detailsStopped = true;
                }
            }
            // SALLA-ORDER-LINES-001 — an order with no line stored whose row carries none Salla names is asked for its lines once,
            // inside the same budget; a later sweep finds the lines stored and never asks again.
            if (! isset($withLines[(string) $o['id']]) && $this->items($o['items'] ?? null) === [] && ! $detailsStopped
                && $detailCalls < self::MAX_DETAIL_CALLS && microtime(true) < $detailsUntil) {
                $detailCalls++;
                $lines = $this->linesOf((string) $o['id']);
                if ($lines === null) {
                    $detailsStopped = true;
                } else {
                    $o['items'] = $lines;
                    $o['__lines_read'] = true;
                }
            }

            $orders[] = $this->normalise($o, $hasSource);
        }

        return $orders;
    }

    /**
     * One Salla order row in the shape {@see ImportStoreData::orders()} files, from a list row or from the order's details.
     *
     * @param  array<string,mixed>  $o
     * @return array<string,mixed>
     */
    private function normalise(array $o, bool $hasSource): array
    {
        /** @var array<string,mixed> $amounts */
        $amounts = (array) ($o['amounts'] ?? []);
        // SALLA-ORDER-AMOUNTS-001 — the totals Salla states at the top of the row stand in for a missing money block.
        foreach (['total', 'sub_total', 'shipping_cost', 'tax', 'discounts'] as $key) {
            if (! is_array($amounts[$key] ?? null) && is_array($o[$key] ?? null)) {
                $amounts[$key] = $o[$key];
            }
        }
        /** @var array<string,mixed> $customer */
        $customer = (array) ($o['customer'] ?? []);

        return [
            'external_id' => (string) $o['id'],
            'reference' => $this->str($o['reference_id'] ?? null),
            'status' => $this->statusSlug($o['status'] ?? null),
            // Salla states the payment side separately from the fulfilment side.
            'payment_status' => $this->str($o['payment_method'] ?? null),
            'placed_at' => $this->date($o['date'] ?? null),
            // SALLA-CANCELLED-001: a cancelled or returned order leaves the live count. Salla states it in the status,
            // never as a date of its own, so the order's last change stands for when it happened.
            'cancelled_at' => in_array($this->statusSlug($o['status'] ?? null), self::VOIDED_STATUSES, true)
                ? ($this->date($o['updated_at'] ?? null) ?? $this->date($o['date'] ?? null))
                : null,
            'currency' => $this->currency($amounts['total'] ?? null),
            // SALLA-REREAD-KEEPS-AMOUNTS-001 — Salla's order LIST states the total only; the breakdown is in the order's
            // details. A re-read from the list must not blank the shipping, tax and discounts a details read stored, so a
            // part the row does not carry is left out of the row, and the import keeps what it holds.
            ...array_filter([
                'subtotal' => array_key_exists('sub_total', $amounts) ? $this->money($amounts['sub_total']) : false,
                'shipping_total' => array_key_exists('shipping_cost', $amounts) ? $this->money($amounts['shipping_cost']) : false,
                'tax_total' => array_key_exists('tax', $amounts) ? $this->money($amounts['tax']) : false,
                'discount_total' => array_key_exists('discounts', $amounts) ? $this->money($amounts['discounts']) : false,
            ], static fn ($v): bool => $v !== false),
            'total' => $this->money($amounts['total'] ?? null),
            'customer' => ($customer['id'] ?? null) === null ? null : [
                'external_id' => (string) $customer['id'],
                'name' => trim(($this->str($customer['first_name'] ?? null) ?? '').' '.($this->str($customer['last_name'] ?? null) ?? '')) ?: null,
                'email' => $this->str($customer['email'] ?? null),
                'phone' => $this->str($customer['mobile'] ?? null),
                'city' => $this->str($customer['city'] ?? null),
                'country' => $this->str($customer['country'] ?? null),
            ],
            'items' => $this->items($o['items'] ?? null),
            // Without its details the row says nothing about its source: the stored source is kept, never blanked.
            // A list row that states a source of its own (an older payload shape) is still read, without the stamp.
            'attribution' => $hasSource || $this->rowStatesSource($o) ? $this->attributionOf($o) : null,
            'source_read' => $hasSource ? true : ($this->rowStatesSource($o) ? null : false),
            'lines_read' => ($o['__lines_read'] ?? false) === true || $this->items($o['items'] ?? null) !== [],
            'raw' => array_diff_key((array) $o, ['__lines_read' => true]),
        ];
    }

    /**
     * SALLA-SOURCE-BACKLOG-001 (Owner 2026-12-22: «قراءة مصدر كل طلب … خلّها مهمة خلفية منفصلة تكمل لين تغطي كل الطلبات»).
     *
     * The named orders read from their own details, where Salla keeps `source_details`, one call an order. A sweep reads at most
     * {@see MAX_DETAIL_CALLS} details, so a store with thousands of orders left most of its older ones unread; this is the read a
     * background job (and a new order's webhook) asks for, order by order. A refused or throttled call stops the batch and says so:
     * the orders after it stay unread and are asked again next time. An order Salla no longer has is skipped.
     *
     * @param  list<string>  $externalIds
     * @return array{rows: list<array<string,mixed>>, stopped: bool}
     */
    public function ordersFromDetails(array $externalIds): array
    {
        $rows = [];
        foreach (array_values(array_unique(array_filter($externalIds, static fn (string $id): bool => $id !== ''))) as $id) {
            try {
                $detail = $this->read($this->api()->get($this->url('orders/'.rawurlencode($id))), 'order details');
            } catch (StoreAuthorisationRefused $e) {
                throw $e;
            } catch (\Exception) {
                return ['rows' => $rows, 'stopped' => true];
            }
            $o = $detail['data'] ?? null;
            if (! is_array($o) || ($o['id'] ?? null) === null) {
                continue;
            }
            // SALLA-ORDER-LINES-001 — the order's lines, when its details name none Salla gives an id to.
            if ($this->items($o['items'] ?? null) === []) {
                $lines = $this->linesOf((string) $o['id']);
                if ($lines === null) {
                    $rows[] = $this->normalise($o, is_array($o['source_details'] ?? null));

                    return ['rows' => $rows, 'stopped' => true];
                }
                $o['items'] = $lines;
                $o['__lines_read'] = true;
            }
            $rows[] = $this->normalise($o, is_array($o['source_details'] ?? null));
        }

        return ['rows' => $rows, 'stopped' => false];
    }

    /**
     * SALLA-ORDER-LINES-001 (Owner 2026-12-23, «وش المنتجات آلي تم طلبها من الاعلانات … مطابق لرقم اكيد 100%»). Salla keeps an order's
     * lines behind their own endpoint (`GET orders/items?order_id=`, scope `orders.read`); neither the list nor every details answer
     * carries them with their ids, so Karam Alnakhil's 5,650 December orders landed with no line at all. Null when Salla refused or
     * throttled the read (the caller stops asking for this run); an empty list when the order has no line.
     *
     * @return list<array<string,mixed>>|null
     */
    private function linesOf(string $orderId): ?array
    {
        try {
            $body = $this->read($this->api()->get($this->url('orders/items'), ['order_id' => $orderId]), 'order items');
        } catch (StoreAuthorisationRefused $e) {
            throw $e;
        } catch (\Exception) {
            return null;
        }
        $data = $body['data'] ?? null;

        return is_array($data) ? array_values(array_filter($data, 'is_array')) : [];
    }

    /**
     * The orders of this connection whose lines were read, or that already hold one (SALLA-ORDER-LINES-001).
     *
     * @param  list<string>  $externalIds
     * @return array<string,true>
     */
    private function ordersWithLines(array $externalIds): array
    {
        if ($externalIds === [] || $this->connection === null) {
            return [];
        }

        $known = [];
        foreach (array_chunk($externalIds, 500) as $chunk) {
            CommerceOrder::withoutGlobalScopes()
                ->where('tenant_id', $this->connection->tenant_id)
                ->where('provider', 'salla')
                ->whereIn('external_id', $chunk)
                ->where(static fn ($q) => $q->whereNotNull('lines_read_at')->orWhereHas('items', static fn ($i) => $i->withoutGlobalScopes()))
                ->pluck('external_id')
                ->each(function (mixed $id) use (&$known): void {
                    $known[(string) $id] = true;
                });
        }

        return $known;
    }

    /** @param  array<string,mixed>  $row */
    private function rowStatesSource(array $row): bool
    {
        return is_array($row['source'] ?? null) || is_array($row['utm'] ?? null) || is_string($row['landing_page'] ?? null)
            || is_array($row['coupon'] ?? null) || is_string($row['coupon'] ?? null) || is_string($row['coupon_code'] ?? null);
    }

    /**
     * The orders of this connection whose source was already read from their details (SALLA-ORDER-SOURCE-001).
     *
     * @param  list<string>  $externalIds
     * @return array<string,true>
     */
    private function ordersWithSourceRead(array $externalIds): array
    {
        if ($externalIds === [] || $this->connection === null) {
            return [];
        }

        $known = [];
        foreach (array_chunk($externalIds, 500) as $chunk) {
            CommerceOrder::withoutGlobalScopes()
                ->where('tenant_id', $this->connection->tenant_id)
                ->where('provider', 'salla')
                ->whereIn('external_id', $chunk)
                ->whereNotNull('source_read_at')
                // SALLA-REREAD-KEEPS-AMOUNTS-001 — an order whose breakdown a list re-read blanked is read from its details again.
                ->whereNotNull('original_subtotal')
                ->pluck('external_id')
                ->each(function (mixed $id) use (&$known): void {
                    $known[(string) $id] = true;
                });
        }

        return $known;
    }

    protected function fetchCustomers(string $storeId, string $from, string $to): array
    {
        $customers = [];

        $cut = false;
        $start = $this->startPage('customers');
        $listed = $this->pages('customers', ['per_page' => self::PER_PAGE], 'customers', $cut, $start);
        $this->rememberNextPage('customers', $cut ? $start + self::MAX_PAGES : null);

        foreach ($listed as $c) {
            if (($c['id'] ?? null) === null) {
                continue;
            }

            $customers[] = [
                'external_id' => (string) $c['id'],
                'name' => trim(($this->str($c['first_name'] ?? null) ?? '').' '.($this->str($c['last_name'] ?? null) ?? '')) ?: null,
                'email' => $this->str($c['email'] ?? null),
                'phone' => $this->str($c['mobile'] ?? null),
                'city' => $this->str($c['city'] ?? null),
                'country' => $this->str($c['country'] ?? null),
                'orders_count' => isset($c['orders_count']) ? (int) $c['orders_count'] : null,
                'total_spent' => $this->money($c['total_spent'] ?? null),
                'first_seen_at' => $this->date($c['created_at'] ?? null),
                'raw' => (array) $c,
            ];
        }

        return $customers;
    }

    protected function fetchAbandonedCarts(string $storeId, string $from, string $to): array
    {
        $carts = [];

        $cut = false;
        $start = $this->startPage('abandoned_carts');
        $listed = $this->pages('carts/abandoned', ['per_page' => self::PER_PAGE], 'abandoned carts', $cut, $start);
        $this->rememberNextPage('abandoned_carts', $cut ? $start + self::MAX_PAGES : null);

        foreach ($listed as $c) {
            if (($c['id'] ?? null) === null) {
                continue;
            }

            /** @var array<string,mixed> $customer */
            $customer = (array) ($c['customer'] ?? []);

            $carts[] = [
                'external_id' => (string) $c['id'],
                'abandoned_at' => $this->date($c['created_at'] ?? $c['updated_at'] ?? null),
                'currency' => $this->currency($c['total'] ?? null),
                'total' => $this->money($c['total'] ?? null),
                'items_count' => isset($c['items']) && is_array($c['items']) ? count($c['items']) : null,
                'customer_external_id' => ($customer['id'] ?? null) === null ? null : (string) $customer['id'],
                'customer_email' => $this->str($customer['email'] ?? null),
                'checkout_url' => $this->str($c['checkout_url'] ?? null),
                'attribution' => $this->attributionOf($c),
                'raw' => (array) $c,
            ];
        }

        return $carts;
    }

    /**
     * SALLA-ORDERS-BY-DAY-001 (Owner 2026-12-22: «تقارير سلة 5,500 طلب والمزامنة تعطي 1,800»).
     *
     * Salla answers at most 30 orders a page (`per_page` above 30 falls back), newest first, and the paginator stops at
     * MAX_PAGES. One read of a whole window was therefore 60 × 30 = 1,800 orders, the newest ones, and every older day of
     * the window was silently missing: Karam Alnakhil's ledger began on 9 Dec with 1,832 orders. The window is now read one
     * merchant day at a time whenever the whole-window read reaches the page cap, each day walked to its last page, so no
     * day is cut by another day's volume. A window of one page stays one read; a longer window of several days is always
     * read day by day (SALLA-ORDERS-EVERY-DAY-001).
     *
     * @return list<array<string,mixed>>
     */
    private function ordersByDay(string $from, string $to): array
    {
        // STORE-SYNC-BOUNDED-001 — page 1 says whether the window holds more than one page.
        $more = false;
        $reported = null;
        $first = $this->pages('orders', ['per_page' => self::PER_PAGE, 'from_date' => $from, 'to_date' => $to], 'orders', $more, maxPages: 1, reported: $reported);
        if (! $more) {
            // STORE-READ-COMPLETE-001 — one page holds the whole window: each day's count is what that page carried for it.
            if ($reported !== null && $reported === count($first)) {
                $this->countByDay($first, $from, $to);
            }

            return $first;
        }
        /*
         * SALLA-ORDERS-EVERY-DAY-001 — a window of several days that holds more than one page is read one day at a time, never as
         * one listing: on Production the weekly listing of Karam Alnakhil's store landed about half of each day's orders, while
         * the same store's single day landed whole (8 Dec: 261). A one-day window is read as it is.
         */
        if ($from === $to) {
            $reported = null;
            $rows = $this->pages('orders', ['per_page' => self::PER_PAGE, 'from_date' => $from, 'to_date' => $to], 'orders', reported: $reported);
            if ($reported !== null) {
                $this->dayTotals[$from] = $reported;
            }

            return $rows;
        }

        $rows = [];
        $seen = [];
        $day = CarbonImmutable::parse($from)->startOfDay();
        $last = CarbonImmutable::parse($to)->startOfDay();

        for ($i = 0; $day->lte($last) && $i < 400; $day = $day->addDay(), $i++) {
            $date = $day->toDateString();
            $reported = null;
            $truncated = false;
            foreach ($this->pages('orders', ['per_page' => self::PER_PAGE, 'from_date' => $date, 'to_date' => $date], 'orders', $truncated, reported: $reported) as $row) {
                $id = (string) ($row['id'] ?? '');
                if ($id !== '' && isset($seen[$id])) {
                    continue;
                }
                $seen[$id] = true;
                $rows[] = $row;
            }
            if ($reported !== null) {
                $this->dayTotals[$date] = $reported;
            }
        }

        return $rows;
    }

    /**
     * STORE-READ-COMPLETE-001 — a window whose single page held every order: the count of each day is the rows of that day, and a day
     * with none is a zero the store itself confirmed.
     *
     * @param  list<array<string,mixed>>  $rows
     */
    private function countByDay(array $rows, string $from, string $to): void
    {
        $counts = [];
        for ($day = CarbonImmutable::parse($from)->startOfDay(), $i = 0; $day->lte(CarbonImmutable::parse($to)->startOfDay()) && $i < 400; $day = $day->addDay(), $i++) {
            $counts[$day->toDateString()] = 0;
        }
        foreach ($rows as $row) {
            $date = substr((string) ($row['date']['date'] ?? ''), 0, 10);
            if (isset($counts[$date])) {
                $counts[$date]++;
            }
        }
        foreach ($counts as $date => $n) {
            $this->dayTotals[$date] = $n;
        }
    }

    // ── Salla's own shapes ────────────────────────────────────────────────────────────────────

    /**
     * Walk `pagination.currentPage → totalPages`.
     *
     * Reading only the first page is the failure that looks like success: a store with four hundred
     * orders reports fifty, every figure downstream is a fifth of the truth, and nothing anywhere
     * errors. The hard page cap is a second guard — a provider that returns a nonsensical
     * `totalPages` should cost one worker a minute, not an afternoon.
     *
     * @param  array<string,mixed>  $query
     * @return list<array<string,mixed>>
     */
    private function pages(string $path, array $query, string $what, bool &$truncated = false, int $startPage = 1, int $maxPages = self::MAX_PAGES, int &$totalPages = 0, ?int &$reported = null): array
    {
        $rows = [];
        $page = max(1, $startPage);
        $last = $page + max(1, min($maxPages, self::MAX_PAGES)) - 1;

        $perPage = (int) ($query['per_page'] ?? self::PER_PAGE);
        $seen = [];
        do {
            $body = $this->read($this->api()->get($this->url($path), [...$query, 'page' => $page]), $what);

            $fresh = 0;
            $count = 0;
            foreach ((array) ($body['data'] ?? []) as $row) {
                if (! is_array($row)) {
                    continue;
                }
                $count++;
                $id = isset($row['id']) ? (string) $row['id'] : null;
                if ($id !== null && isset($seen[$id])) {
                    continue;
                }
                if ($id !== null) {
                    $seen[$id] = true;
                }
                $fresh++;
                $rows[] = $row;
            }

            $total = (int) ($body['pagination']['totalPages'] ?? 1);
            // STORE-READ-COMPLETE-001 — the count the listing says it holds, read once from its first page.
            if ($reported === null && isset($body['pagination']['total']) && is_numeric($body['pagination']['total'])) {
                $reported = (int) $body['pagination']['total'];
            }
            /*
             * SALLA-PAGES-FULL-001 (Owner 2026-12-22: «المتجر 5,500 والربط مع سلة يقول 1,800») — Production: after the reads were
             * cut into weeks, a single day (8 Dec) landed whole with 261 orders while the week beside it landed about half of its
             * days. `totalPages` is not trusted to end the walk: a page that came back FULL is followed by the next one, and the walk
             * ends on a short or empty page, on a page with nothing new (a provider that repeats its last page), or at the cap.
             */
            $more = $page < $total || ($count >= $perPage && $fresh > 0);
            $page++;
        } while ($more && $page <= $last);
        $truncated = $more;
        $totalPages = max($total, $page - 1);

        return $rows;
    }

    /**
     * The attribution Salla passed through, and nothing more.
     *
     * Salla has no guaranteed attribution object on an order. When the merchant's storefront preserved
     * the landing URL it is there to parse; when it did not, this returns an empty attribution and the
     * order is honestly «مصدر غير معروف». Inferring a campaign from the referrer domain would turn
     * somebody who typed the address in into a paid conversion.
     *
     * @param  array<string,mixed>  $row
     */
    private function attributionOf(array $row): Attribution
    {
        /** @var array<string,mixed> $source */
        $source = is_array($row['source'] ?? null) ? $row['source'] : [];
        /*
         * STORE-SALLA-SOURCE-001 — Salla states the order's origin in `source_details` (its own `utm_*`, and a `type` /
         * `value` pair such as referral → snapchat.com or coupon → its code); `source` itself is the channel as a string
         * («store», «mobile_app»). Only what Salla wrote is read: a referral host becomes the referrer, nothing is guessed.
         *
         * @var array<string,mixed> $details
         */
        $details = is_array($row['source_details'] ?? null) ? $row['source_details'] : [];
        $type = is_string($details['type'] ?? null) ? strtolower(trim($details['type'])) : '';
        $value = is_string($details['value'] ?? null) ? trim($details['value']) : '';
        $detailUtm = array_filter(
            array_intersect_key($details, array_flip(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'])),
            static fn (mixed $v): bool => is_string($v) && trim($v) !== '',
        );
        $referrer = is_string($source['referrer'] ?? null) ? $source['referrer'] : null;
        if ($referrer === null && $value !== '' && in_array($type, ['referral', 'social', 'search', 'refer', 'website'], true)) {
            $referrer = str_contains($value, '://') ? $value : 'https://'.$value;
        }
        $detailCoupon = $type === 'coupon' && $value !== '' ? $value : null;

        return Attribution::read(
            explicit: [...$source, ...$detailUtm, ...(is_array($row['utm'] ?? null) ? $row['utm'] : [])],
            landingUrl: is_string($row['landing_page'] ?? null)
                ? $row['landing_page']
                : (is_string($source['landing_page'] ?? null) ? $source['landing_page'] : null),
            referrer: $referrer,
            // Salla carries the applied coupon as an object (`coupon.code`) or, on older payloads, a bare `coupon_code`.
            couponCode: is_array($row['coupon'] ?? null)
                ? (is_string($row['coupon']['code'] ?? null) ? $row['coupon']['code'] : null)
                : (is_string($row['coupon_code'] ?? null) ? $row['coupon_code'] : (is_string($row['coupon'] ?? null) ? $row['coupon'] : $detailCoupon)),
        );
    }

    /** @return list<array<string,mixed>> */
    private function items(mixed $items): array
    {
        if (! is_array($items)) {
            return [];
        }

        $rows = [];

        foreach ($items as $item) {
            if (! is_array($item) || ($item['id'] ?? null) === null) {
                continue;
            }

            $rows[] = [
                'external_id' => (string) $item['id'],
                'product_external_id' => $this->str($item['product']['id'] ?? null),
                'sku' => $this->str($item['sku'] ?? null),
                'name' => (string) ($item['name'] ?? $item['id']),
                'quantity' => (float) ($item['quantity'] ?? 1),
                'unit_price' => $this->money($item['amounts']['price_without_tax'] ?? $item['amounts']['total'] ?? null),
                'total' => $this->money($item['amounts']['total'] ?? null),
            ];
        }

        return $rows;
    }

    /** `{ amount: 199.5, currency: "SAR" }` — reading it as a float gives 0.0, for every order. */
    /**
     * SALLA-ORDER-AMOUNTS-002 — Salla's money shapes: `{amount, currency}`; the tax nests it once more
     * (`{percent, amount: {amount, currency}}`), which read as 1.0 for every order; and the discounts are a list of the
     * order's discounts, which read as nothing, so «total before discounts» could not be shown. A list is summed; a list
     * with no amount anywhere is null, never zero.
     */
    private function money(mixed $value): ?float
    {
        if (is_array($value) && array_is_list($value)) {
            $sum = null;
            foreach ($value as $entry) {
                $one = is_array($entry) ? ($this->money($entry['discount'] ?? null) ?? $this->money($entry['amount'] ?? null)) : $this->money($entry);
                if ($one !== null) {
                    $sum = ($sum ?? 0.0) + abs($one);
                }
            }

            return $sum === null && $value === [] ? 0.0 : $sum;
        }
        if (is_array($value)) {
            return array_key_exists('amount', $value) ? $this->money($value['amount']) : null;
        }

        return is_numeric($value) ? (float) $value : null;
    }

    private function currency(mixed $value): ?string
    {
        return is_array($value) ? $this->str($value['currency'] ?? null) : null;
    }

    /** Salla's canonical slugs for an order that did not stay sold: cancelled, or returned in full. */
    private const VOIDED_STATUSES = ['canceled', 'cancelled', 'restored'];

    private function statusSlug(mixed $status): string
    {
        if (is_array($status)) {
            return strtolower($this->str($status, ['slug', 'name']) ?? 'unknown');
        }

        return strtolower($this->str($status) ?? 'unknown');
    }

    /**
     * Salla wraps dates as `{ date: "2026-08-05 10:00:00.000000", timezone: "Asia/Riyadh" }`.
     *
     * ## The wrapper is passed through INTACT — COMMERCE-TZ-001
     *
     * This used to return the string and drop the zone, so `Carbon::parse()` downstream read a
     * merchant's wall clock in the application's own timezone: a sale made at 01:30 in Riyadh was
     * stored as 01:30 UTC, three hours adrift as an instant and wrong on every screen rendering a
     * time for anybody outside Riyadh.
     *
     * The zone belongs to the ROW, not to the store's current setting. A merchant who changed their
     * shop's timezone last month still has orders that were placed under the old one, and this
     * wrapper is the only thing that remembers which. {@see StoreTime} therefore takes the whole
     * object and prefers this zone over anything configured elsewhere.
     *
     * @return array{date: string, timezone: ?string}|string|null
     */
    private function date(mixed $value): array|string|null
    {
        if (is_array($value)) {
            $date = $this->str($value['date'] ?? null) ?? '';
            $zone = $this->str($value['timezone'] ?? null) ?? '';

            return $date === '' ? null : ['date' => $date, 'timezone' => $zone === '' ? null : $zone];
        }

        return is_string($value) && $value !== '' ? $value : null;
    }

    private function firstCategory(mixed $categories): ?string
    {
        if (! is_array($categories)) {
            return null;
        }

        foreach ($categories as $category) {
            if (is_array($category) && ($name = $this->str($category['name'] ?? null)) !== null) {
                return $name;
            }
        }

        return null;
    }
}
