<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Launch;

use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * LAUNCH-001 — the per-provider shape of each step's input, built from one plan's spec.
 *
 * The rules are the ones `CampaignWriteController` applies to the same actions (ad-set and ad creation), so a
 * launcher can never send a provider something the control panel would have refused. The lookups are the same
 * too: a creative must belong to an account selected for this project, and a TikTok ad needs a synced ad that
 * already ran its video, because TikTok publishes under an identity this product can only learn that way.
 */
final class LaunchInput
{
    /** META-PAGES-001 — the call-to-action types a Meta link ad accepts (Marketing API `call_to_action.type`). */
    public const META_CALLS = ['LEARN_MORE', 'SHOP_NOW', 'SIGN_UP', 'CONTACT_US', 'ORDER_NOW', 'BOOK_NOW', 'GET_OFFER', 'SUBSCRIBE', 'DOWNLOAD'];

    private const TIKTOK_CALLS = ['LEARN_MORE', 'SHOP_NOW', 'ORDER_NOW', 'SIGN_UP', 'CONTACT_US', 'BOOK_NOW', 'APPLY_NOW', 'VISIT_STORE'];

    /** The whole plan as the builder sends it. */
    public static function spec(array $data): array
    {
        return Validator::make($data, [
            'name' => ['required', 'string', 'min:1', 'max:250'],
            'objective' => ['required', 'string', 'max:64'],
            'objectives' => ['nullable', 'array'],
            'objectives.*' => ['string', 'max:64'],
            'accounts' => ['required', 'array', 'min:1', 'max:10'],
            'accounts.*.external_account_id' => ['required', 'string', 'max:64', 'distinct'],
            'accounts.*.daily_budget' => ['nullable', 'numeric', 'gt:0', 'max:100000000'],
            'ad_set' => ['nullable', 'array'],
            'ad_set.name' => ['required_with:ad_set', 'string', 'min:1', 'max:250'],
            'ad_set.optimization_goal' => ['nullable', 'array'],
            'ad_set.optimization_goal.*' => ['string', 'max:64'],
            'ad_set.daily_budget' => ['nullable', 'numeric', 'gt:0', 'max:100000000'],
            'ad_set.countries' => ['nullable', 'array', 'max:25'],
            'ad_set.countries.*' => ['string', 'regex:/^[A-Z]{2}$/'],
            'ad_set.bid_amount' => ['nullable', 'array'],
            'ad_set.bid_amount.*' => ['numeric', 'gt:0', 'max:10000000'],
            'ad_set.starts_at' => ['nullable', 'date'],
            // LAUNCH-STEPS-001 — the schedule's end and the audience's age and gender, set when the ad group is created.
            'ad_set.ends_at' => ['nullable', 'date', 'after:now'],
            'ad_set.age_min' => ['nullable', 'integer', 'min:13', 'max:65'],
            'ad_set.age_max' => ['nullable', 'integer', 'min:13', 'max:65'],
            'ad_set.genders' => ['nullable', Rule::in(['all', 'male', 'female'])],
            'ad' => ['nullable', 'array'],
            'ad.name' => ['required_with:ad', 'string', 'min:1', 'max:250'],
            'ad.creative_id' => ['nullable', 'array'],
            // LAUNCH-UPLOAD-001 — one file dropped into the launcher, sent to every platform that takes it.
            'ad.upload_id' => ['nullable', 'uuid'],
            'ad.creative_id.*' => ['string', 'max:64'],
            'ad.google.headlines' => ['nullable', 'array', 'max:15'],
            'ad.google.headlines.*' => ['string', 'max:30'],
            'ad.google.descriptions' => ['nullable', 'array', 'max:4'],
            'ad.google.descriptions.*' => ['string', 'max:90'],
            'ad.page_id' => ['nullable', 'array'],
            'ad.page_id.*' => ['nullable', 'string', 'regex:/^[0-9]{1,32}$/'],
            'ad.meta' => ['nullable', 'array'],
            'ad.meta.message' => ['nullable', 'string', 'max:2000'],
            'ad.meta.call_to_action' => ['nullable', Rule::in(self::META_CALLS)],
            'ad.tiktok.ad_text' => ['nullable', 'string', 'max:100'],
            // LAUNCH-IDENTITY-001 — a Spark ad: one post of one TikTok profile, published under that profile.
            'ad.tiktok.item_id' => ['nullable', 'string', 'regex:/^[0-9]{1,32}$/'],
            'ad.tiktok.identity' => ['nullable', 'array'],
            'ad.tiktok.identity.type' => ['required_with:ad.tiktok.identity', Rule::in(['TT_USER', 'BC_AUTH_TT', 'AUTH_CODE'])],
            'ad.tiktok.identity.id' => ['required_with:ad.tiktok.identity', 'string', 'max:64'],
            'ad.tiktok.identity.bc' => ['nullable', 'string', 'max:64'],
            'ad.tiktok.call_to_action' => ['nullable', Rule::in(self::TIKTOK_CALLS)],
            'tracking' => ['nullable', 'array'],
            'tracking.url' => ['nullable', 'url:https', 'max:2048'],
            'tracking.utm_source' => ['nullable', 'string', 'max:100'],
            'tracking.utm_medium' => ['nullable', 'string', 'max:100'],
            'tracking.utm_campaign' => ['nullable', 'string', 'max:100'],
            'launch' => ['sometimes', 'boolean'],
            'business_goal' => ['nullable', Rule::in(JourneyPlanner::GOALS)],
            'budget' => ['nullable', 'array'],
            'budget.mode' => ['nullable', Rule::in(BudgetSplit::MODES)],
            'budget.total' => ['nullable', 'numeric', 'gt:0', 'max:100000000'],
            'budget.currency' => ['nullable', 'string', 'size:3'],
            'budget.shares' => ['nullable', 'array', 'max:10'],
            'budget.shares.*' => ['nullable', 'numeric', 'min:0', 'max:100'],
        ])->validate();
    }

