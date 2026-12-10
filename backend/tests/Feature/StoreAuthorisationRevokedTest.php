<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\Services\StoreSyncer;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationWebhookEvent;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * STORE-AUTH-REVOKED-001 / ZID-APP-EVENTS-001 — a store the platform stopped accepting is said as such, and asks for one step.
 *
 * ## What Production showed (2026-12-09, a Zid test store)
 *
 * From 2026-12-03 18:20 Riyadh Zid answered every sweep with `HTTP 401 … "description":"Unauthenticated"`: the store's token
 * had been withdrawn (the app removed from the store after a test). For six days the integrations page read «زد · 2 · متصل»
 * in green, the store card printed Zid's raw English body, «زامن» was refused the same way, and the sweep asked again every
 * hour. Nothing heard Zid's own uninstall event either: the webhook knew only order events.
 *
 * ## What is pinned
 *
 * A 401 on the store's identity read is met with ONE refresh; a token refused again — or a refresh refused — marks the
 * connection `error` (the one state every surface reads as «يحتاج إعادة الربط»), and nothing more is asked of the platform
 * until a new consent. Any other failure leaves the connection as it was. Zid's `app.market.application.uninstall` marks the
 * connection whose token it was, and only that one.
 */
final class StoreAuthorisationRevokedTest extends TestCase
{
    use RefreshDatabase;

