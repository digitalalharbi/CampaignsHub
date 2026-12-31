<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingMonthRestater;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

/**
 * FUNDING-MONTH-RESTATE-001 — compares fixed months with the ledger, and corrects one that counted an account twice.
 *
 * Dry run by default: every fixed month whose figures the ledger no longer gives, with the reason. `--apply` needs ONE project and is
 * refused unless the double count is proven (see {@see FundingMonthRestater}). `--revert` withdraws the correction.
 */
final class FundingRestateMonthCommand extends Command
{
    protected $signature = 'funding:restate-month {--month= : YYYY-MM} {--project= : one project (uuid); required to write} {--apply : write the correction} {--revert : withdraw the correction in force}';

    protected $description = 'Report fixed months the ledger disagrees with, and with --apply correct a proven double count';

    public function handle(FundingMonthRestater $restater, TenantContext $context): int
    {
        $month = (string) $this->option('month');
        $only = (string) $this->option('project');
        $write = $this->option('apply') || $this->option('revert');
        if (preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month) !== 1 || ($write && ! Str::isUuid($only)) || ($this->option('apply') && $this->option('revert'))) {
            $this->error('--month=YYYY-MM is required; --apply or --revert (one of them) also needs --project=<uuid>');

            return self::INVALID;
        }

        $differs = 0;
        $failed = false;
        $fundings = ProjectFunding::withoutGlobalScopes()->when($only !== '', static fn ($q) => $q->where('project_id', $only))->orderBy('project_id')->get();
        foreach ($fundings as $funding) {
            $context->setTenantId($funding->tenant_id);
            try {
                if ($this->option('revert')) {
                    $done = $restater->revert($funding, $month);
                    $done ? $this->info('reverted') : $this->error('nothing to revert');
                    $failed = $failed || ! $done;

                    continue;
                }
                $c = $restater->check($funding, $month);
                if ($c === null || $c['state'] === 'same') {
                    continue;
                }
                $differs++;
                $this->line("project={$funding->project_id} month={$month} state={$c['state']} why=".($c['why'] ?? FundingMonthRestater::CAUSE)
                    ." spent {$c['fixed']['spent']} -> {$c['now']['spent']} remaining ".($c['fixed']['remaining_end'] ?? '-').' -> '.($c['now']['remaining_end'] ?? '-'));
                if ($this->option('apply')) {
                    if ($c['state'] !== 'provable') {
                        $this->error('refused: the double count is not proven');
                        $failed = true;

                        continue;
                    }
                    $this->info('  restated: '.$restater->apply($funding, $month));
                }
            } finally {
                $context->forget();
            }
        }
        $this->info("funding:restate-month {$month} differs={$differs}".($write ? '' : ' (dry run, nothing written)'));

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
