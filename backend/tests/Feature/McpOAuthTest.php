<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * MCP-OAUTH-001 — the whole «Add custom connector» path: discovery, self-registration, the person's «سماح», the code with
 * PKCE, the token that then reads the person's own projects, and a refresh that rotates.
 */
final class McpOAuthTest extends TestCase
{
    use RefreshDatabase;

    private const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a', 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@oauth.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose Avenue', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);
    }

    private function challenge(string $verifier): string
    {
        return rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
    }

    private function register(): string
    {
        return (string) $this->postJson('/api/v1/mcp/oauth/register', ['client_name' => 'Claude', 'redirect_uris' => [self::REDIRECT]])
            ->assertCreated()->assertJsonPath('token_endpoint_auth_method', 'none')->json('client_id');
    }

    /** @return array{0: string, 1: string} code and verifier */
    private function approve(string $clientId): array
    {
        $verifier = str_repeat('v', 64);
        $redirect = $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/mcp/oauth/approve', [
            'client_id' => $clientId, 'redirect_uri' => self::REDIRECT, 'code_challenge' => $this->challenge($verifier),
            'code_challenge_method' => 'S256', 'state' => 'xyz',
        ])->assertOk()->json('redirect');
        $this->assertStringStartsWith(self::REDIRECT.'?', $redirect);
        parse_str((string) parse_url($redirect, PHP_URL_QUERY), $query);
        $this->assertSame('xyz', $query['state']);
        $this->app['auth']->forgetGuards();

        return [(string) $query['code'], $verifier];
    }

    public function test_a_refused_request_names_where_to_sign_in_and_discovery_answers(): void
    {
        $this->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])
            ->assertUnauthorized()
            ->assertHeader('WWW-Authenticate', 'Bearer resource_metadata="https://mcp.campaignshub.io/.well-known/oauth-protected-resource"');

        $this->getJson('/api/v1/mcp/oauth/protected-resource')->assertOk()
            ->assertJsonPath('resource', 'https://mcp.campaignshub.io')
            ->assertJsonPath('authorization_servers.0', 'https://mcp.campaignshub.io');
        $this->getJson('/api/v1/mcp/oauth/metadata')->assertOk()
            ->assertJsonPath('authorization_endpoint', 'https://mcp.campaignshub.io/authorize')
            ->assertJsonPath('code_challenge_methods_supported', ['S256']);
    }

    public function test_the_whole_connection_reads_the_persons_projects_and_refresh_rotates(): void
    {
        $clientId = $this->register();

        $this->get('/api/v1/mcp/oauth/authorize?'.http_build_query([
            'response_type' => 'code', 'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
            'code_challenge' => $this->challenge('x'), 'code_challenge_method' => 'S256', 'state' => 's',
        ]))->assertRedirectContains('/oauth/mcp?');
        $this->getJson('/api/v1/mcp/oauth/clients/'.$clientId)->assertOk()->assertJsonPath('name', 'Claude');

        [$code, $verifier] = $this->approve($clientId);
        $tokens = $this->post('/api/v1/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $code, 'code_verifier' => $verifier,
            'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
        ])->assertOk()->assertJsonPath('token_type', 'Bearer')->json();

        $text = $this->withHeader('Authorization', 'Bearer '.$tokens['access_token'])
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => 'list_projects', 'arguments' => []]])
            ->assertOk()->json('result.content.0.text');
        $this->assertStringContainsString((string) $this->project->id, (string) $text);

        // The code is single-use. (The connector's own Bearer is dropped first: on /token it would be refused, MCP-SCOPE-001.)
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();
        $this->post('/api/v1/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $code, 'code_verifier' => $verifier,
            'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
        ])->assertStatus(400)->assertJsonPath('error', 'invalid_grant');

        // A refresh gives a new pair; the old refresh token is spent.
        $this->app['auth']->forgetGuards();
        $next = $this->post('/api/v1/mcp/oauth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $tokens['refresh_token'], 'client_id' => $clientId])
            ->assertOk()->json();
        $this->assertNotSame($tokens['refresh_token'], $next['refresh_token']);
        $this->post('/api/v1/mcp/oauth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $tokens['refresh_token'], 'client_id' => $clientId])
            ->assertStatus(400);

        // The connection is listed under «ربط MCP» by the app's name, and revocable there.
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();
        $names = collect($this->actingAs($this->owner, 'sanctum')->getJson('/api/v1/me/mcp-tokens')->assertOk()->json('data.tokens'))->pluck('name')->all();
        $this->assertSame(['Claude'], $names);
    }

    /** MCP-CONSENT-REDIRECT-001 — the consent page learns whether ITS return address was registered, never a guess. */
    public function test_the_client_lookup_confirms_only_a_registered_return_address(): void
    {
        $clientId = $this->register();

        $this->getJson('/api/v1/mcp/oauth/clients/'.$clientId.'?'.http_build_query(['redirect_uri' => self::REDIRECT]))
            ->assertOk()->assertJsonPath('redirect_ok', true)->assertJsonPath('redirect_host', parse_url(self::REDIRECT, PHP_URL_HOST));
        $this->getJson('/api/v1/mcp/oauth/clients/'.$clientId.'?'.http_build_query(['redirect_uri' => 'javascript:alert(1)//']))
            ->assertOk()->assertJsonPath('redirect_ok', false)->assertJsonPath('redirect_host', null);
        $this->getJson('/api/v1/mcp/oauth/clients/'.$clientId)->assertOk()->assertJsonPath('redirect_ok', false);
    }

    public function test_a_wrong_verifier_burns_the_code_and_a_foreign_redirect_is_refused(): void
    {
        $clientId = $this->register();
        [$code] = $this->approve($clientId);

        $this->post('/api/v1/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $code, 'code_verifier' => 'wrong',
            'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
        ])->assertStatus(400)->assertJsonPath('error', 'invalid_grant');

        $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/mcp/oauth/approve', [
            'client_id' => $clientId, 'redirect_uri' => 'https://evil.example/cb', 'code_challenge' => $this->challenge(str_repeat('v', 64)),
            'code_challenge_method' => 'S256',
        ])->assertStatus(422);
        $this->postJson('/api/v1/mcp/oauth/register', ['client_name' => 'X', 'redirect_uris' => ['http://evil.example/cb']])
            ->assertStatus(400)->assertJsonPath('error', 'invalid_redirect_uri');
    }

    /** @return array{access_token: string} */
    private function connect(): array
    {
        $clientId = $this->register();
        [$code, $verifier] = $this->approve($clientId);

        return $this->post('/api/v1/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $code, 'code_verifier' => $verifier,
            'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
        ])->assertOk()->json();
    }

    public function test_a_connector_token_opens_the_mcp_door_and_no_other(): void
    {
        $tokens = $this->connect();
        $this->app['auth']->forgetGuards();

        // MCP-SCOPE-001 — the same token on the REST API is refused, read or write.
        $this->withHeader('Authorization', 'Bearer '.$tokens['access_token'])->getJson('/api/v1/me/mcp-tokens')->assertForbidden();
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$tokens['access_token'])->getJson('/api/v1/projects')->assertForbidden();
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$tokens['access_token'])
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk();
    }

    public function test_a_connection_answers_from_the_workspace_it_was_approved_in_only(): void
    {
        $other = Tenant::create(['name' => 'B', 'slug' => 'b', 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $other->id);
        $role = Role::create(['tenant_id' => $other->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->grantMembership($this->owner, $other, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $other->id, 'name' => 'Other Client', 'slug' => 'other', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $foreign = Project::create(['tenant_id' => $other->id, 'client_workspace_id' => $client->id, 'name' => 'Other', 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->id);

        // Two statements, the old default cleared first: one CASE update meets the unique «one default per user» index row by row, in
        // whatever order Postgres visits the rows, and failed on CI when it reached the new default before the old one.
        $default = function (string $tenantId): void {
            DB::table('memberships')->where('user_id', $this->owner->id)->update(['is_default' => false]);
            DB::table('memberships')->where('user_id', $this->owner->id)->where('tenant_id', $tenantId)->update(['is_default' => true]);
        };

        // Approved while working in A…
        $default((string) $this->tenant->id);
        $tokens = $this->connect();

        // …then the person makes B their default. The connection still answers from A, and never shows B.
        $default((string) $other->id);
        $this->app['auth']->forgetGuards();
        $text = (string) $this->withHeader('Authorization', 'Bearer '.$tokens['access_token'])
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => 'list_projects', 'arguments' => []]])
            ->assertOk()->json('result.content.0.text');
        $this->assertStringContainsString((string) $this->project->id, $text);
        $this->assertStringNotContainsString((string) $foreign->id, $text);

        // Asking for B's project by id is refused too.
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$tokens['access_token'])
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 2, 'method' => 'tools/call', 'params' => ['name' => 'list_campaigns', 'arguments' => ['project_id' => (string) $foreign->id]]])
            ->assertOk()->assertJsonPath('result.isError', true);
    }

    /** MCP-PLATFORM-SCOPE-001 — platform staff connect only with an authenticator app and its code (McpPlatformOwnerTest). */
    public function test_platform_staff_without_an_authenticator_cannot_approve_a_connector(): void
    {
        $clientId = $this->register();
        $staff = User::create(['name' => 's', 'email' => 's@oauth.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $staff->forceFill(['is_platform_admin' => true])->save();

        $this->actingAs($staff, 'sanctum')->postJson('/api/v1/mcp/oauth/approve', [
            'client_id' => $clientId, 'redirect_uri' => self::REDIRECT, 'code_challenge' => $this->challenge(str_repeat('v', 64)),
            'code_challenge_method' => 'S256',
        ])->assertStatus(422)->assertJsonPath('errors.two_step.0', 'two_step_required');
        $this->assertSame(0, DB::table('mcp_oauth_codes')->count());
    }

    /** MCP-ANALYTICS-001 — a refresh keeps the grant's own scope: an old grant keeps proposals, a new one is read-only. */
    public function test_refresh_keeps_the_grants_own_scope(): void
    {
        $clientId = $this->register();
        [$code, $verifier] = $this->approve($clientId);
        $new = $this->post('/api/v1/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $code, 'code_verifier' => $verifier, 'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
        ])->assertOk()->json();

        // A grant that existed before the scope did: its row says read_only = false (the column default).
        $oldRefresh = 'old-refresh-token';
        $legacy = $this->owner->createToken('mcp:Claude', ['mcp', 'membership:'.$this->owner->memberships()->first()->getKey()]);
        DB::table('mcp_oauth_refresh_tokens')->insert([
            'token_hash' => hash('sha256', $oldRefresh), 'client_id' => $clientId, 'user_id' => $this->owner->getKey(),
            'access_token_id' => $legacy->accessToken->getKey(), 'membership_id' => $this->owner->memberships()->first()->getKey(),
            'expires_at' => now()->addDays(30), 'created_at' => now(), 'updated_at' => now(),
        ]);

        $names = function (string $access): array {
            $this->flushHeaders();
            $this->app['auth']->forgetGuards();

            return array_column($this->withHeader('Authorization', 'Bearer '.$access)->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'), 'name');
        };
        $refresh = function (string $token) use ($clientId): string {
            $this->flushHeaders();
            $this->app['auth']->forgetGuards();

            return (string) $this->post('/api/v1/mcp/oauth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $token, 'client_id' => $clientId])->assertOk()->json('access_token');
        };

        $this->assertNotContains('propose_change', $names($new['access_token']));
        $this->assertNotContains('propose_change', $names($refresh($new['refresh_token'])));
        $this->assertContains('propose_change', $names($refresh($oldRefresh)));
    }

    /** MCP-SUMMARY-001 — the page says what each connection lists and why the rest is not offered; raising it changes both. */
    public function test_the_connection_list_says_how_many_tools_and_why_not(): void
    {
        $clientId = $this->register();
        [$code, $verifier] = $this->approve($clientId);
        $this->post('/api/v1/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $code, 'code_verifier' => $verifier, 'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
        ])->assertOk();
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();

        $before = $this->actingAs($this->owner, 'sanctum')->getJson('/api/v1/me/mcp-tokens')->assertOk()->json('data.tokens.0');
        $this->assertGreaterThan(0, $before['summary']['tools_offered']);
        $this->assertContains('read_only', array_column($before['summary']['restrictions'], 'key'));

        $this->putJson('/api/v1/me/mcp-tokens/'.$before['id'].'/access', ['access' => 'full'])->assertOk();
        $after = $this->getJson('/api/v1/me/mcp-tokens')->assertOk()->json('data.tokens.0');
        $this->assertGreaterThan($before['summary']['tools_offered'], $after['summary']['tools_offered']);
        $this->assertNotContains('read_only', array_column($after['summary']['restrictions'], 'key'));
        $this->assertNotSame($before['summary']['catalogue_version'], $after['summary']['catalogue_version']);
    }

    /**
     * MCP-TIER-001 — a connection made read only (or before full control existed) is raised from the signed-in page, on the
     * same connection: its next refresh lists the full set, and an access token alone can never raise itself.
     */
    public function test_the_person_raises_a_connection_without_removing_the_app(): void
    {
        $clientId = $this->register();
        [$code, $verifier] = $this->approve($clientId);
        $grant = $this->post('/api/v1/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $code, 'code_verifier' => $verifier, 'client_id' => $clientId, 'redirect_uri' => self::REDIRECT,
        ])->assertOk()->json();
        $names = function (string $access): array {
            $this->flushHeaders();
            $this->app['auth']->forgetGuards();

            return array_column($this->withHeader('Authorization', 'Bearer '.$access)->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'), 'name');
        };
        $this->assertNotContains('change_budget', $names($grant['access_token']));

        // The access token itself cannot raise its own tier.
        $id = (string) $this->owner->tokens()->where('name', 'like', 'mcp:%')->firstOrFail()->getKey();
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$grant['access_token'])->putJson('/api/v1/me/mcp-tokens/'.$id.'/access', ['access' => 'full'])->assertForbidden();

        $this->flushHeaders();
        $this->app['auth']->forgetGuards();
        $this->actingAs($this->owner, 'sanctum')->putJson('/api/v1/me/mcp-tokens/'.$id.'/access', ['access' => 'full'])
            ->assertOk()->assertJsonPath('data.tokens.0.full', true);
        $this->assertSame(1, DB::table('mcp_oauth_refresh_tokens')->where('full_access', true)->where('read_only', false)->count());

        $this->flushHeaders();
        $this->app['auth']->forgetGuards();
        $next = (string) $this->post('/api/v1/mcp/oauth/token', ['grant_type' => 'refresh_token', 'refresh_token' => $grant['refresh_token'], 'client_id' => $clientId])->assertOk()->json('access_token');
        $this->assertContains('change_budget', $names($next));
    }
}
