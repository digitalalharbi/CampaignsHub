<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Engine\AnthropicModelClient;
use App\Domains\Agents\Engine\ModelClient;
use App\Domains\Agents\Engine\ModelTurn;
use App\Domains\Agents\Engine\StreamingModelClient;
use App\Domains\Agents\Jobs\HandleWhatsAppMessageJob;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentThread;
use App\Domains\Agents\Models\WhatsAppSession;
use App\Domains\Agents\Services\AssistantSettings;
use App\Domains\Agents\WhatsApp\WhatsAppFormat;
use App\Domains\AI\Models\AIProviderCredential;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationCredential;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use App\Domains\Notifications\Services\NotificationDispatcher;
use App\Domains\Notifications\Services\WhatsAppLink;
use App\Domains\Notifications\Support\WhatsAppTemplates;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use GuzzleHttp\Psr7\Response as PsrResponse;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Psr\Http\Client\ClientInterface;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;
use Tests\TestCase;

/**
 * WHATSAPP-AGENT-001 — «مساعدك» on WhatsApp over Meta's Cloud API, and WhatsApp notices through the same adapter.
 *
 * Nothing here reaches Meta or a model: `Http::fake()` stands in for graph.facebook.com and a scripted model answers. The
 * number, the token and the secrets below are test values, not anybody's.
 */
