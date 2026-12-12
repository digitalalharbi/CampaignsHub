<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Search;

use App\Domains\Agents\Support\ExecutionGate;
use App\Domains\Integrations\Providers\GoogleAdsConnector;
use InvalidArgumentException;

/**
 * MCP-GOOGLE-KEYWORDS-001 — a project's Google search keywords and negatives changed, one validated operation at a time, and read back.
 *
 * Six operations only: add a keyword, pause or resume a keyword, change a keyword's bid, add a negative to a campaign, add a negative
 * to an ad group. Nothing is removed. A new keyword is created PAUSED unless the person said `enable`, so nothing starts spending by
 * being added. A bid is set only where the campaign's strategy is manual CPC (under any smart strategy Google sets the bid, and a
 * number sent would be ignored or refused), and never more than +50% in one step. Execution follows the platform switch, and every
 * change is read back from Google: `verified` only when the platform shows what was asked.
 */
final class GoogleKeywordWriter
{
    public const OPERATIONS = ['add_keyword', 'set_keyword_status', 'set_keyword_bid', 'add_negative'];

    private const MATCH = ['EXACT', 'PHRASE', 'BROAD'];

    private const MAX_RISE = 0.5;

    public function __construct(private readonly GoogleSearchInsights $insights) {}

    /**
     * @param  array<string, mixed>  $in
     * @return array<string, mixed>
     */
    public function apply(string $projectId, array $in): array
    {
        $operation = (string) ($in['operation'] ?? '');
        if (! in_array($operation, self::OPERATIONS, true)) {
            throw new InvalidArgumentException('operation is one of: '.implode(', ', self::OPERATIONS).'.');
        }
        $gate = ExecutionGate::state('google');
        if (! $gate['can_execute']) {
            return ['status' => 'not_executed', 'reason' => $gate['state'], 'note' => $gate['note']];
        }
        [$account, $google] = $this->insights->google($projectId, isset($in['account_id']) ? (string) $in['account_id'] : null);
        $customer = (string) preg_replace('/\D/', '', (string) $account->external_id);

        $result = match ($operation) {
            'add_keyword' => $this->addKeyword($google, $customer, $in),
            'set_keyword_status' => $this->setStatus($google, $customer, $in),
            'set_keyword_bid' => $this->setBid($google, $customer, $in),
            'add_negative' => $this->addNegative($google, $customer, $in),
        };

        return ['operation' => $operation, 'account' => ['id' => (string) $account->getKey(), 'name' => $account->name]] + $result;
    }

    /** @param  array<string, mixed>  $in @return array<string, mixed> */
    private function addKeyword(GoogleAdsConnector $g, string $customer, array $in): array
    {
        $adGroup = $this->id($in, 'ad_group_id');
        $text = $this->text($in);
        $match = $this->match($in);
        $context = $g->readCriterion($customer, 'ad_group_context', $adGroup);
        if ($context === []) {
            throw new InvalidArgumentException('That ad group is not in this Google Ads account.');
        }
        $create = ['adGroup' => "customers/{$customer}/adGroups/{$adGroup}", 'status' => ($in['enable'] ?? false) === true ? 'ENABLED' : 'PAUSED', 'keyword' => ['text' => $text, 'matchType' => $match]];
        if (isset($in['cpc_bid'])) {
            $this->requireManualBidding($context);
            $create['cpcBidMicros'] = (string) $this->micros($in['cpc_bid']);
        }

        return $this->send($g, $customer, 'adGroupCriteria', [['create' => $create]], static fn (array $row): array => self::compareKeyword($row, ['text' => $text, 'match' => $match, 'status' => $create['status'], 'negative' => false]), 'keyword', $adGroup);
    }

    /** @param  array<string, mixed>  $in @return array<string, mixed> */
    private function setStatus(GoogleAdsConnector $g, string $customer, array $in): array
    {
        $adGroup = $this->id($in, 'ad_group_id');
        $criterion = $this->id($in, 'criterion_id');
        $status = strtoupper((string) ($in['status'] ?? ''));
        if (! in_array($status, ['ENABLED', 'PAUSED'], true)) {
            throw new InvalidArgumentException('status is ENABLED or PAUSED.');
        }
        $before = $this->existing($g, $customer, $adGroup, $criterion);

        return $this->send($g, $customer, 'adGroupCriteria', [['update' => ['resourceName' => "customers/{$customer}/adGroupCriteria/{$adGroup}~{$criterion}", 'status' => $status], 'updateMask' => 'status']], static fn (array $row): array => self::compareKeyword($row, ['status' => $status]), 'keyword', $adGroup, $criterion) + ['before' => ['status' => $before['status'] ?? null]];
    }

