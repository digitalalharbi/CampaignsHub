<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Management\Write;

use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Support\PlatformHttp;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;

/**
 * TikTok Marketing API — status changes are their own endpoints taking id LISTS; edits are
 * `…/update/` calls naming the advertiser. Failure arrives as HTTP 200 with a non-zero `code`, which
 * `PlatformHttp::succeeded` already reads.
 *
 * Provider semantics: removal is `operation_status: DELETE`; there is no archive and no copy
 * endpoint; a campaign has no schedule of its own (ad groups do); bids live on the ad group; an
 * ad cannot be renamed without re-sending its whole creative set, which is not done from here.
 * A budget keeps the entity's own budget MODE — TikTok changes the amount, not daily-versus-total.
 *
 * Targeting names places by TikTok LOCATION ids, not ISO codes, so a country list is turned into ids
 * by asking TikTok itself (`tool/region/` at country level, for the campaign's objective and the ad
 * group's placements). A code TikTok does not list is refused by name — never dropped, never guessed.
 * Age is targeted in TikTok's fixed bands; a range is honoured by the bands that lie inside it.
 *
 * An ad group is created here for the two goals whose billing TikTok fixes without a pixel or an
 * app: CLICK (billed per click) and REACH (billed per thousand). It is created switched off.
 *
 * An ad is created from a video TikTok already holds for this advertiser — the project's TikTok
 * creatives ARE those video ids — and published under the identity that already published that
 * video: the source ad is read from TikTok at write time for its identity and its cover, never
 * guessed and never stored. The new ad carries its own text, call to action and landing page, and
 * starts switched off.
 */
