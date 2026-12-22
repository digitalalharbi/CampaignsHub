<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Messaging\Models\MessageThread;
use App\Domains\Requests\Models\ExternalRequest;
use App\Domains\Requests\Models\RequestStatus;
use App\Domains\Requests\Models\RequestType;
use App\Domains\Tasks\Models\Task;
use Database\Seeders\RequestCatalogSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\BuildsCeilingFixture;
use Tests\TestCase;

/**
 * SCOPE-DRIVES-PAGE-001 — the client chosen on the top bar narrows the operations lists on the server, with their counts, and never
 * widens what the reader reaches.
 */
final class TopScopeNarrowsListsTest extends TestCase
{
    use BuildsCeilingFixture;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RequestCatalogSeeder::class);
        $this->buildCeilingFixture();
    }

    public function test_a_clients_tasks_include_the_ones_filed_under_its_project_only(): void
    {
        // An alert's task names its project and no client.
        $this->task('from an alert', null, (string) $this->projectA->id);
        $this->task('by hand', (string) $this->clientA->id, null);
        $this->task('a neighbour', (string) $this->clientB->id, (string) $this->projectB->id);

        $res = $this->actingAs($this->owner(), 'sanctum')->getJson('/api/v1/tasks?client_workspace_id='.$this->clientA->id)->assertOk();

        $this->assertEqualsCanonicalizing(['from an alert', 'by hand'], array_column($res->json('data'), 'title'));
        $this->assertSame(2, $res->json('meta.total'));
        $this->assertSame(2, $res->json('meta.counts.open'));
    }

    public function test_requests_and_their_summary_narrow_to_the_client(): void
    {
        $this->externalRequest('REQ-A', (string) $this->clientA->id);
        $this->externalRequest('REQ-B', (string) $this->clientB->id);
        $this->externalRequest('REQ-NONE', null);

        $res = $this->actingAs($this->owner(), 'sanctum')->getJson('/api/v1/app/requests?client_id='.$this->clientA->id)->assertOk();

        $this->assertSame(['REQ-A'], array_column($res->json('data'), 'reference'));
        $this->assertSame(1, $res->json('meta.summary.total'));
    }

    public function test_conversations_narrow_to_the_client(): void
    {
        $this->thread('A', (string) $this->clientA->id);
        $this->thread('B', (string) $this->clientB->id);

        $res = $this->actingAs($this->owner(), 'sanctum')->getJson('/api/v1/messaging/threads?client_workspace_id='.$this->clientA->id)->assertOk();

        $this->assertSame(['A'], array_column($res->json('data'), 'subject'));
    }

    public function test_the_projects_overview_narrows_to_the_client(): void
    {
        $res = $this->actingAs($this->owner(), 'sanctum')->getJson('/api/v1/portfolio/overview?client_id='.$this->clientA->id)->assertOk();

        $this->assertSame(['Project A'], array_column($res->json('data.projects.items'), 'name'));
        $this->assertSame(1, $res->json('data.projects.total'));
    }

    public function test_naming_a_client_beyond_the_ceiling_returns_nothing(): void
    {
        $this->task('theirs', (string) $this->clientA->id, (string) $this->projectA->id);
        $this->externalRequest('REQ-A', (string) $this->clientA->id);
        $this->thread('A', (string) $this->clientA->id);
        $member = $this->scopedTo($this->clientB, ['tasks.view', 'requests.view', 'messaging.view', 'projects.view']);
        $this->actingAs($member, 'sanctum');

        $this->assertSame([], $this->getJson('/api/v1/tasks?client_workspace_id='.$this->clientA->id)->assertOk()->json('data'));
        $this->assertSame([], $this->getJson('/api/v1/app/requests?client_id='.$this->clientA->id)->assertOk()->json('data'));
        $this->assertSame([], $this->getJson('/api/v1/messaging/threads?client_workspace_id='.$this->clientA->id)->assertOk()->json('data'));
        $this->assertSame([], $this->getJson('/api/v1/portfolio/overview?client_id='.$this->clientA->id)->assertOk()->json('data.projects.items'));
    }

    public function test_a_value_that_is_not_an_id_narrows_to_nothing_and_never_fails(): void
    {
        $this->task('mine', (string) $this->clientA->id, null);
        $this->actingAs($this->owner(), 'sanctum');

        $this->assertSame([], $this->getJson('/api/v1/tasks?client_workspace_id=x')->assertOk()->json('data'));
        $this->assertSame([], $this->getJson('/api/v1/app/requests?client_id=x')->assertOk()->json('data'));
        $this->assertSame([], $this->getJson('/api/v1/messaging/threads?client_workspace_id=x')->assertOk()->json('data'));
    }

    private function task(string $title, ?string $clientId, ?string $projectId): void
    {
        Task::create(['tenant_id' => $this->agency->id, 'client_workspace_id' => $clientId, 'project_id' => $projectId, 'title' => $title, 'status' => 'todo', 'priority' => 'normal']);
    }

    private function thread(string $subject, string $clientId): void
    {
        MessageThread::create(['tenant_id' => $this->agency->id, 'client_workspace_id' => $clientId, 'subject' => $subject, 'status' => 'open', 'last_message_at' => now()]);
    }

    private function externalRequest(string $reference, ?string $clientId): void
    {
        ExternalRequest::create([
            'tenant_id' => $this->agency->id, 'reference' => $reference,
            'type_id' => RequestType::query()->firstOrFail()->id,
            'status_id' => RequestStatus::query()->where('key', 'new')->firstOrFail()->id,
            'contact_name' => 'Contact', 'contact_email' => $reference.'@x.test', 'contact_phone' => '+966500000009',
            'client_id' => $clientId, 'submitted_at' => now(),
        ]);
    }
}
