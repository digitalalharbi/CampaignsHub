<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Services;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Metrics\Jobs\FetchPeriodReachJob;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Metrics\Models\PeriodReach;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

/**
 * REACH-PERIOD-001 — the provider's reach for a displayed scope and window, or nothing.
 *
 * A scope has a period reach only when ONE provider answer describes exactly the delivery the scope
 * shows:
 *
 *   - one external campaign → that campaign's reach for the window;
 *   - one ad account, where the scope holds every campaign that account delivered in the window →
 *     the account's reach for the window. An account shared with another project, or a scope filtered
 *     to some of its campaigns, is NOT described by the account figure, so it gets none;
 *   - anything wider — two accounts, two platforms — has no deduplicated reach anywhere: no provider
 *     knows who another provider reached. It stays «—».
 *
 * A window never fetched is requested (queued) and reads «—» until the provider has answered.
 */
final class PeriodReachReader
{
    /*
     * CAMPAIGN-INTELLIGENCE-HUB — «no N+1». A breakdown asks this once per row, and every row of one
     * account and window wants the same stored answers, the same «was it ever asked», the same account
     * and the same delivered-campaign list. They are read once per (account, window) for the life of
     * the request (the reader is bound `scoped`), so a list of fifteen campaigns costs what a list of
     * three does. The answers are identical to reading each one fresh.
     */

    /** @var array<string, Collection<int, PeriodReach>> */
    private array $rows = [];

    /** @var array<string, array<string, int>> campaigns with impressions, per account and window */
    private array $impressed = [];

    /** @var array<string, list<string>> */
    private array $delivered = [];

    /** @var array<string, true> */
    private array $requested = [];

    /**
     * REACH-COMPLETE-001 — a window never asked is fetched inside the request instead of queued, so the
     * first open of a rolling link (whose window ends today, a new window every day) reads the
     * provider's figure rather than «—». Switched on by the live client report only; capped per request.
     */
    private int $inline = 0;

    public function fetchInline(int $accounts = 8): void
    {
        $this->inline = $accounts;
    }

    /**
     * @param  list<array{account: string, campaign: string|null}>  $delivery  the (account, external campaign) pairs the scope's rows hold
     * @return array{reach: float, frequency: float|null, basis: string}|null
     */
    public function forScope(array $delivery, float $impressions, Carbon $from, Carbon $to): ?array
    {
        $found = $this->deduplicated($delivery, $from, $to) ?? $this->summed($delivery, $from, $to);

        if ($found === null) {
            return null;
        }

        [$reach, $basis] = $found;

        return [
            'reach' => $reach,
            'frequency' => $impressions > 0 ? round($impressions / $reach, 2) : null,
            'basis' => $basis,
        ];
    }

    /**
     * REACH-COMPLETE-001 (Owner 2026-12-03, «الوصول والتكرار يجب أن تكون مكتملة 100%») — what the page
     * reads in place of «—» where no single provider answer covers the scope: the sum of the provider
     * answers that do, one per account (its account reach, or each delivered campaign's own reach).
     * Every part is a provider-deduplicated figure for exactly this window; the sum counts a person
     * reached by two campaigns or two platforms once per campaign or platform, so it is returned with
     * basis `summed` and only when EVERY part has an answer — never a partial sum.
     *
     * @param  list<array{account: string, campaign: string|null}>  $delivery
     * @return array{0: float, 1: string}|null
     */
    private function summed(array $delivery, Carbon $from, Carbon $to): ?array
    {
        $byAccount = [];
        foreach ($delivery as $pair) {
            $byAccount[(string) $pair['account']][] = $pair['campaign'];
        }

        if ($byAccount === []) {
            return null;
        }

        $total = 0.0;
        $missing = false;

        foreach ($byAccount as $account => $campaigns) {
            $campaigns = array_values(array_unique(array_map('strval', array_filter($campaigns))));

            // A campaign (or a whole account, like an X account that only carries zero rows) that reached nobody in the
            // window adds nobody: it is not a missing part of the sum. Only what delivered must have an answer.
            $campaigns = $this->withImpressions((string) $account, $campaigns, $from, $to);
            if ($campaigns === []) {
                continue;
            }
            $part = $this->deduplicated(array_map(static fn (string $c): array => ['account' => $account, 'campaign' => $c], $campaigns), $from, $to);

            if ($part === null) {
                foreach ($campaigns as $campaign) {
                    $row = $this->stored($account, PeriodReach::CAMPAIGN, $from, $to, campaignId: $campaign);
                    if (! self::answered($row)) {
                        $missing = true;

                        continue 2;
                    }
                    $total += (float) $row->reach;
                }

                continue;
            }

            $total += $part[0];
        }

        return $missing || $total <= 0 ? null : [$total, 'summed'];
    }

