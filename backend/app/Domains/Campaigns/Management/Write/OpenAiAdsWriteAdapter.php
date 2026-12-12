<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Management\Write;

use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Support\PlatformHttp;
use Illuminate\Support\Carbon;

/**
 * ChatGPT Ads — the OpenAI Advertiser API (`https://api.ads.openai.com/v1`).
 *
 * MCP-PARITY-OPENAI-001. What OpenAI documents, and nothing more:
 *  - campaign, ad group and ad each have `POST …/{id}/pause`, `…/activate` and `…/archive`; an update is a
 *    `POST …/{id}` (never PATCH or PUT) whose fields are all optional.
 *  - A campaign's budget is ONE of `daily_spend_limit_micros` or `lifetime_spend_limit_micros`, sent as the whole
 *    replacement object, in the account currency's micros, at least one whole unit.
 *  - `start_time` / `end_time` are unix seconds.
 *  - Archiving «isn't reversible», so it is the destructive verb here; pause is the temporary stop.
 *
 * The key is scoped to one ad account, so no path carries an account id. Creating campaigns, ad groups and ads,
 * bids and targeting are NOT built here (they stay `not_implemented`, never claimed). The ad level holds no budget
 * or schedule on the platform, and says so as `provider_unsupported`.
 */
final class OpenAiAdsWriteAdapter extends AbstractWriteAdapter implements ReadsBackState
{
    protected const SUPPORT = [
        'campaign' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'budget' => true, 'schedule' => true, 'archive' => true,
            'delete' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
        'ad_set' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'archive' => true,
            'budget' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'schedule' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'delete' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
        'ad' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'archive' => true,
            'budget' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'schedule' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'bid_strategy' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'delete' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
    ];

    /** level → the resource segment of the path and the key the object answers its state under */
    private const PATH = ['campaign' => 'campaigns', 'ad_set' => 'ad_groups', 'ad' => 'ads'];

    private const MIN_BUDGET_MICROS = 1_000_000;

    public function provider(): string
    {
        return 'openai_ads';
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
        return WriteOutcome::refused('Creating a ChatGPT Ads campaign from CampaignsHub is not built yet.');
    }

    public function readBack(ApiAdvertisingConnector $connector, WriteTarget $target): ?array
    {
        $response = $this->send($connector, 'GET', $this->path($target));
        if (! PlatformHttp::succeeded($response)) {
            return null;
        }
        $entity = $response->json();
        if (! is_array($entity) || ! isset($entity['status']) || ! is_string($entity['status'])) {
            return null;
        }
        $budget = is_array($entity['budget'] ?? null) ? $entity['budget'] : [];

        return array_filter([
            'status' => strtolower($entity['status']),
            'daily_budget' => $this->microsToMajor($budget['daily_spend_limit_micros'] ?? null),
            'lifetime_budget' => $this->microsToMajor($budget['lifetime_spend_limit_micros'] ?? null),
            'name' => isset($entity['name']) && is_string($entity['name']) ? $entity['name'] : null,
            'starts_at' => $this->isoFromUnix($entity['start_time'] ?? null),
            'ends_at' => $this->isoFromUnix($entity['end_time'] ?? null),
        ], static fn ($v, $k) => $k === 'status' || $k === 'daily_budget' || $v !== null, ARRAY_FILTER_USE_BOTH);
    }

    public function perform(ApiAdvertisingConnector $connector, WriteTarget $target, WriteAction $action, array $input): WriteOutcome
    {
        $path = $this->path($target);

        return match ($action) {
            WriteAction::Pause => $this->state($connector, "{$path}/pause", $action),
            WriteAction::Resume => $this->state($connector, "{$path}/activate", $action),
            WriteAction::Archive => $this->state($connector, "{$path}/archive", $action),
            WriteAction::Rename => $this->update($connector, $path, ['name' => (string) $input['name']], ['name' => (string) $input['name']]),
            WriteAction::Budget => $this->budget($connector, $path, $input),
            WriteAction::Schedule => $this->schedule($connector, $path, $input),
            default => WriteOutcome::refused('ChatGPT Ads does not offer this change from CampaignsHub.'),
        };
    }

    private function path(WriteTarget $target): string
    {
        return self::PATH[$target->level->value].'/'.rawurlencode($target->externalId);
    }

    private function state(ApiAdvertisingConnector $connector, string $path, WriteAction $action): WriteOutcome
    {
        return $this->verdict($this->send($connector, 'POST', $path, [], idempotent: false), $this->statusMirror($action));
    }

    /**
     * @param  array<string, mixed>  $body
     * @param  array<string, mixed>  $mirror
     */
    private function update(ApiAdvertisingConnector $connector, string $path, array $body, array $mirror): WriteOutcome
    {
        return $this->verdict($this->send($connector, 'POST', $path, $body, idempotent: false), $mirror);
    }

    /** @param  array<string, mixed>  $input */
    private function budget(ApiAdvertisingConnector $connector, string $path, array $input): WriteOutcome
    {
        $daily = isset($input['daily_budget']) ? $this->micros((float) $input['daily_budget']) : null;
        $lifetime = isset($input['lifetime_budget']) ? $this->micros((float) $input['lifetime_budget']) : null;

        if (($daily === null) === ($lifetime === null)) {
            return WriteOutcome::refused('ChatGPT Ads takes either a daily or a lifetime spend limit on a campaign, not both and not neither.');
        }
        if (($daily ?? $lifetime) < self::MIN_BUDGET_MICROS) {
            return WriteOutcome::refused('ChatGPT Ads needs a spend limit of at least one whole unit of the account currency.');
        }

        return $this->update(
            $connector,
            $path,
            ['budget' => $daily !== null ? ['daily_spend_limit_micros' => $daily] : ['lifetime_spend_limit_micros' => $lifetime]],
            $this->budgetMirror($input),
        );
    }

    /** @param  array<string, mixed>  $input */
    private function schedule(ApiAdvertisingConnector $connector, string $path, array $input): WriteOutcome
    {
        $body = [];
        $mirror = [];
        foreach (['starts_at' => 'start_time', 'ends_at' => 'end_time'] as $key => $field) {
            if (isset($input[$key])) {
                $body[$field] = Carbon::parse((string) $input[$key])->getTimestamp();
                $mirror[$key] = $input[$key];
            }
        }
        if ($body === []) {
            return WriteOutcome::refused('Give a start or an end time.');
        }

        return $this->update($connector, $path, $body, $mirror);
    }

    private function microsToMajor(mixed $micros): ?float
    {
        return is_numeric($micros) && (float) $micros > 0 ? round((float) $micros / 1_000_000, 4) : null;
    }

    private function isoFromUnix(mixed $seconds): ?string
    {
        return is_numeric($seconds) && (int) $seconds > 0 ? Carbon::createFromTimestampUTC((int) $seconds)->toIso8601String() : null;
    }
}
