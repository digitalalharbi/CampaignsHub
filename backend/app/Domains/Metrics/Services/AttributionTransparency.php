<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Services;

use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\Services\ProjectOrders;
use App\Domains\Commerce\Services\ProjectStores;
use App\Domains\Integrations\Measurement\Ga4SiteAnalytics;
use App\Domains\Integrations\Measurement\MeasurementDailyMetric;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Models\DailyMetric;
use App\Support\AdPlatforms;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * REPORT-OBJECTIVE-005 — «كم بعنا؟», answered by naming who is answering.
 *
 * ## Two measurements, never one number
 *
 * A purchase is reported by two kinds of system that do not agree and are not supposed to.
 *
 *   - **Platform-Reported** — each ad platform's own count of the conversions IT believes its ads
 *     caused, under ITS attribution window, from ITS pixel. It is an estimate, it is the only number
 *     available before a store is connected, and it is the number the platform optimises against.
 *   - **Store-Confirmed** — the merchant's own ledger. One row per sale, with an order id.
 *
 * They are labelled separately and they stay separate. Printing one figure called «الطلبات» when two
 * systems answered differently forces the reader to guess which they are reading, and they will
 * guess the flattering one.
 *
 * ## Why there is no unified platform total
 *
 * `total_orders` on the platform-reported block is **null**, and the reason is stated in the payload.
 *
 * One sale that a shopper clicked from Snapchat on Tuesday and from Meta on Thursday is reported by
 * BOTH platforms, in full, as one conversion each. This is not a bug in either — each is answering
 * «did my ad contribute?» and each is right. Adding them answers a question nobody asked and prints
 * two orders where one sale happened.
 *
 * Deduplicating them would need a key both platforms carry and neither does: conversion payloads
 * name no order id, and no platform among the six exposes a click-to-order lookup for this purpose.
 * So the sum is not computed and not offered. «مجموع تقديرات المنصات» would still be read as a
 * number of orders by everyone who saw it, whatever it was labelled.
 *
 * The contract states it directly: without reliable dedup, per-platform figures are shown separately
 * and labelled `Platform-Reported` — never summed into unique unified orders.
 *
 * ## What CAN be totalled, and why
 *
 * The store's. An order id is a real dedup key, so store-confirmed orders carry `dedup: exact` and a
 * total that means what it says — after {@see ProjectOrders} removes the copies a shop connected
 * twice produces, which is the only duplicate this system can prove and therefore the only one it
 * removes.
 *
 * ## The per-platform comparison, which is the useful part
 *
 * For each platform, its own claim sits beside the orders the STORE recorded and attribution placed
 * on that platform. Those two are comparable — same platform, same window, same project — and the
 * gap between them is the single most actionable number on the page: it is that platform's
 * over-claim, in orders. It is stated as a difference and never as a correction; neither figure is
 * adjusted to match the other, because we do not know which is wrong.
 *
 * A platform with no store connected gets `store_confirmed_orders: null`, not `0`. Zero says the
 * platform claimed sales the shop never saw. Null says nobody checked.
 *
 * ## Click-through and view-through
 *
 * Read out of the attribution window the rows were collected under (`7d_click_1d_view` → 7 and 1),
 * never assumed. A window of `default` means the platform did not tell us, and both figures are null
 * with `window_known: false` — a defaulted «7 days» would be a claim about a client's data invented
 * by this file.
 */
final class AttributionTransparency
{
    /**
     * The one metric key that means «an order», matching {@see ObjectivePerformance} and the
     * dashboard exactly.
     *
     * `purchases` is stored too, and is NOT added to this. Summing both double-counts on any
     * integration that reports one sale under both keys, and — worse — would make this page disagree
     * with the CPA printed everywhere else in the product. One definition applied everywhere beats a
     * better definition applied here.
     */
    private const ORDERS_KEY = 'conversions';

    private const REVENUE_KEY = 'revenue';

    public function __construct(
        private readonly ProjectOrders $projectOrders,
        private readonly ProjectStores $projectStores,
        private readonly ReportingTimezone $timezones,
        private readonly Ga4SiteAnalytics $site,
        private readonly AttributionModelComparison $modelComparison,
        private readonly AttributionDisagreement $disagreement,
    ) {}

