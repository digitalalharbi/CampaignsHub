<?php

declare(strict_types=1);

namespace App\Domains\Social\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/**
 * SOCIAL-ACCOUNTS-001 — one published item and the counts its platform gives for it.
 *
 * @property string $social_profile_id
 * @property ?string $thumbnail_url
 * @property ?string $url
 * @property ?int $views
 */
final class SocialPost extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    protected $fillable = [
        'tenant_id', 'social_profile_id', 'external_id', 'kind', 'caption', 'url', 'thumbnail_url', 'published_at',
        'views', 'reach', 'likes', 'comments', 'shares', 'saves', 'avg_watch_ms',
    ];

    protected $casts = [
        'published_at' => 'datetime',
        'views' => 'integer', 'reach' => 'integer', 'likes' => 'integer',
        'comments' => 'integer', 'shares' => 'integer', 'saves' => 'integer', 'avg_watch_ms' => 'integer',
    ];
}
