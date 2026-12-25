<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Http\Controllers;

use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\ClientWorkspaces\Services\ClientAccess;
use App\Domains\Funding\Services\SourceFreshness;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Projects\Lifecycle\LiveProjects;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\AdPlatforms;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * INTEGRATIONS-ALL-CLIENTS-001 / PROJECT-IS-THE-UNIT-001 — every project the reader reaches, with what its linked sources are doing, in ONE read.
 *
 * A project's sources are the ad accounts it has selected (an active binding). One row per PROJECT, its client beside it: how many
 * sources, how many need an action, the newest SUCCESSFUL sync, and each problem by platform with its recorded reason. «يحتاج إجراء»
 * is the same judgement the budgets use for stale data (`SourceFreshness::reason`): a failed last sync, lost access, never synced, or
 * a last good sync older than two hours. A project with no linked source, and a client with no project, are listed and say so, never hidden.
 */
final class ClientsIntegrationOverviewController extends Controller
{
    public function __construct(private readonly ClientAccess $access) {}

    public function __invoke(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user instanceof User && $user->hasPermission('integrations.view'), 403);

        $clients = ClientWorkspace::query()->whereNull('archived_at');
        $this->access->restrictQuery($clients, $user);
        $names = $clients->orderBy('name')->pluck('name', 'id');
        $ceilings = $this->access->projectCeilings($user);

        // PROJECT-LIFECYCLE-001 — listed projects (draft/active/paused); archived and deleted only under «المؤرشفة».
        $projects = LiveProjects::constrainListed(DB::table('projects')->whereIn('client_workspace_id', $names->keys()->all()))->orderBy('name')->get(['id', 'name', 'client_workspace_id'])
            ->filter(fn ($p): bool => $this->access->projectAllowed($ceilings, (string) $p->client_workspace_id, (string) $p->id));
        $projectIds = $projects->pluck('id')->map(static fn ($v): string => (string) $v)->all();

        $bindings = DB::table('project_integration_bindings')->where('is_active', true)->whereIn('project_id', $projectIds)
            ->get(['project_id', 'external_account_id']);
        $accounts = ExternalAccount::query()->whereIn('id', $bindings->pluck('external_account_id')->unique()->all())->where('account_type', 'ad_account')
            ->get(['id', 'provider', 'name', 'last_synced_at', 'last_sync_error_category', 'access_lost_at'])->keyBy(fn (ExternalAccount $a): string => (string) $a->id);

        $now = Carbon::now();
        $byProject = [];
        foreach ($bindings as $b) {
            $a = $accounts[(string) $b->external_account_id] ?? null;
            if ($a !== null) {
                $byProject[(string) $b->project_id][(string) $a->id] = $a;
            }
        }

        /*
         * PROJECT-IS-THE-UNIT-001 — Owner 2026-12-23: sources belong to a project, so a row is a PROJECT with its client beside it. A
         * client with no project yet keeps one row of its own: it is listed, never hidden.
         */
        $units = $names->flatMap(static function (string $name, string $id) use ($projects): array {
            $own = $projects->filter(static fn ($p): bool => (string) $p->client_workspace_id === $id)
                ->map(static fn ($p): array => ['client_id' => $id, 'client_name' => $name, 'project_id' => (string) $p->id, 'project_name' => (string) $p->name])->values()->all();

            return $own === [] ? [['client_id' => $id, 'client_name' => $name, 'project_id' => null, 'project_name' => null]] : $own;
        })->values();

        $rows = $units->map(function (array $unit) use ($byProject, $now): array {
            $list = collect($unit['project_id'] === null ? [] : ($byProject[$unit['project_id']] ?? []));
            $issues = $list->map(function (ExternalAccount $a) use ($now): ?array {
                $reason = SourceFreshness::reason($a, $now);

                return $reason === null ? null : [
                    'provider' => AdPlatforms::canonical((string) $a->provider), 'account' => $a->name, 'reason' => $reason,
                    'error_category' => $a->last_sync_error_category, 'last_synced_at' => $a->last_synced_at?->toIso8601String(),
                ];
            })->filter()->values()->all();
            $last = $list->map(fn (ExternalAccount $a) => $a->last_synced_at)->filter()->max();
            /*
             * INTEGRATIONS-ALL-CLIENTS-002 — every source of the project, healthy ones included, so its row can show each
             * account's own state and sync it in place (Owner 2026-12-25: «الصف يحتوي على اكثر معلومات وتحكم اكثر»).
             * Additive: the fields above are unchanged.
             */
            $sources = AdPlatforms::sortRows($list->map(function (ExternalAccount $a) use ($now): array {
                return [
                    'id' => (string) $a->id,
                    'provider' => AdPlatforms::canonical((string) $a->provider),
                    'name' => $a->name,
                    'reason' => SourceFreshness::reason($a, $now),
                    'error_category' => $a->last_sync_error_category,
                    'last_synced_at' => $a->last_synced_at?->toIso8601String(),
                ];
            })->values()->all(), 'provider');

            return $unit + [
                'sources' => $list->count(),
                'platforms' => AdPlatforms::sort($list->pluck('provider')->map(fn ($p): string => AdPlatforms::canonical((string) $p))->unique()->values()->all()),
                'needs_action' => $issues !== [],
                'issues' => $issues,
                'accounts' => $sources,
                'last_success_at' => $last?->toIso8601String(),
            ];
        })->values();

        return ApiResponse::success($rows->all(), 'Integrations by project.', [
            'needs_action' => $rows->where('needs_action', true)->count(),
            'total' => $rows->count(),
        ]);
    }
}