    /**
     * @param  list<string>  $providers  empty = every platform
     * @param  array<string,mixed>|null  $creditConfig  ATTRIB-CREDIT-001 — null (the default) leaves the fractional models off and the answer unchanged
     * @return array<string,mixed>
     */
    public function build(string $tenantId, string $projectId, Carbon $from, Carbon $to, array $providers = [], ?array $creditConfig = null): array
    {
        /*
         * COMMERCE-TZ-001 — the same window the funnel uses, measured on the same clock.
         *
         * This report and the funnel are read side by side and are expected to agree. Two services
         * each doing their own `startOfDay()` in the server's zone agreed only by coincidence, and
         * would have stopped agreeing the moment one of them was localised and the other was not.
         */
        $window = $this->timezones->window($projectId, $from, $to);
        $from = $window['from'];
        $to = $window['to'];

        $loaded = $this->projectOrders->forWindow($tenantId, $projectId, $from, $to);
        $hasStore = $this->projectStores->forProject($tenantId, $projectId)->isNotEmpty();

        $platformRows = $this->platformRows($projectId, $window['from_date'], $window['to_date'], $providers);
        $storeByPlatform = $hasStore ? $this->storeOrdersByPlatform($loaded['orders']) : [];

        /*
         * GA4-ANALYTICS-PRODUCT-001 — the third layer, beside the other two and never merged into them.
         *
         * GA4's view of each platform's PAID visits (session medium paid, session source the
         * platform): its sessions, the purchases GA4 counted in them, their revenue. Null when no
         * GA4 property is selected for the project, exactly like a missing store — nobody checked.
         */
        $ga4 = $this->site->paidByPlatform($tenantId, $projectId, Carbon::parse($window['from_date']), Carbon::parse($window['to_date']));

        $platforms = [];

        foreach ($platformRows as $provider => $row) {
            $confirmed = $storeByPlatform[$provider] ?? null;
            $measured = $ga4 === null ? null : ($ga4[$provider] ?? ['sessions' => 0.0, 'purchases' => 0.0, 'revenue' => 0.0, 'currency' => null]);

            $platforms[] = [
                'provider' => $provider,
                'platform_reported_orders' => round($row['orders'], 2),
                'platform_reported_revenue' => round($row['revenue'], 2),
                // Null, never 0, when there is no ledger to check against — see the class docblock.
                'store_confirmed_orders' => $hasStore ? ($confirmed['orders'] ?? 0) : null,
                'store_confirmed_revenue' => $hasStore ? round($confirmed['revenue'] ?? 0.0, 2) : null,
                'difference' => $hasStore ? round($row['orders'] - ($confirmed['orders'] ?? 0), 2) : null,
                'ratio' => $hasStore && ($confirmed['orders'] ?? 0) > 0
                    ? round($row['orders'] / $confirmed['orders'], 3)
                    : null,
                'attribution' => $this->attributionOf($row['windows']),
                'currency' => $row['currency'],
                'ga4_sessions' => $measured === null ? null : round($measured['sessions'], 2),
                'ga4_purchases' => $measured === null ? null : round($measured['purchases'], 2),
                'ga4_revenue' => $measured === null ? null : round($measured['revenue'], 2),
                'ga4_currency' => $measured['currency'] ?? null,
            ];
        }

        // PLATFORM-ORDER-001 — the product's order, not «whoever claimed most». A list that reorders
        // itself as the figures move makes a reader hunt for the same platform every time they look.
        $platforms = AdPlatforms::sortRows($platforms, 'provider');

        return [
            // The client's own dates — see ReportingTimezone::window().
            'period' => ['from' => $window['from_date'], 'to' => $window['to_date'], 'timezone' => $window['timezone']],
            'platform_reported' => $this->platformReported($platforms),
            'store_confirmed' => $this->storeConfirmed($hasStore, $loaded),
            'overlap' => $this->overlap($hasStore, $platforms, $loaded),
            'dedup' => $this->dedup($hasStore, $platforms, $loaded),
            'models' => $this->models($projectId, $window['from_date'], $window['to_date']),
            'unattributed' => $this->unattributed($hasStore, $loaded['orders']),
            // ATTRIBUTION-MODELS-001 — first touch, last touch, assists and paths on the same evidence the reconciliation reads.
            // CROSS-PLATFORM-ATTRIBUTION-DEPTH-001 — the same claim-versus-store pair, split across the window.
            'disagreement' => $this->disagreement->build($hasStore, $projectId, $window['from_date'], $window['to_date'], $loaded['orders'], $providers),
            'model_comparison' => $this->modelComparison->build($hasStore, $tenantId, $projectId, $loaded['orders'], $to, $platforms, $creditConfig),
            'reconciliation' => $this->reconciliation($hasStore, $platforms, $loaded, $projectId, $tenantId, $window['from_date'], $window['to_date'], $providers),
            // ATTRIB-CAMPAIGN-001 — per campaign, what the platform claimed beside what the store recorded (Thunder's two halves).
            'campaigns' => $this->campaignComparison($hasStore, $projectId, $window['from_date'], $window['to_date'], $loaded['orders'], $providers),
            'measurement' => [
                'label_ar' => 'ما قاسه الموقع',
                'label_en' => 'Site-Measured',
                'available' => $ga4 !== null,
                'basis_ar' => 'زيارات مدفوعة كما سجّلها الموقع: الوسيط مدفوع والمصدر هو المنصة. لا يُجمع مع ما أبلغت به المنصات ولا مع ما أكده المتجر.',
                'basis_en' => 'Paid visits as the website recorded them: a paid medium with the platform as source. Never added to what the platforms reported or to what the store confirmed.',
                'other_paid' => $ga4['other_paid'] ?? null,
            ],
        ];
    }

    /**
     * @param  list<array<string,mixed>>  $platforms
     * @return array<string,mixed>
     */
    private function platformReported(array $platforms): array
    {
        return [
            'label_ar' => 'ما أبلغت به المنصات',
            'label_en' => 'Platform-Reported',
            'basis_ar' => 'كل منصة تحسب التحويلات التي تعتقد أن إعلانها تسبب بها، وفق نافذة الإسناد الخاصة بها.',
            'basis_en' => "Each platform's own count of the conversions it believes its ads caused, under its own attribution window.",
            'platforms' => $platforms,
            /*
             * Null on purpose, and the reason travels with it so no surface has to remember the rule.
             * A UI that received a number here would print it, whatever the label said.
             */
            'total_orders' => null,
            'total_revenue' => null,
            'total_withheld' => true,
            'total_withheld_reason' => 'no_shared_order_key_across_platforms',
            'total_withheld_ar' => 'لا يوجد مفتاح مشترك يربط تحويل منصة بتحويل منصة أخرى، فالبيعة الواحدة قد تُبلَّغ من أكثر من منصة. الجمع ينتج عدد طلبات غير حقيقي، ولذلك لا يُحسب.',
            'total_withheld_en' => 'No shared key links one platform’s conversion to another’s, so a single sale can be reported by more than one platform. Summing produces an order count that never happened, so it is not computed.',
        ];
    }

    /**
     * @param  array{orders:Collection<int,CommerceOrder>,duplicates_collapsed:int,duplicated_shops:list<array<string,mixed>>}  $loaded
     * @return array<string,mixed>
     */
    private function storeConfirmed(bool $hasStore, array $loaded): array
    {
        if (! $hasStore) {
            return [
                'label_ar' => 'ما أكّده المتجر',
                'label_en' => 'Store-Confirmed',
                'available' => false,
                'unavailable_reason' => 'no_store_connected',
                'unavailable_ar' => 'لا يوجد متجر مربوط بهذا المشروع، فلا يوجد سجل مبيعات يمكن التأكد منه.',
                'unavailable_en' => 'No store is connected to this project, so there is no ledger to confirm against.',
                'orders' => null,
                'revenue' => null,
                'currency' => null,
            ];
        }

        /** @var Collection<int,CommerceOrder> $live */
        $live = $loaded['orders']->filter(fn (CommerceOrder $o) => $o->cancelled_at === null);

        return [
            'label_ar' => 'ما أكّده المتجر',
            'label_en' => 'Store-Confirmed',
            'available' => true,
            'unavailable_reason' => null,
            'basis_ar' => 'دفتر التاجر نفسه: صف واحد لكل بيعة، لكل منها رقم طلب.',
            'basis_en' => "The merchant's own ledger: one row per sale, each with an order id.",
            'orders' => $live->count(),
            'revenue' => round((float) $live->sum(fn (CommerceOrder $o) => $o->netRevenue() ?? 0.0), 2),
            /*
             * The REPORTING currency, which since COMMERCE-FX-001 is what every order row is stated
             * in — so reading it off the first order is now a fact rather than the guess it used to
             * be. Before the conversion existed this line named one shop's currency and applied it to
             * a sum that could contain several.
             */
            'currency' => $live->first()?->currency,
            // Orders whose conversion could not be vouched for, and are therefore missing from the
            // revenue above. Stated here so «مؤكَّد من المتجر» is never quietly incomplete.
            'orders_with_money_withheld' => $live->filter(fn (CommerceOrder $o) => $o->moneyWithheld())->count(),
            'cancelled_orders' => $loaded['orders']->count() - $live->count(),
            'attributed_orders' => $live->whereNotNull('external_campaign_id')->count(),
            'duplicates_collapsed' => $loaded['duplicates_collapsed'],
            'shops_connected_more_than_once' => $loaded['duplicated_shops'],
        ];
    }

