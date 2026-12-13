<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Management\Eligibility;

use App\Domains\Integrations\Services\BoundAccountVisibility;
use DateTimeZone;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use stdClass;
use Throwable;

/**
 * DELIVERY-ELIGIBILITY-001 (Owner 2026-12-13) — «Active» is a status, not a promise to show. A campaign delivers only while its own
 * status, its account, its schedule, its daily budget, its lifetime budget and its spending limit ALL allow it, at the campaign, the
 * ad set and the ad. This reads those from the synced mirror, independently of each other, and says WHICH one stops delivery.
 *
 * The one place that answers it. The approval gateway (so the screen, the API, MCP, the agents, the rules and the rebalance all share
 * the answer), the campaign listing and the rebalance planner read it here; none of them keeps its own copy of the logic.
 *
 * Nothing here writes, extends a date or raises a cap. It reports; a person with the permission decides the change.
 *
 * - Read only from what the last sync stored, and says when that was (`evidence.last_synced_at`, `evidence.stale`); a campaign that
 *   was never synced answers `unknown`, never `yes`.
 * - A date is an instant; it is shown in the ACCOUNT's own timezone because that is where the platform judges «today».
 * - Spend to date is what this product stored (per day, one figure per day across attribution windows). A lifetime cap or a spending
 *   limit is judged against it, unless the platform itself said what is left (`budget_remaining`), which wins. When stored history
 *   starts later than the campaign did, the answer carries `spend_history_partial`: the spend is then a floor, not the whole.
 */
final class DeliveryEligibility
{
    /** A mirror older than this has not been read recently enough to say a campaign still delivers. */
    public const STALE_HOURS = 36;

    /** Platform statuses that mean «not delivering» although the object itself reads active. */
    private const PLATFORM_BLOCKING = ['disapproved', 'pending_billing_info', 'with_issues', 'pending_review', 'in_process', 'account_disabled'];

    /** Spelled the way each platform spells «not on»: TikTok says `disable`, Snapchat and Meta `paused`, Google `removed`. «enable» is on. */
    private const INACTIVE_STATUSES = ['paused', 'pause', 'deleted', 'delete', 'archived', 'removed', 'completed', 'draft', 'pending', 'disable', 'disabled', 'inactive', 'off', 'ended', 'canceled', 'cancelled'];

    /**
     * @param  list<string>  $campaignIds  `external_campaigns.id`
     * @return array<string, array<string, mixed>> keyed by campaign id
     */
    public function forCampaigns(array $campaignIds, ?Carbon $now = null): array
    {
        $campaignIds = array_values(array_unique(array_filter($campaignIds)));
        if ($campaignIds === []) {
            return [];
        }
        $now = ($now ?? Carbon::now())->copy();

        $campaigns = DB::table('external_campaigns as c')->leftJoin('external_accounts as a', 'a.id', '=', 'c.external_account_id')
            ->whereIn('c.id', $campaignIds)
            ->get(['c.id', 'c.external_id', 'c.provider', 'c.name', 'c.status', 'c.daily_budget', 'c.lifetime_budget', 'c.currency', 'c.starts_at', 'c.ends_at',
                'c.platform_created_at', 'c.raw', 'c.last_synced_at', 'a.status as account_status', 'a.timezone as account_timezone', 'a.currency as account_currency'])
            ->keyBy('id');

        $sets = DB::table('external_ad_sets')->whereIn('external_campaign_id', $campaignIds)
            ->get(['id', 'external_campaign_id', 'external_id', 'name', 'status', 'daily_budget', 'lifetime_budget', 'currency', 'starts_at', 'ends_at'])
            ->groupBy('external_campaign_id');
        $ads = DB::table('external_ads')->whereIn('external_campaign_id', $campaignIds)
            ->get(['external_ad_set_id', 'external_campaign_id', 'status', 'review_status'])
            ->groupBy('external_campaign_id');

        [$campaignSpend, $firstDay] = $this->campaignSpend($campaignIds);
        // ACCOUNT-SCOPE-ISOLATION-001 — a figure counts only while its account is selected for its project, like every other reader.
        $setSpend = $sets->isEmpty() ? [] : BoundAccountVisibility::applyToEntityMetrics(DB::table('entity_daily_metrics'), 'entity_daily_metrics')->where('entity_type', 'ad_set')
            ->whereIn('entity_id', $sets->flatten(1)->pluck('id')->all())
            ->selectRaw('entity_id, SUM(COALESCE(spend_original, spend, 0)) AS s')->groupBy('entity_id')->pluck('s', 'entity_id')->all();

        $out = [];
        foreach ($campaignIds as $id) {
            $c = $campaigns[$id] ?? null;
            if ($c === null) {
                continue;
            }
            $out[$id] = $this->one($c, $sets[$id] ?? collect(), $ads[$id] ?? collect(), (float) ($campaignSpend[$id] ?? 0), $firstDay[$id] ?? null, $setSpend, $now);
        }

        return $out;
    }

