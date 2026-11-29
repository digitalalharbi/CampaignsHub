<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Settings;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Projects\Models\Project;

/**
 * ATTRIBUTION-WINDOW-DEFAULT-001 — one attribution window for the whole product (Owner, 2026-11-29).
 *
 * The default is seven days after a click and one day after a view, counted on the day the ad was SHOWN
 * (impression time), in Riyadh days. It applies to every project without anybody choosing it. A project
 * whose buyers take longer (real estate, high-ticket items) may change the CLICK window only — 1, 7 or
 * 28 days — and the view window stays one day, because a longer view window is where the platforms claim
 * the same order twice.
 *
 * Where each platform stands:
 *  - Snapchat: asked for the window on every stats call (its own default is 28 days by conversion time,
 *    which is what made the product's Snapchat purchases larger than Ads Manager's default view).
 *  - Meta: already asked for 7d_click + 1d_view (META-ATTRIB-001); unchanged.
 *  - TikTok: the reporting API has no window parameter; the account's own attribution setting applies.
 *  - ChatGPT Ads: no window parameter; the platform's own window applies.
 *  - Google Ads: each conversion action carries its own window and bidding depends on it; never changed.
 *
 * The click window lives in the project's `meta.attribution_click_days`. Nothing is stored when the
 * project follows the default, so changing the default later moves every project that never chose.
 */
final class AttributionWindowPolicy
{
    public const DEFAULT_CLICK_DAYS = 7;

    public const VIEW_DAYS = 1;

    public const REPORT_TIME = 'impression';

    /** @var list<int> */
    public const CLICK_CHOICES = [1, 7, 28];

    /** Providers whose window this product actually ASKS for (the rest follow the platform's own setting). */
    public const REQUESTED = ['snapchat', 'meta'];

    public const META_KEY = 'attribution_click_days';

    /** The click window a project measures under: its own choice, or the default. */
    public function clickDaysForProject(?Project $project): int
    {
        $chosen = $project === null ? null : (($project->meta ?? [])[self::META_KEY] ?? null);

        return is_numeric($chosen) && in_array((int) $chosen, self::CLICK_CHOICES, true) ? (int) $chosen : self::DEFAULT_CLICK_DAYS;
    }

    /** True when the project has not chosen and therefore follows the default. */
    public function isDefault(?Project $project): bool
    {
        $chosen = $project === null ? null : (($project->meta ?? [])[self::META_KEY] ?? null);

        return ! (is_numeric($chosen) && in_array((int) $chosen, self::CLICK_CHOICES, true));
    }

    /**
     * The click window an ad account is synced under.
     *
     * An account linked to one project takes that project's window. An account linked to several takes
     * their window only when they all agree; otherwise the default, because one account's figures are
     * stored once and cannot be two windows at the same time.
     */
    public function clickDaysForAccount(string $connectionId, string $externalAccountId): int
    {
        $accountId = ExternalAccount::withoutGlobalScopes()
            ->where('provider_connection_id', $connectionId)
            ->where('external_id', $externalAccountId)
            ->where('account_type', 'ad_account')
            ->value('id');

        if ($accountId === null) {
            return self::DEFAULT_CLICK_DAYS;
        }

        $projectIds = ProjectIntegrationBinding::withoutGlobalScopes()
            ->where('external_account_id', $accountId)
            ->where('is_active', true)
            ->pluck('project_id')
            ->filter()
            ->unique()
            ->values();

        if ($projectIds->isEmpty()) {
            return self::DEFAULT_CLICK_DAYS;
        }

        $windows = Project::withoutGlobalScopes()
            ->whereIn('id', $projectIds->all())
            ->get(['id', 'meta'])
            ->map(fn (Project $p): int => $this->clickDaysForProject($p))
            ->unique()
            ->values();

        return $windows->count() === 1 ? (int) $windows->first() : self::DEFAULT_CLICK_DAYS;
    }

    /**
     * Snapchat's stats parameters for a click window. Snapchat names the click «swipe up»; its
     * documented values are 1_DAY, 7_DAY and 28_DAY, and `action_report_time` is `impression` or
     * `conversion`.
     *
     * @return array{swipe_up_attribution_window: string, view_attribution_window: string, action_report_time: string}
     */
    public function snapchatParams(int $clickDays): array
    {
        return [
            'swipe_up_attribution_window' => $clickDays.'_DAY',
            'view_attribution_window' => self::VIEW_DAYS.'_DAY',
            'action_report_time' => self::REPORT_TIME,
        ];
    }

    /** The window a report states under one platform, in the `{n}d_click_{m}d_view` pattern the page reads. */
    public function label(int $clickDays): string
    {
        return $clickDays.'d_click_'.self::VIEW_DAYS.'d_view';
    }

    /**
     * What each platform in a project is measured under, for a report's footer.
     *
     * @param  list<string>  $providers
     * @return list<array{provider: string, window: string, source: string}>
     */
    public function forReport(?Project $project, array $providers): array
    {
        $click = $this->clickDaysForProject($project);
        $out = [];
        foreach (array_values(array_unique($providers)) as $provider) {
            $out[] = match (true) {
                in_array($provider, self::REQUESTED, true) => ['provider' => $provider, 'window' => $provider === 'meta' ? $this->label(7) : $this->label($click), 'source' => 'requested'],
                in_array($provider, ['google', 'google_ads'], true) => ['provider' => $provider, 'window' => 'conversion_action', 'source' => 'platform'],
                default => ['provider' => $provider, 'window' => 'platform_setting', 'source' => 'platform'],
            };
        }

        return $out;
    }
}