    /**
     * CROSS-PLATFORM-ATTRIBUTION-DEPTH-001 — how much of what the platforms claim is the same sale.
     *
     * ## The question this answers, and the one it refuses
     *
     * Every platform counts a purchase it believes it caused, on its own window, with no knowledge of
     * the others. Add them up and one order bought after a TikTok video and a Meta retargeting ad is
     * two orders. That is the single most common way an advertising report overstates itself, and it
     * is invisible per platform: each number is honest on its own terms.
     *
     * The shop's ledger has one row per sale. So the arithmetic that IS available is a floor:
     *
     *     claimed − confirmed = at least this many claims are not distinct sales
     *
     * «At least», never «exactly». A claim that is not a distinct confirmed sale is one of three
     * things, and nothing here can tell them apart: two platforms claiming the same order, a platform
     * claiming a sale that never happened, or a real sale the shop cannot see (a phone order, a
     * different shop, an order outside the window). Naming it «duplicate conversions» would be a
     * claim about which — and the interesting one, overlap, is the one it would be asserting without
     * evidence.
     *
     * ## What it is not
     *
     * It is not identity-level attribution. There is no join between a click and a buyer here and
     * there cannot be: conversions carry no order id, and no ad platform here exposes a
     * click-to-order lookup — the same reason `dedup.platform_reported.status` is `not_possible`.
     *
     * ## Coverage is stated beside it, because it bounds how much the number means
     *
     * Only orders the shop could attribute to a campaign are comparable at all. If half the ledger
     * carries no attribution, the gap below is measured against half a shop, and a reader who is not
     * told that will read it as a claim about the whole one.
     *
     * @param  list<array<string,mixed>>  $platforms
     * @param  array{orders:Collection<int,CommerceOrder>,duplicates_collapsed:int,duplicated_shops:list<array<string,mixed>>}  $loaded
     * @return array<string,mixed>
     */
    private function overlap(bool $hasStore, array $platforms, array $loaded): array
    {
        if (! $hasStore) {
            return [
                'available' => false,
                'reason' => 'no_store_connected',
                'note_ar' => 'بلا متجر مربوط لا يوجد دفتر واحد تُقارَن به مزاعم المنصات، فلا يمكن قياس التداخل.',
                'note_en' => 'With no store connected there is no single ledger to compare the platforms’ claims against, so overlap cannot be measured.',
            ];
        }

        /** @var Collection<int,CommerceOrder> $live */
        $live = $loaded['orders']->filter(fn (CommerceOrder $o) => $o->cancelled_at === null);

        $claimed = array_sum(array_map(
            static fn (array $p): float => (float) $p['platform_reported_orders'],
            $platforms,
        ));
        $confirmed = $live->count();
        $attributed = $live->whereNotNull('external_campaign_id')->count();

        return [
            'available' => true,
            'reason' => null,
            'platforms_claim' => round($claimed, 2),
            'store_confirms' => $confirmed,
            /*
             * Floored at zero on purpose. Platforms claiming FEWER sales than the shop recorded is an
             * ordinary state — organic orders, a platform that under-reports, a window mismatch — and
             * it is not negative overlap. It is simply no evidence of double counting.
             */
            'at_least_duplicated' => max(0, (int) round($claimed - $confirmed)),
            'claims_per_confirmed_sale' => $confirmed > 0 ? round($claimed / $confirmed, 3) : null,
            // What share of the ledger could be attributed at all — the bound on everything above.
            'attributed_orders' => $attributed,
            'coverage' => $confirmed > 0 ? round($attributed / $confirmed, 3) : null,
            'platforms_compared' => count($platforms),
            'note_ar' => 'الفرق حدٌّ أدنى وليس عددًا مؤكدًا: المطالبة التي لا تقابلها بيعة مؤكدة قد تكون طلبًا نسبته منصتان لنفسيهما، أو مبيعة لم تحدث، أو بيعة حقيقية لا يراها المتجر.',
            'note_en' => 'The difference is a floor, not a count: a claim with no confirmed sale behind it may be one order two platforms both claimed, a sale that never happened, or a real sale the shop cannot see.',
        ];
    }

    /**
     * The dedup verdict — separately for each measurement, because they have different answers.
     *
     * @param  list<array<string,mixed>>  $platforms
     * @param  array{duplicates_collapsed:int,duplicated_shops:list<array<string,mixed>>}  $loaded
     * @return array<string,mixed>
     */
    private function dedup(bool $hasStore, array $platforms, array $loaded): array
    {
        $comparable = array_values(array_filter(
            $platforms,
            static fn (array $p): bool => $p['store_confirmed_orders'] !== null && $p['store_confirmed_orders'] > 0,
        ));

        return [
            'platform_reported' => [
                'status' => 'not_possible',
                'reason_ar' => 'التحويلات لا تحمل رقم طلب، ولا تتيح أي من المنصات الست ربط نقرة بطلبية. لا يمكن إثبات أن تحويلين من منصتين هما البيعة نفسها.',
                'reason_en' => 'Conversions carry no order id, and no ad platform exposes a click-to-order lookup. Two conversions from two platforms cannot be proven to be one sale.',
                'may_be_summed' => false,
            ],
            'store_confirmed' => [
                'status' => $hasStore ? 'exact' : 'unavailable',
                'key' => $hasStore ? 'provider + shop id + order id' : null,
                'reason_ar' => $hasStore
                    ? 'لكل طلبية رقم في المتجر، فالمفتاح حقيقي. النسخ الناتجة عن ربط المتجر أكثر من مرة تُدمج قبل أي عملية حساب.'
                    : 'لا يوجد متجر مربوط.',
                'reason_en' => $hasStore
                    ? 'Every order has a store id, so the key is real. Copies produced by a shop connected more than once are collapsed before any figure is computed.'
                    : 'No store is connected.',
                'may_be_summed' => $hasStore,
                'duplicates_collapsed' => $loaded['duplicates_collapsed'],
            ],
            /*
             * The comparison is per platform and never rolled up.
             *
             * A single «المنصات تبالغ بنسبة 40%» would need the unified platform total this whole
             * class refuses to produce, and it would be the number everybody quotes.
             */
            'comparison_ar' => 'كل منصة تُقارَن بطلبات المتجر التي أُسندت إليها. لا يوجد إجمالي موحّد للمنصات.',
            'comparison_en' => 'Each platform is compared against the store orders attribution placed on it. There is no unified platform total.',
            'comparable_platforms' => count($comparable),
        ];
    }