    /** @return array<string, mixed>|null */
    public function forCampaign(string $campaignId, ?Carbon $now = null): ?array
    {
        return $this->forCampaigns([$campaignId], $now)[$campaignId] ?? null;
    }

    /**
     * The same answer for the campaign a proposal names (provider id + account), or null when the mirror does not hold it.
     *
     * @return array<string, mixed>|null
     */
    public function forPlatformCampaign(string $projectId, string $accountId, string $externalId, ?Carbon $now = null): ?array
    {
        $id = DB::table('external_campaigns')->where('project_id', $projectId)->where('external_account_id', $accountId)->where('external_id', $externalId)->value('id');

        return $id === null ? null : $this->forCampaign((string) $id, $now);
    }

    /** The campaign that owns an ad set or an ad of a proposal, so a change below the campaign is judged on the campaign too. */
    public function campaignIdOf(string $projectId, string $accountId, string $targetType, string $externalId): ?string
    {
        if ($targetType === 'campaign') {
            $id = DB::table('external_campaigns')->where('project_id', $projectId)->where('external_account_id', $accountId)->where('external_id', $externalId)->value('id');
        } elseif ($targetType === 'ad_set') {
            $id = DB::table('external_ad_sets')->where('project_id', $projectId)->where('external_id', $externalId)->value('external_campaign_id');
        } else {
            $id = DB::table('external_ads')->where('project_id', $projectId)->where('external_id', $externalId)->value('external_campaign_id');
        }

        return $id === null ? null : (string) $id;
    }

