<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Alerts\Models\AlertEvent;
use App\Domains\Alerts\Models\AlertRule;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Tasks\Models\Task;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * OPS-V2-TASKS-SIDE-001 — the side board of the approved tasks design: where the open tasks came from (the same source each card
 * shows), how many each person holds, and what was closed today; counted over the page's filtered scope, never another workspace.
 */
final class TaskBoardTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Project $project;

    private User $owner;

    private User $rashed;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'onboarding_step' => 'done', 'onboarding_completed_at' => now()]);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'P', 'status' => 'active']);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'O', 'slug' => 'o-'.uniqid()]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'Owner Person', 'email' => 'o-'.uniqid().'@a.test', 'password' => 'secret1234', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::App);
        $this->owner->assignRole($role);
        $this->rashed = User::create(['name' => 'Rashed', 'email' => 'r-'.uniqid().'@a.test', 'password' => 'secret1234', 'email_verified_at' => now()]);
    }

    /** @param  array<string, mixed>  $over */
    private function task(array $over = []): Task
    {
        return Task::create(array_merge([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'title' => 'T-'.uniqid(),
            'status' => 'todo', 'priority' => 'high', 'created_by' => $this->owner->id,
        ], $over));
    }

    private function alertOn(Task $task, Tenant $tenant): void
    {
        $rule = AlertRule::withoutGlobalScopes()->create(['tenant_id' => $tenant->id, 'type' => 'roas_drop', 'name' => 'R', 'severity' => 'critical', 'create_task' => true, 'active' => true]);
        AlertEvent::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id, 'rule_id' => $rule->id, 'type' => 'spend_spike', 'dedup_key' => 'k-'.uniqid(),
            'status' => 'open', 'severity' => 'critical', 'task_id' => $task->id, 'context' => ['title' => 'Spend jumped'],
        ]);
    }

    /** @return array<string, mixed> */
    private function board(string $query = ''): array
    {
        return (array) $this->actingAs($this->owner, 'sanctum')->getJson('/api/v1/tasks?per_page=1'.$query)->assertOk()->json('meta.board');
    }

    public function test_the_ring_counts_open_tasks_by_the_source_each_card_shows(): void
    {
        $this->alertOn($this->task(), $this->tenant);
        $this->task(['meta' => ['source' => 'alert', 'alert_type' => 'budget_risk']]);
        $this->task(['meta' => ['source' => 'delivery', 'delivery_pack_id' => 'gone']]);
        $this->task();
        $this->task();
        // Done and cancelled tasks are not open: not on the ring.
        $this->alertOn($this->task(['status' => 'completed']), $this->tenant);
        $this->task(['status' => 'cancelled']);
        // An alert of ANOTHER workspace that names this task does not make it an alert task (TaskSources says «manual» too).
        $other = Tenant::create(['name' => 'B', 'slug' => 'b-'.uniqid(), 'status' => 'active']);
        $this->alertOn($this->task(['title' => 'mine']), $other);

        $this->assertSame(['manual' => 3, 'alert' => 2, 'delivery' => 1], $this->board()['sources']);
    }

    public function test_each_person_holds_their_open_tasks_and_unassigned_ones_have_no_name(): void
    {
        $this->task(['assignee_id' => $this->rashed->id]);
        $this->task(['assignee_id' => $this->rashed->id]);
        $this->task(['assignee_id' => $this->owner->id]);
        $this->task(['assignee_id' => $this->owner->id, 'status' => 'completed']);
        $this->task();

        $this->assertSame([
            ['id' => $this->rashed->id, 'name' => 'Rashed', 'n' => 2],
            ['id' => $this->owner->id, 'name' => 'Owner Person', 'n' => 1],
            ['id' => null, 'name' => null, 'n' => 1],
        ], collect($this->board()['owners'])->sortByDesc('n')->values()->sortBy(fn ($o) => $o['id'] === null ? 1 : 0)->values()->all());
    }

    public function test_closed_today_is_the_riyadh_day_and_names_the_holder_not_a_closer(): void
    {
        // 00:30 in Riyadh is 21:30 the evening before in UTC: a task completed at 21:15 UTC was closed yesterday in Riyadh.
        Carbon::setTestNow(Carbon::parse('2026-12-24 00:30:00', 'Asia/Riyadh'));
        $yesterday = $this->task(['status' => 'completed', 'assignee_id' => $this->rashed->id]);
        Task::query()->whereKey($yesterday->id)->update(['updated_at' => Carbon::parse('2026-12-23 23:59:00', 'Asia/Riyadh')->utc()]);
        $today = $this->task(['status' => 'completed', 'assignee_id' => $this->rashed->id, 'title' => 'Sent the weekly summary']);
        Task::query()->whereKey($today->id)->update(['updated_at' => Carbon::parse('2026-12-24 00:10:00', 'Asia/Riyadh')->utc()]);
        $this->task(['status' => 'todo']);

        $closed = $this->board()['closed_today'];
        $this->assertSame(1, $closed['n']);
        $this->assertSame([['id' => (string) $today->id, 'title' => 'Sent the weekly summary', 'holder' => 'Rashed']], $closed['items']);
        Carbon::setTestNow();
    }

    public function test_the_board_follows_the_pages_filters(): void
    {
        $this->task(['assignee_id' => $this->rashed->id, 'title' => 'budget review']);
        $this->task(['assignee_id' => $this->owner->id, 'title' => 'weekly summary']);

        $board = $this->board('&q=budget');
        $this->assertSame(['manual' => 1], $board['sources']);
        $this->assertSame([['id' => $this->rashed->id, 'name' => 'Rashed', 'n' => 1]], $board['owners']);
    }
}
