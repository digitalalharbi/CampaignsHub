<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Role;
use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Domains\Identity\Support\WorkspaceTwoStep;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** TWO-STEP-WORKSPACE-REQUIRE-001 — off by default, owner only, seven days' grace, and never a locked door without a key. */
final class WorkspaceTwoStepTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private User $member;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'W', 'slug' => 'w', 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->id);
        $this->owner = $this->person('o@w.test', WorkspaceRolePresets::OWNER);
        $this->member = $this->person('m@w.test', 'viewer-w');
    }

    private function person(string $email, string $slug): User
    {
        $role = Role::firstOrCreate(['tenant_id' => $this->tenant->id, 'slug' => $slug], ['name' => $slug]);
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123']);
        $this->grantMembership($user, $this->tenant);
        $user->assignRole($role);

        return $user;
    }

    private function enrol(User $user): void
    {
        $user->forceFill(['two_factor_enabled' => true, 'two_factor_email_enabled_at' => now(), 'two_factor_recovery_codes' => ['x']])->save();
    }

    private function switchOn(): void
    {
        $this->enrol($this->owner);
        $this->actingAs($this->owner, 'sanctum')->withSession(['two_factor.passed' => true])
            ->putJson('/api/v1/me/two-factor/workspace', ['required' => true])->assertOk()->assertJsonPath('data.required', true);
    }

    public function test_it_is_off_until_the_owner_switches_it_on_and_only_an_enrolled_owner_may(): void
    {
        $this->actingAs($this->member, 'sanctum')->getJson('/api/v1/me/two-factor/workspace')
            ->assertOk()->assertJsonPath('data.required', false)->assertJsonPath('data.can_change', false)->assertJsonPath('data.deadline', null);
        $this->actingAs($this->member, 'sanctum')->putJson('/api/v1/me/two-factor/workspace', ['required' => true])->assertStatus(403);
        $this->actingAs($this->owner, 'sanctum')->putJson('/api/v1/me/two-factor/workspace', ['required' => true])->assertStatus(422);
        $this->assertNull($this->tenant->refresh()->two_factor_required_at);
    }

    public function test_a_member_without_a_method_has_seven_days_then_only_the_way_in_stays_open(): void
    {
        $this->switchOn();
        $this->actingAs($this->member, 'sanctum')->getJson('/api/v1/me/mcp-tokens')->assertOk();
        $notice = app(WorkspaceTwoStep::class)->notice($this->member, $this->tenant->refresh());
        $this->assertFalse($notice['held']);
        $this->assertNull(app(WorkspaceTwoStep::class)->notice($this->owner, $this->tenant));

        Carbon::setTestNow(Carbon::now()->addDays(WorkspaceTwoStep::GRACE_DAYS)->addMinute());
        $this->actingAs($this->member, 'sanctum')->getJson('/api/v1/me/mcp-tokens')->assertStatus(403)->assertJsonPath('code', WorkspaceTwoStep::CODE);
        foreach (['/api/v1/me', '/api/v1/me/two-factor', '/api/v1/me/two-factor/workspace', '/api/v1/auth/memberships'] as $open) {
            $this->actingAs($this->member, 'sanctum')->getJson($open)->assertOk();
        }

        $this->enrol($this->member);
        $this->actingAs($this->member->refresh(), 'sanctum')->withSession(['two_factor.passed' => true])->getJson('/api/v1/me/mcp-tokens')->assertOk();
        Carbon::setTestNow();
    }

    public function test_switching_it_off_frees_everyone(): void
    {
        $this->switchOn();
        Carbon::setTestNow(Carbon::now()->addDays(30));
        $this->actingAs($this->owner, 'sanctum')->withSession(['two_factor.passed' => true])->putJson('/api/v1/me/two-factor/workspace', ['required' => false])->assertOk();
        $this->actingAs($this->member, 'sanctum')->getJson('/api/v1/me/mcp-tokens')->assertOk();
        Carbon::setTestNow();
    }
}
