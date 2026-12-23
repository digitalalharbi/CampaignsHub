<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Commerce\Jobs\SyncStoreJob;
use App\Domains\Commerce\Models\CommerceAbandonedCart;
use App\Domains\Commerce\Models\CommerceCustomer;
use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\Models\CommerceOrderItem;
use App\Domains\Commerce\Models\CommerceProduct;
use App\Domains\Commerce\Services\StoreSyncer;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationRawPayload;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Metrics\Models\CurrencyRate;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\WithoutMigratedSarPeg;
use Tests\TestCase;

/**
 * COMMERCE-001 — reading a Salla or Zid store, as that platform actually answers.
 *
 * Every response here is faked, so these prove OUR parsing and say nothing about either API. No
 * install in this repository holds keys for Salla or Zid; both remain **Awaiting Credentials**.
 *
 * The claims worth writing down separately are the ones a shared model would have flattened: Salla
 * states money as an object and paginates, Zid localises every name and publishes no abandoned-cart
 * endpoint at all, and an order that is refunded is not revenue.
 */
final class CommerceStoreSyncTest extends TestCase
{
    use RefreshDatabase;
    use WithoutMigratedSarPeg;

    private Tenant $tenant;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create(['name' => 'Shop', 'slug' => 'shop-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);

        $workspace = ClientWorkspace::create([
            'tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active',
        ]);

        $this->project = Project::create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $workspace->id,
            'name' => 'P', 'status' => 'active',
        ]);
    }

    /** SALLA-ORDERS-EXPANDED-001 — the deprecated `expanded` parameter is never sent; items come from the order's own details. */
    public function test_salla_orders_are_listed_without_expanded_and_items_are_read_from_the_order_details(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        Http::fake(function (Request $r) {
            $url = $r->url();
            if (str_contains($url, '/orders/o9')) {
                return Http::response(['data' => [
                    'id' => 'o9', 'items' => [['id' => 'i9', 'name' => 'عباية', 'quantity' => 2, 'sku' => 'AB-9', 'product' => ['id' => 'p9'], 'amounts' => ['total' => ['amount' => 300.0, 'currency' => 'SAR']]]],
                ]]);
            }
            if (str_contains($url, '/orders')) {
                return Http::response(['data' => [[
                    'id' => 'o9', 'reference_id' => 9, 'status' => ['slug' => 'completed', 'name' => 'مكتمل'],
                    'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                    'amounts' => ['total' => ['amount' => 300.0, 'currency' => 'SAR'], 'sub_total' => ['amount' => 300.0, 'currency' => 'SAR']],
                    'customer' => ['id' => 'c9', 'first_name' => 'نورة', 'last_name' => 'س', 'email' => 'n@example.sa'],
                ]], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame('success', $run->status, (string) $run->error);
        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), 'expanded'));
        Http::assertSent(fn (Request $r) => str_contains($r->url(), '/orders/o9'));
        $order = CommerceOrder::withoutGlobalScopes()->where('external_id', 'o9')->firstOrFail();
        $this->assertCount(1, $order->items, 'the items came from the order details, not from a deprecated expansion');
    }

    /**
     * SALLA-ORDER-LINES-001 (Owner 2026-12-23) — Salla keeps an order's lines behind `orders/items?order_id=`; neither the list nor
     * the details carried them, so Karam Alnakhil's December orders landed with no line. Each order is asked once, its line finds
     * its product by a SKU only one product holds, and a later sweep asks for neither the lines nor the details again.
     */
    public function test_a_salla_order_without_lines_is_asked_for_them_once_and_its_line_finds_its_product_by_sku(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $maamoul = CommerceProduct::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $store->id, 'provider' => 'salla',
            'external_id' => 'p-ma', 'name' => 'معمول فاخر', 'sku' => 'MA-1', 'status' => 'active',
        ]);
        $lineCalls = [];
        $detailCalls = 0;
        Http::fake(function (Request $r) use (&$lineCalls, &$detailCalls) {
            $url = $r->url();
            if (str_contains($url, '/orders/items')) {
                $lineCalls[] = $r->data()['order_id'] ?? null;

                return Http::response(['data' => [['id' => 'l1', 'name' => 'معمول فاخر — 1 كيلو', 'sku' => 'MA-1', 'quantity' => 2,
                    'amounts' => ['price_without_tax' => ['amount' => 40.0, 'currency' => 'SAR'], 'total' => ['amount' => 80.0, 'currency' => 'SAR']]]]]);
            }
            if (str_contains($url, '/orders/o7')) {
                $detailCalls++;

                return Http::response(['data' => ['id' => 'o7', 'source_details' => ['type' => 'utm', 'utm_source' => 'snapchat', 'utm_medium' => 'paid'],
                    'amounts' => ['sub_total' => ['amount' => 80.0, 'currency' => 'SAR'], 'total' => ['amount' => 80.0, 'currency' => 'SAR']]]]);
            }
            if (str_contains($url, '/orders')) {
                return Http::response(['data' => [[
                    'id' => 'o7', 'reference_id' => 7, 'total' => ['amount' => 80.0, 'currency' => 'SAR'], 'status' => ['slug' => 'completed'],
                    'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                ]], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame('success', $run->status, (string) $run->error);
        $this->assertSame(['o7'], $lineCalls, 'the order is asked for its lines by its own id');
        $order = CommerceOrder::withoutGlobalScopes()->where('external_id', 'o7')->firstOrFail();
        $this->assertNotNull($order->lines_read_at);
        $line = CommerceOrderItem::withoutGlobalScopes()->where('commerce_order_id', $order->id)->sole();
        $this->assertSame($maamoul->id, $line->commerce_product_id, 'a SKU one product holds names that product');
        $this->assertEqualsWithDelta(2.0, (float) $line->quantity, 0.001);

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));
        $this->assertSame(['o7'], $lineCalls, 'an order whose lines were read is not asked again');
        $this->assertSame(1, $detailCalls, 'nor for its details');
        $this->assertSame(1, CommerceOrderItem::withoutGlobalScopes()->where('commerce_order_id', $order->id)->count(), 'a re-read never doubles a line');
    }

    /** SALLA-ORDER-LINES-001 — an order Salla gives no line is stamped as read, so it is not asked every sweep; a shared SKU names nothing. */
    public function test_an_order_with_no_line_is_asked_once_and_a_shared_sku_names_no_product(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        foreach (['p-a', 'p-b'] as $id) {
            CommerceProduct::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $store->id, 'provider' => 'salla',
                'external_id' => $id, 'name' => 'Box '.$id, 'sku' => 'SHARED', 'status' => 'active',
            ]);
        }
        $lineCalls = 0;
        Http::fake(function (Request $r) use (&$lineCalls) {
            $url = $r->url();
            if (str_contains($url, '/orders/items')) {
                $lineCalls++;
                $id = $r->data()['order_id'] ?? '';

                return Http::response(['data' => $id === 'e1' ? [] : [['id' => 'l9', 'name' => 'Box', 'sku' => 'SHARED', 'quantity' => 1]]]);
            }
            if (str_contains($url, '/orders')) {
                return Http::response(['data' => array_map(static fn (string $id): array => [
                    'id' => $id, 'reference_id' => 1, 'items' => [], 'total' => ['amount' => 10.0, 'currency' => 'SAR'], 'status' => ['slug' => 'completed'],
                    'source_details' => ['type' => 'direct'], 'amounts' => ['sub_total' => ['amount' => 10.0, 'currency' => 'SAR'], 'total' => ['amount' => 10.0, 'currency' => 'SAR']],
                    'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                ], ['e1', 'e2']), 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));
        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame(2, $lineCalls, 'each order is asked once, the one with no line included');
        $this->assertNotNull(CommerceOrder::withoutGlobalScopes()->where('external_id', 'e1')->value('lines_read_at'));
        $this->assertNull(CommerceOrderItem::withoutGlobalScopes()->where('external_id', 'l9')->value('commerce_product_id'), 'a SKU two products share names neither');
    }

    /** SALLA-ORDER-AMOUNTS-002 — the nested tax and the list of discounts land as their real amounts. */
    public function test_a_salla_order_reads_its_nested_tax_and_its_list_of_discounts(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $amounts = [
            'sub_total' => ['amount' => 250, 'currency' => 'SAR'],
            'shipping_cost' => ['amount' => 13.04, 'currency' => 'SAR'],
            'tax' => ['percent' => '15.00', 'amount' => ['amount' => 39.46, 'currency' => 'SAR']],
            'discounts' => [['title' => 'X', 'code' => 'A10', 'discount' => '10.00', 'currency' => 'SAR'], ['title' => 'Y', 'discount' => '5.50', 'currency' => 'SAR']],
            'total' => ['amount' => 287.0, 'currency' => 'SAR'],
        ];
        Http::fake(function (Request $r) use ($amounts) {
            $url = $r->url();
            if (str_contains($url, '/orders/d1') || str_contains($url, '/orders/d2')) {
                return Http::response(['data' => ['id' => str_contains($url, 'd1') ? 'd1' : 'd2', 'items' => []]]);
            }
            if (str_contains($url, '/orders')) {
                $row = fn (string $id, array $a) => ['id' => $id, 'reference_id' => 1, 'items' => [], 'status' => ['slug' => 'completed'], 'amounts' => $a,
                    'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh']];

                return Http::response(['data' => [$row('d1', $amounts), $row('d2', ['discounts' => []] + $amounts)],
                    'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame('success', $run->status, (string) $run->error);
        $d1 = CommerceOrder::withoutGlobalScopes()->where('external_id', 'd1')->firstOrFail();
        $this->assertEqualsWithDelta(39.46, (float) $d1->original_tax_total, 0.001, 'the tax nests its amount once more');
        $this->assertEqualsWithDelta(15.5, (float) $d1->original_discount_total, 0.001, 'every discount of the order is summed');
        $d2 = CommerceOrder::withoutGlobalScopes()->where('external_id', 'd2')->firstOrFail();
        $this->assertEqualsWithDelta(0.0, (float) $d2->original_discount_total, 0.001, 'no discount reads zero, measured');
    }

    /** SALLA-CANCELLED-001 — a cancelled or returned Salla order is stored with `cancelled_at`, so it leaves the live count. */
    public function test_a_cancelled_or_returned_salla_order_lands_as_cancelled(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $row = fn (string $id, string $slug): array => [
            'id' => $id, 'reference_id' => 1, 'items' => [], 'status' => ['slug' => $slug, 'name' => $slug],
            'amounts' => ['total' => ['amount' => 100.0, 'currency' => 'SAR']],
            'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
            'updated_at' => ['date' => '2026-08-02 09:00:00.000000', 'timezone' => 'Asia/Riyadh'],
        ];
        Http::fake(function (Request $r) use ($row) {
            $url = $r->url();
            if (preg_match('#/orders/(c\d)#', $url, $m) === 1) {
                return Http::response(['data' => ['id' => $m[1], 'items' => []]]);
            }
            if (str_contains($url, '/orders')) {
                return Http::response(['data' => [$row('c1', 'canceled'), $row('c2', 'restored'), $row('c3', 'completed')],
                    'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame('success', $run->status, (string) $run->error);
        $at = fn (string $id) => CommerceOrder::withoutGlobalScopes()->where('external_id', $id)->firstOrFail()->cancelled_at;
        $this->assertNotNull($at('c1'), 'a cancelled order leaves the live count');
        $this->assertNotNull($at('c2'), 'an order returned in full leaves the live count');
        $this->assertNull($at('c3'));
    }

    /** SALLA-ORDER-AMOUNTS-001 — a list row with no money block still lands with its real total, read from the order's details. */
    public function test_a_salla_list_row_without_a_money_block_takes_its_total_from_the_order_details(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        Http::fake(function (Request $r) {
            $url = $r->url();
            if (str_contains($url, '/orders/o7')) {
                return Http::response(['data' => [
                    'id' => 'o7', 'items' => [],
                    'amounts' => ['total' => ['amount' => 174.0, 'currency' => 'SAR'], 'sub_total' => ['amount' => 150.0, 'currency' => 'SAR']],
                ]]);
            }
            if (str_contains($url, '/orders')) {
                return Http::response(['data' => [[
                    'id' => 'o7', 'reference_id' => 7, 'items' => [], 'status' => ['slug' => 'completed', 'name' => 'مكتمل'],
                    'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                ]], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame('success', $run->status, (string) $run->error);
        $order = CommerceOrder::withoutGlobalScopes()->where('external_id', 'o7')->firstOrFail();
        // No rate is stored here, so the reporting total is withheld by contract; what the store billed survives in the original.
        $this->assertEqualsWithDelta(174.0, (float) $order->original_total, 0.001);
        $this->assertSame('SAR', $order->original_currency);
    }

    /**
     * SALLA-ORDER-SOURCE-001 (Owner 2026-12-22, «كل الاعلانات فيها utm لكن ليش ما تسجل») — the list row holds items and a total but
     * no `source_details`; the UTM Salla recorded is in the order's details and is read from there, once.
     */
    public function test_a_salla_order_reads_its_utm_from_the_details_once_and_a_later_sweep_keeps_it(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $detailCalls = 0;
        $listRow = [
            'id' => 'o5', 'reference_id' => 5, 'items' => [['name' => 'عجوة', 'quantity' => 1]],
            'total' => ['amount' => 120.0, 'currency' => 'SAR'], 'status' => ['slug' => 'completed', 'name' => 'مكتمل'],
            'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
        ];
        Http::fake(function (Request $r) use (&$detailCalls, $listRow) {
            $url = $r->url();
            if (str_contains($url, '/orders/o5')) {
                $detailCalls++;

                return Http::response(['data' => [
                    'id' => 'o5', 'source' => 'store',
                    'source_details' => ['type' => 'utm', 'value' => 'snapchat', 'utm_source' => 'snapchat', 'utm_medium' => 'paid', 'utm_campaign' => '1700000000001'],
                    'amounts' => [
                        'sub_total' => ['amount' => 100.0, 'currency' => 'SAR'],
                        'shipping_cost' => ['amount' => 20.0, 'currency' => 'SAR'],
                        'tax' => ['percent' => '15.00', 'amount' => ['amount' => 15.0, 'currency' => 'SAR']],
                        'discounts' => [['discount' => '15.00', 'currency' => 'SAR']],
                        'total' => ['amount' => 120.0, 'currency' => 'SAR'],
                    ],
                ]]);
            }
            if (str_contains($url, '/orders')) {
                return Http::response(['data' => [$listRow], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        $first = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));
        $this->assertSame('success', $first->status, (string) $first->error);
        $order = CommerceOrder::withoutGlobalScopes()->where('external_id', 'o5')->firstOrFail();
        $this->assertSame('snapchat', $order->utm_source, 'the UTM Salla recorded reaches the order');
        $this->assertSame('1700000000001', $order->utm_campaign);
        $this->assertNotNull($order->source_read_at);
        $this->assertSame(1, $detailCalls);

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));
        $this->assertSame(1, $detailCalls, 'an order whose source was read is not asked for it again');
        $this->assertSame('snapchat', $order->fresh()->utm_source, 'a later sweep that did not read the details keeps the source');
        // SALLA-REREAD-KEEPS-AMOUNTS-001 — the list states the total only; the breakdown the details stored stays.
        $kept = $order->fresh();
        $this->assertEqualsWithDelta(20.0, (float) $kept->original_shipping_total, 0.001, 'a list re-read keeps the shipping');
        $this->assertEqualsWithDelta(15.0, (float) $kept->original_tax_total, 0.001, 'a list re-read keeps the tax');
        $this->assertEqualsWithDelta(15.0, (float) $kept->original_discount_total, 0.001, 'a list re-read keeps the discounts');
        $this->assertEqualsWithDelta(100.0, (float) $kept->original_subtotal, 0.001);
    }

    /** SALLA-REREAD-KEEPS-AMOUNTS-001 — an order a list re-read left without its breakdown is read from its details again. */
    public function test_an_order_without_its_breakdown_is_read_from_its_details_again(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $detailCalls = 0;
        Http::fake(function (Request $r) use (&$detailCalls) {
            $url = $r->url();
            if (str_contains($url, '/orders/b1')) {
                $detailCalls++;

                return Http::response(['data' => ['id' => 'b1', 'source_details' => ['type' => 'direct'],
                    'amounts' => ['sub_total' => ['amount' => 90.0, 'currency' => 'SAR'], 'total' => ['amount' => 100.0, 'currency' => 'SAR']]]]);
            }
            if (str_contains($url, '/orders')) {
                return Http::response(['data' => [[
                    'id' => 'b1', 'reference_id' => 1, 'items' => [], 'total' => ['amount' => 100.0, 'currency' => 'SAR'],
                    'status' => ['slug' => 'completed'], 'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                ]], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));
        $order = CommerceOrder::withoutGlobalScopes()->where('external_id', 'b1')->firstOrFail();
        $order->forceFill(['subtotal' => null, 'original_subtotal' => null])->save();

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame(2, $detailCalls, 'the blanked order is asked for its details once more');
        $this->assertEqualsWithDelta(90.0, (float) $order->fresh()->original_subtotal, 0.001);
    }

    // ── Salla, end to end ─────────────────────────────────────────────────────────────────────

    public function test_salla_products_customers_orders_and_carts_all_land_with_their_own_shapes(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');

        // The rate a real deployment carries. Reporting is USD; this store bills in SAR, and without
        // a rate the money contract correctly refuses to state a USD total at all.
        CurrencyRate::create([
            'base_currency' => 'SAR', 'quote_currency' => 'USD',
            'rate' => 0.2666, 'rate_date' => '2026-07-01', 'source' => 'test',
        ]);

        Http::fake([
            'api.salla.dev/*/products*' => Http::response([
                'data' => [[
                    'id' => 'p1', 'name' => 'قميص', 'sku' => 'SH-1', 'status' => 'sale',
                    // Money is an OBJECT here; reading it as a float gives 0.0 for every product.
                    'price' => ['amount' => 199.5, 'currency' => 'SAR'],
                    'quantity' => 12, 'categories' => [['name' => 'ملابس']],
                ]],
                'pagination' => ['currentPage' => 1, 'totalPages' => 1],
            ]),
            'api.salla.dev/*/customers*' => Http::response([
                'data' => [['id' => 'c1', 'first_name' => 'سارة', 'last_name' => 'الأحمد', 'email' => 's@example.sa', 'orders_count' => 3]],
                'pagination' => ['currentPage' => 1, 'totalPages' => 1],
            ]),
            'api.salla.dev/*/orders*' => Http::response([
                'data' => [[
                    'id' => 'o1', 'reference_id' => 1042,
                    'status' => ['slug' => 'completed', 'name' => 'مكتمل'],
                    'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                    'amounts' => [
                        'sub_total' => ['amount' => 199.5, 'currency' => 'SAR'],
                        'shipping_cost' => ['amount' => 15.0, 'currency' => 'SAR'],
                        'total' => ['amount' => 214.5, 'currency' => 'SAR'],
                    ],
                    'customer' => ['id' => 'c1', 'first_name' => 'سارة', 'last_name' => 'الأحمد', 'email' => 's@example.sa'],
                    'items' => [[
                        'id' => 'i1', 'name' => 'قميص', 'quantity' => 1, 'sku' => 'SH-1',
                        'product' => ['id' => 'p1'],
                        'amounts' => ['total' => ['amount' => 199.5, 'currency' => 'SAR']],
                    ]],
                    'landing_page' => 'https://store.sa/p/1?utm_source=snapchat&utm_campaign=ramadan&sclid=SC-9',
                ]],
                'pagination' => ['currentPage' => 1, 'totalPages' => 1],
            ]),
            'api.salla.dev/*/carts/abandoned*' => Http::response([
                'data' => [['id' => 'ac1', 'created_at' => '2026-08-02 09:00:00', 'total' => ['amount' => 80.0, 'currency' => 'SAR'], 'items' => [1, 2]]],
                'pagination' => ['currentPage' => 1, 'totalPages' => 1],
            ]),
        ]);

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame('success', $run->status, (string) $run->error);
        $this->assertSame('commerce', $run->type);

        $product = CommerceProduct::withoutGlobalScopes()->firstOrFail();
        $this->assertSame('قميص', $product->name);
        $this->assertSame('199.500000', $product->price);
        $this->assertSame('SAR', $product->currency);
        $this->assertSame($this->project->id, $product->project_id);

        /*
         * MONEY-USD-001 — a SAR store needs a SAR→USD rate before its total can be stated.
         *
         * The reporting currency is USD, and this store bills in SAR. Without a rate the money
         * contract refuses to convert and `total` is null — correct, and the same rule that protects
         * every other figure in the product. It is worth being explicit that the switch to USD cuts
         * both ways: it un-withholds USD ad spend that had no SAR rate, and it withholds SAR store
         * revenue that used to convert at par. Real deployments carry the rate; this fixture now
         * does too.
         */
        $order = CommerceOrder::withoutGlobalScopes()->firstOrFail();
        $this->assertSame('completed', $order->status);
        $this->assertSame('1042', $order->reference);
        // 214.50 SAR at the stored rate. The ORIGINAL survives beside it — see `original_total`.
        $this->assertSame('57.185700', $order->total);
        $this->assertSame('2026-08-01', $order->placed_at->toDateString());
        $this->assertNotNull($order->commerce_customer_id);

        // The item is joined to the product row the same sweep wrote a moment earlier.
        $item = CommerceOrderItem::withoutGlobalScopes()->firstOrFail();
        $this->assertSame($product->getKey(), $item->commerce_product_id);

        // Attribution read out of the landing URL, both halves of it.
        $this->assertSame('snapchat', $order->utm_source);
        $this->assertSame('ramadan', $order->utm_campaign);
        $this->assertSame('SC-9', $order->click_id);
        $this->assertSame('snapchat', $order->click_id_provider);

        $this->assertSame(1, CommerceCustomer::withoutGlobalScopes()->count());
        $this->assertSame(1, CommerceAbandonedCart::withoutGlobalScopes()->count());
        $this->assertNotNull($store->refresh()->last_synced_at);
    }

    /**
     * Salla paginates, and reading only the first page is the failure that looks like success.
     *
     * A store with four hundred orders would report fifty, every figure downstream would be a fifth of
     * the truth, and nothing anywhere would error.
     */
    public function test_salla_pagination_is_walked_rather_than_stopping_at_the_first_page(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');

        Http::fake([
            'api.salla.dev/*/products*' => Http::sequence()
                ->push(['data' => [['id' => 'p1', 'name' => 'A']], 'pagination' => ['currentPage' => 1, 'totalPages' => 2]])
                ->push(['data' => [['id' => 'p2', 'name' => 'B']], 'pagination' => ['currentPage' => 2, 'totalPages' => 2]]),
            'api.salla.dev/*/customers*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
            'api.salla.dev/*/orders*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
            'api.salla.dev/*/carts/abandoned*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
        ]);

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame(2, CommerceProduct::withoutGlobalScopes()->count());
    }

    /**
     * SALLA-ORDERS-BY-DAY-001 — Salla answers 30 orders a page, newest first, and one read of a whole window stopped at the
     * page cap (1,800 orders), so every older day of the window was missing. When the window is cut, each merchant day is
     * read on its own.
     */
    public function test_salla_orders_are_read_one_day_at_a_time_so_a_busy_day_never_hides_an_older_one(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        Http::fake(function (Request $r) {
            $url = $r->url();
            parse_str((string) parse_url($url, PHP_URL_QUERY), $q);
            if (preg_match('#/orders/(o\w+)#', $url, $m)) {
                return Http::response(['data' => ['id' => $m[1], 'items' => [], 'source_details' => ['type' => 'direct']]]);
            }
            if (str_contains($url, '/orders')) {
                $day = (string) ($q['from_date'] ?? '');
                $this->assertSame('30', (string) ($q['per_page'] ?? ''), 'Salla answers at most 30 a page');
                if ($day !== (string) ($q['to_date'] ?? '')) {
                    // The whole window is past the page cap: this is the read that used to stop at 1,800 orders.
                    return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 61]]);
                }

                return Http::response(['data' => $day === '' ? [] : [[
                    'id' => 'o'.str_replace('-', '', $day), 'reference_id' => 1, 'status' => ['slug' => 'completed'],
                    'date' => ['date' => $day.' 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                    'amounts' => ['total' => ['amount' => 100.0, 'currency' => 'SAR']], 'items' => [],
                    'source_details' => ['type' => 'direct'],
                ]], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-03'));

        $this->assertSame(
            ['o20260801', 'o20260802', 'o20260803'],
            CommerceOrder::withoutGlobalScopes()->orderBy('external_id')->pluck('external_id')->all(),
            'every day of the window lands, the oldest included',
        );
    }

    /**
     * SALLA-ORDERS-EVERY-DAY-001 — Production 2026-12-22: a single day (8 Dec) landed whole while each day of the week beside
     * it landed about half. A window of several days that holds more than one page is read day by day, never as one listing.
     */
    public function test_a_week_of_more_than_one_page_is_read_day_by_day(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $asked = [];
        Http::fake(function (Request $r) use (&$asked) {
            $url = $r->url();
            parse_str((string) parse_url($url, PHP_URL_QUERY), $q);
            if (str_contains($url, '/orders/items')) {
                return Http::response(['data' => []]);
            }
            if (preg_match('#/orders/(o\w+)#', $url, $m)) {
                return Http::response(['data' => ['id' => $m[1], 'items' => [], 'source_details' => ['type' => 'direct']]]);
            }
            if (str_contains($url, '/orders')) {
                $from = (string) ($q['from_date'] ?? '');
                $to = (string) ($q['to_date'] ?? '');
                $asked[] = $from.'..'.$to.'#'.($q['page'] ?? '');
                if ($from !== $to) {
                    // The week's listing: two pages, and only one order of each day in it.
                    return Http::response(['data' => [[
                        'id' => 'oweek', 'reference_id' => 1, 'status' => ['slug' => 'completed'],
                        'date' => ['date' => $from.' 09:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                        'amounts' => ['total' => ['amount' => 50.0, 'currency' => 'SAR']], 'items' => [], 'source_details' => ['type' => 'direct'],
                    ]], 'pagination' => ['currentPage' => 1, 'totalPages' => 2]]);
                }

                return Http::response(['data' => array_map(static fn (int $n): array => [
                    'id' => 'o'.str_replace('-', '', $from).$n, 'reference_id' => $n, 'status' => ['slug' => 'completed'],
                    'date' => ['date' => $from.' 1'.$n.':00:00.000000', 'timezone' => 'Asia/Riyadh'],
                    'amounts' => ['total' => ['amount' => 100.0, 'currency' => 'SAR']], 'items' => [], 'source_details' => ['type' => 'direct'],
                ], [1, 2]), 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-03'));

        $this->assertSame(['2026-08-01..2026-08-03#1', '2026-08-01..2026-08-01#1', '2026-08-02..2026-08-02#1', '2026-08-03..2026-08-03#1'], $asked);
        $this->assertSame(6, CommerceOrder::withoutGlobalScopes()->where('external_id', '!=', 'oweek')->count(), 'every order of every day lands');
    }

    /**
     * STORE-READ-COMPLETE-001 — each day read keeps the count the store's own listing reported for it, beside the orders it landed;
     * a window whose single page held every order counts each day from that page, a day with none included.
     */
    public function test_each_day_read_keeps_the_count_the_store_reported_for_it(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        Http::fake(function (Request $r) {
            $url = $r->url();
            parse_str((string) parse_url($url, PHP_URL_QUERY), $q);
            if (preg_match('#/orders/(o\w+)#', $url, $m)) {
                return Http::response(['data' => ['id' => $m[1], 'items' => [], 'source_details' => ['type' => 'direct']]]);
            }
            if (str_contains($url, '/orders')) {
                $from = (string) ($q['from_date'] ?? '');
                $to = (string) ($q['to_date'] ?? '');
                if ($from !== $to) {
                    return Http::response(['data' => [['id' => 'oweek', 'reference_id' => 1, 'status' => ['slug' => 'completed'], 'date' => ['date' => $from.' 09:00:00.000000'], 'amounts' => ['total' => ['amount' => 50.0, 'currency' => 'SAR']], 'items' => []]],
                        'pagination' => ['currentPage' => 1, 'totalPages' => 2, 'total' => 900]]);
                }
                $rows = array_map(static fn (int $n): array => [
                    'id' => 'o'.str_replace('-', '', $from).$n, 'reference_id' => $n, 'status' => ['slug' => 'completed'],
                    'date' => ['date' => $from.' 1'.$n.':00:00.000000', 'timezone' => 'Asia/Riyadh'],
                    'amounts' => ['total' => ['amount' => 100.0, 'currency' => 'SAR']], 'items' => [], 'source_details' => ['type' => 'direct'],
                ], [1, 2]);

                // The store says 3 orders on the 2nd, but its listing hands only 2: the third is what the matching would miss.
                return Http::response(['data' => $rows, 'pagination' => ['currentPage' => 1, 'totalPages' => 1, 'total' => $from === '2026-08-02' ? 3 : 2]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-03'));

        $kept = DB::table('commerce_store_day_counts')->where('external_account_id', $store->id)->orderBy('day')->pluck('reported', 'day')->mapWithKeys(fn ($v, $k) => [substr((string) $k, 0, 10) => (int) $v])->all();
        $this->assertSame(['2026-08-01' => 2, '2026-08-02' => 3, '2026-08-03' => 2], $kept);
    }

    public function test_a_window_on_one_page_counts_each_day_from_it_a_quiet_day_as_zero(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        Http::fake(function (Request $r) {
            $url = $r->url();
            if (preg_match('#/orders/(o\w+)#', $url, $m)) {
                return Http::response(['data' => ['id' => $m[1], 'items' => [], 'source_details' => ['type' => 'direct']]]);
            }
            if (str_contains($url, '/orders')) {
                return Http::response(['data' => [
                    ['id' => 'oa', 'reference_id' => 1, 'status' => ['slug' => 'completed'], 'date' => ['date' => '2026-08-01 10:00:00.000000'], 'amounts' => ['total' => ['amount' => 10.0, 'currency' => 'SAR']], 'items' => [], 'source_details' => ['type' => 'direct']],
                    ['id' => 'ob', 'reference_id' => 2, 'status' => ['slug' => 'completed'], 'date' => ['date' => '2026-08-03 10:00:00.000000'], 'amounts' => ['total' => ['amount' => 10.0, 'currency' => 'SAR']], 'items' => [], 'source_details' => ['type' => 'direct']],
                ], 'pagination' => ['currentPage' => 1, 'totalPages' => 1, 'total' => 2]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-03'));

        $kept = DB::table('commerce_store_day_counts')->where('external_account_id', $store->id)->orderBy('day')->pluck('reported', 'day')->mapWithKeys(fn ($v, $k) => [substr((string) $k, 0, 10) => (int) $v])->all();
        $this->assertSame(['2026-08-01' => 1, '2026-08-02' => 0, '2026-08-03' => 1], $kept);
    }

    /**
     * SALLA-PAGES-FULL-001 — a page that came back full is followed by the next one even when `totalPages` says it was the last,
     * and the walk ends on a short page.
     */
    public function test_a_full_page_is_followed_by_the_next_whatever_total_pages_says(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $pages = [];
        Http::fake(function (Request $r) use (&$pages) {
            $url = $r->url();
            parse_str((string) parse_url($url, PHP_URL_QUERY), $q);
            if (preg_match('#/orders/(o\w+)#', $url, $m)) {
                return Http::response(['data' => ['id' => $m[1], 'items' => [], 'source_details' => ['type' => 'direct']]]);
            }
            if (str_contains($url, '/orders')) {
                $page = (int) ($q['page'] ?? 1);
                $pages[] = $page;
                $n = $page === 1 ? 30 : 5;

                return Http::response(['data' => array_map(static fn (int $i): array => [
                    'id' => 'o'.$page.'x'.$i, 'reference_id' => $i, 'status' => ['slug' => 'completed'],
                    'date' => ['date' => '2026-08-01 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                    'amounts' => ['total' => ['amount' => 10.0, 'currency' => 'SAR']], 'items' => [], 'source_details' => ['type' => 'direct'],
                ], range(1, $n)), 'pagination' => ['currentPage' => $page, 'totalPages' => 1]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-01'));

        $this->assertSame(35, CommerceOrder::withoutGlobalScopes()->count(), 'the full page was followed and the short one ended the walk');
        $this->assertNotContains(3, $pages, 'a short page ends the walk');
    }

    /** SALLA-SOURCE-BACKLOG-001 — the orders a sweep left unread are read from their details by the background job, newest first, and never again. */
    public function test_the_source_backlog_job_reads_unread_orders_from_their_details_and_stops_when_none_are_left(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        foreach (['b1' => '2026-12-01 10:00:00', 'b2' => '2026-12-02 10:00:00'] as $id => $at) {
            CommerceOrder::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $store->id, 'provider' => 'salla',
                'external_id' => $id, 'status' => 'completed', 'placed_at' => Carbon::now()->subDays($id === 'b1' ? 3 : 2), 'currency' => 'SAR', 'total' => 100,
                'attribution_method' => 'none',
            ]);
        }
        $asked = [];
        Http::fake(function (Request $r) use (&$asked) {
            if (preg_match('#/orders/(b\d)#', $r->url(), $m)) {
                $asked[] = $m[1];

                return Http::response(['data' => [
                    'id' => $m[1], 'reference_id' => 1, 'items' => [], 'status' => ['slug' => 'completed'],
                    'date' => ['date' => Carbon::now()->subDays(2)->format('Y-m-d').' 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                    'amounts' => ['total' => ['amount' => 100.0, 'currency' => 'SAR']],
                    'source_details' => ['type' => 'utm', 'utm_source' => 'tiktok', 'utm_medium' => 'paid', 'utm_campaign' => 'winter'],
                ]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        $this->artisan('commerce:read-order-sources')->assertSuccessful();

        $this->assertSame(['b2', 'b1'], $asked, 'the newest unread order is read first, one details call an order');
        $this->assertSame(2, CommerceOrder::withoutGlobalScopes()->whereNotNull('source_read_at')->count());
        $this->assertSame('tiktok', CommerceOrder::withoutGlobalScopes()->where('external_id', 'b1')->value('utm_source'));

        $this->artisan('commerce:read-order-sources')->assertSuccessful();
        $this->assertCount(2, $asked, 'a store with nothing left unread is not asked again');
    }

    /** SALLA-ORDER-LINES-001 — the backlog also reads the orders whose source was read but whose lines never were, then stops. */
    public function test_the_backlog_reads_the_lines_of_an_order_whose_source_was_already_read(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        CommerceOrder::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $store->id, 'provider' => 'salla',
            'external_id' => 'k1', 'status' => 'completed', 'placed_at' => Carbon::now()->subDays(2), 'currency' => 'SAR', 'total' => 100,
            'attribution_method' => 'none', 'source_read_at' => Carbon::now()->subDay(),
        ]);
        $lineCalls = 0;
        Http::fake(function (Request $r) use (&$lineCalls) {
            if (str_contains($r->url(), '/orders/items')) {
                $lineCalls++;

                return Http::response(['data' => [['id' => 'kl1', 'name' => 'عجوة', 'quantity' => 3]]]);
            }
            if (str_contains($r->url(), '/orders/k1')) {
                return Http::response(['data' => [
                    'id' => 'k1', 'reference_id' => 1, 'status' => ['slug' => 'completed'], 'source_details' => ['type' => 'direct'],
                    'date' => ['date' => Carbon::now()->subDays(2)->format('Y-m-d').' 10:00:00.000000', 'timezone' => 'Asia/Riyadh'],
                    'amounts' => ['sub_total' => ['amount' => 100.0, 'currency' => 'SAR'], 'total' => ['amount' => 100.0, 'currency' => 'SAR']],
                ]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        $this->artisan('commerce:read-order-sources')->assertSuccessful();
        $order = CommerceOrder::withoutGlobalScopes()->where('external_id', 'k1')->firstOrFail();
        $this->assertSame(1, $lineCalls);
        $this->assertSame(1, $order->items()->withoutGlobalScopes()->count());
        $this->assertNotNull($order->lines_read_at);

        $this->artisan('commerce:read-order-sources')->assertSuccessful();
        $this->assertSame(1, $lineCalls, 'an order with its lines read leaves the backlog');
    }

    /** SALLA-SOURCE-BACKLOG-001 — a throttled call ends the batch; the orders after it stay unread for the next run. */
    public function test_a_throttled_details_read_stops_the_batch_and_leaves_the_rest_unread(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        foreach (['t1', 't2'] as $n => $id) {
            CommerceOrder::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $store->id, 'provider' => 'salla',
                'external_id' => $id, 'status' => 'completed', 'placed_at' => Carbon::now()->subDays(2 + $n), 'currency' => 'SAR', 'total' => 50, 'attribution_method' => 'none',
            ]);
        }
        Http::fake(fn (Request $r) => str_contains($r->url(), '/orders/') ? Http::response(['error' => 'Too many'], 429) : Http::response(['data' => []]));

        $out = app(StoreSyncer::class)->readOrders($store, ['t1', 't2']);

        $this->assertTrue($out['stopped']);
        $this->assertSame(0, $out['read']);
        $this->assertSame(0, CommerceOrder::withoutGlobalScopes()->whereNotNull('source_read_at')->count());
    }

    /** STORE-LIST-CURSOR-001 — a customers list longer than the page cap is read on, sweep after sweep, from where the last one stopped. */
    public function test_a_capped_salla_customers_list_continues_from_the_page_it_stopped_on(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $pages = [];
        Http::fake(function (Request $r) use (&$pages) {
            parse_str((string) parse_url($r->url(), PHP_URL_QUERY), $q);
            if (str_contains($r->url(), '/customers')) {
                $pages[] = (int) ($q['page'] ?? 1);

                return Http::response(['data' => [['id' => 'c'.($q['page'] ?? 1)]], 'pagination' => ['currentPage' => (int) ($q['page'] ?? 1), 'totalPages' => 70]]);
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-02'));
        $this->assertSame(range(1, 60), $pages, 'the first sweep reads to the cap');

        $pages = [];
        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-02'));
        $this->assertSame(range(61, 70), $pages, 'the next sweep starts where the cap stopped and reads to the last page');

        $pages = [];
        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-02'));
        $this->assertSame(1, $pages[0], 'a read that reached the end starts over at page 1');
        $this->assertSame(70, CommerceCustomer::withoutGlobalScopes()->count());
    }

    /** STORE-LIST-CURSOR-001 — Zid's orders, past its page cap, are read one day at a time like Salla's. */
    public function test_zid_orders_past_the_page_cap_are_read_one_day_at_a_time(): void
    {
        $this->configure('zid');
        $store = $this->store('zid');
        Http::fake(function (Request $r) {
            parse_str((string) parse_url($r->url(), PHP_URL_QUERY), $q);
            if (str_contains($r->url(), 'managers/store/orders')) {
                $from = (string) ($q['from'] ?? '');
                if ($from !== (string) ($q['to'] ?? '')) {
                    return Http::response(['orders' => [['id' => 'whole'.($q['page'] ?? 1)]], 'total_count' => 5000]);
                }

                return Http::response(['orders' => [['id' => 'z'.str_replace('-', '', $from), 'created_at' => $from.' 10:00:00', 'order_total' => 10, 'currency_code' => 'SAR']], 'total_count' => 1]);
            }

            return Http::response(['data' => [], 'total_count' => 0]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-02'));

        $this->assertSame(['z20260801', 'z20260802'], CommerceOrder::withoutGlobalScopes()->orderBy('external_id')->pluck('external_id')->all());
    }

    /** A re-sync of an overlapping window updates in place; it never counts a purchase twice. */
    public function test_syncing_the_same_window_twice_does_not_duplicate_an_order(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $this->fakeSallaOrder();

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));
        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame(1, CommerceOrder::withoutGlobalScopes()->count());
        $this->assertSame(1, CommerceOrderItem::withoutGlobalScopes()->count());
    }

    // ── Zid, which agrees with Salla about nothing ────────────────────────────────────────────

    /**
     * Zid localises every name, and its abandoned carts come from `managers/store/abandoned-carts`
     * (ZID-ABANDONED-CARTS-001) — the sync no longer refuses them and no longer ends partial for it.
     */
    public function test_zid_reads_localised_names_and_its_abandoned_carts(): void
    {
        $this->configure('zid');
        $store = $this->store('zid');

        Http::fake([
            'api.zid.sa/*/products*' => Http::response([
                'data' => [['id' => 'zp1', 'name' => ['ar' => 'حذاء', 'en' => 'Shoe'], 'price' => 250, 'is_published' => true]],
                'total_count' => 1,
            ]),
            'api.zid.sa/*/customers*' => Http::response(['data' => [], 'total_count' => 0]),
            'api.zid.sa/*/abandoned-carts*' => Http::response([
                'abandoned_carts' => [[
                    'id' => 'b978fcc2-ccd0-45f6-81a7-7ab1f3b8f85d',
                    'url' => 'https://demo.zid.store/checkout/fromBasket/3:abc',
                    'products_count' => 2,
                    'customer_id' => 15141670,
                    'customer_email' => 'buyer@example.sa',
                    'cart_total' => 509.8254,
                    'cart_total_string' => '509.83 ر.س',
                    'created_at' => '2026-08-03 14:45:44',
                ]],
                'total_count' => 1,
            ]),
            'api.zid.sa/*/orders*' => Http::response([
                'data' => [[
                    'id' => 'zo1', 'code' => 'Z-77', 'order_status' => ['code' => 'delivered'],
                    'created_at' => '2026-08-02 12:00:00', 'currency_code' => 'SAR',
                    'order_total' => 250,
                    'customer' => ['id' => 'zc1', 'name' => 'خالد', 'email' => 'k@example.sa'],
                    'products' => [['id' => 'zi1', 'product_id' => 'zp1', 'name' => ['ar' => 'حذاء'], 'quantity' => 1, 'total' => 250]],
                ]],
                'total_count' => 1,
            ]),
        ]);

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertStringNotContainsString('abandoned carts', (string) $run->error);

        // The Arabic name, not «Array» and not the English placeholder.
        $this->assertSame('حذاء', CommerceProduct::withoutGlobalScopes()->value('name'));
        $this->assertSame('delivered', CommerceOrder::withoutGlobalScopes()->value('status'));
        $this->assertSame('Z-77', CommerceOrder::withoutGlobalScopes()->value('reference'));
        // Zid refuses the carts list with 422 unless `page_size` is sent.
        Http::assertSent(fn ($request): bool => str_contains($request->url(), 'abandoned-carts')
            && str_contains($request->url(), 'page_size=50'));

        $cart = CommerceAbandonedCart::withoutGlobalScopes()->firstOrFail();
        $this->assertSame('b978fcc2-ccd0-45f6-81a7-7ab1f3b8f85d', $cart->external_id);
        $this->assertSame(2, (int) $cart->items_count);
        $this->assertSame('buyer@example.sa', $cart->customer_email);
        $this->assertSame('https://demo.zid.store/checkout/fromBasket/3:abc', $cart->checkout_url);
        $this->assertEqualsWithDelta(509.8254, (float) $cart->original_total, 0.0001);
    }

    /**
     * ZID-AUTH-HEADERS-001 — Zid's own docs: the token response's `authorization` goes in
     * `Authorization: Bearer`, and its `access_token` goes in `X-Manager-Token`. They were swapped,
     * so every Zid call (store listing first) was refused: «The platform refused the request».
     */
    public function test_zid_sends_authorization_as_bearer_and_access_token_as_manager_token(): void
    {
        $this->configure('zid');
        $store = $this->store('zid'); // tokens: access 'AT', authorization 'MANAGER'

        Http::fake(['api.zid.sa/*' => Http::response(['data' => [], 'total_count' => 0])]);

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        Http::assertSent(fn ($request): bool => str_contains($request->url(), 'api.zid.sa'));
        Http::assertNotSent(fn ($request): bool => str_contains($request->url(), 'api.zid.sa')
            && ($request->header('Authorization') !== ['Bearer MANAGER'] || $request->header('X-Manager-Token') !== ['AT']));
    }

    /**
     * ZID-PRODUCTS-HEADERS-001 — Zid's products endpoints need the store named in `Store-Id` and the caller in
     * `Role: Manager`; without them Zid answered 401 «No such user» on the review store and the sync came back
     * with orders and no catalogue.
     */
    public function test_zid_names_the_store_and_the_manager_role_on_the_products_call(): void
    {
        $this->configure('zid');
        $store = $this->store('zid');

        Http::fake(['api.zid.sa/*' => Http::response(['data' => [], 'total_count' => 0])]);

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        Http::assertSent(fn ($request): bool => str_contains($request->url(), '/products')
            && $request->header('Store-Id') === [(string) $store->external_id]
            && $request->header('Role') === ['Manager']);
    }

    /**
     * ZID-PRODUCTS-PAGING-001 — the products listing answers `{count, next, previous, results}`, and its `count`
     * is not the catalogue total. Every page is followed until `next` is null, and the page size is asked for.
     */
    public function test_zid_follows_the_products_next_link_to_the_last_page(): void
    {
        $this->configure('zid');
        $store = $this->store('zid');

        Http::fake(function ($request) {
            if (str_contains($request->url(), '/products')) {
                parse_str((string) parse_url($request->url(), PHP_URL_QUERY), $q);
                $page = (int) ($q['page'] ?? 1);

                return Http::response([
                    'count' => 1,
                    'next' => $page === 1 ? 'https://api.zid.sa/v1/products/?page=2' : null,
                    'previous' => null,
                    'results' => [['id' => "p{$page}", 'name' => ['ar' => "منتج {$page}"], 'price' => 10]],
                ]);
            }

            return Http::response(['data' => [], 'total_count' => 0]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame(2, CommerceProduct::withoutGlobalScopes()->count());
        Http::assertSent(fn ($request): bool => str_contains($request->url(), '/products') && str_contains($request->url(), 'page_size='));
    }

    /**
     * ZID-PRODUCTS-PAGING-001 — the abandoned-carts listing refuses a call without `page_size` (422 on the review
     * store) and answers under `abandoned-carts` with a `pagination` object; both are honoured.
     */
    public function test_zid_sends_page_size_and_reads_abandoned_carts_under_their_hyphenated_key(): void
    {
        $this->configure('zid');
        $store = $this->store('zid');

        Http::fake(function ($request) {
            if (str_contains($request->url(), 'abandoned-carts')) {
                return str_contains($request->url(), 'page_size=')
                    ? Http::response(['status' => 'object', 'abandoned-carts' => [['id' => 'c1', 'cart_total' => 50]], 'pagination' => ['page' => 1, 'page_size' => 50, 'next_page' => null, 'last_page' => 1, 'result_count' => 1]])
                    : Http::response(['status' => 'validation_error'], 422);
            }

            return Http::response(['data' => [], 'total_count' => 0]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        Http::assertSent(fn ($request): bool => str_contains($request->url(), 'abandoned-carts') && str_contains($request->url(), 'page_size=50'));
        Http::assertNotSent(fn ($request): bool => str_contains($request->url(), 'abandoned-carts') && ! str_contains($request->url(), 'page_size='));
    }

    /**
     * ZID-ORDER-MONEY-001 — a Zid order's payment method is `payment.method` (never its payment state), and its
     * subtotal, shipping, tax and discount come from the invoice lines and the coupon, as Zid states them.
     */
    public function test_zid_reads_the_payment_method_and_the_invoice_lines_of_an_order(): void
    {
        $this->configure('zid');
        $store = $this->store('zid');

        Http::fake(function ($request) {
            if (str_contains($request->url(), 'managers/store/orders')) {
                return Http::response(['total_count' => 1, 'orders' => [[
                    'id' => 77, 'code' => 'Z77', 'order_status' => ['code' => 'delivered', 'name' => 'تم التوصيل'],
                    'payment_status' => 'paid', 'created_at' => '2026-08-02 10:00:00', 'currency_code' => 'USD', 'order_total' => '115.00', // the reporting currency: no rate between them
                    'payment' => ['method' => ['name' => 'مدى', 'code' => 'mada'], 'invoice' => [
                        ['code' => 'sub_totals', 'value' => '100.00', 'value_string' => '100.00 ر.س'],
                        ['code' => 'shipping', 'value_string' => '25.00 ر.س'],
                        ['code' => 'tax', 'value' => '15.00'],
                        ['code' => 'total', 'value' => '115.00'],
                    ]],
                    'coupon' => ['code' => 'NOOR', 'discount' => '-25.00'],
                    'shipping' => ['address' => ['city' => ['id' => 1, 'name' => 'Riyadh']]],
                ]]]);
            }

            return Http::response(['data' => [], 'total_count' => 0]);
        });

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $order = CommerceOrder::withoutGlobalScopes()->where('external_id', '77')->firstOrFail();
        $this->assertSame('مدى', $order->payment_status, 'the method the shopper paid with, not «paid»');
        $this->assertEquals(100.0, (float) $order->subtotal);
        $this->assertEquals(25.0, (float) $order->shipping_total);
        $this->assertEquals(15.0, (float) $order->tax_total);
        $this->assertEquals(25.0, (float) $order->discount_total);
    }

    // ── Attribution: the link between an order and the ad that produced it ────────────────────

    /**
     * A UTM naming a campaign we have discovered places the order under it.
     *
     * This is the whole point of the unit — until an order can sit under a campaign, a store's revenue
     * and an ad account's spend are two numbers on two screens.
     */
    public function test_an_order_whose_utm_names_a_known_campaign_is_placed_under_it(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $campaign = $this->knownCampaign('snapchat', 'snap-cmp-1', 'Ramadan Sale');

        $this->fakeSallaOrderWithLanding('https://store.sa/?utm_source=snapchat&utm_campaign=snap-cmp-1&sclid=SC-1');

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $order = CommerceOrder::withoutGlobalScopes()->firstOrFail();
        $this->assertSame($campaign->getKey(), $order->external_campaign_id);
        $this->assertSame($campaign->unified_campaign_id, $order->unified_campaign_id);
        $this->assertSame('utm_campaign_id', $order->attribution_method);
        $this->assertNotNull($order->attributed_at);
    }

    /**
     * A Meta click id beside a Snapchat campaign is a mislabelled link, not a puzzle.
     *
     * It happens constantly when an agency copies a UTM template between platforms. Attributing it to
     * either would put one platform's revenue on another's report, so it is recorded as a conflict —
     * visible, countable, and fixable by the person who built the link.
     */
    public function test_a_click_id_and_a_utm_from_different_platforms_attribute_to_neither(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $this->knownCampaign('snapchat', 'snap-cmp-1', 'Ramadan Sale');

        $this->fakeSallaOrderWithLanding('https://store.sa/?utm_campaign=snap-cmp-1&fbclid=FB-9');

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $order = CommerceOrder::withoutGlobalScopes()->firstOrFail();
        $this->assertNull($order->external_campaign_id);
        $this->assertSame('conflict', $order->attribution_method);
        // The evidence is kept, so the mislabelled link can be found and fixed.
        $this->assertSame('FB-9', $order->click_id);
        $this->assertSame('snap-cmp-1', $order->utm_campaign);
    }

    /**
     * A click id alone proves the PLATFORM and not the campaign, and the record says exactly that.
     *
     * Resolving a click id to a campaign needs the platform's own click-lookup, which none of the six
     * offers for this purpose. Picking the project's only campaign would be the most flattering lie
     * available.
     */
    public function test_a_click_id_alone_attributes_a_platform_and_never_a_campaign(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $this->knownCampaign('snapchat', 'snap-cmp-1', 'Ramadan Sale');

        $this->fakeSallaOrderWithLanding('https://store.sa/?sclid=SC-77');

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $order = CommerceOrder::withoutGlobalScopes()->firstOrFail();
        $this->assertNull($order->external_campaign_id);
        $this->assertSame('snapchat', $order->click_id_provider);
        $this->assertSame('click_id_platform_only', $order->attribution_method);
    }

    /** An order with nothing usable is «مصدر غير معروف» — never the project's only campaign. */
    public function test_an_order_with_no_signal_is_attributed_to_nothing_at_all(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $this->knownCampaign('snapchat', 'snap-cmp-1', 'Ramadan Sale');

        $this->fakeSallaOrder();

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $order = CommerceOrder::withoutGlobalScopes()->firstOrFail();
        $this->assertNull($order->external_campaign_id);
        $this->assertNull($order->utm_source);
        $this->assertSame('none', $order->attribution_method);
        // Stamped anyway: «we looked and found nothing» is not «we have not looked».
        $this->assertNotNull($order->attributed_at);
    }

    /**
     * An order imported before its campaign was discovered is placed on the next sweep.
     *
     * Resolving once at import and never again would leave those orders unattributed for ever — and
     * the two sweeps genuinely race, because a store sync and a structure sync run on different clocks.
     */
    public function test_an_order_imported_before_its_campaign_existed_is_placed_on_the_next_sync(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $this->fakeSallaOrderWithLanding('https://store.sa/?utm_campaign=snap-cmp-1');

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));
        $this->assertNull(CommerceOrder::withoutGlobalScopes()->value('external_campaign_id'));

        $campaign = $this->knownCampaign('snapchat', 'snap-cmp-1', 'Ramadan Sale');

        app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame($campaign->getKey(), CommerceOrder::withoutGlobalScopes()->value('external_campaign_id'));
    }

    // ── Money that is no longer the merchant's ────────────────────────────────────────────────

    public function test_a_refunded_order_keeps_its_total_and_reports_only_what_the_merchant_kept(): void
    {
        $order = new CommerceOrder(['total' => 500, 'refunded_total' => 200]);
        $this->assertSame(300.0, $order->netRevenue());

        $cancelled = new CommerceOrder(['total' => 500, 'cancelled_at' => Carbon::now()]);
        $this->assertSame(0.0, $cancelled->netRevenue());
    }

    // ── Honest refusals ───────────────────────────────────────────────────────────────────────

    /** An unconfigured store calls nothing. §8 gives that outcome the word `failed`. */
    public function test_an_unconfigured_store_platform_calls_nothing_and_records_a_failed_run(): void
    {
        Http::preventStrayRequests();
        Http::fake();

        $run = app(StoreSyncer::class)->sync($this->store('salla'), Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $this->assertSame('failed', $run->status);
        $this->assertSame(0, $run->records);
        Http::assertNothingSent();
    }

    public function test_what_the_store_said_is_retained_beside_what_we_made_of_it(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $this->fakeSallaOrder();

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-08-01'), Carbon::parse('2026-08-05'));

        $raw = IntegrationRawPayload::withoutGlobalScopes()->where('resource', 'commerce')->get();
        $this->assertGreaterThan(0, $raw->count());
        $this->assertSame($run->getKey(), $raw->first()->sync_run_id);
        $this->assertSame('2026-08-01', $raw->first()->window_start->toDateString());
    }

    /**
     * STORE-SYNC-BOUNDED-001 — Production 2026-12-22: a 22-day read ran past the worker's timeout and its run stayed
     * «running». A job reads the newest week of its window and hands the older days to a job that reads orders only.
     */
    public function test_a_long_window_reads_its_newest_week_and_hands_the_older_days_on(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $asked = [];
        Http::fake(function (Request $r) use (&$asked) {
            parse_str((string) parse_url($r->url(), PHP_URL_QUERY), $q);
            if (str_contains($r->url(), '/orders')) {
                $asked[] = [$q['from_date'] ?? null, $q['to_date'] ?? null];
            }

            return Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]);
        });
        Queue::fake();

        app()->call([new SyncStoreJob((string) $store->getKey(), '2026-08-01', '2026-08-20', ['source' => 'test']), 'handle']);

        $this->assertSame([['2026-08-14', '2026-08-20']], $asked, 'only the newest week is read by this job');
        Queue::assertPushed(SyncStoreJob::class, 1);
        Queue::assertPushed(SyncStoreJob::class, function (SyncStoreJob $job): bool {
            [$from, $to, $meta] = (fn () => [$this->from, $this->to, $this->meta])->call($job);

            return $from === '2026-08-01' && $to === '2026-08-13' && ($meta['orders_only'] ?? false) === true && isset($meta['run_id']);
        });
    }

    /** STORE-SYNC-CHAIN-ROBUST-001 — an older piece reads one day, and a failed day still hands the days behind it on. */
    public function test_an_older_piece_reads_one_day_and_a_failure_still_hands_the_rest_on(): void
    {
        $this->configure('salla');
        $store = $this->store('salla');
        $asked = [];
        Http::fake(function (Request $r) use (&$asked) {
            parse_str((string) parse_url($r->url(), PHP_URL_QUERY), $q);
            if (str_contains($r->url(), '/orders')) {
                $asked[] = [$q['from_date'] ?? null, $q['to_date'] ?? null];
            }

            return Http::response(['message' => 'boom'], 400);
        });
        Queue::fake();

        try {
            app()->call([new SyncStoreJob((string) $store->getKey(), '2026-08-01', '2026-08-13', ['source' => 'test', 'orders_only' => true]), 'handle']);
        } catch (\Throwable) {
            // a failed read may surface; the hand-on is what this test is about
        }

        $this->assertSame([['2026-08-13', '2026-08-13']], array_values(array_unique($asked, SORT_REGULAR)), 'one day only');
        Queue::assertPushed(SyncStoreJob::class, function (SyncStoreJob $job): bool {
            [$from, $to] = (fn () => [$this->from, $this->to])->call($job);

            return $from === '2026-08-01' && $to === '2026-08-12';
        });
    }

    // ── The sweep ─────────────────────────────────────────────────────────────────────────────

    public function test_the_sweep_queues_only_stores_behind_a_connected_authorisation(): void
    {
        Queue::fake();

        $this->store('salla');

        $revoked = $this->store('zid');
        ProviderConnection::withoutGlobalScopes()->whereKey($revoked->provider_connection_id)->update(['status' => 'revoked']);

        $this->artisan('commerce:sync')->assertSuccessful();

        Queue::assertPushed(SyncStoreJob::class, 1);
    }

    /** An ad account is not a store, and the store sweep must not pick one up. */
    public function test_the_sweep_ignores_ad_accounts(): void
    {
        Queue::fake();

        $connection = app(TokenVault::class)->open(
            tenantId: $this->tenant->id, provider: 'meta',
            tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDays(30)), connectionName: 'meta',
        );

        ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->getKey(),
            'provider' => 'meta', 'account_type' => 'ad_account', 'external_id' => 'act_1',
            'name' => 'Ads', 'status' => 'active',
        ]);

        $this->artisan('commerce:sync')->assertSuccessful();

        Queue::assertNothingPushed();
    }

    // ── Helpers ───────────────────────────────────────────────────────────────────────────────

    private function configure(string $platform): void
    {
        foreach (PlatformCredentials::for($platform)->requires() as $key) {
            config()->set("commerce_platforms.platforms.{$platform}.{$key}", "test-{$key}");
        }
    }

    private function store(string $provider): ExternalAccount
    {
        /*
         * ACCOUNT-SCOPE-ISOLATION-001 — the store identifies itself before anything is fetched.
         *
         * `StoreSyncer` now asks `fetchStores()` first and refuses a token that reaches a store other
         * than the bound one. These fixtures are about what a store's data does once it is the right
         * store, so the identity call answers with the bound store's own id. Registered before each
         * test's own fakes, so a later catch-all pattern never answers the identity call.
         */
        Http::fake([
            'api.salla.dev/*/store/info' => Http::response(['data' => ['id' => "store_{$provider}", 'name' => 'Ours']]),
            'api.zid.sa/*/managers/account/profile' => Http::response(['user' => ['store' => ['id' => "store_{$provider}", 'title' => 'Ours']]]),
        ]);

        $connection = app(TokenVault::class)->open(
            tenantId: $this->tenant->id,
            provider: $provider,
            tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDays(30), raw: ['authorization' => 'MANAGER']),
            connectionName: $provider,
        );

        $store = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'provider_connection_id' => $connection->getKey(),
            'provider' => $provider,
            'account_type' => 'store',
            'external_id' => "store_{$provider}",
            'name' => ucfirst($provider).' store',
            'currency' => 'SAR',
            'status' => 'active',
        ]);

        /*
         * Assigned to the project — COMMERCE-PROJECT-001.
         *
         * `StoreSyncer` used to answer «which project?» with the tenant's OLDEST project, so this
         * fixture worked without ever saying where the store's revenue belonged. It refuses now, the
         * same way the ad-platform syncers do, and these tests are about what a store's data DOES
         * once somebody has said which project it feeds — so the fixture has to say it.
         */
        ProjectIntegrationBinding::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'client_workspace_id' => $this->project->client_workspace_id,
            'project_id' => $this->project->id,
            'external_account_id' => $store->getKey(),
            'provider' => $provider,
            'purpose' => 'ecommerce',
            'is_active' => true,
        ]);

        return $store;
    }

    /**
     * A campaign the project has already discovered, so an order's UTM has something to match.
     *
     * It hangs off its own AD account — a campaign belongs to an ad account, never to the store whose
     * orders it produced, and wiring it to the store would have made the attribution test pass for the
     * wrong reason.
     */
    private function knownCampaign(string $provider, string $externalId, string $name): ExternalCampaign
    {
        $connection = app(TokenVault::class)->open(
            tenantId: $this->tenant->id, provider: $provider,
            tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDays(30)), connectionName: $provider,
        );

        $adAccount = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'provider_connection_id' => $connection->getKey(),
            'provider' => $provider,
            'account_type' => 'ad_account',
            'external_id' => "act_{$provider}",
            'name' => ucfirst($provider),
            'status' => 'active',
        ]);

        $unified = UnifiedCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id,
            'name' => $name, 'objective' => 'sales', 'status' => 'active',
        ]);

        return ExternalCampaign::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'project_id' => $this->project->id,
            'external_account_id' => $adAccount->getKey(),
            'unified_campaign_id' => $unified->id,
            'provider' => $provider,
            'external_id' => $externalId,
            'name' => $name,
            'status' => 'active',
        ]);
    }

    private function fakeSallaOrderWithLanding(string $landingUrl): void
    {
        Http::fake([
            'api.salla.dev/*/products*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
            'api.salla.dev/*/customers*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
            'api.salla.dev/*/orders*' => Http::response([
                'data' => [[
                    'id' => 'o1',
                    'status' => ['slug' => 'completed'],
                    'date' => ['date' => '2026-08-01 10:00:00.000000'],
                    'amounts' => ['total' => ['amount' => 100.0, 'currency' => 'SAR']],
                    'landing_page' => $landingUrl,
                ]],
                'pagination' => ['currentPage' => 1, 'totalPages' => 1],
            ]),
            'api.salla.dev/*/carts/abandoned*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
        ]);
    }

    private function fakeSallaOrder(): void
    {
        Http::fake([
            'api.salla.dev/*/products*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
            'api.salla.dev/*/customers*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
            'api.salla.dev/*/orders*' => Http::response([
                'data' => [[
                    'id' => 'o1', 'reference_id' => 5,
                    'status' => ['slug' => 'completed'],
                    'date' => ['date' => '2026-08-01 10:00:00.000000'],
                    'amounts' => ['total' => ['amount' => 100.0, 'currency' => 'SAR']],
                    'items' => [['id' => 'i1', 'name' => 'x', 'quantity' => 1, 'amounts' => ['total' => ['amount' => 100.0, 'currency' => 'SAR']]]],
                ]],
                'pagination' => ['currentPage' => 1, 'totalPages' => 1],
            ]),
            'api.salla.dev/*/carts/abandoned*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
        ]);
    }
}
