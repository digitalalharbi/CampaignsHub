<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Services;

use App\Domains\Campaigns\Creative\CreativeRanking;
use App\Domains\Campaigns\Creative\RankingDirection;
use App\Domains\Campaigns\Creative\RankingMetric;
use App\Domains\Campaigns\Enums\MarketingPath;
use App\Domains\Campaigns\Enums\ObjectiveFamily;
use Illuminate\Support\Carbon;

/**
 * §15.11 — what the dashboard says about the content, from the creatives the dashboard is already showing.
 *
 * ## It reads rows, not the database
 *
 * Every figure here comes from rows already shaped by `CreativeAnalysisController::present()`, which
 * is `CreativeMetrics` over `creative_daily_metrics` — the same service the library, the detail view,
 * the comparison and the client report read. This class does no SQL at all, which is the strongest
 * form of §15.17 available: there is no query here that could drift from the one behind the cards.
 * Change the pipeline and the dashboard moves with it, because it is the same numbers arranged
 * differently.
 *
 * ## Nothing is ranked across marketing paths
 *
 * «The best creative» is not a question with an answer when one creative was bought to be seen and
 * another to be bought from. So every ranking in this class is computed INSIDE a marketing path and
 * carries the path and the metric it used — including «best image» and «best video», which are the
 * two cards most likely to be read as a verdict on the whole account. An images-vs-videos comparison
 * that summed an awareness campaign's impressions into a sales campaign's ROAS would be the same
 * blended-CPA defect §14 exists to prevent, one level down.
 *
 * ## A winner needs enough evidence to be a winner
 *
 * A creative with 40 impressions and one lucky order has an untouchable ROAS and means nothing. Rank
 * only among creatives that cleared {@see self::MIN_IMPRESSIONS}; when none did — a new project, a
 * short window — answer from what there is and SAY it was thin, rather than either inventing
 * confidence or showing an empty card on a dashboard that has data.
 */
final class CreativePulse
{
    /** Below this, a ratio is noise. The same floor `CreativeFatigue` declines to judge below. */
    public const MIN_IMPRESSIONS = 1000.0;

    /** Movement smaller than this is ordinary variance, not growth or decline. */
    private const MIN_CHANGE = 0.10;

    /** How many rows a list section carries. The full count travels beside it — never a silent cut. */
    private const LIST_LIMIT = 6;

    public function __construct(
        private readonly CreativeMetrics $metrics,
        private readonly CreativeRanking $ranking,
    ) {}

