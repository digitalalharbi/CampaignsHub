<?php

declare(strict_types=1);

namespace App\Domains\Reports\Measurement;

use App\Domains\Commerce\Services\StoreCustomerIntelligence;
use App\Domains\Commerce\Services\StoreMatchGrades;
use App\Domains\Commerce\Services\StoreOrderTrail;
use App\Domains\Metrics\Services\AttributionTransparency;
use Illuminate\Support\Carbon;

/**
 * STORE-REPORT-SECTIONS-001 (Owner 2026-12-19) — the store's attribution match, customer value and order match grades as three
 * report sections of their own, each with its own show/hide, on a live link and in a saved report.
 *
 * The same readings the analytics store tab draws, cut for a client: counts, shares and money only — no customer identity, no order
 * reference, no UTM text (the services select none). Rows flagged as demo are left out, so a report never rests on seeded data. A link
 * that hides revenue reads every money figure as null, and a section whose operator switch is off is never read at all.
 */
final class StoreIntelligenceSections
{
    public const KEYS = ['store_attribution', 'store_customers', 'store_match', 'store_trail', 'store_trail_totals', 'store_trail_platforms', 'store_trail_versus', 'store_trail_products'];

    /**
     * STORE-TRAIL-PARTS-001 (Owner 2026-12-22 23:20, «جزء تحليل مقارنة المتجر مع المنصات … واجزاء الاخرى لمقارنة المصادر من اي منصة هذا
     * اجعله فرعي وممكن اخفيه لانه يخص ادارة الحملة … اي جزء في التقارير يمكن ان اتحكم فيه بشكل دقيق جدا») — the source board's two parts
     * that name platforms are report sections of their own, under it: the orders by platform, and the platforms against the store. Each is
     * its own payload key, so a hidden part leaves the payload on every surface (page, print, files), live and saved alike.
     *
     * STORE-ADS-TOTALS-001 (Owner 2026-12-23 10:15) — every ad platform's count against the store, added up, is a part of its own too: it
     * names which platforms counted and no platform's own figure, so it can stay on a client's report with the two parts above hidden.
     *
     * STORE-ADS-PRODUCTS-001 (Owner 2026-12-23 11:28) — the products the orders from ads bought, by platform, is a part of its own too.
     */
    public const TRAIL_PARTS = ['store_trail_totals', 'store_trail_platforms', 'store_trail_versus', 'store_trail_products'];

    public function __construct(
        private readonly AttributionTransparency $transparency,
        private readonly StoreCustomerIntelligence $customers,
        private readonly StoreMatchGrades $match,
        private readonly StoreOrderTrail $trail,
    ) {}

    /**
     * @param  list<string>  $wanted  the section keys the report lets be shown
     * @return array<string, array<string, mixed>> only the sections that were wanted AND have something to say; the rest are absent
     */
    public function build(string $tenantId, string $projectId, Carbon $from, Carbon $to, bool $hideRevenue, array $wanted): array
    {
        $out = [];

        if (in_array('store_attribution', $wanted, true)) {
            $t = $this->transparency->threeSources($tenantId, $projectId, $from, $to);
            if (($t['rows'] ?? []) !== [] || is_array($t['store_unattributed'] ?? null)) {
                $out['store_attribution'] = $hideRevenue ? self::attributionWithoutMoney($t) : $t;
            }
        }
        if (in_array('store_customers', $wanted, true)) {
            $c = $this->customers->build($tenantId, $projectId, $from, $to, excludeDemo: true);
            if (($c['state'] ?? null) === 'ready') {
                $out['store_customers'] = $hideRevenue ? self::customersWithoutMoney($c) : $c;
            }
        }
        if (in_array('store_match', $wanted, true)) {
            $m = $this->match->build($tenantId, $projectId, $from, $to, excludeDemo: true);
            if (($m['state'] ?? null) === 'ready') {
                $out['store_match'] = $hideRevenue ? self::matchWithoutMoney($m) : $m;
            }
        }

        // STORE-TRAIL-001 — each order's platform → campaign → ad group → ad, and why a platform's claim differs. No order reference in a report.
        if (in_array('store_trail', $wanted, true)) {
            $t = $this->trail->build($tenantId, $projectId, $from, $to, excludeDemo: true, withPrevious: true);
            if (($t['state'] ?? null) === 'ready') {
                $t = self::trailForClient($t);
                $split = self::splitTrail(['store_trail' => $hideRevenue ? self::trailWithoutMoney($t) : $t]);
                $out['store_trail'] = $split['store_trail'];
                foreach (self::TRAIL_PARTS as $part) {
                    if (in_array($part, $wanted, true) && is_array($split[$part] ?? null)) {
                        $out[$part] = $split[$part];
                    }
                }
            }
        }

        return $out;
    }