    /**
     * @param  Collection<int, stdClass>  $sets
     * @param  Collection<int, stdClass>  $ads
     * @param  array<string, mixed>  $setSpend
     * @return array<string, mixed>
     */
    private function one(object $c, $sets, $ads, float $spent, ?string $firstDay, array $setSpend, Carbon $now): array
    {
        $tz = $this->zone((string) ($c->account_timezone ?? ''));
        $raw = $this->raw($c->raw);
        $currency = strtoupper((string) ($c->currency ?: $c->account_currency ?: ''));
        $blockers = [];
        $warnings = [];

        $statusActive = strtolower((string) $c->status) === 'active';

        // Only a state that plainly says the account is off; the platforms' own spellings vary, so an unknown one is not a blocker.
        if ($c->account_status !== null && in_array(strtolower((string) $c->account_status), ['disabled', 'closed', 'suspended', 'inactive', 'account_disabled', 'unsettled'], true)) {
            $blockers[] = $this->item('account_inactive', 'account', null, ['status' => (string) $c->account_status]);
        }

        // The platform's own verdict on delivery (Meta `effective_status`), when it names a reason the status alone hides.
        $effective = strtolower((string) ($raw['effective_status'] ?? ''));
        if ($statusActive && in_array($effective, self::PLATFORM_BLOCKING, true)) {
            $blockers[] = $this->item('platform_'.$effective, 'campaign', (string) $c->name, ['effective_status' => $effective]);
        }

        $schedule = $this->schedule($c->starts_at, $c->ends_at, $tz, $now);
        if ($schedule['state'] === 'ended') {
            $blockers[] = $this->item('schedule_ended', 'campaign', (string) $c->name, ['ends_at' => $schedule['ends_at'], 'ends_at_local' => $schedule['ends_at_local']]);
        } elseif ($schedule['state'] === 'not_started') {
            $blockers[] = $this->item('not_started', 'campaign', (string) $c->name, ['starts_at' => $schedule['starts_at'], 'starts_at_local' => $schedule['starts_at_local']]);
        } elseif ($schedule['ends_today']) {
            $warnings[] = $this->item('schedule_ends_today', 'campaign', (string) $c->name, ['ends_at_local' => $schedule['ends_at_local']]);
        }

        // Lifetime budget — the platform's own «what is left» wins over our arithmetic.
        $lifetime = $this->lifetime($c->lifetime_budget, $raw['budget_remaining'] ?? null, $spent);
        if ($lifetime !== null && $lifetime['remaining'] <= 0.0) {
            $blockers[] = $this->item('lifetime_budget_exhausted', 'campaign', (string) $c->name, $lifetime);
        }

        // Spending limit (Meta `spend_cap`): a cap of its own on the campaign, kept beside its budgets.
        $limit = null;
        if (isset($raw['spend_cap']) && is_numeric($raw['spend_cap']) && (float) $raw['spend_cap'] > 0) {
            $amount = round((float) $raw['spend_cap'] / 100, 2);
            $limit = ['amount' => $amount, 'spent' => round($spent, 2), 'remaining' => round(max(0.0, $amount - $spent), 2), 'source' => 'computed'];
            if ($limit['remaining'] <= 0.0) {
                $blockers[] = $this->item('spend_limit_exhausted', 'campaign', (string) $c->name, $limit);
            }
        }

        // Ad sets and ads.
        $deliverableSets = 0;
        $activeSets = 0;
        $setBlockers = [];
        foreach ($sets as $s) {
            if (in_array(strtolower((string) $s->status), self::INACTIVE_STATUSES, true)) {
                continue;
            }
            $activeSets++;
            $own = [];
            $sSchedule = $this->schedule($s->starts_at, $s->ends_at, $tz, $now);
            if ($sSchedule['state'] === 'ended') {
                $own[] = $this->item('schedule_ended', 'ad_set', (string) $s->name, ['ends_at' => $sSchedule['ends_at'], 'ends_at_local' => $sSchedule['ends_at_local']]);
            } elseif ($sSchedule['state'] === 'not_started') {
                $own[] = $this->item('not_started', 'ad_set', (string) $s->name, ['starts_at' => $sSchedule['starts_at'], 'starts_at_local' => $sSchedule['starts_at_local']]);
            }
            $sLife = $this->lifetime($s->lifetime_budget, null, (float) ($setSpend[$s->id] ?? 0));
            if ($sLife !== null && $sLife['remaining'] <= 0.0) {
                $own[] = $this->item('lifetime_budget_exhausted', 'ad_set', (string) $s->name, $sLife);
            }
            if ($own === []) {
                $deliverableSets++;
            }
            $setBlockers = [...$setBlockers, ...$own];
        }
        $hasSets = $sets->isNotEmpty();
        if ($hasSets && $activeSets === 0) {
            $blockers[] = $this->item('no_active_ad_set', 'campaign', (string) $c->name, []);
        } elseif ($hasSets && $deliverableSets === 0) {
            $blockers[] = $this->item('no_deliverable_ad_set', 'campaign', (string) $c->name, ['reasons' => array_values(array_unique(array_column($setBlockers, 'code')))]);
        } else {
            // A partly blocked campaign still delivers through its other ad sets; the blocked ones are named, not hidden.
            $warnings = [...$warnings, ...$setBlockers];
        }

        // Ads: at least one active, non-rejected ad inside a deliverable ad set.
        if ($hasSets && $deliverableSets > 0 && $ads->isNotEmpty()) {
            $live = $ads->filter(static fn ($a): bool => ! in_array(strtolower((string) $a->status), self::INACTIVE_STATUSES, true) && strtolower((string) ($a->review_status ?? '')) !== 'rejected')->count();
            if ($live === 0) {
                $blockers[] = $this->item('no_active_ad', 'campaign', (string) $c->name, ['ads' => $ads->count()]);
            }
        }

        // Budgets that cannot all be true together are stated, not guessed at: a daily amount larger than what the lifetime has left.
        $daily = $c->daily_budget === null ? null : (float) $c->daily_budget;
        if ($daily !== null && $daily > 0 && $lifetime !== null && $lifetime['remaining'] > 0 && $daily > $lifetime['remaining']) {
            $warnings[] = $this->item('daily_exceeds_lifetime_remaining', 'campaign', (string) $c->name, ['daily_budget' => $daily, 'lifetime_remaining' => $lifetime['remaining']]);
        }
        if ($daily === null && $sets->isNotEmpty() && $sets->every(static fn ($s): bool => $s->daily_budget === null && $s->lifetime_budget === null) && $c->lifetime_budget === null) {
            $warnings[] = $this->item('no_budget_read', 'campaign', (string) $c->name, []);
        }

        // How stale the evidence is, and whether stored spend starts later than the campaign did.
        $synced = $c->last_synced_at === null ? null : Carbon::parse((string) $c->last_synced_at);
        $stale = $synced === null || $synced->lt($now->copy()->subHours(self::STALE_HOURS));
        if ($stale && $synced !== null) {
            $warnings[] = $this->item('stale_state', 'campaign', (string) $c->name, ['last_synced_at' => $synced->toIso8601String()]);
        }
        $began = $c->starts_at !== null ? Carbon::parse((string) $c->starts_at) : ($c->platform_created_at !== null ? Carbon::parse((string) $c->platform_created_at) : null);
        if ($firstDay !== null && $began !== null && ($lifetime !== null || $limit !== null) && Carbon::parse($firstDay)->gt($began->copy()->addDay()->startOfDay())) {
            $warnings[] = $this->item('spend_history_partial', 'campaign', (string) $c->name, ['first_stored_day' => $firstDay, 'campaign_began' => $began->toDateString()]);
        }

        $remaining = array_filter([
            'lifetime' => $lifetime['remaining'] ?? null,
            'spend_limit' => $limit['remaining'] ?? null,
        ], static fn ($v): bool => $v !== null);
        $tightest = $remaining === [] ? null : array_keys($remaining, min($remaining), true)[0];

        $deliverable = match (true) {
            $synced === null => 'unknown',
            ! $statusActive || $blockers !== [] => 'no',
            default => 'yes',
        };

        return [
            'campaign_id' => (string) $c->id,
            'external_id' => (string) $c->external_id,
            'provider' => (string) $c->provider,
            'name' => (string) $c->name,
            'status' => strtolower((string) $c->status),
            'status_active' => $statusActive,
            'deliverable' => $deliverable,
            'blockers' => $blockers,
            'warnings' => $warnings,
            'limits' => [
                'daily_budget' => $daily,
                'lifetime_budget' => $lifetime,
                'spend_limit' => $limit,
                'schedule' => $schedule,
                'currency' => $currency === '' ? null : $currency,
            ],
            'room' => ['remaining' => $remaining === [] ? null : round(min($remaining), 2), 'by' => $tightest],
            'evidence' => ['source' => 'synced_mirror', 'last_synced_at' => $synced?->toIso8601String(), 'stale' => $stale, 'timezone' => $tz],
        ];
    }

