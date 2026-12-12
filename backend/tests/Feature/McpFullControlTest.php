<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Agents\Mcp\ActionMcpTools;
use App\Domains\Tasks\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/** MCP-FULL-001 — the person's own actions from the conversation: found, read, previewed then sent; never past their rights. */
final class McpFullControlTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->bootFunding();
        $this->owner = $this->owner();
    }

    /** @param array<string, mixed> $body */
    private function token(array $body, ?User $user = null): string
    {
        $this->travel(61)->seconds();
        $this->app['auth']->forgetGuards();

        return (string) $this->actingAs($user ?? $this->owner, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude'] + $body)->assertCreated()->json('data.token');
    }

    /** @param array<string, mixed> $params */
    private function rpc(string $token, string $method, array $params = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$token)->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => $method, 'params' => $params]);
    }

    /** @param array<string, mixed> $arguments @return array<string, mixed> */
    private function tool(string $token, string $name, array $arguments): array
    {
        return (array) json_decode((string) $this->rpc($token, 'tools/call', ['name' => $name, 'arguments' => $arguments])->assertOk()->json('result.content.0.text'), true);
    }

    public function test_the_catalogue_covers_the_product_and_leaves_the_refused_out(): void
    {
        $catalogue = app(ActionMcpTools::class)->catalogue();

        $this->assertGreaterThan(300, count($catalogue));
        $this->assertContains('POST tasks', $catalogue);
        foreach ($catalogue as $action) {
            $this->assertDoesNotMatchRegularExpression('#^DELETE | (admin|auth|me|payments|external-tools)/#', $action);
        }
    }

    public function test_a_read_answers_at_once_and_a_change_is_previewed_then_sent_once(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $args = ['action' => 'POST tasks', 'values' => ['title' => 'From the chat']];

        $preview = $this->tool($token, 'run_action', $args);
        $this->assertTrue($preview['preview'] ?? false, (string) json_encode($preview));
        $this->assertSame(0, Task::withoutGlobalScopes()->count());

        $done = $this->tool($token, 'run_action', $args + ['confirm_token' => $preview['confirm_token']]);
        $this->assertTrue($done['done'] ?? false, (string) json_encode($done));
        $this->assertSame(1, Task::withoutGlobalScopes()->count());

        $list = $this->tool($token, 'run_action', ['action' => 'GET tasks']);
        $this->assertStringContainsString('From the chat', (string) json_encode($list));
    }

    public function test_a_read_only_connection_reads_and_cannot_change(): void
    {
        $token = $this->token(['read_only' => true]);

        $found = $this->tool($token, 'find_actions', ['search' => 'tasks']);
        $this->assertFalse($found['can_change']);
        $this->assertNotContains('POST tasks', $found['actions']);
        $this->assertArrayHasKey('data', $this->tool($token, 'run_action', ['action' => 'GET tasks']));
        $this->assertArrayHasKey('error', $this->tool($token, 'run_action', ['action' => 'POST tasks', 'values' => ['title' => 'x']]));
        $this->assertSame(0, Task::withoutGlobalScopes()->count());
    }

    public function test_the_route_still_refuses_what_the_person_may_not_do(): void
    {
        $limited = $this->userWith(['clients.view']);
        $token = $this->token(['read_only' => false, 'decide' => true], $limited);
        $args = ['action' => 'POST tasks', 'values' => ['title' => 'x']];

        $preview = $this->tool($token, 'run_action', $args);
        $out = $this->tool($token, 'run_action', $args + ['confirm_token' => $preview['confirm_token'] ?? '']);

        $this->assertArrayHasKey('error', $out);
        $this->assertSame(0, Task::withoutGlobalScopes()->count());
    }
}
