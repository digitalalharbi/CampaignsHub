<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Tasks\Models\Task;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * OPS-V2-TASK-REQUIRED-001 — a task states what it must deliver («المطلوب»), kept in `meta` beside what the creating
 * code wrote there, and read back as `required_outcome`.
 */
final class TaskRequiredOutcomeTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Project $project;

    private User $owner;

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
    }

    public function test_a_new_task_keeps_what_it_must_deliver(): void
    {
        $id = $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/tasks', ['title' => 'Set the Snapchat cap', 'required_outcome' => '  حد 7,750 ر.س  '])
            ->assertCreated()
            ->json('data.id');

        $task = Task::withoutGlobalScopes()->findOrFail($id);
        $this->assertSame(['required' => 'حد 7,750 ر.س'], $task->meta);
        $this->assertSame('حد 7,750 ر.س', $this->actingAs($this->owner, 'sanctum')->getJson('/api/v1/tasks?per_page=50')->assertOk()->json('data.0.required_outcome'));
    }

    public function test_editing_it_keeps_the_rest_of_meta_and_an_empty_value_removes_it(): void
    {
        $task = Task::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'title' => 'T', 'status' => 'todo', 'priority' => 'high',
            'created_by' => $this->owner->id, 'meta' => ['source' => 'alert', 'alert_type' => 'spend_spike'],
        ]);

        $this->actingAs($this->owner, 'sanctum')->patchJson("/api/v1/tasks/{$task->id}", ['required_outcome' => 'SAR بدل USD'])
            ->assertOk()->assertJsonPath('data.required_outcome', 'SAR بدل USD');
        $this->assertSameKeysAndValues(['source' => 'alert', 'alert_type' => 'spend_spike', 'required' => 'SAR بدل USD'], $task->fresh()->meta);

        $this->actingAs($this->owner, 'sanctum')->patchJson("/api/v1/tasks/{$task->id}", ['status' => 'in_progress'])->assertOk();
        $this->assertSame('SAR بدل USD', $task->fresh()->meta['required'], 'a change that does not send it leaves it alone');

        $this->actingAs($this->owner, 'sanctum')->patchJson("/api/v1/tasks/{$task->id}", ['required_outcome' => ''])
            ->assertOk()->assertJsonPath('data.required_outcome', null);
        $this->assertSameKeysAndValues(['source' => 'alert', 'alert_type' => 'spend_spike'], $task->fresh()->meta);
    }

    public function test_it_is_short_and_a_task_without_it_reads_null(): void
    {
        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/tasks', ['title' => 'T', 'required_outcome' => str_repeat('a', 121)])
            ->assertStatus(422);

        $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/tasks', ['title' => 'Plain'])->assertCreated()
            ->assertJsonPath('data.required_outcome', null);
    }

    /**
     * `meta` is a jsonb column: Postgres keeps an object's keys in its own order (shorter keys
     * first), not the order they were written in. What is kept is what matters, not the order.
     *
     * @param  array<string, mixed>  $expected
     * @param  mixed  $actual
     */
    private function assertSameKeysAndValues(array $expected, $actual): void
    {
        $this->assertIsArray($actual);
        ksort($expected);
        ksort($actual);
        $this->assertSame($expected, $actual);
    }
}
