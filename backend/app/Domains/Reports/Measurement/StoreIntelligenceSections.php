<?php

declare(strict_types=1);

namespace App\Domains\Reports\Measurement;

use App\Domains\Commerce\Services\StoreCustomerIntelligence;
use App\Domains\Commerce\Services\StoreJourney;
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
    public const KEYS = ['store_attribution', 'store_customers', 'store_match', 'store_trail', 'store_journey'];

    public function __construct(
        private readonly AttributionTransparency $transparency,
        private readonly StoreCustomerIntelligence $customers,
        private readonly StoreMatchGrades $match,
        private readonly StoreOrderTrail $trail,
        private readonly StoreJourney $journey,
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
                $out['store_trail'] = $hideRevenue ? self::trailWithoutMoney($t) : $t;
            }
        }

        // STORE-JOURNEY-001 — counts only, no money and no visitor id; a journey still collecting is shown only where the operator chose it.
        if (in_array('store_journey', $wanted, true)) {
            $j = $this->journey->build($tenantId, $projectId, $from, $to);
            if (($j['state'] ?? null) !== 'empty') {
                $out['store_journey'] = $j;
            }
        }

        return $out;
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
        $t['platforms'] = $strip((array) ($t['platforms'] ?? []));
        $t['recent'] = $strip((array) ($t['recent'] ?? []));
        $t['others'] = $strip((array) ($t['others'] ?? []));
        if (is_array($t['previous'] ?? null)) {
            $t['previous']['platforms'] = $strip((array) ($t['previous']['platforms'] ?? []));
        }
        $t['currency'] = null;

        return $t;
    }
}
