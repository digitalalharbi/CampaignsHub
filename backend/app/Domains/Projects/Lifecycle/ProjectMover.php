<?php

declare(strict_types=1);

namespace App\Domains\Projects\Lifecycle;

use App\Domains\Audit\AuditLogger;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\ClientWorkspaces\Services\ClientManagementService;
use App\Domains\ClientWorkspaces\Services\NameCollisions;
use App\Domains\ClientWorkspaces\Services\NameKey;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * PROJECT-LIFECYCLE-001 §5 (builder N2) — «نقل المشروع لعميل آخر», inside the SAME workspace only.
 *
 * The project keeps its id, so every row keyed by `project_id` alone (metrics, campaigns' children, reports, rules,
 * schedules…) moves with it untouched. Rows that ALSO carry `client_workspace_id` are re-pointed per {@see self::TABLES};
 * `ProjectPurgePlanCoverageTest` fails when a table gains both columns and is not classified here.
 *
 * Never moved: logs (they record what was true then), billing documents (an invoice was issued to the client it names)
 * and the provider connection/credential rows (ad-platform side, rule 6). A target in another workspace — or one that is
 * archived/deleted — is refused. The move is logged in `project_status_transitions` (from = to = the status; reason
 * `moved`; the two client names as snapshots) and the audit log.
 *
 * SCOPE-PROJECT-REACH-001 (Owner 2026-12-16) — a project made with its own client («أضف ميزانية» or «عميل جديد» with a new
 * name) and then moved under the right client left that client behind with no project. It stayed in the client picker, and
 * choosing it read «لا مشروع» on every project page. So: the impact says when the old client is left with no project
 * (`from_client_left_empty`); the move may archive it in the same step (`archive_from_client`, with `clients.archive`), through
 * the one client archive (reversible from «العملاء»); and the moved project stops carrying the «one unit» mark of the client it
 * left (`meta.internal`), so it is one of its new client's projects like the others.
 */
final class ProjectMover
{
    public const MOVE = 'move';

    public const KEEP = 'keep';

    /** @var array<string, string> tables with BOTH project_id and client_workspace_id */
    public const TABLES = [
        'action_proposals' => self::MOVE,
        'ai_provider_credentials' => self::MOVE,
        'content_approvals' => self::MOVE,
        'delivery_packs' => self::MOVE,
        'external_campaigns' => self::MOVE,
        'funding_payments' => self::MOVE,
        'launch_plans' => self::MOVE,
        'message_threads' => self::MOVE,
        'platform_evidences' => self::MOVE,
        'project_funding' => self::MOVE,
        'project_integration_bindings' => self::MOVE,
        'tasks' => self::MOVE,
        'unified_campaigns' => self::MOVE,
        // Kept with the client they were true for.
        'invoices' => self::KEEP,
        'quotes' => self::KEEP,
        'app_notifications' => self::KEEP,
        'project_status_transitions' => self::KEEP,
        'integration_credentials' => self::KEEP,
        'provider_connections' => self::KEEP,
    ];

    public function __construct(private readonly AuditLogger $audit) {}

    /**
     * Why this move is refused, or null. Same answer for «not found» and «another workspace» (nothing is disclosed).
     */
    public function refusal(Project $project, string $targetClientId): ?string
    {
        $target = ClientWorkspace::withoutGlobalScopes()->withTrashed()->whereKey($targetClientId)->first();
        if ($target === null || (string) $target->tenant_id !== (string) $project->tenant_id) {
            return 'cross_workspace';
        }
        if ((string) $target->getKey() === (string) $project->client_workspace_id) {
            return 'same_client';
        }
        if ($target->deleted_at !== null || $target->archived_at !== null) {
            return 'target_not_active';
        }
        if (ProjectStatus::normalise($project->status) === ProjectStatus::Deleted) {
            return 'project_deleted';
        }
        // CLIENT-NAME-ONE-001 — a move never leaves two live clients, or a client and another client's project, on one name.
        $tenantId = (string) $project->tenant_id;
        $from = ClientWorkspace::withoutGlobalScopes()->whereKey($project->client_workspace_id)->whereNull('archived_at')->first();
        if ($from !== null && NameKey::same((string) $project->name, (string) $from->name) && ! $this->leftEmpty($from, $project)) {
            return 'leaves_client_name';
        }
        if (NameCollisions::projects($tenantId, (string) $project->name, null, (string) $target->getKey(), (string) $project->getKey())->isNotEmpty()) {
            return 'name_taken_in_target';
        }
        $fromId = $from === null ? null : (string) $from->getKey();
        if (NameCollisions::clients($tenantId, (string) $project->name, (string) $target->getKey())->contains(fn (ClientWorkspace $c): bool => (string) $c->getKey() !== $fromId)) {
            return 'name_is_client';
        }

        return null;
    }

