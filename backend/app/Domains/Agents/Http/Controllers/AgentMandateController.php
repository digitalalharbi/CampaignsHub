<?php

declare(strict_types=1);

namespace App\Domains\Agents\Http\Controllers;

use App\Domains\Agents\Models\AgentExecutionMandate;
use App\Domains\Agents\Support\CapabilityMatrix;
use App\Domains\Agents\Support\ExecutionGate;
use App\Domains\Agents\Support\ProposalAction;
use App\Domains\Audit\AuditLogger;
use App\Domains\Projects\Models\Project;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/**
 * MANDATE-009 — the owner's standing authorisation for a project, read and set.
 *
 * Granting needs `ai.manage` and, for every action it lists, the permission that action needs when a person approves it (the
 * route itself needs the project's budget capability). One mandate is active per project: a new one replaces the old. It runs at most
 * `AgentExecutionMandate::MAX_DAYS` days, so an owner looks at it again. Revoking is immediate and keeps the row.
 */
final class AgentMandateController extends Controller
{
    public function show(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('ai.view'), 403);
        $row = Project::query()->findOrFail($project);

        return ApiResponse::success($this->payload($row), 'Execution mandate.');
    }

    public function store(Request $request, string $project, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'actions' => ['required', 'array', 'min:1'],
            'actions.*' => ['string', Rule::in(ProposalAction::values())],
            'providers' => ['nullable', 'array'],
            'providers.*' => ['string', Rule::in(CapabilityMatrix::PROVIDERS)],
            'days' => ['required', 'integer', 'min:1', 'max:'.AgentExecutionMandate::MAX_DAYS],
            'max_ops_per_day' => ['required', 'integer', 'min:1', 'max:1000'],
            'max_increase_percent' => ['nullable', 'numeric', 'min:1', 'max:100'],
            'note' => ['nullable', 'string', 'max:500'],
            // CONTINUOUS-015 — keep the project's budgets balanced on its own, every N days, inside this mandate.
            'continuous' => ['nullable', 'boolean'],
            'continuous_every_days' => ['nullable', 'integer', 'min:1', 'max:14'],
        ]);
        $user = $request->user();
        abort_unless($user?->hasPermission('ai.manage'), 403);
        $actions = array_values(array_unique($data['actions']));
        foreach ($actions as $action) {
            abort_unless($user->hasPermission(ProposalAction::from($action)->permission()), 403, 'You do not hold the permission «'.$action.'» needs.');
        }
        if (($data['continuous'] ?? false) && ! in_array('set_daily_budget', $actions, true)) {
            return ApiResponse::error('A mandate that rebalances on its own must cover set_daily_budget.', ['actions' => ['set_daily_budget_required']], status: 422);
        }
        $row = Project::query()->findOrFail($project);

        $previous = AgentExecutionMandate::activeFor((string) $row->getKey());
        $previous?->forceFill(['revoked_at' => Carbon::now(), 'revoked_by' => $user->getKey()])->save();

        $mandate = AgentExecutionMandate::query()->create([
            'project_id' => $row->getKey(), 'granted_by' => $user->getKey(), 'granted_at' => Carbon::now(),
            'expires_at' => Carbon::now()->addDays((int) $data['days']), 'actions' => $actions,
            'providers' => ($data['providers'] ?? []) === [] ? null : array_values(array_unique($data['providers'])),
            'max_increase_percent' => $data['max_increase_percent'] ?? null, 'max_ops_per_day' => (int) $data['max_ops_per_day'],
            'note' => $data['note'] ?? null,
            'continuous' => (bool) ($data['continuous'] ?? false), 'continuous_every_days' => (int) ($data['continuous_every_days'] ?? 3),
        ]);
        $audit->log(action: 'agents.mandate.granted', entityType: AgentExecutionMandate::class, entityId: (string) $mandate->getKey(), after: [
            'actions' => $actions, 'providers' => $mandate->providers, 'days' => (int) $data['days'], 'max_ops_per_day' => $mandate->max_ops_per_day,
            'max_increase_percent' => $mandate->max_increase_percent, 'replaced' => $previous?->getKey(),
        ]);

        return ApiResponse::success($this->payload($row), 'Execution mandate granted.');
    }

    public function destroy(Request $request, string $project, AuditLogger $audit): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->hasPermission('ai.manage'), 403);
        $row = Project::query()->findOrFail($project);

        $active = AgentExecutionMandate::activeFor((string) $row->getKey());
        if ($active !== null) {
            $active->forceFill(['revoked_at' => Carbon::now(), 'revoked_by' => $user->getKey()])->save();
            $audit->log(action: 'agents.mandate.revoked', entityType: AgentExecutionMandate::class, entityId: (string) $active->getKey());
        }

        return ApiResponse::success($this->payload($row), 'Execution mandate revoked.');
    }

    /** @return array<string, mixed> */
    private function payload(Project $project): array
    {
        $m = AgentExecutionMandate::activeFor((string) $project->getKey());

        return [
            'active' => $m === null ? null : [
                'id' => $m->getKey(), 'actions' => $m->actions, 'providers' => $m->providers, 'granted_by' => $m->granted_by,
                'granted_at' => $m->granted_at?->toIso8601String(), 'expires_at' => $m->expires_at?->toIso8601String(),
                'max_ops_per_day' => $m->max_ops_per_day, 'used_today' => $m->usedToday(), 'max_increase_percent' => $m->max_increase_percent, 'note' => $m->note,
                'continuous' => $m->continuous, 'continuous_every_days' => $m->continuous_every_days,
            ],
            'actions' => ProposalAction::values(),
            'max_days' => AgentExecutionMandate::MAX_DAYS,
            // What each platform will actually run today: a mandate never makes a platform executable.
            'execution' => collect(CapabilityMatrix::PROVIDERS)->mapWithKeys(fn (string $p): array => [$p => ExecutionGate::state($p)])->all(),
        ];
    }
}
