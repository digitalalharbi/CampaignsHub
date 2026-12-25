<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Management\Write;

use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Support\PlatformHttp;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * Meta Marketing API — every node is addressed by its own id (`POST /{id}`), and a change is a
 * field set on that node.
 *
 * Provider semantics kept as Meta defines them: ARCHIVED keeps the entity readable, DELETED does
 * not, and both are offered; budgets are in the currency's smallest unit; copies are made with
 * `/{id}/copies` and land PAUSED so a duplicate can never start spending by itself. An objective
 * cannot change after creation on Meta, so no such action exists here.
 */
final class MetaWriteAdapter extends AbstractWriteAdapter implements ReadsBackState
{
    protected const SUPPORT = [
        'campaign' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'budget' => true, 'bid_strategy' => true,
            'archive' => true, 'delete' => true, 'duplicate' => true, 'create_ad_set' => true,
        ],
        'ad_set' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'budget' => true, 'schedule' => true,
            'bid_strategy' => true, 'archive' => true, 'delete' => true, 'duplicate' => true,
            'targeting' => true, 'placements' => true, 'create_ad' => true,
        ],
        'ad' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'archive' => true, 'delete' => true, 'duplicate' => true,
            'budget' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'schedule' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'bid_strategy' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'creative' => true,
            // The landing URL lives in the creative, and a Meta creative cannot be edited — bind another one instead.
            'destination' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
    ];

    /** Placement fields Meta keeps inside `targeting`; cleared together so «automatic» really is automatic. */
    private const PLACEMENT_KEYS = ['publisher_platforms', 'facebook_positions', 'instagram_positions', 'audience_network_positions', 'messenger_positions'];

    private const STRATEGIES = ['LOWEST_COST_WITHOUT_CAP', 'LOWEST_COST_WITH_BID_CAP', 'COST_CAP'];

    public function provider(): string
    {
        return 'meta';
    }

    public function bidStrategies(WriteLevel $level): array
    {
        return $level === WriteLevel::Ad ? [] : self::STRATEGIES;
    }

    public function budgetKinds(WriteLevel $level): array
    {
        return $level === WriteLevel::Ad ? [] : ['daily', 'lifetime'];
    }

    public function objectives(): array
    {
        return ['OUTCOME_AWARENESS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_LEADS', 'OUTCOME_APP_PROMOTION', 'OUTCOME_SALES'];
    }

    public function createRefusal(): ?string
    {
        return null;
    }

    public function optimizationGoals(): array
    {
        return ['LINK_CLICKS', 'LANDING_PAGE_VIEWS', 'OFFSITE_CONVERSIONS', 'LEAD_GENERATION', 'REACH', 'IMPRESSIONS', 'THRUPLAY'];
    }

    public function placementFamilies(): array
    {
        return ['facebook', 'instagram', 'audience_network', 'messenger'];
    }

    public function perform(ApiAdvertisingConnector $connector, WriteTarget $target, WriteAction $action, array $input): WriteOutcome
    {
        $node = $target->externalId;

        if ($action === WriteAction::Duplicate) {
            $copy = $this->send($connector, 'POST', "{$node}/copies", array_filter([
                'deep_copy' => $target->level === WriteLevel::Ad ? null : true,
                'status_option' => 'PAUSED',
            ], static fn ($v) => $v !== null), idempotent: false);
            $body = $copy->json() ?? [];
            $id = $body['copied_campaign_id'] ?? $body['copied_adset_id'] ?? $body['copied_ad_id'] ?? null;

            return $this->verdict($copy, [], is_scalar($id) ? (string) $id : null);
        }

        if ($action === WriteAction::CreateAdSet) {
            // META-WRITE-PARAMS-001 / META-PAGES-001 — Meta requires `promoted_object.page_id` for a LEAD_GENERATION ad set.
            $leads = ($input['optimization_goal'] ?? null) === 'LEAD_GENERATION';
            if ($leads && empty($input['page_id'])) {
                return WriteOutcome::refused('Meta needs a Facebook Page (promoted_object.page_id) for a LEAD_GENERATION ad set. Choose the page in the Ad step.');
            }

            $response = $this->send($connector, 'POST', $this->account($target->accountExternalId).'/adsets', array_filter([
                'name' => (string) $input['name'],
                'campaign_id' => $node,
                'status' => 'PAUSED',
                'billing_event' => 'IMPRESSIONS',
                'optimization_goal' => (string) $input['optimization_goal'],
                'daily_budget' => isset($input['daily_budget']) ? $this->minorUnits((float) $input['daily_budget'], $target->currency) : null,
                // META-ADSET-BID-STRATEGY-001 — an ad set that carries its own budget needs its own bid strategy, or Meta
                // assumes a bid cap and refuses (code 100, subcode 2490487). Lowest cost unless a bid amount was given.
                'bid_strategy' => isset($input['daily_budget'])
                    ? (isset($input['bid_amount']) ? 'LOWEST_COST_WITH_BID_CAP' : 'LOWEST_COST_WITHOUT_CAP')
                    : null,
                'bid_amount' => isset($input['daily_budget'], $input['bid_amount']) ? $this->minorUnits((float) $input['bid_amount'], $target->currency) : null,
                'targeting' => array_filter([
                    'geo_locations' => ['countries' => array_values((array) $input['countries'])],
                    // LAUNCH-STEPS-001 — the audience chosen in the launcher; Meta's own defaults when none was.
                    'age_min' => isset($input['age_min']) ? (int) $input['age_min'] : null,
                    'age_max' => isset($input['age_max']) ? (int) $input['age_max'] : null,
                    'genders' => isset($input['genders']) ? [$input['genders'] === 'male' ? 1 : 2] : null,
                ], static fn ($v) => $v !== null),
                'start_time' => isset($input['starts_at']) ? Carbon::parse((string) $input['starts_at'])->toIso8601String() : null,
                'end_time' => isset($input['ends_at']) ? Carbon::parse((string) $input['ends_at'])->toIso8601String() : null,
                'promoted_object' => $leads ? ['page_id' => (string) $input['page_id']] : null,
            ], static fn ($v) => $v !== null), idempotent: false);
            $id = ($response->json() ?? [])['id'] ?? null;

            return $this->verdict($response, [], is_scalar($id) ? (string) $id : null);
        }

        if ($action === WriteAction::CreateAd) {
            $creativeId = isset($input['creative_external_id']) ? (string) $input['creative_external_id'] : null;
            if ($creativeId === null && isset($input['upload']) && is_array($input['upload'])) {
                // LAUNCH-UPLOAD-001 — an image or a video dropped into the launcher, uploaded to the ad account, then its creative.
                $made = $this->creativeFromUpload($connector, $target, $input, $input['upload']);
                if ($made instanceof WriteOutcome) {
                    return $made;
                }
                $creativeId = $made;
            }
            if ($creativeId === null) {
                // META-PAGES-001 — a new link ad: its creative is created first, published under the chosen Facebook Page.
                $made = $this->send($connector, 'POST', $this->account($target->accountExternalId).'/adcreatives', [
                    'name' => (string) $input['name'],
                    'object_story_spec' => [
                        'page_id' => (string) $input['page_id'],
                        'link_data' => [
                            'link' => (string) $input['url'],
                            'message' => (string) $input['message'],
                            'call_to_action' => ['type' => (string) ($input['call_to_action'] ?? 'LEARN_MORE'), 'value' => ['link' => (string) $input['url']]],
                        ],
                    ],
                ], idempotent: false);
                $creativeId = ($made->json() ?? [])['id'] ?? null;
                if (! PlatformHttp::succeeded($made) || ! is_scalar($creativeId)) {
                    return $this->verdict($made);
                }
                $creativeId = (string) $creativeId;
            }

            $response = $this->send($connector, 'POST', $this->account($target->accountExternalId).'/ads', [
                'name' => (string) $input['name'],
                'adset_id' => $node,
                'creative' => ['creative_id' => $creativeId],
                'status' => 'PAUSED',
            ], idempotent: false);
            $id = ($response->json() ?? [])['id'] ?? null;

            return $this->verdict($response, [], is_scalar($id) ? (string) $id : null);
        }

        if ($action === WriteAction::Targeting || $action === WriteAction::Placements) {
            // Meta replaces `targeting` WHOLE, so it is read first: a write of three keys would erase interests and audiences.
            $read = $this->send($connector, 'GET', $node, ['fields' => 'targeting']);
            if (! PlatformHttp::succeeded($read)) {
                return $this->verdict($read);
            }
            $targeting = (array) (($read->json() ?? [])['targeting'] ?? []);

            if ($action === WriteAction::Targeting) {
                $targeting['geo_locations'] = ['countries' => array_values((array) $input['countries'])];
                $targeting['age_min'] = (int) ($input['age_min'] ?? 18);
                $targeting['age_max'] = (int) ($input['age_max'] ?? 65);
                $genders = (string) ($input['genders'] ?? 'all');
                if ($genders === 'all') {
                    unset($targeting['genders']);
                } else {
                    $targeting['genders'] = [$genders === 'male' ? 1 : 2];
                }
                $mirror = ['targeting' => $this->targetingMirror($input)];
            } else {
                foreach (self::PLACEMENT_KEYS as $key) {
                    unset($targeting[$key]);
                }
                $automatic = ($input['mode'] ?? 'automatic') === 'automatic';
                if (! $automatic) {
                    $targeting['publisher_platforms'] = array_values((array) $input['platforms']);
                }
                $mirror = ['targeting' => ['placement_config' => $automatic ? 'automatic' : 'custom', 'placements' => $automatic ? [] : array_values((array) $input['platforms'])]];
            }

            return $this->verdict($this->send($connector, 'POST', $node, ['targeting' => $targeting]), $mirror);
        }

        if ($action === WriteAction::Creative) {
            return $this->verdict($this->send($connector, 'POST', $node, ['creative' => ['creative_id' => (string) $input['creative_external_id']]]), ['creative_external_id' => (string) $input['creative_external_id']]);
        }

        if ($action === WriteAction::Destination) {
            // Never reached through the service, which refuses it first; stated here so the adapter cannot be misused either.
            return WriteOutcome::refused('Meta keeps the landing URL in the creative, which cannot be edited — bind another creative.');
        }

        [$fields, $mirror] = match ($action) {
            WriteAction::Pause => [['status' => 'PAUSED'], $this->statusMirror($action)],
            WriteAction::Resume => [['status' => 'ACTIVE'], $this->statusMirror($action)],
            WriteAction::Archive => [['status' => 'ARCHIVED'], $this->statusMirror($action)],
            WriteAction::Delete => [['status' => 'DELETED'], $this->statusMirror($action)],
            WriteAction::Rename => [['name' => (string) $input['name']], ['name' => (string) $input['name']]],
            WriteAction::Budget => [array_filter([
                'daily_budget' => isset($input['daily_budget']) ? $this->minorUnits((float) $input['daily_budget'], $target->currency) : null,
                'lifetime_budget' => isset($input['lifetime_budget']) ? $this->minorUnits((float) $input['lifetime_budget'], $target->currency) : null,
                // The campaign spending limit is a field of its own on the campaign, never a form of its lifetime budget.
                'spend_cap' => isset($input['spend_cap']) ? $this->minorUnits((float) $input['spend_cap'], $target->currency) : null,
            ], static fn ($v) => $v !== null), $this->budgetMirror($input)],
            WriteAction::Schedule => [array_filter([
                'start_time' => isset($input['starts_at']) ? Carbon::parse((string) $input['starts_at'])->toIso8601String() : null,
                'end_time' => isset($input['ends_at']) ? Carbon::parse((string) $input['ends_at'])->toIso8601String() : null,
            ], static fn ($v) => $v !== null), array_filter([
                'starts_at' => $input['starts_at'] ?? null,
                'ends_at' => $input['ends_at'] ?? null,
            ], static fn ($v) => $v !== null)],
            WriteAction::BidStrategy => [array_filter([
                'bid_strategy' => (string) $input['strategy'],
                'bid_amount' => isset($input['bid_amount']) ? $this->minorUnits((float) $input['bid_amount'], $target->currency) : null,
            ], static fn ($v) => $v !== null), $target->level === WriteLevel::AdSet ? ['bid_strategy' => (string) $input['strategy']] : []],
        };

        return $this->verdict($this->send($connector, 'POST', $node, $fields), $mirror);
    }

    public function create(ApiAdvertisingConnector $connector, CreateCampaignCommand $command): WriteOutcome
    {
        $account = $this->account($command->accountExternalId);

        $response = $this->send($connector, 'POST', "{$account}/campaigns", array_filter([
            'name' => $command->name,
            'objective' => $command->objective,
            'status' => 'PAUSED',
            'special_ad_categories' => [],
            'daily_budget' => $command->dailyBudget !== null ? $this->minorUnits($command->dailyBudget, $command->currency) : null,
            'bid_strategy' => $command->dailyBudget !== null ? 'LOWEST_COST_WITHOUT_CAP' : null,
            // META-WRITE-PARAMS-001 — from v24.0 required when the budget sits on the ad sets (Meta error 4834011),
            // in Meta's documented spelling; not needed with a campaign budget. False keeps ad-set budgets unshared.
            'is_adset_budget_sharing_enabled' => $command->dailyBudget === null ? 'False' : null,
        ], static fn ($v) => $v !== null), idempotent: false);
        $id = ($response->json() ?? [])['id'] ?? null;

        return $this->verdict($response, [], is_scalar($id) ? (string) $id : null);
    }

    public function readBack(ApiAdvertisingConnector $connector, WriteTarget $target): ?array
    {
        // Graph answers an error for a field the node's type does not have, so each level asks for its own: a campaign ends with
        // `stop_time`, an ad set with `end_time`, an ad has neither and no budget, and only an ad set carries `targeting`.
        $fields = match ($target->level) {
            WriteLevel::Campaign => 'status,effective_status,daily_budget,lifetime_budget,spend_cap,name,bid_strategy,start_time,stop_time',
            WriteLevel::AdSet => 'status,effective_status,daily_budget,lifetime_budget,name,bid_strategy,start_time,end_time,targeting',
            WriteLevel::Ad => 'status,effective_status,name,creative{id}',
        };
        $response = $this->send($connector, 'GET', $target->externalId, ['fields' => $fields]);
        if (! PlatformHttp::succeeded($response)) {
            // READBACK-META-012 — Graph answers one error for the WHOLE read when it dislikes ONE field, and an unreadable change was
            // recorded «unverifiable» with no reason. Say why in the log, then ask again for what every node of that level has: the
            // status, the name and, on a campaign or an ad set, the daily budget. A pause, a resume, a rename or a budget then still
            // verifies; an action that needs a field this read lacks stays unverifiable, never verified.
            Log::warning('meta.readback_refused', ['level' => $target->level->value, 'entity' => $target->externalId, 'reason' => PlatformHttp::reason($response)]);
            $response = $this->send($connector, 'GET', $target->externalId, ['fields' => match ($target->level) {
                WriteLevel::Ad => 'status,effective_status,name',
                default => 'status,effective_status,name,daily_budget',
            }]);
            if (! PlatformHttp::succeeded($response)) {
                Log::warning('meta.readback_refused_minimal', ['level' => $target->level->value, 'entity' => $target->externalId, 'reason' => PlatformHttp::reason($response)]);

                return null;
            }
        }
        $body = $response->json() ?? [];
        if (! isset($body['status']) || ! is_string($body['status'])) {
            Log::warning('meta.readback_no_status', ['level' => $target->level->value, 'entity' => $target->externalId, 'keys' => array_keys((array) $body)]);

            return null;
        }
        $end = $body['end_time'] ?? $body['stop_time'] ?? null;
        $targeting = is_array($body['targeting'] ?? null) ? $body['targeting'] : null;

        return array_filter([
            'status' => strtolower($body['status']),
            'daily_budget' => isset($body['daily_budget']) && is_numeric($body['daily_budget']) ? $this->majorUnits($body['daily_budget'], $target->currency) : null,
            'lifetime_budget' => isset($body['lifetime_budget']) && is_numeric($body['lifetime_budget']) ? $this->majorUnits($body['lifetime_budget'], $target->currency) : null,
            'spend_limit' => isset($body['spend_cap']) && is_numeric($body['spend_cap']) ? $this->majorUnits($body['spend_cap'], $target->currency) : null,
            'name' => isset($body['name']) && is_string($body['name']) ? $body['name'] : null,
            'bid_strategy' => isset($body['bid_strategy']) && is_string($body['bid_strategy']) ? $body['bid_strategy'] : null,
            'starts_at' => isset($body['start_time']) && is_string($body['start_time']) ? $body['start_time'] : null,
            'ends_at' => is_string($end) ? $end : null,
            'countries' => is_array($targeting['geo_locations']['countries'] ?? null) ? array_values($targeting['geo_locations']['countries']) : null,
            'age_min' => isset($targeting['age_min']) ? (int) $targeting['age_min'] : null,
            'age_max' => isset($targeting['age_max']) ? (int) $targeting['age_max'] : null,
            // Absent `publisher_platforms` is Meta's automatic placement, so it is only read when the ad set answered a targeting object.
            'placement_platforms' => $targeting === null ? null : array_values((array) ($targeting['publisher_platforms'] ?? [])),
            'creative_external_id' => isset($body['creative']['id']) ? (string) $body['creative']['id'] : null,
        ], static fn ($v, $k) => $k === 'status' || $k === 'daily_budget' || $v !== null, ARRAY_FILTER_USE_BOTH);
    }

    private function account(string $id): string
    {
        return str_starts_with($id, 'act_') ? $id : 'act_'.$id;
    }

    /**
     * LAUNCH-UPLOAD-001 — the uploaded file as an ad creative under the chosen Page: an image by its hash, a video by its id with
     * the cover the launcher took.
     *
     * @param  array<string, mixed>  $input
     * @param  array<string, mixed>  $upload
     */
    private function creativeFromUpload(ApiAdvertisingConnector $connector, WriteTarget $target, array $input, array $upload): string|WriteOutcome
    {
        $account = $this->account($target->accountExternalId);
        $hashOf = function (string $diskPath) use ($connector, $account): string|WriteOutcome {
            $response = $this->send($connector, 'POST', $account.'/adimages', ['bytes' => base64_encode((string) Storage::disk('local')->get($diskPath))], idempotent: false, asForm: true);
            $images = (array) (($response->json() ?? [])['images'] ?? []);
            $hash = is_array(reset($images)) ? (reset($images)['hash'] ?? null) : null;

            return PlatformHttp::succeeded($response) && is_string($hash) && $hash !== '' ? $hash : $this->verdict($response);
        };
        $cta = ['type' => (string) ($input['call_to_action'] ?? 'LEARN_MORE'), 'value' => ['link' => (string) $input['url']]];

        if (($upload['kind'] ?? null) === 'video') {
            $video = $this->sendFile($connector, $account.'/advideos', ['name' => (string) $upload['name']], 'source', (string) $upload['path'], (string) $upload['name']);
            $videoId = ($video->json() ?? [])['id'] ?? null;
            if (! PlatformHttp::succeeded($video) || ! is_scalar($videoId)) {
                return $this->verdict($video);
            }
            $cover = $hashOf((string) $upload['poster_path']);
            if ($cover instanceof WriteOutcome) {
                return $cover;
            }
            $spec = ['page_id' => (string) $input['page_id'], 'video_data' => ['video_id' => (string) $videoId, 'image_hash' => $cover, 'message' => (string) $input['message'], 'call_to_action' => $cta]];
        } else {
            $hash = $hashOf((string) $upload['path']);
            if ($hash instanceof WriteOutcome) {
                return $hash;
            }
            $spec = ['page_id' => (string) $input['page_id'], 'link_data' => ['image_hash' => $hash, 'link' => (string) $input['url'], 'message' => (string) $input['message'], 'call_to_action' => $cta]];
        }

        $made = $this->send($connector, 'POST', $account.'/adcreatives', ['name' => (string) $input['name'], 'object_story_spec' => $spec], idempotent: false);
        $id = ($made->json() ?? [])['id'] ?? null;

        return PlatformHttp::succeeded($made) && is_scalar($id) ? (string) $id : $this->verdict($made);
    }
}
