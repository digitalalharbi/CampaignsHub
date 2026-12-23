<?php

declare(strict_types=1);

namespace App\Domains\Reports\Measurement;

/**
 * STORE-REPORT-TAB-001 (Owner 2026-12-14) — what a CLIENT may read of the store's own depth in the «المتجر» tab of a report.
 *
 * The same reading the analytics page draws (how orders are made up, when people buy, the basket, coupons, the money's
 * parts, abandoned carts), cut to an allow-list: counts, shares and money only. No customer identity, no order reference,
 * no coupon CODE (an influencer's code is a name), no UTM text. A link that hides revenue reads every money figure as null.
 * The store block stays separate from the website's: nothing here is GA4.
 */
final class StoreReportDetail
{
    /**
     * @param  array<string, mixed>  $depth  a ready StoreDepth reading
     * @return array<string, mixed>
     */
    public static function from(array $depth, bool $hideRevenue): array
    {
        $money = static fn (mixed $v): mixed => $hideRevenue ? null : $v;
        $i = is_array($depth['insights'] ?? null) ? $depth['insights'] : [];
        $products = is_array($depth['products'] ?? null) ? $depth['products'] : [];
        // REPORT-CITY-MONEY-001 (Owner 2026-12-23 12:57, «اي تفاصيل بالتحليلات اضيفها في التقارير») — each city's and payment's sales
        // travel with their orders, as the analytics tab draws them; a link that hides revenue reads them as null.
        $mix = static fn (mixed $m): ?array => is_array($m) ? [
            'rows' => array_map(static fn ($r): array => ['key' => (string) ($r['key'] ?? ''), 'orders' => (int) ($r['orders'] ?? 0), 'net' => $money($r['net'] ?? null), 'share' => $r['share'] ?? null], array_values((array) ($m['rows'] ?? []))),
            'other' => is_array($m['other'] ?? null) ? ['orders' => (int) $m['other']['orders'], 'keys' => (int) ($m['other']['keys'] ?? 0), 'net' => $money($m['other']['net'] ?? null), 'share' => $m['other']['share'] ?? null] : null,
            'unstated' => (int) ($m['unstated'] ?? 0),
        ] : null;

        return [
            // STORE-MARK-FOLLOWS-STORE-001 — the linked stores' platforms (salla, zid), so the report draws the store's own mark.
            'stores' => array_values(array_filter((array) ($depth['stores'] ?? []), static fn ($p): bool => in_array($p, ['salla', 'zid'], true))),
            'orders' => [
                'total' => $depth['orders']['total'] ?? null,
                'pending' => $depth['orders']['pending'] ?? null,
            ],
            'averages' => [
                'cancellation_rate' => $depth['averages']['cancellation_rate'] ?? null,
                'refund_rate' => $depth['averages']['refund_rate'] ?? null,
                'discount_share' => $depth['averages']['discount_share'] ?? null,
            ],
            'conversion' => [
                'value' => $depth['conversion']['value'] ?? null,
                'visits_source' => $depth['conversion']['visits_source'] ?? null,
            ],
            'abandoned' => [
                'carts' => $depth['abandoned']['carts'] ?? null,
                'value' => $money($depth['abandoned']['value'] ?? null),
            ],
            'customers' => ['lifetime_value' => $money($depth['customers']['lifetime_value'] ?? null)],
            'categories' => array_map(
                static fn ($c): array => ['category' => (string) ($c['category'] ?? ''), 'quantity' => $c['quantity'] ?? null, 'products' => $c['products'] ?? null, 'revenue' => $money($c['revenue'] ?? null)],
                array_slice(array_values((array) ($products['categories'] ?? [])), 0, 8),
            ),
            'most_ordered' => array_map(
                static fn ($p): array => ['name' => (string) ($p['name'] ?? ''), 'orders' => $p['orders'] ?? null, 'quantity' => $p['quantity'] ?? null],
                array_slice(array_values((array) ($products['best_by_orders'] ?? [])), 0, 5),
            ),
            'unsold_count' => $products['unsold_active']['count'] ?? null,
            'insights' => $i === [] ? null : [
                'status_mix' => array_map(static fn ($r): array => ['key' => (string) ($r['key'] ?? ''), 'orders' => (int) ($r['orders'] ?? 0), 'share' => $r['share'] ?? null], array_values((array) ($i['status_mix'] ?? []))),
                'payment_mix' => $mix($i['payment_mix'] ?? null),
                'city_mix' => $mix($i['city_mix'] ?? null),
                'heatmap' => is_array($i['heatmap'] ?? null) ? [
                    'cells' => $i['heatmap']['cells'] ?? [],
                    'max' => $i['heatmap']['max'] ?? 0,
                    'peak' => $i['heatmap']['peak'] ?? null,
                    'by_day' => $i['heatmap']['by_day'] ?? [],
                    'by_hour' => $i['heatmap']['by_hour'] ?? [],
                    'timezone' => $i['heatmap']['timezone'] ?? null,
                ] : null,
                'basket' => is_array($i['basket'] ?? null) ? [
                    'bands' => array_map(static fn ($b): array => ['from' => $b['from'] ?? 0, 'to' => $b['to'] ?? null, 'orders' => (int) ($b['orders'] ?? 0)], array_values((array) ($i['basket']['bands'] ?? []))),
                    'median' => $money($i['basket']['median'] ?? null),
                ] : null,
                'coupons' => is_array($i['coupons'] ?? null) ? [
                    'orders_with_coupon' => $i['coupons']['orders_with_coupon'] ?? 0,
                    'share' => $i['coupons']['share'] ?? null,
                    'aov_with' => $money($i['coupons']['aov_with'] ?? null),
                    'aov_without' => $money($i['coupons']['aov_without'] ?? null),
                    // STORE-COUPONS-BOARD-001 — the coupons' sales and discount as totals, and how many codes were used; never a code.
                    'net_with' => $money($i['coupons']['net_with'] ?? null),
                    'discount_with' => $money($i['coupons']['discount_with'] ?? null),
                    'codes' => $i['coupons']['codes'] ?? null,
                ] : null,
                'composition' => is_array($i['composition'] ?? null)
                    ? array_map(static fn ($v) => $money($v), $i['composition'])
                    : null,
            ],
        ];
    }

