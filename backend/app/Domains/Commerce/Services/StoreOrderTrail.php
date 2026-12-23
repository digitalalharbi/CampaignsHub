<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Services;

use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Commerce\Models\CommerceCustomer;
use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\Models\CommerceOrderItem;
use App\Domains\Commerce\Models\StoreTouch;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Services\AttributionTransparency;
use App\Domains\Metrics\Services\ReportingTimezone;
use App\Domains\Metrics\Settings\AttributionWindowPolicy;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Support\ReportReadMemo;
use App\Support\AdPlatforms;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * STORE-TRAIL-001 (Owner 2026-12-20) — each store order's trail: platform → campaign → ad group → ad, with the evidence behind it,
 * and why a platform's own claim differs from what the store can tie to it.
 *
 * ## Evidence, in the order it is trusted
 *
 *  1. the order row itself (what the store's payload held: UTM, a platform click id, a coupon) — the existing resolver's verdict;
 *  2. the store's first-party script ({@see StoreTouch}): the order id on the thank-you page joins the order to the visitor, and the
 *     visitor's last visit that carried ad evidence in the 30 days before the order fills only what the order row left EMPTY.
 *
 * The two never overrule each other: a click id from one platform on the order and another platform's in the visit is `contested`,
 * given to neither, never counted twice. Nothing is read from a fingerprint, a phone or an e-mail.
 *
 * ## Tiers (an order is in exactly one)
 *
 *  - `confirmed`  the platform is proven AND the campaign AND the ad were each matched exactly (an id, or an exact name);
 *  - `partial`    the platform is proven or named but the campaign or the ad is not matched;
 *  - `contested`  two platforms' evidence disagree;
 *  - `unknown`    no evidence of an ad platform — «غير معروف», never guessed into a platform, never called «direct».
 *
 * ## The difference from a platform's claim
 *
 * Each reason is measured from the orders (a count that exists), estimated (a count scaled by a stated share) or left unexplained.
 * Reasons are taken in that order and each is capped at what remains of the gap, so they never add up to more than the gap, and
 * what no reason covers is named `unexplained` and never spread over the others.
 */
final class StoreOrderTrail
{
    public const TIERS = ['confirmed', 'partial', 'contested', 'unknown'];

    private const LOOKBACK_DAYS = 30;

    public function __construct(
        private readonly ProjectOrders $orders,
        private readonly OrderAttributionResolver $resolver,
        private readonly OrderSourceEvidence $evidence,
        private readonly AttributionTransparency $transparency,
        private readonly ReportingTimezone $timezones,
    ) {}

    /**
     * @param  array<string,mixed>|null  $threeSources  the three-sources reading, when the caller already holds it
     * @return array<string,mixed>
     */
    public function build(string $tenantId, string $projectId, Carbon $from, Carbon $to, bool $excludeDemo = false, bool $withReference = false, int $limit = 40, ?array $threeSources = null, bool $withPrevious = false, bool $withProducts = true): array
    {
        // STORE-TRAIL-STORE-DAYS-001 (Owner 2026-12-22 22:28, «تحرى الدقة 100%») — the merchant's days, as the store's own figures
        // read them (StoreDepth): a UTC day left the first hours of the window's first day out, so the trail counted 81 orders fewer
        // than the store tab above it and read them as «not read yet».
        $window = $this->timezones->window($projectId, $from, $to);
        // STORE-TRAIL-LEAN-001 — read before the orders, so what it loads is released before they are.
        $three = $threeSources ?? $this->transparency->threeSources($tenantId, $projectId, $from, $to);

        $campaigns = ExternalCampaign::withoutGlobalScopes()->where('project_id', $projectId)->get(['id', 'external_id', 'name', 'provider', 'unified_campaign_id']);
        $adSets = ExternalAdSet::withoutGlobalScopes()->where('project_id', $projectId)->get(['id', 'external_id', 'name', 'external_campaign_id']);
        $ads = ExternalAd::withoutGlobalScopes()->where('project_id', $projectId)->get(['id', 'external_id', 'name', 'external_ad_set_id', 'external_campaign_id']);

        /*
         * STORE-TRAIL-LEAN-001 (Owner 2026-12-23, «"من وين جت الطلبات" اختفت في التحليلات والتقارير») — the orders are folded a chunk at
         * a time into the one row each needs; no order is held as a model past its chunk. What the board reads of the whole window — the
         * stores it came from, how many were stored per merchant day, how many Salla orders had their source read, the first live
         * currency — is counted as each chunk passes.
         */
        $rows = [];
        $accounts = [];
        $storedByDay = [];
        $salla = ['read' => 0, 'total' => 0];
        $currency = null;
        $stores = [];
        /** @var array<string, array<string, mixed>> $products STORE-ADS-PRODUCTS-001 — what the orders from ads bought, folded a chunk at a time */
        $products = [];
        $withItems = 0;
        $profiles = [];
        // TRAIL-SPEED-001 — the resolver remembers a coupon's asset and the campaigns' index for this walk only.
        $forget = $this->resolver->remember();
        try {
            $loaded = $this->orders->eachInWindow($tenantId, $projectId, $window['from'], $window['to'], function (Collection $chunk) use ($tenantId, $projectId, $excludeDemo, $withReference, $withProducts, $campaigns, $adSets, $ads, $window, &$rows, &$accounts, &$storedByDay, &$salla, &$currency, &$stores, &$products, &$withItems, &$profiles): void {
                $chunk = $chunk->reject(static fn (CommerceOrder $o): bool => $excludeDemo && (bool) $o->is_demo)->values();
                if ($chunk->isEmpty()) {
                    return;
                }
                $touches = $this->touchesFor($chunk, $window['from']);
                $fromAds = [];
                foreach ($chunk as $order) {
                    $row = $this->trailOf($order, $campaigns, $adSets, $ads, $touches);
                    if (! $row['cancelled'] && $row['platform'] !== null && in_array($row['tier'], ['confirmed', 'partial'], true)) {
                        $fromAds[(string) $order->getKey()] = (string) $row['platform'];
                    }
                    if (! $withReference) {
                        $row['reference'] = null;
                    }
                    $rows[] = $row;
                    if ($order->external_account_id !== null) {
                        $accounts[(string) $order->external_account_id] = true;
                    }
                    $stores[(string) $order->provider] = true;
                    $placed = $order->placed_on;
                    $day = $placed instanceof \DateTimeInterface ? $placed->format('Y-m-d') : substr((string) $placed, 0, 10);
                    $storedByDay[$day] = ($storedByDay[$day] ?? 0) + 1;
                    if ($order->cancelled_at === null) {
                        $currency ??= $order->currency;
                        if ($order->provider === 'salla') {
                            $salla['total']++;
                            if ($order->source_read_at !== null) {
                                $salla['read']++;
                            }
                        }
                    }
                }
                if ($withProducts) {
                    $withItems += self::foldProducts($products, $tenantId, $fromAds);
                    self::foldProfiles($profiles, $projectId, $excludeDemo, $window['from'], $chunk, $fromAds);
                }
            });
        } finally {
            $forget();
        }
        $liveRows = array_values(array_filter($rows, static fn (array $r): bool => ! $r['cancelled']));

        $summary = $this->summarise($liveRows);
        $tracked = count(array_filter($liveRows, static fn (array $r): bool => $r['tracked']));
        $total = count($liveRows);

        $recent = collect($liveRows)->sortByDesc('placed_ts')->take($limit)->map(function (array $r) use ($withReference): array {
            $out = [
                'placed_on' => $r['placed_on'], 'platform' => $r['platform'], 'campaign' => $r['campaign'], 'ad_set' => $r['ad_set'], 'ad' => $r['ad'],
                'tier' => $r['tier'], 'layers' => $r['layers'], 'revenue' => $r['revenue'],
            ];
            if ($withReference) {
                $out['reference'] = $r['reference'];
            }

            return $out;
        })->values()->all();

        $differences = $this->differences($three, $summary, $rows, $total, $tracked);
        // STORE-PLATFORM-PROFILE-001 — who each platform's orders were: new or returning customers, a coupon, how they paid, where.
        foreach ($summary['platforms'] as $i => $p) {
            $summary['platforms'][$i]['profile'] = $withProducts ? self::profileOut($profiles[(string) $p['platform']] ?? null, (int) $p['orders']) : null;
        }

        return [
            'state' => $total === 0 ? 'empty' : 'ready',
            'period' => ['from' => $window['from_date'], 'to' => $window['to_date']],
            'orders' => $total,
            'currency' => $currency,
            'tiers' => $summary['tiers'],
            'platforms' => $summary['platforms'],
            'coverage' => ['tracked' => $tracked, 'total' => $total, 'rate' => $total === 0 ? null : round($tracked / $total, 4)],
            // SALLA-SOURCE-BACKLOG-001 — of the window's Salla orders, how many had their source read from their details. Null for a
            // store whose platform keeps the source on the list row itself (nothing is left to read there).
            'sources_read' => $salla['total'] === 0 ? null : ['read' => $salla['read'], 'total' => $salla['total'], 'rate' => round($salla['read'] / $salla['total'], 4)],
            'differences' => $differences,
            // STORE-ADS-TOTALS-001 — every ad platform's count against the store, added up; no platform's own count is in it.
            'ads' => self::adsAgainstStore($summary['platforms'], $differences, (int) $summary['tiers']['unknown']['orders']),
            // STORE-ADS-PRODUCTS-001 — the products the orders from ads bought: each the orders that held it, by platform.
            'products' => self::productsOut($products, (int) array_sum(array_column($summary['platforms'], 'orders')), $withItems),
            // The commerce platforms the window's orders came from (Salla, Zid), for the store's own mark.
            'stores' => array_values(array_filter(array_keys($stores), static fn (string $p): bool => $p !== '')),
            // STORE-SOURCE-BOARD-001 — what the orders with no ad platform still name: a coupon, a UTM the merchant wrote, a referring site.
            'others' => self::others($liveRows),
            'previous' => $withPrevious ? $this->previous($tenantId, $projectId, $from, $to, $excludeDemo) : null,
            // STORE-ATTRIBUTION-WHY-001 — how each claiming platform counts: the window the product asked it for, or its own setting.
            'windows' => $this->windows($projectId, $three),
            // STORE-READ-COMPLETE-001 — what the store says it holds for the days read, against what is stored for them.
            'read' => $this->readCompleteness($tenantId, array_keys($accounts), $storedByDay, $window['from_date'], $window['to_date']),
            'recent' => $recent,
            'duplicates_collapsed' => $loaded['duplicates_collapsed'],
        ];
    }

    /**
     * STORE-ADS-TOTALS-001 (Owner 2026-12-23 10:15, «المطلوب في التقارير يكون الاجماليات! المنصات اي الاعلانات كلها مقابل المتجر … واجزاء
     * تفاصيل المنصات … بخيارات اخرى للاخفاء») — what every ad platform counts, added up, read against the store in the three states the
     * platforms-against-the-store part draws (STORE-THREE-STATES-001): confirmed by the order's own ad link, indirect within the store's
     * orders with no ad link, unconfirmed beyond them, and where the store confirms more than a platform counted. Each platform is split
     * first, exactly as that part splits it (`splitClaims` in StoreTrailBoard.tsx), then added, so the totals and that part's head read
     * the same. It carries which platforms counted and no platform's own figure, so a report can show it with the platform parts hidden.
     *
     * @param  list<array<string, mixed>>  $platforms  the store's orders per platform (`summarise()`)
     * @param  list<array<string, mixed>>  $differences  each platform's count (`differences()`)
     * @param  int  $pool  the store's orders with no ad platform
     * @return array{claimed: ?float, store: int, confirmed: float, indirect: float, unconfirmed: float, more: float, platforms: list<string>}|null
     */
    public static function adsAgainstStore(array $platforms, array $differences, int $pool): ?array
    {
        $store = [];
        foreach ($platforms as $p) {
            $key = AdPlatforms::canonical((string) ($p['platform'] ?? ''));
            if ($key !== '' && (int) ($p['orders'] ?? 0) > 0 && ! isset($store[$key])) {
                $store[$key] = (int) $p['orders'];
            }
        }
        $claimOf = [];
        foreach ($differences as $d) {
            $key = AdPlatforms::canonical((string) ($d['platform'] ?? ''));
            if ($key !== '' && ! array_key_exists($key, $claimOf)) {
                $claimOf[$key] = (float) ($d['claimed'] ?? 0);
            }
        }
        $keys = array_values(array_unique([...array_keys($store), ...array_keys(array_filter($claimOf, static fn (float $c): bool => $c > 0))]));
        if ($keys === []) {
            return null;
        }

        $excess = [];
        foreach ($keys as $k) {
            $c = $claimOf[$k] ?? null;
            $excess[$k] = $c === null ? 0.0 : max(0.0, $c - ($store[$k] ?? 0));
        }
        $total = array_sum($excess);
        $room = max(0, $pool);
        $share = $total > $room && $total > 0 ? $room / $total : 1.0;

        $sum = ['confirmed' => 0.0, 'indirect' => 0.0, 'unconfirmed' => 0.0, 'more' => 0.0];
        $claimed = null;
        foreach ($keys as $k) {
            $c = $claimOf[$k] ?? null;
            $s = $store[$k] ?? 0;
            // As JavaScript's Math.round, which the platforms part uses: half rounds up.
            $indirect = floor($excess[$k] * $share + 0.5);
            $sum['confirmed'] += $c === null ? $s : min($s, $c);
            $sum['indirect'] += $indirect;
            $sum['unconfirmed'] += $excess[$k] - $indirect;
            $sum['more'] += $c === null ? 0.0 : max(0.0, $s - $c);
            if ($c !== null) {
                $claimed = ($claimed ?? 0.0) + $c;
            }
        }

        return [
            'claimed' => $claimed === null ? null : round($claimed, 2),
            'store' => array_sum($store),
            'confirmed' => round($sum['confirmed'], 2),
            'indirect' => round($sum['indirect'], 2),
            'unconfirmed' => round($sum['unconfirmed'], 2),
            'more' => round($sum['more'], 2),
            'platforms' => AdPlatforms::sort($keys),
        ];
    }

    /**
     * STORE-READ-COMPLETE-001 (Owner 2026-12-22 21:02, «سلة 5500 لكن بالمزامنة مع كامبينز هب يقول 2168 … برر وقارن واثبت») — the orders
     * the store's own listing reported for each day of the window that has been read with its count, against every order stored for
     * those days (cancelled included, as the listing counts them). Null until a day of the window has a count: nothing is claimed
     * whole or partial without the store's own word. A shop reached through two connections is counted once.
     *
     * @param  list<string>  $ids  the stores the window's orders came from
     * @param  array<string,int>  $storedByDay  merchant day => orders stored for it (cancelled included)
     * @return array{reported: int, stored: int, days: int, span: int, missing_days: list<string>}|null
     */
    private function readCompleteness(string $tenantId, array $ids, array $storedByDay, string $first, string $last): ?array
    {
        if ($ids === []) {
            return null;
        }
        $shopOf = DB::table('external_accounts')->where('tenant_id', $tenantId)->whereIn('id', $ids)->get(['id', 'provider', 'external_id'])
            ->mapWithKeys(static fn ($a): array => [(string) $a->id => $a->provider.'|'.$a->external_id])->all();

        $reported = [];
        foreach (DB::table('commerce_store_day_counts')->where('tenant_id', $tenantId)->whereIn('external_account_id', $ids)->whereBetween('day', [$first, $last])->get(['external_account_id', 'day', 'reported']) as $row) {
            $day = substr((string) $row->day, 0, 10);
            $shop = $shopOf[(string) $row->external_account_id] ?? (string) $row->external_account_id;
            $reported[$day][$shop] = max($reported[$day][$shop] ?? 0, (int) $row->reported);
        }
        if ($reported === []) {
            return null;
        }

        $stored = array_intersect_key($storedByDay, $reported);

        $sumReported = 0;
        $sumStored = 0;
        $missing = [];
        foreach ($reported as $day => $byShop) {
            $r = array_sum($byShop);
            $sumReported += $r;
            $sumStored += min($r, $stored[$day] ?? 0);
            if (($stored[$day] ?? 0) < $r) {
                $missing[] = $day;
            }
        }
        sort($missing);

        return [
            'reported' => $sumReported,
            'stored' => $sumStored,
            'days' => count($reported),
            'span' => (int) Carbon::parse($first)->diffInDays(Carbon::parse($last)) + 1,
            'missing_days' => $missing,
        ];
    }

    /**
     * STORE-ATTRIBUTION-WHY-001 (Owner 2026-12-22 20:24, «مطابقة الإسناد … لا تثبت ولا تنفي لكن توضح بشكل منطقي جدا ليش الفرق») — the
     * attribution window each platform that claims orders counts under, from the one policy the reports already state it with
     * (ATTRIBUTION-WINDOW-DEFAULT-001). The project is read through the report's memo, so a live build pays no statement for it.
     *
     * @param  array<string,mixed>  $three
     * @return list<array{provider: string, window: string, source: string}>
     */
    private function windows(string $projectId, array $three): array
    {
        $providers = [];
        foreach ((array) ($three['rows'] ?? []) as $row) {
            if (($row['platform_reported']['orders'] ?? null) !== null && ($row['platform'] ?? '') !== '') {
                $providers[] = (string) $row['platform'];
            }
        }
        if ($providers === []) {
            return [];
        }
        $project = ReportReadMemo::remember('project-find|'.$projectId, fn (): ?Project => Project::withoutGlobalScopes()->find($projectId));

        return app(AttributionWindowPolicy::class)->forReport($project, $providers);
    }

    /**
     * STORE-SOURCE-BOARD-001 — the source an order with no ad platform still names, read from its own evidence. A coupon is one source
     * («كوبونات»), never one per code; a UTM source keeps the word the merchant wrote; a referring site its host.
     *
     * @param  array{method: string, source: ?string, medium: ?string}  $evidence
     * @return array{key: string, kind: string, label: string}
     */
    private static function otherSource(array $evidence): array
    {
        // STORE-PAYMENT-NOT-SOURCE-001 — a UTM source that only says «referral» names its partner in the medium («referral / bousla»):
        // the partner is the source, never «a referring site».
        $medium = trim((string) ($evidence['medium'] ?? ''));
        if ($evidence['method'] === 'utm_source' && in_array($evidence['source'], ['referral', 'ref', 'referrer'], true) && $medium !== '' && $medium !== 'referral') {
            return ['key' => 'utm:referral:'.$medium, 'kind' => 'referral', 'label' => $medium];
        }

        return match ($evidence['method']) {
            'coupon', 'influencer_coupon' => ['key' => 'coupon', 'kind' => 'coupon', 'label' => 'coupon'],
            'referral' => ['key' => 'ref:'.$evidence['source'], 'kind' => 'referral', 'label' => (string) $evidence['source']],
            default => ['key' => 'utm:'.($evidence['source'] ?? $evidence['method']), 'kind' => 'utm', 'label' => (string) ($evidence['source'] ?? $evidence['method'])],
        };
    }

    /**
     * The non-platform sources of the window's live orders, largest first; past the tenth they are summed as one «rest».
     *
     * @param  list<array<string,mixed>>  $rows
     * @return list<array{key: string, kind: string, label: string, orders: int, revenue: ?float}>
     */
    private static function others(array $rows): array
    {
        $by = [];
        foreach ($rows as $r) {
            $o = $r['other'] ?? null;
            if (! is_array($o)) {
                continue;
            }
            $by[$o['key']] ??= ['key' => $o['key'], 'kind' => $o['kind'], 'label' => $o['label'], 'orders' => 0, 'revenue' => null];
            $by[$o['key']]['orders']++;
            if ($r['revenue'] !== null) {
                $by[$o['key']]['revenue'] = ($by[$o['key']]['revenue'] ?? 0.0) + $r['revenue'];
            }
        }
        $list = array_values($by);
        usort($list, static fn (array $a, array $b): int => $b['orders'] <=> $a['orders']);
        $kept = array_slice($list, 0, 10);
        $rest = array_slice($list, 10);
        if ($rest !== []) {
            $kept[] = [
                'key' => 'rest', 'kind' => 'rest', 'label' => 'rest',
                'orders' => array_sum(array_column($rest, 'orders')),
                'revenue' => array_reduce($rest, static fn (?float $c, array $x): ?float => $x['revenue'] === null ? $c : ($c ?? 0.0) + $x['revenue'], null),
            ];
        }

        return array_map(static function (array $o): array {
            $o['revenue'] = $o['revenue'] === null ? null : round($o['revenue'], 2);

            return $o;
        }, $kept);
    }

    /**
     * STORE-SOURCE-BOARD-001 — the same reading of the equal window just before, compact: each platform's real orders and sales, the
     * named other sources and the unknown. What the platforms claimed then is not read again (it is not compared).
     *
     * @return array{period: array{from: string, to: string}, orders: int, platforms: list<array{platform: string, orders: int, revenue: ?float}>, others: int, unknown: int}|null
     */
    private function previous(string $tenantId, string $projectId, Carbon $from, Carbon $to, bool $excludeDemo): ?array
    {
        $days = max(1, (int) $from->copy()->startOfDay()->diffInDays($to->copy()->startOfDay()) + 1);
        $prevTo = $from->copy()->startOfDay()->subSecond();
        $prevFrom = $from->copy()->startOfDay()->subDays($days);
        $t = $this->build($tenantId, $projectId, $prevFrom, $prevTo, $excludeDemo, false, 0, ['rows' => []], withProducts: false);
        if ($t['orders'] === 0) {
            return null;
        }
        $others = array_sum(array_column($t['others'], 'orders'));

        return [
            'period' => $t['period'],
            'orders' => $t['orders'],
            'platforms' => array_map(static fn (array $p): array => ['platform' => (string) $p['platform'], 'orders' => (int) $p['orders'], 'revenue' => $p['revenue']], $t['platforms']),
            'others' => $others,
            'unknown' => max(0, (int) $t['tiers']['unknown']['orders'] - $others),
        ];
    }

    /**
     * What the script saw for these orders: the thank-you event per (store, order id) and each visitor's earlier visits.
     *
     * @param  Collection<int,CommerceOrder>  $orders
     * @return array{orders: array<string,StoreTouch>, visits: array<string,Collection<int,StoreTouch>>}
     */
    private function touchesFor(Collection $orders, Carbon $from): array
    {
        $accounts = $orders->pluck('external_account_id')->filter()->unique()->values()->all();
        if ($accounts === []) {
            return ['orders' => [], 'visits' => [], 'customers' => [], 'customerOf' => []];
        }

        // The order id a storefront announces is the store's own number or its internal id, and the two differ between stores:
        // an order is joined by either, exactly, never by a prefix or a guess.
        $ids = $orders->flatMap(static fn (CommerceOrder $o): array => array_filter([(string) $o->external_id, trim((string) $o->reference)]))->unique()->values()->all();
        // Chunked: a long window holds thousands of orders, and one statement with that many bindings is the way a read becomes an outage.
        $events = collect();
        foreach (array_chunk($ids, 2000) as $chunk) {
            $events = $events->concat(StoreTouch::query()->whereIn('external_account_id', $accounts)->where('kind', 'order')->whereIn('order_external_id', $chunk)->get());
        }
        $byOrder = [];
        foreach ($events as $e) {
            $byOrder[$e->external_account_id.'|'.$e->order_external_id] = $e;
        }

        /*
         * STORE-JOURNEY-001 — Salla asks a shopper to sign in before paying, so the script reports the store's own customer id the
         * moment it knows it. An order the thank-you page never announced is joined by that id instead: the store's customer on the
         * order, the visitor who signed in as that customer. Exact ids only, never a phone, an e-mail or a guess.
         */
        $customerIds = $orders->map(static fn (CommerceOrder $o): ?string => $o->commerce_customer_id)->filter()->unique()->values()->all();
        $customerOf = [];
        if ($customerIds !== []) {
            foreach (array_chunk($customerIds, 2000) as $chunk) {
                CommerceCustomer::withoutGlobalScopes()->whereIn('id', $chunk)->get(['id', 'external_id'])
                    ->each(function (CommerceCustomer $c) use (&$customerOf): void {
                        $customerOf[(string) $c->id] = (string) $c->external_id;
                    });
            }
        }
        $byCustomer = [];
        $external = array_values(array_unique(array_filter(array_values($customerOf), static fn (string $v): bool => $v !== '')));
        foreach (array_chunk($external, 2000) as $chunk) {
            $rows = StoreTouch::query()->whereIn('external_account_id', $accounts)->whereIn('customer_external_id', $chunk)
                ->where('occurred_at', '>=', $from->copy()->subDays(self::LOOKBACK_DAYS))->get();
            $events = $events->concat($rows);
            foreach ($rows->sortByDesc(static fn (StoreTouch $t): int => $t->occurred_at->getTimestamp()) as $t) {
                $byCustomer[$t->external_account_id.'|'.$t->customer_external_id] ??= collect();
                $byCustomer[$t->external_account_id.'|'.$t->customer_external_id]->push($t);
            }
        }

        $visitors = $events->pluck('visitor_id')->unique()->values()->all();
        $visits = [];
        if ($visitors !== []) {
            $rows = collect();
            foreach (array_chunk($visitors, 2000) as $chunk) {
                $rows = $rows->concat(StoreTouch::query()->whereIn('external_account_id', $accounts)->where('kind', 'visit')->whereIn('visitor_id', $chunk)
                    ->where('occurred_at', '>=', $from->copy()->subDays(self::LOOKBACK_DAYS))->get());
            }
            foreach ($rows->sortByDesc(static fn (StoreTouch $t): int => $t->occurred_at->getTimestamp()) as $v) {
                $visits[$v->external_account_id.'|'.$v->visitor_id] ??= collect();
                $visits[$v->external_account_id.'|'.$v->visitor_id]->push($v);
            }
        }

        return ['orders' => $byOrder, 'visits' => $visits, 'customers' => $byCustomer, 'customerOf' => $customerOf];
    }

    /**
     * @param  Collection<int,ExternalCampaign>  $campaigns
     * @param  Collection<int,ExternalAdSet>  $adSets
     * @param  Collection<int,ExternalAd>  $ads
     * @param  array{orders: array<string,StoreTouch>, visits: array<string,Collection<int,StoreTouch>>}  $touches
     * @return array<string,mixed>
     */
    private function trailOf(CommerceOrder $order, Collection $campaigns, Collection $adSets, Collection $ads, array $touches): array
    {
        $event = $touches['orders'][$order->external_account_id.'|'.$order->external_id]
            ?? (trim((string) $order->reference) === '' ? null : ($touches['orders'][$order->external_account_id.'|'.trim((string) $order->reference)] ?? null));
        $joinedBy = $event === null ? null : 'order_id';
        if ($event === null && $order->commerce_customer_id !== null) {
            // STORE-JOURNEY-001 — the visitor who signed in as this order's customer, at or before the order.
            $customer = $touches['customerOf'][(string) $order->commerce_customer_id] ?? '';
            $placed = $order->placed_at;
            if ($customer !== '' && $placed !== null) {
                /** @var Collection<int, StoreTouch> $candidates */
                $candidates = $touches['customers'][$order->external_account_id.'|'.$customer] ?? collect();
                $event = $candidates->first(static fn (StoreTouch $t): bool => $t->occurred_at->lte($placed->copy()->addMinutes(5)) && $t->occurred_at->gte($placed->copy()->subDays(self::LOOKBACK_DAYS)));
            }
            $joinedBy = $event === null ? null : 'customer';
        }
        $visit = $event === null ? null : $this->lastVisit($touches['visits'][$order->external_account_id.'|'.$event->visitor_id] ?? null, $order, $event);

        $replica = $order->replicate();
        $usedTracker = false;
        $clash = false;
        if ($visit !== null) {
            foreach (['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as $col) {
                if (trim((string) $replica->{$col}) === '' && trim((string) $visit->{$col}) !== '') {
                    $replica->{$col} = $visit->{$col};
                    $usedTracker = true;
                }
            }
            if ($visit->click_id !== null) {
                if ($replica->click_id_provider === null) {
                    $replica->click_id = $visit->click_id;
                    $replica->click_id_provider = $visit->click_id_provider;
                    $usedTracker = true;
                } elseif ($visit->click_id_provider !== null && AdPlatforms::canonical((string) $replica->click_id_provider) !== AdPlatforms::canonical((string) $visit->click_id_provider)) {
                    $clash = true;
                }
            }
        }

        $resolved = $clash ? ['external_campaign_id' => null, 'unified_campaign_id' => null, 'attribution_method' => 'conflict'] : $this->resolver->resolve($replica, $campaigns);
        $replica->attribution_method = $resolved['attribution_method'];
        $replica->external_campaign_id = $resolved['external_campaign_id'];

        $campaign = $resolved['external_campaign_id'] === null ? null : $campaigns->firstWhere('id', $resolved['external_campaign_id']);
        $clickPlatform = $replica->click_id_provider === null ? null : AdPlatforms::canonical((string) $replica->click_id_provider);
        $revenue = $order->netRevenue();
        $evidence = $this->evidence->read($replica);
        $grade = StoreMatchGrades::grade(
            (string) $resolved['attribution_method'],
            $clickPlatform,
            $campaign === null ? null : AdPlatforms::canonical((string) $campaign->provider),
            $replica->utm_source === null ? null : (string) $replica->utm_source,
            $evidence['method'],
            $revenue,
        );

        [$adSet, $ad] = $campaign === null ? [null, null] : $this->adLevel($campaign, (string) $replica->utm_content, (string) $replica->utm_term, $adSets, $ads);

        $tier = match (true) {
            $grade['grade'] === 'contested' => 'contested',
            $grade['grade'] === 'confirmed' && $campaign !== null && $ad !== null => 'confirmed',
            in_array($grade['grade'], ['confirmed', 'probable'], true) => 'partial',
            default => 'unknown',
        };

        $layers = [];
        if ($order->utm_source !== null || $order->utm_campaign !== null || $order->click_id !== null || trim((string) $order->coupon_code) !== '') {
            $layers[] = 'store';
        }
        if ($usedTracker || ($event !== null && $tier !== 'unknown')) {
            $layers[] = 'tracker';
        }

        return [
            'cancelled' => $order->cancelled_at !== null,
            'tracked' => $event !== null,
            'joined_by' => $joinedBy,
            'tier' => $tier,
            'platform' => $grade['platform'],
            'grade' => $grade['grade'],
            'campaign' => $campaign?->name,
            'campaign_id' => $campaign?->getKey(),
            'ad_set' => $adSet?->name,
            'ad' => $ad?->name,
            'revenue' => $revenue,
            'layers' => $layers,
            'placed_on' => $order->placed_on?->toDateString(),
            'placed_ts' => $order->placed_at?->getTimestamp() ?? 0,
            'reference' => $order->reference,
            'other' => $grade['grade'] === 'other' ? self::otherSource($evidence) : null,
            'clash' => [$clickPlatform, $campaign === null ? null : AdPlatforms::canonical((string) $campaign->provider), ($visit === null || $visit->click_id_provider === null) ? null : AdPlatforms::canonical((string) $visit->click_id_provider)],
        ];
    }

    /**
     * The visitor's last visit that carried ad evidence, inside the look-back and not after the order itself.
     *
     * @param  Collection<int,StoreTouch>|null  $visits  newest first
     */
    private function lastVisit(?Collection $visits, CommerceOrder $order, StoreTouch $event): ?StoreTouch
    {
        $placed = $order->placed_at ?? $event->occurred_at;
        $floor = $placed->copy()->subDays(self::LOOKBACK_DAYS);

        return $visits?->first(static fn (StoreTouch $v): bool => $v->occurred_at->lte($placed->copy()->addMinutes(5)) && $v->occurred_at->gte($floor));
    }

    /**
     * The ad group and the ad a link's own parameters name, matched EXACTLY (the platform's id, or the same name) inside the campaign.
     *
     * @param  Collection<int,ExternalAdSet>  $adSets
     * @param  Collection<int,ExternalAd>  $ads
     * @return array{0: ?ExternalAdSet, 1: ?ExternalAd}
     */
    private function adLevel(ExternalCampaign $campaign, string $content, string $term, Collection $adSets, Collection $ads): array
    {
        $content = trim($content);
        $term = trim($term);
        /*
         * TRAIL-SPEED-001 (Owner 2026-12-23 14:37, «ثقيل جدا التقرير») — the same answer as walking every ad of the project for every
         * order (the first ad, in the project's order, of this campaign whose id or name is the value), read from an index built once:
         * Karam's 5,690 orders asked 2,208 ads each, twice, and the link took 32 s.
         */
        $ix = $this->levelIndex($adSets, $ads);
        $camp = (string) $campaign->getKey();
        $pick = static function (array $byId, array $byName, string $v): ?int {
            if ($v === '') {
                return null;
            }
            $at = array_filter([$byId[$v] ?? null, $byName[mb_strtolower($v)] ?? null], static fn ($i): bool => $i !== null);

            return $at === [] ? null : min($at);
        };

        $i = $pick($ix['ads'][$camp]['id'] ?? [], $ix['ads'][$camp]['name'] ?? [], $content)
            ?? $pick($ix['ads'][$camp]['id'] ?? [], $ix['ads'][$camp]['name'] ?? [], $term);
        $ad = $i === null ? null : $ix['adList'][$i];
        if ($ad !== null) {
            $j = $ix['setById'][(string) $ad->external_ad_set_id] ?? null;

            return [$j === null ? null : $ix['setList'][$j], $ad];
        }
        $at = array_filter([
            $pick($ix['sets'][$camp]['id'] ?? [], $ix['sets'][$camp]['name'] ?? [], $term),
            $pick($ix['sets'][$camp]['id'] ?? [], $ix['sets'][$camp]['name'] ?? [], $content),
        ], static fn ($v): bool => $v !== null);

        return [$at === [] ? null : $ix['setList'][min($at)], null];
    }

    /** @var \WeakMap<Collection<int, ExternalAd>, array<string, mixed>>|null */
    private ?\WeakMap $levelIndexes = null;

    /**
     * Each campaign's ads and ad sets by id and by lower-cased name, keeping each key's FIRST row in the project's order — so a lookup
     * answers exactly what the first matching row of a walk would.
     *
     * @param  Collection<int, ExternalAdSet>  $adSets
     * @param  Collection<int, ExternalAd>  $ads
     * @return array{adList: list<ExternalAd>, setList: list<ExternalAdSet>, setById: array<string, int>, ads: array<string, array{id: array<string, int>, name: array<string, int>}>, sets: array<string, array{id: array<string, int>, name: array<string, int>}>}
     */
    private function levelIndex(Collection $adSets, Collection $ads): array
    {
        $this->levelIndexes ??= new \WeakMap;
        $known = $this->levelIndexes[$ads] ?? null;
        if ($known !== null && $known['sets_of'] === spl_object_id($adSets)) {
            return $known;
        }
        $ix = ['adList' => array_values($ads->all()), 'setList' => array_values($adSets->all()), 'setById' => [], 'ads' => [], 'sets' => [], 'sets_of' => spl_object_id($adSets)];
        foreach ($ix['adList'] as $i => $a) {
            $c = (string) $a->external_campaign_id;
            $ix['ads'][$c]['id'][(string) $a->external_id] ??= $i;
            $ix['ads'][$c]['name'][mb_strtolower(trim((string) $a->name))] ??= $i;
        }
        foreach ($ix['setList'] as $j => $set) {
            $ix['setById'][(string) $set->getKey()] ??= $j;
            $c = (string) $set->external_campaign_id;
            $ix['sets'][$c]['id'][(string) $set->external_id] ??= $j;
            $ix['sets'][$c]['name'][mb_strtolower(trim((string) $set->name))] ??= $j;
        }
        $this->levelIndexes[$ads] = $ix;

        return $ix;
    }

    /**
     * STORE-ADS-PRODUCTS-001 (Owner 2026-12-23 11:28, «وش المنتجات آلي تم طلبها من الاعلانات المنصات … بيكون مطابق لرقم اكيد 100%») — the
     * lines of the orders the store ties to an ad platform (its own record or the store's script names it; never an estimate), added up per
     * product: the orders that held it (each order once, so a chunk's count adds exactly), the quantity, the line totals in the reporting
     * currency, and the orders per platform. A product is its catalogue entry, or its name where the line names no entry.
     *
     * @param  array<string, array<string, mixed>>  $products  folded so far
     * @param  array<string, string>  $fromAds  order id => its platform
     * @return int how many of these orders held at least one line
     */
    private static function foldProducts(array &$products, string $tenantId, array $fromAds): int
    {
        if ($fromAds === []) {
            return 0;
        }
        $lines = CommerceOrderItem::withoutGlobalScopes()
            ->leftJoin('commerce_products', 'commerce_products.id', '=', 'commerce_order_items.commerce_product_id')
            ->where('commerce_order_items.tenant_id', $tenantId)
            ->whereIn('commerce_order_items.commerce_order_id', array_keys($fromAds))
            ->selectRaw('commerce_order_items.commerce_order_id AS order_id, COALESCE(commerce_order_items.commerce_product_id::text, commerce_order_items.name) AS item_key')
            ->selectRaw('commerce_order_items.name AS item_name, commerce_products.name AS product_name, commerce_products.image_url AS image_url')
            ->selectRaw('commerce_order_items.quantity AS quantity, commerce_order_items.total AS line_total')
            ->toBase()
            ->get();
        /** @var array<string, array<string, true>> $seen product => the orders already counted for it in this chunk */
        $seen = [];
        $held = [];
        foreach ($lines as $l) {
            $key = (string) $l->item_key;
            $order = (string) $l->order_id;
            $platform = $fromAds[$order] ?? null;
            if ($key === '' || $platform === null) {
                continue;
            }
            $held[$order] = true;
            $p = &$products[$key];
            $p ??= ['key' => $key, 'name' => (string) ($l->product_name ?? $l->item_name), 'image_url' => $l->image_url === null ? null : (string) $l->image_url, 'orders' => 0, 'quantity' => 0.0, 'revenue' => null, 'by' => []];
            $p['quantity'] += (float) $l->quantity;
            if ($l->line_total !== null) {
                $p['revenue'] = ($p['revenue'] ?? 0.0) + (float) $l->line_total;
            }
            if (! isset($seen[$key][$order])) {
                $seen[$key][$order] = true;
                $p['orders']++;
                $p['by'][$platform] = ($p['by'][$platform] ?? 0) + 1;
            }
            unset($p);
        }

        return count($held);
    }

    /**
     * STORE-PLATFORM-PROFILE-001 (Owner 2026-12-23 12:56–12:57, «ركز على اي جانب وتفاصيل ابداعية وقيمة مضافة جدا جدا وتحليلية … جميعها
     * مرتبطة مع فلتر التاريخ 100%») — the customers behind the orders the store ties to one ad platform, inside the chosen window.
     *
     * A customer is returning when the store knew them before the window starts — their first order or first sighting — and new
     * otherwise: the same rule as the store's own new-versus-returning figure (`StoreDepth::customers`). Each platform counts its
     * own customers once; one customer bought through two platforms is counted by both. A coupon, the payment and the city are read
     * from the order and its customer as the store's own breakdowns read them; no name, contact or code leaves.
     *
     * @param  array<string, array<string, mixed>>  $profiles
     * @param  Collection<int, CommerceOrder>  $chunk
     * @param  array<string, string>  $fromAds  order id => its platform
     */
    private static function foldProfiles(array &$profiles, string $projectId, bool $excludeDemo, Carbon $windowStart, Collection $chunk, array $fromAds): void
    {
        if ($fromAds === []) {
            return;
        }
        $orders = $chunk->filter(static fn (CommerceOrder $o): bool => isset($fromAds[(string) $o->getKey()]));
        $ids = $orders->pluck('commerce_customer_id')->filter()->unique()->values()->all();
        $customers = $ids === [] ? collect() : CommerceCustomer::withoutGlobalScopes()->whereIn('id', $ids)->get(['id', 'city', 'first_seen_at'])->keyBy('id');
        $first = $ids === [] ? collect() : BoundAccountVisibility::apply(
            CommerceOrder::withoutGlobalScopes()->where('project_id', $projectId)->whereNull('cancelled_at')->whereIn('commerce_customer_id', $ids)
                ->when($excludeDemo, static fn ($q) => $q->where('is_demo', false)),
            'commerce_orders',
        )->toBase()->groupBy('commerce_customer_id')->selectRaw('commerce_customer_id, MIN(placed_at) AS first_order')->pluck('first_order', 'commerce_customer_id');

        foreach ($orders as $order) {
            $platform = $fromAds[(string) $order->getKey()];
            $p = &$profiles[$platform];
            $p ??= ['orders' => 0, 'with_customer' => 0, 'customers' => [], 'coupon' => 0, 'payments' => [], 'cities' => []];
            $p['orders']++;
            if (self::clean($order->coupon_code) !== null) {
                $p['coupon']++;
            }
            $pay = self::clean($order->payment_status);
            if ($pay !== null) {
                $p['payments'][$pay] = ($p['payments'][$pay] ?? 0) + 1;
            }
            $cid = $order->commerce_customer_id;
            if ($cid !== null) {
                $p['with_customer']++;
                $customer = $customers[$cid] ?? null;
                $city = self::clean($customer?->city);
                if ($city !== null) {
                    $p['cities'][$city] = ($p['cities'][$city] ?? 0) + 1;
                }
                if (! isset($p['customers'][$cid])) {
                    $returning = false;
                    foreach (array_filter([$first[$cid] ?? null, $customer?->first_seen_at]) as $moment) {
                        if (Carbon::parse((string) $moment)->lt($windowStart)) {
                            $returning = true;
                        }
                    }
                    $p['customers'][$cid] = $returning;
                }
            }
            unset($p);
        }
    }

    /**
     * @param  array<string, mixed>|null  $p
     * @return array{orders: int, with_customer: int, new: int, returning: int, coupon: int, payments: list<array{key: string, orders: int}>, cities: list<array{key: string, orders: int}>}|null
     */
    private static function profileOut(?array $p, int $orders): ?array
    {
        if ($p === null || $p['orders'] === 0) {
            return null;
        }
        $top = static function (array $counts): array {
            arsort($counts);

            return array_map(static fn (string $k, int $n): array => ['key' => $k, 'orders' => $n], array_keys(array_slice($counts, 0, 3, true)), array_values(array_slice($counts, 0, 3, true)));
        };
        $returning = count(array_filter($p['customers']));

        return [
            'orders' => (int) $p['orders'],
            'with_customer' => (int) $p['with_customer'],
            'new' => count($p['customers']) - $returning,
            'returning' => $returning,
            'coupon' => (int) $p['coupon'],
            'payments' => $top($p['payments']),
            'cities' => $top($p['cities']),
        ];
    }

    private static function clean(mixed $v): ?string
    {
        $s = is_string($v) ? trim($v) : (is_scalar($v) ? (string) $v : '');

        return $s === '' ? null : $s;
    }

    /**
     * @param  array<string, array<string, mixed>>  $products
     * @param  int  $orders  the orders the store ties to one ad platform
     * @param  int  $withItems  of them, those whose lines the store sent
     * @return array{orders: int, with_items: int, count: int, items: list<array<string, mixed>>, platforms: array<string, list<array<string, mixed>>>}|null
     */
    private static function productsOut(array $products, int $orders, int $withItems): ?array
    {
        if ($products === []) {
            return null;
        }
        $round = static function (array $p): array {
            $p['quantity'] = round((float) $p['quantity'], 2);
            $p['revenue'] = $p['revenue'] === null ? null : round((float) $p['revenue'], 2);
            arsort($p['by']);

            return $p;
        };
        $all = array_map($round, array_values($products));
        $rank = static fn (array $a, array $b): int => [$b['orders'], $b['revenue'] ?? 0.0] <=> [$a['orders'], $a['revenue'] ?? 0.0];
        usort($all, $rank);
        // Each platform's own leaders, read from the same lines: the orders of that platform that held each product.
        $platforms = [];
        foreach ($all as $p) {
            foreach ($p['by'] as $platform => $n) {
                $platforms[$platform][] = ['key' => $p['key'], 'name' => $p['name'], 'image_url' => $p['image_url'], 'orders' => $n];
            }
        }
        foreach ($platforms as &$list) {
            usort($list, static fn (array $a, array $b): int => $b['orders'] <=> $a['orders']);
            $list = array_slice($list, 0, 5);
        }
        unset($list);

        return ['orders' => $orders, 'with_items' => $withItems, 'count' => count($all), 'items' => array_slice($all, 0, 12), 'platforms' => $platforms];
    }

    /**
     * @param  list<array<string,mixed>>  $rows
     * @return array{tiers: array<string,array{orders:int,revenue:?float}>, platforms: list<array<string,mixed>>}
     */
    private function summarise(array $rows): array
    {
        $tiers = array_fill_keys(self::TIERS, ['orders' => 0, 'revenue' => null]);
        /** @var array<string, array<string, mixed>> $by */
        $by = [];
        foreach ($rows as $r) {
            $tiers[$r['tier']]['orders']++;
            if ($r['revenue'] !== null) {
                $tiers[$r['tier']]['revenue'] = ($tiers[$r['tier']]['revenue'] ?? 0.0) + $r['revenue'];
            }
            if ($r['platform'] === null || ! in_array($r['tier'], ['confirmed', 'partial'], true)) {
                continue;
            }
            $p = &$by[$r['platform']];
            $p ??= ['platform' => $r['platform'], 'orders' => 0, 'revenue' => null, 'confirmed' => 0, 'partial' => 0, 'days' => [], 'known' => ['store' => 0, 'tracker' => 0, 'both' => 0], 'campaigns' => []];
            $p['orders']++;
            $p[$r['tier']]++;
            // STORE-PLATFORM-DETAILS-001 — each platform's orders by the merchant's day, and how its link was known: from the order's
            // own record in the store, from the store's script, or both.
            if (is_string($r['placed_on'] ?? null) && $r['placed_on'] !== '') {
                $p['days'][$r['placed_on']] = ($p['days'][$r['placed_on']] ?? 0) + 1;
            }
            $layers = (array) $r['layers'];
            $byStore = in_array('store', $layers, true);
            $byTracker = in_array('tracker', $layers, true);
            $p['known'][$byStore && $byTracker ? 'both' : ($byTracker ? 'tracker' : 'store')]++;
            $p['revenue'] = $r['revenue'] === null ? $p['revenue'] : ($p['revenue'] ?? 0.0) + $r['revenue'];
            $c = &$p['campaigns'][$r['campaign_id'] ?? '_none'];
            $c ??= ['name' => $r['campaign'], 'orders' => 0, 'revenue' => null, 'ad_sets' => []];
            $c['orders']++;
            $c['revenue'] = $r['revenue'] === null ? $c['revenue'] : ($c['revenue'] ?? 0.0) + $r['revenue'];
            if ($r['ad_set'] !== null || $r['ad'] !== null) {
                $s = &$c['ad_sets'][$r['ad_set'] ?? '_none'];
                $s ??= ['name' => $r['ad_set'], 'orders' => 0, 'revenue' => null, 'ads' => []];
                $s['orders']++;
                $s['revenue'] = $r['revenue'] === null ? $s['revenue'] : ($s['revenue'] ?? 0.0) + $r['revenue'];
                if ($r['ad'] !== null) {
                    $a = &$s['ads'][$r['ad']];
                    $a ??= ['name' => $r['ad'], 'orders' => 0, 'revenue' => null];
                    $a['orders']++;
                    $a['revenue'] = $r['revenue'] === null ? $a['revenue'] : ($a['revenue'] ?? 0.0) + $r['revenue'];
                    unset($a);
                }
                unset($s);
            }
            unset($c, $p);
        }
        foreach ($tiers as &$t) {
            $t['revenue'] = $t['revenue'] === null ? null : round($t['revenue'], 2);
        }
        unset($t);
        $round = static fn (mixed $v): ?float => $v === null ? null : round((float) $v, 2);
        $platforms = [];
        foreach ($by as $p) {
            $p['revenue'] = $round($p['revenue']);
            ksort($p['days']);
            $p['days'] = array_map(static fn (string $d, int $n): array => [$d, $n], array_keys($p['days']), array_values($p['days']));
            $campaigns = array_values((array) $p['campaigns']);
            usort($campaigns, static fn (array $a, array $b): int => $b['orders'] <=> $a['orders']);
            $keptCampaigns = [];
            foreach (array_slice($campaigns, 0, 6) as $c) {
                $c['revenue'] = $round($c['revenue']);
                $sets = array_values((array) $c['ad_sets']);
                usort($sets, static fn (array $a, array $b): int => $b['orders'] <=> $a['orders']);
                $keptSets = [];
                foreach (array_slice($sets, 0, 6) as $set) {
                    $set['revenue'] = $round($set['revenue']);
                    $keptAds = [];
                    foreach (array_slice(array_values((array) $set['ads']), 0, 6) as $ad) {
                        $ad['revenue'] = $round($ad['revenue']);
                        $keptAds[] = $ad;
                    }
                    $set['ads'] = $keptAds;
                    $keptSets[] = $set;
                }
                $c['ad_sets'] = $keptSets;
                $keptCampaigns[] = $c;
            }
            $p['campaigns'] = $keptCampaigns;
            $platforms[] = $p;
        }
        usort($platforms, static fn (array $a, array $b): int => $b['orders'] <=> $a['orders']);

        return ['tiers' => $tiers, 'platforms' => $platforms];
    }

    /**
     * Why each platform's claim differs from what the store ties to it. Measured first, then estimated, the rest unexplained.
     *
     * @param  array<string,mixed>  $three
     * @param  array{tiers: array<string,array{orders:int,revenue:?float}>, platforms: list<array<string,mixed>>}  $summary
     * @param  list<array<string,mixed>>  $rows  every order of the window, cancelled included
     * @return list<array<string,mixed>>
     */
    private function differences(array $three, array $summary, array $rows, int $liveTotal, int $tracked): array
    {
        $storeBy = [];
        foreach ($summary['platforms'] as $p) {
            $storeBy[$p['platform']] = (int) $p['orders'];
        }
        $attributed = array_sum($storeBy);
        $unknown = (int) $summary['tiers']['unknown']['orders'];
        $untrackedShare = $liveTotal === 0 ? 0.0 : 1 - ($tracked / $liveTotal);

        $out = [];
        foreach ((array) ($three['rows'] ?? []) as $row) {
            $claim = $row['platform_reported']['orders'] ?? null;
            $platform = (string) ($row['platform'] ?? '');
            if ($claim === null || $platform === '') {
                continue;
            }
            $store = $storeBy[$platform] ?? 0;
            $gap = round((float) $claim - $store, 2);
            $reasons = [];
            $left = max(0.0, $gap);

            $take = static function (string $key, string $kind, float $want, string $ar, string $en) use (&$left, &$reasons): void {
                $n = min($left, max(0.0, round($want, 2)));
                if ($n > 0) {
                    $reasons[] = ['key' => $key, 'kind' => $kind, 'orders' => $n, 'ar' => $ar, 'en' => $en];
                    $left = round($left - $n, 2);
                }
            };

            $contested = count(array_filter($rows, static fn (array $r): bool => ! $r['cancelled'] && $r['tier'] === 'contested' && in_array($platform, array_filter((array) $r['clash']), true)));
            $voided = count(array_filter($rows, static fn (array $r): bool => $r['cancelled'] && $r['platform'] === $platform));
            $take('overlap', 'measured', (float) $contested, 'طلبات تنسبها أدلتها إلى أكثر من منصة', 'Orders whose own evidence names more than one platform');
            $take('voided', 'measured', (float) $voided, 'طلبات ألغيت أو أُرجعت في المتجر', 'Orders cancelled or refunded in the store');
            $share = $attributed > 0 ? ($store / $attributed) : 0.0;
            $take('untraced', 'estimated', $unknown * $share * ($untrackedShare > 0 ? 1.0 : 0.0), 'طلبات بلا أثر تتبع (موافقة الخصوصية أو المتصفح)، تقدير بحصة المنصة من الطلبات المنسوبة', 'Orders with no tracking trace (consent or browser), estimated by the platform’s share of attributed orders');

            $out[] = [
                'platform' => $platform,
                'claimed' => round((float) $claim, 2),
                'store' => $store,
                'gap' => $gap,
                'reasons' => $reasons,
                'unexplained' => round(max(0.0, $left), 2),
            ];
        }

        return $out;
    }
}