    /**
     * Attribution windows for one platform, decomposed into click-through and view-through.
     *
     * @param  array<string,int>  $windows  window string => rows collected under it
     * @return array<string,mixed>
     */
    private function attributionOf(array $windows): array
    {
        arsort($windows);
        $names = array_keys($windows);

        $click = null;
        $view = null;
        $known = false;

        foreach ($names as $name) {
            if (preg_match('/(\d+)d[_-]?click/i', $name, $m) === 1) {
                $click = max($click ?? 0, (int) $m[1]);
                $known = true;
            }

            if (preg_match('/(\d+)d[_-]?view/i', $name, $m) === 1) {
                $view = max($view ?? 0, (int) $m[1]);
                $known = true;
            }
        }

        return [
            'windows' => array_map(
                static fn (string $name): array => ['window' => $name, 'rows' => $windows[$name]],
                $names,
            ),
            /*
             * More than one window inside a single platform's figures means those figures were
             * collected under different rules and are not internally comparable. Said out loud rather
             * than resolved by taking the commonest.
             */
            'mixed_windows' => count($names) > 1,
            'window_known' => $known,
            'click_through_days' => $click,
            'view_through_days' => $view,
            'includes_view_through' => $known ? ($view !== null && $view > 0) : null,
            'unknown_ar' => $known ? null : 'لم تُرسل المنصة نافذة إسناد مع هذه الأرقام.',
            'unknown_en' => $known ? null : 'The platform sent no attribution window with these figures.',
        ];
    }

    /**
     * The attribution MODEL, which is governance rather than measurement — it is set on the campaign
     * by whoever runs it, and a campaign with none set says `unset` rather than being given a default.
     *
     * @return list<array<string,mixed>>
     */
    private function models(string $projectId, string $fromDate, string $toDate): array
    {
        $campaignIds = DailyMetric::withoutGlobalScopes()
            ->where('project_id', $projectId)
            ->whereBetween('metric_date', [$fromDate, $toDate])
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->whereNotNull('unified_campaign_id')
            ->distinct()
            ->pluck('unified_campaign_id')
            ->all();

        if ($campaignIds === []) {
            return [];
        }

        return UnifiedCampaign::withoutGlobalScopes()
            ->whereIn('id', $campaignIds)
            ->get(['id', 'name', 'attribution_model', 'attribution_window'])
            ->groupBy(fn (UnifiedCampaign $c) => (string) ($c->attribution_model ?: 'unset'))
            ->map(fn (Collection $group, string $model): array => [
                'model' => $model,
                'is_set' => $model !== 'unset',
                'campaigns' => $group->count(),
                'campaign_names' => $group->take(10)->pluck('name')->values()->all(),
                'windows' => $group
                    ->pluck('attribution_window')
                    ->map(fn ($w) => (string) ($w ?: 'unset'))
                    ->unique()
                    ->values()
                    ->all(),
            ])
            ->values()
            ->all();
    }

    /**
     * Orders the resolver could not place. Reported, never distributed.
     *
     * @param  Collection<int,CommerceOrder>  $orders
     * @return array<string,mixed>
     */
    private function unattributed(bool $hasStore, Collection $orders): array
    {
        if (! $hasStore) {
            return ['available' => false, 'orders' => null, 'revenue' => null, 'share' => null, 'by_method' => []];
        }

        /** @var Collection<int,CommerceOrder> $live */
        $live = $orders->filter(fn (CommerceOrder $o) => $o->cancelled_at === null);
        $none = $live->filter(fn (CommerceOrder $o) => $o->external_campaign_id === null);

        /*
         * WHY each unplaced order could not be placed — grouped over `$none`, not over every order.
         *
         * Grouping the whole set put `utm_campaign_id` at the top of a block headed «طلبات بلا إسناد»,
         * which is a contradiction: those orders WERE placed. Found live, in the payload, not by the
         * suite — the count above it was right the whole time, and only the breakdown lied.
         */
        $byMethod = $none
            ->groupBy(fn (CommerceOrder $o) => (string) ($o->attribution_method ?: 'not_resolved'))
            ->map(fn (Collection $g, string $method): array => ['method' => $method, 'orders' => $g->count()])
            ->sortByDesc('orders')
            ->values()
            ->all();

        return [
            'available' => true,
            'orders' => $none->count(),
            'revenue' => round((float) $none->sum(fn (CommerceOrder $o) => $o->netRevenue() ?? 0.0), 2),
            'share' => $live->count() > 0 ? round($none->count() / $live->count(), 4) : null,
            'by_method' => $byMethod,
            'note_ar' => 'الطلبات غير المسندة تبقى ضمن إجمالي المتجر ولا تُوزَّع على أي حملة.',
            'note_en' => 'Unattributed orders stay in the store total and are distributed to no campaign.',
        ];
    }