    /** The destination with its UTM parameters, or null when the plan names no destination. */
    public static function destination(array $spec): ?string
    {
        $tracking = (array) ($spec['tracking'] ?? []);
        $url = $tracking['url'] ?? null;
        if (! is_string($url) || $url === '') {
            return null;
        }
        $params = array_filter([
            'utm_source' => $tracking['utm_source'] ?? null,
            'utm_medium' => $tracking['utm_medium'] ?? null,
            'utm_campaign' => $tracking['utm_campaign'] ?? null,
        ], static fn ($v) => is_string($v) && $v !== '');
        if ($params === []) {
            return $url;
        }

        return $url.(str_contains($url, '?') ? '&' : '?').http_build_query($params);
    }

    /**
     * The ad-set input for one provider — the rules `CampaignWriteController::adSet` applies.
     *
     * @param  list<string>  $goals
     *
     * @throws ValidationException
     */
    public static function adSet(array $spec, string $provider, array $goals): array
    {
        $set = (array) ($spec['ad_set'] ?? []);
        $data = [
            'name' => $set['name'] ?? null,
            'optimization_goal' => ((array) ($set['optimization_goal'] ?? []))[$provider] ?? null,
            'daily_budget' => $set['daily_budget'] ?? null,
            'countries' => $provider === 'google' ? null : ($set['countries'] ?? null),
            'bid_amount' => ((array) ($set['bid_amount'] ?? []))[$provider] ?? null,
            'starts_at' => $set['starts_at'] ?? null,
            'ends_at' => $provider === 'google' ? null : ($set['ends_at'] ?? null),
            'age_min' => $provider === 'google' ? null : ($set['age_min'] ?? null),
            'age_max' => $provider === 'google' ? null : ($set['age_max'] ?? null),
            'genders' => $provider === 'google' || ($set['genders'] ?? 'all') === 'all' ? null : $set['genders'],
            'page_id' => $provider === 'meta' ? (((array) (((array) ($spec['ad'] ?? []))['page_id'] ?? []))['meta'] ?? null) : null,
        ];
        $valid = Validator::make($data, [
            'name' => ['required', 'string', 'min:1', 'max:250'],
            'optimization_goal' => $goals === [] ? ['prohibited'] : ['required', 'string', Rule::in($goals)],
            'daily_budget' => ['nullable', 'numeric', 'gt:0', 'max:100000000'],
            'countries' => $provider === 'google' ? ['prohibited'] : ['required', 'array', 'min:1', 'max:25'],
            'countries.*' => ['string', 'regex:/^[A-Z]{2}$/'],
            'bid_amount' => $provider === 'google' ? ['required', 'numeric', 'gt:0', 'max:10000000'] : ['nullable', 'numeric', 'gt:0'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after:now'],
            'age_min' => ['nullable', 'integer', 'min:13', 'max:65'],
            'age_max' => ['nullable', 'integer', 'min:13', 'max:65', 'gte:age_min'],
            'genders' => ['nullable', Rule::in(['male', 'female'])],
            'page_id' => ['nullable', 'string', 'regex:/^[0-9]{1,32}$/'],
        ])->validate();
        if (isset($valid['starts_at'], $valid['ends_at']) && strtotime((string) $valid['ends_at']) <= strtotime((string) $valid['starts_at'])) {
            throw ValidationException::withMessages(['ends_at' => ['The end must come after the start.']]);
        }

        return array_filter($valid, static fn ($v) => $v !== null);
    }

    /**
     * The ad input for one provider — the rules `CampaignWriteController` applies per platform.
     *
     * @throws ValidationException
     */
    public static function ad(array $spec, string $provider, ?string $projectId = null): array
    {
        $ad = (array) ($spec['ad'] ?? []);
        $name = Validator::make(['name' => $ad['name'] ?? null], ['name' => ['required', 'string', 'min:1', 'max:250']])->validate();
        $url = self::destination($spec);

        if ($provider === 'google') {
            $google = (array) ($ad['google'] ?? []);
            $data = Validator::make(['headlines' => $google['headlines'] ?? null, 'descriptions' => $google['descriptions'] ?? null, 'url' => $url], [
                'headlines' => ['required', 'array', 'min:3', 'max:15'],
                'headlines.*' => ['required', 'string', 'distinct', 'max:30'],
                'descriptions' => ['required', 'array', 'min:2', 'max:4'],
                'descriptions.*' => ['required', 'string', 'distinct', 'max:90'],
                'url' => ['required', 'url:https', 'max:2048'],
            ])->validate();

            return $name + ['headlines' => array_values($data['headlines']), 'descriptions' => array_values($data['descriptions']), 'url' => (string) $data['url']];
        }

        $creativeId = ((array) ($ad['creative_id'] ?? []))[$provider] ?? null;

        // LAUNCH-IDENTITY-001 — a TikTok Spark ad runs a post of the chosen profile; it needs no synced creative and no ad text.
        $tiktok = (array) ($ad['tiktok'] ?? []);
        if ($provider === 'tiktok' && is_string($tiktok['item_id'] ?? null) && $tiktok['item_id'] !== '') {
            $identity = (array) ($tiktok['identity'] ?? []);
            $data = Validator::make([
                'item_id' => $tiktok['item_id'],
                'identity_type' => $identity['type'] ?? null,
                'identity_id' => $identity['id'] ?? null,
                'identity_authorized_bc_id' => $identity['bc'] ?? null,
                'call_to_action' => $tiktok['call_to_action'] ?? null,
                'url' => $url,
            ], [
                'item_id' => ['required', 'string', 'regex:/^[0-9]{1,32}$/'],
                'identity_type' => ['required', Rule::in(['TT_USER', 'BC_AUTH_TT', 'AUTH_CODE'])],
                'identity_id' => ['required', 'string', 'max:64'],
                'identity_authorized_bc_id' => [($identity['type'] ?? null) === 'BC_AUTH_TT' ? 'required' : 'nullable', 'string', 'max:64'],
                'call_to_action' => ['required', Rule::in(self::TIKTOK_CALLS)],
                'url' => ['required', 'url:https', 'max:2048'],
            ], [
                'identity_type.required' => 'Choose the TikTok profile this post belongs to.',
                'url.required' => 'A TikTok ad needs the landing page link.',
            ])->validate();

            return $name + array_filter([
                'tiktok_item_id' => (string) $data['item_id'],
                'identity_type' => (string) $data['identity_type'],
                'identity_id' => (string) $data['identity_id'],
                'identity_authorized_bc_id' => isset($data['identity_authorized_bc_id']) ? (string) $data['identity_authorized_bc_id'] : null,
                'call_to_action' => (string) $data['call_to_action'],
                'url' => (string) $data['url'],
            ], static fn ($v) => $v !== null);
        }

        // LAUNCH-UPLOAD-001 — a file dropped into the launcher: TikTok publishes a video under the chosen profile, Meta an image or a
        // video under the chosen Page. Another platform keeps its own content (a creative it ran) until its upload is built.
        $uploadId = is_string($ad['upload_id'] ?? null) && $ad['upload_id'] !== '' ? (string) $ad['upload_id'] : null;
        if ($uploadId !== null && in_array($provider, ['tiktok', 'meta'], true) && ($creativeId === null || $creativeId === '')) {
            $upload = $projectId === null ? null : LaunchUpload::query()->where('project_id', $projectId)->whereKey($uploadId)->where('status', LaunchUpload::READY)->first();
            if ($upload === null) {
                throw ValidationException::withMessages(['upload_id' => ['The uploaded file is not ready in this project — upload it again.']]);
            }
            if ($provider === 'tiktok') {
                if ($upload->kind !== 'video') {
                    throw ValidationException::withMessages(['upload_id' => ['TikTok runs a video here — upload a video for TikTok, or choose one of its posts.']]);
                }
                $identity = (array) ($tiktok['identity'] ?? []);
                $data = Validator::make([
                    'identity_type' => $identity['type'] ?? null, 'identity_id' => $identity['id'] ?? null, 'identity_authorized_bc_id' => $identity['bc'] ?? null,
                    'ad_text' => $tiktok['ad_text'] ?? null, 'call_to_action' => $tiktok['call_to_action'] ?? null, 'url' => $url,
                ], [
                    // A creator's authorised posts (AUTH_CODE) run only as Spark ads; a new video runs under the account's own profile.
                    'identity_type' => ['required', Rule::in(['TT_USER', 'BC_AUTH_TT'])],
                    'identity_id' => ['required', 'string', 'max:64'],
                    'identity_authorized_bc_id' => [($identity['type'] ?? null) === 'BC_AUTH_TT' ? 'required' : 'nullable', 'string', 'max:64'],
                    'ad_text' => ['required', 'string', 'min:1', 'max:100'],
                    'call_to_action' => ['required', Rule::in(self::TIKTOK_CALLS)],
                    'url' => ['required', 'url:https', 'max:2048'],
                ], [
                    'identity_type.required' => 'Choose the TikTok profile the video is published under.',
                    'identity_type.in' => 'A new video runs under the account\'s own TikTok profile, not a creator\'s.',
                    'url.required' => 'A TikTok ad needs the landing page link.',
                ])->validate();

                return $name + array_filter([
                    'upload' => $upload->forAdapter(),
                    'identity_type' => (string) $data['identity_type'],
                    'identity_id' => (string) $data['identity_id'],
                    'identity_authorized_bc_id' => isset($data['identity_authorized_bc_id']) ? (string) $data['identity_authorized_bc_id'] : null,
                    'ad_text' => (string) $data['ad_text'],
                    'call_to_action' => (string) $data['call_to_action'],
                    'url' => (string) $data['url'],
                ], static fn ($v) => $v !== null);
            }

            $meta = (array) ($ad['meta'] ?? []);
            $data = Validator::make([
                'page_id' => ((array) ($ad['page_id'] ?? []))['meta'] ?? null,
                'message' => $meta['message'] ?? null,
                'call_to_action' => $meta['call_to_action'] ?? 'LEARN_MORE',
                'url' => $url,
            ], [
                'page_id' => ['required', 'string', 'regex:/^[0-9]{1,32}$/'],
                'message' => ['required', 'string', 'min:1', 'max:2000'],
                'call_to_action' => ['required', Rule::in(self::META_CALLS)],
                'url' => ['required', 'url:https', 'max:2048'],
            ], [
                'page_id.required' => 'Choose the Facebook Page this ad is published under.',
                'message.required' => 'Write the ad text.',
                'url.required' => 'A Meta ad needs the landing page link (Link & tracking).',
            ])->validate();
            if ($upload->kind === 'video' && $upload->poster_path === null) {
                throw ValidationException::withMessages(['upload_id' => ['Meta needs a cover for a video — upload it again from the launcher so its first frame is taken.']]);
            }

            return $name + ['upload' => $upload->forAdapter(), 'page_id' => (string) $data['page_id'], 'message' => (string) $data['message'], 'call_to_action' => (string) $data['call_to_action'], 'url' => (string) $data['url']];
        }

        // META-PAGES-001 — with no synced creative chosen, a Meta ad is a new link ad published under the chosen Facebook Page.
        if ($provider === 'meta' && ($creativeId === null || $creativeId === '')) {
            $meta = (array) ($ad['meta'] ?? []);
            $data = Validator::make([
                'page_id' => ((array) ($ad['page_id'] ?? []))['meta'] ?? null,
                'message' => $meta['message'] ?? null,
                'call_to_action' => $meta['call_to_action'] ?? 'LEARN_MORE',
                'url' => $url,
            ], [
                'page_id' => ['required', 'string', 'regex:/^[0-9]{1,32}$/'],
                'message' => ['required', 'string', 'min:1', 'max:2000'],
                'call_to_action' => ['required', Rule::in(self::META_CALLS)],
                'url' => ['required', 'url:https', 'max:2048'],
            ], [
                'page_id.required' => 'Choose the Facebook Page this ad is published under.',
                'message.required' => 'Write the ad text.',
                'url.required' => 'A Meta link ad needs the landing page link (Link & tracking).',
            ])->validate();

            return $name + ['page_id' => (string) $data['page_id'], 'message' => (string) $data['message'], 'call_to_action' => (string) $data['call_to_action'], 'url' => (string) $data['url']];
        }

        $creative = Validator::make(['creative_id' => $creativeId], ['creative_id' => ['required', 'string', 'max:64']])->validate();
        $external = BoundAccountVisibility::apply(ExternalCreative::query(), 'external_creatives')
            ->where('provider', $provider)->whereKey($creative['creative_id'])->value('external_creative_id');
        if ($external === null || $external === '') {
            throw ValidationException::withMessages(['creative_id' => ['That creative is not one of this project\'s on this platform.']]);
        }

        if ($provider === 'tiktok') {
            $tiktok = (array) ($ad['tiktok'] ?? []);
            $data = Validator::make(['ad_text' => $tiktok['ad_text'] ?? null, 'call_to_action' => $tiktok['call_to_action'] ?? null, 'url' => $url], [
                'ad_text' => ['required', 'string', 'min:1', 'max:100'],
                'call_to_action' => ['required', Rule::in(self::TIKTOK_CALLS)],
                'url' => ['required', 'url:https', 'max:2048'],
            ])->validate();
            $source = BoundAccountVisibility::applyThroughCampaign(ExternalAd::query(), 'external_ads.external_campaign_id', 'external_ads.project_id')
                ->where('provider', 'tiktok')->where('creative_id', $creative['creative_id'])
                ->orderByDesc('last_synced_at')->value('external_id');
            if ($source === null || $source === '') {
                throw ValidationException::withMessages(['creative_id' => ['TikTok publishes an ad under an identity. No synced TikTok ad has run this video, so its identity is not known here.']]);
            }

            return $name + ['creative_external_id' => (string) $external, 'ad_text' => (string) $data['ad_text'], 'call_to_action' => (string) $data['call_to_action'], 'url' => (string) $data['url'], 'source_ad_external_id' => (string) $source];
        }

        return $name + ['creative_external_id' => (string) $external];
    }
}
