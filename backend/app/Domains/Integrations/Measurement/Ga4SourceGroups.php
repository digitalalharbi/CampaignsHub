<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Measurement;

/**
 * SITE-SOURCES-BOARD-001 (Owner 2026-12-22 23:49, «اختصرها بنفس مبدأ صفحة المتجر») — the website's orders in the store board's three
 * groups, from every session-campaign unit the match reads, so the groups add up to the website's own orders:
 *
 * - `ads`: visits the website classed to an ad platform (or to paid traffic of no known platform), one row per platform;
 * - `others`: visits with a known source that is not an ad (search, social, referral, a tagged link, email), one row per source;
 * - `unknown`: visits with no source at all (direct, or GA4's «not set»).
 *
 * A row names a platform or a source, never a campaign. A money figure with no rate for one of its days is null, never a partial sum.
 * Pure arithmetic over the units the caller scoped.
 */
final class Ga4SourceGroups
{
    /** Rows a group lists by name; the rest of the group is one «rest» row, so the list stays short and the group still adds up. */
    public const ROWS = 6;

    /**
     * @param  list<array{source: string, medium: string, sessions: float, purchases: float, revenue: float, revenue_usd: ?float, class: string}>  $units
     * @return array{total: array<string, ?float>, groups: list<array<string, mixed>>}
     */
    public static function build(array $units): array
    {
        $groups = ['ads' => [], 'others' => [], 'unknown' => []];
        $total = null;

        foreach ($units as $u) {
            $total = self::add($total, $u);
            $class = $u['class'];
            $source = trim($u['source']);
            $lower = strtolower($source);
            if (! in_array($class, Ga4PlatformGap::UNPAID, true)) {
                // The same class the platform's own figure is summed from, so the platform rows add up to what the match compares.
                $groups['ads'][$class] = self::row($groups['ads'][$class] ?? null, $u, $class, $class === 'other_paid' ? 'other_paid' : 'platform');
            } elseif ($class === 'direct' || $lower === '(direct)' || $lower === '(not set)' || $source === '') {
                $key = $class === 'direct' || $lower === '(direct)' ? 'direct' : 'not_set';
                $groups['unknown'][$key] = self::row($groups['unknown'][$key] ?? null, $u, $key, $key);
            } else {
                $key = self::sourceKey($source);
                $groups['others'][$key] = self::row($groups['others'][$key] ?? null, $u, $key, self::kind($u['medium'], $class), $source);
            }
        }

        $out = [];
        foreach ($groups as $key => $rows) {
            if ($rows === []) {
                continue;
            }
            $sum = null;
            foreach ($rows as $r) {
                $sum = self::merge($sum, $r['acc']);
            }
            $listed = array_values($rows);
            usort($listed, static fn (array $a, array $b): int => [$b['acc']['purchases'], $b['acc']['sessions']] <=> [$a['acc']['purchases'], $a['acc']['sessions']]);
            if ($key === 'others' && count($listed) > self::ROWS) {
                $rest = null;
                foreach (array_slice($listed, self::ROWS) as $r) {
                    $rest = self::merge($rest, $r['acc']);
                }
                $listed = array_slice($listed, 0, self::ROWS);
                $listed[] = ['key' => 'rest', 'kind' => 'rest', 'label' => null, 'acc' => $rest, 'mediums' => []];
            }
            $out[] = ['key' => $key] + self::shape($sum) + [
                'rows' => array_values(array_filter(array_map(static fn (array $r): array => [
                    'key' => $r['key'], 'kind' => $r['kind'], 'label' => $r['label'],
                ] + self::shape($r['acc']), $listed), static fn (array $r): bool => ($r['purchases'] ?? 0) > 0 || ($r['sessions'] ?? 0) > 0)),
            ];
        }

        return ['total' => self::shape($total), 'groups' => $out];
    }

    /**
     * The ads group listing only the platforms kept (none when `$keep` is null). The group's total and the website's total stay as they
     * are: they are the website's own orders, and a platform left unnamed is still an order the website received from an ad.
     *
     * @param  array<string, mixed>  $sources
     * @param  list<string>|null  $keep
     * @return array<string, mixed>
     */
    public static function keepAdRows(array $sources, ?array $keep): array
    {
        foreach ((array) ($sources['groups'] ?? []) as $i => $g) {
            if (is_array($g) && ($g['key'] ?? null) === 'ads') {
                $sources['groups'][$i]['rows'] = $keep === null ? [] : array_values(array_filter((array) ($g['rows'] ?? []), static fn ($r): bool => is_array($r) && in_array($r['key'] ?? null, $keep, true)));
            }
        }

        return $sources;
    }

