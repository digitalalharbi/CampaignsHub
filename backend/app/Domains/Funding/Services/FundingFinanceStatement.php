<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Support\AccountTwins;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * FINANCE-STATEMENT-001 — Owner 2026-12-01: the accountant reads «كم صُرف في الشهر لكل عميل ولكل منصة» and matches it against the
 * platforms' invoices; budgets, remaining and delivery belong to the projects team. This is the month's spend only, in two shapes:
 *
 *  - the matrix: one row per CLIENT (its projects added together), one column per platform that spent, the client's total and its
 *    share, and a totals row — the figures are `FundingMonth`'s, each platform rounded once, so they equal the board and the
 *    projects statement to the hallala;
 *  - the reconciliation: one row per ad account, grouped by platform, in the currency the platform invoices (USD, EUR…) beside its
 *    riyal value and the rate — the line an invoice is matched against.
 *
 * Nothing here is computed twice: the matrix reads the same month figures the board does, the accounts read the same
 * `funding_spend_days` rows the board adds up.
 */
final class FundingFinanceStatement
{
    /** The platforms in the product's one order; a platform with no spend in the period has no column. */
    public const ORDER = ['snapchat', 'tiktok', 'meta', 'google_ads', 'x', 'linkedin', 'openai_ads'];

    /**
     * @param  Collection<int, ProjectFunding>  $fundings
     * @param  Collection<string, string>  $names  client workspace id → name
     * @param  Closure(ProjectFunding): array<string, mixed>  $lens  the month's `FundingMonth::figures` for one budget
     * @return array{clients: list<array{name: string, platforms: array<string, float>, total: float, share: float|null}>, platforms: list<string>, columns: array<string, float>, total: float, accounts: list<array{provider: string, sar: float, own: array<string, float>, rows: list<array<string, mixed>>}>, account_count: int}
     */
    public function build(Collection $fundings, Collection $names, Closure $lens, string $from, string $to): array
    {
        $clients = [];
        $projectClient = [];
        foreach ($fundings as $f) {
            $m = $lens($f);
            if (abs((float) $m['spent']) < 0.005) {
                continue;
            }
            $cid = (string) $f->client_workspace_id;
            $projectClient[(string) $f->project_id] = $cid;
            $clients[$cid] ??= ['name' => (string) ($names[$cid] ?? ($f->project->name ?? '')), 'platforms' => [], 'total' => 0.0, 'share' => null];
            foreach ($m['by_platform'] as $p) {
                $key = self::key((string) $p['provider']);
                $clients[$cid]['platforms'][$key] = ($clients[$cid]['platforms'][$key] ?? 0.0) + (float) $p['spent'];
            }
        }

        $columns = [];
        foreach ($clients as &$c) {
            $c['platforms'] = array_map(static fn (float $v): float => round($v, 2), $c['platforms']);
            $c['total'] = round(array_sum($c['platforms']), 2);
            foreach ($c['platforms'] as $k => $v) {
                $columns[$k] = ($columns[$k] ?? 0.0) + $v;
            }
        }
        unset($c);
        $columns = array_filter(array_map(static fn (float $v): float => round($v, 2), $columns), static fn (float $v): bool => abs($v) >= 0.005);
        $platforms = array_values(array_filter(self::ORDER, static fn (string $p): bool => isset($columns[$p])));
        foreach (array_keys($columns) as $k) {
            if (! in_array($k, $platforms, true)) {
                $platforms[] = $k; // a provider outside the known list is still shown, never dropped
            }
        }
        $total = round(array_sum($columns), 2);
        foreach ($clients as &$c) {
            $c['share'] = $total > 0 ? $c['total'] / $total : null;
        }
        unset($c);
        $clients = array_values($clients);
        usort($clients, static fn (array $a, array $b): int => $b['total'] <=> $a['total']);

        return [
            'clients' => $clients,
            'platforms' => $platforms,
            'columns' => array_map(static fn (string $p): float => $columns[$p], array_combine($platforms, $platforms)),
            'total' => $total,
        ] + $this->accounts(array_keys($projectClient), $projectClient, $names, $columns, $platforms, $from, $to);
    }

