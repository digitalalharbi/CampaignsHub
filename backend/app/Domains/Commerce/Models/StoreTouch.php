<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Models;

use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use App\Support\Eloquent\MemoisesCastReads;
use Illuminate\Database\Eloquent\Model;

/** STORE-TRAIL-001 — one event the store's own script reported: a visit with ad evidence, a sign-in, an add to cart, a checkout, or the order. */
final class StoreTouch extends Model
{
    use HasUuidKey;
    use MemoisesCastReads;

    protected $fillable = [
        'tenant_id', 'external_account_id', 'kind', 'visitor_id', 'order_external_id', 'occurred_at',
        'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
        'click_id', 'click_id_provider', 'landing_path', 'referrer_host', 'event_key',
        // STORE-JOURNEY-001 — the store's own customer and cart ids, when the storefront knows them.
        'customer_external_id', 'cart_external_id',
        // TRACKER-ORDER-LEDGER-001 — what the storefront announced at the purchase.
        'order_value', 'order_currency', 'coupon', 'item_count',
    ];

    protected $casts = ['occurred_at' => 'datetime', 'order_value' => 'decimal:2', 'item_count' => 'integer'];
}