    /**
     * The campaigns of this account that had impressions in the window.
     *
     * @param  list<string>  $campaigns
     * @return list<string>
     */
    private function withImpressions(string $account, array $campaigns, Carbon $from, Carbon $to): array
    {
        if ($campaigns === []) {
            return [];
        }

        /*
         * One read per account and window, whatever campaigns ask (LiveReportQueryBudgetTest): a build asks this for the
         * totals, each platform and each campaign row, and a read per caller grew with the campaigns.
         */
        $key = $account.'|'.$from->toDateString().'|'.$to->toDateString();
        $this->impressed[$key] ??= array_flip(DailyMetric::withoutGlobalScopes()
            ->where('external_account_id', $account)
            ->whereNotNull('external_campaign_id')
            ->where('metric_key', 'impressions')
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
            ->groupBy('external_campaign_id')
            ->havingRaw('SUM(value) > 0')
            ->pluck('external_campaign_id')
            ->map(static fn ($id): string => (string) $id)
            ->all());

        return array_values(array_filter($campaigns, fn (string $c): bool => isset($this->impressed[$key][$c])));
    }

    /**
     * One provider answer describing exactly the scope (REACH-PERIOD-001), or null.
     *
     * @param  list<array{account: string, campaign: string|null}>  $delivery
     * @return array{0: float, 1: string}|null
     */
    private function deduplicated(array $delivery, Carbon $from, Carbon $to): ?array
    {
        $accounts = array_values(array_unique(array_column($delivery, 'account')));
        $campaigns = array_values(array_unique(array_filter(array_column($delivery, 'campaign'))));

        if (count($accounts) !== 1) {
            return null;
        }

        $account = (string) $accounts[0];

        $row = count($campaigns) === 1
            ? $this->stored($account, PeriodReach::CAMPAIGN, $from, $to, campaignId: (string) $campaigns[0])
            : null;

        if (! self::answered($row) && $campaigns !== [] && $this->coversTheAccount($account, $campaigns, $from, $to)) {
            $row = $this->stored($account, PeriodReach::ACCOUNT, $from, $to);
        }

        return self::answered($row) ? [(float) $row->reach, 'deduplicated'] : null;
    }

    private static function answered(?PeriodReach $row): bool
    {
        return $row !== null && $row->state === PeriodReach::REPORTED && is_numeric($row->reach) && (float) $row->reach > 0;
    }

    /** The stored answer for this exact window, requesting it when it has never been asked. */
    private function stored(string $account, string $grain, Carbon $from, Carbon $to, ?string $campaignId = null): ?PeriodReach
    {
        $all = $this->answers($account, $from, $to);

        if ($all->isEmpty() && $this->inline > 0 && $this->fetchNow($account, $from, $to)) {
            unset($this->rows[$account.'|'.$from->toDateString().'|'.$to->toDateString()]);
            $all = $this->answers($account, $from, $to);
        }

        $row = $all->first(static fn (PeriodReach $r): bool => $r->grain === $grain
            && ($campaignId === null || (string) $r->external_campaign_id === $campaignId));

        // Never asked, or asked but changed since (stale): requested again, while the stored figure is still served.
        if ($all->isEmpty() || $all->contains(static fn (PeriodReach $r): bool => $r->stale_at !== null)) {
            $this->request($account, $from, $to);
        }

        return $row;
    }

