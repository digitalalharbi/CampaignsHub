<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Projects\Models\Project;
use App\Domains\Tasks\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/** MCP-WORK-001 — a task is made and changed from the conversation: previewed first, sent once, only by a token made to decide. */
final class McpWorkTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    private User $owner;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        $this->bootFunding();
        $this->owner = $this->owner();
        $this->project = $this->newProject('Launch');
    }

    /** @param array<string, mixed> $body */
    private function token(array $body): string
    {
        $this->travel(61)->seconds();

        return (string) $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude'] + $body)->assertCreated()->json('data.token');
    }

    /** @param array<string, mixed> $params */
    private function rpc(string $token, string $method, array $params = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$token)->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => $method, 'params' => $params]);
    }

    /** @param array<string, mixed> $arguments @return array<string, mixed> */
    private function work(string $token, array $arguments): array
    {
        return (array) json_decode((string) $this->rpc($token, 'tools/call', ['name' => 'change_work', 'arguments' => $arguments])->assertOk()->json('result.content.0.text'), true);
    }

    public function test_a_task_is_previewed_then_created_once_and_shown_to_the_client(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $args = ['action' => 'create_task', 'title' => 'Send the logo', 'project_id' => (string) $this->project->id];

        $preview = $this->work($token, $args);
        $this->assertTrue($preview['preview'] ?? false, (string) json_encode($preview));
        $this->assertSame(0, Task::withoutGlobalScopes()->count(), 'a preview changes nothing');

        $done = $this->work($token, $args + ['confirm_token' => $preview['confirm_token']]);
        $this->assertTrue($done['done'] ?? false, (string) json_encode($done));
        $this->work($token, $args + ['confirm_token' => $preview['confirm_token']]);
        $this->assertSame(1, Task::withoutGlobalScopes()->count(), 'a token is spent once');

        $id = (string) Task::withoutGlobalScopes()->value('id');
        $change = ['action' => 'update_task', 'task_id' => $id, 'client_visible' => true];
        $this->work($token, $change + ['confirm_token' => $this->work($token, $change)['confirm_token']]);
        $this->assertTrue(Task::withoutGlobalScopes()->find($id)->client_visible);
    }

    public function test_a_read_only_token_is_not_offered_it(): void
    {
        $token = $this->token(['read_only' => true]);

        $names = collect($this->rpc($token, 'tools/list')->assertOk()->json('result.tools'))->pluck('name')->all();
        $this->assertNotContains('change_work', $names);
        $this->assertTrue($this->rpc($token, 'tools/call', ['name' => 'change_work', 'arguments' => ['action' => 'create_task', 'title' => 'x']])->json('result.isError'));
        $this->assertSame(0, Task::withoutGlobalScopes()->count());
    }
}
