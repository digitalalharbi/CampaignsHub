<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Services;

use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Commerce\Models\CommerceOrder;
use App\Support\AdPlatforms;
use Illuminate\Support\Carbon;

/**
 * STORE-MATCH-GRADES-001 (Owner 2026-12-19) — how firmly each store order ties to an ad platform, order by order.
 *
 * The three-sources comparison puts the platforms' claimed totals beside the store's; this reads the other direction, from the
 * ORDER up: every confirmed (not cancelled) order of the window is placed in exactly one grade, by the evidence the order row
 * itself holds and nothing else —
 *
 *  - `confirmed`  the platform is proven: a click id the platform issued, or a UTM campaign matched to a campaign we discovered;
 *  - `probable`   the platform is only named: a `utm_source` word that maps to one platform (anybody can type it);
 *  - `contested`  two platforms' evidence disagree on the same order (a click id from one, a campaign from another): kept visible,
 *                 given to NEITHER platform, never counted twice;
 *  - `other`      evidence of a source that is not an ad platform (a newsletter UTM, a coupon or a creator's code, a referring site);
 *  - `unmatched`  no evidence at all — never guessed into a platform, never called «direct».
 *
 * Orders arrive through {@see ProjectOrders}, so a shop connected twice counts each sale once and a deselected store is out, and
 * the grades of one window always add up to the window's confirmed orders. The difference between a platform's claim and this
 * grading is a difference of method, NOT proof of double counting — that conclusion is only drawn for `contested`, where the
 * order's own evidence names two platforms.
 */
final class StoreMatchGrades
{
    public const GRADES = ['confirmed', 'probable', 'contested', 'other', 'unmatched'];

    private const CONFIRMED_METHODS = ['utm_campaign_id', 'utm_campaign_name', 'click_id_platform_only'];

    /** The platform a `utm_source` word names; the resolver only grades `utm_source_platform_only` when it knows the word. */
    private const SOURCE_PLATFORMS = [
        'facebook' => 'meta', 'fb' => 'meta', 'instagram' => 'meta', 'ig' => 'meta', 'meta' => 'meta',
        'google' => 'google', 'googleads' => 'google', 'google_ads' => 'google', 'adwords' => 'google',
        'tiktok' => 'tiktok', 'tt' => 'tiktok',
        'snapchat' => 'snapchat', 'snap' => 'snapchat',
        'twitter' => 'x', 'x' => 'x',
        'linkedin' => 'linkedin',
        'openai' => 'openai_ads', 'chatgpt' => 'openai_ads', 'openai_ads' => 'openai_ads', 'chatgpt_ads' => 'openai_ads',
    ];

    public function __construct(
        private readonly ProjectOrders $orders,
        private readonly OrderSourceEvidence $evidence,
    ) {}

    /** @return array<string, mixed> */
    public function build(string $tenantId, string $projectId, Carbon $from, Carbon $to, bool $excludeDemo = false): array
    {
        $loaded = $this->orders->forWindow($tenantId, $projectId, $from, $to);
        $orders = $loaded['orders']->reject(static fn (CommerceOrder $o): bool => $o->cancelled_at !== null || ($excludeDemo && (bool) $o->is_demo));

        $ids = $orders->pluck('external_campaign_id')->filter()->unique()->values()->all();
        $campaignPlatforms = $ids === [] ? [] : ExternalCampaign::withoutGlobalScopes()->whereIn('id', $ids)->pluck('provider', 'id')->all();

        $rows = [];
        foreach ($orders as $order) {
            $campaign = $order->external_campaign_id === null ? null : ($campaignPlatforms[(string) $order->external_campaign_id] ?? null);
            $rows[] = self::grade(
                (string) $order->attribution_method,
                $order->click_id_provider === null ? null : AdPlatforms::canonical((string) $order->click_id_provider),
                $campaign === null ? null : AdPlatforms::canonical((string) $campaign),
                $order->utm_source === null ? null : (string) $order->utm_source,
                $this->evidence->read($order)['method'],
                $order->netRevenue(),
            );
        }

        return self::summarise($rows) + [
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'duplicates_collapsed' => $loaded['duplicates_collapsed'],
        ];
    }