    /**
     * Each ad account's month in the currency its platform bills, with the riyal value and the rate(s) it was made with.
     *
     * @param  list<string>  $projectIds
     * @param  array<string, string>  $projectClient
     * @param  Collection<string, string>  $names
     * @param  array<string, float>  $columns
     * @param  list<string>  $platforms
     * @return array{accounts: list<array{provider: string, sar: float, own: array<string, float>, rows: list<array<string, mixed>>}>, account_count: int}
     */
    private function accounts(array $projectIds, array $projectClient, Collection $names, array $columns, array $platforms, string $from, string $to): array
    {
        if ($projectIds === []) {
            return ['accounts' => [], 'account_count' => 0];
        }
        $accountNames = DB::table('external_accounts')->pluck('name', 'id')->all();
        $rows = DB::table('funding_spend_days')->whereIn('project_id', $projectIds)->whereBetween('spend_date', [$from, $to])
            ->selectRaw('project_id, provider, external_account_id, original_currency, SUM(original_amount) AS o, SUM(amount_sar) AS s, COUNT(*) FILTER (WHERE amount_sar IS NULL) AS missing, MIN(rate) AS rmin, MAX(rate) AS rmax')
            ->groupBy('project_id', 'provider', 'external_account_id', 'original_currency')->get();
        $rows = self::oneLinePerPlatformAccount($rows);

        $groups = [];
        $count = 0;
        foreach ($rows as $r) {
            $own = round((float) $r->o, 2);
            $sar = (int) $r->missing > 0 ? null : round((float) $r->s, 2);
            if (abs($own) < 0.005 && abs((float) $sar) < 0.005) {
                continue; // an account that spent nothing has no line to match
            }
            $key = self::key((string) $r->provider);
            $currency = strtoupper((string) ($r->original_currency ?? ''));
            $groups[$key]['rows'][] = [
                'account' => (string) ($accountNames[$r->external_account_id] ?? ''),
                'client' => (string) ($names[$projectClient[(string) $r->project_id] ?? ''] ?? ''),
                'own' => $own,
                'currency' => $currency,
                'sar' => $sar,
                'rate' => $r->rmin === null ? null : ((float) $r->rmin === (float) $r->rmax ? round((float) $r->rmin, 6) : [round((float) $r->rmin, 6), round((float) $r->rmax, 6)]),
            ];
            $groups[$key]['own'][$currency] = ($groups[$key]['own'][$currency] ?? 0.0) + $own;
            $count++;
        }

        $out = [];
        foreach ([...$platforms, ...array_diff(array_keys($groups), $platforms)] as $p) {
            if (! isset($groups[$p])) {
                continue;
            }
            $g = $groups[$p];
            usort($g['rows'], static fn (array $a, array $b): int => ($b['sar'] ?? 0) <=> ($a['sar'] ?? 0));
            // The group's riyal total is the matrix column's, so the two sections of one file can never disagree.
            $out[] = ['provider' => $p, 'sar' => $columns[$p] ?? round(array_sum(array_map(static fn (array $x): float => (float) $x['sar'], $g['rows'])), 2),
                'own' => array_map(static fn (float $v): float => round($v, 2), $g['own']), 'rows' => $g['rows']];
        }

        return ['accounts' => $out, 'account_count' => $count];
    }

    /**
     * TWIN-SPEND-ONCE-001 — the invoice line is the PLATFORM account's: two rows of one account (the same account reached through
     * two connections, {@see AccountTwins}) are added into one line, under the first row's id, so the accountant matches one figure
     * against one invoice. Rows of the grouped query: project_id, provider, external_account_id, original_currency, o, s, missing,
     * rmin, rmax, and optionally dmin, dmax, src.
     *
     * @param  iterable<int, object>  $rows
     * @return list<object>
     */
    public static function oneLinePerPlatformAccount(iterable $rows): array
    {
        $rows = is_array($rows) ? $rows : iterator_to_array($rows, false);
        $keys = AccountTwins::keys(array_map(static fn (object $r): string => (string) $r->external_account_id, $rows));

        $merged = [];
        foreach ($rows as $r) {
            $k = $r->project_id.'|'.$r->provider.'|'.($keys[(string) $r->external_account_id] ?? 'row:'.$r->external_account_id).'|'.($r->original_currency ?? '');
            if (! isset($merged[$k])) {
                $merged[$k] = clone $r;

                continue;
            }
            $m = $merged[$k];
            $m->o = (float) $m->o + (float) $r->o;
            $m->s = $m->s === null && $r->s === null ? null : (float) $m->s + (float) $r->s;
            $m->missing = (int) $m->missing + (int) $r->missing;
            $m->rmin = $m->rmin === null ? $r->rmin : ($r->rmin === null ? $m->rmin : min((float) $m->rmin, (float) $r->rmin));
            $m->rmax = $m->rmax === null ? $r->rmax : ($r->rmax === null ? $m->rmax : max((float) $m->rmax, (float) $r->rmax));
            foreach (['dmin' => 'min', 'dmax' => 'max'] as $field => $pick) {
                if (property_exists($m, $field)) {
                    $a = $m->{$field};
                    $b = $r->{$field} ?? null;
                    $m->{$field} = $a === null ? $b : ($b === null ? $a : ($pick === 'min' ? min((string) $a, (string) $b) : max((string) $a, (string) $b)));
                }
            }
            if (property_exists($m, 'src') && ($m->src ?? null) !== ($r->src ?? null) && ($r->src ?? null) !== null) {
                $m->src = $m->src === null ? $r->src : 'mixed';
            }
        }

        return array_values($merged);
    }

    /** One spelling per platform, whatever the connector registered it under. */
    public static function key(string $provider): string
    {
        return match ($provider) {
            'google' => 'google_ads',
            'chatgpt_ads' => 'openai_ads',
            default => $provider,
        };
    }

    /** The month's label, the way the rest of the statement says it. */
    public static function monthName(string $from, bool $ar): string
    {
        return Carbon::parse($from)->locale($ar ? 'ar' : 'en')->translatedFormat('F Y');
    }
}