    /** The person-facing sentence for a refusal code. */
    public function refusalMessage(?string $why, Project $project): ?string
    {
        return match ($why) {
            null => null,
            'same_client' => __('The project already belongs to this client.'),
            'target_not_active' => __('The target client is archived or deleted.'),
            'project_deleted' => __('A deleted project cannot be moved.'),
            'leaves_client_name' => __('names.move_leaves_name', ['name' => $project->name]),
            'name_taken_in_target' => __('names.project_twice', ['name' => $project->name]),
            'name_is_client' => __('names.project_is_client', ['name' => $project->name]),
            default => __('The client is not in this workspace.'),
        };
    }

    /**
     * CLIENT-NAME-ONE-001 — the project is its client's one unit (same name) and the client keeps nothing else: the client
     * is only the project's name, so it is archived with the move, always, never left as an empty name in the picker.
     */
    private function closesWithMove(?ClientWorkspace $from, Project $project): bool
    {
        return $from !== null && NameKey::same((string) $project->name, (string) $from->name) && $this->leftEmpty($from, $project);
    }

    /**
     * Read-only: what moving would re-point.
     *
     * @return array<string,mixed>
     */
    public function impact(Project $project, ?string $targetClientId): array
    {
        $from = ClientWorkspace::withoutGlobalScopes()->withTrashed()->whereKey($project->client_workspace_id)->first();
        $target = $targetClientId === null ? null : ClientWorkspace::withoutGlobalScopes()->whereKey($targetClientId)->where('tenant_id', $project->tenant_id)->first();

        $why = $targetClientId === null ? null : $this->refusal($project, $targetClientId);
        $moves = [];
        foreach (self::TABLES as $table => $strategy) {
            if ($strategy === self::MOVE) {
                $moves[$table] = $this->scoped($table, $project)->count();
            }
        }

        return [
            'project' => ['id' => (string) $project->getKey(), 'name' => (string) $project->name, 'status' => (string) $project->status],
            'from_client' => $from === null ? null : ['id' => (string) $from->getKey(), 'name' => (string) $from->name],
            'to_client' => $target === null ? null : ['id' => (string) $target->getKey(), 'name' => (string) $target->name],
            'refusal' => $why,
            'refusal_message' => $this->refusalMessage($why, $project),
            'moves' => $moves,
            'kept' => ['invoices' => $this->scoped('invoices', $project)->count(), 'quotes' => $this->scoped('quotes', $project)->count()],
            // People who reach the project through the OLD client (portal users, client team) stop reaching it.
            'from_client_left_empty' => $this->leftEmpty($from, $project),
            'from_client_closes_with_move' => $this->closesWithMove($from, $project),
            'from_client_portal_users' => $from === null ? 0 : DB::table('memberships as m')
                ->join('membership_scopes as s', 's.membership_id', '=', 'm.id')
                ->where('m.tenant_id', $project->tenant_id)->where('m.portal', 'portal')->where('m.status', 'active')
                ->where('s.scope_type', 'client_workspace')->where('s.scope_id', (string) $from->getKey())
                ->distinct()->count('m.user_id'),
            'ad_platforms_untouched' => true,
        ];
    }

