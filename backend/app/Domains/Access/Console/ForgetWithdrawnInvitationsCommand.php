<?php

declare(strict_types=1);

namespace App\Domains\Access\Console;

use App\Domains\Audit\AuditLogger;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * ACCESS-WITHDRAWN-CLEAR-001 — one workspace's «مسحوبة» rows taken off the access center (Owner, 2026-12-02: the workspace
 * is being prepared for real invitations; the two test withdrawals are to go now, once — no product feature).
 *
 * A withdrawn invitation is already gone from `workspace_invitations`; what the list shows is its audit row
 * (`settings.team.invitation_revoked`, last 30 days). Only those rows are touched, only in the named workspace, only inside
 * the list's own window. Dry run by default. With --apply it refuses unless the count equals --expect, so a withdrawal
 * made between the dry run and the apply is never removed unseen. One `access.withdrawn_invitations_cleared` row records
 * the removal (count and dates, no address). The output carries counts and dates only: the workflow log is public.
 */
final class ForgetWithdrawnInvitationsCommand extends Command
{
    protected $signature = 'access:forget-withdrawn-invitations
        {--tenant= : The workspace (uuid)}
        {--expect= : The number of rows the dry run showed; --apply refuses any other count}
        {--apply : Delete. Without it nothing changes}';

    protected $description = 'Remove one workspace\'s withdrawn-invitation rows from the access center (dry run by default).';

    public function handle(AuditLogger $audit): int
    {
        $tenant = trim((string) $this->option('tenant'));
        if (! preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $tenant)) {
            $this->error('--tenant must be a workspace uuid.');

            return self::INVALID;
        }

        if (! DB::table('tenants')->where('id', $tenant)->exists()) {
            $this->error('No such workspace.');

            return self::FAILURE;
        }

        $rows = DB::table('audit_logs')
            ->where('tenant_id', $tenant)
            ->where('action', 'settings.team.invitation_revoked')
            ->where('created_at', '>=', Carbon::now()->subDays(30))
            ->orderByDesc('created_at')
            ->get(['id', 'created_at']);

        $this->line('withdrawn rows shown on the access center: '.$rows->count());
        foreach ($rows as $row) {
            $this->line('  withdrawn at '.Carbon::parse($row->created_at)->toIso8601String());
        }

        if (! $this->option('apply')) {
            $this->info('Dry run: nothing changed. Re-run with --apply --expect='.$rows->count().' to remove them.');

            return self::SUCCESS;
        }

        $expect = $this->option('expect');
        if ($expect === null || ! ctype_digit((string) $expect) || (int) $expect !== $rows->count()) {
            $this->error('Refused: --expect must equal the '.$rows->count().' rows found now.');

            return self::FAILURE;
        }

        DB::transaction(function () use ($rows, $tenant, $audit): void {
            DB::table('audit_logs')->whereIn('id', $rows->pluck('id')->all())->delete();
            $audit->log(
                action: 'access.withdrawn_invitations_cleared',
                entityType: 'tenant',
                entityId: $tenant,
                before: ['count' => $rows->count(), 'withdrawn_at' => $rows->map(fn ($r) => Carbon::parse($r->created_at)->toIso8601String())->all()],
                after: ['count' => 0],
                reason: 'Owner 2026-12-02: clear test withdrawals before real invitations',
                tenantId: $tenant,
            );
        });

        $this->info('Removed '.$rows->count().' withdrawn-invitation rows.');

        return self::SUCCESS;
    }
}
