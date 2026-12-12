<?php

declare(strict_types=1);

namespace App\Domains\Agents\Http\Controllers;

use App\Domains\Agents\Models\AgentSpendCap;
use App\Domains\Agents\Services\BudgetGuard;
use App\Domains\Agents\Services\SpendCaps;
use App\Domains\Audit\AuditLogger;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Projects\Models\Project;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/**
 * SPEND-CAPS-013 — the owner's ceilings on a project's budgets, listed with what each scope uses now, set, and lifted.
 *
 * One active cap per scope and kind: a new one replaces the old. Setting and lifting need the project's budget capability (the
 * route) and are audited. A cap changes nothing on a platform by itself; it refuses a raise that would pass it.
 */
final class AgentSpendCapController extends Controller
{
    public function index(Request $request, string $project, SpendCaps $caps): JsonResponse
    {
        $row = Project::query()->findOrFail($project);

        return ApiResponse::success($this->payload($row, $caps), 'Spend caps.');
    }

    public function store(Request $request, string $project, SpendCaps $caps, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'scope' => ['required', 'string', Rule::in(AgentSpendCap::SCOPES)],
            'kind' => ['required', 'string', Rule::in(AgentSpendCap::KINDS)],
            'provider' => ['nullable', 'string', 'max:32', 'required_if:scope,platform', 'required_if:scope,campaign'],
            'external_account_id' => ['nullable', 'string', 'max:64', 'required_if:scope,account'],
            'target_external_id' => ['nullable', 'string', 'max:128', 'required_if:scope,campaign'],
            'amount' => ['required', 'numeric', 'gt:0', 'max:1000000000'],
            'currency' => ['required', 'string', 'size:3'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);
        $row = Project::query()->findOrFail($project);
        if (($data['scope'] === 'account') && ! $this->accountIsTheProjects((string) $row->getKey(), (string) $data['external_account_id'])) {
            return ApiResponse::error('That ad account is not bound to this project.', ['external_account_id' => ['not_bound']], status: 422);
        }

        $same = AgentSpendCap::withoutGlobalScopes()->where('project_id', $row->getKey())->whereNull('revoked_at')
            ->where('scope', $data['scope'])->where('kind', $data['kind'])
            ->where('provider', $data['scope'] === 'project' || $data['scope'] === 'account' ? null : $data['provider'])
            ->where('external_account_id', $data['scope'] === 'account' ? $data['external_account_id'] : null)
            ->where('target_external_id', $data['scope'] === 'campaign' ? $data['target_external_id'] : null)->first();
        $same?->forceFill(['revoked_at' => Carbon::now(), 'revoked_by' => $request->user()?->getKey()])->save();

        $cap = AgentSpendCap::query()->create([
            'project_id' => $row->getKey(), 'scope' => $data['scope'], 'kind' => $data['kind'],
            'provider' => in_array($data['scope'], ['platform', 'campaign'], true) ? $data['provider'] : null,
            'external_account_id' => $data['scope'] === 'account' ? $data['external_account_id'] : null,
            'target_external_id' => $data['scope'] === 'campaign' ? $data['target_external_id'] : null,
            'amount' => $data['amount'], 'currency' => strtoupper((string) $data['currency']), 'note' => $data['note'] ?? null,
            'created_by' => $request->user()?->getKey(),
        ]);
        $audit->log(action: 'agents.spend_cap.set', entityType: AgentSpendCap::class, entityId: (string) $cap->getKey(), after: [
            'scope' => $cap->scope, 'kind' => $cap->kind, 'provider' => $cap->provider, 'amount' => $cap->amount, 'currency' => $cap->currency, 'replaced' => $same?->getKey(),
        ]);

        return ApiResponse::success($this->payload($row, $caps), 'Spend cap set.');
    }

    public function destroy(Request $request, string $project, string $cap, SpendCaps $caps, AuditLogger $audit): JsonResponse
    {
        $row = Project::query()->findOrFail($project);
        $found = AgentSpendCap::withoutGlobalScopes()->where('project_id', $row->getKey())->whereNull('revoked_at')->find($cap);
        abort_if($found === null, 404);
        $found->forceFill(['revoked_at' => Carbon::now(), 'revoked_by' => $request->user()?->getKey()])->save();
        $audit->log(action: 'agents.spend_cap.lifted', entityType: AgentSpendCap::class, entityId: (string) $found->getKey());

        return ApiResponse::success($this->payload($row, $caps), 'Spend cap lifted.');
    }

    private function accountIsTheProjects(string $projectId, string $accountId): bool
    {
        return ProjectIntegrationBinding::withoutGlobalScopes()->where('project_id', $projectId)->where('external_account_id', $accountId)->where('is_active', true)->exists()
            && ExternalAccount::withoutGlobalScopes()->whereKey($accountId)->exists();
    }

    /** @return array<string, mixed> */
    private function payload(Project $project, SpendCaps $caps): array
    {
        return [
            'caps' => $caps->active((string) $project->getKey())->map(fn (AgentSpendCap $c): array => [
                'id' => (string) $c->getKey(), 'scope' => $c->scope, 'kind' => $c->kind, 'provider' => $c->provider,
                'external_account_id' => $c->external_account_id, 'target_external_id' => $c->target_external_id,
                'amount' => $c->amount, 'currency' => $c->currency, 'used' => $caps->used($c, $c->kind), 'note' => $c->note,
            ])->values()->all(),
            'scopes' => AgentSpendCap::SCOPES, 'kinds' => AgentSpendCap::KINDS,
            // BUDGET-GUARD-001 — what the approved budget can still carry: reserve, committed, not yet recorded, and what is available.
            'budget_guard' => app(BudgetGuard::class)->reading($project),
        ];
    }
}
