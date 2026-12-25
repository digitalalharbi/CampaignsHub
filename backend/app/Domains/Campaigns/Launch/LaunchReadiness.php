<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Launch;

use App\Domains\Forms\Models\ConversionDestination;
use App\Domains\Integrations\Catalogue\ProviderCatalogue;
use App\Domains\Integrations\Catalogue\ProviderDefinition;
use App\Domains\Integrations\Catalogue\ProviderKind;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Metrics\Models\EntityDailyMetric;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * LAUNCH-READINESS-001 — what each ad account has been SEEN to measure, before a launch asks it to optimise for something.
 *
 * Nothing here calls a platform. The only evidence is what the synced results already hold for the account's own ad sets
 * and ads: an event the platform reported with a figure above zero in the window was observed; an event it never reported,
 * or reported as nothing, was not. «The pixel exists» cannot be read from any official API this product uses, so it is
 * never claimed — `pixel` says `unavailable` and names why, while the four events say what they were seen to do.
 *
 * Per event, four states (absence is never read as «the event does not exist»):
 *   - `no_data`      — the account has no synced results in the window at all: nothing is known about ANY event.
 *   - `not_reported` — it has results, and none carries this event above zero: not seen, which is not the same as not there.
 *   - `proven`      — reported above zero, but under the volume an optimiser needs to learn from.
 *   - `eligible`    — proven AND at or above that volume (config `launch.readiness.eligible_events`, per window).
 *
 * Per account, a tier the journey planner reads: `sales_ready` (purchase eligible), `partial` (purchase proven, or a
 * lower-funnel event eligible), `none`. Demo rows are never evidence.
 */
final class LaunchReadiness
{
    public const EVENTS = ['page_views' => 'PageView', 'add_to_cart' => 'AddToCart', 'leads' => 'Lead', 'purchases' => 'Purchase'];

    /** Only the pixel still says this: it cannot be read from any API used here, whatever the data. */
    public const UNAVAILABLE = 'unavailable';

    /** The account synced results in the window, and none of them carries this event above zero. NOT «the event does not exist». */
    public const NOT_REPORTED = 'not_reported';

    /** The account has no synced results in the window at all: nothing can be said about any event. */
    public const NO_DATA = 'no_data';

    public const PROVEN = 'proven';

    public const ELIGIBLE = 'eligible';

