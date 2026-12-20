<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Models;

use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/** STORE-TRAIL-001 — one event the store's own script reported: a visit with ad evidence, or the order the visitor completed. */
final class StoreTouch extends Model
{
    use HasUuidKey;

    protected $fillable = [
        'tenant_id', 'external_account_id', 'kind', 'visitor_id', 'order_external_id', 'occurred_at',
        'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
        'click_id', 'click_id_provider', 'landing_path', 'referrer_host', 'event_key',
    ];

    protected $casts = ['occurred_at' => 'datetime'];
}