    /**
     * Platform-reported figures, one row per provider, with the windows they arrived under.
     *
     * @param  list<string>  $providers
     * @return array<string,array{orders:float,revenue:float,currency:?string,windows:array<string,int>}>
     */
    /**
     * ATTRIBUTION-RECONCILIATION-001 — Owner directive 2026-10-09 §50: four truth layers and one ledger.
     *
     * The sections above already keep the platforms' claims apart and set them beside the store. This
     * block is the step after that: the merchant's ledger placed on the platforms by the strongest
     * evidence each order carries — a campaign named by the platform's own id, then a campaign named
     * by name, then a click id that proves the platform alone, then a UTM source that names it — so a
     * sale two platforms both claimed is ONE order on ONE row, and the claim with no order behind it
     * is an overclaim stated per platform. Unattributed orders stay unattributed; a conflicting signal
     * follows ATTRIB-001 (the click id's platform, no campaign) and is counted as such. GA4 is its own
     * layer, read where it was synced and absent where it was not, and never blended into anybody's
     * total. Every ROAS names its basis; there is no ROAS without one.
     *
     * @param  list<array<string,mixed>>  $platforms  the platform-reported rows built above
     * @param  array{orders:Collection<int,CommerceOrder>}  $loaded
     * @param  list<string>  $providers
     * @return array<string,mixed>
     */
    private function reconciliation(bool $hasStore, array $platforms, array $loaded, string $projectId, string $tenantId, string $fromDate, string $toDate, array $providers): array
    {
        $spend = $this->spendByPlatform($projectId, $fromDate, $toDate, $providers);
        $measurement = $this->measurement($tenantId, $projectId, $fromDate, $toDate);
        $labels = [
            'platform_reported' => ['ar' => 'ما أبلغت به المنصات', 'en' => 'Platform-reported'],
            'measurement' => ['ar' => 'القياس', 'en' => 'Measurement'],
            'commerce' => ['ar' => 'ما أكّده المتجر', 'en' => 'Commerce truth'],
            'reconciled' => ['ar' => 'المُسوّى', 'en' => 'Reconciled'],
        ];

        $claimed = [];
        foreach ($platforms as $p) {
            $claimed[$p['provider']] = $p;
        }

        if (! $hasStore) {
            $rows = [];
            foreach ($claimed as $provider => $p) {
                $rows[] = $this->reconciledRow($provider, $p, $spend[$provider] ?? 0.0, null, null, null);
            }

            return [
                'available' => false,
                'unavailable_reason' => 'no_store_connected',
                'note_ar' => 'بلا متجر مربوط لا يوجد دفتر طلبات يُسوّى عليه؛ تبقى مزاعم المنصات مزاعم.',
                'note_en' => 'With no store connected there is no order ledger to reconcile against; the platforms’ claims remain claims.',
                'layers' => $labels,
                'measurement' => $measurement,
                'business_roas' => ['basis' => 'store_confirmed', 'value' => null, 'revenue' => null, 'spend' => round(array_sum($spend), 2)],
                'platforms' => AdPlatforms::sortRows($rows, 'provider'),
                'unattributed' => null,
                'conflict' => null,
                'influencer' => null,
                'ledger' => null,
            ];
        }

        $live = $loaded['orders']->filter(fn (CommerceOrder $o) => $o->cancelled_at === null);
        $campaignIds = $live->pluck('external_campaign_id')->filter()->unique()->values()->all();
        $campaigns = $campaignIds === []
            ? collect()
            : ExternalCampaign::withoutGlobalScopes()->whereIn('id', $campaignIds)->get(['id', 'provider', 'name'])->keyBy(fn (ExternalCampaign $c) => (string) $c->getKey());

        $placed = [];
        $unattributed = ['orders' => 0, 'revenue' => 0.0];
        $conflict = ['orders' => 0, 'revenue' => 0.0];
        $influencer = ['orders' => 0, 'revenue' => 0.0, 'currency' => null, 'codes' => []];
        $ledger = [];

        foreach ($live as $order) {
            $campaign = $order->external_campaign_id === null ? null : $campaigns->get((string) $order->external_campaign_id);
            // ATTRIBUTION-MODELS-001 — the same reading the model comparison uses, so «last touch» and «reconciled» cannot drift.
            $touch = OrderTouch::of($order, $campaign);
            $method = $touch['method'];
            $platform = $touch['platform'];
            $revenue = $order->netRevenue() ?? 0.0;
            $rank = self::EVIDENCE_RANK[$method] ?? 7;
            $viaCoupon = $touch['via_coupon'];

            if ($viaCoupon) {
                // ATTR-EVIDENCE-INFLUENCER-COUPON-001 — placed on the creator's code, its own layer: not a platform, not unattributed.
                $code = (string) $order->coupon_code;
                $influencer['currency'] ??= $order->currency;
                $influencer['orders']++;
                $influencer['revenue'] += $revenue;
                $influencer['codes'][$code] ??= ['code' => $code, 'orders' => 0, 'revenue' => 0.0];
                $influencer['codes'][$code]['orders']++;
                $influencer['codes'][$code]['revenue'] += $revenue;
            } elseif ($platform === null) {
                $unattributed['orders']++;
                $unattributed['revenue'] += $revenue;
            } else {
                $placed[$platform] ??= ['orders' => 0, 'revenue' => 0.0];
                $placed[$platform]['orders']++;
                $placed[$platform]['revenue'] += $revenue;
            }
            if ($method === 'conflict') {
                $conflict['orders']++;
                $conflict['revenue'] += $revenue;
            }

            $ledger[] = [
                'reference' => $order->reference !== null && $order->reference !== '' ? (string) $order->reference : (string) $order->external_id,
                'placed_at' => $order->placed_at?->toDateString(),
                'platform' => $platform,
                'campaign' => $campaign?->name,
                'method' => $method,
                'evidence_rank' => $rank,
                'coupon' => $viaCoupon ? (string) $order->coupon_code : null,
                'revenue' => round($revenue, 2),
                'refunded' => round((float) $order->refunded_total, 2),
                'currency' => $order->currency,
            ];
        }

        usort($ledger, static fn (array $a, array $b): int => [$a['evidence_rank'], $b['placed_at'] ?? ''] <=> [$b['evidence_rank'], $a['placed_at'] ?? '']);

        $rows = [];
        foreach (array_unique([...array_keys($claimed), ...array_keys($placed)]) as $provider) {
            $p = $claimed[$provider] ?? null;
            $got = $placed[$provider] ?? ['orders' => 0, 'revenue' => 0.0];
            $claim = $p === null ? 0.0 : (float) $p['platform_reported_orders'];
            $rows[] = $this->reconciledRow(
                $provider,
                $p,
                $spend[$provider] ?? 0.0,
                $got['orders'],
                round($got['revenue'], 2),
                max(0, (int) round($claim) - $got['orders']),
            );
        }

        $totalSpend = array_sum($spend);
        $ledgerRevenue = array_sum(array_map(static fn (array $r): float => (float) $r['revenue'], $ledger));

        return [
            'available' => true,
            'unavailable_reason' => null,
            /*
             * Business ROAS — the merchant's net revenue in the window, attributed or not, over every
             * riyal spent on every platform. The one ROAS that does not depend on who claimed what.
             */
            'business_roas' => [
                'basis' => 'store_confirmed',
                'value' => $totalSpend > 0 && $ledgerRevenue > 0 ? round($ledgerRevenue / $totalSpend, 2) : null,
                'revenue' => round($ledgerRevenue, 2),
                'spend' => round($totalSpend, 2),
            ],
            'note_ar' => 'كل طلب في الدفتر يُوضع مرة واحدة على المنصة التي يحملها أقوى دليل فيه. المزاعم تبقى مزاعم، والفرق بين المزعوم والمُسوّى هو المطالبة الزائدة لكل منصة.',
            'note_en' => 'Each ledger order is placed once, on the platform its strongest evidence names. Claims stay claims; the gap between claimed and reconciled is each platform’s overclaim.',
            'layers' => $labels,
            'measurement' => $measurement,
            'platforms' => AdPlatforms::sortRows($rows, 'provider'),
            'unattributed' => ['orders' => $unattributed['orders'], 'revenue' => round($unattributed['revenue'], 2)],
            'conflict' => ['orders' => $conflict['orders'], 'revenue' => round($conflict['revenue'], 2)],
            'influencer' => [
                'orders' => $influencer['orders'],
                'revenue' => round($influencer['revenue'], 2),
                'currency' => $influencer['currency'],
                'codes' => array_values(array_map(static fn (array $c): array => [...$c, 'revenue' => round($c['revenue'], 2)], $influencer['codes'])),
            ],
            'ledger' => [
                'total' => count($ledger),
                'truncated' => count($ledger) > self::LEDGER_CAP,
                'cap' => self::LEDGER_CAP,
                'rows' => array_slice($ledger, 0, self::LEDGER_CAP),
            ],
        ];
    }

    /** The evidence order a ledger row sorts by: what the platform itself can prove first. */
    private const EVIDENCE_RANK = [
        'utm_campaign_id' => 1,
        'utm_campaign_name' => 2,
        'click_id_platform_only' => 3,
        // ATTR-EVIDENCE-INFLUENCER-COUPON-001 — below a platform's click id, above a bare utm_source.
        'influencer_coupon' => 4,
        'utm_source_platform_only' => 5,
        'conflict' => 6,
        'none' => 7,
    ];

    private const LEDGER_CAP = 200;

