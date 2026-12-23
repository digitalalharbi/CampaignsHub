<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Http\Controllers;

use App\Domains\Commerce\Services\OrderSourceEvidence;
use App\Domains\Commerce\Services\StoreCustomerIntelligence;
use App\Domains\Commerce\Services\StoreDepth;
use App\Domains\Commerce\Services\StoreJourney;
use App\Domains\Commerce\Services\StoreMatchGrades;
use App\Domains\Commerce\Services\StoreOrderSources;
use App\Domains\Commerce\Services\StoreOrderTrail;
use App\Domains\Commerce\Support\StoreResponseCache;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Tenancy\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use App\Support\TabularDownload;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** STORE-ANALYTICS-DEPTH-001 — the store's own reading, and each order tied to its source by evidence. */
final class StoreAnalyticsController extends Controller
{
    public function __construct(
        private readonly StoreOrderSources $sources,
        private readonly StoreDepth $depth,
        private readonly StoreCustomerIntelligence $customers,
        private readonly StoreMatchGrades $grades,
        private readonly StoreOrderTrail $trail,
        private readonly StoreJourney $journey,
        private readonly ProjectContext $project,
        private readonly TenantContext $tenant,
        private readonly StoreResponseCache $cache,
    ) {}

    public function depth(Request $request): JsonResponse
    {
        [$from, $to] = $this->window($request);

        $depth = $this->kept('depth', $from, $to, [], function () use ($from, $to): array {
            $depth = $this->depth->build($this->tenantId(), $this->projectId(), $from, $to);
            // STORE-BOARD-001 — the dated rates to USD and SAR, so the board can state each amount in both («بالدولار ثم بالريال»).
            if (is_string($depth['currency'] ?? null)) {
                $depth['rates'] = $this->sources->displayRates($depth['currency']);
            }

            return $depth;
        });

        return ApiResponse::success($depth, 'Store depth.');
    }

    /** STORE-CUSTOMER-INTELLIGENCE-001 — historical value, cohort retention, RFM segments and repurchase timing from the store's own ledger. */
    public function customers(Request $request): JsonResponse
    {
        [$from, $to] = $this->window($request);

        return ApiResponse::success($this->kept('customers', $from, $to, [], fn () => $this->customers->build($this->tenantId(), $this->projectId(), $from, $to)), 'Store customers.');
    }

    /** STORE-MATCH-GRADES-001 — each confirmed order graded by the evidence its own row holds: confirmed, probable, contested, other, unmatched. */
    public function matchGrades(Request $request): JsonResponse
    {
        [$from, $to] = $this->window($request);

        return ApiResponse::success($this->kept('match', $from, $to, [], fn () => $this->grades->build($this->tenantId(), $this->projectId(), $from, $to)), 'Store match grades.');
    }

    /** STORE-TRAIL-001 — each order's platform → campaign → ad group → ad with its evidence, and why a platform's claim differs from the store. */
    public function trail(Request $request): JsonResponse
    {
        [$from, $to] = $this->window($request);

        return ApiResponse::success($this->kept('trail', $from, $to, [], fn () => $this->trail->build($this->tenantId(), $this->projectId(), $from, $to, withReference: true, limit: 60, withPrevious: true)), 'Store order trail.');
    }

    /** STORE-JOURNEY-001 — visitors, carts, checkouts and orders by the source that brought each shopper, from the store's own script. */
    public function journey(Request $request): JsonResponse
    {
        [$from, $to] = $this->window($request);

        return ApiResponse::success($this->kept('journey', $from, $to, [], fn () => $this->journey->build($this->tenantId(), $this->projectId(), $from, $to)), 'Store journey.');
    }

    public function orders(Request $request): JsonResponse
    {
        [$from, $to] = $this->window($request);

        $options = $this->orderOptions($request);

        return ApiResponse::success($this->kept('orders', $from, $to, $options, fn () => $this->sources->orders($this->tenantId(), $this->projectId(), $from, $to, $options)), 'Store orders.');
    }

    public function sources(Request $request): JsonResponse
    {
        [$from, $to] = $this->window($request);

        $options = $this->sourceOptions($request);

        return ApiResponse::success($this->kept('sources', $from, $to, $options, fn () => $this->sources->sources($this->tenantId(), $this->projectId(), $from, $to, $options)), 'Order sources.');
    }

    /** Every order in scope for the same filter and sort; the page and page size are ignored on purpose. */
    public function exportOrders(Request $request): StreamedResponse
    {
        $format = $this->format($request);
        [$from, $to] = $this->window($request);
        $data = $this->sources->orders($this->tenantId(), $this->projectId(), $from, $to, $this->orderOptions($request), all: true);
        $keys = ['reference', 'placed_at', 'status', 'original_total', 'original_currency', 'net', 'method', 'source', 'medium', 'campaign', 'content', 'term', 'coupon', 'landing_path'];
        $head = ['Order', 'Placed at', 'Status', 'Original total', 'Original currency', 'Net ('.($data['currency'] ?? '').')', 'Method', 'Source', 'Medium', 'UTM campaign', 'UTM content', 'UTM term', 'Coupon', 'Landing page'];

        return TabularDownload::stream('store-orders-'.$data['period']['from'].'_'.$data['period']['to'], $head, $this->lines($data['rows'], $keys), $format);
    }

