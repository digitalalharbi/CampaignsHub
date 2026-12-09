<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationWebhookEvent;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * ZID-SUBSCRIPTION-001 — every `app.market.*` event Zid documents lands on the tenant that owns the store.
 *
 * Zid names the event `event_name` and the store `store_id`; the code read `event`/`topic`, so these deliveries
 * were stored with no topic and no effect. The status is recorded and never cuts access.
 */
final class ZidSubscriptionWebhookTest extends TestCase
{
    use RefreshDatabase;

    private const STORE = '507530';

    private Tenant $tenant;

    protected function setUp(): void
    {
        parent::setUp();
        Queue::fake();
        config()->set('commerce_platforms.platforms.zid.webhook_username', 'u');
        config()->set('commerce_platforms.platforms.zid.webhook_password', 'p');

        $this->tenant = Tenant::create(['name' => 'Z', 'slug' => 'z-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId((string) $this->tenant->id);
        $connection = app(TokenVault::class)->open(
            tenantId: (string) $this->tenant->id,
            provider: 'zid',
            tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDays(30)),
            connectionName: 'zid-'.self::STORE,
        );
        ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider' => 'zid', 'account_type' => 'store',
            'external_id' => self::STORE, 'name' => 'Store', 'provider_connection_id' => $connection->getKey(),
        ]);
        app(TenantContext::class)->forget();
    }

    /** @param array<string,mixed> $extra */
    private function deliver(string $event, array $extra = [], string $store = self::STORE): TestResponse
    {
        $body = json_encode(array_merge([
            'app_id' => 1292, 'store_id' => (int) $store, 'plan_name' => 'Growth', 'plan_type' => 'Paid',
            'end_date' => '2026-12-30T08:05:29.000000Z', 'event_name' => $event,
        ], $extra), JSON_THROW_ON_ERROR);

        return $this->call('POST', '/api/v1/webhooks/commerce/zid', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_AUTHORIZATION' => 'Basic '.base64_encode('u:p'),
        ], $body);
    }

    /** @return array<string,array{0:string,1:string}> */
    public static function events(): array
    {
        return [
            'active' => ['app.market.subscription.active', 'active'],
            'renew' => ['app.market.subscription.renew', 'active'],
            'upgrade' => ['app.market.subscription.upgrade', 'active'],
            'warning' => ['app.market.subscription.warning', 'warning'],
            'suspended' => ['app.market.subscription.suspended', 'suspended'],
            'expired' => ['app.market.subscription.expired', 'expired'],
            'refunded' => ['app.market.subscription.refunded', 'refunded'],
            'uninstall' => ['app.market.application.uninstall', 'uninstalled'],
        ];
    }

    /** @dataProvider events */
    public function test_each_zid_event_is_recorded_on_the_stores_tenant(string $event, string $status): void
    {
        $operationalBefore = $this->tenant->fresh()->isOperational();

        $this->deliver($event, ['n' => $event])->assertOk();

        $tenant = $this->tenant->fresh();
        $this->assertSame($status, $tenant->settings['zid_subscription']['status']);
        $this->assertSame($event, $tenant->settings['zid_subscription']['event']);
        $this->assertSame('Growth', $tenant->settings['zid_subscription']['plan']);
        $this->assertSame($operationalBefore, $tenant->isOperational(), 'a Zid subscription event never changes access by itself');
        $this->assertSame(IntegrationWebhookEvent::PROCESSED, IntegrationWebhookEvent::query()->latest('received_at')->firstOrFail()->status);
        $this->assertSame($event, IntegrationWebhookEvent::query()->latest('received_at')->firstOrFail()->topic);
    }

    public function test_an_event_for_an_unknown_store_changes_nothing(): void
    {
        $this->deliver('app.market.subscription.expired', ['n' => 'x'], '111')->assertOk();

        $this->assertArrayNotHasKey('zid_subscription', (array) $this->tenant->fresh()->settings);
    }
}