    /**
     * One order's grade, from what its row says. Pure.
     *
     * @param  string  $method  the resolver's stored verdict (`utm_campaign_id`, `click_id_platform_only`, `conflict`, `none`, …)
     * @param  ?string  $clickPlatform  the platform a click id names, canonical
     * @param  ?string  $campaignPlatform  the platform of the campaign the order's UTM matched, canonical
     * @param  ?string  $evidenceMethod  {@see OrderSourceEvidence::read()}'s method: what the row holds even when no platform is named
     * @return array{grade: string, platform: ?string, revenue: ?float}
     */
    public static function grade(string $method, ?string $clickPlatform, ?string $campaignPlatform, ?string $utmSource, ?string $evidenceMethod, ?float $revenue): array
    {
        if ($method === 'conflict') {
            return ['grade' => 'contested', 'platform' => null, 'revenue' => $revenue];
        }
        if (in_array($method, self::CONFIRMED_METHODS, true)) {
            return ['grade' => 'confirmed', 'platform' => $method === 'click_id_platform_only' ? $clickPlatform : $campaignPlatform, 'revenue' => $revenue];
        }
        if ($method === 'utm_source_platform_only') {
            return ['grade' => 'probable', 'platform' => $utmSource === null ? null : (self::SOURCE_PLATFORMS[strtolower(trim($utmSource))] ?? AdPlatforms::canonical($utmSource)), 'revenue' => $revenue];
        }
        if (in_array($evidenceMethod, ['utm_source', 'coupon', 'referral', 'utm_campaign', 'click_id', 'influencer_coupon'], true)) {
            return ['grade' => 'other', 'platform' => null, 'revenue' => $revenue];
        }

        return ['grade' => 'unmatched', 'platform' => null, 'revenue' => $revenue];
    }

    /**
     * @param  list<array{grade: string, platform: ?string, revenue: ?float}>  $rows
     * @return array<string, mixed>
     */
    public static function summarise(array $rows): array
    {
        $total = count($rows);
        $grades = array_fill_keys(self::GRADES, ['orders' => 0, 'revenue' => null, 'orders_without_money' => 0]);
        /** @var array<string, array{platform: string, confirmed: int, probable: int, confirmed_revenue: ?float, probable_revenue: ?float}> $byPlatform */
        $byPlatform = [];
        foreach ($rows as $r) {
            $g = &$grades[$r['grade']];
            $g['orders']++;
            if ($r['revenue'] === null) {
                $g['orders_without_money']++;
            } else {
                $g['revenue'] = ($g['revenue'] ?? 0.0) + $r['revenue'];
            }
            unset($g);

            if (in_array($r['grade'], ['confirmed', 'probable'], true) && $r['platform'] !== null) {
                $p = $byPlatform[$r['platform']] ?? ['platform' => $r['platform'], 'confirmed' => 0, 'probable' => 0, 'confirmed_revenue' => null, 'probable_revenue' => null];
                $p[$r['grade']]++;
                if ($r['revenue'] !== null) {
                    $key = $r['grade'].'_revenue';
                    $p[$key] = ($p[$key] ?? 0.0) + $r['revenue'];
                }
                $byPlatform[$r['platform']] = $p;
            }
        }
        foreach ($grades as &$g) {
            $g['revenue'] = $g['revenue'] === null ? null : round($g['revenue'], 2);
        }
        unset($g);
        $platforms = array_values(array_map(static function (array $p): array {
            $p['confirmed_revenue'] = $p['confirmed_revenue'] === null ? null : round($p['confirmed_revenue'], 2);
            $p['probable_revenue'] = $p['probable_revenue'] === null ? null : round($p['probable_revenue'], 2);

            return $p;
        }, $byPlatform));
        usort($platforms, static fn (array $a, array $b): int => ($b['confirmed'] + $b['probable']) <=> ($a['confirmed'] + $a['probable']));

        $matched = $grades['confirmed']['orders'] + $grades['probable']['orders'];

        return [
            'state' => $total === 0 ? 'empty' : 'ready',
            'orders' => $total,
            'grades' => $grades,
            'platforms' => $platforms,
            'coverage' => $total === 0 ? null : round($matched / $total, 4),
            'confirmed_share' => $total === 0 ? null : round($grades['confirmed']['orders'] / $total, 4),
        ];
    }
}