    /**
     * @return array{state: string, starts_at: string|null, ends_at: string|null, starts_at_local: string|null, ends_at_local: string|null, ends_today: bool, timezone: string}
     */
    private function schedule(mixed $starts, mixed $ends, string $tz, Carbon $now): array
    {
        $s = $this->moment($starts);
        $e = $this->moment($ends);
        $state = match (true) {
            $e !== null && $e->lte($now) => 'ended',
            $s !== null && $s->gt($now) => 'not_started',
            $s === null && $e === null => 'none',
            default => 'running',
        };

        return [
            'state' => $state,
            'starts_at' => $s?->toIso8601String(),
            'ends_at' => $e?->toIso8601String(),
            'starts_at_local' => $s?->copy()->setTimezone($tz)->format('Y-m-d H:i'),
            'ends_at_local' => $e?->copy()->setTimezone($tz)->format('Y-m-d H:i'),
            'ends_today' => $e !== null && $state === 'running' && $e->copy()->setTimezone($tz)->isSameDay($now->copy()->setTimezone($tz)),
            'timezone' => $tz,
        ];
    }

    /** @return array{amount: float, spent: float, remaining: float, source: string}|null */
    private function lifetime(mixed $amount, mixed $platformRemaining, float $spent): ?array
    {
        if (! is_numeric($amount) || (float) $amount <= 0) {
            return null;
        }
        $amount = round((float) $amount, 2);
        if (is_numeric($platformRemaining)) {
            // The platform's own figure, in minor units on Meta; it is the truth when it is there.
            $left = round(max(0.0, (float) $platformRemaining / 100), 2);

            return ['amount' => $amount, 'spent' => round(max(0.0, $amount - $left), 2), 'remaining' => $left, 'source' => 'platform'];
        }

        return ['amount' => $amount, 'spent' => round($spent, 2), 'remaining' => round(max(0.0, $amount - $spent), 2), 'source' => 'computed'];
    }