final class TikTokWriteAdapter extends AbstractWriteAdapter implements ReadsBackState
{
    protected const SUPPORT = [
        'campaign' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'budget' => true, 'delete' => true,
            'create_ad_set' => true,
            'schedule' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'bid_strategy' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'archive' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
        'ad_set' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'budget' => true, 'schedule' => true, 'bid_strategy' => true, 'delete' => true,
            'targeting' => true, 'placements' => true, 'create_ad' => true,
            'archive' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
        'ad' => [
            'pause' => true, 'resume' => true, 'delete' => true,
            'budget' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'schedule' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'bid_strategy' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'archive' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
    ];

    /** level → [status endpoint, id-list key, update endpoint, id key, name key] */
    private const SHAPE = [
        'campaign' => ['campaign/status/update/', 'campaign_ids', 'campaign/update/', 'campaign_id', 'campaign_name'],
        'ad_set' => ['adgroup/status/update/', 'adgroup_ids', 'adgroup/update/', 'adgroup_id', 'adgroup_name'],
        'ad' => ['ad/status/update/', 'ad_ids', 'ad/update/', 'ad_id', 'ad_name'],
    ];

    public function provider(): string
    {
        return 'tiktok';
    }

    /** level → [read endpoint, filter key] — the same `…/get/` calls the structure sync uses. */
    private const READ = [
        'campaign' => ['campaign/get/', 'campaign_ids'],
        'ad_set' => ['adgroup/get/', 'adgroup_ids'],
        'ad' => ['ad/get/', 'ad_ids'],
    ];

    public function readBack(ApiAdvertisingConnector $connector, WriteTarget $target): ?array
    {
        [$path, $filter] = self::READ[$target->level->value];
        $response = $this->send($connector, 'GET', $path, [
            'advertiser_id' => $target->accountExternalId,
            'filtering' => json_encode([$filter => [$target->externalId]], JSON_THROW_ON_ERROR),
        ]);
        if (! PlatformHttp::succeeded($response)) {
            return null;
        }
        $entity = ($response->json() ?? [])['data']['list'][0] ?? null;
        $operation = is_array($entity) ? ($entity['operation_status'] ?? null) : null;
        if (! is_string($operation)) {
            return null;
        }
        // TikTok says ENABLE / DISABLE / DELETE for what the advertiser set; the verifier speaks active / paused.
        $status = match (strtoupper($operation)) {
            'ENABLE' => 'active',
            'DISABLE' => 'paused',
            default => strtolower($operation),
        };
        // Only a DAY budget is a daily budget; a total budget is not read as one.
        $daily = ($entity['budget_mode'] ?? null) === 'BUDGET_MODE_DAY' && isset($entity['budget']) && is_numeric($entity['budget'])
            ? round((float) $entity['budget'], 4)
            : null;

        // LIFETIME-CAP-008 — a TOTAL budget is the lifetime cap; a day budget is not read as one.
        $lifetime = ($entity['budget_mode'] ?? null) === 'BUDGET_MODE_TOTAL' && isset($entity['budget']) && is_numeric($entity['budget'])
            ? round((float) $entity['budget'], 4)
            : null;

        // TikTok names the entity by level (`campaign_name`, `adgroup_name`, `ad_name`); a name it does not return is left absent.
        $name = $entity[['campaign' => 'campaign_name', 'ad_set' => 'adgroup_name', 'ad' => 'ad_name'][$target->level->value] ?? ''] ?? null;

        return array_filter([
            'status' => $status,
            'daily_budget' => $daily,
            'lifetime_budget' => $lifetime,
            'name' => is_string($name) ? $name : null,
        ], static fn ($v, $k) => $k === 'status' || $k === 'daily_budget' || $v !== null, ARRAY_FILTER_USE_BOTH);
    }

    public function bidStrategies(WriteLevel $level): array
    {
        return $level === WriteLevel::AdSet ? ['BID_TYPE_NO_BID', 'BID_TYPE_CUSTOM'] : [];
    }

    public function budgetKinds(WriteLevel $level): array
    {
        return $level === WriteLevel::Ad ? [] : ['daily', 'lifetime'];
    }

    public function objectives(): array
    {
        return ['REACH', 'TRAFFIC', 'VIDEO_VIEWS', 'ENGAGEMENT', 'LEAD_GENERATION', 'APP_PROMOTION', 'WEB_CONVERSIONS', 'PRODUCT_SALES'];
    }

    public function createRefusal(): ?string
    {
        return null;
    }

    /** Goal → what TikTok bills for it. Only goals whose billing needs no pixel or app are offered. */
    private const GOAL_BILLING = ['CLICK' => 'CPC', 'REACH' => 'CPM'];

    /** placement family (as offered) → TikTok token */
    private const PLACEMENTS = ['tiktok' => 'PLACEMENT_TIKTOK', 'pangle' => 'PLACEMENT_PANGLE', 'global_app_bundle' => 'PLACEMENT_GLOBAL_APP_BUNDLE'];

    /** TikTok's age bands as [token, from, to]. */
    private const AGE_BANDS = [
        ['AGE_13_17', 13, 17], ['AGE_18_24', 18, 24], ['AGE_25_34', 25, 34],
        ['AGE_35_44', 35, 44], ['AGE_45_54', 45, 54], ['AGE_55_100', 55, 100],
    ];

    public function optimizationGoals(): array
    {
        return array_keys(self::GOAL_BILLING);
    }

    public function placementFamilies(): array
    {
        return array_keys(self::PLACEMENTS);
    }

    public function perform(ApiAdvertisingConnector $connector, WriteTarget $target, WriteAction $action, array $input): WriteOutcome
    {
        [$statusPath, $idsKey, $updatePath, $idKey, $nameKey] = self::SHAPE[$target->level->value];
        $advertiser = $target->accountExternalId;

        $status = match ($action) {
            WriteAction::Pause => 'DISABLE',
            WriteAction::Resume => 'ENABLE',
            WriteAction::Delete => 'DELETE',
            default => null,
        };
        if ($status !== null) {
            return $this->verdict($this->send($connector, 'POST', $statusPath, [
                'advertiser_id' => $advertiser, $idsKey => [$target->externalId], 'operation_status' => $status,
            ]), $this->statusMirror($action));
        }

        if ($action === WriteAction::CreateAdSet) {
            return $this->createAdGroup($connector, $target, $input);
        }

        if ($action === WriteAction::Targeting) {
            return $this->targeting($connector, $target, $input);
        }

        if ($action === WriteAction::CreateAd) {
            return $this->createAd($connector, $target, $input);
        }

        if ($action === WriteAction::Placements) {
            $automatic = ($input['mode'] ?? 'automatic') === 'automatic';
            $families = $automatic ? [] : array_values((array) $input['platforms']);

            return $this->verdict($this->send($connector, 'POST', 'adgroup/update/', array_filter([
                'advertiser_id' => $advertiser,
                'adgroup_id' => $target->externalId,
                'placement_type' => $automatic ? 'PLACEMENT_TYPE_AUTOMATIC' : 'PLACEMENT_TYPE_NORMAL',
                'placements' => $automatic ? null : array_map(static fn (string $f): string => self::PLACEMENTS[$f], $families),
            ], static fn ($v) => $v !== null)), ['targeting' => ['placement_config' => $automatic ? 'automatic' : 'custom', 'placements' => $families]]);
        }

        if ($action === WriteAction::Budget && $target->level === WriteLevel::AdSet) {
            $amount = (float) ($input['daily_budget'] ?? $input['lifetime_budget']);

            return $this->verdict($this->send($connector, 'POST', 'adgroup/budget/update/', [
                'advertiser_id' => $advertiser, 'budget' => [['adgroup_id' => $target->externalId, 'budget' => $amount]],
            ]), $this->budgetMirror($input));
        }

        [$fields, $mirror] = match ($action) {
            WriteAction::Rename => [[$nameKey => (string) $input['name']], ['name' => (string) $input['name']]],
            WriteAction::Budget => [['budget' => (float) ($input['daily_budget'] ?? $input['lifetime_budget'])], $this->budgetMirror($input)],
            WriteAction::Schedule => [$this->schedule($input), array_filter([
                'starts_at' => $input['starts_at'] ?? null,
                'ends_at' => $input['ends_at'] ?? null,
            ], static fn ($v) => $v !== null)],
            WriteAction::BidStrategy => [array_filter([
                'bid_type' => (string) $input['strategy'],
                'bid_price' => isset($input['bid_amount']) ? (float) $input['bid_amount'] : null,
            ], static fn ($v) => $v !== null), ['bid_strategy' => (string) $input['strategy']]],
            default => [[], []],
        };

        return $this->verdict($this->send($connector, 'POST', $updatePath, ['advertiser_id' => $advertiser, $idKey => $target->externalId] + $fields), $mirror);
    }

    public function create(ApiAdvertisingConnector $connector, CreateCampaignCommand $command): WriteOutcome
    {
        $response = $this->send($connector, 'POST', 'campaign/create/', array_filter([
            'advertiser_id' => $command->accountExternalId,
            'campaign_name' => $command->name,
            'objective_type' => $command->objective,
            'budget_mode' => $command->dailyBudget !== null ? 'BUDGET_MODE_DAY' : 'BUDGET_MODE_INFINITE',
            'budget' => $command->dailyBudget,
            'operation_status' => 'DISABLE',
        ], static fn ($v) => $v !== null), idempotent: false);
        $id = ($response->json() ?? [])['data']['campaign_id'] ?? null;

        return $this->verdict($response, [], is_scalar($id) ? (string) $id : null);
    }

    /** @param  array<string, mixed>  $input */
    private function createAdGroup(ApiAdvertisingConnector $connector, WriteTarget $target, array $input): WriteOutcome
    {
        $goal = (string) $input['optimization_goal'];
        $placements = ['PLACEMENT_TIKTOK'];
        [$ids, $refusal] = $this->locationIds($connector, $target->accountExternalId, $target->externalId, $placements, (array) $input['countries']);
        if ($refusal !== null) {
            return $refusal;
        }

        [$bands, $ageRefusal] = $this->ageBands($input);
        if ($ageRefusal !== null) {
            return $ageRefusal;
        }

        $response = $this->send($connector, 'POST', 'adgroup/create/', array_filter([
            'advertiser_id' => $target->accountExternalId,
            'campaign_id' => $target->externalId,
            'adgroup_name' => (string) $input['name'],
            'placement_type' => 'PLACEMENT_TYPE_AUTOMATIC',
            'location_ids' => $ids,
            'budget_mode' => isset($input['daily_budget']) ? 'BUDGET_MODE_DAY' : null,
            'budget' => isset($input['daily_budget']) ? (float) $input['daily_budget'] : null,
            ...$this->schedule(['starts_at' => (string) ($input['starts_at'] ?? Carbon::now()->toIso8601String()), 'ends_at' => $input['ends_at'] ?? null]),
            // LAUNCH-STEPS-001 — the audience chosen in the launcher; TikTok's own defaults when none was.
            'age_groups' => $bands === null ? null : array_map(static fn (array $b): string => $b[0], $bands),
            'gender' => match ($input['genders'] ?? null) {
                'male' => 'GENDER_MALE',
                'female' => 'GENDER_FEMALE',
                default => null,
            },
            'optimization_goal' => $goal,
            'billing_event' => self::GOAL_BILLING[$goal],
            'bid_type' => 'BID_TYPE_NO_BID',
            'pacing' => 'PACING_MODE_SMOOTH',
            'operation_status' => 'DISABLE',
        ], static fn ($v) => $v !== null), idempotent: false);
        $id = ($response->json() ?? [])['data']['adgroup_id'] ?? null;

        return $this->verdict($response, [], is_scalar($id) ? (string) $id : null);
    }

    /** @param  array<string, mixed>  $input */
    private function createAd(ApiAdvertisingConnector $connector, WriteTarget $target, array $input): WriteOutcome
    {
        // LAUNCH-IDENTITY-001 — a Spark ad: the chosen profile's own post, published under that profile; TikTok shows the post's caption.
        if (isset($input['tiktok_item_id'])) {
            $response = $this->send($connector, 'POST', 'ad/create/', [
                'advertiser_id' => $target->accountExternalId,
                'adgroup_id' => $target->externalId,
                'creatives' => [array_filter([
                    'ad_name' => (string) $input['name'],
                    'identity_type' => (string) $input['identity_type'],
                    'identity_id' => (string) $input['identity_id'],
                    'identity_authorized_bc_id' => isset($input['identity_authorized_bc_id']) ? (string) $input['identity_authorized_bc_id'] : null,
                    'ad_format' => 'SINGLE_VIDEO',
                    'tiktok_item_id' => (string) $input['tiktok_item_id'],
                    'call_to_action' => (string) $input['call_to_action'],
                    'landing_page_url' => (string) $input['url'],
                    'operation_status' => 'DISABLE',
                ], static fn ($v) => $v !== null)],
            ], idempotent: false);
            $data = (array) (($response->json() ?? [])['data'] ?? []);
            $id = $data['ad_ids'][0] ?? $data['creatives'][0]['ad_id'] ?? $data['ad_id'] ?? null;

            return $this->verdict($response, [], is_scalar($id) ? (string) $id : null);
        }

        // LAUNCH-UPLOAD-001 — a video dropped into the launcher: uploaded to the advertiser's library, its cover with it, then the ad.
        if (isset($input['upload']) && is_array($input['upload'])) {
            return $this->createFromUpload($connector, $target, $input, $input['upload']);
        }

        $source = (string) ($input['source_ad_external_id'] ?? '');
        $read = $this->send($connector, 'GET', 'ad/get/', [
            'advertiser_id' => $target->accountExternalId,
            'filtering' => json_encode(['ad_ids' => [$source]], JSON_THROW_ON_ERROR),
        ]);
        if (! PlatformHttp::succeeded($read)) {
            return $this->verdict($read);
        }
        $ad = (array) ((($read->json() ?? [])['data']['list'][0]) ?? []);
        $identity = (string) ($ad['identity_id'] ?? '');
        $identityType = (string) ($ad['identity_type'] ?? '');
        if ($identity === '' || $identityType === '') {
            return WriteOutcome::refused('TikTok returned no identity for the ad that ran this video, so the new ad has no one to publish it.');
        }
        $video = (string) $input['creative_external_id'];
        $isVideo = ($ad['video_id'] ?? null) !== null && (string) $ad['video_id'] === $video;

        $response = $this->send($connector, 'POST', 'ad/create/', [
            'advertiser_id' => $target->accountExternalId,
            'adgroup_id' => $target->externalId,
            'creatives' => [array_filter([
                'ad_name' => (string) $input['name'],
                'identity_type' => $identityType,
                'identity_id' => $identity,
                'ad_format' => $isVideo ? 'SINGLE_VIDEO' : 'SINGLE_IMAGE',
                'video_id' => $isVideo ? $video : null,
                // A video's cover is the source ad's own; an image ad is the image itself.
                'image_ids' => $isVideo ? (array_values(array_filter((array) ($ad['image_ids'] ?? []), 'is_string')) ?: null) : [$video],
                'ad_text' => (string) $input['ad_text'],
                'call_to_action' => (string) $input['call_to_action'],
                'landing_page_url' => (string) $input['url'],
                'operation_status' => 'DISABLE',
            ], static fn ($v) => $v !== null)],
        ], idempotent: false);
        $data = (array) (($response->json() ?? [])['data'] ?? []);
        $id = $data['ad_ids'][0] ?? $data['creatives'][0]['ad_id'] ?? $data['ad_id'] ?? null;

        return $this->verdict($response, [], is_scalar($id) ? (string) $id : null);
    }

    /**
     * @param  array<string, mixed>  $input
     * @param  array<string, mixed>  $upload
     */
    private function createFromUpload(ApiAdvertisingConnector $connector, WriteTarget $target, array $input, array $upload): WriteOutcome
    {
        $video = $this->sendFile($connector, 'file/video/ad/upload/', [
            'advertiser_id' => $target->accountExternalId, 'upload_type' => 'UPLOAD_BY_FILE',
            'video_signature' => (string) $upload['md5'], 'file_name' => (string) $upload['name'],
        ], 'video_file', (string) $upload['path'], (string) $upload['name']);
        if (! PlatformHttp::succeeded($video)) {
            return $this->verdict($video);
        }
        $info = (array) ((($video->json() ?? [])['data'] ?? []));
        $info = isset($info[0]) && is_array($info[0]) ? $info[0] : $info;
        $videoId = $info['video_id'] ?? null;
        if (! is_scalar($videoId) || (string) $videoId === '') {
            return WriteOutcome::refused('TikTok accepted the video but returned no video id.');
        }

        // The cover: the frame the launcher took, or the one TikTok drew from the video when none was sent.
        $poster = isset($upload['poster_path']) && is_string($upload['poster_path'])
            ? $this->sendFile($connector, 'file/image/ad/upload/', [
                'advertiser_id' => $target->accountExternalId, 'upload_type' => 'UPLOAD_BY_FILE',
                'image_signature' => md5((string) Storage::disk('local')->get((string) $upload['poster_path'])), 'file_name' => 'cover-'.(string) $upload['name'].'.jpg',
            ], 'image_file', (string) $upload['poster_path'], 'cover.jpg')
            : (is_string($info['video_cover_url'] ?? null) ? $this->send($connector, 'POST', 'file/image/ad/upload/', [
                'advertiser_id' => $target->accountExternalId, 'upload_type' => 'UPLOAD_BY_URL', 'image_url' => (string) $info['video_cover_url'],
            ], idempotent: false) : null);
        $imageId = $poster !== null && PlatformHttp::succeeded($poster) ? ((($poster->json() ?? [])['data']['image_id'] ?? null)) : null;
        if (! is_scalar($imageId) || (string) $imageId === '') {
            return $poster !== null && ! PlatformHttp::succeeded($poster) ? $this->verdict($poster) : WriteOutcome::refused('TikTok needs a cover for the video and none could be uploaded.');
        }

        $response = $this->send($connector, 'POST', 'ad/create/', [
            'advertiser_id' => $target->accountExternalId,
            'adgroup_id' => $target->externalId,
            'creatives' => [array_filter([
                'ad_name' => (string) $input['name'],
                'identity_type' => (string) $input['identity_type'],
                'identity_id' => (string) $input['identity_id'],
                'identity_authorized_bc_id' => isset($input['identity_authorized_bc_id']) ? (string) $input['identity_authorized_bc_id'] : null,
                'ad_format' => 'SINGLE_VIDEO',
                'video_id' => (string) $videoId,
                'image_ids' => [(string) $imageId],
                'ad_text' => (string) $input['ad_text'],
                'call_to_action' => (string) $input['call_to_action'],
                'landing_page_url' => (string) $input['url'],
                'operation_status' => 'DISABLE',
            ], static fn ($v) => $v !== null)],
        ], idempotent: false);
        $data = (array) (($response->json() ?? [])['data'] ?? []);
        $id = $data['ad_ids'][0] ?? $data['creatives'][0]['ad_id'] ?? $data['ad_id'] ?? null;

        return $this->verdict($response, [], is_scalar($id) ? (string) $id : null);
    }

    /** @param  array<string, mixed>  $input */
    private function targeting(ApiAdvertisingConnector $connector, WriteTarget $target, array $input): WriteOutcome
    {
        $read = $this->send($connector, 'GET', 'adgroup/get/', [
            'advertiser_id' => $target->accountExternalId,
            'filtering' => json_encode(['adgroup_ids' => [$target->externalId]], JSON_THROW_ON_ERROR),
        ]);
        if (! PlatformHttp::succeeded($read)) {
            return $this->verdict($read);
        }
        $group = (array) ((($read->json() ?? [])['data']['list'][0]) ?? []);
        if ($group === []) {
            return WriteOutcome::refused('TikTok returned no ad group to update.');
        }
        $placements = array_values(array_filter((array) ($group['placements'] ?? []), 'is_string'));
        $campaignId = (string) ($group['campaign_id'] ?? $target->parentExternalId);

        [$ids, $refusal] = $this->locationIds($connector, $target->accountExternalId, $campaignId, $placements === [] ? ['PLACEMENT_TIKTOK'] : $placements, (array) $input['countries']);
        if ($refusal !== null) {
            return $refusal;
        }

        [$bands, $ageRefusal] = $this->ageBands($input);
        if ($ageRefusal !== null) {
            return $ageRefusal;
        }
        $genders = (string) ($input['genders'] ?? 'all');

        $mirror = $this->targetingMirror($input);
        if ($bands !== null) {
            $last = $bands[count($bands) - 1][2];
            $mirror['age'] = $bands[0][1].'-'.($last >= 100 ? 65 : $last);
        }

        return $this->verdict($this->send($connector, 'POST', 'adgroup/update/', array_filter([
            'advertiser_id' => $target->accountExternalId,
            'adgroup_id' => $target->externalId,
            'location_ids' => $ids,
            'age_groups' => $bands === null ? null : array_map(static fn (array $b): string => $b[0], $bands),
            'gender' => match ($genders) {
                'male' => 'GENDER_MALE',
                'female' => 'GENDER_FEMALE',
                default => 'GENDER_UNLIMITED',
            },
        ], static fn ($v) => $v !== null)), ['targeting' => $mirror]);
    }

    /**
     * ISO country codes → TikTok location ids, as TikTok lists them for this campaign's objective and
     * these placements. Any code TikTok does not list refuses the whole write, naming the code.
     *
     * @param  list<string>  $placements
     * @param  array<int, mixed>  $countries
     * @return array{0: list<string>, 1: ?WriteOutcome}
     */
    private function locationIds(ApiAdvertisingConnector $connector, string $advertiser, string $campaignId, array $placements, array $countries): array
    {
        $campaign = $this->send($connector, 'GET', 'campaign/get/', [
            'advertiser_id' => $advertiser,
            'filtering' => json_encode(['campaign_ids' => [$campaignId]], JSON_THROW_ON_ERROR),
        ]);
        if (! PlatformHttp::succeeded($campaign)) {
            return [[], $this->verdict($campaign)];
        }
        $objective = (($campaign->json() ?? [])['data']['list'][0]['objective_type']) ?? null;
        if (! is_string($objective) || $objective === '') {
            return [[], WriteOutcome::refused('TikTok returned no objective for the campaign, so its locations cannot be looked up.')];
        }

        $regions = $this->send($connector, 'GET', 'tool/region/', [
            'advertiser_id' => $advertiser,
            'placements' => json_encode($placements, JSON_THROW_ON_ERROR),
            'objective_type' => $objective,
            'level_range' => 'TO_COUNTRY',
        ]);
        if (! PlatformHttp::succeeded($regions)) {
            return [[], $this->verdict($regions)];
        }

        $byCode = [];
        foreach ((array) (($regions->json() ?? [])['data']['region_info'] ?? []) as $region) {
            if (is_array($region) && isset($region['region_code'], $region['location_id'])) {
                $byCode[strtoupper((string) $region['region_code'])] ??= (string) $region['location_id'];
            }
        }

        $ids = [];
        $missing = [];
        foreach ($countries as $code) {
            $code = strtoupper((string) $code);
            if (isset($byCode[$code])) {
                $ids[] = $byCode[$code];
            } else {
                $missing[] = $code;
            }
        }
        if ($missing !== []) {
            return [[], WriteOutcome::refused('TikTok does not offer these countries for this campaign: '.implode(', ', $missing).'.')];
        }

        return [$ids, null];
    }

    /** @return array<string, string> */
    /**
     * TikTok targets age in fixed bands; the bands that lie inside the range asked, or a refusal when none does.
     *
     * @param  array<string, mixed>  $input
     * @return array{0: ?list<array{0: string, 1: int, 2: int}>, 1: ?WriteOutcome}
     */
    private function ageBands(array $input): array
    {
        $min = isset($input['age_min']) ? (int) $input['age_min'] : null;
        $max = isset($input['age_max']) ? (int) $input['age_max'] : null;
        if ($min === null && $max === null) {
            return [null, null];
        }
        $bands = array_values(array_filter(self::AGE_BANDS, static fn (array $b): bool => $b[1] >= ($min ?? 13) && ($max === null || $max >= 65 || $b[2] <= $max)));

        return $bands === []
            ? [null, WriteOutcome::refused('TikTok targets age in fixed bands (13-17, 18-24, 25-34, 35-44, 45-54, 55+); no band lies inside the range chosen.')]
            : [$bands, null];
    }

    private function schedule(array $input): array
    {
        $fmt = static fn (string $v): string => Carbon::parse($v)->utc()->format('Y-m-d H:i:s');
        $start = isset($input['starts_at']) ? $fmt((string) $input['starts_at']) : null;
        $end = isset($input['ends_at']) ? $fmt((string) $input['ends_at']) : null;

        return array_filter([
            'schedule_type' => $end !== null ? 'SCHEDULE_START_END' : 'SCHEDULE_FROM_NOW',
            'schedule_start_time' => $start,
            'schedule_end_time' => $end,
        ], static fn ($v) => $v !== null);
    }
}
