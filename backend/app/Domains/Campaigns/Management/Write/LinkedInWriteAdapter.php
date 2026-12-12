<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Management\Write;

use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Support\PlatformHttp;
use Illuminate\Support\Carbon;

/**
 * LinkedIn Marketing API — a change is a Rest.li PARTIAL_UPDATE.
 *
 * MCP-PARITY-LINKEDIN-001. `POST /rest/adAccounts/{account}/adCampaigns/{id}` (and `…/creatives/{urn}`) with
 * `X-RestLi-Method: PARTIAL_UPDATE` and `{"patch":{"$set":{…}}}`; the version pin and the protocol header come
 * from the connector's own transport, so a write cannot go out unpinned. A write needs the `rw_ads` scope and an
 * account role above viewer — a refusal for either is the platform's, shown verbatim.
 *
 * LinkedIn has no ad-set level: the campaign carries the budget, schedule and targeting, and the creative is the
 * ad (the connector reads it that way). So `ad_set` is `provider_unsupported`, and the ad level is a creative
 * addressed by its URN, whose state is `intendedStatus`. A campaign's start time is immutable: a schedule change
 * keeps the one LinkedIn holds and moves only the end. Money is `{amount: "30.00", currencyCode}` in the account's
 * currency, which the adapter will not guess. Deleting is DRAFT-only on LinkedIn and is not built.
 */