    /**
     * STORE-TRAIL-PARTS-001 — the trail's platform-naming parts moved to their own keys: the orders by platform (`platforms`, and the window
     * before by platform) to `store_trail_platforms`, each platform's count and attribution window (`differences`, `windows`) to
     * `store_trail_versus`. The trail keeps the store's own totals and the window before's total from ads. Idempotent: a payload already
     * split passes through unchanged, and a saved report built before the split is cut the same way when it is read.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public static function splitTrail(array $payload): array
    {
        $t = $payload['store_trail'] ?? null;
        if (! is_array($t) || (! array_key_exists('platforms', $t) && ! array_key_exists('differences', $t) && ! array_key_exists('ads', $t) && ! array_key_exists('products', $t))) {
            return $payload;
        }
        // STORE-ADS-TOTALS-001 — the totals, as the trail built them; a snapshot saved before they existed adds them from its own parts.
        $ads = array_key_exists('ads', $t) ? $t['ads'] : StoreOrderTrail::adsAgainstStore(
            array_values((array) ($t['platforms'] ?? [])),
            array_values((array) ($t['differences'] ?? [])),
            (int) ($t['tiers']['unknown']['orders'] ?? 0),
        );
        if (is_array($ads)) {
            $payload['store_trail_totals'] ??= $ads;
        }
        unset($t['ads']);
        // STORE-ADS-PRODUCTS-001 — what the orders from ads bought; a snapshot saved before it has none, and none is made up.
        if (is_array($t['products'] ?? null)) {
            $payload['store_trail_products'] ??= $t['products'];
        }
        unset($t['products']);
        if (! array_key_exists('platforms', $t) && ! array_key_exists('differences', $t)) {
            $payload['store_trail'] = $t;

            return $payload;
        }
        $previous = is_array($t['previous'] ?? null) ? $t['previous'] : null;
        $payload['store_trail_platforms'] ??= [
            'platforms' => array_values((array) ($t['platforms'] ?? [])),
            'previous' => $previous === null ? null : array_values((array) ($previous['platforms'] ?? [])),
        ];
        $payload['store_trail_versus'] ??= [
            'differences' => array_values((array) ($t['differences'] ?? [])),
            'windows' => array_values((array) ($t['windows'] ?? [])),
        ];
        if ($previous !== null) {
            $previous['ads'] = array_sum(array_map(static fn ($p): int => is_array($p) ? (int) ($p['orders'] ?? 0) : 0, (array) ($previous['platforms'] ?? [])));
            unset($previous['platforms']);
            $t['previous'] = $previous;
        }
        unset($t['platforms'], $t['differences'], $t['windows']);
        $payload['store_trail'] = $t;

        return $payload;
    }

    /**
     * Every money figure of these sections taken out, as `build(hideRevenue: true)` would have written them: a saved report is built
     * with revenue shown, and a link hiding revenue reads it through this.
     *
     * @param  array<string, mixed>  $payload  a payload that may carry any of the three sections
     * @return array<string, mixed>
     */
    public static function withoutMoney(array $payload): array
    {
        if (is_array($payload['store_attribution'] ?? null)) {
            $payload['store_attribution'] = self::attributionWithoutMoney($payload['store_attribution']);
        }
        if (is_array($payload['store_customers'] ?? null)) {
            $payload['store_customers'] = self::customersWithoutMoney($payload['store_customers']);
        }
        if (is_array($payload['store_match'] ?? null)) {
            $payload['store_match'] = self::matchWithoutMoney($payload['store_match']);
        }
        if (is_array($payload['store_trail'] ?? null)) {
            $payload['store_trail'] = self::trailWithoutMoney($payload['store_trail']);
        }
        if (is_array($payload['store_trail_products']['items'] ?? null)) {
            $payload['store_trail_products'] = self::productsWithoutMoney($payload['store_trail_products']);
        }
        if (is_array($payload['store_trail_platforms']['platforms'] ?? null)) {
            $payload['store_trail_platforms']['platforms'] = array_map(static function ($p) {
                if (is_array($p) && array_key_exists('revenue', $p)) {
                    $p['revenue'] = null;
                }

                return $p;
            }, $payload['store_trail_platforms']['platforms']);
            if (is_array($payload['store_trail_platforms']['previous'] ?? null)) {
                $payload['store_trail_platforms']['previous'] = array_map(static function ($p) {
                    if (is_array($p) && array_key_exists('revenue', $p)) {
                        $p['revenue'] = null;
                    }

                    return $p;
                }, $payload['store_trail_platforms']['previous']);
            }
        }

        return $payload;
    }