    /**
     * Every stored answer for this account and exact window — what «was it ever asked» reads too: an
     * account with any row for the window has been asked.
     *
     * @return Collection<int, PeriodReach>
     */
    private function answers(string $account, Carbon $from, Carbon $to): Collection
    {
        $key = $account.'|'.$from->toDateString().'|'.$to->toDateString();

        return $this->rows[$key] ??= PeriodReach::withoutGlobalScopes()
            ->where('external_account_id', $account)
            ->whereDate('date_from', $from->toDateString())
            ->whereDate('date_to', $to->toDateString())
            ->get();
    }

    public static function askKey(string $account, string $from, string $to): string
    {
        return "period-reach:ask:{$account}:{$from}:{$to}";
    }

    /** Cache key of the refusal memory (the table's figure columns are not the place for a refusal). */
    public static function refusedKey(string $account, string $from, string $to): string
    {
        return "period-reach:refused:{$account}:{$from}:{$to}";
    }

    /** Fetch a never-asked window now (REACH-COMPLETE-001). Any failure leaves it to the queued path. */
    private function fetchNow(string $account, Carbon $from, Carbon $to): bool
    {
        $key = $account.'|'.$from->toDateString().'|'.$to->toDateString();
        if (isset($this->requested[$key]) || Cache::has(self::refusedKey($account, $from->toDateString(), $to->toDateString()))) {
            return false;
        }

        $model = ExternalAccount::withoutGlobalScopes()->find($account);
        if ($model === null || ! app(PeriodReachFetcher::class)->supports($model, $from, $to)) {
            return false;
        }

        $this->inline--;
        $this->requested[$key] = true;

        try {
            FetchPeriodReachJob::dispatchSync($account, $from->toDateString(), $to->toDateString());
            Cache::put(self::askKey($account, $from->toDateString(), $to->toDateString()), 1, Carbon::now()->addHours(6));

            return true;
        } catch (\Throwable $e) {
            report($e);
            unset($this->requested[$key]);

            return false;
        }
    }

    private function request(string $account, Carbon $from, Carbon $to): void
    {
        $key = $account.'|'.$from->toDateString().'|'.$to->toDateString();
        if (isset($this->requested[$key])) {
            return;
        }
        $this->requested[$key] = true;

        // A window the provider refused (E9001) is not asked again until the refusal memory lapses.
        if (Cache::has(self::refusedKey($account, $from->toDateString(), $to->toDateString()))) {
            return;
        }

        $model = ExternalAccount::withoutGlobalScopes()->find($account);

        if ($model === null || ! app(PeriodReachFetcher::class)->supports($model, $from, $to)) {
            return;
        }

        // One request per window per 6 h across every reader and request (the in-instance memo dies with the request).
        if (! Cache::add(self::askKey($account, $from->toDateString(), $to->toDateString()), 1, Carbon::now()->addHours(6))) {
            return;
        }

        FetchPeriodReachJob::dispatch($account, $from->toDateString(), $to->toDateString());
    }

    /**
     * Whether the scope's campaigns are every campaign this account delivered in the window —
     * across every project, because the provider's account reach counts all of them.
     *
     * @param  list<string>  $campaigns
     */
    private function coversTheAccount(string $account, array $campaigns, Carbon $from, Carbon $to): bool
    {
        $delivered = $this->delivered[$account.'|'.$from->toDateString().'|'.$to->toDateString()] ??= DailyMetric::withoutGlobalScopes()
            ->where('external_account_id', $account)
            ->whereBetween('metric_date', [$from->toDateString(), $to->toDateString()])
            ->whereNotNull('external_campaign_id')
            ->distinct()
            ->pluck('external_campaign_id')
            ->map(static fn ($id): string => (string) $id)
            ->values()
            ->all();

        return array_diff($delivered, $campaigns) === [];
    }
}