    /**
     * A detail built with revenue shown, read by a link that hides it.
     *
     * @param  array<string, mixed>  $d
     * @return array<string, mixed>
     */
    public static function withoutMoney(array $d): array
    {
        if (is_array($d['abandoned'] ?? null)) {
            $d['abandoned']['value'] = null;
        }
        if (is_array($d['customers'] ?? null)) {
            $d['customers']['lifetime_value'] = null;
        }
        $d['categories'] = array_map(static function ($c) {
            if (is_array($c)) {
                $c['revenue'] = null;
            }

            return $c;
        }, (array) ($d['categories'] ?? []));
        if (is_array($d['insights']['basket'] ?? null)) {
            $d['insights']['basket']['median'] = null;
        }
        if (is_array($d['insights']['coupons'] ?? null)) {
            $d['insights']['coupons']['aov_with'] = null;
            $d['insights']['coupons']['aov_without'] = null;
            $d['insights']['coupons']['net_with'] = null;
            $d['insights']['coupons']['discount_with'] = null;
        }
        foreach (['payment_mix', 'city_mix'] as $k) {
            if (is_array($d['insights'][$k] ?? null)) {
                $d['insights'][$k]['rows'] = array_map(static function ($r) {
                    if (is_array($r)) {
                        $r['net'] = null;
                    }

                    return $r;
                }, (array) ($d['insights'][$k]['rows'] ?? []));
                if (is_array($d['insights'][$k]['other'] ?? null)) {
                    $d['insights'][$k]['other']['net'] = null;
                }
            }
        }
        if (is_array($d['insights']['composition'] ?? null)) {
            $d['insights']['composition'] = array_map(static fn ($v) => null, $d['insights']['composition']);
        }

        return $d;
    }
}
