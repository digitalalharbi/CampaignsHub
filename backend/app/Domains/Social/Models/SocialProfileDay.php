<?php

declare(strict_types=1);

namespace App\Domains\Social\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/** SOCIAL-ACCOUNTS-001 — the profile's counts as read on one day; growth is the difference between days. */
final class SocialProfileDay extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    protected $fillable = ['tenant_id', 'social_profile_id', 'date', 'followers', 'posts_count'];

    protected $casts = ['date' => 'date:Y-m-d', 'followers' => 'integer', 'posts_count' => 'integer'];
}