    /** @param  array<string, mixed>  $in @return array<string, mixed> */
    private function setBid(GoogleAdsConnector $g, string $customer, array $in): array
    {
        $adGroup = $this->id($in, 'ad_group_id');
        $criterion = $this->id($in, 'criterion_id');
        $bid = $this->micros($in['cpc_bid'] ?? null);
        $this->requireManualBidding($g->readCriterion($customer, 'ad_group_context', $adGroup));
        $before = $this->existing($g, $customer, $adGroup, $criterion);
        $current = is_numeric($before['cpcBidMicros'] ?? null) ? (int) $before['cpcBidMicros'] : null;
        if ($current !== null && $current > 0 && $bid > (int) round($current * (1 + self::MAX_RISE))) {
            throw new InvalidArgumentException('A bid rises by at most 50% in one step; ask for a smaller step.');
        }

        return $this->send($g, $customer, 'adGroupCriteria', [['update' => ['resourceName' => "customers/{$customer}/adGroupCriteria/{$adGroup}~{$criterion}", 'cpcBidMicros' => (string) $bid], 'updateMask' => 'cpc_bid_micros']], static fn (array $row): array => self::compareKeyword($row, ['bid' => $bid]), 'keyword', $adGroup, $criterion) + ['before' => ['cpc_bid' => $current === null ? null : round($current / 1_000_000, 2)]];
    }

    /** @param  array<string, mixed>  $in @return array<string, mixed> */
    private function addNegative(GoogleAdsConnector $g, string $customer, array $in): array
    {
        $text = $this->text($in);
        $match = $this->match($in);
        $level = (string) ($in['level'] ?? '');
        if ($level === 'campaign') {
            $campaign = $this->id($in, 'campaign_id');
            if ($g->readCriterion($customer, 'campaign_context', $campaign) === []) {
                throw new InvalidArgumentException('That campaign is not in this Google Ads account.');
            }

            return $this->send($g, $customer, 'campaignCriteria', [['create' => ['campaign' => "customers/{$customer}/campaigns/{$campaign}", 'negative' => true, 'keyword' => ['text' => $text, 'matchType' => $match]]]], static fn (array $row): array => self::compareNegative($row, $text, $match), 'campaign_negative', $campaign);
        }
        if ($level === 'ad_group') {
            $adGroup = $this->id($in, 'ad_group_id');
            if ($g->readCriterion($customer, 'ad_group_context', $adGroup) === []) {
                throw new InvalidArgumentException('That ad group is not in this Google Ads account.');
            }

            return $this->send($g, $customer, 'adGroupCriteria', [['create' => ['adGroup' => "customers/{$customer}/adGroups/{$adGroup}", 'negative' => true, 'keyword' => ['text' => $text, 'matchType' => $match]]]], static fn (array $row): array => self::compareKeyword($row, ['text' => $text, 'match' => $match, 'negative' => true]), 'keyword', $adGroup);
        }
        throw new InvalidArgumentException('level is campaign or ad_group.');
    }

    /**
     * Send the one mutate and read the record back from Google.
     *
     * @param  list<array<string, mixed>>  $operations
     * @param  callable(array<string, mixed>): array<string, mixed>  $compare
     * @return array<string, mixed>
     */
    private function send(GoogleAdsConnector $g, string $customer, string $collection, array $operations, callable $compare, string $readKind, string $parent, ?string $criterion = null): array
    {
        $sent = $g->mutateCriteria($customer, $collection, $operations);
        if (! $sent['ok']) {
            return ['status' => 'refused', 'message' => $sent['message'], 'request_id' => $sent['request_id']];
        }
        // A created criterion's id is the tail of the resource name Google answers with.
        if ($criterion === null && isset($sent['resources'][0]) && preg_match('~/(?:\d+~)?(\d+)$~', $sent['resources'][0], $m) === 1) {
            $criterion = $m[1];
        }
        $row = $criterion === null ? [] : $g->readCriterion($customer, $readKind, $parent, $criterion);
        if ($row === []) {
            return ['status' => 'sent_unverified', 'verification' => 'unverifiable', 'resource' => $sent['resources'][0] ?? null, 'request_id' => $sent['request_id'], 'note' => 'Google accepted the change but the record could not be read back.'];
        }
        $check = $compare((array) $row[0]);

        return ['status' => $check['matches'] ? 'executed' : 'mismatch', 'verification' => $check['matches'] ? 'verified' : 'mismatch', 'criterion_id' => $criterion, 'now' => $check['now'], 'request_id' => $sent['request_id']];
    }

