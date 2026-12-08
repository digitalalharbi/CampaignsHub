<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Internal;

use App\Domains\Funding\Support\FundingMoney;

/**
 * BUDGET-GROUP-ADD-001 — Owner 2026-12-03 (Fursato): the accountant corrected, undid the correction and then ADDED a budget inside
 * the ten-minute grouping window. The three ledger entries joined one waiting message, and that message kept only the FIRST
 * entry's words: «عُدّلت ميزانية … المتبقي قبل: 69 ← بعد: 69. السبب: undo:adjustment. (3 حالات)» — the addition was never said.
 *
 * A grouped budget message now tells the net story of its window:
 * - the remaining BEFORE is the first entry's, the remaining AFTER is the last entry's;
 * - money put on or taken off the budget (أضاف، ميزانية جديدة، رصيد سابق، استرداد، تجديد، إزالة) outranks a correction, so an
 *   addition is never hidden behind an edit that came before or after it; two additions are summed and both references kept;
 * - a correction's reason is written in words, never the ledger's code («undo:adjustment»).
 */
final class BudgetGroupMerge
{
    /**
     * Higher is more important to the reader; a correction is the least. A stop («deleted») shares the top rank with the additions
     * (BUDGET-ARCHIVE-NOTICE-001): on a tie the latest entry speaks, so a budget stopped right after it was added says it was stopped,
     * with its reason, and one added again after a stop says it was added.
     */
    private const RANK = ['edited' => 0, 'refund' => 2, 'opening' => 3, 'deleted' => 5, 'added' => 5, 'created' => 5, 'renewed' => 5];

    /**
     * @param  array<string, mixed>  $waiting  the payload of the message already waiting in the window
     * @param  array<string, mixed>  $incoming  the payload of the entry that joins it
     * @return array<string, mixed>
     */
    public static function merge(array $waiting, array $incoming): array
    {
        $old = (string) ($waiting['variant'] ?? 'edited');
        $new = (string) ($incoming['variant'] ?? 'edited');
        $oldRank = self::RANK[$old] ?? 0;
        $newRank = self::RANK[$new] ?? 0;

        // The more important entry speaks; on a tie the latest does.
        $merged = $newRank >= $oldRank ? array_merge($waiting, self::facts($incoming)) : $waiting;

        // Two additions in one window: one sentence with their sum and both references.
        if (in_array($old, ['added', 'created'], true) && in_array($new, ['added', 'created'], true)
            && isset($waiting['amount_sar'], $incoming['amount_sar'])) {
            $sum = (float) $waiting['amount_sar'] + (float) $incoming['amount_sar'];
            $merged['amount_sar'] = $sum;
            $merged['amount'] = FundingMoney::format($sum, 'SAR', 0);
            $refs = array_values(array_unique(array_filter([(string) ($waiting['reference'] ?? ''), (string) ($incoming['reference'] ?? '')], static fn (string $r): bool => $r !== '' && $r !== '—')));
            $merged['reference'] = $refs === [] ? '—' : implode('، ', $refs);
            $merged['variant'] = $new === 'created' || $old === 'created' ? 'created' : 'added';
        }

        // Before is the window's first, after is its last — whichever entry speaks.
        foreach (['before', 'before_sar'] as $k) {
            if (array_key_exists($k, $waiting)) {
                $merged[$k] = $waiting[$k];
            }
        }
        foreach (['after', 'after_sar'] as $k) {
            if (array_key_exists($k, $incoming)) {
                $merged[$k] = $incoming[$k];
            }
        }

        return $merged;
    }

    /** A ledger reason in the reader's words: «undo:adjustment» → «تراجع عن قيد سابق» (never the ledger's code). */
    public static function reason(?string $raw, string $locale): string
    {
        $raw = trim((string) $raw);
        if ($raw === '') {
            return '—';
        }
        if (str_starts_with($raw, 'undo:')) {
            return (string) __('notifications_v2.budget_reason_undo', [], $locale);
        }

        return $raw;
    }

    /**
     * The facts of one entry, without the engine's own bookkeeping keys.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    private static function facts(array $payload): array
    {
        return array_filter($payload, static fn (string $k): bool => ! str_starts_with($k, '_'), ARRAY_FILTER_USE_KEY);
    }
}
