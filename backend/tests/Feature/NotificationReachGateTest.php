<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Notifications\Models\AppNotification;
use App\Domains\Notifications\Services\NotificationDispatcher;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Actions\GrantMembership;
use App\Domains\Tenancy\DTOs\MembershipGrant;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * NOTIFY-REACH-GATE-001 — the dispatcher itself refuses a notification about a project outside the recipient's reach.
 */
final class NotificationReachGateTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $agency;

    private Project $mine;

    private Project $other;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->agency = Tenant::create(['name' => 'Reach Agency', 'slug' => 'reach-agency', 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->agency->id);
        $a = ClientWorkspace::create(['tenant_id' => $this->agency->id, 'name' => 'A', 'slug' => 'a-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $b = ClientWorkspace::create(['tenant_id' => $this->agency->id, 'name' => 'B', 'slug' => 'b-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->mine = Project::create(['tenant_id' => $this->agency->id, 'client_workspace_id' => $a->id, 'name' => 'Mine', 'status' => 'active']);
        $this->other = Project::create(['tenant_id' => $this->agency->id, 'client_workspace_id' => $b->id, 'name' => 'Other', 'status' => 'active']);
    }

    /** @param list<string> $clientIds */
    private function member(string $email, array $permissions, array $clientIds = []): User
    {
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123', 'email_verified_at' => now()]);
        $role = Role::create(['tenant_id' => $this->agency->id, 'name' => 'R', 'slug' => 'r-'.uniqid()]);
        $role->givePermissionTo(...$permissions);
        $user->assignRole($role);
        app(GrantMembership::class)->execute(new MembershipGrant(user: $user, tenant: $this->agency, portal: Portal::Agency, role: 'member'));
        if ($clientIds !== []) {
            $membership = Membership::query()->where('user_id', $user->id)->where('tenant_id', $this->agency->id)->firstOrFail();
            foreach ($clientIds as $clientId) {
                $membership->scopes()->create(['scope_type' => 'client_workspace', 'scope_id' => $clientId]);
            }
        }

        return $user;
    }

    private function send(User $to, Project $project): ?AppNotification
    {
        return app(NotificationDispatcher::class)->dispatch([
            'tenant_id' => (string) $this->agency->id, 'user_id' => $to->id, 'type' => 'budget_risk', 'title' => 'Budget',
            'project_id' => (string) $project->id, 'client_workspace_id' => (string) $project->client_workspace_id,
            // Two projects, one title: without this the second send is collapsed by the dedup window before the gate is reached.
            'dedup_extra' => (string) $project->id,
        ]);
    }

    public function test_a_member_scoped_to_one_client_is_never_told_about_another_clients_project(): void
    {
        $pm = $this->member('pm@reach.test', ['projects.view', 'projects.view.all', 'budget.view'], [(string) $this->mine->client_workspace_id]);

        $this->assertNotNull($this->send($pm, $this->mine));
        $this->assertNull($this->send($pm, $this->other));
        $this->assertSame(0, AppNotification::query()->where('user_id', $pm->id)->where('project_id', $this->other->id)->count());
        $this->assertDatabaseHas('notification_deliveries', ['status' => 'refused_out_of_reach']);
    }

    public function test_a_member_with_every_client_is_told_about_any_project(): void
    {
        $admin = $this->member('admin@reach.test', ['projects.view', 'projects.view.all', 'clients.view_all']);

        $this->assertNotNull($this->send($admin, $this->mine));
        $this->assertNotNull($this->send($admin, $this->other));
    }

    public function test_somebody_outside_the_workspace_is_told_nothing(): void
    {
        $stranger = User::create(['name' => 'x', 'email' => 'x@reach.test', 'password' => 'secret123', 'email_verified_at' => now()]);

        $this->assertNull($this->send($stranger, $this->mine));
    }
}
