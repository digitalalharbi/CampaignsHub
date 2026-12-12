<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Billing\Models\Invoice;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Tasks\Models\Task;
use App\Domains\Tenancy\Actions\GrantMembership;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\DTOs\MembershipGrant;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\RequestCatalogSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/** CLIENT-PORTAL-TASKS-001 — a client sees only the tasks marked for them, in their own projects, and only title, state and date. */
final class ClientPortalTasksTest extends TestCase
{
    use RefreshDatabase;

    private array $spa = ['Origin' => 'http://localhost:5173'];

    private Tenant $tenant;

    private ClientWorkspace $workspace;

    private Project $a;

    private Project $b;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RequestCatalogSeeder::class);
        $this->tenant = Tenant::create(['name' => 'Agency', 'slug' => 'agency', 'status' => 'active', 'is_default_portal' => true]);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $this->workspace = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Razzah', 'slug' => 'razzah', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->a = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->workspace->id, 'name' => 'Alpha Brand', 'status' => 'active']);
        $this->b = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->workspace->id, 'name' => 'Bravo Brand', 'status' => 'active']);
        foreach ([[$this->a, 'Alpha campaign'], [$this->b, 'Bravo campaign']] as [$project, $name]) {
            UnifiedCampaign::create(['tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'client_workspace_id' => $this->workspace->id, 'name' => $name, 'objective' => 'conversions', 'status' => 'active']);
            $report = Report::create(['tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'name' => $name.' report', 'type' => 'executive', 'audience' => 'client', 'status' => 'completed']);
            ReportShare::create(['tenant_id' => $this->tenant->id, 'report_id' => $report->id, 'token_hash' => hash('sha256', Str::random(48)), 'allow_download' => true]);
        }
        Invoice::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->workspace->id, 'number' => 'INV-S-1', 'currency' => 'SAR', 'subtotal' => 1, 'tax' => 0, 'total' => 1, 'line_items' => [], 'amount_paid' => 0, 'status' => 'issued']);
    }

    private function user(string $email, ?array $projects): User
    {
        $user = User::create(['name' => 'Client', 'email' => $email, 'password' => 'secret123']);
        app(GrantMembership::class)->execute(new MembershipGrant(
            user: $user, tenant: $this->tenant, portal: Portal::ClientPortal, role: 'client_viewer',
            clientScopeIds: [(string) $this->workspace->id], projectScopeIds: $projects,
        ));

        return $user;
    }

    private function task(Project $project, string $title, bool $shown, string $status = 'new'): void
    {
        Task::create(['tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'client_workspace_id' => $this->workspace->id,
            'title' => $title, 'description' => 'internal note', 'status' => $status, 'client_visible' => $shown]);
    }

    public function test_only_marked_tasks_of_the_users_projects_are_listed_without_internal_text(): void
    {
        $this->task($this->a, 'Send the logo', true);
        $this->task($this->a, 'Internal follow-up', false);
        $this->task($this->a, 'Dropped', true, 'cancelled');
        $this->task($this->b, 'Bravo approval', true);

        $this->actingAs($this->user('a@x.test', [(string) $this->a->id]));
        $res = $this->getJson('/api/v1/client/tasks', $this->spa)->assertOk();

        $this->assertSame(['Send the logo'], array_column($res->json('data.tasks'), 'title'));
        $this->assertSame(['id', 'title', 'done', 'due_date', 'overdue'], array_keys($res->json('data.tasks.0')));
        $this->assertStringNotContainsString('internal note', $res->getContent());

    }

    public function test_a_user_of_the_whole_client_sees_the_marked_tasks_of_every_project(): void
    {
        $this->task($this->a, 'Send the logo', true);
        $this->task($this->b, 'Bravo approval', true);
        $this->actingAs($this->user('all@x.test', null));

        $this->getJson('/api/v1/client/tasks', $this->spa)->assertOk()->assertJsonCount(2, 'data.tasks');
    }

    public function test_nobody_signed_out_reads_tasks_and_an_existing_task_is_hidden(): void
    {
        $this->getJson('/api/v1/client/tasks', $this->spa)->assertUnauthorized();
        $task = Task::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->a->id, 'title' => 'Old', 'status' => 'new']);

        $this->assertFalse($task->refresh()->client_visible);
    }
}
