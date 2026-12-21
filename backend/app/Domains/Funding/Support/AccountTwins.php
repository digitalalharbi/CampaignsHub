<?php

declare(strict_types=1);

namespace App\Domains\Funding\Support;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * TWIN-SPEND-ONCE-001 — one platform account is one account in money, however many rows it has in `external_accounts`.
 *
 * ## The defect it closes (Owner 2026-12-21, NASEL)
 *
 * The same Meta ad account (act_1099582269349593) was reached through a second connection after a re-link, so it got a second
 * `external_accounts` row: a «twin», as {@see \App\Domains\Funding\Services\FundingAccountGuard} already calls it. Budget spend is
 * stored per (project, account ROW, day), and a row is never removed when its account is deselected, so the old row kept
 * 25 Oct – 27 Nov and the new row added 1 Nov – 21 Dec. 1–27 November was counted twice ($876.73, 3,287.72 ر.س), the budget
 * read an overspend that did not happen, and the monthly statement listed the one account as two lines.
 *
 * ## The rule
 *
 * Two rows are the same account when they name the same provider, account type and the provider's own id. A Meta connection
 * move retires a discovery twin by suffixing its id with `#superseded-…` ({@see \App\Domains\Integrations\Http\Controllers\MetaConnectionMigrationController}),
 * so the suffix is not part of the identity. A row that is not in `external_accounts` keeps its own id as its identity: it is
 * never merged with anything on a guess.
 *
 * Every caller is already narrowed to one project (and so one tenant); this class adds no tenant rule of its own.
 */
final class AccountTwins
{
    /**
     * Each account row's identity: rows that are the same platform account share one key.
     *
     * @param  list<string>  $accountIds
     * @return array<string, string> account row id => identity key
     */
    public static function keys(array $accountIds): array
    {
        $ids = array_values(array_unique(array_filter(array_map('strval', $accountIds), static fn (string $id): bool => $id !== '')));
        if ($ids === []) {
            return [];
        }

        $keys = [];
        // Only a real row id is looked up (the column is a uuid); anything else keeps its own identity below.
        foreach (array_chunk(array_values(array_filter($ids, static fn (string $id): bool => Str::isUuid($id))), 1000) as $chunk) {
            foreach (DB::table('external_accounts')->whereIn('id', $chunk)->get(['id', 'provider', 'account_type', 'external_id']) as $r) {
                $keys[(string) $r->id] = self::key((string) $r->provider, (string) $r->account_type, (string) $r->external_id);
            }
        }
        foreach ($ids as $id) {
            $keys[$id] ??= 'row:'.$id;
        }

        return $keys;
    }

    /** The identity of one platform account. */
    public static function key(string $provider, string $accountType, string $externalId): string
    {
        $base = preg_replace('/#superseded-[0-9a-f]+$/i', '', $externalId) ?? $externalId;

        return strtolower($provider).'|'.$accountType.'|'.$base;
    }

    /**
     * The last time each row was read from its platform, for choosing between two twins that are both selected.
     *
     * @param  list<string>  $accountIds
     * @return array<string, string> account row id => ISO time ('' when never read)
     */
    public static function syncedAt(array $accountIds): array
    {
        $ids = array_values(array_unique(array_filter(array_map('strval', $accountIds), static fn (string $id): bool => Str::isUuid($id))));
        if ($ids === []) {
            return [];
        }

        $out = [];
        foreach (array_chunk($ids, 1000) as $chunk) {
            foreach (DB::table('external_accounts')->whereIn('id', $chunk)->get(['id', 'last_synced_at']) as $r) {
                $out[(string) $r->id] = (string) ($r->last_synced_at ?? '');
            }
        }

        return $out;
    }
}
