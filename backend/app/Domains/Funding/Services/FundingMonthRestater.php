<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Audit\AuditLogger;
use App\Domains\Funding\Models\FundingMonthSummary;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Support\AccountTwins;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * FUNDING-MONTH-RESTATE-001 — corrects a fixed month that counted one platform account twice, and nothing else.
 *
 * A fixed month is the agreed reference and stays closed to a platform's later changes. The one thing it must not keep is OUR
 * error: a month fixed before TWIN-SPEND-ONCE-001 added a re-linked account's days under both of its rows. The correction is
 * accepted only when the figures themselves prove that cause:
 *  - every platform whose spend differs has twin account rows in the project, and its spend only goes DOWN;
 *  - on each of them, what is removed is exactly what the OLD row's own daily figures held for days the new row also holds;
 *  - the period start and what was added in the month are unchanged.
 * Anything else is reported by name and never written: it is finance's decision, not a repair.
 */
final class FundingMonthRestater
{
    public const CAUSE = 'account_counted_twice';

    /** Rounding of one platform's month. */
    private const HALALA = 0.02;

    public function __construct(private readonly FundingMonth $months, private readonly AuditLogger $audit) {}

    /** @return array{state: 'same'|'provable'|'unproven', why: ?string, fixed: array<string, mixed>, now: array<string, mixed>}|null null when the month was never fixed */
    public function check(ProjectFunding $funding, string $month): ?array
    {
        $fixed = FundingMonthSummary::query()->where('project_id', $funding->project_id)->where('month', $month)->first();
        if ($fixed === null) {
            return null;
        }
        $now = $this->months->figures($funding, $month);
        // What the month reads today: the correction in force when there is one, else the fixed row.
        $before = array_intersect_key($this->months->read($funding, $month), $now);
        $answer = static fn (string $state, ?string $why = null): array => ['state' => $state, 'why' => $why, 'fixed' => $before, 'now' => $now];

        if (abs((float) $before['spent'] - (float) $now['spent']) < self::HALALA && abs((float) $before['remaining_end'] - (float) $now['remaining_end']) < self::HALALA) {
            return $answer('same');
        }
        if (($before['period_start'] ?? null) !== $now['period_start']) {
            return $answer('unproven', 'period_start_moved');
        }
        if (abs((float) $before['added'] - (float) $now['added']) >= self::HALALA) {
            return $answer('unproven', 'amounts_changed');
        }
        if ($now['spend_without_rate'] > 0) {
            return $answer('unproven', 'spend_without_rate');
        }

        $was = array_column($before['by_platform'], 'spent', 'provider');
        $is = array_column($now['by_platform'], 'spent', 'provider');
        $explained = 0.0;
        foreach (array_unique([...array_keys($was), ...array_keys($is)]) as $provider) {
            $gap = round((float) ($was[$provider] ?? 0) - (float) ($is[$provider] ?? 0), 2);
            if (abs($gap) < self::HALALA) {
                continue;
            }
            $twice = $this->countedTwice((string) $funding->project_id, (string) $provider, (string) $now['from'], (string) $now['to']);
            if ($gap < 0 || abs($gap - $twice) >= self::HALALA) {
                return $answer('unproven', 'spend_changed_'.$provider);
            }
            $explained += $gap;
        }
        // What was carried in must be the same, or a month before this one is the one to correct first.
        if (abs(((float) $now['remaining_end'] - (float) $before['remaining_end']) - $explained) >= 0.05 && $now['remaining_end'] !== null) {
            return $answer('unproven', 'carried_in_changed');
        }

        return $answer('provable');
    }

