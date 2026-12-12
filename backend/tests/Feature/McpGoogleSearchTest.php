<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Mcp\GoogleSearchMcpTools;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Providers\GoogleAdsConnector;
use App\Domains\Integrations\Registry\AdvertisingConnectorRegistry;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MCP-GOOGLE-SEARCH-001 — a project's Google Ads keywords, search terms, negatives and spend concentration, read only.
 *
 * Listed to a person who may read campaigns, refused for a project with no Google account, and never changing anything.
 */
final class McpGoogleSearchTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@mcpgs.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);
    }

    /** @param array<string, mixed> $body */
    private function token(array $body, ?User $as = null): string
    {
        // The token page and the MCP door share the person's per-minute allowance; a fresh minute for each token made here.
        $this->travel(61)->seconds();

        return (string) $this->actingAs($as ?? $this->owner, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude'] + $body)->assertCreated()->json('data.token');
    }

    /** @param array<string, mixed> $arguments */
    private function mcp(string $token, string $tool, array $arguments): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => $tool, 'arguments' => ['project_id' => (string) $this->project->id] + $arguments]]);
    }

    /** @return array<string, mixed> */
    private function answer(TestResponse $res): array
    {
        return (array) json_decode((string) $res->assertOk()->json('result.content.0.text'), true);
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    public function test_the_search_read_is_offered_to_a_read_only_token(): void
    {
        $token = $this->token(['read_only' => true]);
        $this->assertContains(GoogleSearchMcpTools::SEARCH, $this->tools($token));
    }

    public function test_a_project_without_a_google_account_is_refused_and_nothing_is_asked_of_google(): void
    {
        $token = $this->token(['read_only' => true]);
        $answer = $this->answer($this->mcp($token, 'get_google_search', ['view' => 'keywords']));
        $this->assertArrayHasKey('error', $answer, json_encode($answer) ?: '');
    }

    public function test_an_unknown_view_and_a_bad_project_id_are_refused(): void
    {
        $token = $this->token(['read_only' => true]);
        $this->assertArrayHasKey('error', $this->answer($this->mcp($token, 'get_google_search', ['view' => 'raw_gaql'])));
        $this->app['auth']->forgetGuards();
        $res = $this->withHeader('Authorization', 'Bearer '.$token)->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => 'get_google_search', 'arguments' => ['project_id' => 'x', 'view' => 'keywords']]]);
        $this->assertArrayHasKey('error', $this->answer($res));
    }

    public function test_the_connector_read_is_a_closed_set_of_views_and_dates(): void
    {
        $connector = app(AdvertisingConnectorRegistry::class)->get('google_ads');
        $this->assertInstanceOf(GoogleAdsConnector::class, $connector);
        $this->expectException(\InvalidArgumentException::class);
        $connector->readSearch('123', 'keywords', '2026-12-01; DROP', '2026-12-10');
    }
}
