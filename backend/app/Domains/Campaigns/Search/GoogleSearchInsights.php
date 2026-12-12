<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Search;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Providers\GoogleAdsConnector;
use App\Domains\Integrations\Registry\AdvertisingConnectorRegistry;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use InvalidArgumentException;
use RuntimeException;

/**
 * MCP-GOOGLE-SEARCH-001 — a project's Google search account read the way its owner needs to judge it: the keywords, the search
 * terms that really triggered the ads (a different thing), the negatives, the bidding strategies, and where the spend sits.
 *
 * Read only. The account must be one this project has bound and kept active, so a project never reads another client's account.
 * Nothing is computed from missing data: a figure the platform did not return is null, and a read too thin to judge (few days or
 * few clicks, or conversions that never fired) says so and offers no suggestion instead of a confident one.
 */
final class GoogleSearchInsights
{
    public const VIEWS = ['keywords', 'search_terms', 'negatives', 'bidding', 'concentration'];

    /** Below these the read is described but not judged. */
    private const MIN_DAYS = 7;

    private const MIN_CLICKS = 100;

    public function __construct(private readonly AdvertisingConnectorRegistry $connectors) {}

    /** @return array<string, mixed> */
    public function read(string $projectId, string $view, ?string $accountId, string $from, string $to): array
    {
        if (! in_array($view, self::VIEWS, true)) {
            throw new InvalidArgumentException('view is one of: '.implode(', ', self::VIEWS).'.');
        }
        $account = $this->account($projectId, $accountId);
        $connector = $this->connectors->get('google_ads');
        if (! $connector instanceof GoogleAdsConnector || $account->connection === null) {
            throw new RuntimeException('This Google Ads account has no live connection.');
        }
        $google = $connector->withConnection($account->connection);
        $id = (string) $account->external_id;
        $days = max(1, (int) ((strtotime($to) - strtotime($from)) / 86400) + 1);

        $head = [
            'view' => $view,
            'account' => ['id' => (string) $account->getKey(), 'name' => $account->name, 'currency' => $account->currency],
            'period' => ['from' => $from, 'to' => $to, 'days' => $days],
            'source' => 'Google Ads API, read now (not the synced copy)',
        ];

        return match ($view) {
            'keywords' => $head + $this->keywords($google, $id, $from, $to, $days),
            'search_terms' => $head + $this->searchTerms($google, $id, $from, $to, $days),
            'negatives' => $head + $this->negatives($google, $id, $from, $to),
            'bidding' => $head + ['campaigns' => $this->bidding($google, $id, $from, $to)],
            'concentration' => $head + $this->concentration($google, $id, $from, $to, $days),
        };
    }

    /**
     * The project's own bound Google account and its connector, live-bound; the one door the keyword reads and writes both use.
     *
     * @return array{0: ExternalAccount, 1: GoogleAdsConnector}
     */
    public function google(string $projectId, ?string $accountId): array
    {
        $account = $this->account($projectId, $accountId);
        $connector = $this->connectors->get('google_ads');
        if (! $connector instanceof GoogleAdsConnector || $account->connection === null) {
            throw new RuntimeException('This Google Ads account has no live connection.');
        }

        return [$account, $connector->withConnection($account->connection)];
    }

    private function account(string $projectId, ?string $accountId): ExternalAccount
    {
        $bound = BoundAccountVisibility::activeAccountIds($projectId);
        $query = ExternalAccount::query()->whereIn('id', $bound)->whereIn('provider', ['google', 'google_ads']);
        if ($accountId !== null && $accountId !== '') {
            $query->where('id', $accountId);
        }
        $account = $query->orderBy('name')->first();
        if ($account === null) {
            throw new InvalidArgumentException('This project has no active Google Ads account'.($accountId ? ' with that id.' : '.'));
        }

        return $account;
    }

    /** @return array<string, mixed> */
    private function keywords(GoogleAdsConnector $g, string $id, string $from, string $to, int $days): array
    {
        $rows = [];
        foreach ($g->readSearch($id, 'keywords', $from, $to) as $r) {
            $kw = (array) (((array) ($r['adGroupCriterion'] ?? []))['keyword'] ?? []);
            $crit = (array) ($r['adGroupCriterion'] ?? []);
            $rows[] = [
                'criterion_id' => (string) ($crit['criterionId'] ?? ''),
                'text' => $kw['text'] ?? null,
                'match_type' => $kw['matchType'] ?? null,
                'status' => $crit['status'] ?? null,
                'quality_score' => ((array) ($crit['qualityInfo'] ?? []))['qualityScore'] ?? null,
                'max_cpc' => self::money($crit['effectiveCpcBidMicros'] ?? null),
                'campaign' => ['id' => (string) (((array) ($r['campaign'] ?? []))['id'] ?? ''), 'name' => ((array) ($r['campaign'] ?? []))['name'] ?? null],
                'ad_group' => ['id' => (string) (((array) ($r['adGroup'] ?? []))['id'] ?? ''), 'name' => ((array) ($r['adGroup'] ?? []))['name'] ?? null],
            ] + self::figures((array) ($r['metrics'] ?? []));
        }

        return ['keywords' => $rows, 'count' => count($rows), 'judgement' => $this->judgement($rows, $days)];
    }

