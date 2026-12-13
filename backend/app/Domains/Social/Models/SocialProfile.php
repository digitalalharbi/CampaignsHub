<?php

declare(strict_types=1);

namespace App\Domains\Social\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/** SOCIAL-ACCOUNTS-001 — a profile or page a consent reaches, in one project; optionally a creator's. */
final class SocialProfile extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    protected $fillable = [
        'tenant_id', 'project_id', 'social_connection_id', 'influencer_id', 'provider', 'external_id', 'handle', 'name',
        'avatar_url', 'url', 'followers', 'posts_count', 'profile_token', 'last_synced_at', 'last_error',
    ];

    protected $hidden = ['profile_token'];

    protected $casts = [
        'profile_token' => 'encrypted',
        'followers' => 'integer',
        'posts_count' => 'integer',
        'last_synced_at' => 'datetime',
    ];
}