    /**
     * Spend to date per campaign (one figure per day across attribution windows, estimated rows left out) and the first day stored.
     *
     * @param  list<string>  $ids
     * @return array{0: array<string, float>, 1: array<string, string>}
     */
    private function campaignSpend(array $ids): array
    {
        $perDay = BoundAccountVisibility::apply(DB::table('daily_metrics as dm'), 'dm')->whereIn('dm.external_campaign_id', $ids)->where('dm.metric_key', 'spend')
            ->whereNotIn('dm.source_type', ['estimated', 'modeled'])
            ->selectRaw('dm.external_campaign_id AS id, dm.metric_date, MAX(COALESCE(dm.original_amount, dm.value)) AS a')
            ->groupBy('dm.external_campaign_id', 'dm.metric_date');
        $rows = DB::query()->fromSub($perDay, 't')->selectRaw('t.id, SUM(t.a) AS s, MIN(t.metric_date) AS first_day')->groupBy('t.id')->get();

        $spend = [];
        $first = [];
        foreach ($rows as $r) {
            $spend[(string) $r->id] = (float) $r->s;
            $first[(string) $r->id] = Carbon::parse((string) $r->first_day)->toDateString();
        }

        return [$spend, $first];
    }

    /** @return array{code: string, level: string, entity: string|null, detail: array<string, mixed>} */
    private function item(string $code, string $level, ?string $entity, array $detail): array
    {
        return ['code' => $code, 'level' => $level, 'entity' => $entity, 'detail' => $detail];
    }

    private function moment(mixed $value): ?Carbon
    {
        if ($value === null || $value === '') {
            return null;
        }
        try {
            $at = Carbon::parse((string) $value);
        } catch (Throwable) {
            return null;
        }

        // Some platforms send the epoch (or nothing meaningful) for «no end date».
        return $at->year < 2000 ? null : $at;
    }

    private function zone(string $zone): string
    {
        try {
            return $zone === '' ? 'Asia/Riyadh' : (new DateTimeZone($zone))->getName();
        } catch (Throwable) {
            return 'Asia/Riyadh';
        }
    }

    /** @return array<string, mixed> */
    private function raw(mixed $raw): array
    {
        if (is_string($raw)) {
            $raw = json_decode($raw, true);
        }

        return is_array($raw) ? $raw : [];
    }

    /** The reason for each code, in the product's voice — what the screen, the assistant and the mail say. */
    public static function label(string $code): string
    {
        return match ($code) {
            'account_inactive' => 'حساب الإعلانات غير نشط على المنصة',
            'schedule_ended' => 'انتهى تاريخ النهاية المجدول',
            'not_started' => 'لم يبدأ العرض بعد: تاريخ البداية في المستقبل',
            'lifetime_budget_exhausted' => 'نفدت الميزانية الإجمالية',
            'spend_limit_exhausted' => 'نفد حد الإنفاق للحملة',
            'no_active_ad_set' => 'لا توجد مجموعة نشطة داخل الحملة',
            'no_deliverable_ad_set' => 'كل المجموعات النشطة متوقفة بسبب تاريخ منتهٍ أو ميزانية نافدة',
            'no_active_ad' => 'لا يوجد إعلان نشط ومقبول داخل المجموعات الصالحة للعرض',
            'daily_exceeds_lifetime_remaining' => 'الميزانية اليومية أكبر من المتبقي من الميزانية الإجمالية',
            'schedule_ends_today' => 'ينتهي العرض اليوم',
            'stale_state' => 'آخر قراءة من المنصة قديمة',
            'spend_history_partial' => 'سجل الإنفاق المحفوظ يبدأ بعد بداية الحملة، فالمتبقي قد يكون أقل مما يظهر',
            'no_budget_read' => 'لم تُقرأ ميزانية على الحملة ولا على مجموعاتها',
            'campaign_not_active' => 'الحملة غير نشطة',
            default => str_starts_with($code, 'platform_') ? 'المنصة لا تعرض الحملة: '.str_replace('_', ' ', substr($code, 9)) : $code,
        };
    }

    /**
     * The blockers a change of budget or of status cannot lift by itself — a date that has passed, a cap that is used up, an account
     * that is off. Used by the gateway: asking for more money or a resume into one of these would be «done» and still not deliver.
     *
     * @param  array<string, mixed>  $answer
     * @return list<string>
     */
    public static function hardBlockers(array $answer): array
    {
        $hard = ['schedule_ended', 'lifetime_budget_exhausted', 'spend_limit_exhausted', 'account_inactive', 'no_deliverable_ad_set'];

        return array_values(array_unique(array_filter(
            array_map(static fn (array $b): string => (string) $b['code'], (array) ($answer['blockers'] ?? [])),
            static fn (string $code): bool => in_array($code, $hard, true) || str_starts_with($code, 'platform_'),
        )));
    }
}
