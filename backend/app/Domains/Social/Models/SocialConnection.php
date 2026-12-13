<?php

declare(strict_types=1);

namespace App\Domains\Social\Models;

use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** SOCIAL-ACCOUNTS-001 — one person's consent for one platform, for one project. The tokens never leave the server. */
final class SocialConnection extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    protected $fillable = [
        'tenant_id', 'project_id', 'influencer_id', 'provider', 'access_token', 'refresh_token', 'token_expires_at',
        'scopes', 'status', 'last_error', 'created_by',
    ];

    protected $hidden = ['access_token', 'refresh_token'];

    protected $casts = [
        'access_token' => 'encrypted',
        'refresh_token' => 'encrypted',
        'token_expires_at' => 'datetime',
        'scopes' => 'array',
    ];

    /** A deleted project is soft-deleted, so its connections must be filtered out of every sweep. */
    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }
}
