<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Notifications\Followup\FollowupTasks;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/**
 * MCP-FOLLOWUP-001 — the morning brief and the follow-up tasks from the conversation, and one task snoozed or closed, through the
 * follow-up page's own routes.
 *
 * A task is snoozed or closed by previewing first and sending once with the preview's token; only a token made to decide holds it.
 */
final class McpFollowupTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    private User $owner;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-11-15 09:00:00', 'UTC'));
        $this->bootFunding();
        $this->owner = $this->owner();
        $this->project = $this->newProject('Launch');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    /** @param array<string, mixed> $body */
    private function token(array $body): string
    {
        // The token page and the MCP door share the person's per-minute allowance; a fresh minute for each token made here.
        $this->travel(61)->seconds();

        return (string) $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude'] + $body)->assertCreated()->json('data.token');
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

    private function openTask(): string
    {
        $task = app(FollowupTasks::class)->open((string) $this->tenant->id, 'set_budget', (string) $this->project->id);
        $this->assertNotNull($task, 'the follow-up plan key is on for the workspace');

        return (string) $task->getKey();
    }

    public function test_the_tasks_and_the_brief_are_read_from_the_conversation(): void
    {
        $id = $this->openTask();
        $token = $this->token(['read_only' => true]);
        $this->assertContains('get_followup', $this->tools($token));

        $out = $this->answer($this->mcp($token, 'get_followup', ['view' => 'tasks']));
        $this->assertSame('tasks', $out['view']);
        $this->assertSame([$id], array_column($out['tasks'], 'id'));
        $this->assertSame((string) $this->project->id, $out['tasks'][0]['project_id']);
        $this->assertArrayNotHasKey('params', $out['tasks'][0], 'the task as the page shows it, not its internal parameters');
        $this->assertSame(1, $out['counts']['open']);

        $one = $this->answer($this->mcp($token, 'get_followup', ['view' => 'task', 'task_id' => $id]));
        $this->assertSame($id, $one['task']['id']);
        $this->assertSame('opened', $one['task']['history'][0]['action']);

        $brief = $this->answer($this->mcp($token, 'get_followup', []));
        $this->assertSame('brief', $brief['view']);
        $this->assertArrayHasKey('brief', $brief);
    }

    public function test_an_unknown_view_or_a_missing_task_is_refused_with_what_to_send(): void
    {
        $token = $this->token(['read_only' => true]);

        $this->assertStringContainsString('view is one of', (string) $this->answer($this->mcp($token, 'get_followup', ['view' => 'everything']))['error']);
        $this->assertStringContainsString('needs task_id', (string) $this->answer($this->mcp($token, 'get_followup', ['view' => 'task']))['error']);
    }

    public function test_a_change_is_offered_and_run_only_to_a_token_made_to_decide(): void
    {
        $id = $this->openTask();
        $proposing = $this->token(['read_only' => false]);
        $this->assertNotContains('change_followup', $this->tools($proposing));
        $this->assertTrue($this->mcp($proposing, 'change_followup', ['action' => 'close', 'task_id' => $id])->json('result.isError'));

        $deciding = $this->token(['read_only' => false, 'decide' => true]);
        $this->assertContains('change_followup', $this->tools($deciding));
    }

    public function test_a_snooze_preview_changes_nothing_and_the_token_sends_it_once(): void
    {
        $id = $this->openTask();
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $preview = $this->answer($this->mcp($token, 'change_followup', ['action' => 'snooze', 'task_id' => $id, 'preset' => 'tomorrow']));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');
        $this->assertSame('tomorrow', $preview['will_send']['values']['preset']);
        $this->assertSame('open', $preview['record_now']['status']);
        $this->assertSame('open', $this->answer($this->mcp($token, 'get_followup', ['view' => 'task', 'task_id' => $id]))['task']['status']);

        $done = $this->answer($this->mcp($token, 'change_followup', ['action' => 'snooze', 'task_id' => $id, 'preset' => 'tomorrow', 'confirm_token' => $preview['confirm_token']]));
        $this->assertTrue($done['done'] ?? false, json_encode($done) ?: '');
        $this->assertSame('snoozed', $done['result']['status']);
        $this->assertSame('snoozed', $this->answer($this->mcp($token, 'get_followup', ['view' => 'task', 'task_id' => $id]))['task']['status']);

        $again = $this->answer($this->mcp($token, 'change_followup', ['action' => 'snooze', 'task_id' => $id, 'preset' => 'tomorrow', 'confirm_token' => $preview['confirm_token']]));
        $this->assertStringContainsString('changed since the preview', (string) ($again['error'] ?? ''), 'the same approval cannot send twice: the task moved, so the token no longer fits');
    }

    public function test_a_close_names_why_and_a_snooze_without_a_preset_is_refused(): void
    {
        $id = $this->openTask();
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $this->assertStringContainsString('needs preset', (string) $this->answer($this->mcp($token, 'change_followup', ['action' => 'snooze', 'task_id' => $id]))['error']);

        $preview = $this->answer($this->mcp($token, 'change_followup', ['action' => 'close', 'task_id' => $id, 'why' => 'handled by phone']));
        $done = $this->answer($this->mcp($token, 'change_followup', ['action' => 'close', 'task_id' => $id, 'why' => 'handled by phone', 'confirm_token' => $preview['confirm_token']]));

        $this->assertTrue($done['done'] ?? false, json_encode($done) ?: '');
        $this->assertSame('done', $done['result']['status']);
        $this->assertSame('manual', $done['result']['closed_how']);
    }
}
