<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Identity\Support\WorkspaceIdleTimeout;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\GrantsMemberships;
use Tests\TestCase;

/**
 * SECURITY-POLICY-ENFORCED-001 — «تنتهي الجلسة الخاملة بعد» is enforced: a browser session idle longer than the workspace
 * allows ends on its next request with a 401 the app turns into its sign-in step; a token is never timed.
 */
final class WorkspaceIdleTimeoutTest extends TestCase
{
    use GrantsMemberships;
    use RefreshDatabase;

    private array $spa = ['Origin' => 'http://localhost:5173'];

    private Tenant $tenant;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'Idle', 'slug' => 'idle', 'status' => 'active', 'settings' => ['security' => ['session_timeout_minutes' => 30]]]);
        $this->user = User::create(['name' => 'Idle', 'email' => 'idle@t.test', 'password' => 'secret123']);
        $this->grantMembership($this->user, $this->tenant);
    }

    private function browser(?string $sessionId): self
    {
        $this->app['auth']->forgetGuards();
        $this->app['session']->flush();
        $this->defaultCookies = [];
        $test = $this->withCredentials()->withHeaders($this->spa);

        return $sessionId === null ? $test : $test->withCookie(config('session.cookie'), $sessionId);
    }

    private function signIn(): string
    {
        $this->browser(null)->postJson('/api/v1/auth/login', ['email' => 'idle@t.test', 'password' => 'secret123'])->assertOk();

        return $this->app['session']->getId();
    }

    public function test_activity_inside_the_limit_keeps_the_session_and_a_longer_silence_ends_it(): void
    {
        $session = $this->signIn();
        $this->browser($session)->getJson('/api/v1/settings/security/policy')->assertOk();

        $this->travel(20)->minutes();
        $this->browser($session)->getJson('/api/v1/settings/security/policy')->assertOk();

        $this->travel(31)->minutes();
        $this->browser($session)->getJson('/api/v1/settings/security/policy')
            ->assertStatus(401)->assertJsonPath('code', WorkspaceIdleTimeout::CODE);

        // Ended, not paused: the same cookie is signed out.
        $this->browser($session)->getJson('/api/v1/settings/security/policy')->assertStatus(401);
    }

    public function test_signing_in_again_starts_the_clock_again(): void
    {
        $session = $this->signIn();
        $this->browser($session)->getJson('/api/v1/settings/security/policy')->assertOk();
        $this->travel(40)->minutes();
        $this->browser($session)->getJson('/api/v1/settings/security/policy')->assertStatus(401);

        $fresh = $this->signIn();
        $this->browser($fresh)->getJson('/api/v1/settings/security/policy')->assertOk();
    }

    public function test_a_limit_at_or_above_the_session_lifetime_adds_nothing(): void
    {
        $this->tenant->forceFill(['settings' => ['security' => ['session_timeout_minutes' => 120]]])->save();
        config(['session.lifetime' => 120]);
        $session = $this->signIn();
        $this->browser($session)->getJson('/api/v1/settings/security/policy')->assertOk();

        $this->travel(100)->minutes();
        $this->browser($session)->getJson('/api/v1/settings/security/policy')->assertOk();
    }

    public function test_a_token_is_never_timed(): void
    {
        Sanctum::actingAs($this->user, ['*']);
        $this->getJson('/api/v1/settings/security/policy')->assertOk();
        $this->travel(5)->hours();
        $this->getJson('/api/v1/settings/security/policy')->assertOk();
    }
}
