<?php

declare(strict_types=1);

namespace App\Domains\ClientWorkspaces\Services;

use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Lifecycle\ProjectStatus;
use App\Domains\Projects\Models\Project;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * CLIENT-NAME-ONE-001 (Owner 2026-12-17, «عالجها برمجيا بحيث ما يتكرر»).
 *
 * «ويم ماركت» and «رحاب الحرمين» each became a client and a project of the same name, then the project went under its
 * real client and the client stayed behind empty; choosing it read «لا مشروع» everywhere. The rule that keeps the
 * picker honest, checked by every place that names a client or a project:
 *
 *  - a live client's name belongs to no other live client;
 *  - a live client's name belongs to no live project of ANOTHER client (its own project may carry it: the one unit);
 *  - a project's name belongs to no other live client, and to no other live project of its own client.
 *
 * Names are compared through NameKey, so «أفق» and «افق» are one name. Live = not archived and not deleted, so an
 * archived duplicate never holds a name and a restored one is checked again.
 */
final class NameCollisions
{
    /**
     * Live clients of the tenant named $name, other than $exceptClientId.
     *
     * @return Collection<int, ClientWorkspace>
     */
    public static function clients(string $tenantId, string $name, ?string $exceptClientId = null): Collection
    {
        $key = NameKey::of($name);
        if ($key === '') {
            return new Collection;
        }

        return ClientWorkspace::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)->whereNull('deleted_at')->whereNull('archived_at')
            ->when($exceptClientId !== null, fn ($q) => $q->whereKeyNot($exceptClientId))
            ->get(['id', 'tenant_id', 'name'])
            ->filter(fn (ClientWorkspace $c): bool => NameKey::of($c->name) === $key)
            ->values();
    }

    /**
     * Live projects (not archived, not deleted) of the tenant named $name, each with `client_name` set, optionally only
     * outside one client or only inside one client, other than $exceptProjectId.
     *
     * @return Collection<int, Project>
     */
    public static function projects(string $tenantId, string $name, ?string $outsideClientId = null, ?string $insideClientId = null, ?string $exceptProjectId = null): Collection
    {
        $key = NameKey::of($name);
        if ($key === '') {
            return new Collection;
        }
        $found = Project::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)->whereNull('deleted_at')
            ->when($outsideClientId !== null, fn ($q) => $q->where(fn ($w) => $w->whereNull('client_workspace_id')->orWhere('client_workspace_id', '!=', $outsideClientId)))
            ->when($insideClientId !== null, fn ($q) => $q->where('client_workspace_id', $insideClientId))
            ->when($exceptProjectId !== null, fn ($q) => $q->whereKeyNot($exceptProjectId))
            ->get(['id', 'tenant_id', 'client_workspace_id', 'name', 'status'])
            ->filter(fn (Project $p): bool => self::holdsName($p) && NameKey::of($p->name) === $key)
            ->values();
        if ($found->isEmpty()) {
            return $found;
        }
        $clients = ClientWorkspace::withoutGlobalScopes()->withTrashed()
            ->whereIn('id', $found->pluck('client_workspace_id')->filter()->unique()->all())->pluck('name', 'id');
        foreach ($found as $p) {
            $p->setAttribute('client_name', (string) ($clients[$p->client_workspace_id] ?? ''));
        }

        return $found;
    }

    /**
     * A project holds its name until it is archived or deleted: a draft (or a request still being set up) holds it too,
     * so its status is read through the one lifecycle vocabulary, legacy spellings included.
     */
    public static function holdsName(Project $p): bool
    {
        return ! in_array(ProjectStatus::normalise((string) $p->status), [ProjectStatus::Archived, ProjectStatus::Deleted], true);
    }

    /** Why $name cannot be a client's name (a new client, a rename, a restore); null when it can. */
    public static function clientRefusal(string $tenantId, string $name, ?string $clientId = null): ?string
    {
        if (($other = self::clients($tenantId, $name, $clientId)->first()) !== null) {
            return __('names.client_exists', ['name' => $other->name]);
        }
        if (($project = self::projects($tenantId, $name, $clientId)->first()) !== null) {
            return __('names.project_exists', ['name' => $project->name, 'client' => $project->getAttribute('client_name')]);
        }

        return null;
    }

    /**
     * Why $name cannot be the name of a project of $clientId (a new project, a rename, a move there); null when it can.
     * $ignoreClientId is a client the caller is about to archive (the empty client a move leaves), which holds no name.
     */
    public static function projectRefusal(string $tenantId, string $name, string $clientId, ?string $projectId = null, ?string $ignoreClientId = null): ?string
    {
        $other = self::clients($tenantId, $name, $clientId)->first(fn (ClientWorkspace $c): bool => (string) $c->getKey() !== $ignoreClientId);
        if ($other !== null) {
            return __('names.project_is_client', ['name' => $other->name]);
        }
        if (($twin = self::projects($tenantId, $name, null, $clientId, $projectId)->first()) !== null) {
            return __('names.project_twice', ['name' => $twin->name]);
        }

        return null;
    }

    /**
     * Hold the tenant's lock on one client name until the transaction ends, so two people adding the same name at the
     * same moment (from «أضف ميزانية» and «عميل جديد», or a double click) make one client, never two. Inside a transaction.
     */
    public static function lockClientName(string $tenantId, string $name): void
    {
        DB::select('select pg_advisory_xact_lock(hashtext(?))', ['client-name:'.$tenantId.':'.NameKey::of($name)]);
    }

    /**
     * A name the system gives a project by itself (a copy, a request turned into work): $name when it is free under
     * $clientId, otherwise «$name 2», «$name 3» … so no twin is ever made without a person choosing it.
     */
    public static function freeProjectName(string $tenantId, string $name, string $clientId, string $pattern = '%s %d'): string
    {
        $candidate = $name;
        for ($i = 2; self::projectRefusal($tenantId, $candidate, $clientId) !== null && $i < 1000; $i++) {
            $candidate = sprintf($pattern, $name, $i);
        }

        return $candidate;
    }

    /** @throws ValidationException */
    public static function assertClient(string $tenantId, string $name, ?string $clientId = null, string $field = 'name'): void
    {
        if (($why = self::clientRefusal($tenantId, $name, $clientId)) !== null) {
            throw ValidationException::withMessages([$field => [$why]]);
        }
    }

    /** @throws ValidationException */
    public static function assertProject(string $tenantId, string $name, string $clientId, ?string $projectId = null, string $field = 'name'): void
    {
        if (($why = self::projectRefusal($tenantId, $name, $clientId, $projectId)) !== null) {
            throw ValidationException::withMessages([$field => [$why]]);
        }
    }
}
