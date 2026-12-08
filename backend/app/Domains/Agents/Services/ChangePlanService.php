<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Projects\Models\Project;
use Illuminate\Support\Collection;

/**
 * MCP-PLANS-007 — several pending requests read as ONE plan, fingerprinted. The person approves the plan they were shown:
 * the fingerprint covers every request's id, action, target and payload, so an amended budget, a swapped target or a request
 * added or removed after the preview makes the approval refuse ("the plan changed since you saw it") instead of carrying out
 * something the person never read.
 */
final class ChangePlanService
{
    public const MAX = 20;

    /**
     * @param  list<string>  $ids
     * @return array<string, mixed>
     */
    public function preview(Project $project, array $ids): array
    {
        $rows = $this->rows($project, $ids);
        $items = [];
        $blocked = [];
        $up = 0.0;
        $down = 0.0;
        foreach ($rows as $row) {
            if ($row->status !== ActionProposal::PENDING) {
                $blocked[] = ['proposal_id' => (string) $row->getKey(), 'status' => (string) $row->status, 'reason' => 'not_pending'];

                continue;
            }
            $delta = $this->budgetDelta($row);
            $delta > 0 ? $up += $delta : $down += -$delta;
            $items[] = [
                'proposal_id' => (string) $row->getKey(), 'provider' => (string) $row->provider, 'action' => (string) $row->action,
                'target_type' => (string) $row->target_type, 'target_external_id' => (string) $row->target_external_id,
                'payload' => $row->payload ?? [], 'budget_delta' => $delta === 0.0 ? null : round($delta, 2), 'reason' => $row->reason,
            ];
        }
        foreach (array_diff($ids, $rows->map(fn (ActionProposal $r) => (string) $r->getKey())->all()) as $missing) {
            $blocked[] = ['proposal_id' => (string) $missing, 'status' => 'unknown', 'reason' => 'not_in_project'];
        }

        return [
            'plan_hash' => $this->hash($project, $rows),
            'count' => count($items),
            'items' => $items,
            'blocked' => $blocked,
            'totals' => ['budget_increase' => round($up, 2), 'budget_decrease' => round($down, 2), 'net' => round($up - $down, 2)],
        ];
    }

    /**
     * True only when the plan as it stands now is exactly the plan that was previewed.
     *
     * @param  list<string>  $ids
     */
    public function matches(Project $project, array $ids, string $hash): bool
    {
        $rows = $this->rows($project, $ids);

        return $rows->count() === count($ids)
            && $rows->every(fn (ActionProposal $r) => $r->status === ActionProposal::PENDING)
            && hash_equals($this->hash($project, $rows), $hash);
    }

    /** @param Collection<int, ActionProposal> $rows */
    private function hash(Project $project, Collection $rows): string
    {
        $canon = $rows->sortBy(fn (ActionProposal $r) => (string) $r->getKey())->values()->map(fn (ActionProposal $r) => [
            'id' => (string) $r->getKey(), 'action' => (string) $r->action, 'provider' => (string) $r->provider,
            'account' => (string) $r->external_account_id, 'target' => (string) $r->target_type.':'.(string) $r->target_external_id,
            'payload' => $this->sorted($r->payload ?? []),
        ])->all();

        return hash('sha256', json_encode(['project' => (string) $project->getKey(), 'items' => $canon], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?: '');
    }

    /** @param array<mixed> $value @return array<mixed> */
    private function sorted(array $value): array
    {
        ksort($value);
        foreach ($value as $k => $v) {
            if (is_array($v)) {
                $value[$k] = $this->sorted($v);
            }
        }

        return $value;
    }

    private function budgetDelta(ActionProposal $row): float
    {
        if ($row->action !== 'set_daily_budget' && $row->action !== 'create_ad_set') {
            return 0.0;
        }
        $new = (float) ($row->payload['daily_budget'] ?? $row->payload['budget'] ?? 0);
        $old = (float) ($row->evidence['current_daily_budget'] ?? 0);

        return $row->action === 'create_ad_set' ? $new : $new - $old;
    }

    /**
     * @param  list<string>  $ids
     * @return Collection<int, ActionProposal>
     */
    private function rows(Project $project, array $ids): Collection
    {
        return ActionProposal::query()->where('project_id', $project->getKey())->whereIn('id', $ids)->get();
    }
}