    /** Every source in scope for the same group, filter and sort. */
    public function exportSources(Request $request): StreamedResponse
    {
        $format = $this->format($request);
        [$from, $to] = $this->window($request);
        $data = $this->sources->sources($this->tenantId(), $this->projectId(), $from, $to, $this->sourceOptions($request), all: true);
        $keys = ['dimension_1', 'dimension_2', 'orders', 'confirmed', 'net_revenue', 'ga4_sessions', 'ga4_add_to_carts', 'ga4_purchases', 'ga4_revenue', 'confirmed_per_session'];
        $head = ['Source', 'Detail', 'Store orders', 'Store confirmed', 'Store net ('.($data['currency'] ?? '').')', 'Website sessions', 'Website add to carts', 'Website purchases', 'Website revenue', 'Store confirmed per website session', 'Methods'];
        $lines = array_map(static function (array $row) use ($keys): array {
            $line = array_map(static fn (string $k): mixed => $row[$k] ?? null, $keys);
            $line[] = implode('; ', array_map(static fn (string $m, int $n): string => "$m: $n", array_keys($row['methods']), $row['methods']));

            return $line;
        }, $data['rows']);

        return TabularDownload::stream('order-sources-'.$data['group'].'-'.$data['period']['from'].'_'.$data['period']['to'], $head, $lines, $format);
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @param  list<string>  $keys
     * @return list<list<mixed>>
     */
    private function lines(array $rows, array $keys): array
    {
        return array_map(static fn (array $row): array => array_map(static fn (string $k): mixed => $row[$k] ?? null, $keys), $rows);
    }

    private function format(Request $request): string
    {
        return (string) $request->validate(['format' => ['required', 'string', 'in:csv,xlsx']])['format'];
    }

    /** @return array<string, mixed> */
    private function orderOptions(Request $request): array
    {
        return $request->validate([
            'sort' => ['sometimes', 'string', 'in:'.implode(',', StoreOrderSources::ORDER_SORTS)],
            'dir' => ['sometimes', 'string', 'in:asc,desc'],
            'page' => ['sometimes', 'integer', 'min:1', 'max:100000'],
            'per_page' => ['sometimes', 'integer'],
            'q' => ['sometimes', 'nullable', 'string', 'max:200'],
            'method' => ['sometimes', 'nullable', 'string', 'in:'.implode(',', OrderSourceEvidence::METHODS)],
        ]);
    }

    /** @return array<string, mixed> */
    private function sourceOptions(Request $request): array
    {
        return $request->validate([
            'group' => ['sometimes', 'string', 'in:'.implode(',', StoreOrderSources::GROUPS)],
            'sort' => ['sometimes', 'string', 'in:'.implode(',', StoreOrderSources::SOURCE_SORTS)],
            'dir' => ['sometimes', 'string', 'in:asc,desc'],
            'page' => ['sometimes', 'integer', 'min:1', 'max:100000'],
            'per_page' => ['sometimes', 'integer'],
            'q' => ['sometimes', 'nullable', 'string', 'max:200'],
            'method' => ['sometimes', 'nullable', 'string', 'in:'.implode(',', OrderSourceEvidence::METHODS)],
        ]);
    }

    /** @return array{0: Carbon, 1: Carbon} */
    private function window(Request $request): array
    {
        $v = $request->validate(['from' => ['sometimes', 'date'], 'to' => ['sometimes', 'date', 'after_or_equal:from']]);
        $to = isset($v['to']) ? Carbon::parse($v['to'])->endOfDay() : Carbon::now()->endOfDay();
        $from = isset($v['from']) ? Carbon::parse($v['from'])->startOfDay() : $to->copy()->subDays(29)->startOfDay();
        // The same bound the funnel reads under: a year.
        if ($from->diffInDays($to) > 366) {
            $from = $to->copy()->subDays(366)->startOfDay();
        }

        return [$from, $to];
    }

    /**
     * STORE-RESPONSE-CACHE-001 — the answer kept against the version of the data under it (see StoreResponseCache).
     *
     * @template T
     *
     * @param  array<string, mixed>  $params
     * @param  \Closure(): T  $build
     * @return T
     */
    private function kept(string $endpoint, Carbon $from, Carbon $to, array $params, \Closure $build): mixed
    {
        return $this->cache->remember($endpoint, $this->tenantId(), $this->projectId(), $from, $to, $params, $build);
    }

    private function tenantId(): string
    {
        return (string) $this->tenant->tenantId();
    }

    private function projectId(): string
    {
        return (string) $this->project->projectId();
    }
}