    /** @return array<string,mixed> */
    private function reconciledRow(string $provider, ?array $claim, float $spend, ?int $orders, ?float $revenue, ?int $overclaim): array
    {
        $claimedOrders = $claim === null ? 0.0 : (float) $claim['platform_reported_orders'];
        $claimedRevenue = $claim === null ? 0.0 : (float) $claim['platform_reported_revenue'];

        return [
            'provider' => $provider,
            'spend' => round($spend, 2),
            'platform_reported_orders' => round($claimedOrders, 2),
            'platform_reported_revenue' => round($claimedRevenue, 2),
            'reconciled_orders' => $orders,
            'reconciled_revenue' => $revenue,
            'overclaim_orders' => $overclaim,
            /*
             * Two bases per platform, each named: what the platform claims, and what the ledger placed
             * on it. The third basis the Owner names — business ROAS — is not a platform's number: it
             * is the whole ledger over the whole spend and lives on the block, below.
             */
            'roas' => [
                'platform_reported' => [
                    'basis' => 'platform_reported',
                    'value' => $spend > 0 && $claimedRevenue > 0 ? round($claimedRevenue / $spend, 2) : null,
                ],
                'reconciled' => [
                    'basis' => 'reconciled',
                    'value' => $spend > 0 && ($orders ?? 0) > 0 && ($revenue ?? 0.0) > 0 ? round((float) $revenue / $spend, 2) : null,
                ],
            ],
        ];
    }

    /** @return array<string,float> canonical platform → spend in the window */
    private function spendByPlatform(string $projectId, string $fromDate, string $toDate, array $providers): array
    {
        $rows = DailyMetric::withoutGlobalScopes()
            ->where('project_id', $projectId)
            ->whereBetween('metric_date', [$fromDate, $toDate])
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->where('metric_key', 'spend')
            ->when($providers !== [], fn ($q) => $q->whereIn('provider', $providers))
            ->groupBy('provider')
            ->select('provider')
            ->selectRaw('SUM(value) AS total')
            ->toBase()
            ->get();
        $out = [];
        foreach ($rows as $row) {
            $key = AdPlatforms::canonical((string) $row->provider);
            $out[$key] = ($out[$key] ?? 0.0) + (float) $row->total;
        }

        return $out;
    }

    /**
     * GA4's own count of what happened on the site — a third layer, never a correction to the others.
     *
     * @return array<string,mixed>
     */
    private function measurement(string $tenantId, string $projectId, string $fromDate, string $toDate): array
    {
        $rows = MeasurementDailyMetric::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('project_id', $projectId)
            ->whereBetween('metric_date', [$fromDate, $toDate])
            ->whereIn('metric_key', ['transactions', 'revenue'])
            ->groupBy('metric_key')
            ->select('metric_key')
            ->selectRaw('SUM(value) AS total')
            ->selectRaw('MAX(currency) AS currency')
            ->toBase()
            ->get()
            ->keyBy('metric_key');

        if ($rows->isEmpty()) {
            return [
                'available' => false,
                'basis' => 'measurement',
                'unavailable_reason' => 'no_measurement_rows',
                'note_ar' => 'لم تُقرأ أي أرقام قياس لهذه الفترة — لا قياس للموقع مربوط أو لم تُزامَن بعد.',
                'note_en' => 'No measurement figures were read for this period — no website property is connected, or none has synced yet.',
                'transactions' => null,
                'revenue' => null,
                'currency' => null,
            ];
        }

        return [
            'available' => true,
            'basis' => 'measurement',
            'unavailable_reason' => null,
            'note_ar' => 'ما سجّله قياس الموقع على الموقع نفسه. طبقة قائمة بذاتها، لا تُصحّح المنصات ولا الدفتر ولا تُخلط بهما.',
            'note_en' => 'What the website property counted on the site itself. A layer of its own — it corrects neither the platforms nor the ledger and is blended into neither.',
            'transactions' => isset($rows['transactions']) ? (float) $rows['transactions']->total : null,
            'revenue' => isset($rows['revenue']) ? round((float) $rows['revenue']->total, 2) : null,
            'currency' => $rows['revenue']->currency ?? null,
        ];
    }

    private function platformRows(string $projectId, string $fromDate, string $toDate, array $providers): array
    {
        $rows = DailyMetric::withoutGlobalScopes()
            ->where('project_id', $projectId)
            ->whereBetween('metric_date', [$fromDate, $toDate])
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->whereIn('metric_key', [self::ORDERS_KEY, self::REVENUE_KEY])
            ->when($providers !== [], fn ($q) => $q->whereIn('provider', $providers))
            ->groupBy('provider', 'metric_key', 'attribution_window', 'project_currency')
            ->select('provider', 'metric_key', 'attribution_window', 'project_currency')
            ->selectRaw('SUM(value) AS total')
            ->selectRaw('COUNT(*) AS rows_count')
            ->toBase()
            ->get();

        $out = [];

        foreach ($rows as $row) {
            $provider = AdPlatforms::canonical((string) $row->provider);
            $out[$provider] ??= ['orders' => 0.0, 'revenue' => 0.0, 'currency' => null, 'windows' => []];

            if ($row->metric_key === self::ORDERS_KEY) {
                $out[$provider]['orders'] += (float) $row->total;
            } else {
                $out[$provider]['revenue'] += (float) $row->total;
                $out[$provider]['currency'] ??= $row->project_currency !== null ? (string) $row->project_currency : null;
            }

            $window = (string) ($row->attribution_window ?: 'default');
            $out[$provider]['windows'][$window] = ($out[$provider]['windows'][$window] ?? 0) + (int) $row->rows_count;
        }

        return $out;
    }

