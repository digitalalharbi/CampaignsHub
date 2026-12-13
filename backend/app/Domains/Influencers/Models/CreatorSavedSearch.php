<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/** CREATOR-NETWORK-001 — a member’s saved filters. */
final class CreatorSavedSearch extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    protected $fillable = ['tenant_id', 'user_id', 'title', 'filters'];

    protected $casts = ['filters' => 'array'];

    protected $table = 'creator_saved_searches';
}
