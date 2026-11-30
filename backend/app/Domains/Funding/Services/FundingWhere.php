<?php

declare(strict_types=1);

namespace App\Domains\Funding\Services;

use App\Domains\Funding\Support\BudgetFx;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * BUDGET-WHERE-001 — Owner 2026-12-01: «وين التجاوز». Where a budget's money is going out right now, from the synced data:
 * platform → account → campaign → its top ad set → its top ad, with yesterday's and today's spend, and whether each
 * campaign (or one of its ad sets) carries a lifetime cap or an end date — the one thing that decides whether the platform
 * will stop it by itself.
 *
 * Read from the same rows every spend figure reads: the project's SELECTED accounts only ({@see BoundAccountVisibility}),
 * estimated and modeled rows left out, one figure per campaign and day across attribution windows (the MAX, like
 * {@see SpendLedger::accountDays()}). SAR is converted with the dated rate of each day; a day with no rate keeps its own
 * currency and is never read as zero. Nothing here is written or estimated: a cap the platform did not send is «no cap».
 */
final class FundingWhere
{
    public function __construct(private readonly BudgetFx $fx) {}

    /**
     * @return array{as_of: string, campaigns: list<array<string, mixed>>, uncapped: int, capped_room_sar: float|null, unbounded: bool, without_rate: int}
     */
    public function of(string $projectId, ?Carbon $today = null): array
    {
        $today = Carbon::parse(($today ?? Carbon::today('Asia/Riyadh'))->toDateString());
        $yesterday = $today->copy()->subDay();

        $currency = 'CASE WHEN dm.original_amount IS NOT NULL THEN dm.original_currency ELSE dm.project_currency END';
        $q = DB::table('daily_metrics as dm')
            ->where('dm.project_id', $projectId)
            ->where('dm.metric_key', 'spend')
            ->whereIn('dm.metric_date', [$yesterday->toDateString(), $today->toDateString()])
            ->whereNotIn('dm.source_type', ['estimated', 'modeled'])
            ->selectRaw('dm.external_campaign_id, dm.external_account_id, dm.provider, dm.metric_date')
            ->selectRaw("UPPER({$currency}) AS currency")
            ->selectRaw('MAX(COALESCE(dm.original_amount, dm.value)) AS amount')
            ->groupBy('dm.external_campaign_id', 'dm.external_account_id', 'dm.provider', 'dm.metric_date')
            ->groupByRaw($currency);
        BoundAccountVisibility::apply($q, 'dm');
        $rows = $q->get();

        $campaigns = [];
        $withoutRate = 0;
        foreach ($rows as $r) {
            $id = (string) $r->external_campaign_id;
            $date = Carbon::parse((string) $r->metric_date);
            $amount = (float) $r->amount;
            if ($amount <= 0) {
                continue;
            }
            $cur = $r->currency === null || $r->currency === '' ? null : (string) $r->currency;
            $rate = $cur === null ? null : $this->fx->rate($cur, 'SAR', $date);
            if ($rate === null) {
                $withoutRate++;
            }
            $sar = $rate === null ? null : round($amount * $rate['rate'], 2);
            $slot = $date->isSameDay($today) ? 'today' : 'yesterday';
            $campaigns[$id] ??= ['campaign_id' => $id, 'account_id' => (string) $r->external_account_id, 'provider' => (string) $r->provider,
                'yesterday' => 0.0, 'today' => 0.0, 'unconverted' => []];
            if ($sar === null) {
                $campaigns[$id]['unconverted'][] = ['date' => $date->toDateString(), 'currency' => $cur, 'amount' => round($amount, 2)];
            } else {
                $campaigns[$id][$slot] = round($campaigns[$id][$slot] + $sar, 2);
            }
        }
        if ($campaigns === []) {
            return ['as_of' => $today->toDateString(), 'campaigns' => [], 'uncapped' => 0, 'capped_room_sar' => null, 'unbounded' => false, 'without_rate' => 0];
        }

        $ids = array_keys($campaigns);
        $meta = DB::table('external_campaigns as c')->leftJoin('external_accounts as a', 'a.id', '=', 'c.external_account_id')
            ->whereIn('c.id', $ids)
            ->get(['c.id', 'c.name', 'c.status', 'c.lifetime_budget', 'c.daily_budget', 'c.currency', 'c.ends_at', 'a.name as account_name', 'a.currency as account_currency'])
            ->keyBy('id');

        // Spend to date per campaign in its own currency, to say how much of a lifetime cap is left.
        $toDate = DB::table('daily_metrics as dm')->whereIn('dm.external_campaign_id', $ids)->where('dm.metric_key', 'spend')
            ->whereNotIn('dm.source_type', ['estimated', 'modeled'])
            ->selectRaw('dm.external_campaign_id AS id, dm.metric_date, MAX(COALESCE(dm.original_amount, dm.value)) AS a')
            ->groupBy('dm.external_campaign_id', 'dm.metric_date');
        $spentToDate = DB::query()->fromSub($toDate, 't')->selectRaw('t.id, SUM(t.a) AS s')->groupBy('t.id')->pluck('s', 'id')->all();

        $sets = DB::table('external_ad_sets')->whereIn('external_campaign_id', $ids)
            ->get(['id', 'external_campaign_id', 'name', 'status', 'lifetime_budget', 'ends_at', 'currency'])->groupBy('external_campaign_id');
        $setSpend = DB::table('entity_daily_metrics')->where('project_id', $projectId)->where('entity_type', 'ad_set')
            ->whereIn('external_campaign_id', $ids)
            ->whereIn('metric_date', [$yesterday->toDateString(), $today->toDateString()])
            ->selectRaw('entity_id, external_campaign_id AS campaign, SUM(COALESCE(spend_original, spend, 0)) AS s')
            ->groupBy('entity_id', 'external_campaign_id')->get()->keyBy('entity_id');
        $setToDate = DB::table('entity_daily_metrics')->where('project_id', $projectId)->where('entity_type', 'ad_set')
            ->whereIn('external_campaign_id', $ids)
            ->selectRaw('entity_id, SUM(COALESCE(spend_original, spend, 0)) AS s')->groupBy('entity_id')->pluck('s', 'entity_id')->all();
        $adSpend = DB::table('entity_daily_metrics')->where('project_id', $projectId)->where('entity_type', 'ad')
            ->whereIn('external_campaign_id', $ids)
            ->whereIn('metric_date', [$yesterday->toDateString(), $today->toDateString()])
            ->selectRaw('entity_id, external_campaign_id AS campaign, SUM(COALESCE(spend_original, spend, 0)) AS s')
            ->groupBy('entity_id', 'external_campaign_id')->orderByDesc('s')->get();
        $adNames = $adSpend->isEmpty() ? [] : DB::table('external_ads')->whereIn('id', $adSpend->pluck('entity_id')->all())->pluck('name', 'id')->all();

        $uncapped = 0;
        $room = 0.0;
        $unbounded = false;
        $out = [];
        foreach ($campaigns as $id => $c) {
            $m = $meta[$id] ?? null;
            $cur = strtoupper((string) ($m->currency ?? $m->account_currency ?? ''));
            $rate = $cur === '' ? null : $this->fx->rate($cur, 'SAR', $today);
            $ended = $m?->ends_at !== null && Carbon::parse((string) $m->ends_at)->lt(now());

            // The campaign's own cap, else the caps of ALL its ad sets (one uncapped ad set leaves the campaign uncapped).
            $capLeft = null;
            if ($m?->lifetime_budget !== null && (float) $m->lifetime_budget > 0) {
                $capLeft = max(0.0, (float) $m->lifetime_budget - (float) ($spentToDate[$id] ?? 0));
                $capBy = 'campaign';
            } else {
                $capBy = null;
                $own = $sets[$id] ?? collect();
                $active = $own->filter(static fn ($s): bool => ! in_array(strtolower((string) $s->status), ['paused', 'deleted', 'archived', 'removed', 'completed'], true));
                if ($active->isNotEmpty() && $active->every(static fn ($s): bool => ($s->lifetime_budget !== null && (float) $s->lifetime_budget > 0) || $s->ends_at !== null)) {
                    $capBy = 'ad_sets';
                    $capLeft = (float) $active->sum(static fn ($s): float => $s->lifetime_budget !== null && (float) $s->lifetime_budget > 0
                        ? max(0.0, (float) $s->lifetime_budget - (float) ($setToDate[$s->id] ?? 0)) : 0.0);
                }
            }
            $hasEnd = $m?->ends_at !== null;
            $capped = $capLeft !== null || $hasEnd;
            if (! $capped) {
                $uncapped++;
                $unbounded = true;
            } elseif ($capLeft !== null) {
                if ($rate === null) {
                    $unbounded = true; // a cap we cannot convert is not a number we can add
                } else {
                    $room += $capLeft * $rate['rate'];
                }
            }

            $topSet = ($sets[$id] ?? collect())->map(static fn ($s): array => ['name' => (string) $s->name, 'spent' => (float) ($setSpend[$s->id]->s ?? 0)])
                ->filter(static fn (array $s): bool => $s['spent'] > 0)->sortByDesc('spent')->first();
            $topAd = $adSpend->first(static fn ($a): bool => (string) $a->campaign === (string) $id);

            $out[] = [
                'campaign_id' => $id,
                'name' => (string) ($m->name ?? ''),
                'status' => (string) ($m->status ?? ''),
                'provider' => $c['provider'],
                'account_id' => $c['account_id'],
                'account_name' => (string) ($m->account_name ?? ''),
                'yesterday' => $c['yesterday'],
                'today' => $c['today'],
                'unconverted' => $c['unconverted'],
                'cap' => $capLeft === null ? null : [
                    'by' => $capBy,
                    'left' => round($capLeft, 2),
                    'currency' => $cur === '' ? null : $cur,
                    'left_sar' => $rate === null ? null : round($capLeft * $rate['rate'], 2),
                ],
                'ends_at' => $m?->ends_at === null ? null : Carbon::parse((string) $m->ends_at)->toIso8601String(),
                'ended' => $ended,
                'capped' => $capped,
                // The original-currency figures of ad sets and ads are relative weights here: named, ordered, never added to SAR.
                'top_ad_set' => $topSet === null ? null : ['name' => $topSet['name']],
                'top_ad' => $topAd === null ? null : ['name' => (string) ($adNames[$topAd->entity_id] ?? '')],
            ];
        }

        // Uncapped first, then the most money going out.
        usort($out, static fn (array $a, array $b): int => [(int) $a['capped'], -($a['yesterday'] + $a['today'])] <=> [(int) $b['capped'], -($b['yesterday'] + $b['today'])]);

        return [
            'as_of' => $today->toDateString(),
            'campaigns' => $out,
            'uncapped' => $uncapped,
            'capped_room_sar' => $unbounded ? null : round($room, 2),
            'unbounded' => $unbounded,
            'without_rate' => $withoutRate,
        ];
    }
}