    /**
     * ATTRIB-CAMPAIGN-001 — Owner 2026-11-20 (the Thunder model): each campaign's platform-reported orders, revenue and ROAS
     * beside the orders the store matched to that same campaign (UTM, click id or creator code), their net revenue and
     * refunds. The verdict is read from the gap: the platform over-claims, under-claims, or the two agree. With no store
     * connected the store half is null — never zero — and no verdict is given.
     *
     * @param  Collection<int,CommerceOrder>  $orders
     * @return list<array<string,mixed>>
     */
    private function campaignComparison(bool $hasStore, string $projectId, string $fromDate, string $toDate, Collection $orders, array $providers): array
    {
        $rows = DailyMetric::withoutGlobalScopes()
            ->where('project_id', $projectId)
            ->whereBetween('metric_date', [$fromDate, $toDate])
            ->tap(fn ($q) => BoundAccountVisibility::apply($q, 'daily_metrics'))
            ->whereNotNull('external_campaign_id')
            ->whereIn('metric_key', ['spend', self::ORDERS_KEY, self::REVENUE_KEY])
            ->when($providers !== [], fn ($q) => $q->whereIn('provider', $providers))
            ->groupBy('external_campaign_id', 'metric_key')
            ->select('external_campaign_id', 'metric_key')
            ->selectRaw('SUM(value) AS total')
            ->toBase()
            ->get();

        $platform = [];
        foreach ($rows as $r) {
            $platform[(string) $r->external_campaign_id][(string) $r->metric_key] = (float) $r->total;
        }

        $store = [];
        if ($hasStore) {
            foreach ($orders as $order) {
                if ($order->cancelled_at !== null || $order->external_campaign_id === null) {
                    continue;
                }
                $id = (string) $order->external_campaign_id;
                $store[$id] ??= ['orders' => 0, 'revenue' => 0.0, 'refunds' => 0.0];
                $store[$id]['orders']++;
                $store[$id]['revenue'] += $order->netRevenue() ?? 0.0;
                $store[$id]['refunds'] += (float) ($order->refunded_total ?? 0);
            }
        }

        $ids = array_values(array_unique([...array_keys($platform), ...array_keys($store)]));
        if ($ids === []) {
            return [];
        }

        $campaigns = ExternalCampaign::withoutGlobalScopes()->whereIn('id', $ids)->get(['id', 'name', 'provider'])->keyBy('id');

        $out = [];
        foreach ($ids as $id) {
            $p = $platform[$id] ?? [];
            $claimed = (float) ($p[self::ORDERS_KEY] ?? 0);
            $s = $store[$id] ?? null;
            if ($claimed <= 0 && $s === null) {
                continue; // nothing claimed and nothing sold: not an attribution question
            }
            $spend = (float) ($p['spend'] ?? 0);
            $storeOrders = $hasStore ? ($s['orders'] ?? 0) : null;
            $storeRevenue = $hasStore ? round($s['revenue'] ?? 0.0, 2) : null;

            $verdict = null;
            if ($hasStore) {
                $verdict = match (true) {
                    $claimed > max($storeOrders * 1.2, $storeOrders + 1) => 'over',
                    $storeOrders > max($claimed * 1.2, $claimed + 1) => 'under',
                    default => 'match',
                };
            }

            $c = $campaigns->get($id);
            $out[] = [
                'id' => $id,
                'name' => $c?->name,
                'provider' => $c?->provider !== null ? AdPlatforms::canonical((string) $c->provider) : null,
                'spend' => round($spend, 2),
                'platform_orders' => round($claimed, 2),
                'platform_revenue' => round((float) ($p[self::REVENUE_KEY] ?? 0), 2),
                'platform_roas' => $spend > 0 && ($p[self::REVENUE_KEY] ?? 0) > 0 ? round((float) $p[self::REVENUE_KEY] / $spend, 2) : null,
                'store_orders' => $storeOrders,
                'store_revenue' => $storeRevenue,
                'store_refunds' => $hasStore ? round($s['refunds'] ?? 0.0, 2) : null,
                'store_roas' => $hasStore && $spend > 0 && $storeRevenue > 0 ? round($storeRevenue / $spend, 2) : null,
                'store_cpa' => $hasStore && $storeOrders > 0 ? round($spend / $storeOrders, 2) : null,
                'profit' => $hasStore ? round($storeRevenue - $spend, 2) : null,
                'verdict' => $verdict,
            ];
        }

        usort($out, static fn (array $a, array $b): int => $b['spend'] <=> $a['spend']);

        return array_slice($out, 0, 50);
    }

    /**
     * GA4-PLATFORM-GAP-001 — what each ad platform reported for the project's window, and nothing else: the same rows
     * {@see threeSources()} reads, in the project's reporting calendar and under the bound-account ceiling.
     *
     * @return array<string, array{conversions: ?float, revenue: ?float, currency: ?string}>
     */
    public function reportedByPlatform(string $projectId, Carbon $from, Carbon $to): array
    {
        $window = $this->timezones->window($projectId, $from, $to);

        return array_map(
            static fn (array $r): array => ['conversions' => round($r['orders'], 2), 'revenue' => round($r['revenue'], 2), 'currency' => $r['currency']],
            $this->platformRows($projectId, $window['from_date'], $window['to_date'], []),
        );
    }

    /**
     * GA4-PLATFORM-COMPARE-001 — per platform, what each of the three sources says, each in its own cell.
     *
     * Reads the same rows {@see build()} reads, without the reconciliation and model work around them, so the Site
     * tab can carry the comparison. The three are never added: each source's total is its own, `summed` says so, and a
     * source that has nothing to say is `available: false` with null cells, not zeroes.
     *
     * The explanation names what the arithmetic can support. It does not say which source is right.
     *
     * @return array<string, mixed>
     */
    public function threeSources(string $tenantId, string $projectId, Carbon $from, Carbon $to): array
    {
        $window = $this->timezones->window($projectId, $from, $to);
        $hasStore = $this->projectStores->forProject($tenantId, $projectId)->isNotEmpty();
        $reported = $this->platformRows($projectId, $window['from_date'], $window['to_date'], []);

        /*
         * STORE-TRAIL-LEAN-001 (Owner 2026-12-23) — the window's orders folded a chunk at a time into the counts this reading needs, in
         * the order forWindow() gives them, so the sums are added in the same order and come out the same. A long window of a busy
         * store held every order as a model here (about 7 KB each) and the store tab's trail ran out of memory behind it.
         */
        $confirmed = [];
        $liveCount = 0;
        $unattributedOrders = 0;
        $unattributedRevenue = 0.0;
        $storeCurrency = null;
        $this->projectOrders->eachInWindow($tenantId, $projectId, $window['from'], $window['to'], function (Collection $chunk) use ($hasStore, &$confirmed, &$liveCount, &$unattributedOrders, &$unattributedRevenue, &$storeCurrency): void {
            if ($hasStore) {
                $confirmed = $this->storeOrdersByPlatform($chunk, $confirmed);
            }
            foreach ($chunk as $order) {
                if ($order->cancelled_at !== null) {
                    continue;
                }
                $liveCount++;
                $storeCurrency ??= $order->currency;
                if ($order->external_campaign_id === null && $order->click_id_provider === null) {
                    $unattributedOrders++;
                    $unattributedRevenue += $order->netRevenue() ?? 0.0;
                }
            }
        });
        $ga4 = $this->site->paidByPlatform($tenantId, $projectId, Carbon::parse($window['from_date']), Carbon::parse($window['to_date']));

        $rows = [];
        foreach (array_unique([...array_keys($reported), ...array_keys($confirmed), ...array_keys($ga4 ?? [])]) as $provider) {
            if ($provider === 'other_paid') {
                continue;
            }
            $claim = $reported[$provider] ?? null;
            $store = $confirmed[$provider] ?? null;
            $site = $ga4[$provider] ?? null;
            $storeOrders = $hasStore ? ($store['orders'] ?? 0) : null;
            $rows[] = [
                'platform' => $provider,
                'platform_reported' => $claim === null ? null : ['orders' => round($claim['orders'], 2), 'revenue' => round($claim['revenue'], 2), 'currency' => $claim['currency']],
                'store_confirmed' => $hasStore ? ['orders' => $storeOrders, 'revenue' => round($store['revenue'] ?? 0.0, 2)] : null,
                'ga4_measured' => $ga4 === null ? null : ['sessions' => round($site['sessions'] ?? 0.0, 2), 'orders' => round($site['purchases'] ?? 0.0, 2), 'revenue' => round($site['revenue'] ?? 0.0, 2), 'currency' => $site['currency'] ?? null],
                'differences' => $this->threeSourceDifference($claim === null ? null : $claim['orders'], $storeOrders),
                'explanation' => $this->threeSourceExplanation($claim === null ? null : $claim['orders'], $storeOrders, $ga4 === null ? null : ($site['purchases'] ?? 0.0)),
            ];
        }

        return [
            'period' => ['from' => $window['from_date'], 'to' => $window['to_date'], 'timezone' => $window['timezone']],
            'summed' => false,
            'available' => ['platform_reported' => $reported !== [], 'store_confirmed' => $hasStore, 'ga4_measured' => $ga4 !== null],
            'sources' => [
                ['key' => 'platform_reported', 'label_ar' => 'ما أبلغت به المنصات', 'label_en' => 'Platform-reported', 'orders' => $reported === [] ? null : round(array_sum(array_column($reported, 'orders')), 2), 'note_ar' => 'كل منصة تعدّ ما تنسبه لنفسها، فقد تعدّ البيعة نفسها أكثر من منصة.', 'note_en' => 'Each platform counts what it credits itself with, so one sale can be counted by several.'],
                ['key' => 'store_confirmed', 'label_ar' => 'ما أكّده المتجر', 'label_en' => 'Store-confirmed', 'orders' => $hasStore ? $liveCount : null, 'note_ar' => 'سجل التاجر نفسه: صف واحد لكل بيعة.', 'note_en' => 'The merchant’s own ledger: one row per sale.'],
                ['key' => 'ga4_measured', 'label_ar' => 'ما قاسه الموقع', 'label_en' => 'Website-measured', 'orders' => $ga4 === null ? null : round(array_sum(array_column($ga4, 'purchases')), 2), 'note_ar' => 'مشتريات الزيارات المدفوعة كما سجّلها الموقع بنموذجه هو.', 'note_en' => 'Purchases in paid visits as the website recorded them, under its own model.'],
            ],
            'rows' => AdPlatforms::sortRows($rows, 'platform'),
            'store_unattributed' => $hasStore ? ['orders' => $unattributedOrders, 'revenue' => round($unattributedRevenue, 2)] : null,
            'store_currency' => $hasStore ? $storeCurrency : null,
            'other_paid' => $ga4['other_paid'] ?? null,
        ];
    }