    /**
     * @param  list<array<string,mixed>>  $accounts  rows from CampaignWriteService::accountOptions (id, provider, …)
     * @return array{window_days:int, eligible_events:int, accounts:array<string,array<string,mixed>>, project:array<string,mixed>}
     */
    public function forAccounts(string $tenantId, string $projectId, array $accounts, ?Carbon $now = null): array
    {
        if ($accounts === []) {
            return ['window_days' => max(1, (int) config('launch.readiness.window_days', 30)), 'eligible_events' => max(1, (int) config('launch.readiness.eligible_events', 50)), 'accounts' => [], 'project' => $this->project($tenantId, $projectId)];
        }

        $days = max(1, (int) config('launch.readiness.window_days', 30));
        $threshold = max(1, (int) config('launch.readiness.eligible_events', 50));
        $since = ($now ?? Carbon::now())->copy()->subDays($days)->toDateString();

        // An account the project has de-selected contributes no evidence, whatever rows it once synced.
        $sums = BoundAccountVisibility::apply(EntityDailyMetric::query(), 'entity_daily_metrics')
            ->where('tenant_id', $tenantId)
            ->where('project_id', $projectId)
            ->where('is_demo', false)
            ->where('metric_date', '>=', $since)
            ->whereIn('external_account_id', array_column($accounts, 'id'))
            ->groupBy('external_account_id')
            ->selectRaw('external_account_id, sum(page_views) as page_views, sum(add_to_cart) as add_to_cart, sum(leads) as leads, sum(purchases) as purchases')
            ->get()
            ->mapWithKeys(fn (EntityDailyMetric $r) => [(string) $r->getAttribute('external_account_id') => self::eventsOf($r)])
            ->all();

        // LAUNCH-READINESS-CAMPAIGN-GRAIN-001 — an account whose platform reports results only by campaign (TikTok's Smart+
        // campaigns sync no ad-group rows) is read at the campaign grain, from the same synced rows the campaigns page sums.
        // Without this, an account with hundreds of purchases read «no synced results», and the launcher proposed «measure first».
        $missing = array_values(array_filter(array_map(fn ($a) => (string) $a['id'], $accounts), fn (string $id) => ! array_key_exists($id, $sums)));
        if ($missing !== []) {
            $keys = array_keys(self::EVENTS);
            $select = implode(', ', array_map(fn (string $k) => "sum(value) filter (where metric_key = '{$k}') as {$k}", $keys));
            $campaignGrain = BoundAccountVisibility::apply(DailyMetric::query(), 'daily_metrics')
                ->where('daily_metrics.tenant_id', $tenantId)
                ->where('daily_metrics.project_id', $projectId)
                ->where('daily_metrics.is_demo', false)
                ->where('daily_metrics.metric_date', '>=', $since)
                ->whereIn('daily_metrics.external_account_id', $missing)
                ->groupBy('daily_metrics.external_account_id')
                ->selectRaw("daily_metrics.external_account_id, count(*) as row_count, {$select}")
                ->get()
                ->filter(fn (DailyMetric $r) => (int) $r->getAttribute('row_count') > 0)
                ->mapWithKeys(fn (DailyMetric $r) => [(string) $r->getAttribute('external_account_id') => self::eventsOf($r)])
                ->all();
            $sums += $campaignGrain;
        }

        $out = [];
        foreach ($accounts as $account) {
            $row = $sums[(string) $account['id']] ?? null;
            $events = [];
            foreach (self::EVENTS as $column => $label) {
                $count = $row === null || $row[$column] === null ? 0 : (int) round($row[$column]);
                $events[$column] = [
                    'event' => $label,
                    // Absence is not evidence of absence: with no synced rows nothing is known; with rows, the event was merely not seen.
                    'status' => $count > 0 ? ($count >= $threshold ? self::ELIGIBLE : self::PROVEN) : ($row === null ? self::NO_DATA : self::NOT_REPORTED),
                    'observed' => $count,
                ];
            }

            $out[(string) $account['id']] = [
                'provider' => $account['provider'] ?? null,
                'data' => $row === null ? 'none' : 'synced',
                'events' => $events,
                'pixel' => ['status' => self::UNAVAILABLE, 'reason' => 'not_readable_from_platform_api'],
                'tier' => self::tier($events),
            ];
        }

        return [
            'window_days' => $days,
            'eligible_events' => $threshold,
            'accounts' => $out,
            'project' => $this->project($tenantId, $projectId),
        ];
    }

    /**
     * The summed events of one account's row, read by name: the two grains (ad group and campaign) arrive as different models
     * with the same aliases, and only the figures travel on.
     *
     * @return array<string, float|null>
     */
    private static function eventsOf(Model $row): array
    {
        $out = [];
        foreach (array_keys(self::EVENTS) as $column) {
            $value = $row->getAttribute($column);
            $out[$column] = $value === null ? null : (float) $value;
        }

        return $out;
    }

    /** @param array<string,array{status:string}> $events */
    public static function tier(array $events): string
    {
        $purchase = $events['purchases']['status'] ?? self::NO_DATA;
        if ($purchase === self::ELIGIBLE) {
            return 'sales_ready';
        }
        if ($purchase === self::PROVEN
            || ($events['leads']['status'] ?? '') === self::ELIGIBLE
            || ($events['add_to_cart']['status'] ?? '') === self::ELIGIBLE) {
            return 'partial';
        }

        return 'none';
    }

    /**
     * The project-level signals that sit beside the account's events: a store, a GA4 property, and the live server-side
     * destinations the Forms Hub holds. Each is a fact about a binding or a record, not about whether it works.
     *
     * @return array<string,mixed>
     */
    private function project(string $tenantId, string $projectId): array
    {
        $kindOf = static fn (ProviderKind $k): array => array_map(static fn (ProviderDefinition $d): string => $d->key, ProviderCatalogue::ofKind($k));

        $bound = DB::table('project_integration_bindings as b')
            ->join('external_accounts as a', 'a.id', '=', 'b.external_account_id')
            ->where('b.project_id', $projectId)->where('b.is_active', true)
            ->pluck('a.provider')->map(fn ($p) => (string) $p)->unique()->values()->all();

        $live = ConversionDestination::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)->where('project_id', $projectId)
            ->where('status', ConversionDestination::LIVE)
            ->pluck('kind')->unique()->values()->all();

        return [
            'store_linked' => array_values(array_intersect($bound, $kindOf(ProviderKind::Commerce))) !== [],
            'ga4_linked' => array_values(array_intersect($bound, $kindOf(ProviderKind::Measurement))) !== [],
            'live_conversion_destinations' => $live,
        ];
    }
}
