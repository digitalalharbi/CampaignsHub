<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Services;

use App\Domains\Commerce\Models\StoreTouch;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Support\AdPlatforms;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * STORE-JOURNEY-001 (Owner 2026-12-22) — the store's own steps by the source that brought each shopper: visitors from an ad, the ones
 * who added to cart, started checkout and placed an order, read from the store's first-party script ({@see StoreTouch}).
 *
 * A shopper's source is the last ad visit the script saw for that visitor in the 30 days before the step; a shopper with steps and no
 * ad visit is «بدون أثر إعلاني», never given to a platform. Counts are distinct visitors, so a refreshed page is one shopper. Each rate is
 * read from the step before it (cart ÷ visitors, checkout ÷ cart, order ÷ checkout), never from impressions.
 *
 * `state` says what the reader can trust: `empty` (the script reported nothing), `collecting` (visits arrive but no step past the visit
 * yet — the steps are not installed or not yet seen), `ready`.
 */
final class StoreJourney
{
    private const LOOKBACK_DAYS = 30;

    /** @return array<string,mixed> */
    public function build(string $tenantId, string $projectId, Carbon $from, Carbon $to): array
    {
        $accounts = ProjectIntegrationBinding::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('project_id', $projectId)
            ->where('is_active', true)->whereIn('provider', ['salla', 'zid'])->pluck('external_account_id')->map(static fn (mixed $v): string => (string) $v)->unique()->values()->all();
        $period = ['from' => $from->toDateString(), 'to' => $to->toDateString()];
        if ($accounts === []) {
            return ['state' => 'empty', 'period' => $period, 'steps_seen' => ['cart' => false, 'checkout' => false, 'order' => false], 'rows' => []];
        }

        /** @var Collection<int,StoreTouch> $touches */
        $touches = StoreTouch::query()->where('tenant_id', $tenantId)->whereIn('external_account_id', $accounts)
            ->where('occurred_at', '>=', $from->copy()->subDays(self::LOOKBACK_DAYS))->where('occurred_at', '<=', $to)
            ->orderBy('occurred_at')->get(['external_account_id', 'kind', 'visitor_id', 'occurred_at', 'utm_source', 'click_id_provider']);

        $visits = [];
        foreach ($touches->where('kind', 'visit') as $v) {
            $visits[$v->external_account_id.'|'.$v->visitor_id][] = $v;
        }

        $stages = ['visit' => 'visitors', 'cart' => 'carts', 'checkout' => 'checkouts', 'order' => 'orders'];
        $seen = [];
        $rows = [];
        foreach ($touches as $t) {
            if (! isset($stages[$t->kind]) || $t->occurred_at === null || $t->occurred_at->lt($from)) {
                continue;
            }
            $source = $this->sourceOf($visits[$t->external_account_id.'|'.$t->visitor_id] ?? [], $t->occurred_at);
            $key = $source ?? '_none';
            $rows[$key] ??= ['platform' => $source, 'visitors' => 0, 'carts' => 0, 'checkouts' => 0, 'orders' => 0];
            $mark = $t->kind.'|'.$t->external_account_id.'|'.$t->visitor_id;
            if (isset($seen[$mark])) {
                continue;
            }
            $seen[$mark] = true;
            $rows[$key][$stages[$t->kind]]++;
        }

        $stepsSeen = ['cart' => false, 'checkout' => false, 'order' => false];
        foreach ($touches as $t) {
            if (isset($stepsSeen[$t->kind]) && $t->occurred_at->gte($from)) {
                $stepsSeen[$t->kind] = true;
            }
        }

        $list = array_values($rows);
        usort($list, static fn (array $a, array $b): int => [$a['platform'] === null, -$a['visitors']] <=> [$b['platform'] === null, -$b['visitors']]);
        foreach ($list as &$r) {
            $r['rates'] = [
                'cart' => $r['visitors'] > 0 ? round($r['carts'] / $r['visitors'], 4) : null,
                'checkout' => $r['carts'] > 0 ? round($r['checkouts'] / $r['carts'], 4) : null,
                'order' => $r['checkouts'] > 0 ? round($r['orders'] / $r['checkouts'], 4) : null,
            ];
        }
        unset($r);

        $state = $list === [] ? 'empty' : (in_array(true, $stepsSeen, true) ? 'ready' : 'collecting');

        return ['state' => $state, 'period' => $period, 'steps_seen' => $stepsSeen, 'rows' => $list];
    }

    /** @param  list<StoreTouch>  $visits  oldest first */
    private function sourceOf(array $visits, CarbonInterface $at): ?string
    {
        $source = null;
        foreach ($visits as $v) {
            if ($v->occurred_at->gt($at->copy()->addMinutes(5))) {
                break;
            }
            if ($v->occurred_at->lt($at->copy()->subDays(self::LOOKBACK_DAYS))) {
                continue;
            }
            $raw = $v->click_id_provider ?? $v->utm_source;
            $source = $raw === null || trim($raw) === '' ? $source : AdPlatforms::canonical(strtolower(trim($raw)));
        }

        return $source;
    }
}