    /** @return array{platform_minus_store_orders: ?float, material: bool} */
    private function threeSourceDifference(?float $claimed, ?int $confirmed): array
    {
        if ($claimed === null || $confirmed === null) {
            return ['platform_minus_store_orders' => null, 'material' => false];
        }
        $gap = $claimed - $confirmed;

        // Material: more than a fifth of the larger figure, and more than a couple of orders of noise.
        return ['platform_minus_store_orders' => round($gap, 2), 'material' => abs($gap) > 2 && abs($gap) > 0.2 * max($claimed, (float) $confirmed)];
    }

    /** @return array{ar: string, en: string} */
    private function threeSourceExplanation(?float $claimed, ?int $confirmed, ?float $measured): array
    {
        if ($claimed === null) {
            return ['ar' => 'لم تُبلّغ هذه المنصة عن تحويلات في الفترة.', 'en' => 'This platform reported no conversions in the period.'];
        }
        if ($confirmed === null) {
            return ['ar' => 'لا يوجد متجر مربوط، فلا يمكن التأكد من هذا الرقم من سجل مبيعات.', 'en' => 'No store is connected, so this figure cannot be checked against a sales ledger.'];
        }
        if ($claimed > $confirmed) {
            return ['ar' => 'تنسب المنصة لنفسها أكثر مما يربطه المتجر بها بدليل: قد يكون تداخلًا مع منصات أخرى، أو نافذة إسناد أوسع، أو طلبات بلا دليل في المتجر. لا يمكن تحديد أيها من هذه الأرقام وحدها.', 'en' => 'The platform credits itself with more than the store can tie to it by evidence: overlap with other platforms, a wider attribution window, or store orders with no evidence. These figures alone cannot say which.'];
        }
        if ($claimed < $confirmed) {
            return ['ar' => 'يربط المتجر بهذه المنصة أكثر مما أبلغت به: قد يكون البكسل لم يسجل كل عملية شراء.', 'en' => 'The store ties more orders to this platform than it reported: the pixel may have missed purchases.'];
        }

        return $measured === null
            ? ['ar' => 'يتطابق رقم المنصة مع المتجر في هذه الفترة، ولا قياس للموقع للمقارنة.', 'en' => 'The platform and the store agree for this period; no website property to compare.']
            : ['ar' => 'يتطابق رقم المنصة مع المتجر في هذه الفترة. نموذج الموقع مختلف، فلا يُفترض تطابقه معهما.', 'en' => 'The platform and the store agree for this period. The website uses another model, so it is not assumed to match.'];
    }

    /**
     * Store orders grouped by the ad platform attribution placed them on.
     *
     * The resolved CAMPAIGN's platform is preferred over the click id's, because a resolved campaign
     * is the stronger statement — it names both the platform and which campaign — and the resolver
     * already refuses to produce one when the two signals disagree.
     *
     * @param  Collection<int,CommerceOrder>  $orders
     * @param  array<string,array{orders:int,revenue:float}>  $out  the tally so far, when the orders arrive a chunk at a time
     * @return array<string,array{orders:int,revenue:float}>
     */
    private function storeOrdersByPlatform(Collection $orders, array $out = []): array
    {
        /** @var Collection<int,CommerceOrder> $live */
        $live = $orders->filter(fn (CommerceOrder $o) => $o->cancelled_at === null);

        $campaignIds = $live->pluck('external_campaign_id')->filter()->unique()->values()->all();

        $campaignProviders = $campaignIds === []
            ? []
            : ExternalCampaign::withoutGlobalScopes()
                ->whereIn('id', $campaignIds)
                ->pluck('provider', 'id')
                ->all();

        foreach ($live as $order) {
            $raw = $order->external_campaign_id !== null
                ? ($campaignProviders[$order->external_campaign_id] ?? null)
                : $order->click_id_provider;

            if ($raw === null) {
                continue;
            }

            $provider = AdPlatforms::canonical((string) $raw);
            $out[$provider] ??= ['orders' => 0, 'revenue' => 0.0];
            $out[$provider]['orders']++;
            $out[$provider]['revenue'] += $order->netRevenue() ?? 0.0;
        }

        return $out;
    }
}
