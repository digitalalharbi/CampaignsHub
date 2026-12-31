<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Console;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Integrations\Support\ProviderRateBudget;
use App\Domains\Metrics\Services\HistoryVerifier;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

/**
 * HISTORY-VERIFY-001 — month by month, the platform's own answer beside what is stored. Reads only.
 *
 * «Match» is printed for a month only when every figure compared is equal; a month that could not be asked is «unread», never
 * a match. Fails when anything differs or was not read, so a green run means the whole period agrees.
 */
final class VerifyHistoryCommand extends Command
{
    protected $signature = 'history:verify
        {--from= : First day, YYYY-MM-DD (required)}
        {--to= : Last day, YYYY-MM-DD, default yesterday}
        {--account= : One ad account only}
        {--tenant= : One workspace only}';

    protected $description = 'Compare stored figures with the platforms\' own, account by account and month by month (read only).';

    public function handle(HistoryVerifier $verifier, AccountAssignment $assignment, TenantContext $tenants, ProviderRateBudget $budget): int
    {
        $from = $this->day('from');
        if ($from === null) {
            $this->error('--from is required, as YYYY-MM-DD.');

            return self::FAILURE;
        }
        $to = $this->day('to') ?? Carbon::yesterday('Asia/Riyadh');

        $accounts = $assignment->scopeToAssigned(ExternalAccount::withoutGlobalScopes()->where('account_type', 'ad_account'));
        foreach (['account' => 'id', 'tenant' => 'tenant_id'] as $option => $column) {
            $value = $this->option($option);
            if (is_string($value) && $value !== '') {
                $accounts->where($column, $value);
            }
        }

        $counts = ['match' => 0, 'differs' => 0, 'unread' => 0];
        foreach ($accounts->orderBy('provider')->orderBy('id')->get() as $account) {
            $project = $assignment->projectIdFor($account);
            if ($project === null || ! $assignment->isActivelyAssignedTo($account, $project)) {
                continue;
            }
            $tenants->setTenantId((string) $account->tenant_id);
            $connection = (string) $account->provider_connection_id;
            $budget->beginJob($connection);

            for ($start = $from->copy(); $start->lte($to); $start = $end->copy()->addDay()) {
                $end = $start->copy()->endOfMonth()->startOfDay()->min($to);
                $wait = $budget->delayFor((string) $account->provider, $connection);
                $result = $wait !== null
                    ? ['state' => 'unread', 'reason' => "the platform's rate budget is spent for {$wait}s", 'unplaced_rows' => 0, 'metrics' => []]
                    : $budget->enforcing(static fn (): array => $verifier->compare($account, $project, $start, $end));

                $counts[$result['state']]++;
                $this->line(sprintf('%-11s %s  %s  %s', $account->provider, $account->getKey(), $start->format('Y-m'), $result['state'])
                    .($result['reason'] !== null ? '  '.$result['reason'] : '')
                    .($result['unplaced_rows'] > 0 ? "  {$result['unplaced_rows']} row(s) of campaigns not held" : ''));
                foreach ($result['state'] === 'differs' ? $result['metrics'] : [] as $key => $m) {
                    if ($m['difference'] !== 0.0) {
                        $this->line(sprintf('    %-12s platform %s  stored %s  difference %s', $key, $m['platform'], $m['stored'], $m['difference']));
                    }
                }
            }
        }

        $this->info(sprintf('%d month(s) match, %d differ, %d not read.', $counts['match'], $counts['differs'], $counts['unread']));

        return $counts['match'] > 0 && $counts['differs'] + $counts['unread'] === 0 ? self::SUCCESS : self::FAILURE;
    }

    private function day(string $option): ?Carbon
    {
        $value = $this->option($option);

        return is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1 ? Carbon::parse($value) : null;
    }
}
