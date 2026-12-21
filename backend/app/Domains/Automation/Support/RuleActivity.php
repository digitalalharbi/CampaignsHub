<?php

declare(strict_types=1);

namespace App\Domains\Automation\Support;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Automation\Models\AutomationRuleAction;
use App\Domains\Automation\Models\AutomationRuleRun;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * OPS-V2-AUTOMATION-BOARD-001 — what each rule did lately, for its card on the automation board.
 *
 *  - `runs`        its last ten real runs (dry runs left out), newest first, each said by the strongest thing it did:
 *                  failed › executed › proposed › blocked › notified › none.
 *  - `executed_7d` the changes it executed on a platform in the last seven days.
 *  - `waiting`     the requests it filed that still wait for a person's decision.
 *
 * Three statements whatever the number of rules: the runs by a window function, their actions in one read, the counts
 * grouped. Read only; nothing here is written.
 */
final class RuleActivity
{
    public const NONE = ['runs' => [], 'executed_7d' => 0, 'waiting' => 0];

    /** The order a run is said in: the first status it holds wins. */
    private const STRENGTH = ['failed', 'executed', 'proposed', 'blocked', 'notified'];

    /**
     * @param  list<string>  $ruleIds  rules of this project, already read under its tenant
     * @return array<string, array{runs: list<string>, executed_7d: int, waiting: int}>
     */
    public static function of(string $projectId, array $ruleIds): array
    {
        if ($ruleIds === []) {
            return [];
        }

        $ranked = AutomationRuleRun::query()->whereIn('rule_id', $ruleIds)->where('dry_run', false)->whereNotNull('started_at')
            ->select(['id', 'rule_id', 'status'])
            ->selectRaw('row_number() over (partition by rule_id order by started_at desc) as rn');
        $runs = DB::query()->fromSub($ranked, 'r')->where('rn', '<=', 10)->orderBy('rn')->get();

        $statuses = [];
        $runIds = $runs->pluck('id')->map(fn ($v): string => (string) $v)->all();
        if ($runIds !== []) {
            foreach (AutomationRuleAction::query()->where('project_id', $projectId)->whereIn('run_id', $runIds)->select(['run_id', 'status'])->distinct()->get() as $a) {
                $statuses[(string) $a->run_id][] = (string) $a->status;
            }
        }

        $out = [];
        foreach ($ruleIds as $id) {
            $out[$id] = self::NONE;
        }
        foreach ($runs as $run) {
            $rule = (string) $run->rule_id;
            if (! isset($out[$rule])) {
                continue;
            }
            $held = (string) $run->status === 'failed' ? ['failed'] : ($statuses[(string) $run->id] ?? []);
            $said = 'none';
            foreach (self::STRENGTH as $status) {
                if (in_array($status, $held, true)) {
                    $said = $status;
                    break;
                }
            }
            $out[$rule]['runs'][] = $said;
        }

        $executed = AutomationRuleAction::query()->where('project_id', $projectId)->whereIn('rule_id', $ruleIds)->where('status', 'executed')
            ->where('created_at', '>=', Carbon::now()->subDays(7))->groupBy('rule_id')->selectRaw('rule_id, count(*) as n')->pluck('n', 'rule_id');
        $waiting = AutomationRuleAction::query()->where('project_id', $projectId)->whereIn('rule_id', $ruleIds)->whereNotNull('proposal_id')
            ->whereIn('proposal_id', ActionProposal::query()->where('status', ActionProposal::PENDING)->select('id'))
            ->groupBy('rule_id')->selectRaw('rule_id, count(distinct proposal_id) as n')->pluck('n', 'rule_id');

        foreach ($executed as $rule => $n) {
            if (isset($out[(string) $rule])) {
                $out[(string) $rule]['executed_7d'] = (int) $n;
            }
        }
        foreach ($waiting as $rule => $n) {
            if (isset($out[(string) $rule])) {
                $out[(string) $rule]['waiting'] = (int) $n;
            }
        }

        return $out;
    }
}
