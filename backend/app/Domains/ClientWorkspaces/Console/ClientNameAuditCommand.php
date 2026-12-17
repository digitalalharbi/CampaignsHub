<?php

declare(strict_types=1);

namespace App\Domains\ClientWorkspaces\Console;

use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\ClientWorkspaces\Services\NameCollisions;
use App\Domains\ClientWorkspaces\Services\NameKey;
use App\Domains\Projects\Models\Project;
use Illuminate\Console\Command;

/**
 * CLIENT-NAME-ONE-001 — read only. Lists, per workspace, every place where a name means two things: two live clients of
 * one name, a live client named as another client's live project, two live projects of one client with one name, and a
 * live client with no project left. Nothing is changed; what to archive or rename stays a person's decision.
 */
final class ClientNameAuditCommand extends Command
{
    protected $signature = 'clients:name-audit {--tenant= : One workspace id}';

    protected $description = 'Read only: client and project names that collide, and clients left with no project.';

    public function handle(): int
    {
        $tenant = $this->option('tenant');
        $clients = ClientWorkspace::withoutGlobalScopes()->whereNull('deleted_at')->whereNull('archived_at')
            ->when(is_string($tenant) && $tenant !== '', fn ($q) => $q->where('tenant_id', $tenant))
            ->get(['id', 'tenant_id', 'name']);
        $projects = Project::withoutGlobalScopes()->whereNull('deleted_at')
            ->when(is_string($tenant) && $tenant !== '', fn ($q) => $q->where('tenant_id', $tenant))
            ->get(['id', 'tenant_id', 'client_workspace_id', 'name', 'status']);
        $live = $projects->filter(fn (Project $p): bool => NameCollisions::holdsName($p));

        $rows = [];
        foreach ($clients->groupBy('tenant_id') as $tenantId => $tenantClients) {
            $tenantLive = $live->where('tenant_id', $tenantId);
            foreach ($tenantClients->groupBy(fn (ClientWorkspace $c): string => NameKey::of($c->name)) as $group) {
                if ($group->count() > 1) {
                    $rows[] = [$tenantId, 'two_clients', $group->pluck('name')->implode(' | '), $group->pluck('id')->implode(' ')];
                }
            }
            foreach ($tenantClients as $client) {
                $other = $tenantLive->first(fn (Project $p): bool => (string) $p->client_workspace_id !== (string) $client->id && NameKey::same($p->name, $client->name));
                if ($other !== null) {
                    $rows[] = [$tenantId, 'client_named_as_project', $client->name, $client->id.' ~ project '.$other->id];
                }
                if (! $projects->contains(fn (Project $p): bool => (string) $p->client_workspace_id === (string) $client->id)) {
                    $rows[] = [$tenantId, 'client_without_project', $client->name, (string) $client->id];
                }
            }
            foreach ($tenantLive->groupBy(fn (Project $p): string => $p->client_workspace_id.'|'.NameKey::of($p->name)) as $group) {
                if ($group->count() > 1) {
                    $rows[] = [$tenantId, 'twin_projects', (string) $group->first()->name, $group->pluck('id')->implode(' ')];
                }
            }
        }

        $this->table(['workspace', 'finding', 'name', 'ids'], $rows);
        $this->line(count($rows).' finding(s). Nothing was changed.');

        return self::SUCCESS;
    }
}