final class LinkedInWriteAdapter extends AbstractWriteAdapter implements ReadsBackState
{
    protected const SUPPORT = [
        'campaign' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'budget' => true, 'schedule' => true, 'archive' => true,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
        'ad_set' => [
            'pause' => WriteRefusal::PROVIDER_UNSUPPORTED, 'resume' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'rename' => WriteRefusal::PROVIDER_UNSUPPORTED, 'budget' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'schedule' => WriteRefusal::PROVIDER_UNSUPPORTED, 'archive' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'bid_strategy' => WriteRefusal::PROVIDER_UNSUPPORTED, 'targeting' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'placements' => WriteRefusal::PROVIDER_UNSUPPORTED, 'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
        'ad' => [
            'pause' => true, 'resume' => true, 'archive' => true,
            'rename' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'budget' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'schedule' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'bid_strategy' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
    ];

    public function provider(): string
    {
        return 'linkedin';
    }

    public function budgetKinds(WriteLevel $level): array
    {
        return $level === WriteLevel::Campaign ? ['daily', 'lifetime'] : [];
    }

    public function objectives(): array
    {
        return [];
    }

    public function createRefusal(): ?string
    {
        return WriteRefusal::NOT_IMPLEMENTED;
    }

    public function create(ApiAdvertisingConnector $connector, CreateCampaignCommand $command): WriteOutcome
    {
        return WriteOutcome::refused('Creating a LinkedIn campaign from CampaignsHub is not built yet.');
    }

    public function readBack(ApiAdvertisingConnector $connector, WriteTarget $target): ?array
    {
        $response = $this->send($connector, 'GET', $this->path($target));
        if (! PlatformHttp::succeeded($response)) {
            return null;
        }
        $entity = $response->json();
        $statusKey = $target->level === WriteLevel::Ad ? 'intendedStatus' : 'status';
        if (! is_array($entity) || ! isset($entity[$statusKey]) || ! is_string($entity[$statusKey])) {
            return null;
        }

        return array_filter([
            'status' => strtolower($entity[$statusKey]),
            'daily_budget' => $this->amount($entity['dailyBudget'] ?? null),
            'lifetime_budget' => $this->amount($entity['totalBudget'] ?? null),
            'name' => isset($entity['name']) && is_string($entity['name']) ? $entity['name'] : null,
            'starts_at' => $this->isoFromMillis($entity['runSchedule']['start'] ?? null),
            'ends_at' => $this->isoFromMillis($entity['runSchedule']['end'] ?? null),
        ], static fn ($v, $k) => $k === 'status' || $k === 'daily_budget' || $v !== null, ARRAY_FILTER_USE_BOTH);
    }

    public function perform(ApiAdvertisingConnector $connector, WriteTarget $target, WriteAction $action, array $input): WriteOutcome
    {
        $ad = $target->level === WriteLevel::Ad;
        $statusField = $ad ? 'intendedStatus' : 'status';

        return match ($action) {
            WriteAction::Pause => $this->patch($connector, $target, [$statusField => 'PAUSED'], $this->statusMirror($action)),
            WriteAction::Resume => $this->patch($connector, $target, [$statusField => 'ACTIVE'], $this->statusMirror($action)),
            WriteAction::Archive => $this->patch($connector, $target, [$statusField => 'ARCHIVED'], $this->statusMirror($action)),
            WriteAction::Rename => $this->patch($connector, $target, ['name' => (string) $input['name']], ['name' => (string) $input['name']]),
            WriteAction::Budget => $this->budget($connector, $target, $input),
            WriteAction::Schedule => $this->schedule($connector, $target, $input),
            default => WriteOutcome::refused('LinkedIn does not offer this change from CampaignsHub.'),
        };
    }

    private function path(WriteTarget $target): string
    {
        if ($target->level === WriteLevel::Ad) {
            $urn = str_starts_with($target->externalId, 'urn:') ? $target->externalId : "urn:li:sponsoredCreative:{$target->externalId}";

            return "adAccounts/{$target->accountExternalId}/creatives/".rawurlencode($urn);
        }

        return "adAccounts/{$target->accountExternalId}/adCampaigns/{$target->externalId}";
    }

    /**
     * @param  array<string, mixed>  $set
     * @param  array<string, mixed>  $mirror
     */
    private function patch(ApiAdvertisingConnector $connector, WriteTarget $target, array $set, array $mirror): WriteOutcome
    {
        return $this->verdict(
            $this->send($connector, 'POST', $this->path($target), ['patch' => ['$set' => $set]], idempotent: false, headers: ['X-RestLi-Method' => 'PARTIAL_UPDATE']),
            $mirror,
        );
    }

    /** @param  array<string, mixed>  $input */
    private function budget(ApiAdvertisingConnector $connector, WriteTarget $target, array $input): WriteOutcome
    {
        $currency = strtoupper((string) $target->currency);
        if ($currency === '') {
            return WriteOutcome::refused('LinkedIn needs the ad account currency to set a budget, and it is not known for this account yet.');
        }

        $set = [];
        foreach (['daily_budget' => 'dailyBudget', 'lifetime_budget' => 'totalBudget'] as $key => $field) {
            if (isset($input[$key])) {
                $set[$field] = ['amount' => number_format((float) $input[$key], 2, '.', ''), 'currencyCode' => $currency];
            }
        }
        if ($set === []) {
            return WriteOutcome::refused('Give a daily or a total budget.');
        }

        return $this->patch($connector, $target, $set, $this->budgetMirror($input));
    }

    /** @param  array<string, mixed>  $input */
    private function schedule(ApiAdvertisingConnector $connector, WriteTarget $target, array $input): WriteOutcome
    {
        if (isset($input['starts_at'])) {
            return WriteOutcome::refused('LinkedIn does not let a campaign start time change after it is set; change the end time instead.');
        }
        if (! isset($input['ends_at'])) {
            return WriteOutcome::refused('Give an end time.');
        }

        // LinkedIn replaces `runSchedule` whole and holds the start immutable, so the start it holds now is sent back unchanged.
        $read = $this->send($connector, 'GET', $this->path($target));
        if (! PlatformHttp::succeeded($read)) {
            return $this->verdict($read);
        }
        $start = ($read->json() ?? [])['runSchedule']['start'] ?? null;
        if (! is_numeric($start)) {
            return WriteOutcome::refused('LinkedIn returned no start time for this campaign, so its end time cannot be changed safely.');
        }

        return $this->patch(
            $connector,
            $target,
            ['runSchedule' => ['start' => (int) $start, 'end' => Carbon::parse((string) $input['ends_at'])->getTimestampMs()]],
            ['ends_at' => $input['ends_at']],
        );
    }

    private function amount(mixed $money): ?float
    {
        return is_array($money) && isset($money['amount']) && is_numeric($money['amount']) ? round((float) $money['amount'], 4) : null;
    }

    private function isoFromMillis(mixed $millis): ?string
    {
        return is_numeric($millis) && (int) $millis > 0 ? Carbon::createFromTimestampMsUTC((int) $millis)->toIso8601String() : null;
    }
}