    /**
     * @param  array<string, mixed>  $row
     * @param  array<string, mixed>  $want
     * @return array{matches: bool, now: array<string, mixed>}
     */
    private static function compareKeyword(array $row, array $want): array
    {
        $c = (array) ($row['adGroupCriterion'] ?? []);
        $kw = (array) ($c['keyword'] ?? []);
        $now = ['text' => $kw['text'] ?? null, 'match' => $kw['matchType'] ?? null, 'status' => $c['status'] ?? null, 'negative' => (bool) ($c['negative'] ?? false), 'bid' => is_numeric($c['cpcBidMicros'] ?? null) ? (int) $c['cpcBidMicros'] : null];
        $matches = true;
        foreach ($want as $key => $value) {
            $matches = $matches && ($key === 'text' ? strtolower((string) $now['text']) === strtolower((string) $value) : $now[$key] === $value);
        }
        $now['bid'] = $now['bid'] === null ? null : round($now['bid'] / 1_000_000, 2);

        return ['matches' => $matches, 'now' => $now];
    }

    /** @param  array<string, mixed>  $row @return array{matches: bool, now: array<string, mixed>} */
    private static function compareNegative(array $row, string $text, string $match): array
    {
        $c = (array) ($row['campaignCriterion'] ?? []);
        $kw = (array) ($c['keyword'] ?? []);
        $now = ['text' => $kw['text'] ?? null, 'match' => $kw['matchType'] ?? null, 'negative' => (bool) ($c['negative'] ?? false)];

        return ['matches' => $now['negative'] && strtolower((string) $now['text']) === strtolower($text) && $now['match'] === $match, 'now' => $now];
    }

    /** @return array<string, mixed> */
    private function existing(GoogleAdsConnector $g, string $customer, string $adGroup, string $criterion): array
    {
        $row = $g->readCriterion($customer, 'keyword', $adGroup, $criterion);
        if ($row === []) {
            throw new InvalidArgumentException('That keyword is not in this ad group.');
        }
        $c = (array) (((array) $row[0])['adGroupCriterion'] ?? []);
        if ((bool) ($c['negative'] ?? false)) {
            throw new InvalidArgumentException('That is a negative keyword; it is not changed here.');
        }

        return $c;
    }

    /** @param  list<array<string, mixed>>  $context */
    private function requireManualBidding(array $context): void
    {
        $strategy = (string) ((((array) ($context[0] ?? []))['campaign'] ?? [])['biddingStrategyType'] ?? '');
        if ($strategy !== 'MANUAL_CPC') {
            throw new InvalidArgumentException('Keyword bids apply only to manual CPC campaigns; this campaign uses '.($strategy === '' ? 'an unread strategy' : $strategy).', where Google sets the bid.');
        }
    }

    /** @param  array<string, mixed>  $in */
    private function id(array $in, string $key): string
    {
        $v = (string) ($in[$key] ?? '');
        if (preg_match('/^\d+$/', $v) !== 1) {
            throw new InvalidArgumentException("{$key} is a Google id (digits).");
        }

        return $v;
    }

    /** @param  array<string, mixed>  $in */
    private function text(array $in): string
    {
        $t = trim((string) preg_replace('/\s+/u', ' ', (string) ($in['text'] ?? '')));
        if ($t === '' || mb_strlen($t) > 80 || preg_match('/[\x00-\x1F<>{}\[\]\\\;]/u', $t) === 1) {
            throw new InvalidArgumentException('text is the keyword, 1 to 80 characters, without brackets or control characters.');
        }

        return $t;
    }

    /** @param  array<string, mixed>  $in */
    private function match(array $in): string
    {
        $m = strtoupper((string) ($in['match_type'] ?? ''));
        if (! in_array($m, self::MATCH, true)) {
            throw new InvalidArgumentException('match_type is EXACT, PHRASE or BROAD.');
        }

        return $m;
    }

    private function micros(mixed $amount): int
    {
        if (! is_numeric($amount) || (float) $amount <= 0 || (float) $amount > 10000) {
            throw new InvalidArgumentException('cpc_bid is a positive amount in the account currency.');
        }

        return (int) round(((float) $amount) * 1_000_000);
    }
}
