<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domains\Audit\AuditLogger;
use App\Domains\Funding\Models\FundingMonthSummary;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Funding\Services\FundingSpendRefresher;
use App\Domains\Funding\Services\ProjectHistoryFloor;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * HISTORY-FLOOR-PROJECT-001 — finds and corrects a budget's start that a historical backfill moved forward.
 *
 * Dry run by default over every project that has a floor: ids, dates and SAR only. `--apply` needs ONE project, moves the floor only
 * BACKWARDS, only to a day proven by the rows already stored when the floor was written, and refuses when a fixed month of the
 * project says otherwise. Every write is audited with its before; `--revert` puts the previous floor back.
 */
final class FundingHistoryFloorCommand extends Command
{
    protected $signature = 'funding:history-floor {--project= : one project (uuid); required to write} {--apply : write the correction} {--revert : put back the floor the last correction replaced}';

    protected $description = 'Report, and with --apply correct, a budget start that a historical backfill moved forward';

    public function handle(ProjectHistoryFloor $floors, FundingBalance $balance, FundingSpendRefresher $refresher, AuditLogger $audit, TenantContext $context): int
    {
        $only = (string) $this->option('project');
        if (($this->option('apply') || $this->option('revert')) && ! Str::isUuid($only)) {
            $this->error('--apply and --revert need --project=<uuid>');

            return self::INVALID;
        }

        $wrong = 0;
        $failed = false;
        $fundings = ProjectFunding::withoutGlobalScopes()->whereNull('voided_at')->whereNull('starts_on')
            ->when($only !== '', static fn ($q) => $q->where('project_id', $only))->orderBy('project_id')->get();
        foreach ($fundings as $funding) {
            $context->setTenantId($funding->tenant_id);
            try {
                $project = (string) $funding->project_id;
                if ($this->option('revert')) {
                    $failed = ! $this->revert($floors, $audit, $funding) || $failed;

                    continue;
                }
                $e = $floors->evidence($project);
                if ($e === null || $e['should_be'] === null || $e['should_be'] >= $e['floor']) {
                    continue;
                }
                $wrong++;
                $fixedStart = $this->fixedStart($project);
                $proven = $fixedStart === null || $fixedStart === $e['should_be'];
                $before = $balance->of($funding);
                $this->line("project={$project} floor={$e['floor']} should_be={$e['should_be']} fixed_month_start=".($fixedStart ?? '-').' proven='.($proven ? 'yes' : 'no')." spent={$before['spent']} remaining=".($before['remaining'] ?? '-'));
                if (! $this->option('apply')) {
                    continue;
                }
                if (! $proven) {
                    $this->error('refused: a fixed month of this project started on another day');
                    $failed = true;

                    continue;
                }
                DB::transaction(function () use ($floors, $audit, $funding, $project, $e): void {
                    abort_unless($floors->move($project, $e['floor'], $e['should_be']), 409, 'The floor changed meanwhile.');
                    $audit->log(action: 'funding.history_floor_corrected', entityType: ProjectFunding::class, entityId: (string) $funding->getKey(),
                        before: ['floor' => $e['floor']], after: ['floor' => $e['should_be']]);
                });
                $refresher->refresh($funding);
                $after = $balance->of($funding);
                $this->info("  corrected: spent={$after['spent']} remaining=".($after['remaining'] ?? '-'));
            } finally {
                $context->forget();
            }
        }
        $this->info('funding:history-floor moved_forward='.$wrong.($this->option('apply') ? '' : ' (dry run, nothing written)'));

        return $failed ? self::FAILURE : self::SUCCESS;
    }

    /** The start the project's earliest fixed month was counted from: finance's own record of it. */
    private function fixedStart(string $project): ?string
    {
        $first = FundingMonthSummary::query()->where('project_id', $project)->orderBy('month')->first();

        return $first === null ? null : ($first->figures['period_start'] ?? null);
    }

    private function revert(ProjectHistoryFloor $floors, AuditLogger $audit, ProjectFunding $funding): bool
    {
        $last = DB::table('audit_logs')->where('entity_id', (string) $funding->getKey())->whereIn('action', ['funding.history_floor_corrected', 'funding.history_floor_reverted'])
            ->orderByDesc('created_at')->orderByDesc('id')->first(['action', 'before', 'after']);
        if ($last === null || $last->action !== 'funding.history_floor_corrected') {
            $this->error('nothing to revert');

            return false;
        }
        $was = (string) json_decode((string) $last->before, true)['floor'];
        $is = (string) json_decode((string) $last->after, true)['floor'];
        if (! $floors->move((string) $funding->project_id, $is, $was)) {
            $this->error('the floor changed meanwhile');

            return false;
        }
        $audit->log(action: 'funding.history_floor_reverted', entityType: ProjectFunding::class, entityId: (string) $funding->getKey(), before: ['floor' => $is], after: ['floor' => $was]);
        $this->info("reverted: floor={$was}");

        return true;
    }
}