    /** @return array<string, mixed> */
    private function searchTerms(GoogleAdsConnector $g, string $id, string $from, string $to, int $days): array
    {
        $rows = [];
        foreach ($g->readSearch($id, 'search_terms', $from, $to) as $r) {
            $view = (array) ($r['searchTermView'] ?? []);
            $matched = (array) ((((array) ($r['segments'] ?? []))['keyword'] ?? [])['info'] ?? []);
            $rows[] = [
                'search_term' => $view['searchTerm'] ?? null,
                'status' => $view['status'] ?? null,
                'triggered_by_keyword' => $matched['text'] ?? null,
                'triggered_by_match_type' => $matched['matchType'] ?? null,
                'campaign' => ['id' => (string) (((array) ($r['campaign'] ?? []))['id'] ?? ''), 'name' => ((array) ($r['campaign'] ?? []))['name'] ?? null],
                'ad_group' => ['id' => (string) (((array) ($r['adGroup'] ?? []))['id'] ?? ''), 'name' => ((array) ($r['adGroup'] ?? []))['name'] ?? null],
            ] + self::figures((array) ($r['metrics'] ?? []));
        }
        $judgement = $this->judgement($rows, $days);
        // A negative candidate is only offered on a judged read: spend with no conversion, enough clicks, and conversions that fire.
        $candidates = [];
        if ($judgement['sufficient']) {
            $total = array_sum(array_column($rows, 'cost'));
            foreach ($rows as $row) {
                if (($row['conversions'] ?? 0) == 0 && ($row['clicks'] ?? 0) >= 10 && $total > 0 && ($row['cost'] ?? 0) >= 0.03 * $total) {
                    $candidates[] = ['search_term' => $row['search_term'], 'cost' => $row['cost'], 'clicks' => $row['clicks'], 'share_of_spend' => round($row['cost'] / $total, 4), 'why' => 'spent without a conversion on enough clicks'];
                }
            }
        }

        return ['search_terms' => $rows, 'count' => count($rows), 'judgement' => $judgement, 'negative_candidates' => $candidates, 'note' => 'A search term is what a person typed; a keyword is what is bid on. Candidates are suggestions, nothing is added.'];
    }

    /** @return array<string, mixed> */
    private function negatives(GoogleAdsConnector $g, string $id, string $from, string $to): array
    {
        $out = [];
        foreach ($g->readSearch($id, 'campaign_negatives', $from, $to) as $r) {
            $c = (array) ($r['campaignCriterion'] ?? []);
            $kw = (array) ($c['keyword'] ?? []);
            $out[] = ['level' => 'campaign', 'criterion_id' => (string) ($c['criterionId'] ?? ''), 'text' => $kw['text'] ?? null, 'match_type' => $kw['matchType'] ?? null, 'campaign' => ((array) ($r['campaign'] ?? []))['name'] ?? null, 'campaign_id' => (string) (((array) ($r['campaign'] ?? []))['id'] ?? '')];
        }
        foreach ($g->readSearch($id, 'ad_group_negatives', $from, $to) as $r) {
            $c = (array) ($r['adGroupCriterion'] ?? []);
            $kw = (array) ($c['keyword'] ?? []);
            $out[] = ['level' => 'ad_group', 'criterion_id' => (string) ($c['criterionId'] ?? ''), 'text' => $kw['text'] ?? null, 'match_type' => $kw['matchType'] ?? null, 'campaign' => ((array) ($r['campaign'] ?? []))['name'] ?? null, 'ad_group' => ((array) ($r['adGroup'] ?? []))['name'] ?? null, 'ad_group_id' => (string) (((array) ($r['adGroup'] ?? []))['id'] ?? '')];
        }

        return ['negatives' => $out, 'count' => count($out)];
    }

