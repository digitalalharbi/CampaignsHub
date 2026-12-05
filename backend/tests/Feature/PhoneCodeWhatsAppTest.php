<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * PHONE-CODE-WHATSAPP-001 — a phone code over WhatsApp actually leaves, through Meta's authentication template.
 *
 * Owner, 2026-12-05: the account security page showed WhatsApp «مفعّل» while choosing it sent nothing — the code was
 * stored as `awaiting_provider_credentials` and no message left. The channel is now offered only when Meta reports the
 * code's own template approved, and the code goes out in that template's body and copy-code button.
 */
final class PhoneCodeWhatsAppTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);

        config([
            'providers.channels.whatsapp' => MetaCloudWhatsAppProvider::class,
            'services.meta_whatsapp.phone_number_id' => '111222333',
            'services.meta_whatsapp.waba_id' => '444555666',
            'services.meta_whatsapp.access_token' => 'test-token',
            'requests.verification.expose_dev_code' => false,
        ]);
        Cache::flush();
    }

    private function user(): User
    {
        $user = User::factory()->create(['email' => 'owner@example.test']);
        $user->forceFill(['email_verified_at' => now()])->save();

        return $user->refresh();
    }

    /** What Meta answers for the template; read at request time so a test can change it between calls. */
    private string $templateStatus = 'APPROVED';

    private function fakeMeta(string $templateStatus = 'APPROVED', ?int $sendError = null): void
    {
        $this->templateStatus = $templateStatus;

        Http::fake([
            'graph.facebook.com/*/444555666/message_templates*' => fn () => Http::response([
                'data' => [['name' => 'ch_auth_code', 'status' => $this->templateStatus, 'language' => 'ar']],
            ]),
            'graph.facebook.com/*/111222333/messages' => $sendError === null
                ? Http::response(['messages' => [['id' => 'wamid.TEST']]])
                : Http::response(['error' => ['code' => $sendError]], 400),
        ]);
    }

    public function test_whatsapp_is_offered_only_once_the_code_template_is_approved(): void
    {
        $user = $this->user();

        $this->fakeMeta('PENDING');
        $this->actingAs($user, 'sanctum')->getJson('/api/v1/me/phone')
            ->assertOk()->assertJsonPath('data.channels.whatsapp', false);

        Cache::flush();
        $this->templateStatus = 'APPROVED';
        $this->actingAs($user, 'sanctum')->getJson('/api/v1/me/phone')
            ->assertOk()->assertJsonPath('data.channels.whatsapp', true);
    }

    /** The defect itself: choosing WhatsApp sends the code, and that code confirms the number. */
    public function test_a_whatsapp_code_leaves_in_the_authentication_template_and_confirms_the_number(): void
    {
        $this->fakeMeta();
        $user = $this->user();

        $start = $this->actingAs($user, 'sanctum')
            ->postJson('/api/v1/me/phone/start', ['phone' => '0501234567', 'channel' => 'whatsapp'])
            ->assertOk()
            ->assertJsonPath('data.delivery_status', 'sent')
            ->assertJsonPath('data.dev_code', null);

        $sent = collect(Http::recorded())->map(fn (array $pair): Request => $pair[0])
            ->first(fn (Request $r): bool => str_ends_with($r->url(), '/111222333/messages'));
        $this->assertNotNull($sent, 'a message was sent to Meta');

        $body = $sent->data();
        $this->assertSame('966501234567', $body['to']);
        $this->assertSame('ch_auth_code', $body['template']['name']);
        $code = $body['template']['components'][0]['parameters'][0]['text'];
        $this->assertMatchesRegularExpression('/^\d{6}$/', $code);
        $this->assertSame('button', $body['template']['components'][1]['type']);
        $this->assertSame($code, $body['template']['components'][1]['parameters'][0]['text'], 'the copy-code button carries the same code');

        $this->actingAs($user, 'sanctum')->postJson('/api/v1/me/phone/confirm', [
            'verification_id' => (string) $start->json('data.verification_id'),
            'code' => $code,
        ])->assertOk();

        $this->assertNotNull($user->refresh()->phone_verified_at);
        $this->assertSame('+966501234567', $user->phone);
        $this->assertDatabaseHas('audit_logs', ['action' => 'user.phone_confirmation_requested']);
    }

    /** A template Meta does not have (132001) in either language is said plainly, never «sent». */
    public function test_a_missing_template_is_reported_as_missing(): void
    {
        $this->fakeMeta('APPROVED', 132001);

        $this->actingAs($this->user(), 'sanctum')
            ->postJson('/api/v1/me/phone/start', ['phone' => '0501234567', 'channel' => 'whatsapp'])
            ->assertOk()
            ->assertJsonPath('data.delivery_status', 'template_missing');

        $this->assertSame(2, collect(Http::recorded())->filter(fn (array $p): bool => str_ends_with($p[0]->url(), '/messages'))->count(),
            'the other language is tried once');
    }

    /** The command submits the authentication template once per language and leaves a held language alone. */
    public function test_the_command_submits_the_code_template_only_where_meta_lacks_it(): void
    {
        Http::fake([
            'graph.facebook.com/*/444555666/message_templates?*' => Http::response([
                'data' => [['name' => 'ch_auth_code', 'status' => 'APPROVED', 'language' => 'en']],
            ]),
            'graph.facebook.com/*/444555666/message_templates' => Http::response(['id' => 'tpl1', 'status' => 'PENDING']),
        ]);

        $this->artisan('whatsapp:meta-auth-template')->assertSuccessful();

        $posts = collect(Http::recorded())->map(fn (array $p): Request => $p[0])->filter(fn (Request $r): bool => $r->method() === 'POST');
        $this->assertCount(1, $posts, 'only the language Meta lacks is submitted');

        $body = $posts->first()->data();
        $this->assertSame('ar', $body['language']);
        $this->assertSame('AUTHENTICATION', $body['category']);
        $this->assertSame('COPY_CODE', $body['components'][2]['buttons'][0]['otp_type']);
        $this->assertSame(10, $body['components'][1]['code_expiration_minutes']);
    }

    public function test_the_command_dry_run_sends_nothing(): void
    {
        Http::fake([
            'graph.facebook.com/*/444555666/message_templates?*' => Http::response(['data' => []]),
        ]);

        $this->artisan('whatsapp:meta-auth-template', ['--dry-run' => true])->assertSuccessful();

        $this->assertSame(0, collect(Http::recorded())->filter(fn (array $p): bool => $p[0]->method() === 'POST')->count());
    }

    /** With no WhatsApp vendor at all, nothing is sent and nothing is claimed. */
    public function test_without_a_vendor_nothing_is_sent_or_offered(): void
    {
        config(['services.meta_whatsapp.access_token' => '']);
        Http::fake();
        $user = $this->user();

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/me/phone')
            ->assertOk()->assertJsonPath('data.channels.whatsapp', false);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/v1/me/phone/start', ['phone' => '0501234567', 'channel' => 'whatsapp'])
            ->assertOk()
            ->assertJsonPath('data.delivery_status', 'awaiting_provider_credentials');

        Http::assertNothingSent();
    }
}
