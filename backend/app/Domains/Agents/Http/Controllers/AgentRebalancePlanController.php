<?php

declare(strict_types=1);

namespace App\Domains\Agents\Http\Controllers;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentRebalancePlan;
use App\Domains\Projects\Models\Project;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * REBALANCE-UI-018 — the project's cross-platform budget moves, READ ONLY.
 *
 * Plans are made and started from the conversation (REBALANCE-MCP-011) and carried forward by `agents:advance-rebalances`. This
 * answer only shows them: the latest few, what each cuts and raises, and where each request stands. It starts nothing, advances
 * nothing and changes no budget; the plan's fingerprint is left out because only the person who made the plan needs it.
 */
final class AgentRebalancePlanController extends Controller
{
    private const LATEST = 5;

    public function index(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('ai.view'), 403);
        $row = Project::query()->findOrFail($project);

        $plans = AgentRebalancePlan::withoutGlobalScopes()->where('project_id', $row->getKey())->latest('created_at')->limit(self::LATEST)->get();
        $statuses = ActionProposal::withoutGlobalScopes()
            ->whereIn('id', $plans->flatMap(fn (AgentRebalancePlan $p): array => collect((array) ($p->plan['cuts'] ?? []))->merge((array) ($p->plan['raises'] ?? []))->pluck('proposal_id')->filter()->all())->all())
            ->pluck('status', 'id');

        $line = static fn (array $i) => array_intersect_key($i, array_flip(['provider', 'campaign_name', 'family', 'from', 'to', 'delta', 'reason'])) + [
            'request_status' => isset($i['proposal_id']) ? ($statuses[$i['proposal_id']] ?? null) : null,
        ];

        return ApiResponse::success([
            'plans' => $plans->map(fn (AgentRebalancePlan $p): array => [
                'id' => (string) $p->getKey(), 'status' => $p->status, 'currency' => $p->currency, 'days' => $p->days, 'shift_percent' => $p->shift_percent,
                'freed' => $p->freed, 'raised' => $p->raised, 'note' => $p->note,
                'cuts' => array_map($line, (array) ($p->plan['cuts'] ?? [])), 'raises' => array_map($line, (array) ($p->plan['raises'] ?? [])),
                'created_at' => $p->created_at?->toIso8601String(),
            ])->values()->all(),
        ], 'Rebalance plans.');
    }
}