    /**
     * @param  array<string, mixed>  $t
     * @return array<string, mixed>
     */
    private static function attributionWithoutMoney(array $t): array
    {
        $cell = static function (mixed $c): mixed {
            if (is_array($c)) {
                $c['revenue'] = null;
                $c['currency'] = null;
            }

            return $c;
        };
        $t['rows'] = array_map(static function ($r) use ($cell) {
            if (is_array($r)) {
                foreach (['platform_reported', 'store_confirmed', 'ga4_measured'] as $k) {
                    $r[$k] = $cell($r[$k] ?? null);
                }
            }

            return $r;
        }, (array) ($t['rows'] ?? []));
        if (is_array($t['store_unattributed'] ?? null)) {
            $t['store_unattributed']['revenue'] = null;
        }
        $t['store_currency'] = null;

        return $t;
    }

    /**
     * @param  array<string, mixed>  $c
     * @return array<string, mixed>
     */
    private static function customersWithoutMoney(array $c): array
    {
        if (is_array($c['clv'] ?? null)) {
            $c['clv']['average_revenue'] = null;
            $c['clv']['median_revenue'] = null;
        }
        if (is_array($c['rfm']['segments'] ?? null)) {
            $c['rfm']['segments'] = array_map(static function ($s) {
                if (is_array($s)) {
                    $s['net_revenue'] = null;
                    $s['average_revenue'] = null;
                }

                return $s;
            }, $c['rfm']['segments']);
        }

        return $c;
    }

    /**
     * @param  array<string, mixed>  $m
     * @return array<string, mixed>
     */
    private static function matchWithoutMoney(array $m): array
    {
        $m['grades'] = array_map(static function ($g) {
            if (is_array($g)) {
                $g['revenue'] = null;
            }

            return $g;
        }, (array) ($m['grades'] ?? []));
        $m['platforms'] = array_map(static function ($p) {
            if (is_array($p)) {
                $p['confirmed_revenue'] = null;
                $p['probable_revenue'] = null;
            }

            return $p;
        }, (array) ($m['platforms'] ?? []));

        return $m;
    }

    /**
     * STORE-TRAIL-EXEC-001 / STORE-SOURCE-CLIENT-001 (Owner 2026-12-22: «أسماء الحملات والمجموعات والإعلانات وجداول التفاصيل تبقى في الباك
     * إند وما تطلع في الواجهة»). What a report sends for the order-source board: the totals, each platform's real orders and sales,
     * the claims and the reasons. Each order row and every campaign, ad group and ad name are taken out on the server, so a public link
     * never carries them; `GET commerce/trail` keeps them for the workspace and MCP.
     *
     * @param  array<string,mixed>  $t
     * @return array<string,mixed>
     */
    public static function trailForClient(array $t): array
    {
        unset($t['recent']);
        $t['platforms'] = array_map(static function ($p) {
            if (is_array($p)) {
                unset($p['campaigns']);
            }

            return $p;
        }, (array) ($t['platforms'] ?? []));

        return $t;
    }

    /**
     * @param  array<string, mixed>  $p
     * @return array<string, mixed>
     */
    public static function productsWithoutMoney(array $p): array
    {
        $p['items'] = array_map(static function ($i) {
            if (is_array($i) && array_key_exists('revenue', $i)) {
                $i['revenue'] = null;
            }

            return $i;
        }, (array) ($p['items'] ?? []));

        return $p;
    }

    /**
     * @param  array<string, mixed>  $t
     * @return array<string, mixed>
     */
    public static function trailWithoutMoney(array $t): array
    {
        $strip = static function (array $rows) use (&$strip): array {
            return array_map(static function ($r) use (&$strip) {
                if (! is_array($r)) {
                    return $r;
                }
                if (array_key_exists('revenue', $r)) {
                    $r['revenue'] = null;
                }
                foreach (['campaigns', 'ad_sets', 'ads'] as $k) {
                    if (is_array($r[$k] ?? null)) {
                        $r[$k] = $strip($r[$k]);
                    }
                }

                return $r;
            }, $rows);
        };
        $t['tiers'] = $strip((array) ($t['tiers'] ?? []));
        if (array_key_exists('platforms', $t)) {
            $t['platforms'] = $strip((array) $t['platforms']);
        }
        $t['recent'] = $strip((array) ($t['recent'] ?? []));
        $t['others'] = $strip((array) ($t['others'] ?? []));
        if (is_array($t['previous']['platforms'] ?? null)) {
            $t['previous']['platforms'] = $strip($t['previous']['platforms']);
        }
        if (is_array($t['products'] ?? null)) {
            $t['products'] = self::productsWithoutMoney($t['products']);
        }
        $t['currency'] = null;

        return $t;
    }
}
