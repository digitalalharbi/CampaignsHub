<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Agents\Engine\ModelClientFactory;
use App\Domains\Agents\Engine\OpenAiModelClient;
use App\Domains\AI\Models\PlatformAiKey;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Subscriptions\Models\SubscriptionPlan;
use App\Domains\Subscriptions\Usage\UsageMeter;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Tests\TestCase;

/**
 * AI-PLATFORM-KEY-001 — the platform key: write-only in the admin console, used only when a workspace has no key of its own,
 * and counted per person against the plan's allowance.
 */
final class PlatformAiKeyTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'sk-ant-platform-test-0000000000000000wxyz';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
    }

    private ?User $admin = null;

    private function admin(): User
    {
        if ($this->admin !== null) {
            return $this->admin;
        }
        $user = User::create(['name' => 'Owner', 'email' => 'owner@platform-ai.test', 'password' => 'secret1234']);
        $user->forceFill(['is_platform_admin' => true, 'email_verified_at' => now()])->save();

        return $this->admin = $user->refresh();
    }

    private function project(): Project
    {
        $tenant = Tenant::create(['name' => 'A', 'slug' => 'a', 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $tenant->id);
        $client = ClientWorkspace::create(['tenant_id' => $tenant->id, 'name' => 'C', 'slug' => 'c', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);

        return Project::create(['tenant_id' => $tenant->id, 'client_workspace_id' => $client->id, 'name' => 'P', 'status' => 'active']);
    }

    public function test_only_the_platform_owner_reaches_it(): void
    {
        $customer = User::create(['name' => 'C', 'email' => 'c@platform-ai.test', 'password' => 'secret1234']);

        $this->getJson('/api/v1/admin/settings/ai')->assertUnauthorized();
        $this->actingAs($customer, 'sanctum')->getJson('/api/v1/admin/settings/ai')->assertForbidden();
    }

    public function test_the_secret_is_stored_encrypted_and_never_returned(): void
    {
        $response = $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/settings/ai/anthropic', ['secret' => self::SECRET, 'enabled' => true])
            ->assertOk();

        $this->assertStringNotContainsString(self::SECRET, $response->getContent());
        $this->assertSame('••••wxyz', $response->json('data.providers.1.key'));
        $this->assertSame('anthropic', $response->json('data.active_provider'));

        $stored = (string) DB::table('platform_ai_keys')->where('provider', 'anthropic')->value('encrypted_secret');
        $this->assertStringNotContainsString(self::SECRET, $stored);
        $this->assertSame(self::SECRET, PlatformAiKey::active()?->revealSecret());
    }

    public function test_a_key_cannot_be_switched_on_before_it_is_stored(): void
    {
        $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/settings/ai/openai', ['enabled' => true])
            ->assertStatus(422);
    }

    public function test_a_workspace_with_no_key_uses_the_platform_key_and_without_it_is_refused(): void
    {
        $project = $this->project();

        try {
            app(ModelClientFactory::class)->for($project, 'analyst');
            $this->fail('expected no_ai_credential');
        } catch (RuntimeException $e) {
            $this->assertSame('no_ai_credential', $e->getMessage());
        }

        $key = new PlatformAiKey(['provider' => 'anthropic', 'enabled' => true]);
        $key->setSecret(self::SECRET);
        $key->save();

        $picked = app(ModelClientFactory::class)->for($project, 'analyst');
        $this->assertTrue($picked['platform'] ?? false);
        $this->assertSame('platform', $picked['credential_id']);
        $this->assertSame('anthropic', $picked['provider']);
    }

    public function test_the_allowance_is_set_per_plan_and_audited(): void
    {
        SubscriptionPlan::query()->firstOrCreate(['code' => 'team'], ['name' => 'Team', 'name_ar' => 'Team']);

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/settings/ai/allowance', ['plans' => ['team' => 120]])
            ->assertOk();

        $this->assertSame(120, UsageMeter::query()->where('code', 'ai_messages_platform')->firstOrFail()->includedFor('team'));
        $this->assertDatabaseHas('audit_logs', ['action' => 'platform.ai_allowance.updated']);

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/settings/ai/allowance', ['plans' => ['no_such_plan' => 5]])
            ->assertStatus(422);
    }

    public function test_a_deepseek_platform_key_needs_its_model_and_then_answers_every_workspace_with_it(): void
    {
        $admin = $this->actingAs($this->admin(), 'sanctum');
        $admin->putJson('/api/v1/admin/settings/ai/deepseek', ['secret' => 'sk-deepseek-platform-0000000000001234'])->assertOk()
            ->assertJsonPath('data.providers.4.provider', 'deepseek')->assertJsonPath('data.providers.4.needs_model', true);
        // A compatible key has no model in the code: it cannot be switched on until the operator names one.
        $admin->putJson('/api/v1/admin/settings/ai/deepseek', ['enabled' => true])->assertStatus(422);

        $admin->putJson('/api/v1/admin/settings/ai/deepseek', ['model' => 'deepseek-flash', 'enabled' => true])->assertOk()
            ->assertJsonPath('data.active_provider', 'deepseek')->assertJsonPath('data.providers.4.model', 'deepseek-flash');
        $this->assertDatabaseHas('audit_logs', ['action' => 'platform.ai_key.updated', 'entity_id' => 'deepseek']);

        $picked = app(ModelClientFactory::class)->for($this->project(), 'analyst', 'claude-opus-5-5');
        $this->assertTrue($picked['platform'] ?? false);
        $this->assertSame('deepseek', $picked['provider']);
        // The workspace's Claude choice never reaches another provider.
        $this->assertSame('deepseek-flash', $picked['model']);
        $this->assertInstanceOf(OpenAiModelClient::class, $picked['client']);
    }

    public function test_a_model_name_is_a_name_never_free_text(): void
    {
        $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/settings/ai/kimi', ['secret' => 'sk-kimi-platform-000000000000000000ab', 'model' => 'kimi k2; drop'])
            ->assertStatus(422);
        $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/settings/ai/openrouter', ['secret' => 'sk-or-v1-platform-0000000000000000cd', 'model' => 'vendor/model-name:free', 'enabled' => true])
            ->assertOk()->assertJsonPath('data.active_provider', 'openrouter');
    }

    public function test_a_self_hosted_server_answers_first_with_the_key_the_system_generated(): void
    {
        $admin = $this->actingAs($this->admin(), 'sanctum');
        $admin->putJson('/api/v1/admin/settings/ai/deepseek', ['secret' => 'sk-deepseek-platform-0000000000001234', 'model' => 'deepseek-flash', 'enabled' => true])->assertOk();

        $admin->putJson('/api/v1/admin/settings/ai/self_hosted', ['model' => 'gpt-oss-20b', 'base_url' => 'https://llm.example.test/v1/'])->assertOk()
            ->assertJsonPath('data.providers.0.provider', 'self_hosted')->assertJsonPath('data.providers.0.needs_address', true)
            ->assertJsonPath('data.providers.0.base_url', 'https://llm.example.test/v1')->assertJsonPath('data.providers.0.configured', false);
        // No key yet: it cannot be switched on.
        $admin->putJson('/api/v1/admin/settings/ai/self_hosted', ['enabled' => true])->assertStatus(422);

        // AI-SELF-HOSTED-001 — the system makes the server's key, shows it once, keeps it encrypted, never audits it.
        $generated = $admin->postJson('/api/v1/admin/settings/ai/self_hosted/key')->assertOk();
        $plain = (string) $generated->json('data.generated_key');
        $this->assertMatchesRegularExpression('/^chsh_[A-Za-z0-9]{48}$/', $plain);
        $this->assertSame('••••'.substr($plain, -4), $generated->json('data.providers.0.key'));
        $this->assertStringNotContainsString($plain, (string) DB::table('platform_ai_keys')->where('provider', 'self_hosted')->value('encrypted_secret'));
        $this->assertStringNotContainsString($plain, (string) json_encode(DB::table('audit_logs')->get()));
        $this->assertStringNotContainsString($plain, $admin->getJson('/api/v1/admin/settings/ai')->getContent());
        $this->assertDatabaseHas('audit_logs', ['action' => 'platform.ai_key.generated', 'entity_id' => 'self_hosted']);

        $admin->putJson('/api/v1/admin/settings/ai/self_hosted', ['enabled' => true])->assertOk()->assertJsonPath('data.active_provider', 'self_hosted');

        // It answers before every hosted key, at its own address, with its own key.
        $picked = app(ModelClientFactory::class)->for($this->project(), 'analyst');
        $this->assertSame('self_hosted', $picked['provider']);
        $this->assertSame('gpt-oss-20b', $picked['model']);
        Http::fake(['llm.example.test/*' => Http::response(['model' => 'gpt-oss-20b', 'choices' => [['message' => ['content' => 'أهلًا'], 'finish_reason' => 'stop']], 'usage' => ['prompt_tokens' => 3, 'completion_tokens' => 2]])]);
        $turn = $picked['client']->respond($picked['model'], 'S', [['role' => 'user', 'blocks' => [['type' => 'text', 'text' => 'مرحبا']]]], []);
        $this->assertSame('أهلًا', $turn->text);
        Http::assertSent(fn ($r): bool => $r->url() === 'https://llm.example.test/v1/chat/completions' && $r->hasHeader('Authorization', 'Bearer '.$plain)
            && $r['max_tokens'] > 0 && ! isset($r['max_completion_tokens']));
    }

    public function test_a_self_hosted_address_is_an_address_and_never_sends_the_key_in_the_clear(): void
    {
        $admin = $this->actingAs($this->admin(), 'sanctum');
        foreach ([
            'http://llm.example.com/v1',          // over the internet without https
            'http://169.254.169.254/latest',      // a cloud's metadata service
            'https://user:pass@llm.example.test', // credentials in the address
            'https://llm.example.test/v1?x=1',    // a query
            'ftp://llm.example.test',
            'llm.example.test',
        ] as $bad) {
            $admin->putJson('/api/v1/admin/settings/ai/self_hosted', ['base_url' => $bad])->assertStatus(422);
        }
        // Plain http to a private address, or a service on the server's own network, is accepted.
        $admin->putJson('/api/v1/admin/settings/ai/self_hosted', ['base_url' => 'http://10.0.0.5:8000/v1'])->assertOk();
        $admin->putJson('/api/v1/admin/settings/ai/self_hosted', ['base_url' => 'http://vllm:8000/v1/'])->assertOk()
            ->assertJsonPath('data.providers.0.base_url', 'http://vllm:8000/v1');
        // A hosted provider's address is fixed: it takes none.
        $admin->putJson('/api/v1/admin/settings/ai/deepseek', ['base_url' => 'https://elsewhere.test'])->assertStatus(422);
        // Only a self-hosted server gets a generated key.
        $admin->postJson('/api/v1/admin/settings/ai/gemini/key')->assertNotFound();
    }

    public function test_the_key_test_reads_the_model_list_and_never_echoes_the_providers_body(): void
    {
        $admin = $this->actingAs($this->admin(), 'sanctum');
        $admin->postJson('/api/v1/admin/settings/ai/self_hosted/test')->assertStatus(422);

        $admin->putJson('/api/v1/admin/settings/ai/self_hosted', ['model' => 'gpt-oss-20b', 'base_url' => 'https://llm.example.test/v1'])->assertOk();
        $plain = (string) $admin->postJson('/api/v1/admin/settings/ai/self_hosted/key')->json('data.generated_key');
        $admin->putJson('/api/v1/admin/settings/ai/gemini', ['secret' => 'gemini-platform-key-000000000000wxyz', 'model' => 'gemini-x'])->assertOk();
        Http::fake([
            'llm.example.test/*' => Http::response(['data' => [['id' => 'gpt-oss-20b'], ['id' => 'qwen3-30b-a3b']]]),
            'generativelanguage.googleapis.com/*' => Http::response(['error' => ['message' => 'API key not valid: gemini-platform-key-000000000000wxyz']], 400),
        ]);

        $admin->postJson('/api/v1/admin/settings/ai/self_hosted/test')->assertOk()
            ->assertJsonPath('data.ok', true)->assertJsonPath('data.model_listed', true)->assertJsonPath('data.models', 2)
            ->assertJsonPath('data.sample', ['gpt-oss-20b', 'qwen3-30b-a3b']);
        Http::assertSent(fn ($r): bool => $r->url() === 'https://llm.example.test/v1/models' && $r->hasHeader('Authorization', 'Bearer '.$plain));

        $refused = $admin->postJson('/api/v1/admin/settings/ai/gemini/test')->assertOk()
            ->assertJsonPath('data.ok', false)->assertJsonPath('data.status', 400)->assertJsonPath('data.model_listed', null);
        $this->assertStringNotContainsString('not valid', $refused->getContent());
        $this->assertStringNotContainsString('wxyz', $refused->getContent());
    }
}