    /** A source's one name across its spellings: «www.snapchat.com», «snapchat.com» and «snapchat» are one source. */
    public static function sourceKey(string $source): string
    {
        $s = strtolower(trim($source));
        $s = (string) preg_replace('/^(www|m|l|lm|web)\./', '', $s);
        $s = (string) preg_replace('/\.(com|sa|net|org|io|co|me)(\.[a-z]{2})?$/', '', $s);

        return $s === '' ? 'unknown' : $s;
    }

    /** What kind of source a medium makes it: search, social, referral, email, or a tagged link of the merchant's own. */
    public static function kind(string $medium, string $class): string
    {
        $m = strtolower(trim($medium));

        return match (true) {
            $class === 'organic' => 'search',
            $class === 'referral' => 'referral',
            in_array($m, ['social', 'sm', 'social-network', 'social_network', 'social-media', 'social_media', 'organic_social'], true) => 'social',
            in_array($m, ['email', 'e-mail', 'e_mail', 'newsletter'], true) => 'email',
            default => 'utm',
        };
    }

    /** @return array<string, mixed> */
    private static function row(?array $row, array $u, string $key, string $kind, ?string $label = null): array
    {
        $row ??= ['key' => $key, 'kind' => $kind, 'label' => $label, 'acc' => null, 'mediums' => []];
        $row['acc'] = self::add($row['acc'], $u);
        if ($label !== null) {
            // The row's kind and name follow the spelling that brought the most orders, then the most visits.
            $m = strtolower(trim($u['medium']));
            $row['mediums'][$m] = ($row['mediums'][$m] ?? ['p' => 0.0, 's' => 0.0, 'kind' => $kind, 'label' => $label]);
            $row['mediums'][$m]['p'] += $u['purchases'];
            $row['mediums'][$m]['s'] += $u['sessions'];
            $lead = $row['mediums'];
            uasort($lead, static fn (array $a, array $b): int => [$b['p'], $b['s']] <=> [$a['p'], $a['s']]);
            $first = reset($lead);
            $row['kind'] = $first['kind'];
            $row['label'] = $first['label'];
        }

        return $row;
    }

    /** @return array{sessions: float, purchases: float, revenue: float, revenue_usd: float, usd_complete: bool} */
    private static function add(?array $acc, array $u): array
    {
        $acc ??= ['sessions' => 0.0, 'purchases' => 0.0, 'revenue' => 0.0, 'revenue_usd' => 0.0, 'usd_complete' => true];
        $acc['sessions'] += (float) $u['sessions'];
        $acc['purchases'] += (float) $u['purchases'];
        $acc['revenue'] += (float) $u['revenue'];
        if ($u['revenue_usd'] === null) {
            $acc['usd_complete'] = $acc['usd_complete'] && (float) $u['revenue'] == 0.0;
        } else {
            $acc['revenue_usd'] += (float) $u['revenue_usd'];
        }

        return $acc;
    }

    /** @return array{sessions: float, purchases: float, revenue: float, revenue_usd: float, usd_complete: bool} */
    private static function merge(?array $acc, ?array $b): array
    {
        $acc ??= ['sessions' => 0.0, 'purchases' => 0.0, 'revenue' => 0.0, 'revenue_usd' => 0.0, 'usd_complete' => true];
        if ($b === null) {
            return $acc;
        }
        $acc['sessions'] += $b['sessions'];
        $acc['purchases'] += $b['purchases'];
        $acc['revenue'] += $b['revenue'];
        $acc['revenue_usd'] += $b['revenue_usd'];
        $acc['usd_complete'] = $acc['usd_complete'] && $b['usd_complete'];

        return $acc;
    }

    /** @return array{sessions: float, purchases: float, revenue: float, revenue_usd: ?float} */
    private static function shape(?array $t): array
    {
        $t ??= ['sessions' => 0.0, 'purchases' => 0.0, 'revenue' => 0.0, 'revenue_usd' => 0.0, 'usd_complete' => true];

        return [
            'sessions' => round($t['sessions'], 2),
            'purchases' => round($t['purchases'], 2),
            'revenue' => round($t['revenue'], 2),
            'revenue_usd' => $t['usd_complete'] ? round($t['revenue_usd'], 2) : null,
        ];
    }
}