final class WhatsAppAgentTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'test-app-secret';

    private const PERSON = '+966501234567';

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private Project $second;

    private ExternalAccount $account;

    private WhatsAppFakeModel $model;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->seed(PermissionSeeder::class);
        config([
            'providers.channels.whatsapp' => MetaCloudWhatsAppProvider::class,
            'services.meta_whatsapp.phone_number_id' => '100200300',
            'services.meta_whatsapp.waba_id' => '400500600',
            'services.meta_whatsapp.access_token' => 'test-token',
            'services.meta_whatsapp.app_secret' => self::SECRET,
            'services.meta_whatsapp.verify_token' => 'test-verify',
            'services.meta_whatsapp.graph_version' => 'v27.0',
            'services.meta_whatsapp.display_number' => '+966 50 000 0000',
        ]);
        $this->fakeGraph();

        $this->tenant = Tenant::create(['name' => 'Agency', 'slug' => 'wa-'.Str::random(5), 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Owner', 'slug' => 'tenant-owner']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'Owner', 'email' => 'owner-'.Str::random(5).'@wa.test', 'password' => 'secret123', 'locale' => 'ar']);
        $this->grantMembership($this->owner, $this->tenant);
        $this->owner->assignRole($role);

        $ws = ClientWorkspace::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.Str::random(5), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'name' => 'Spring Store', 'status' => 'active']);
        $this->second = Project::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'name' => 'Riwaq', 'status' => 'active']);
        $this->account = $this->account();
        ProjectIntegrationBinding::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'project_id' => $this->project->id,
            'external_account_id' => $this->account->id, 'provider' => 'meta', 'purpose' => 'advertising', 'is_active' => true,
        ]);
        $this->campaign();

        $key = new AIProviderCredential(['tenant_id' => $this->tenant->id, 'provider' => 'anthropic', 'credential_scope' => 'tenant', 'status' => 'active']);
        $key->setSecret('sk-ant-test-0000-not-real-9z9z');
        $key->save();

        $this->model = new WhatsAppFakeModel;
        $this->app->instance(ModelClient::class, $this->model);
        RateLimiter::clear('wa-in:'.$this->owner->id);
    }

    // ───────────────────────────── the adapter ─────────────────────────────

    public function test_a_template_goes_to_the_graph_api_in_the_documented_shape(): void
    {
        $result = (new MetaCloudWhatsAppProvider)->send(self::PERSON, ['template' => 'ch_project_budget', 'language' => 'ar', 'variables' => ['1' => 'Spring', '2' => 'نفدت الميزانية']]);

        $this->assertSame(['status' => 'sent', 'provider_message_id' => 'wamid.TEST', 'error' => null], $result);
        Http::assertSent(fn (HttpRequest $r): bool => $r->url() === 'https://graph.facebook.com/v27.0/100200300/messages'
            && $r->hasHeader('Authorization', 'Bearer test-token')
            && $r['messaging_product'] === 'whatsapp' && $r['to'] === '966501234567' && $r['type'] === 'template'
            && $r['template']['name'] === 'ch_project_budget' && $r['template']['language'] === ['code' => 'ar']
            && $r['template']['components'][0]['parameters'] === [['type' => 'text', 'text' => 'Spring'], ['type' => 'text', 'text' => 'نفدت الميزانية']]
            && ! isset($r['text']));
    }

    public function test_a_template_missing_in_one_language_is_tried_once_in_the_other(): void
    {
        Http::swap(new Factory);
        Http::fake(['graph.facebook.com/*' => Http::sequence()
            ->push(['error' => ['code' => 132001, 'message' => 'template name does not exist in the translation']], 404)
            ->push(['messages' => [['id' => 'wamid.EN']]], 200)]);

        $result = (new MetaCloudWhatsAppProvider)->send(self::PERSON, ['template' => 'ch_security_alert', 'language' => 'ar', 'variables' => ['1' => 'a', '2' => 'b']]);

        $this->assertSame('wamid.EN', $result['provider_message_id']);
        $languages = [];
        Http::assertSent(function (HttpRequest $r) use (&$languages): bool {
            $languages[] = $r['template']['language']['code'];

            return true;
        });
        $this->assertSame(['ar', 'en'], $languages);
    }

    public function test_without_credentials_nothing_is_sent(): void
    {
        config(['services.meta_whatsapp.access_token' => '']);
        $provider = new MetaCloudWhatsAppProvider;

        $this->assertFalse($provider->isConfigured());
        $this->assertSame('awaiting_credentials', $provider->send(self::PERSON, ['template' => 'ch_report_ready', 'language' => 'en'])['status']);
        Http::assertNothingSent();
    }

    public function test_the_templates_carry_the_approved_wording_with_the_arabic_product_name(): void
    {
        $this->assertSame(
            "تحديث على ميزانية مشروعك في كامبينز هب: {{1}}.\nتفاصيل التنبيه: {{2}}\nيمكنك مراجعة الميزانية من صفحة الميزانيات في حسابك.",
            WhatsAppTemplates::body('project_budget', 'ar'),
        );
        $this->assertSame(
            "Test message for your account on CampaignsHub: {{1}}.\nDetails: {{2}}\nThis message was sent from the notification settings in your account.",
            WhatsAppTemplates::body('test_notification', 'en'),
        );
        $this->assertSame(['name' => 'ch_lead_sla', 'params' => ['title', 'detail']], WhatsAppTemplates::for('lead_sla'));
    }

    // ───────────────────────────── notifications over Meta ─────────────────────────────

    public function test_a_notice_goes_by_template_name_and_meta_callbacks_update_its_ledger_row(): void
    {
        $this->link($this->owner);
        DB::table('notification_preferences')->insert([
            'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'user_id' => $this->owner->id, 'client_workspace_id' => null,
            'channels' => json_encode(['in_app' => true, 'email' => true]), 'categories' => json_encode([]),
            'types' => json_encode(['automation_rule' => ['whatsapp' => true]]), 'frequency' => 'realtime', 'created_at' => now(), 'updated_at' => now(),
        ]);

        $n = app(NotificationDispatcher::class)->dispatch([
            'tenant_id' => (string) $this->tenant->id, 'user_id' => $this->owner->id, 'project_id' => (string) $this->project->id,
            'type' => 'automation_rule', 'severity' => 'warning', 'title' => 'Rule matched', 'title_ar' => 'طابقت القاعدة',
            'message' => 'cost 41', 'message_ar' => 'التكلفة 41', 'source' => 'automation', 'entity_type' => 'automation_rule', 'entity_id' => 'r1',
            'dedup_extra' => Str::random(6),
        ]);
        $row = DB::table('notification_deliveries')->where('notification_id', $n?->id)->where('channel', 'whatsapp')->first();

        $this->assertSame('sent', $row->status);
        $this->assertSame('wamid.TEST', $row->provider_message_id);
        Http::assertSent(fn (HttpRequest $r): bool => ($r['template']['name'] ?? null) === 'ch_automation_rule'
            && $r['template']['components'][0]['parameters'][0]['text'] === 'طابقت القاعدة');

        $this->webhook(['statuses' => [['id' => 'wamid.TEST', 'status' => 'read']]])->assertOk();
        $this->webhook(['statuses' => [['id' => 'wamid.TEST', 'status' => 'delivered']]])->assertOk();
        $this->assertSame('read', DB::table('notification_deliveries')->where('id', $row->id)->value('status'), 'a late «delivered» never moves a read message back');

        $this->webhook(['statuses' => [['id' => 'wamid.TEST', 'status' => 'failed', 'errors' => [['code' => 131026]]]]])->assertOk();
        $this->assertSame(['failed', '131026'], array_values((array) DB::table('notification_deliveries')->where('id', $row->id)->first(['status', 'error'])));
    }

    // ───────────────────────────── the webhook ─────────────────────────────

    public function test_the_handshake_needs_the_configured_verify_token(): void
    {
        $this->get('/api/v1/webhooks/whatsapp/meta')->assertForbidden();
        $this->get('/api/v1/webhooks/whatsapp/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42')->assertForbidden();
        config(['services.meta_whatsapp.verify_token' => '']);
        $this->get('/api/v1/webhooks/whatsapp/meta?hub.mode=subscribe&hub.verify_token=&hub.challenge=42')->assertForbidden();
        config(['services.meta_whatsapp.verify_token' => 'test-verify']);

        $this->get('/api/v1/webhooks/whatsapp/meta?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=42')
            ->assertOk()->assertSeeText('42');
    }

    public function test_an_unsigned_or_wrongly_signed_delivery_is_refused_and_nothing_is_recorded(): void
    {
        Bus::fake();
        $raw = (string) json_encode($this->payload(['messages' => [$this->text('مرحبا', 'wamid.IN1')]]));

        $this->call('POST', '/api/v1/webhooks/whatsapp/meta', [], [], [], ['CONTENT_TYPE' => 'application/json'], $raw)->assertStatus(401);
        $this->call('POST', '/api/v1/webhooks/whatsapp/meta', [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_X_HUB_SIGNATURE_256' => 'sha256='.hash_hmac('sha256', $raw, 'other')], $raw)->assertStatus(401);

        $this->assertSame(0, DB::table('whatsapp_inbound_messages')->count());
        Bus::assertNotDispatched(HandleWhatsAppMessageJob::class);
    }

    public function test_a_retried_delivery_is_answered_once_and_another_number_id_is_ignored(): void
    {
        Bus::fake();
        $this->webhook(['messages' => [$this->text('مرحبا', 'wamid.IN1')]])->assertOk();
        $this->webhook(['messages' => [$this->text('مرحبا', 'wamid.IN1')]])->assertOk();
        $this->webhook(['messages' => [$this->text('مرحبا', 'wamid.IN2')]], '999')->assertOk();

        Bus::assertDispatchedTimes(HandleWhatsAppMessageJob::class, 1);
        $this->assertSame(1, DB::table('whatsapp_inbound_messages')->count());
    }

    // ───────────────────────────── linking, stop, strangers ─────────────────────────────

    public function test_the_link_card_issues_a_code_and_the_message_from_the_number_links_it(): void
    {
        $issued = $this->actingAs($this->owner)->postJson('/api/v1/settings/notifications/whatsapp/link', ['consent' => true])->assertOk()->json('data');
        $this->assertSame('code_issued', $issued['state']);
        $this->assertSame('https://wa.me/966500000000?text='.rawurlencode('ربط '.$issued['code']), $issued['url']);
        $this->actingAs($this->owner)->postJson('/api/v1/settings/notifications/whatsapp/link', [])->assertUnprocessable();

        $this->inbound('ربط '.$issued['code']);

        $this->owner->refresh();
        $this->assertSame(self::PERSON, $this->owner->whatsapp_number);
        $this->assertSame('whatsapp_link', $this->owner->whatsapp_opt_in_source);
        $this->assertNotNull($this->owner->whatsapp_opt_in_at);
        $this->assertTrue(DB::table('audit_logs')->where('action', 'user.whatsapp_opted_in')->exists());
        $this->assertTrue($this->sentText('تم ربط رقمك'));

        $this->inbound('ربط '.$issued['code'], from: '966555000111');
        $this->assertTrue($this->sentText('الرمز غير صحيح'), 'a used code links nothing');
    }

    public function test_wrong_codes_are_counted_per_number(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->inbound('ربط ABCDEFGH', id: 'wamid.W'.$i);
        }
        $real = app(WhatsAppLink::class)->mint($this->owner, (string) $this->tenant->id);

        $this->inbound('ربط '.$real['code'], id: 'wamid.W9');

        $this->assertNull($this->owner->refresh()->whatsapp_number, 'after five wrong codes in an hour even a right one waits');
    }

    public function test_an_unlinked_number_gets_one_reply_a_day_and_no_data(): void
    {
        $this->inbound('كم صرفنا أمس؟', id: 'wamid.U1');
        $this->inbound('كم صرفنا أمس؟', id: 'wamid.U2');

        $texts = $this->sentTexts();
        $this->assertCount(1, $texts);
        $this->assertStringContainsString('غير مربوط', $texts[0]);
        $this->assertSame([], $this->model->calls);
    }

    public function test_stop_withdraws_consent_and_ends_the_session(): void
    {
        $this->link($this->owner);
        WhatsAppSession::query()->create(['user_id' => $this->owner->id, 'project_id' => $this->project->id]);

        $this->inbound('إيقاف');

        $this->assertNotNull($this->owner->refresh()->whatsapp_opted_out_at);
        $this->assertSame(0, WhatsAppSession::query()->count());
        $this->assertNull(WhatsAppLink::linkedUser(self::PERSON));
    }

    // ───────────────────────────── the assistant ─────────────────────────────

    public function test_a_question_waits_for_the_project_choice_and_is_answered_with_whatsapp_rules(): void
    {
        $this->link($this->owner);
        $this->model->script([$this->turn('*الأداء أمس*: صرف 80 USD.')]);

        $this->inbound('حلل أداء الحملات أمس', id: 'wamid.Q1');
        $this->assertSame([], $this->model->calls, 'two projects: it asks which one first');
        Http::assertSent(fn (HttpRequest $r): bool => ($r['interactive']['type'] ?? null) === 'list'
            && collect($r['interactive']['action']['sections'][0]['rows'])->pluck('title')->all() === ['Riwaq', 'Spring Store']);

        $this->inbound(null, id: 'wamid.Q2', choice: 'pr:'.$this->project->id);

        $this->assertCount(1, $this->model->calls);
        $this->assertSame('claude-sonnet-5-5', $this->model->calls[0]['model'], 'the analyst judges figures: Sonnet');
        $this->assertStringContainsString('WhatsApp rules', $this->model->calls[0]['system']);
        $this->assertTrue($this->sentText('*الأداء أمس*: صرف 80 USD.'));
        $thread = AgentThread::withoutGlobalScopes()->where('created_by', $this->owner->id)->firstOrFail();
        $this->assertSame(['channel' => 'whatsapp'], $thread->context);
        $this->assertSame((string) $this->project->id, (string) $thread->project_id);
        $this->assertTrue(DB::table('audit_logs')->where('action', 'assistant.whatsapp_turn')->where('entity_id', $thread->id)->exists());
    }

    public function test_a_report_question_uses_haiku_and_a_disabled_specialist_hands_over_to_the_analyst(): void
    {
        $this->link($this->owner);
        WhatsAppSession::query()->create(['user_id' => $this->owner->id, 'project_id' => $this->project->id]);
        $this->model->script([$this->turn('ملخص'), $this->turn('تحليل')]);

        $this->inbound('أعطني تقرير الأسبوع', id: 'wamid.R1');
        $this->inbound('وش جودة الليدز؟', id: 'wamid.R2');

        $this->assertSame('claude-haiku-5-5', $this->model->calls[0]['model']);
        $this->assertSame('claude-sonnet-5-5', $this->model->calls[1]['model']);
        $this->assertStringContainsString('Your role: Analyst', $this->model->calls[1]['system']);
    }

    public function test_a_person_sends_at_most_twenty_messages_an_hour(): void
    {
        $this->link($this->owner);
        WhatsAppSession::query()->create(['user_id' => $this->owner->id, 'project_id' => $this->project->id]);
        $this->model->script(array_fill(0, 25, $this->turn('ok')));

        for ($i = 0; $i < 22; $i++) {
            $this->inbound('تقرير '.$i, id: 'wamid.L'.$i);
        }

        $this->assertCount(20, $this->model->calls);
        $this->assertSame(1, collect($this->sentTexts())->filter(fn (string $t): bool => str_contains($t, 'حد الرسائل'))->count());
    }

    public function test_a_proposed_change_gets_buttons_only_with_whatsapp_approval_on(): void
    {
        $this->link($this->owner);
        WhatsAppSession::query()->create(['user_id' => $this->owner->id, 'project_id' => $this->project->id]);
        $propose = fn (): ModelTurn => new ModelTurn(
            [['type' => 'tool_use', 'id' => 'toolu_1', 'name' => 'propose_change', 'input' => ['provider' => 'meta', 'target_type' => 'campaign', 'target_external_id' => 'cmp_1', 'action' => 'pause', 'reason' => 'CPA above target']]],
            '', [['id' => 'toolu_1', 'name' => 'propose_change', 'input' => ['provider' => 'meta', 'target_type' => 'campaign', 'target_external_id' => 'cmp_1', 'action' => 'pause', 'reason' => 'CPA above target']]],
            'tool_use', ['input_tokens' => 1, 'output_tokens' => 1], 'm');

        $this->model->script([$propose(), $this->turn('اقترحت إيقاف الحملة.')]);
        $this->inbound('أوقف حملة Spring', id: 'wamid.P1');
        Http::assertNotSent(fn (HttpRequest $r): bool => ($r['interactive']['type'] ?? null) === 'button');
        $this->assertTrue($this->sentText('/agents/approvals'));

        AssistantSettings::set($this->tenant->fresh(), ['whatsapp_approvals' => true]);
        ActionProposal::withoutGlobalScopes()->update(['status' => ActionProposal::REJECTED]);
        $this->model->script([$propose(), $this->turn('اقترحت إيقاف الحملة.')]);
        $this->inbound('أوقف حملة Spring الآن', id: 'wamid.P2');

        $proposal = ActionProposal::withoutGlobalScopes()->where('status', ActionProposal::PENDING)->firstOrFail();
        Http::assertSent(fn (HttpRequest $r): bool => ($r['interactive']['type'] ?? null) === 'button'
            && $r['interactive']['action']['buttons'][0]['reply']['id'] === 'p:approve:'.$proposal->id
            && $r['interactive']['action']['buttons'][1]['reply']['title'] === 'ارفض');

        $this->inbound(null, id: 'wamid.P3', choice: 'p:reject:'.$proposal->id);

        $proposal->refresh();
        $this->assertSame(ActionProposal::REJECTED, $proposal->status);
        $this->assertSame((int) $this->owner->id, (int) $proposal->decided_by);
        $this->assertSame('whatsapp', $proposal->decision_note);
        $this->assertTrue($this->sentText('رُفض الاقتراح'));
    }

    public function test_a_decision_button_without_the_setting_changes_nothing(): void
    {
        $this->link($this->owner);
        WhatsAppSession::query()->create(['user_id' => $this->owner->id, 'project_id' => $this->project->id]);
        $p = new ActionProposal;
        $p->forceFill([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'agent_key' => 'campaign', 'provider' => 'meta',
            'external_account_id' => $this->account->id, 'target_type' => 'campaign', 'target_external_id' => 'cmp_1', 'action' => 'pause',
            'reason' => 'r', 'status' => ActionProposal::PENDING, 'idempotency_key' => Str::random(40), 'expires_at' => now()->addDay(),
        ])->save();

        $this->inbound(null, id: 'wamid.D1', choice: 'p:approve:'.$p->id);

        $this->assertSame(ActionProposal::PENDING, $p->refresh()->status);
        $this->assertTrue($this->sentText('الاعتماد من واتساب غير مفعّل'));
    }

    public function test_asking_for_a_person_tells_the_workspace_owners(): void
    {
        $this->link($this->owner);
        WhatsAppSession::query()->create(['user_id' => $this->owner->id, 'project_id' => $this->project->id]);

        $this->inbound('أبي أكلم شخص');

        $this->assertTrue(DB::table('app_notifications')->where('type', 'assistant.handoff')->where('user_id', $this->owner->id)->exists());
        $this->assertSame([], $this->model->calls);
        $this->assertTrue($this->sentText('أبلغنا مدير مساحة العمل'));
    }

    // ───────────────────────────── prompt caching ─────────────────────────────

    public function test_what_the_prompt_cache_read_and_wrote_is_recorded_in_the_usage_ledger(): void
    {
        $this->link($this->owner);
        WhatsAppSession::query()->create(['user_id' => $this->owner->id, 'project_id' => $this->project->id]);
        $this->model->script([new ModelTurn([['type' => 'text', 'text' => 'ok']], 'ok', [], 'end',
            ['input_tokens' => 40, 'output_tokens' => 9, 'cache_read_input_tokens' => 2048, 'cache_creation_input_tokens' => 512], 'm')]);

        $this->inbound('تقرير اليوم');

        $this->assertSame(2048, (int) DB::table('usage_events')->where('meter_code', 'ai_cache_read_tokens')->sum('quantity'));
        $this->assertSame(512, (int) DB::table('usage_events')->where('meter_code', 'ai_cache_write_tokens')->sum('quantity'));
        $this->assertSame(0.0, (float) DB::table('usage_events')->whereIn('meter_code', ['ai_cache_read_tokens', 'ai_cache_write_tokens'])->sum('credits_charged'));
    }

    public function test_the_tool_definitions_carry_a_cache_breakpoint_on_the_last_tool(): void
    {
        $transport = new WhatsAppJsonTransport;
        $schema = ['type' => 'object', 'properties' => (object) [], 'required' => [], 'additionalProperties' => false];

        (new AnthropicModelClient('sk-ant-test-not-real', $transport))->respond('claude-haiku-5-5', 'STABLE', [['role' => 'user', 'blocks' => [['type' => 'text', 'text' => 'x']]]], [
            ['name' => 'list_campaigns', 'description' => 'a', 'input_schema' => $schema],
            ['name' => 'get_history', 'description' => 'b', 'input_schema' => $schema],
        ]);

        $body = json_decode((string) $transport->requests[0]->getBody(), true);
        $this->assertArrayNotHasKey('cache_control', $body['tools'][0]);
        $this->assertSame(['type' => 'ephemeral'], $body['tools'][1]['cache_control']);
        $this->assertSame(['type' => 'ephemeral'], $body['system'][0]['cache_control']);
    }

    // ───────────────────────────── settings and formatting ─────────────────────────────

    public function test_only_a_manager_switches_whatsapp_approval_and_it_starts_off(): void
    {
        $this->assertFalse(AssistantSettings::whatsappApprovals((string) $this->tenant->id));
        $member = User::create(['name' => 'M', 'email' => 'm-'.Str::random(5).'@wa.test', 'password' => 'secret123']);
        $this->grantMembership($member, $this->tenant);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Member', 'slug' => 'member-'.Str::random(4)]);
        $role->givePermissionTo('ai.view', 'ai.use');
        $member->assignRole($role);

        $this->actingAs($member)->putJson('/api/v1/ai/assistant', ['whatsapp_approvals' => true])->assertForbidden();
        $state = $this->actingAs($this->owner)->putJson('/api/v1/ai/assistant', ['whatsapp_approvals' => true, 'whatsapp_model' => 'claude-sonnet-5-5'])
            ->assertOk()->json('data.whatsapp');

        $this->assertTrue($state['approvals']);
        $this->assertSame('claude-sonnet-5-5', $state['model']);
        $this->assertSame('claude-haiku-5-5', $state['default_model']);
        $this->assertTrue($state['available']);
    }

    public function test_an_answer_is_shaped_for_whatsapp(): void
    {
        $long = "**الخلاصة**\n\n| حملة | صرف |\n|---|---|\n| A | 10 |\n\n".str_repeat("سطر طويل من التحليل.\n", 400);
        $parts = WhatsAppFormat::split($long, 4, 'https://campaignshub.io/app/agents');

        $this->assertCount(4, $parts);
        $this->assertStringStartsWith('*الخلاصة*', $parts[0]);
        $this->assertStringNotContainsString('|', implode('', $parts));
        $this->assertStringEndsWith('التفاصيل كاملة: https://campaignshub.io/app/agents', $parts[3]);
        $this->assertSame(['[a](https) b: https://x.io'], [WhatsAppFormat::clean('[a](https) [b](https://x.io)')]);
    }

    // ───────────────────────────── helpers ─────────────────────────────

    private function fakeGraph(): void
    {
        Http::swap(new Factory);
        Http::fake(['graph.facebook.com/*' => Http::response(['messages' => [['id' => 'wamid.TEST']]], 200)]);
        Http::preventStrayRequests();
    }

    private function link(User $user): void
    {
        $user->forceFill(['whatsapp_number' => self::PERSON, 'whatsapp_opt_in_at' => now()->subMinute(), 'whatsapp_opt_in_source' => 'whatsapp_link', 'whatsapp_opted_out_at' => null])->save();
    }

    /** @return array<string, mixed> */
    private function text(string $body, string $id, string $from = '966501234567'): array
    {
        return ['from' => $from, 'id' => $id, 'timestamp' => (string) time(), 'type' => 'text', 'text' => ['body' => $body]];
    }

    /**
     * @param  array<string, mixed>  $value
     * @return array<string, mixed>
     */
    private function payload(array $value, string $phoneNumberId = '100200300'): array
    {
        return ['object' => 'whatsapp_business_account', 'entry' => [['id' => '400500600', 'changes' => [[
            'field' => 'messages',
            'value' => ['messaging_product' => 'whatsapp', 'metadata' => ['display_phone_number' => '966500000000', 'phone_number_id' => $phoneNumberId]] + $value,
        ]]]]];
    }

    /** @param  array<string, mixed>  $value */
    private function webhook(array $value, string $phoneNumberId = '100200300'): TestResponse
    {
        $raw = (string) json_encode($this->payload($value, $phoneNumberId), JSON_UNESCAPED_UNICODE);

        return $this->call('POST', '/api/v1/webhooks/whatsapp/meta', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_X_HUB_SIGNATURE_256' => 'sha256='.hash_hmac('sha256', $raw, self::SECRET),
        ], $raw);
    }

    private function inbound(?string $text, ?string $id = null, ?string $choice = null, string $from = '966501234567'): void
    {
        $id ??= 'wamid.'.Str::random(10);
        $message = $choice === null
            ? $this->text((string) $text, $id, $from)
            : ['from' => $from, 'id' => $id, 'timestamp' => (string) time(), 'type' => 'interactive', 'interactive' => str_starts_with($choice, 'p:')
                ? ['type' => 'button_reply', 'button_reply' => ['id' => $choice, 'title' => 'x']]
                : ['type' => 'list_reply', 'list_reply' => ['id' => $choice, 'title' => 'x']]];
        $this->webhook(['contacts' => [['wa_id' => $from]], 'messages' => [$message]])->assertOk();
    }

    /** @return list<string> */
    private function sentTexts(): array
    {
        return Http::recorded()->map(fn (array $pair): ?string => $pair[0]['text']['body'] ?? null)->filter()->values()->all();
    }

    private function sentText(string $needle): bool
    {
        return collect($this->sentTexts())->contains(fn (string $t): bool => str_contains($t, $needle));
    }

    private function turn(string $text): ModelTurn
    {
        return new ModelTurn([['type' => 'text', 'text' => $text]], $text, [], 'end', ['input_tokens' => 1, 'output_tokens' => 1], 'm');
    }

    private function account(): ExternalAccount
    {
        $credential = new IntegrationCredential(['tenant_id' => $this->tenant->id, 'provider' => 'meta', 'credential_scope' => 'project_only', 'credential_type' => 'oauth', 'status' => 'active']);
        $credential->setPayload('token');
        $credential->save();
        $connection = ProviderConnection::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'credential_id' => $credential->id, 'provider' => 'meta', 'connection_name' => 'meta wa', 'scope' => 'project_only', 'status' => 'connected']);

        return ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account',
            'external_id' => 'act_1', 'name' => 'act_1', 'status' => 'active', 'currency' => 'USD',
        ]);
    }

    private function campaign(): void
    {
        $unified = UnifiedCampaign::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'Spring', 'status' => 'active', 'objective' => 'sales']);
        ExternalCampaign::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id, 'unified_campaign_id' => $unified->id,
            'provider' => 'meta', 'external_id' => 'cmp_1', 'name' => 'Spring', 'status' => 'active', 'daily_budget' => 100,
        ]);
    }
}

