<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/** ACCESS-WITHDRAWN-CLEAR-001 — only the named workspace's withdrawn rows inside the list's window, only with --apply and the right --expect. */
final class ForgetWithdrawnInvitationsCommandTest extends TestCase
{
    use RefreshDatabase;

    private function withdrawal(string $tenantId, string $email, int $daysAgo): void
    {
        DB::table('audit_logs')->insert([
            'id' => (string) Str::uuid(),
            'tenant_id' => $tenantId,
            'action' => 'settings.team.invitation_revoked',
            'entity_type' => 'workspace_invitation',
            'entity_id' => (string) Str::uuid(),
            'before' => json_encode(['email' => $email]),
            'created_at' => now()->subDays($daysAgo),
        ]);
    }

    private function remaining(string $tenantId): int
    {
        return DB::table('audit_logs')->where('tenant_id', $tenantId)->where('action', 'settings.team.invitation_revoked')->count();
    }

    public function test_it_removes_only_the_named_workspaces_listed_withdrawals_and_records_it(): void
    {
        $a = Tenant::create(['name' => 'A', 'slug' => 'a', 'status' => 'active', 'account_type' => 'agency']);
        $b = Tenant::create(['name' => 'B', 'slug' => 'b', 'status' => 'active', 'account_type' => 'agency']);
        $this->withdrawal((string) $a->id, 'one@a.test', 3);
        $this->withdrawal((string) $a->id, 'two@a.test', 14);
        $this->withdrawal((string) $a->id, 'old@a.test', 45); // outside the list's 30 days: left alone
        $this->withdrawal((string) $b->id, 'other@b.test', 3);

        $this->artisan('access:forget-withdrawn-invitations', ['--tenant' => (string) $a->id])
            ->expectsOutputToContain('withdrawn rows shown on the access center: 2')
            ->assertSuccessful();
        $this->assertSame(3, $this->remaining((string) $a->id), 'a dry run changes nothing');

        $this->artisan('access:forget-withdrawn-invitations', ['--tenant' => (string) $a->id, '--apply' => true, '--expect' => 3])->assertFailed();
        $this->artisan('access:forget-withdrawn-invitations', ['--tenant' => (string) $a->id, '--apply' => true])->assertFailed();
        $this->assertSame(3, $this->remaining((string) $a->id));

        $this->artisan('access:forget-withdrawn-invitations', ['--tenant' => (string) $a->id, '--apply' => true, '--expect' => 2])->assertSuccessful();

        $this->assertSame(1, $this->remaining((string) $a->id));
        $this->assertSame(1, $this->remaining((string) $b->id));
        $this->assertDatabaseHas('audit_logs', ['tenant_id' => $a->id, 'action' => 'access.withdrawn_invitations_cleared']);
    }

    public function test_it_refuses_a_missing_or_unknown_workspace(): void
    {
        $this->artisan('access:forget-withdrawn-invitations')->assertExitCode(2);
        $this->artisan('access:forget-withdrawn-invitations', ['--tenant' => (string) Str::uuid()])->assertFailed();
    }
}