    /** @return list<array<string, mixed>> */
    private function bidding(GoogleAdsConnector $g, string $id, string $from, string $to): array
    {
        $out = [];
        foreach ($g->readSearch($id, 'campaigns', $from, $to) as $r) {
            $c = (array) ($r['campaign'] ?? []);
            $strategy = (string) ($c['biddingStrategyType'] ?? '');
            $out[] = [
                'campaign_id' => (string) ($c['id'] ?? ''),
                'name' => $c['name'] ?? null,
                'status' => $c['status'] ?? null,
                'channel' => $c['advertisingChannelType'] ?? null,
                'bidding_strategy' => $strategy,
                // A keyword's own bid only steers delivery under manual bidding; under a smart strategy Google sets the bid.
                'keyword_bids_apply' => in_array($strategy, ['MANUAL_CPC', 'MANUAL_CPM'], true),
            ] + self::figures((array) ($r['metrics'] ?? []));
        }

        return $out;
    }

    /** @return array<string, mixed> */
    private function concentration(GoogleAdsConnector $g, string $id, string $from, string $to, int $days): array
    {
        $kw = $this->keywords($g, $id, $from, $to, $days);
        $terms = $this->searchTerms($g, $id, $from, $to, $days);

        return [
            'keywords' => self::share($kw['keywords'], static fn (array $r): string => (string) $r['text'].' ['.(string) $r['match_type'].']'),
            'search_terms' => self::share($terms['search_terms'], static fn (array $r): string => (string) $r['search_term']),
            'judgement' => $kw['judgement'],
            'negative_candidates' => $terms['negative_candidates'],
            'note' => 'Concentration describes where spend sits; it is not by itself a reason to change anything.',
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    private static function share(array $rows, callable $label): array
    {
        usort($rows, static fn (array $a, array $b): int => ($b['cost'] ?? 0) <=> ($a['cost'] ?? 0));
        $total = array_sum(array_column($rows, 'cost'));
        $top = static fn (int $n): ?float => $total > 0 ? round(array_sum(array_column(array_slice($rows, 0, $n), 'cost')) / $total, 4) : null;
        $running = 0.0;
        $half = [];
        foreach ($rows as $row) {
            if ($total <= 0 || $running >= 0.5 * $total) {
                break;
            }
            $running += (float) ($row['cost'] ?? 0);
            $half[] = ['label' => $label($row), 'cost' => $row['cost'], 'conversions' => $row['conversions'] ?? null];
        }

        return ['total_cost' => round($total, 2), 'rows' => count($rows), 'top1_share' => $top(1), 'top3_share' => $top(3), 'top5_share' => $top(5), 'holding_half_of_spend' => $half];
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return array{sufficient: bool, reasons: list<string>, clicks: float, conversions: float}
     */
    private function judgement(array $rows, int $days): array
    {
        $clicks = (float) array_sum(array_column($rows, 'clicks'));
        $conversions = (float) array_sum(array_column($rows, 'conversions'));
        $reasons = [];
        if ($days < self::MIN_DAYS) {
            $reasons[] = 'fewer than '.self::MIN_DAYS.' days';
        }
        if ($clicks < self::MIN_CLICKS) {
            $reasons[] = 'fewer than '.self::MIN_CLICKS.' clicks';
        }
        if ($conversions <= 0.0) {
            $reasons[] = 'no conversions recorded, so spend without a result cannot be told from tracking that never fired';
        }

        return ['sufficient' => $reasons === [], 'reasons' => $reasons, 'clicks' => $clicks, 'conversions' => $conversions];
    }

    /**
     * @param  array<string, mixed>  $m
     * @return array<string, float|int|null>
     */
    private static function figures(array $m): array
    {
        $impressions = is_numeric($m['impressions'] ?? null) ? (int) $m['impressions'] : null;
        $clicks = is_numeric($m['clicks'] ?? null) ? (int) $m['clicks'] : null;
        $cost = self::money($m['costMicros'] ?? null);
        $conversions = is_numeric($m['conversions'] ?? null) ? round((float) $m['conversions'], 2) : null;

        return [
            'impressions' => $impressions,
            'clicks' => $clicks,
            'cost' => $cost,
            'conversions' => $conversions,
            'ctr' => $impressions !== null && $impressions > 0 && $clicks !== null ? round($clicks / $impressions, 4) : null,
            'avg_cpc' => $clicks !== null && $clicks > 0 && $cost !== null ? round($cost / $clicks, 2) : null,
            'cost_per_conversion' => $conversions !== null && $conversions > 0 && $cost !== null ? round($cost / $conversions, 2) : null,
        ];
    }

    private static function money(mixed $micros): ?float
    {
        return is_numeric($micros) ? round(((float) $micros) / 1_000_000, 2) : null;
    }
}