    /** Writes the correction beside the fixed month. The fixed row is not touched. */
    public function apply(ProjectFunding $funding, string $month): string
    {
        $check = $this->check($funding, $month);
        if ($check === null || $check['state'] !== 'provable') {
            throw new RuntimeException('Nothing provable to restate: '.($check['why'] ?? $check['state'] ?? 'month_not_fixed'));
        }

        return DB::transaction(function () use ($funding, $month, $check): string {
            $id = (string) Str::uuid();
            DB::table('funding_month_restatements')->insert([
                'id' => $id, 'tenant_id' => $funding->tenant_id, 'project_id' => $funding->project_id, 'month' => $month,
                'figures' => json_encode($check['now'], JSON_UNESCAPED_UNICODE), 'replaces' => json_encode($check['fixed'], JSON_UNESCAPED_UNICODE),
                'cause' => self::CAUSE, 'reason' => 'One platform account was counted under two rows when the month was fixed.', 'created_at' => now(),
            ]);
            $this->audit->log(action: 'funding.month_restated', entityType: ProjectFunding::class, entityId: (string) $funding->getKey(),
                before: ['month' => $month, 'spent' => $check['fixed']['spent'], 'remaining_end' => $check['fixed']['remaining_end']],
                after: ['restatement_id' => $id, 'spent' => $check['now']['spent'], 'remaining_end' => $check['now']['remaining_end'], 'cause' => self::CAUSE]);

            return $id;
        });
    }

    /** Withdraws the correction in force: the fixed month reads as it did. */
    public function revert(ProjectFunding $funding, string $month): bool
    {
        return DB::transaction(function () use ($funding, $month): bool {
            $done = DB::table('funding_month_restatements')->where('project_id', $funding->project_id)->where('month', $month)
                ->whereNull('reverted_at')->update(['reverted_at' => now()]) === 1;
            if ($done) {
                $this->audit->log(action: 'funding.month_restatement_reverted', entityType: ProjectFunding::class, entityId: (string) $funding->getKey(), after: ['month' => $month]);
            }

            return $done;
        });
    }

    /**
     * SAR held more than once for one platform account's day: each twin's own daily rows, minus the one copy the ledger keeps.
     * Read from the raw daily figures, which keep both rows' days, and converted at the rate the kept copy was converted at.
     */
    private function countedTwice(string $projectId, string $provider, string $from, string $to): float
    {
        $perCampaign = DB::table('daily_metrics')->where('project_id', $projectId)->where('provider', $provider)->where('metric_key', 'spend')
            ->whereBetween('metric_date', [$from, $to])->whereNotIn('source_type', ['estimated', 'modeled'])
            ->selectRaw('external_account_id, metric_date, external_campaign_id, MAX(COALESCE(original_amount, value)) AS amount')
            ->groupBy('external_account_id', 'metric_date', 'external_campaign_id');
        $rows = DB::query()->fromSub($perCampaign, 'c')->selectRaw('external_account_id, metric_date, SUM(amount) AS amount')
            ->groupBy('external_account_id', 'metric_date')->get();
        $keys = AccountTwins::keys($rows->pluck('external_account_id')->map(static fn ($id): string => (string) $id)->all());
        $kept = [];
        foreach (DB::table('funding_spend_days')->where('project_id', $projectId)->where('provider', $provider)->whereBetween('spend_date', [$from, $to])
            ->get(['external_account_id', 'spend_date', 'rate']) as $d) {
            $kept[(string) $d->external_account_id.'|'.substr((string) $d->spend_date, 0, 10)] = (float) $d->rate;
        }

        $twice = 0.0;
        foreach ($rows->groupBy(static fn ($r): string => $keys[(string) $r->external_account_id].'|'.substr((string) $r->metric_date, 0, 10)) as $same) {
            if ($same->count() < 2) {
                continue;
            }
            $rate = null;
            foreach ($same as $r) {
                $rate ??= $kept[(string) $r->external_account_id.'|'.substr((string) $r->metric_date, 0, 10)] ?? null;
            }
            foreach ($same as $r) {
                if (! isset($kept[(string) $r->external_account_id.'|'.substr((string) $r->metric_date, 0, 10)])) {
                    $twice += (float) $r->amount * (float) $rate;
                }
            }
        }

        return round($twice, 2);
    }
}