    /**
     * @param  list<array<string, mixed>>  $rows  presented creatives, with `previous` attached
     * @param  (callable(string): bool)|null  $hidden  REPORT-MOVERS-VISIBLE-METRIC-001 — a metric the reader may not see (a client
     *                                                 link's withheld money). A mover is a change, and a change on a figure the reader
     *                                                 cannot see is a label with nothing beside it, so movers are measured on the
     *                                                 first metric of the path's own order that the reader can see.
     * @return array<string, mixed>
     */
    public function build(array $rows, Carbon $from, Carbon $to, ?callable $hidden = null): array
    {
        $days = $from->diffInDays($to) + 1;
        $prevTo = $from->copy()->subDay();

        $withMetrics = array_values(array_filter($rows, static fn (array $r): bool => is_array($r['metrics'] ?? null)));

        return [
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'days' => $days],
            'previous_period' => [
                'from' => $prevTo->copy()->subDays($days - 1)->toDateString(),
                'to' => $prevTo->toDateString(),
            ],
            'totals' => [
                'creatives' => count($rows),
                'with_metrics' => count($withMetrics),
                // Named rather than subtracted in the UI: a creative the platform sent no figures for
                // in this window is a fact about the window, not a zero to be charted.
                'without_metrics' => count($rows) - count($withMetrics),
            ],
            'evidence' => [
                'min_impressions' => self::MIN_IMPRESSIONS,
                'min_change' => self::MIN_CHANGE,
            ],
            'best_by_objective' => $this->bestByObjective($withMetrics),
            'best_image' => $this->bestOfKind($withMetrics, 'image'),
            'best_video' => $this->bestOfKind($withMetrics, 'video'),
            'fastest_growing' => $this->moving($withMetrics, improved: true, hidden: $hidden),
            'declining' => $this->moving($withMetrics, improved: false, hidden: $hidden),
            'fatigue' => $this->fatigue($rows),
            'spend_by_kind' => $this->spendByKind($rows),
            'image_vs_video' => $this->imageVsVideo($withMetrics),
            'best_platform' => $this->bestPlatform($withMetrics),
            'freshness' => $this->freshness($rows),
        ];
    }

    // ---- rankings -----------------------------------------------------------------------------

    /**
     * The best creative for each objective present — each judged on its own path's decisive metric.
     *
     * By OBJECTIVE rather than by path, because that is the word on the campaign and the word the
     * operator filtered by; the metric still comes from the path, since that is what decides whether
     * a number is good.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function bestByObjective(array $rows): array
    {
        $groups = [];
        foreach ($rows as $row) {
            $groups[(string) ($row['objective'] ?? '__none__')][] = $row;
        }

        $out = [];
        foreach ($groups as $objective => $members) {
            $axis = $this->decisive((string) ($members[0]['path'] ?? MarketingPath::Awareness->value), $members);
            $best = $this->best($members, $axis);

            if ($best === null) {
                continue;
            }

            $out[] = [
                'objective' => $objective === '__none__' ? null : $objective,
                'path' => $members[0]['path'] ?? null,
                'creatives' => count($members),
                'spend' => $this->sum($members, 'spend'),
            ] + $best;
        }

        // Ordered by the money each objective actually carries, so the reader meets the objective
        // most of the budget went to first rather than whichever sorted first alphabetically.
        usort($out, static fn (array $a, array $b): int => ($b['spend'] ?? 0) <=> ($a['spend'] ?? 0));

        return $out;
    }

    /**
     * The best image, or the best video — one answer per marketing path, ordered by spend.
     *
     * Not one answer overall. «Best video» across an awareness path and a sales path has to pick one
     * metric for both, and whichever it picks makes the other path's video look bad for doing its
     * job. The heaviest-spending path is first, so the dashboard still leads with a single card.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function bestOfKind(array $rows, string $kind): array
    {
        $ofKind = array_values(array_filter(
            $rows,
            static fn (array $r): bool => ($r['preview']['kind'] ?? null) === $kind,
        ));

        $byPath = [];
        foreach ($ofKind as $row) {
            $byPath[(string) ($row['path'] ?? MarketingPath::Awareness->value)][] = $row;
        }

        $out = [];
        foreach ($byPath as $path => $members) {
            $best = $this->best($members, $this->decisive($path, $members));

            if ($best === null) {
                continue;
            }

            $out[] = [
                'kind' => $kind,
                'path' => $path,
                'creatives' => count($members),
                'spend' => $this->sum($members, 'spend'),
            ] + $best;
        }

        usort($out, static fn (array $a, array $b): int => ($b['spend'] ?? 0) <=> ($a['spend'] ?? 0));

        return $out;
    }

    /**
     * Which metric decides «best» on this path, and which direction wins.
     *
     * The conversion path prefers ROAS and falls back to cost per order, because a lead campaign
     * reports no revenue at all — ranking it by a metric every candidate is missing would return
     * «no answer» for a path that has a perfectly good one.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return array{key: string, higher_wins: bool}
     */
    /**
     * @param  list<array<string, mixed>>  $rows
     * @param  (callable(string): bool)|null  $hidden  metrics the reader may not see; skipped as though unreported
     * @return array{key: string, higher_wins: bool}
     */
    private function decisive(string $path, array $rows, ?callable $hidden = null): array
    {
        /*
         * CREATIVE-RANK-001 — the contract decides, and availability decides the fallback.
         *
         * This was a private three-way map over `MarketingPath`: traffic → CTR, conversion → ROAS or
         * CPA, everything else → CPM. Coarser than the objective the creative was actually bought
         * for, and a third different answer to «best creative» beside the report's and the digest's.
         *
         * The ROAS→CPA fallback it had was the good part and is not lost: `resolveMetric` now does it
         * for every objective, because an account whose platform returns no revenue has no ROAS at
         * all, and ranking every creative as «unmeasured» tells a reader nothing they can act on.
         */
        $family = $this->familyFor($path);
        $key = $this->ranking->resolveMetric(
            $rows,
            $family,
            static fn (array $row, string $metric) => $hidden !== null && $hidden($metric) ? null : ($row['metrics'][$metric] ?? null),
        ) ?? 'cpm';

        return ['key' => $key, 'higher_wins' => RankingMetric::of($key)->direction === RankingDirection::HigherIsBetter];
    }

    /**
     * The winner on one axis, with how thin the evidence behind it is.
     *
     * @param  list<array<string, mixed>>  $rows
     * @param  array{key: string, higher_wins: bool}  $axis
     * @return array<string, mixed>|null
     */
    private function best(array $rows, array $axis): ?array
    {
        $candidates = array_values(array_filter(
            $rows,
            fn (array $r): bool => is_numeric($r['metrics'][$axis['key']] ?? null),
        ));

        if ($candidates === []) {
            return null;
        }

        $evidenced = array_values(array_filter($candidates, fn (array $r): bool => $this->evidenced($r)));
        $pool = $evidenced === [] ? $candidates : $evidenced;

        $winner = null;
        foreach ($pool as $row) {
            $value = (float) $row['metrics'][$axis['key']];
            if ($winner === null) {
                $winner = $row;

                continue;
            }
            $best = (float) $winner['metrics'][$axis['key']];
            if ($axis['higher_wins'] ? $value > $best : $value < $best) {
                $winner = $row;
            }
        }

        /** @var array<string, mixed> $winner */
        return [
            'metric' => $axis['key'],
            'higher_wins' => $axis['higher_wins'],
            'value' => (float) $winner['metrics'][$axis['key']],
            'candidates' => count($candidates),
            'evidenced' => count($evidenced),
            // True when NOTHING cleared the floor, so the card can say the ranking is provisional
            // instead of presenting a fluke as a finding.
            'low_evidence' => $evidenced === [],
            'creative' => $winner,
        ];
    }

    /**
     * What moved, and by how much, against the period immediately before.
     *
     * Each creative is measured on its OWN path's metric, so a list of «fastest growing» can hold an
     * awareness creative whose CPM fell beside a sales creative whose ROAS rose. Both improved; they
     * did not improve at the same thing, which is why every row names its metric.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    /**
     * @param  list<array<string, mixed>>  $rows
     * @param  (callable(string): bool)|null  $hidden
     * @return array<string, mixed>
     */
    private function moving(array $rows, bool $improved, ?callable $hidden = null): array
    {
        $moves = [];

        foreach ($rows as $row) {
            $axis = $this->decisive((string) ($row['path'] ?? MarketingPath::Awareness->value), [$row], $hidden);
            $now = $row['metrics'][$axis['key']] ?? null;
            $before = $row['previous'][$axis['key']] ?? null;

            if (! is_numeric($now) || ! is_numeric($before) || (float) $before == 0.0) {
                continue;
            }

            // The floor applies to the CURRENT period only: a creative that has just started
            // delivering properly is exactly the growth this section exists to surface.
            if (! $this->evidenced($row)) {
                continue;
            }

            // DATA-INTEGRITY: a creative that spent nothing in the current period did not «fall 100%», it was not running.
            // A result of zero is a decline only beside money that was really spent.
            $spent = $row['metrics']['spend'] ?? null;

            if (! is_numeric($spent) || (float) $spent <= 0.0) {
                continue;
            }

            $change = ((float) $now - (float) $before) / abs((float) $before);
            $gain = $axis['higher_wins'] ? $change : -$change;

            if (abs($gain) < self::MIN_CHANGE || ($gain > 0) !== $improved) {
                continue;
            }

            $moves[] = [
                'metric' => $axis['key'],
                'higher_wins' => $axis['higher_wins'],
                'current' => (float) $now,
                'previous' => (float) $before,
                'change' => round($change, 4),
                'improvement' => round($gain, 4),
                'creative' => $row,
            ];
        }

        usort($moves, static fn (array $a, array $b): int => abs($b['improvement']) <=> abs($a['improvement']));

        return $this->capped($moves);
    }

    // ---- states -------------------------------------------------------------------------------

    /**
     * The fatigue picture: how many are in each state, who they are, and where money is still going.
     *
     * The alert is deliberately not «this is fatigued» — that is the badge on the card. It is
     * «this is fatigued AND it is still spending», which is the only version of the fact that names
     * something to do.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    private function fatigue(array $rows): array
    {
        $counts = [
            CreativeFatigue::IMPROVING => 0,
            CreativeFatigue::STABLE => 0,
            CreativeFatigue::WATCH => 0,
            CreativeFatigue::FATIGUED => 0,
            CreativeFatigue::INSUFFICIENT => 0,
        ];

        $buckets = [CreativeFatigue::FATIGUED => [], CreativeFatigue::WATCH => [], CreativeFatigue::INSUFFICIENT => []];

        foreach ($rows as $row) {
            $status = (string) ($row['fatigue']['status'] ?? CreativeFatigue::INSUFFICIENT);
            $counts[$status] = ($counts[$status] ?? 0) + 1;

            if (array_key_exists($status, $buckets)) {
                $buckets[$status][] = $row;
            }
        }

        /*
         * CREATIVE-MONEY-TRUTH-001 — «is it still spending» must not be answered by the FX table.
         *
         * This closure used to coerce a withheld null to 0.0. On production every Snapchat figure is
         * withheld for want of a USD→SAR rate, so `> 0.0` was false for every fatigued creative and
         * the «still spending on fatigued content» alert — the one line here that names something to
         * do — silently returned nothing. Not a wrong number: a missing warning.
         *
         * Magnitude for ordering and for the alert test is therefore the amount the PLATFORM
         * reported: the converted figure when there is one, the original when there is not. Both are
         * the same quantity of money; only the currency it can be stated in differs.
         */
        $magnitude = static function (array $r): float {
            $converted = $r['metrics']['spend'] ?? null;
            if (is_numeric($converted)) {
                return (float) $converted;
            }

            return (int) ($r['metrics']['spend_withheld_rows'] ?? 0) > 0
                ? (float) ($r['metrics']['spend_original'] ?? 0)
                : 0.0;
        };

        foreach ($buckets as $status => $members) {
            usort($members, static fn (array $a, array $b): int => $magnitude($b) <=> $magnitude($a));
            $buckets[$status] = $members;
        }

        $alerts = array_values(array_filter(
            $buckets[CreativeFatigue::FATIGUED],
            static fn (array $r): bool => $magnitude($r) > 0.0,
        ));

        /*
         * The total, in the contract's own field names — never a bare number.
         *
         * A withheld riyal and a converted one cannot be added, so they are carried separately and
         * the reader decides what can honestly be said. Summing them would produce a figure in no
         * currency at all.
         */
        $atRisk = ['spend' => null, 'spend_withheld_rows' => 0, 'spend_original' => 0.0,
            'money_original_currency' => null, 'money_original_currencies' => 0];

        foreach ($alerts as $r) {
            $converted = $r['metrics']['spend'] ?? null;

            if (is_numeric($converted)) {
                $atRisk['spend'] = ($atRisk['spend'] ?? 0.0) + (float) $converted;

                continue;
            }

            $atRisk['spend_withheld_rows'] += (int) ($r['metrics']['spend_withheld_rows'] ?? 0);
            $atRisk['spend_original'] += (float) ($r['metrics']['spend_original'] ?? 0);

            $currency = $r['metrics']['money_original_currency'] ?? null;
            if ($currency !== null && $atRisk['money_original_currency'] !== $currency) {
                $atRisk['money_original_currencies'] = $atRisk['money_original_currency'] === null ? 1 : 2;
                $atRisk['money_original_currency'] ??= (string) $currency;
            }
        }

        return [
            'counts' => $counts,
            'fatigued' => $this->capped($buckets[CreativeFatigue::FATIGUED]),
            'watch' => $this->capped($buckets[CreativeFatigue::WATCH]),
            'insufficient_data' => $this->capped($buckets[CreativeFatigue::INSUFFICIENT]),
            'alerts' => $this->capped(array_map(static fn (array $r): array => [
                'creative' => $r,
                // The row's own money provenance, so each alert states its figure exactly.
                'spend' => $r['metrics']['spend'] ?? null,
                'spend_withheld_rows' => (int) ($r['metrics']['spend_withheld_rows'] ?? 0),
                'spend_original' => $r['metrics']['spend_original'] ?? null,
                'money_original_currency' => $r['metrics']['money_original_currency'] ?? null,
                'money_original_currencies' => (int) ($r['metrics']['money_original_currencies'] ?? 0),
                'signals' => $r['fatigue']['signals'] ?? [],
                'note_ar' => $r['fatigue']['note_ar'] ?? null,
                'note_en' => $r['fatigue']['note_en'] ?? null,
            ], $alerts)),
            'spend_at_risk' => $atRisk,
        ];
    }

    // ---- distributions ------------------------------------------------------------------------

    /**
     * Where the money went, by what the content IS — images, videos, carousels.
     *
     * Spend is the one figure that may be summed across objectives without lying: an awareness riyal
     * and a sales riyal are the same riyal. What must never be summed across them is a RESULT, which
     * is why this section reports spend and counts and stops there.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function spendByKind(array $rows): array
    {
        $kinds = [];

        foreach ($rows as $row) {
            $kind = (string) ($row['preview']['kind'] ?? 'other');
            $kinds[$kind] ??= [
                'kind' => $kind, 'spend' => null, 'creatives' => 0, 'spend_not_reported' => 0,
                // CREATIVE-MONEY-TRUTH-001 — the contract's own field names, so one reader renders
                // this strip and a dashboard KPI identically.
                'spend_withheld_rows' => 0, 'spend_original' => 0.0,
                'money_original_currency' => null, 'money_original_currencies' => 0,
            ];
            $kinds[$kind]['creatives']++;

            $spend = $row['metrics']['spend'] ?? null;
            $withheld = (int) ($row['metrics']['spend_withheld_rows'] ?? 0);

            if (is_numeric($spend)) {
                $kinds[$kind]['spend'] = ($kinds[$kind]['spend'] ?? 0.0) + (float) $spend;
            } elseif ($withheld > 0) {
                /*
                 * WITHHELD is not «not reported».
                 *
                 * The platform reported this spend; we could not convert it. Counting it as missing
                 * would tell the operator their creatives have no figures, when on production every
                 * Snapchat riyal is in this state for want of a USD→SAR rate. The original amount and
                 * its currency are carried instead, and the strip prints them exactly.
                 */
                $kinds[$kind]['spend_withheld_rows'] += $withheld;
                $kinds[$kind]['spend_original'] += (float) ($row['metrics']['spend_original'] ?? 0);

                $currency = $row['metrics']['money_original_currency'] ?? null;
                if ($currency !== null && $kinds[$kind]['money_original_currency'] !== $currency) {
                    // A second currency makes the sum unaddable, and the reader refuses to name one.
                    $kinds[$kind]['money_original_currencies'] = $kinds[$kind]['money_original_currency'] === null ? 1 : 2;
                    $kinds[$kind]['money_original_currency'] ??= (string) $currency;
                }
            } else {
                $kinds[$kind]['spend_not_reported']++;
            }
        }

        $total = array_sum(array_map(static fn (array $k): float => (float) ($k['spend'] ?? 0), $kinds));

        $out = array_values(array_map(static function (array $k) use ($total): array {
            // A share of nothing is not 0% — it is undefined, and a pie chart drawn from it would
            // show four zero-width slices as though the split had been measured.
            $k['share'] = $total > 0 && $k['spend'] !== null ? round($k['spend'] / $total, 4) : null;

            return $k;
        }, $kinds));

        usort($out, static fn (array $a, array $b): int => ($b['spend'] ?? 0) <=> ($a['spend'] ?? 0));

        return $out;
    }

    /**
     * Images against videos — inside each marketing path, never across them.
     *
     * Both sides come through `CreativeMetrics::aggregate()`, so the CTR in this section is derived
     * by the same code as the CTR on a card. The comparison is offered only where BOTH sides exist:
     * a path that ran no video has no image-versus-video question to answer, and printing the image
     * column alone beside an empty one reads as videos performing at zero.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function imageVsVideo(array $rows): array
    {
        $paths = [];
        foreach ($rows as $row) {
            $kind = (string) ($row['preview']['kind'] ?? 'other');
            if ($kind !== 'image' && $kind !== 'video') {
                continue;
            }
            $paths[(string) ($row['path'] ?? MarketingPath::Awareness->value)][$kind][] = $row['metrics'];
        }

        $out = [];
        foreach ($paths as $path => $sides) {
            if (! isset($sides['image']) || ! isset($sides['video'])) {
                continue;
            }

            $case = MarketingPath::tryFrom($path) ?? MarketingPath::Awareness;

            $out[] = [
                'path' => $path,
                'headline_metrics' => $case->headlineMetrics(),
                'image' => $this->metrics->aggregate($sides['image']),
                'video' => $this->metrics->aggregate($sides['video']),
            ];
        }

        return $out;
    }

    /**
     * For a creative that runs on more than one platform, which platform ran it best (§15.11).
     *
     * Only grouped creatives can answer this: two DIFFERENT creatives on two platforms differ in
     * more than the platform, so naming a winner between them would credit the platform for the
     * content. A group is the same asset, which is what makes the comparison about placement.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    private function bestPlatform(array $rows): array
    {
        $groups = [];
        foreach ($rows as $row) {
            $groupId = $row['group_id'] ?? null;
            if ($groupId === null) {
                continue;
            }
            $groups[(string) $groupId][] = $row;
        }

        $out = [];
        foreach ($groups as $groupId => $members) {
            if (count($members) < 2) {
                continue;
            }

            $axis = $this->decisive((string) ($members[0]['path'] ?? MarketingPath::Awareness->value), $members);
            $best = $this->best($members, $axis);

            if ($best === null) {
                continue;
            }

            /*
             * A tie is an answer, and it is «the platform made no difference».
             *
             * Found by opening the demo agency: the same film ran on TikTok and Snapchat at CPMs of
             * 25.6532 and 25.6538, and the card crowned TikTok — beside two numbers that both print
             * as «25.65 SAR». A winner decided at a precision the reader cannot see is a verdict
             * invented by rounding, and on this card in particular it is one somebody could move a
             * budget on.
             *
             * So the tolerance is RELATIVE and generous: half a percent apart is the same result.
             * Two platforms differing by 0.5% of a CPM did not perform differently; they were
             * measured on slightly different days.
             */
            $top = $best['value'];
            $tolerance = abs($top) * 0.005;
            $sharing = 0;
            foreach ($members as $member) {
                $value = $member['metrics'][$axis['key']] ?? null;
                if (is_numeric($value) && abs((float) $value - $top) <= $tolerance) {
                    $sharing++;
                }
            }

            $out[] = [
                'group_id' => $groupId,
                'name' => $members[0]['name'] ?? null,
                'path' => $members[0]['path'] ?? null,
                'metric' => $axis['key'],
                'higher_wins' => $axis['higher_wins'],
                'winner' => $sharing > 1 ? null : ($best['creative']['provider'] ?? null),
                'tied' => $sharing > 1,
                'low_evidence' => $best['low_evidence'],
                'platforms' => array_map(fn (array $r): array => [
                    'creative_id' => $r['id'],
                    'provider' => $r['provider'],
                    'value' => is_numeric($r['metrics'][$axis['key']] ?? null) ? (float) $r['metrics'][$axis['key']] : null,
                    'spend' => is_numeric($r['metrics']['spend'] ?? null) ? (float) $r['metrics']['spend'] : null,
                    'evidenced' => $this->evidenced($r),
                ], $members),
            ];
        }

        usort($out, static fn (array $a, array $b): int => count($b['platforms']) <=> count($a['platforms']));

        return $this->capped($out);
    }

    /**
     * When each platform last answered, and what the figures behind this page are missing.
     *
     * A dashboard that cannot say how old its numbers are invites them to be read as live. This
     * reports the last sync per provider and counts what is absent rather than smoothing over it.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    private function freshness(array $rows): array
    {
        $providers = [];
        $quality = [
            'previews_withheld' => 0, 'previews_expired' => 0, 'previews_unavailable' => 0,
            // AD-MEDIA-RECOVERY-001 — counted apart from `unavailable`: an inference nobody fetched
            // is a different operational fact from an ad the platform refused an asset for, and an
            // operator reading «40 previews unavailable» would go looking for a broken integration.
            'previews_never_fetched' => 0,
            'without_metrics' => 0, 'insufficient_data' => 0, 'never_synced' => 0,
        ];

        foreach ($rows as $row) {
            $provider = (string) ($row['provider'] ?? 'unknown');
            $providers[$provider] ??= [
                'provider' => $provider, 'creatives' => 0, 'with_metrics' => 0,
                'without_metrics' => 0, 'last_synced_at' => null,
            ];
            $providers[$provider]['creatives']++;

            if (is_array($row['metrics'] ?? null)) {
                $providers[$provider]['with_metrics']++;
            } else {
                $providers[$provider]['without_metrics']++;
                $quality['without_metrics']++;
            }

            $synced = $row['freshness']['last_synced_at'] ?? null;
            if ($synced === null) {
                $quality['never_synced']++;
            } elseif ($providers[$provider]['last_synced_at'] === null || $synced > $providers[$provider]['last_synced_at']) {
                $providers[$provider]['last_synced_at'] = $synced;
            }

            match ((string) ($row['preview']['state'] ?? '')) {
                'withheld' => $quality['previews_withheld']++,
                'expired' => $quality['previews_expired']++,
                'unavailable' => $quality['previews_unavailable']++,
                'never_fetched' => $quality['previews_never_fetched']++,
                default => null,
            };

            if (($row['fatigue']['status'] ?? null) === CreativeFatigue::INSUFFICIENT) {
                $quality['insufficient_data']++;
            }
        }

        $providers = array_values($providers);
        usort($providers, static fn (array $a, array $b): int => $b['creatives'] <=> $a['creatives']);

        $last = null;
        foreach ($providers as $provider) {
            if ($provider['last_synced_at'] !== null && ($last === null || $provider['last_synced_at'] > $last)) {
                $last = $provider['last_synced_at'];
            }
        }

        return ['last_synced_at' => $last, 'providers' => $providers, 'quality' => $quality];
    }

    // ---- helpers ------------------------------------------------------------------------------

    /** @param array<string, mixed> $row */
    private function evidenced(array $row): bool
    {
        $impressions = $row['metrics']['impressions'] ?? null;

        return is_numeric($impressions) && (float) $impressions >= self::MIN_IMPRESSIONS;
    }

    /** @param list<array<string, mixed>> $rows */
    /**
     * The objective family a marketing path stands for.
     *
     * A path is coarser than an objective — «conversion» covers both a sales campaign and a lead
     * campaign, which are bought at different costs. Mapped explicitly so the widening is visible;
     * where a row carries its own objective, the caller should prefer that.
     */
    private function familyFor(string $path): ObjectiveFamily
    {
        return match ($path) {
            MarketingPath::Traffic->value => ObjectiveFamily::Traffic,
            MarketingPath::Conversion->value => ObjectiveFamily::Sales,
            default => ObjectiveFamily::Awareness,
        };
    }

    /** @param list<array<string, mixed>> $rows */
    private function sum(array $rows, string $key): ?float
    {
        $total = null;
        foreach ($rows as $row) {
            if (is_numeric($row['metrics'][$key] ?? null)) {
                $total = ($total ?? 0.0) + (float) $row['metrics'][$key];
            }
        }

        return $total;
    }

    /**
     * A list section: the rows shown, and how many there were.
     *
     * `total` is always the honest count. A section that shows six of nineteen fatigued creatives and
     * does not say nineteen is a section that reads as «six», which is the shape of under-reporting
     * that makes a dashboard trusted for the wrong reason.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return array{items: list<array<string, mixed>>, total: int, shown: int}
     */
    private function capped(array $rows): array
    {
        $items = array_slice($rows, 0, self::LIST_LIMIT);

        return ['items' => $items, 'total' => count($rows), 'shown' => count($items)];
    }
}
