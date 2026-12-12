<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Integrations\ExternalTools\ExternalToolServer;
use App\Domains\Integrations\ExternalTools\PublicAddress;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** MCP-CLIENT-001/002 — external tools run only when read-only, allowed and confirmed; the address cannot reach inside; one workspace never sees another's. */
final class ExternalToolServersTest extends TestCase
{
    use RefreshDatabase;

    private const URL = 'https://tools.example.com/mcp';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        // No real DNS in tests: a public address for every name, except the one that answers from inside.
        $this->app->instance(PublicAddress::class, new class extends PublicAddress
        {
            protected function resolve(string $host): array
            {
                return $host === 'inside.example.com' ? ['93.184.216.34', '10.0.0.5'] : ['93.184.216.34'];
            }
        });
    }

    public function test_connecting_reads_the_tools_and_never_returns_the_token(): void
    {
        [, $user] = $this->workspace('one');
        $this->fakeServer();

        $r = $this->actingAs($user)->postJson('/api/v1/external-tools', ['name' => 'Sheets', 'url' => self::URL, 'token' => 'secret-token-abcd']);
        $data = $r->assertCreated()->json('data');

        $this->assertSame(['name' => 'read_rows', 'description' => 'Read rows', 'read_only' => true, 'arguments' => ['sheet']], $data['tools'][0]);
        $this->assertNull($data['error']);
        $this->assertSame('••••abcd', $data['token']);
        $this->assertStringNotContainsString('secret-token', (string) json_encode($data));
        $this->assertStringNotContainsString('secret-token', (string) DB::table('external_tool_servers')->value('encrypted_token'));
        Http::assertSent(fn (HttpRequest $r): bool => $r->hasHeader('Authorization', 'Bearer secret-token-abcd'));
        Http::assertNotSent(fn (HttpRequest $r): bool => ($r['method'] ?? '') === 'tools/call');
    }

    /** @return array<string, array{string}> */
    public static function blocked(): array
    {
        return [
            'plain http' => ['http://tools.example.com/mcp'],
            'an ip' => ['https://127.0.0.1/mcp'],
            'the metadata service' => ['https://169.254.169.254/latest'],
            'one inside address among the answers' => ['https://inside.example.com/mcp'],
            'another port' => ['https://tools.example.com:8443/mcp'],
            'credentials in the address' => ['https://a:b@tools.example.com/mcp'],
            'a one-word host' => ['https://localhost/mcp'],
        ];
    }

    #[DataProvider('blocked')]
    public function test_an_address_that_could_reach_inside_is_refused_and_nothing_is_sent(string $url): void
    {
        [, $user] = $this->workspace('one');
        Http::fake();

        $this->actingAs($user)->postJson('/api/v1/external-tools', ['name' => 'x', 'url' => $url])->assertStatus(422);

        Http::assertNothingSent();
        $this->assertSame(0, DB::table('external_tool_servers')->count());
    }

    public function test_another_workspace_cannot_see_check_or_remove_it(): void
    {
        [, $first] = $this->workspace('one');
        $this->fakeServer();
        $id = $this->actingAs($first)->postJson('/api/v1/external-tools', ['name' => 'Sheets', 'url' => self::URL])->assertCreated()->json('data.id');

        [, $second] = $this->workspace('two');
        $this->actingAs($second)->getJson('/api/v1/external-tools')->assertOk()->assertJsonCount(0, 'data');
        $this->actingAs($second)->postJson("/api/v1/external-tools/{$id}/check")->assertNotFound();
        $this->actingAs($second)->deleteJson("/api/v1/external-tools/{$id}")->assertNotFound();
        $this->assertSame(1, ExternalToolServer::withoutGlobalScopes()->count());
    }

    public function test_it_needs_the_integrations_permissions(): void
    {
        [, $user] = $this->workspace('one', []);
        Http::fake();

        $this->actingAs($user)->getJson('/api/v1/external-tools')->assertForbidden();
        $this->actingAs($user)->postJson('/api/v1/external-tools', ['name' => 'x', 'url' => self::URL])->assertForbidden();
        Http::assertNothingSent();
    }

    public function test_a_failed_check_says_why_and_keeps_the_last_list(): void
    {
        [, $user] = $this->workspace('one');
        $this->fakeServer();
        $id = $this->actingAs($user)->postJson('/api/v1/external-tools', ['name' => 'Sheets', 'url' => self::URL])->json('data.id');

        Http::swap(new Factory);
        Http::fake(['*' => Http::response('', 401)]);

        $this->actingAs($user)->postJson("/api/v1/external-tools/{$id}/check")->assertOk()
            ->assertJsonPath('data.error', 'unauthorized')->assertJsonCount(2, 'data.tools');
    }

    public function test_a_tool_runs_only_when_read_only_allowed_and_confirmed(): void
    {
        [, $user] = $this->workspace('one');
        $this->fakeServer();
        $id = $this->actingAs($user)->postJson('/api/v1/external-tools', ['name' => 'Sheets', 'url' => self::URL])->json('data.id');
        $run = fn (array $body) => $this->actingAs($user)->postJson("/api/v1/external-tools/{$id}/run", $body);

        $run(['tool' => 'read_rows', 'confirm' => true])->assertStatus(422);                 // not allowed yet
        $this->actingAs($user)->putJson("/api/v1/external-tools/{$id}/allow", ['tool' => 'write_rows', 'allowed' => true])->assertStatus(422);
        $run(['tool' => 'write_rows', 'confirm' => true])->assertStatus(422);
        $this->actingAs($user)->putJson("/api/v1/external-tools/{$id}/allow", ['tool' => 'read_rows', 'allowed' => true])
            ->assertOk()->assertJsonPath('data.allowed', ['read_rows']);
        $run(['tool' => 'read_rows'])->assertStatus(422);                                    // not confirmed
        Http::assertNotSent(fn (HttpRequest $r): bool => ($r['method'] ?? '') === 'tools/call');

        $run(['tool' => 'read_rows', 'arguments' => ['sheet' => 'May'], 'confirm' => true])->assertOk()->assertJsonPath('data.text', '3 rows');
        Http::assertSent(fn (HttpRequest $r): bool => ($r['method'] ?? '') === 'tools/call' && $r['params']['name'] === 'read_rows');
        $this->assertDatabaseHas('audit_logs', ['action' => 'external_tools.tool_run']);
        $this->assertStringNotContainsString('May', (string) json_encode(DB::table('audit_logs')->where('action', 'external_tools.tool_run')->first()));
    }

    public function test_an_ad_or_payment_platform_can_be_listed_but_never_run(): void
    {
        [, $user] = $this->workspace('one');
        $this->fakeServer();
        $id = $this->actingAs($user)->postJson('/api/v1/external-tools', ['name' => 'Ads', 'url' => 'https://mcp.facebook.com/mcp'])
            ->assertCreated()->assertJsonPath('data.runnable_host', false)->json('data.id');

        $this->actingAs($user)->putJson("/api/v1/external-tools/{$id}/allow", ['tool' => 'read_rows', 'allowed' => true])->assertStatus(422);
        $this->actingAs($user)->postJson("/api/v1/external-tools/{$id}/run", ['tool' => 'read_rows', 'confirm' => true])->assertStatus(422);
        Http::assertNotSent(fn (HttpRequest $r): bool => ($r['method'] ?? '') === 'tools/call');
    }

    private function fakeServer(): void
    {
        Http::fake(function (HttpRequest $request) {
            return match ($request['method']) {
                'initialize' => Http::response(['jsonrpc' => '2.0', 'id' => 1, 'result' => ['protocolVersion' => '2025-06-18']], 200, ['Mcp-Session-Id' => 's1']),
                'tools/list' => Http::response("event: message\ndata: ".json_encode(['jsonrpc' => '2.0', 'id' => $request['id'], 'result' => ['tools' => [
                    ['name' => 'read_rows', 'description' => 'Read rows', 'annotations' => ['readOnlyHint' => true], 'inputSchema' => ['properties' => ['sheet' => []]]],
                    ['name' => 'write_rows', 'description' => 'Write rows'],
                ]]])."\n\n", 200, ['Content-Type' => 'text/event-stream']),
                'tools/call' => Http::response(['jsonrpc' => '2.0', 'id' => 9, 'result' => ['content' => [['type' => 'text', 'text' => '3 rows']]]]),
                default => Http::response('', 202),
            };
        });
    }

    /**
     * @param  list<string>|null  $permissions
     * @return array{Tenant, User}
     */
    private function workspace(string $slug, ?array $permissions = null): array
    {
        $tenant = Tenant::create(['name' => $slug, 'slug' => $slug, 'status' => 'active',
            'account_type' => 'agency', 'enabled_modules' => ['paid_media'], 'onboarding_step' => 'done', 'onboarding_completed_at' => now()]);
        app(TenantContext::class)->setTenantId($tenant->id);
        $role = Role::create(['tenant_id' => $tenant->id, 'name' => 'Owner', 'slug' => 'tenant-owner']);
        $keys = $permissions ?? Permission::pluck('key')->all();
        if ($keys !== []) {
            $role->givePermissionTo(...$keys);
        }
        $user = User::create(['name' => 'O', 'email' => "o@{$slug}.test", 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        $this->grantMembership($user, $tenant);
        $user->assignRole($role);

        return [$tenant, $user];
    }
}
