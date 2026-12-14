<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Integrations\Catalogue\ProviderCatalogue;
use App\Domains\Integrations\Configuration\ProviderConfigurationService;
use App\Domains\Integrations\Enums\ProviderSetupState;
use App\Domains\Integrations\Models\ProviderConfiguration;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * PROVCFG-001 — the platform operator's provider configuration.
 *
 * The tests that matter most here are the negative ones. Anybody can assert that a saved secret comes
 * back; the whole point of this layer is that it never does, that a tenant cannot reach it, and that a
 * configuration nobody has tested is never described as ready.
 */
final class PlatformProviderSettingsTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private User $customer;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::create(['name' => 'Platform', 'email' => 'p@platform.test', 'password' => 'secret123']);
        $this->owner->forceFill(['is_platform_admin' => true, 'email_verified_at' => now()])->save();

        $tenant = Tenant::create(['name' => 'Acme', 'slug' => 'acme-'.uniqid()]);
        $this->customer = User::create(['name' => 'Cust', 'email' => 'c@acme.test', 'password' => 'secret123']);
        $this->customer->forceFill(['email_verified_at' => now()])->save();
        $this->grantMembership($this->customer, $tenant);
    }

    // ── the boundary ──────────────────────────────────────────────────────────────────────────

    /** The one test this file exists for: a customer has no path to the system's keys, read or write. */
    public function test_a_tenant_user_cannot_read_or_write_provider_configuration(): void
    {
        $this->actingAs($this->customer, 'sanctum')
            ->getJson('/api/v1/admin/settings/integrations/providers')
            ->assertStatus(403);

        $this->actingAs($this->customer, 'sanctum')
            ->putJson('/api/v1/admin/settings/integrations/providers/meta', ['client_secret' => 'stolen'])
            ->assertStatus(403);

        $this->assertDatabaseCount('provider_configurations', 0);
    }

    public function test_an_unknown_provider_is_a_404_rather_than_an_empty_form(): void
    {
        $this->actingAs($this->owner, 'sanctum')
            ->getJson('/api/v1/admin/settings/integrations/providers/myspace')
            ->assertStatus(404);
    }

    // ── the catalogue ─────────────────────────────────────────────────────────────────────────

    /**
     * Every provider, in the product's order, each carrying its OWN field list.
     *
     * The assertion on Google and Snapchat is the point: a generic model would give every provider
     * `client_id` + `client_secret` and let both fail as "connected, and no data".
     */
    public function test_the_listing_describes_each_provider_with_its_own_requirements(): void
    {
        $response = $this->actingAs($this->owner, 'sanctum')
            ->getJson('/api/v1/admin/settings/integrations/providers')
            ->assertOk();

        $keys = array_column($response->json('data.providers'), 'key');
        $this->assertSame(
            ['snapchat', 'tiktok', 'meta', 'google', 'x', 'linkedin', 'openai_ads', 'salla', 'zid', 'ga4',
                'snapchat_profile', 'instagram_profile', 'instagram_marketplace', 'facebook_page', 'tiktok_account', 'youtube', 'x_profile', 'linkedin_page'],
            $keys,
            'the console lists the advertising providers in the product order, then the stores, then measurement, then social profiles',
        );

        /*
         * GA4-INTEGRATION-001 — it is HERE because this console configures platform credentials and
         * GA4 needs a Google OAuth client like any other, and it is LAST because the order is by
         * spend and a measurement source carries none.
         *
         * Where it must NOT appear is any surface that answers «which advertising platforms are
         * connected». `ProviderKind::Measurement` is what keeps it out of those, and
         * `Ga4IsNotAnAdPlatformTest` holds that line rather than this assertion, which is only
         * about the credential console.
         */
        $ga4 = collect($response->json('data.providers'))->firstWhere('key', 'ga4');
        $this->assertSame('measurement', $ga4['kind'] ?? null, 'GA4 is listed as an advertising platform');

        $google = collect($response->json('data.providers'))->firstWhere('key', 'google');
        /*
         * GADS-TOKEN-SUNSET-001 — still OFFERED, no longer REQUIRED.
         *
         * Google sunset developer tokens on 2026-09-09 and moved the access levels onto the Cloud projects
         * that had been calling with them, so the token gates nothing. The field survives because an
         * install that already holds one needs somewhere to keep it and Google still accepts the header —
         * what changed is that its absence is an ordinary state rather than «awaiting credentials».
         */
        $this->assertContains('developer_token', array_column($google['fields'], 'key'));
        $this->assertFalse(
            collect($google['fields'])->firstWhere('key', 'developer_token')['required'],
            'a credential Google no longer issues still blocks a correctly configured install',
        );

        /*
         * Snapchat asks for the PLATFORM'S app and nothing else — SNAP-ORG-001.
         *
         * This used to assert that `organization_id` was a required system credential, which is the
         * defect rather than the requirement: one organisation id in one system row pointed every
         * tenant's token at the operator's organisation. Organisations and their ad accounts come
         * from `GET /me/organizations?with_ad_accounts=true`, scoped to whoever authorised.
         */
        $snapchat = collect($response->json('data.providers'))->firstWhere('key', 'snapchat');
        $this->assertSame(
            ['client_id', 'client_secret'],
            array_column($snapchat['fields'], 'key'),
            'nothing belonging to a customer may be asked for as a platform credential',
        );

        // X's Ads API is OAuth 1.0a (OAUTH1-X-001): no PKCE, no refresh.
        $x = collect($response->json('data.providers'))->firstWhere('key', 'x');
        $this->assertFalse($x['uses_pkce']);
        $this->assertFalse($x['supports_refresh']);
        $this->assertFalse($google['uses_pkce']);

        // Commerce providers are not advertising platforms and are not described as though they were.
        $salla = collect($response->json('data.providers'))->firstWhere('key', 'salla');
        $this->assertSame('commerce', $salla['kind']);
        $this->assertStringContainsString('/webhooks/commerce/salla', (string) $salla['webhook_url']);
    }

    /** A provider that cannot receive events is not given a webhook URL to register. */
    public function test_a_polling_only_provider_has_no_webhook_url(): void
    {
        $response = $this->actingAs($this->owner, 'sanctum')
            ->getJson('/api/v1/admin/settings/integrations/providers/google')
            ->assertOk();

        $this->assertSame('polling_only', $response->json('data.webhooks'));
        $this->assertNull($response->json('data.webhook_url'));
    }

    // ── secrets go in, and never come out ─────────────────────────────────────────────────────

    public function test_a_saved_secret_is_never_returned_by_any_endpoint(): void
    {
        $this->actingAs($this->owner, 'sanctum')
            ->putJson('/api/v1/admin/settings/integrations/providers/meta', [
                'client_id' => 'app-123456',
                'client_secret' => 'super-secret-value-9876',
            ])
            ->assertOk();

        foreach ([
            '/api/v1/admin/settings/integrations/providers',
            '/api/v1/admin/settings/integrations/providers/meta',
        ] as $url) {
            $body = $this->actingAs($this->owner, 'sanctum')->getJson($url)->assertOk()->getContent();

            $this->assertStringNotContainsString('super-secret-value-9876', $body);
            $this->assertStringNotContainsString('app-123456', $body);
            // Four characters is enough to recognise a key and not enough to be one.
            $this->assertStringContainsString('9876', $body);
        }
    }

    public function test_the_stored_column_is_ciphertext_at_rest(): void
    {
        $this->actingAs($this->owner, 'sanctum')
            ->putJson('/api/v1/admin/settings/integrations/providers/meta', [
                'client_id' => 'app-1', 'client_secret' => 'plaintext-would-be-here',
            ])->assertOk();

        $raw = (string) \DB::table('provider_configurations')->where('provider', 'meta')->value('credentials');

        $this->assertNotSame('', $raw);
        $this->assertStringNotContainsString('plaintext-would-be-here', $raw);
    }

    /** The audit trail records WHICH field changed, never what it changed to. */
    public function test_a_write_is_audited_by_field_name_and_never_by_value(): void
    {
        $this->actingAs($this->owner, 'sanctum')
            ->putJson('/api/v1/admin/settings/integrations/providers/tiktok', [
                'client_id' => 'app-id-1', 'client_secret' => 'a-secret-nobody-should-log',
            ])->assertOk();

        $entry = \DB::table('audit_logs')->where('action', 'platform.integration.provider.updated')->first();

        $this->assertNotNull($entry);
        $this->assertStringNotContainsString('a-secret-nobody-should-log', (string) $entry->after);
        $this->assertStringContainsString('client_secret', (string) $entry->after);
    }

    // ── partial writes ────────────────────────────────────────────────────────────────────────

    /**
     * An empty field means "leave it alone", not "set it to empty".
     *
     * This is what lets an operator change the environment without re-typing a secret they cannot
     * read back — and without it, every such edit would silently blank the credentials.
     */
    public function test_an_omitted_or_empty_field_leaves_the_stored_value_untouched(): void
    {
        $settings = app(ProviderConfigurationService::class);

        $this->actingAs($this->owner, 'sanctum')
            ->putJson('/api/v1/admin/settings/integrations/providers/meta', [
                'client_id' => 'app-1', 'client_secret' => 'kept',
            ])->assertOk();

        $this->actingAs($this->owner, 'sanctum')
            ->putJson('/api/v1/admin/settings/integrations/providers/meta', [
                'client_secret' => '', 'environment' => 'production',
            ])->assertOk();

        $settings->forgetCache();
        $this->assertSame('kept', $settings->value('meta', 'client_secret'));
        $this->assertSame('production', $settings->environment('meta'));
    }

    /** Clearing a credential is its own explicit call, and it is audited. */
    public function test_a_credential_is_cleared_only_by_an_explicit_delete(): void
    {
        $this->actingAs($this->owner, 'sanctum')
            ->putJson('/api/v1/admin/settings/integrations/providers/meta', [
                'client_id' => 'app-1', 'client_secret' => 'goes-away',
            ])->assertOk();

        $this->actingAs($this->owner, 'sanctum')
            ->deleteJson('/api/v1/admin/settings/integrations/providers/meta/credentials/client_secret')
            ->assertOk()
            ->assertJsonPath('data.state', ProviderSetupState::AwaitingCredentials->value);

        app(ProviderConfigurationService::class)->forgetCache();
        $this->assertNull(app(ProviderConfigurationService::class)->value('meta', 'client_secret'));
        $this->assertDatabaseHas('audit_logs', ['action' => 'platform.integration.provider.credential_cleared']);
    }

    public function test_clearing_a_field_the_provider_does_not_have_is_a_404(): void
    {
        $this->actingAs($this->owner, 'sanctum')
            ->deleteJson('/api/v1/admin/settings/integrations/providers/meta/credentials/developer_token')
            ->assertStatus(404);
    }

    // ── the five states ───────────────────────────────────────────────────────────────────────

    public function test_the_state_walks_from_not_configured_to_production_ready_and_never_skips_the_round_trip(): void
    {
        $settings = app(ProviderConfigurationService::class);

        $this->assertSame(ProviderSetupState::NotConfigured, $settings->state('google'));

        /*
         * The OAuth pair completes Google now — GADS-TOKEN-SUNSET-001.
         *
         * This walk used to stop at `AwaitingCredentials` here, missing `developer_token`, and only reach
         * `ReadyToConnect` once a third string was typed. Access follows the Cloud project owning the OAuth
         * client since the 2026-09-09 sunset, so the pair IS the credential set — and telling an operator
         * otherwise sent them after something Google no longer issues.
         *
         * Nothing is proven yet even so: a complete form says somebody typed two strings, which is why
         * this is ready to CONNECT rather than ready for production.
         */
        $settings->save('google', ['client_id' => 'id', 'client_secret' => 'sec']);
        $this->assertSame(ProviderSetupState::ReadyToConnect, $settings->state('google'));
        $this->assertSame([], $settings->missing('google'));

        $settings->save('google', [], environment: 'production');
        $this->assertSame(ProviderSetupState::ReadyToConnect, $settings->state('google'));

        $settings->recordTest('google', true, 'ok');
        $this->assertSame(ProviderSetupState::CredentialsVerified, $settings->state('google'));

        // A known-broken configuration outranks a complete one. It is not "ready and also failing".
        $settings->recordTest('google', false, 'refused');
        $this->assertSame(ProviderSetupState::ConfigurationError, $settings->state('google'));
        $this->assertFalse($settings->isConnectable('google'));
    }

    /**
     * Changing a credential invalidates the verdict earned by the old one.
     *
     * Without this a provider stays `production_ready` on the strength of a round trip made with a
     * different client secret — the most dangerous stale fact this table can hold.
     */
    public function test_editing_a_credential_clears_the_previous_test_result(): void
    {
        $settings = app(ProviderConfigurationService::class);
        $settings->save('meta', ['client_id' => 'a', 'client_secret' => 'b'], environment: 'production');
        $settings->recordTest('meta', true, 'ok');
        $this->assertSame(ProviderSetupState::CredentialsVerified, $settings->state('meta'));

        $settings->save('meta', ['client_secret' => 'rotated']);

        $this->assertSame(ProviderSetupState::ReadyToConnect, $settings->state('meta'));
    }

    // ── enable / disable ──────────────────────────────────────────────────────────────────────

    /** Disabling stops new work and destroys nothing — including the credentials themselves. */
    public function test_disabling_a_provider_requires_a_reason_keeps_every_credential_and_blocks_connecting(): void
    {
        $settings = app(ProviderConfigurationService::class);
        $settings->save('meta', ['client_id' => 'a', 'client_secret' => 'b']);

        $this->actingAs($this->owner, 'sanctum')
            ->patchJson('/api/v1/admin/settings/integrations/providers/meta/status', ['enabled' => false])
            ->assertStatus(422);

        $this->actingAs($this->owner, 'sanctum')
            ->patchJson('/api/v1/admin/settings/integrations/providers/meta/status', [
                'enabled' => false, 'reason' => 'Rotating the app registration this week.',
            ])
            ->assertOk()
            ->assertJsonPath('data.enabled', false)
            ->assertJsonPath('data.connectable', false);

        $settings->forgetCache();
        $this->assertSame('b', $settings->value('meta', 'client_secret'));
        // Still `ready_to_connect` as a CONFIGURATION; `connectable` is what carries the refusal.
        $this->assertSame(ProviderSetupState::ReadyToConnect, $settings->state('meta'));
        $this->assertDatabaseHas('audit_logs', ['action' => 'platform.integration.provider.disabled']);
    }

    // ── the probe ─────────────────────────────────────────────────────────────────────────────

    /** No keys, no request. "Unreachable" and "unfinished" are different problems. */
    public function test_testing_an_unconfigured_provider_sends_nothing(): void
    {
        Http::fake();

        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/snapchat/test')
            ->assertOk()
            ->assertJsonPath('data.passed', false);

        Http::assertNothingSent();
    }

    /**
     * A provider that refuses the deliberately invalid CODE has recognised the app.
     *
     * Driven on SNAPCHAT, not Meta. These four cases are about the GENERIC probe — the one that
     * presents the credentials with an impossible authorization code and reads the refusal — and Meta
     * no longer takes that path: PROVCFG-META-001 gives it `grant_type=client_credentials`, because
     * Meta's refusal («Invalid verification code format.») names the code's shape rather than the
     * grant and proves nothing about the credentials either way. Left on Meta, these would have gone
     * on passing while testing a branch Meta never reaches — a test that reports on code nobody runs.
     */
    public function test_a_refusal_naming_the_grant_is_recorded_as_a_pass_with_a_narrow_claim(): void
    {
        app(ProviderConfigurationService::class)->save('snapchat', ['client_id' => 'a', 'client_secret' => 'b']);

        Http::fake(['*' => Http::response(['error' => ['message' => 'invalid_grant: code is invalid']], 400)]);

        $response = $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/snapchat/test')
            ->assertOk()
            ->assertJsonPath('data.passed', true);

        // The message must not let anybody read a pass as "the integration works".
        $this->assertStringContainsString('client id and secret only', (string) $response->json('data.message'));

        /*
         * `CredentialsVerified` — the narrow claim, and the whole claim.
         *
         * This asserted `ReadyToConnect`, and only because the provider sat on the default `sandbox`:
         * the old `state()` promoted a pass to `production_ready` ONLY when the environment was set
         * to production, so the same evidence produced two different verdicts depending on a switch
         * that changed no request. With that switch gone (ENV-FAKE-001) a pass means one thing
         * everywhere — the provider recognised our app — and it is named as exactly that.
         */
        $this->assertSame(ProviderSetupState::CredentialsVerified->value, $response->json('data.state'));
    }

    /** A provider that does not recognise the app is a configuration error, and says which. */
    public function test_a_rejected_client_is_recorded_as_a_configuration_error(): void
    {
        app(ProviderConfigurationService::class)->save('snapchat', ['client_id' => 'a', 'client_secret' => 'b']);

        Http::fake(['*' => Http::response(['error' => 'invalid_client'], 401)]);

        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/snapchat/test')
            ->assertOk()
            ->assertJsonPath('data.passed', false)
            ->assertJsonPath('data.state', ProviderSetupState::ConfigurationError->value);
    }

    /** An answer we cannot read is NOT a pass. The direction of doubt is fixed. */
    public function test_an_ambiguous_refusal_is_not_recorded_as_a_pass(): void
    {
        app(ProviderConfigurationService::class)->save('snapchat', ['client_id' => 'a', 'client_secret' => 'b']);

        Http::fake(['*' => Http::response('<html>Service Unavailable</html>', 400)]);

        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/snapchat/test')
            ->assertOk()
            ->assertJsonPath('data.passed', false);
    }

    /** A provider echoing our own secret back must not have it stored in a plaintext column. */
    public function test_the_recorded_message_never_contains_a_configured_value(): void
    {
        app(ProviderConfigurationService::class)->save('snapchat', [
            'client_id' => 'app-id-1234', 'client_secret' => 'echoed-secret-value',
        ]);

        Http::fake(['*' => Http::response(['error_description' => 'client_secret echoed-secret-value was rejected'], 400)]);

        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/snapchat/test')->assertOk();

        $stored = (string) ProviderConfiguration::query()->where('provider', 'snapchat')->value('last_test_message');
        $this->assertStringNotContainsString('echoed-secret-value', $stored);
        $this->assertStringContainsString('[redacted]', $stored);
    }

    // ── Meta, which cannot be probed the generic way ──────────────────────────────────────────

    /**
     * PROVCFG-META-001 — the exact answer the real Meta app gives, and why the generic probe is blind.
     *
     * With a real App ID and Secret configured and the redirect URI accepted by Meta, «Test
     * configuration» reported:
     *
     *     The provider's answer did not identify whether the app was recognised…
     *     Invalid verification code format.
     *
     * That is Meta refusing the deliberately invalid CODE — the app was recognised — and the generic
     * probe could not tell, because its positive test is a list of strings (`invalid_grant`,
     * `invalid_code`, `authorization code`, `auth_code`, `invalid_request`) and Meta's wording is on
     * none of them. So a correct configuration was reported as unproven.
     *
     * **The fix is deliberately NOT that string.** A heuristic over another provider's prose is the
     * same defect with one more entry in it: it would have to be extended for every provider whose
     * copywriter picks different words, and it proves nothing about the credentials — «Invalid
     * verification code format» is equally what an app that does not exist would be told, because
     * Meta validates the code's SHAPE before it looks the app up.
     *
     * This case pins that: the string must never become a pass on its own.
     */
    public function test_metas_invalid_code_wording_is_never_read_as_a_pass(): void
    {
        app(ProviderConfigurationService::class)->save('meta', ['client_id' => 'a', 'client_secret' => 'b']);

        // Meta's real body, verbatim.
        Http::fake(['*' => Http::response([
            'error' => [
                'message' => 'Invalid verification code format.',
                'type' => 'OAuthException',
                'code' => 100,
                'fbtrace_id' => 'Axxxxxxxxxxxxxxxxxxxxxx',
            ],
        ], 400)]);

        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/meta/test')
            ->assertOk()
            ->assertJsonPath('data.passed', false);
    }

    /**
     * The probe Meta actually documents: an APP access token from the client credentials.
     *
     * `grant_type=client_credentials` at the same `oauth/access_token` endpoint returns an app access
     * token when the App ID and Secret are a real pair, and an `OAuthException` when they are not. It
     * needs no user, no consent and no authorisation code — which is the whole reason it can answer
     * the only question this stage is entitled to ask.
     *
     * Asserted on the REQUEST, because that is what makes «Invalid verification code format»
     * impossible to receive: no code is sent, so no code can be judged.
     *
     * The secret goes in the form BODY, never the query string. Meta documents the call as a GET with
     * query parameters; a URL carrying a client secret is written into every proxy log and error
     * report between here and Menlo Park, and the Graph endpoint accepts the same parameters posted.
     */
    public function test_meta_is_probed_with_client_credentials_and_never_an_authorisation_code(): void
    {
        app(ProviderConfigurationService::class)->save('meta', ['client_id' => 'app-id-1234', 'client_secret' => 'app-secret-5678']);

        Http::fake(['*' => Http::response(['access_token' => 'app-id-1234|APP-TOKEN', 'token_type' => 'bearer'], 200)]);

        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/meta/test')
            ->assertOk()
            ->assertJsonPath('data.passed', true);

        Http::assertSent(function ($request): bool {
            if (! str_contains($request->url(), 'oauth/access_token')) {
                return false;
            }

            $body = $request->data();

            return ($body['grant_type'] ?? null) === 'client_credentials'
                && ! array_key_exists('code', $body)
                && ! str_contains($request->url(), 'app-secret-5678');
        });
    }

    /** OAUTH1-X-001 — X is probed with a signed request-token call, never an authorisation code. */
    public function test_x_is_probed_with_a_signed_request_token_call(): void
    {
        app(ProviderConfigurationService::class)->save('x', ['client_id' => 'x-key-1234', 'client_secret' => 'x-secret-5678']);
        Http::fake(['api.x.com/oauth/request_token' => Http::response('oauth_token=T&oauth_token_secret=S&oauth_callback_confirmed=true')]);

        $res = $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/admin/settings/integrations/providers/x/test')->assertOk();
        $res->assertJsonPath('data.passed', true);
        $this->assertStringNotContainsString('x-secret-5678', (string) $res->json('data.message'));
        $this->assertStringContainsString('Ads API', (string) $res->json('data.message'));

        Http::assertSent(function ($request): bool {
            $auth = $request->header('Authorization')[0] ?? '';

            return $request->url() === 'https://api.x.com/oauth/request_token'
                && str_contains($auth, 'oauth_consumer_key="x-key-1234"')
                && str_contains($auth, 'oauth_callback=')
                && ! str_contains($auth, 'x-secret-5678')
                && ! array_key_exists('code', $request->data());
        });
    }

    public function test_x_says_which_half_is_wrong(): void
    {
        app(ProviderConfigurationService::class)->save('x', ['client_id' => 'x-key-1234', 'client_secret' => 'x-secret-5678']);
        $post = fn () => $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/admin/settings/integrations/providers/x/test')->assertOk();

        // One fake with a sequence: later Http::fake() calls merge and the first match wins.
        Http::fake(['api.x.com/*' => Http::sequence()
            ->push('{"errors":[{"code":32,"message":"Could not authenticate you."}]}', 401)
            ->push('{"errors":[{"code":415,"message":"Callback URL not approved for this client application."}]}', 403)]);
        $bad = $post();
        $bad->assertJsonPath('data.passed', false);
        $this->assertStringContainsString('does not recognise', (string) $bad->json('data.message'));

        $cb = $post();
        $cb->assertJsonPath('data.passed', false);
        $this->assertStringContainsString('callback URL is not registered', (string) $cb->json('data.message'));
    }

    /**
     * A pass proves the pair and NOTHING else, and the app access token never leaves this method.
     *
     * Meta's app access token is literally «APP-ID|APP-SECRET» in its simplest form, so a probe that
     * echoed the response into `last_test_message` would write the secret into the one column on this
     * table that is not encrypted and IS rendered in a browser.
     */
    public function test_a_meta_pass_claims_only_the_credentials_and_stores_no_token(): void
    {
        app(ProviderConfigurationService::class)->save('meta', ['client_id' => 'app-id-1234', 'client_secret' => 'app-secret-5678']);

        Http::fake(['*' => Http::response(['access_token' => 'app-id-1234|app-secret-5678', 'token_type' => 'bearer'], 200)]);

        $response = $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/meta/test')->assertOk();

        $message = (string) $response->json('data.message');

        $this->assertStringNotContainsString('app-secret-5678', $message);
        $this->assertStringNotContainsString('access_token', $message);

        // The claim is bounded in the message itself, in the words a reader will act on.
        $this->assertStringContainsString('App ID and App Secret', $message);
        $this->assertStringContainsString('not', $message);

        $stored = (string) ProviderConfiguration::query()->where('provider', 'meta')->value('last_test_message');
        $this->assertStringNotContainsString('app-secret-5678', $stored);

        // And nothing anywhere kept the token.
        $this->assertDatabaseMissing('provider_configurations', ['last_test_message' => 'app-id-1234|app-secret-5678']);
    }

    /** A wrong SECRET is Meta's «Error validating client secret.» — a configuration error, named. */
    public function test_a_wrong_meta_secret_is_a_configuration_error(): void
    {
        app(ProviderConfigurationService::class)->save('meta', ['client_id' => 'app-id-1234', 'client_secret' => 'wrong']);

        Http::fake(['*' => Http::response([
            'error' => ['message' => 'Error validating client secret.', 'type' => 'OAuthException', 'code' => 1],
        ], 400)]);

        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/meta/test')
            ->assertOk()
            ->assertJsonPath('data.passed', false)
            ->assertJsonPath('data.state', ProviderSetupState::ConfigurationError->value);
    }

    /** A wrong APP ID is Meta's code 101 — the same verdict, reached from the other half of the pair. */
    public function test_a_wrong_meta_app_id_is_a_configuration_error(): void
    {
        app(ProviderConfigurationService::class)->save('meta', ['client_id' => 'nope', 'client_secret' => 'app-secret-5678']);

        Http::fake(['*' => Http::response([
            'error' => [
                'message' => 'Error validating application. Cannot get application info due to a system error.',
                'type' => 'OAuthException',
                'code' => 101,
            ],
        ], 400)]);

        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/admin/settings/integrations/providers/meta/test')
            ->assertOk()
            ->assertJsonPath('data.passed', false)
            ->assertJsonPath('data.state', ProviderSetupState::ConfigurationError->value);
    }

    // ── the connectors read the same configuration ────────────────────────────────────────────

    /**
     * The console is not a second configuration system.
     *
     * A key entered here has to reach the connector that calls the platform, or the admin page would
     * be a form that changes nothing.
     */
    public function test_a_credential_entered_in_the_console_is_what_the_connector_calls_with(): void
    {
        config()->set('ad_platforms.platforms.meta.client_id', 'from-the-environment');

        app(ProviderConfigurationService::class)->save('meta', [
            'client_id' => 'from-the-console', 'client_secret' => 'sec',
        ]);

        $creds = PlatformCredentials::for('meta');

        $this->assertSame('from-the-console', $creds->get('client_id'));
        $this->assertTrue($creds->isConfigured());
    }

    /** With nothing stored, the environment still works — which is what CI and local dev run on. */
    public function test_the_environment_remains_the_fallback_and_is_reported_as_the_source(): void
    {
        config()->set('ad_platforms.platforms.tiktok.client_id', 'env-id');
        config()->set('ad_platforms.platforms.tiktok.client_secret', 'env-secret');

        $response = $this->actingAs($this->owner, 'sanctum')
            ->getJson('/api/v1/admin/settings/integrations/providers/tiktok')
            ->assertOk();

        $sources = collect($response->json('data.values'))->pluck('source', 'key');
        $this->assertSame('environment', $sources['client_id']);
        $this->assertSame(ProviderSetupState::ReadyToConnect->value, $response->json('data.state'));
    }

    /**
     * Every provider in the catalogue resolves; a typo in one entry breaks the whole console.
     *
     * The two shape assertions are made PER AUTHENTICATION KIND rather than for every provider,
     * because they were written when every provider was OAuth and they encoded that: an install-level
     * field to fill, and a redirect URI to copy into the provider's console.
     *
     * Neither is true of a provider authenticated by a key the TENANT holds. It has no install-level
     * credential, so a field here would be a shared store for a per-tenant secret; and it never sends
     * a browser anywhere, so a redirect URI would be a URL no console accepts. Asserting them anyway
     * would make «declares no operator fields» a failure — which is the honest answer for this kind.
     */
    public function test_every_catalogued_provider_has_a_resolvable_configuration(): void
    {
        $settings = app(ProviderConfigurationService::class);

        foreach (ProviderCatalogue::keys() as $key) {
            $summary = $settings->summary($key);

            $this->assertSame($key, $summary['key']);
            $this->assertContains($summary['state'], ProviderSetupState::values());
            $this->assertContains($summary['auth'], ['oauth', 'api_key'], "{$key} declares no auth kind");

            if ($summary['auth'] === 'oauth') {
                $this->assertNotSame([], $summary['fields'], "{$key} declares no fields");
                $this->assertStringStartsWith('http', (string) $summary['redirect_uri']);

                continue;
            }

            $this->assertSame([], $summary['fields'], "{$key} asks the operator for a per-tenant secret");
            $this->assertNull($summary['redirect_uri'], "{$key} publishes a redirect URI it never uses");
        }
    }
}