    private const ZID_401 = ['status' => 'error', 'message' => ['type' => 'error', 'code' => null, 'name' => null, 'description' => 'Unauthenticated']];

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
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $workspace->id, 'name' => 'P', 'status' => 'active',
        ]);

        foreach (['salla', 'zid'] as $platform) {
            foreach (PlatformCredentials::for($platform)->requires() as $key) {
                config()->set("commerce_platforms.platforms.{$platform}.{$key}", "test-{$key}");
            }
        }
    }

    // ── A 401 on the store's identity read ──────────────────────────────────────────────────────

    /** The defect: a withdrawn Zid token left the connection «متصل» and every sweep asked again. */
    public function test_a_zid_token_the_platform_withdrew_marks_the_connection_for_reconnecting(): void
    {
        $store = $this->store('zid', '130216', refreshToken: null);

        Http::fake([
            'api.zid.sa/*/managers/account/profile' => Http::response(self::ZID_401, 401),
            'api.zid.sa/*' => Http::response(['orders' => [], 'results' => []]),
        ]);

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-12-01'), Carbon::parse('2026-12-09'));
        $connection = $this->connectionOf($store);

        $this->assertSame('failed', $run->status);
        $this->assertStringContainsString('no longer accepts', (string) $run->error);
        $this->assertSame('error', $connection->status, 'STORE-AUTH-REVOKED-001: a 401 on the identity read left the connection «متصل».');
        $this->assertStringContainsString('HTTP 401', (string) $connection->last_error);
        Http::assertNotSent(fn (Request $r): bool => str_contains($r->url(), '/orders'));
        $this->assertSame(0, CommerceOrder::withoutGlobalScopes()->count());
    }

    public function test_salla_is_treated_the_same(): void
    {
        $store = $this->store('salla', 'store_a', refreshToken: null);

        Http::fake([
            'api.salla.dev/*/store/info' => Http::response(['status' => 401, 'success' => false, 'error' => ['code' => 'Unauthorized', 'message' => 'The access token is invalid']], 401),
            'api.salla.dev/*' => Http::response(['data' => [], 'pagination' => ['currentPage' => 1, 'totalPages' => 1]]),
        ]);

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-12-01'), Carbon::parse('2026-12-09'));

        $this->assertSame('failed', $run->status);
        $this->assertSame('error', $this->connectionOf($store)->status);
    }

    /** One refresh is the cheap fix, tried before anybody is asked to reconnect: a token the platform re-issues carries on. */
    public function test_a_401_is_met_with_one_refresh_and_a_new_token_that_works_carries_on(): void
    {
        $store = $this->store('zid', '130216', refreshToken: 'RT');

        Http::fake([
            'oauth.zid.sa/oauth/token' => Http::response(['access_token' => 'AT-2', 'authorization' => 'MANAGER-2', 'refresh_token' => 'RT-2', 'expires_in' => 31536000]),
            'api.zid.sa/*/managers/account/profile' => Http::sequence()
                ->push(self::ZID_401, 401)
                ->push(['user' => ['store' => ['id' => 130216, 'title' => 'Test']]]),
            'api.zid.sa/*' => Http::response(['orders' => [], 'results' => [], 'products' => []]),
        ]);

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-12-01'), Carbon::parse('2026-12-09'));
        $connection = $this->connectionOf($store);

        $this->assertNotSame('failed', $run->status, (string) $run->error);
        $this->assertSame('connected', $connection->status);
        $this->assertSame('AT-2', app(TokenVault::class)->stored($connection)->accessToken);
        $this->assertCount(1, Http::recorded(fn (Request $r): bool => str_contains($r->url(), 'oauth.zid.sa/oauth/token')));
    }

    public function test_a_refused_refresh_marks_the_connection_for_reconnecting(): void
    {
        $store = $this->store('zid', '130216', refreshToken: 'RT');

        Http::fake([
            'oauth.zid.sa/oauth/token' => Http::response(['error' => 'invalid_grant', 'error_description' => 'The refresh token is invalid.'], 400),
            'api.zid.sa/*/managers/account/profile' => Http::response(self::ZID_401, 401),
            'api.zid.sa/*' => Http::response(['orders' => []]),
        ]);

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-12-01'), Carbon::parse('2026-12-09'));

        $this->assertSame('failed', $run->status);
        $this->assertStringContainsString('no longer accepts', (string) $run->error);
        $this->assertSame('error', $this->connectionOf($store)->status);
        Http::assertNotSent(fn (Request $r): bool => str_contains($r->url(), '/orders'));
    }

    public function test_a_token_refused_again_after_its_refresh_marks_the_connection(): void
    {
        $store = $this->store('zid', '130216', refreshToken: 'RT');

        Http::fake([
            'oauth.zid.sa/oauth/token' => Http::response(['access_token' => 'AT-2', 'authorization' => 'MANAGER-2', 'refresh_token' => 'RT-2', 'expires_in' => 31536000]),
            'api.zid.sa/*/managers/account/profile' => Http::response(self::ZID_401, 401),
        ]);

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-12-01'), Carbon::parse('2026-12-09'));

        $this->assertSame('failed', $run->status);
        $this->assertSame('error', $this->connectionOf($store)->status);
        $this->assertCount(2, Http::recorded(fn (Request $r): bool => str_contains($r->url(), 'managers/account/profile')), 'asked once, refreshed, asked once more — never in a loop');
    }

    /** Waiting fixes a platform's bad minute; it is not a withdrawn authorisation, and the connection stays as it was. */
    public function test_any_other_failure_leaves_the_connection_connected(): void
    {
        $store = $this->store('zid', '130216', refreshToken: 'RT');

        Http::fake(['api.zid.sa/*' => Http::response(['message' => 'Service unavailable'], 503)]);

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-12-01'), Carbon::parse('2026-12-09'));

        $this->assertSame('failed', $run->status);
        $this->assertStringContainsString('could not identify itself', (string) $run->error);
        $this->assertSame('connected', $this->connectionOf($store)->status);
        Http::assertNotSent(fn (Request $r): bool => str_contains($r->url(), 'oauth/token'));
    }

    /** A connection the platform already refused is not offered to it again — by the sweep, a webhook or «زامن». */
    public function test_a_connection_already_refused_calls_out_to_nobody(): void
    {
        $store = $this->store('zid', '130216', refreshToken: 'RT');
        app(TokenVault::class)->markError($this->connectionOf($store), 'Zid could not return store profile: HTTP 401: {"description":"Unauthenticated"}');
        Http::fake();

        $run = app(StoreSyncer::class)->sync($store, Carbon::parse('2026-12-01'), Carbon::parse('2026-12-09'));

        $this->assertSame('failed', $run->status);
        $this->assertStringContainsString('Reconnect the store', (string) $run->error);
        Http::assertNothingSent();
    }

    /** A new consent is what the connection was waiting for. */
    public function test_reconnecting_brings_the_connection_back(): void
    {
        $store = $this->store('zid', '130216', refreshToken: null);
        app(TokenVault::class)->markError($this->connectionOf($store), 'HTTP 401');

        app(TokenVault::class)->open(
            tenantId: $this->tenant->id,
            provider: 'zid',
            tokens: new OAuthTokens('AT-new', 'RT-new', Carbon::now()->addYear(), raw: ['authorization' => 'MANAGER-new']),
            connectionName: 'zid',
        );

        $connection = $this->connectionOf($store);
        $this->assertSame('connected', $connection->status);
        $this->assertNull($connection->last_error);
    }

    // ── Zid's own uninstall event ──────────────────────────────────────────────────────────────

    public function test_zids_uninstall_event_marks_the_connection_whose_token_it_was(): void
    {
        $this->configureZidWebhook();
        $store = $this->store('zid', '130216', refreshToken: 'RT');

        $this->deliver($this->uninstall(130216), $this->basic())->assertOk();

        $connection = $this->connectionOf($store);
        $this->assertSame('error', $connection->status, 'ZID-APP-EVENTS-001: Zid said the app was removed and the connection stayed «متصل».');
        $this->assertStringContainsString('uninstalled', (string) $connection->last_error);

        $event = IntegrationWebhookEvent::withoutGlobalScopes()->where('provider', 'zid')->firstOrFail();
        $this->assertSame('app.market.application.uninstall', $event->topic);
        $this->assertSame(IntegrationWebhookEvent::PROCESSED, $event->status);
    }

    /** One token per connection: with another live store on it, which store the token reaches is not guessed. */
    public function test_an_uninstall_does_not_guess_when_the_connection_reads_another_store_too(): void
    {
        $this->configureZidWebhook();
        $store = $this->store('zid', '130216', refreshToken: 'RT');
        ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $store->provider_connection_id, 'provider' => 'zid',
            'account_type' => 'store', 'external_id' => '3267194', 'name' => 'Other', 'currency' => 'SAR', 'status' => 'active',
        ]);

        $this->deliver($this->uninstall(130216), $this->basic())->assertOk();

        $this->assertSame('connected', $this->connectionOf($store)->status);
    }

    public function test_an_uninstall_with_the_wrong_credentials_changes_nothing(): void
    {
        $this->configureZidWebhook();
        $store = $this->store('zid', '130216', refreshToken: 'RT');

        $this->deliver($this->uninstall(130216), 'Basic '.base64_encode('campaignshub:wrong'))->assertStatus(401);

        $this->assertSame('connected', $this->connectionOf($store)->status);
    }

    /** Another app event is recorded and changes nothing. */
    public function test_another_app_event_changes_nothing(): void
    {
        $this->configureZidWebhook();
        $store = $this->store('zid', '130216', refreshToken: 'RT');

        $this->deliver(['event_name' => 'app.market.application.rated', 'store_id' => 130216, 'app_id' => 1], $this->basic())->assertOk();

        $this->assertSame('connected', $this->connectionOf($store)->status);
    }

    // ── fixture ────────────────────────────────────────────────────────────────────────────────────

    private function store(string $provider, string $externalId, ?string $refreshToken): ExternalAccount
    {
        $connection = app(TokenVault::class)->open(
            tenantId: $this->tenant->id,
            provider: $provider,
            tokens: new OAuthTokens('AT', $refreshToken, Carbon::now()->addYears(3), raw: ['authorization' => 'MANAGER']),
            connectionName: $provider,
        );

        $store = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->getKey(), 'provider' => $provider,
            'account_type' => 'store', 'external_id' => $externalId, 'name' => 'Test', 'currency' => 'SAR', 'status' => 'active',
        ]);

        ProjectIntegrationBinding::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->project->client_workspace_id,
            'project_id' => $this->project->id, 'external_account_id' => $store->getKey(),
            'provider' => $provider, 'purpose' => 'ecommerce', 'is_active' => true,
        ]);

        return $store;
    }

    private function connectionOf(ExternalAccount $store): ProviderConnection
    {
        return ProviderConnection::withoutGlobalScopes()->findOrFail($store->provider_connection_id);
    }

    private function configureZidWebhook(): void
    {
        config()->set('commerce_platforms.platforms.zid.webhook_username', 'campaignshub');
        config()->set('commerce_platforms.platforms.zid.webhook_password', 'a-real-webhook-password');
    }

    private function basic(): string
    {
        return 'Basic '.base64_encode('campaignshub:a-real-webhook-password');
    }

    /**
     * The body Zid's «App Events» documentation gives for the event.
     *
     * @return array<string,mixed>
     */
    private function uninstall(int $storeId): array
    {
        return [
            'app_id' => 1292, 'store_id' => $storeId, 'store_uuid' => 'd78468cd-4b44-4fee-a00d-76561f35787c',
            'store_url' => 'https://a0xxorvfi5.zid.store/', 'plan_name' => 'Paid', 'status' => 'uninstall',
            'start_date' => '2026-11-29T11:12:44.000000Z', 'end_date' => '2026-12-29T11:12:44.000000Z', 'amount_paid' => 0,
            'old_plan_name' => null, 'merchant_email' => 'merchant@example.test', 'merchant_phone_no' => '966500000000',
            'event_name' => 'app.market.application.uninstall', 'plan_type' => 'Paid', 'plan_id' => 904,
            'payment_date' => '2026-11-29T11:12:44.000000Z',
        ];
    }

    /** @param array<string,mixed> $body */
    private function deliver(array $body, string $authorization): TestResponse
    {
        $raw = json_encode($body, JSON_THROW_ON_ERROR);

        return $this->call('POST', '/api/v1/webhooks/commerce/zid', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_AUTHORIZATION' => $authorization,
        ], $raw);
    }
}
