<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Commerce\Models\CommerceCustomer;
use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\Models\CommerceOrderItem;
use App\Domains\Commerce\Models\StoreTouch;
use App\Domains\Commerce\Services\StoreJourney;
use App\Domains\Commerce\Services\StoreOrderTrail;
use App\Domains\Commerce\Tracking\StoreTrackerKey;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Measurement\StoreIntelligenceSections;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * STORE-TRAIL-001 (Owner 2026-12-20) — the store's own script, and the trail of each order it lets us build.
 *
 * What is proved: a stranger cannot write against a store; only allow-listed fields are kept and never a query string; a retried
 * delivery is one row; an order is placed on its platform, campaign, ad group and ad only by an exact id or name; the script fills only
 * what the order's own row left empty; two platforms' evidence on one order is given to neither; an order with no evidence is unknown;
 * and the reasons for a platform's difference never add up to more than the difference.
 */
final class StoreTrailTest extends TestCase
{
    use RefreshDatabase;

    protected bool $selectsSeededAccounts = false;

    private Tenant $tenant;

    private Project $project;

    private ExternalAccount $store;

    private ExternalCampaign $campaign;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenant = Tenant::create(['name' => 'S', 'slug' => 's-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $ws = ClientWorkspace::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'mode' => 'managed']);
        $this->project = Project::create(['client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
        app(ProjectContext::class)->setProjectId($this->project->id);

        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'salla', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDays(30)), connectionName: 'Salla');
        $this->store = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'provider_connection_id' => $connection->getKey(),
            'provider' => 'salla', 'account_type' => 'store', 'external_id' => 'shop-1', 'name' => 'Shop', 'status' => 'active', 'discovered_at' => Carbon::now(),
        ]);
        ProjectIntegrationBinding::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'project_id' => $this->project->id,
            'external_account_id' => $this->store->id, 'provider' => 'salla', 'purpose' => 'ecommerce', 'is_active' => true,
        ]);

        $adAccount = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'provider_connection_id' => $connection->getKey(),
            'provider' => 'meta', 'account_type' => 'ad_account', 'external_id' => 'act_1', 'name' => 'Meta ads', 'status' => 'active', 'discovered_at' => Carbon::now(),
        ]);
        $this->campaign = ExternalCampaign::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $adAccount->id, 'provider' => 'meta', 'external_id' => 'c-100', 'name' => 'Ramadan Sale', 'status' => 'active',
        ]);
        $set = ExternalAdSet::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_campaign_id' => $this->campaign->id, 'provider' => 'meta', 'external_id' => 's-1', 'name' => 'Riyadh Women', 'status' => 'active',
        ]);
        ExternalAd::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_ad_set_id' => $set->id, 'external_campaign_id' => $this->campaign->id, 'provider' => 'meta', 'external_id' => 'a-1', 'name' => 'Video One', 'status' => 'active',
        ]);
    }

    private function trail(?array $three = null): array
    {
        return app(StoreOrderTrail::class)->build($this->tenant->id, $this->project->id, Carbon::parse('2026-12-01 00:00:00'), Carbon::parse('2026-12-31 23:59:59'), threeSources: $three ?? ['rows' => []]);
    }

    /** @param array<string,mixed> $over */
    private function order(string $id, array $over = []): CommerceOrder
    {
        return CommerceOrder::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->store->id, 'provider' => 'salla',
            'external_id' => $id, 'reference' => 'REF-'.$id, 'status' => 'completed', 'placed_at' => '2026-12-10 12:00:00', 'placed_on' => '2026-12-10',
            'currency' => 'SAR', 'total' => 100, 'attribution_method' => 'none', ...$over,
        ]);
    }

    /** @param array<string,mixed> $over */
    private function touch(string $kind, string $key, array $over = []): StoreTouch
    {
        return StoreTouch::query()->create([
            'tenant_id' => $this->tenant->id, 'external_account_id' => $this->store->id, 'kind' => $kind, 'visitor_id' => 'v-1',
            'occurred_at' => '2026-12-09 12:00:00', 'event_key' => $key, ...$over,
        ]);
    }

    public function test_a_stranger_cannot_write_against_a_store_and_learns_nothing(): void
    {
        $this->postJson('/api/v1/store-tracker/'.$this->store->id.'.00000000000000000000', ['id' => 'e1', 'v' => 'v', 'k' => 'order', 'o' => '1'])->assertNoContent();
        $this->postJson('/api/v1/store-tracker/garbage', [])->assertStatus(404);
        $this->assertSame(0, StoreTouch::query()->count());
    }

    public function test_the_script_stores_only_allow_listed_fields_without_a_query_string_and_a_retry_is_one_row(): void
    {
        $key = StoreTrackerKey::for((string) $this->store->id);
        $payload = [[
            'id' => 'v1', 'v' => 'visitor-9', 'k' => 'visit', 't' => Carbon::now()->subHour()->getTimestamp() * 1000,
            'u' => 'https://shop.example/p/1?utm_source=meta&utm_campaign=Ramadan+Sale&utm_content=Video+One&email=a%40b.test&fbclid=FB1', 'r' => 'https://l.facebook.com/x?y=1',
        ], ['id' => 'o1', 'v' => 'visitor-9', 'k' => 'order', 'o' => '555']];

        $this->call('POST', '/api/v1/store-tracker/'.$key, [], [], [], ['CONTENT_TYPE' => 'text/plain'], json_encode($payload))->assertNoContent();
        $this->call('POST', '/api/v1/store-tracker/'.$key, [], [], [], ['CONTENT_TYPE' => 'text/plain'], json_encode($payload))->assertNoContent();

        $this->assertSame(2, StoreTouch::query()->count(), 'a retried delivery changes nothing');
        $visit = StoreTouch::query()->where('kind', 'visit')->firstOrFail();
        $this->assertSame('meta', $visit->utm_source);
        $this->assertSame('FB1', $visit->click_id);
        $this->assertSame('/p/1', $visit->landing_path);
        $this->assertSame('l.facebook.com', $visit->referrer_host);
        $this->assertStringNotContainsString('a@b.test', (string) json_encode($visit->toArray()));
        $this->assertSame('555', StoreTouch::query()->where('kind', 'order')->firstOrFail()->order_external_id);
    }

    public function test_the_salla_app_snippet_writes_only_from_the_stores_own_domain(): void
    {
        $this->store->forceFill(['external_id' => '1351013681', 'metadata' => ['domain' => 'https://karamalnakhil.com/ar']])->save();
        $body = json_encode([['id' => 'o-9', 'v' => 'visitor-1', 'k' => 'order', 'o' => '9']]);
        $post = fn (array $headers) => $this->call('POST', '/api/v1/store-tracker/salla/1351013681', [], [], [], ['CONTENT_TYPE' => 'text/plain'] + $headers, $body)->assertNoContent();

        $post([]);
        $post(['HTTP_ORIGIN' => 'https://evil.example']);
        $this->call('POST', '/api/v1/store-tracker/salla/999', [], [], [], ['CONTENT_TYPE' => 'text/plain', 'HTTP_ORIGIN' => 'https://karamalnakhil.com'], $body)->assertNoContent();
        $this->assertSame(0, StoreTouch::query()->count(), 'no origin, another site or another store id writes nothing');

        $post(['HTTP_ORIGIN' => 'https://www.karamalnakhil.com']);
        $post(['HTTP_REFERER' => 'https://karamalnakhil.com/ar/checkout']);
        $this->assertSame(1, StoreTouch::query()->count(), 'the store\'s own domain is accepted, and a retry is one row');
        $this->assertSame((string) $this->store->id, (string) StoreTouch::query()->firstOrFail()->external_account_id);
        $this->postJson('/api/v1/store-tracker/salla/not-a-number', [])->assertStatus(404);
    }

    public function test_a_visit_with_no_ad_evidence_is_not_kept(): void
    {
        $key = StoreTrackerKey::for((string) $this->store->id);
        $this->call('POST', '/api/v1/store-tracker/'.$key, [], [], [], ['CONTENT_TYPE' => 'text/plain'], json_encode(['id' => 'x', 'v' => 'v', 'k' => 'visit', 'u' => 'https://shop.example/']))->assertNoContent();
        $this->assertSame(0, StoreTouch::query()->count());
    }

    public function test_an_exact_campaign_and_ad_make_a_confirmed_order_and_a_missing_ad_makes_it_partial(): void
    {
        $this->order('1', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale', 'utm_content' => 'Video One']);
        $this->order('2', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale', 'utm_content' => 'Something Else']);
        $t = $this->trail();

        $this->assertSame(2, $t['orders']);
        $this->assertSame(1, $t['tiers']['confirmed']['orders']);
        $this->assertSame(1, $t['tiers']['partial']['orders']);
        $meta = $t['platforms'][0];
        $this->assertSame('meta', $meta['platform']);
        $this->assertSame('Riyadh Women', $meta['campaigns'][0]['ad_sets'][0]['name']);
        $this->assertSame('Video One', $meta['campaigns'][0]['ad_sets'][0]['ads'][0]['name']);
    }

    public function test_an_order_with_no_evidence_is_unknown_never_guessed_or_called_direct(): void
    {
        $this->order('1');
        $t = $this->trail();

        $this->assertSame(1, $t['tiers']['unknown']['orders']);
        $this->assertSame([], $t['platforms']);
        $this->assertSame('unknown', $t['recent'][0]['tier']);
        $this->assertNull($t['recent'][0]['platform']);
    }

    public function test_the_script_fills_what_the_order_left_empty_and_the_coverage_counts_joined_orders(): void
    {
        $this->order('1');
        $this->order('2');
        $this->touch('visit', 'v1', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale', 'utm_content' => 'Video One']);
        $this->touch('order', 'o1', ['order_external_id' => '1']);
        $t = $this->trail();

        $this->assertSame(1, $t['tiers']['confirmed']['orders']);
        $this->assertSame(1, $t['tiers']['unknown']['orders']);
        $this->assertSame(['tracked' => 1, 'total' => 2, 'rate' => 0.5], $t['coverage']);
        $confirmed = array_values(array_filter($t['recent'], static fn (array $r): bool => $r['tier'] === 'confirmed'));
        $this->assertSame(['tracker'], $confirmed[0]['layers']);
    }

    /** STORE-JOURNEY-001 — an order the thank-you page never announced is joined by the store customer who signed in on that visitor. */
    public function test_an_order_is_joined_by_the_store_customer_the_visitor_signed_in_as(): void
    {
        $customer = CommerceCustomer::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->store->id,
            'provider' => 'salla', 'external_id' => 'cust-7',
        ]);
        $this->order('1', ['commerce_customer_id' => $customer->id]);
        $this->touch('visit', 'v1', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale', 'utm_content' => 'Video One']);
        $this->touch('identify', 'i1', ['customer_external_id' => 'cust-7', 'occurred_at' => '2026-12-10 11:00:00']);
        $this->touch('identify', 'i2', ['visitor_id' => 'v-late', 'customer_external_id' => 'cust-7', 'occurred_at' => '2026-12-11 11:00:00']);
        $t = $this->trail();

        $this->assertSame(1, $t['tiers']['confirmed']['orders']);
        $this->assertSame(['tracked' => 1, 'total' => 1, 'rate' => 1.0], $t['coverage']);
    }

    public function test_the_script_records_a_sign_in_only_with_a_customer_and_keeps_the_cart_id(): void
    {
        $key = StoreTrackerKey::for((string) $this->store->id);
        $payload = [
            ['id' => 'i1', 'v' => 'visitor-9', 'k' => 'identify'],
            ['id' => 'i2', 'v' => 'visitor-9', 'k' => 'identify', 'c' => '4242'],
            ['id' => 'c1', 'v' => 'visitor-9', 'k' => 'cart', 'c' => '4242', 'ca' => '77'],
            ['id' => 'k1', 'v' => 'visitor-9', 'k' => 'checkout'],
        ];
        $this->call('POST', '/api/v1/store-tracker/'.$key, [], [], [], ['CONTENT_TYPE' => 'text/plain'], json_encode($payload))->assertNoContent();

        $this->assertSame(['cart', 'checkout', 'identify'], StoreTouch::query()->orderBy('kind')->pluck('kind')->all());
        $cart = StoreTouch::query()->where('kind', 'cart')->firstOrFail();
        $this->assertSame('4242', $cart->customer_external_id);
        $this->assertSame('77', $cart->cart_external_id);
    }

    /** TRACKER-ORDER-LEDGER-001 — the order event keeps what the storefront announced at the purchase; nonsense is dropped. */
    public function test_the_order_event_keeps_the_announced_value_currency_coupon_and_items(): void
    {
        $key = StoreTrackerKey::for((string) $this->store->id);
        $payload = [
            ['id' => 'o-1', 'v' => 'v1', 'k' => 'order', 'o' => '1001', 'val' => 1250.5, 'cur' => 'sar', 'cp' => 'ABU10', 'n' => 3],
            ['id' => 'o-2', 'v' => 'v2', 'k' => 'order', 'o' => '1002', 'val' => -5, 'cur' => 'riyal', 'n' => 0],
            ['id' => 'c-1', 'v' => 'v3', 'k' => 'cart', 'val' => 99, 'cur' => 'SAR'],
        ];
        $this->call('POST', '/api/v1/store-tracker/'.$key, [], [], [], ['CONTENT_TYPE' => 'text/plain'], json_encode($payload))->assertNoContent();

        $one = StoreTouch::query()->where('order_external_id', '1001')->firstOrFail();
        $this->assertSame('1250.50', (string) $one->order_value);
        $this->assertSame('SAR', $one->order_currency);
        $this->assertSame('ABU10', $one->coupon);
        $this->assertSame(3, $one->item_count);

        $two = StoreTouch::query()->where('order_external_id', '1002')->firstOrFail();
        $this->assertNull($two->order_value);
        $this->assertNull($two->order_currency);
        $this->assertNull($two->item_count);

        $this->assertNull(StoreTouch::query()->where('kind', 'cart')->firstOrFail()->order_value, 'only an order carries a purchase');
    }

    /** STORE-JOURNEY-001 — visitors, carts, checkouts and orders by the ad source the script saw; steps with no ad visit stay apart. */
    public function test_the_journey_counts_each_shopper_once_per_step_by_their_last_ad_visit(): void
    {
        $this->touch('visit', 'v1', ['utm_source' => 'snapchat', 'occurred_at' => '2026-12-09 12:00:00']);
        $this->touch('cart', 'c1', ['occurred_at' => '2026-12-09 12:05:00']);
        $this->touch('cart', 'c2', ['occurred_at' => '2026-12-09 12:06:00']);
        $this->touch('order', 'o1', ['order_external_id' => '1', 'occurred_at' => '2026-12-09 12:20:00']);
        $this->touch('cart', 'c3', ['visitor_id' => 'v-plain', 'occurred_at' => '2026-12-09 13:00:00']);

        $j = app(StoreJourney::class)->build($this->tenant->id, $this->project->id, Carbon::parse('2026-12-01'), Carbon::parse('2026-12-31 23:59:59'));

        $this->assertSame('ready', $j['state']);
        $this->assertFalse($j['steps_seen']['checkout']);
        $snap = collect($j['rows'])->firstWhere('platform', 'snapchat');
        $this->assertSame([1, 1, 0, 1], [$snap['visitors'], $snap['carts'], $snap['checkouts'], $snap['orders']], 'a refreshed cart is one shopper');
        $none = collect($j['rows'])->firstWhere('platform', null);
        $this->assertSame(1, $none['carts'], 'a shopper with no ad visit is never given to a platform');
    }

    public function test_the_order_rows_own_evidence_is_never_overwritten_by_the_script(): void
    {
        $this->order('3', ['utm_source' => 'meta', 'utm_campaign' => 'Other Name']);
        $this->touch('visit', 'v3', ['visitor_id' => 'v-3', 'utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale']);
        $this->touch('order', 'o3', ['visitor_id' => 'v-3', 'order_external_id' => '3']);
        $t = $this->trail();

        $this->assertSame(0, $t['tiers']['confirmed']['orders']);
        $this->assertSame(1, $t['tiers']['partial']['orders'], 'the platform is named by the order itself; its campaign is not matched');
        $this->assertNull($t['recent'][0]['campaign']);
    }

    public function test_an_order_is_joined_by_the_stores_number_as_well_as_its_internal_id(): void
    {
        $this->order('internal-9', ['reference' => '10234']);
        $this->touch('visit', 'v1', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale', 'utm_content' => 'Video One']);
        $this->touch('order', 'o1', ['order_external_id' => '10234']);

        $this->assertSame(1, $this->trail()['tiers']['confirmed']['orders']);
    }

    public function test_a_visit_after_the_order_or_older_than_thirty_days_is_not_evidence(): void
    {
        $this->order('1');
        $this->touch('visit', 'late', ['utm_source' => 'meta', 'occurred_at' => '2026-12-20 12:00:00']);
        $this->touch('order', 'o1', ['order_external_id' => '1']);
        $this->assertSame(1, $this->trail()['tiers']['unknown']['orders']);
    }

    public function test_two_platforms_evidence_on_one_order_is_contested_and_given_to_neither(): void
    {
        $this->order('1', ['click_id' => 'G1', 'click_id_provider' => 'google']);
        $this->touch('visit', 'v1', ['click_id' => 'FB1', 'click_id_provider' => 'meta']);
        $this->touch('order', 'o1', ['order_external_id' => '1']);
        $t = $this->trail();

        $this->assertSame(1, $t['tiers']['contested']['orders']);
        $this->assertSame([], $t['platforms']);
    }

    public function test_the_reasons_for_a_difference_never_add_up_to_more_than_it_and_the_rest_is_named_unexplained(): void
    {
        $this->order('1', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale', 'utm_content' => 'Video One']);
        $this->order('2', ['click_id' => 'G1', 'click_id_provider' => 'google']);
        $this->touch('visit', 'v2', ['click_id' => 'FB1', 'click_id_provider' => 'meta']);
        $this->touch('order', 'o2', ['order_external_id' => '2']);
        $this->order('3');
        $three = ['rows' => [['platform' => 'meta', 'platform_reported' => ['orders' => 6.0, 'revenue' => 600.0, 'currency' => 'SAR']]]];
        $d = $this->trail($three)['differences'][0];

        $this->assertSame('meta', $d['platform']);
        $this->assertEquals(5.0, $d['gap']);
        $sum = array_sum(array_column($d['reasons'], 'orders')) + $d['unexplained'];
        $this->assertEqualsWithDelta($d['gap'], $sum, 0.01);
        $this->assertSame('overlap', $d['reasons'][0]['key']);
        $this->assertSame('measured', $d['reasons'][0]['kind']);
    }

    /** STORE-READ-COMPLETE-001 — the store's own count for the days read against the orders stored for them; nothing before a count exists. */
    public function test_the_trail_compares_what_the_store_reported_with_what_was_stored_for_the_days_read(): void
    {
        $this->order('1');
        $this->order('2');
        $this->order('3', ['placed_at' => '2026-12-11 12:00:00', 'placed_on' => '2026-12-11', 'status' => 'cancelled', 'cancelled_at' => '2026-12-11 13:00:00']);
        $this->assertNull($this->trail()['read'], 'no count yet: nothing is claimed whole or partial');

        DB::table('commerce_store_day_counts')->insert([
            ['tenant_id' => $this->tenant->id, 'external_account_id' => $this->store->id, 'day' => '2026-12-10', 'reported' => 5, 'read_at' => now()],
            ['tenant_id' => $this->tenant->id, 'external_account_id' => $this->store->id, 'day' => '2026-12-11', 'reported' => 1, 'read_at' => now()],
            ['tenant_id' => $this->tenant->id, 'external_account_id' => $this->store->id, 'day' => '2026-11-30', 'reported' => 9, 'read_at' => now()],
        ]);
        $read = $this->trail()['read'];

        // 10 Dec: the store says 5, 2 are stored; 11 Dec: 1 said, 1 stored (cancelled orders count as the listing counts them).
        $this->assertSame(6, $read['reported']);
        $this->assertSame(3, $read['stored']);
        $this->assertSame(2, $read['days']);
        $this->assertSame(31, $read['span']);
        $this->assertSame(['2026-12-10'], $read['missing_days']);
    }

    /**
     * STORE-TRAIL-STORE-DAYS-001 — the trail reads the merchant's days, as the store's own figures do: an order placed in the first
     * hours of the window's first day (still the day before in UTC) is in, one placed after the last day ends in Riyadh is out.
     */
    public function test_the_trail_reads_the_merchants_days_not_utc_days(): void
    {
        $this->order('early', ['placed_at' => '2026-11-30 22:30:00', 'placed_on' => '2026-12-01']); // 01:30 on 1 Dec in Riyadh
        $this->order('late', ['placed_at' => '2026-12-31 20:30:00', 'placed_on' => '2026-12-31']);  // 23:30 on 31 Dec in Riyadh
        $this->order('after', ['placed_at' => '2026-12-31 22:00:00', 'placed_on' => '2027-01-01']); // 01:00 on 1 Jan in Riyadh

        $trail = app(StoreOrderTrail::class)->build($this->tenant->id, $this->project->id, Carbon::parse('2026-12-01'), Carbon::parse('2026-12-31'), threeSources: ['rows' => []]);

        $this->assertSame(2, $trail['orders']);
        $this->assertSame(['from' => '2026-12-01', 'to' => '2026-12-31'], $trail['period']);
    }

    /** STORE-ATTRIBUTION-WHY-001 — each platform that claims orders carries the window it counts under; a platform with no claim carries none. */
    public function test_each_claiming_platform_carries_the_window_it_counts_under(): void
    {
        $this->order('1', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale']);
        $three = ['rows' => [
            ['platform' => 'meta', 'platform_reported' => ['orders' => 6.0, 'revenue' => null, 'currency' => 'SAR']],
            ['platform' => 'google', 'platform_reported' => ['orders' => 3.0, 'revenue' => null, 'currency' => 'SAR']],
            ['platform' => 'tiktok', 'platform_reported' => ['orders' => 2.0, 'revenue' => null, 'currency' => 'SAR']],
            ['platform' => 'snapchat', 'platform_reported' => null],
        ]];
        $w = collect($this->trail($three)['windows'])->keyBy('provider');

        $this->assertSame(['meta', 'google', 'tiktok'], $w->keys()->all());
        $this->assertSame('7d_click_1d_view', $w['meta']['window']);
        $this->assertSame('conversion_action', $w['google']['window']);
        $this->assertSame('platform_setting', $w['tiktok']['window']);
        $this->assertSame([], $this->trail()['windows']);
    }

    public function test_a_cancelled_order_is_not_counted_and_another_projects_orders_never_enter(): void
    {
        $this->order('1', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale', 'cancelled_at' => '2026-12-11 10:00:00']);
        $other = Project::create(['client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Q', 'status' => 'active']);
        CommerceOrder::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $other->id, 'external_account_id' => $this->store->id, 'provider' => 'salla',
            'external_id' => 'x', 'status' => 'completed', 'placed_at' => '2026-12-10 12:00:00', 'currency' => 'SAR', 'total' => 999, 'attribution_method' => 'none',
        ]);

        $this->assertSame(0, $this->trail()['orders']);
    }

    public function test_a_report_carries_no_order_reference_and_hiding_revenue_removes_every_amount(): void
    {
        $this->order('1', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale', 'utm_content' => 'Video One']);
        $t = $this->trail();
        $this->assertArrayNotHasKey('reference', $t['recent'][0]);

        $bare = StoreIntelligenceSections::trailWithoutMoney($t);
        $this->assertNull($bare['currency']);
        $this->assertNull($bare['tiers']['confirmed']['revenue']);
        $this->assertNull($bare['platforms'][0]['revenue']);
        $this->assertNull($bare['platforms'][0]['campaigns'][0]['ad_sets'][0]['ads'][0]['revenue']);
        $this->assertNull($bare['recent'][0]['revenue']);
    }

    /** STORE-SOURCE-CLIENT-001 — a report's order-source board carries no order row and no campaign, ad group or ad name. */
    public function test_a_report_trail_carries_the_totals_and_no_campaign_ad_group_ad_or_order(): void
    {
        $this->order('1', ['utm_source' => 'meta', 'utm_campaign' => 'Ramadan Sale', 'utm_content' => 'Video One']);
        $client = StoreIntelligenceSections::trailForClient($this->trail());

        $this->assertArrayNotHasKey('recent', $client);
        $this->assertArrayNotHasKey('campaigns', $client['platforms'][0]);
        $this->assertSame(1, $client['platforms'][0]['orders'], 'the platform\'s real orders stay');
        $json = (string) json_encode($client);
        $this->assertStringNotContainsString('Ramadan Sale', $json);
        $this->assertStringNotContainsString('Video One', $json);
    }

    /** SALLA-SOURCE-BACKLOG-001 — the trail says how many of the window's Salla orders had their source read. */
    public function test_the_trail_states_how_many_salla_orders_had_their_source_read(): void
    {
        $this->order('1', ['source_read_at' => '2026-12-10 12:00:00']);
        $this->order('2');

        $this->assertSame(['read' => 1, 'total' => 2, 'rate' => 0.5], $this->trail()['sources_read']);
    }

    /** STORE-SOURCE-BOARD-001 — an order with no ad platform names its source: coupons are one source, a merchant's UTM keeps its word. */
    public function test_orders_without_an_ad_platform_name_their_other_source(): void
    {
        $this->order('1', ['coupon_code' => 'K17']);
        $this->order('2', ['coupon_code' => 'BACK10']);
        $this->order('3', ['utm_source' => 'newsletter']);
        $this->order('4');

        $others = $this->trail()['others'];

        $this->assertSame(['coupon', 'utm:newsletter'], array_column($others, 'key'));
        $this->assertSame([2, 1], array_column($others, 'orders'));
        $this->assertSame(4, $this->trail()['tiers']['unknown']['orders'], 'the other sources stay inside the unknown tier; the board splits them');
    }

    /**
     * STORE-PAYMENT-NOT-SOURCE-001 (Owner 2026-12-23 11:27, «تكامل تسويقي غير دقيق ولا حتى طرق الدفع تمارا وتابي») — a payment step is
     * no source of the order: Tamara or Tabby never stand as integrated marketing; the order keeps its coupon or reads indirect. A UTM
     * source that only says «referral» names its partner by the medium.
     */
    public function test_a_payment_step_is_never_an_other_source_and_a_referral_names_its_partner(): void
    {
        $this->order('1', ['utm_source' => 'tamara', 'utm_medium' => 'referral']);
        $this->order('2', ['utm_source' => 'tabby']);
        $this->order('3', ['utm_source' => 'tamara', 'coupon_code' => 'K17']);
        $this->order('4', ['referrer_url' => 'https://checkout.tamara.co/x', 'landing_url' => 'https://store.example/thanks']);
        $this->order('5', ['utm_source' => 'referral', 'utm_medium' => 'bousla']);

        $others = array_column($this->trail()['others'], null, 'key');
        ksort($others);

        $this->assertSame(['coupon', 'utm:referral:bousla'], array_keys($others));
        $this->assertSame(1, $others['coupon']['orders']);
        $this->assertSame('bousla', $others['utm:referral:bousla']['label']);
        $this->assertSame('referral', $others['utm:referral:bousla']['kind']);

        $this->assertSame(5, $this->trail()['tiers']['unknown']['orders'], 'the three paid-by orders read as having no source; they stay in the unknown tier');
    }

    /** @param list<array{0: string, 1: float, 2: float}> $lines name, quantity, line total */
    private function lines(CommerceOrder $order, array $lines): void
    {
        foreach ($lines as $i => [$name, $qty, $total]) {
            CommerceOrderItem::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'commerce_order_id' => $order->id, 'external_id' => $order->external_id.'-'.$i,
                'name' => $name, 'quantity' => $qty, 'total' => $total,
            ]);
        }
    }

    /**
     * STORE-ADS-PRODUCTS-001 (Owner 2026-12-23 11:28, «وش المنتجات آلي تم طلبها من الاعلانات المنصات … مطابق لرقم اكيد 100%») — the
     * products bought by the orders the store ties to an ad platform, and only those: each order counted once per product, by platform,
     * the quantity and the line totals as the store sent them. An order from no platform, or cancelled, adds nothing.
     */
    public function test_the_products_of_the_orders_from_ads_are_counted_exactly_by_platform(): void
    {
        $this->lines($this->order('1', ['utm_source' => 'snapchat']), [['معمول', 2, 50], ['تمر', 1, 30], ['معمول', 1, 25]]);
        $this->lines($this->order('2', ['utm_source' => 'snapchat']), [['معمول', 1, 25]]);
        $this->lines($this->order('3', ['utm_source' => 'google']), [['تمر', 3, 90]]);
        $this->order('4', ['utm_source' => 'google']);
        $this->lines($this->order('5', ['coupon_code' => 'K17']), [['معمول', 5, 125]]);
        $this->lines($this->order('6', ['utm_source' => 'snapchat', 'cancelled_at' => '2026-12-11 00:00:00']), [['معمول', 9, 225]]);

        $p = $this->trail()['products'];

        $this->assertSame(4, $p['orders'], 'the live orders the store ties to a platform: two Snapchat, two Google');
        $this->assertSame(3, $p['with_items']);
        $this->assertSame(2, $p['count']);
        $byName = array_column($p['items'], null, 'name');
        $this->assertSame(2, $byName['معمول']['orders']);
        $this->assertSame(4.0, $byName['معمول']['quantity']);
        $this->assertSame(100.0, $byName['معمول']['revenue']);
        $this->assertSame(['snapchat' => 2], $byName['معمول']['by']);
        $this->assertSame(2, $byName['تمر']['orders']);
        $this->assertSame(120.0, $byName['تمر']['revenue']);
        $this->assertSame(['snapchat' => 1, 'google' => 1], $byName['تمر']['by']);
        $this->assertSame(['تمر'], array_column($p['platforms']['google'], 'name'));
    }

    /** STORE-PLATFORM-DETAILS-001 — each platform's orders by the merchant's day, and how its link was known. */
    public function test_each_platform_carries_its_orders_by_day_and_how_they_were_known(): void
    {
        $this->order('1', ['utm_source' => 'snapchat', 'placed_on' => '2026-12-10']);
        $this->order('2', ['utm_source' => 'snapchat', 'placed_at' => '2026-12-12 12:00:00', 'placed_on' => '2026-12-12']);
        $this->order('3', ['utm_source' => 'snapchat', 'placed_at' => '2026-12-12 13:00:00', 'placed_on' => '2026-12-12']);

        $snap = collect($this->trail()['platforms'])->firstWhere('platform', 'snapchat');

        $this->assertSame([['2026-12-10', 1], ['2026-12-12', 2]], $snap['days']);
        $this->assertSame(['store' => 3, 'tracker' => 0, 'both' => 0], $snap['known']);
    }

    /**
     * STORE-PLATFORM-PROFILE-001 — who each platform's orders were, inside the window: a customer the store knew before the window
     * is returning, one it first met inside it is new (the store's own rule); a coupon, the payment and the city, counted.
     */
    public function test_each_platform_profiles_its_customers_inside_the_window(): void
    {
        $known = CommerceCustomer::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->store->id, 'provider' => 'salla',
            'external_id' => 'cu-known', 'city' => 'الرياض', 'first_seen_at' => '2026-10-01 10:00:00',
        ]);
        $fresh = CommerceCustomer::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->store->id, 'provider' => 'salla',
            'external_id' => 'cu-new', 'city' => 'جدة', 'first_seen_at' => '2026-12-05 10:00:00',
        ]);
        // The known customer's earlier order sits before the window and is not one of the window's orders.
        $this->order('0', ['commerce_customer_id' => $known->id, 'placed_at' => '2026-11-02 12:00:00', 'placed_on' => '2026-11-02']);
        $this->order('1', ['utm_source' => 'snapchat', 'commerce_customer_id' => $known->id, 'payment_status' => 'mada']);
        $this->order('2', ['utm_source' => 'snapchat', 'commerce_customer_id' => $fresh->id, 'payment_status' => 'tabby_installment', 'coupon_code' => 'ABU10']);
        $this->order('3', ['utm_source' => 'snapchat', 'commerce_customer_id' => $fresh->id, 'payment_status' => 'mada']);
        $this->order('4', ['utm_source' => 'snapchat']);
        $this->order('5', ['utm_source' => 'snapchat', 'commerce_customer_id' => $fresh->id, 'cancelled_at' => '2026-12-11 10:00:00']);

        $snap = collect($this->trail()['platforms'])->firstWhere('platform', 'snapchat');
        $p = $snap['profile'];

        $this->assertSame(4, $p['orders'], 'the cancelled order is not one of the platform\'s orders');
        $this->assertSame(3, $p['with_customer']);
        $this->assertSame(1, $p['new'], 'the customer first met in the window is new, counted once');
        $this->assertSame(1, $p['returning'], 'the customer the store knew before the window is returning');
        $this->assertSame(1, $p['coupon']);
        $this->assertSame([['key' => 'mada', 'orders' => 2], ['key' => 'tabby_installment', 'orders' => 1]], $p['payments']);
        $this->assertSame([['key' => 'جدة', 'orders' => 2], ['key' => 'الرياض', 'orders' => 1]], $p['cities']);
        $this->assertStringNotContainsString('ABU10', (string) json_encode($p, JSON_UNESCAPED_UNICODE), 'a coupon is counted, never named');
    }

    /** STORE-SOURCE-BOARD-001 — the equal window before, compact, beside the window. */
    public function test_the_previous_window_is_read_compactly(): void
    {
        $this->order('1', ['placed_at' => '2026-11-20 12:00:00', 'placed_on' => '2026-11-20', 'coupon_code' => 'K17']);
        $this->order('2', ['placed_at' => '2026-11-21 12:00:00', 'placed_on' => '2026-11-21']);
        $this->order('3');

        $t = app(StoreOrderTrail::class)->build($this->tenant->id, $this->project->id, Carbon::parse('2026-12-01 00:00:00'), Carbon::parse('2026-12-31 23:59:59'), threeSources: ['rows' => []], withPrevious: true);

        $this->assertSame(1, $t['orders']);
        $this->assertSame(2, $t['previous']['orders']);
        $this->assertSame(1, $t['previous']['others']);
        $this->assertSame(1, $t['previous']['unknown']);
        $this->assertSame('2026-10-31', $t['previous']['period']['from']);
    }
}
