<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Tracking;

/**
 * STORE-TRAIL-001 — the public key a store's script carries: the store's id and a signature over it.
 *
 * It is not a secret (it sits in the storefront's page source) and it is not a credential: it only lets the script say «this event
 * belongs to this store». The signature stops anybody from naming a store id they were not given, so a stranger cannot write touches
 * against a store they merely guessed. Derived from the application key, so nothing is stored and nothing is committed.
 */
final class StoreTrackerKey
{
    public static function for(string $accountId): string
    {
        return $accountId.'.'.self::signature($accountId);
    }

    /** The store id a key names, or null when the key is malformed or its signature does not match. */
    public static function accountOf(string $key): ?string
    {
        $parts = explode('.', $key, 2);
        if (count($parts) !== 2 || ! preg_match('/^[0-9a-f-]{36}$/', $parts[0])) {
            return null;
        }

        return hash_equals(self::signature($parts[0]), $parts[1]) ? $parts[0] : null;
    }

    private static function signature(string $accountId): string
    {
        return substr(hash_hmac('sha256', 'store-tracker:'.$accountId, (string) config('app.key')), 0, 20);
    }
}