/** A scripted model: each call takes the next turn. Records the model, the system prompt and the tools it was given. */
final class WhatsAppFakeModel implements StreamingModelClient
{
    /** @var list<ModelTurn> */
    private array $turns = [];

    /** @var list<array{model: string, system: string, tools: array}> */
    public array $calls = [];

    /** @param list<ModelTurn> $turns */
    public function script(array $turns): void
    {
        $this->turns = $turns;
    }

    public function respond(string $model, string $system, array $history, array $tools, int $maxTokens = 16000): ModelTurn
    {
        $this->calls[] = ['model' => $model, 'system' => $system, 'tools' => $tools];

        return array_shift($this->turns) ?? new ModelTurn([['type' => 'text', 'text' => 'ok']], 'ok', [], 'end', [], $model);
    }

    public function stream(string $model, string $system, string $context, array $history, array $tools, array $options, callable $onText, callable $shouldStop): ModelTurn
    {
        return $this->respond($model, $system."\n\n".$context, $history, $tools);
    }
}

/** A PSR-18 client that records each request and answers one finished Claude message. */
final class WhatsAppJsonTransport implements ClientInterface
{
    /** @var list<RequestInterface> */
    public array $requests = [];

    public function sendRequest(RequestInterface $request): ResponseInterface
    {
        $this->requests[] = $request;

        return new PsrResponse(200, ['Content-Type' => 'application/json'], (string) json_encode([
            'id' => 'msg_1', 'type' => 'message', 'role' => 'assistant', 'model' => 'claude-haiku-5-5',
            'content' => [['type' => 'text', 'text' => 'ok']], 'stop_reason' => 'end_turn', 'stop_sequence' => null,
            'usage' => ['input_tokens' => 3, 'output_tokens' => 1],
        ]));
    }
}