    /**
     * @return array<string,int> table => rows re-pointed
     *
     * @throws InvalidLifecycleTransition
     */
    public function move(Project $project, string $targetClientId, ?User $actor, bool $archiveEmptiedClient = false): array
    {
        if (($why = $this->refusal($project, $targetClientId)) !== null) {
            throw new InvalidLifecycleTransition('Move refused: '.$why.'.');
        }

        return DB::transaction(function () use ($project, $targetClientId, $actor, $archiveEmptiedClient): array {
            $row = Project::withoutGlobalScopes()->whereKey($project->getKey())->lockForUpdate()->firstOrFail();
            $from = ClientWorkspace::withoutGlobalScopes()->withTrashed()->whereKey($row->client_workspace_id)->first();
            $to = ClientWorkspace::withoutGlobalScopes()->whereKey($targetClientId)->where('tenant_id', $row->tenant_id)->firstOrFail();

            $counts = [];
            foreach (self::TABLES as $table => $strategy) {
                if ($strategy === self::MOVE) {
                    $counts[$table] = $this->scoped($table, $row)->update(['client_workspace_id' => $to->getKey()]);
                }
            }
            // Its old client's «one unit» mark does not travel: under its new client it is one project among the others.
            $meta = is_array($row->meta) ? $row->meta : [];
            unset($meta['internal']);
            DB::table('projects')->where('id', $row->getKey())->where('tenant_id', $row->tenant_id)
                ->update(['client_workspace_id' => $to->getKey(), 'meta' => $meta === [] ? null : json_encode($meta, JSON_UNESCAPED_UNICODE), 'updated_at' => Carbon::now()]);

            $now = Carbon::now();
            $context = ['from_client_id' => $from?->getKey(), 'from_client_name' => $from?->name, 'to_client_id' => (string) $to->getKey(), 'to_client_name' => $to->name, 'rows' => array_filter($counts)];
            $id = (string) Str::uuid();
            DB::table('project_status_transitions')->insert([
                'id' => $id,
                'tenant_id' => $row->tenant_id,
                'project_id' => $row->getKey(),
                'client_workspace_id' => $to->getKey(),
                'name_snapshot' => $row->name,
                'client_name_snapshot' => $to->name,
                'from_status' => (string) $row->status,
                'to_status' => (string) $row->status,
                'actor_id' => $actor?->getKey(),
                'actor_name_snapshot' => $actor?->name,
                'reason' => 'moved',
                'context' => json_encode($context, JSON_UNESCAPED_UNICODE),
                'created_at' => $now->format('Y-m-d H:i:s.uP'),
            ]);
            $this->audit->log(
                action: 'project.moved',
                entityType: Project::class,
                entityId: (string) $row->getKey(),
                before: ['client_workspace_id' => $from?->getKey(), 'client' => $from?->name, 'name' => $row->name],
                after: ['client_workspace_id' => (string) $to->getKey(), 'client' => $to->name, 'name' => $row->name, 'transition_id' => $id, 'rows' => array_filter($counts)],
                reason: 'moved',
                userId: $actor?->getKey() === null ? null : (int) $actor->getKey(),
                tenantId: (string) $row->tenant_id,
            );
            // The client the project leaves with nothing in it is archived with the move when the mover asked for it, and
            // always when it was only this project's name (CLIENT-NAME-ONE-001). Without a person there is no archive.
            if ($actor !== null && $from !== null && (($archiveEmptiedClient && $this->leftEmpty($from, $row)) || $this->closesWithMove($from, $row))) {
                app(ClientManagementService::class)->archive($from, $actor, 'emptied_by_move');
                $counts['from_client_archived'] = 1;
            }
            $project->setRawAttributes(Project::withoutGlobalScopes()->whereKey($row->getKey())->firstOrFail()->getAttributes(), true);

            return $counts;
        });
    }

    /**
     * Whether the project's client keeps no other project once this one leaves it (a deleted one does not count), and is
     * still live — the client a move would leave as an empty name in the picker.
     */
    private function leftEmpty(?ClientWorkspace $client, Project $project): bool
    {
        if ($client === null || $client->deleted_at !== null || $client->archived_at !== null) {
            return false;
        }

        return ! Project::withoutGlobalScopes()
            ->where('tenant_id', $project->tenant_id)
            ->where('client_workspace_id', $client->getKey())
            ->whereKeyNot($project->getKey())
            ->whereNull('deleted_at')
            ->exists();
    }

    private function scoped(string $table, Project $project): Builder
    {
        return DB::table($table)->where('tenant_id', $project->tenant_id)->where('project_id', $project->getKey());
    }
}
