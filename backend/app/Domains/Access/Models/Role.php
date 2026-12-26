<?php

declare(strict_types=1);

namespace App\Domains\Access\Models;

use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Support\Str;

/**
 * A role groups permissions. Roles are tenant-scoped (tenant_id) or system-wide (tenant_id null).
 */
final class Role extends Model
{
    protected $fillable = ['uuid', 'tenant_id', 'name', 'label', 'slug', 'based_on', 'is_system', 'pages'];

    /** ROLE-CONTROL-FULL-001 — `pages`: page → shown (true) or hidden (false), over the product's own list; null keeps it. */
    protected $casts = ['is_system' => 'bool', 'pages' => 'array'];

    protected static function booted(): void
    {
        self::creating(function (Role $role): void {
            if (empty($role->uuid)) {
                $role->uuid = (string) Str::uuid();
            }
        });
    }

    /**
     * TEAM-ROLES-NAMED-001 — the ready-made role this one behaves like for budget notices, summary defaults and the
     * home board: itself when it is one, or the one it was started from. Never the agency manager: that role is
     * not copied, so a role the workspace made can never be routed as the workspace's administrator.
     */
    public function preset(): ?string
    {
        return self::presetOf((string) $this->slug, $this->based_on === null ? null : (string) $this->based_on);
    }

    /** The same rule over a raw row (`roles.slug`, `roles.based_on`), for the queries that never load a model. */
    public static function presetOf(string $slug, ?string $basedOn): ?string
    {
        if (WorkspaceRolePresets::isPreset($slug)) {
            return $slug;
        }

        return $basedOn !== null && $basedOn !== WorkspaceRolePresets::OWNER && WorkspaceRolePresets::isPreset($basedOn) ? $basedOn : null;
    }

    /** The name a reader sees: the workspace's own label, else the product's name for a ready-made role, else the name typed. */
    public function displayName(bool $ar): string
    {
        $label = trim((string) ($this->label ?? ''));
        if ($label !== '') {
            return $label;
        }

        $preset = WorkspaceRolePresets::all()[(string) $this->slug] ?? null;

        return $preset !== null ? (string) ($ar ? $preset['ar'] : $preset['en']) : (string) $this->name;
    }

    public function permissions(): BelongsToMany
    {
        return $this->belongsToMany(Permission::class);
    }

    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class);
    }

    public function givePermissionTo(string ...$keys): void
    {
        $ids = Permission::whereIn('key', $keys)->pluck('id');
        $this->permissions()->syncWithoutDetaching($ids);
    }
}
