<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Management\Write;

use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Support\PlatformHttp;
use Illuminate\Support\Carbon;

/**
 * X Ads API (v12) — `PUT accounts/:account_id/campaigns/:id` and `…/line_items/:id`.
 *
 * MCP-PARITY-X-001. This supersedes the earlier «no write on X» line, at the Owner's explicit instruction of
 * 2026-12-12 ("LinkedIn, X & ChatGPT Ads full control"). It changes what CampaignsHub CAN do; it does not switch
 * anything on: execution stays off for `x` until `AGENTS_EXECUTE_PROVIDERS` names it, which waits for a reversible
 * test on an account the Owner names.
 *
 * Shapes (from X's own reference): a campaign carries `entity_status` (ACTIVE | PAUSED | DRAFT), `name`,
 * `daily_budget_amount_local_micro`, `total_budget_amount_local_micro`, `start_time`, `end_time`; the line item
 * (X's ad group) carries `entity_status` and `name`. The parameters travel form-encoded, which is what the OAuth 1.0a
 * signer reads. A promoted tweet has no status of its own to change (it is attached or removed), so the ad level is
 * `provider_unsupported`; X has no archive state either — a campaign is paused or deleted.
 */
final class XWriteAdapter extends AbstractWriteAdapter implements ReadsBackState
{
    protected const SUPPORT = [
        'campaign' => [
            'pause' => true, 'resume' => true, 'rename' => true, 'budget' => true, 'schedule' => true,
            'archive' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
        'ad_set' => [
            'pause' => true, 'resume' => true, 'rename' => true,
            'budget' => WriteRefusal::NOT_IMPLEMENTED,
            'archive' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
        'ad' => [
            'pause' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'resume' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'rename' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'budget' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'schedule' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'archive' => WriteRefusal::PROVIDER_UNSUPPORTED,
            'duplicate' => WriteRefusal::PROVIDER_UNSUPPORTED,
        ],
    ];

    public function provider(): string
    {
        return 'x';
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
        return WriteOutcome::refused('Creating an X campaign from CampaignsHub is not built yet.');
    }

    public function readBack(ApiAdvertisingConnector $connector, WriteTarget $target): ?array
    {
        $response = $this->send($connector, 'GET', $this->path($target));
        if (! PlatformHttp::succeeded($response)) {
            return null;
        }
        $entity = ($response->json() ?? [])['data'] ?? null;
        if (! is_array($entity) || ! isset($entity['entity_status']) || ! is_string($entity['entity_status'])) {
            return null;
        }

        return array_filter([
            'status' => strtolower($entity['entity_status']),
            'daily_budget' => $this->microsToMajor($entity['daily_budget_amount_local_micro'] ?? null),
            'lifetime_budget' => $this->microsToMajor($entity['total_budget_amount_local_micro'] ?? null),
            'name' => isset($entity['name']) && is_string($entity['name']) ? $entity['name'] : null,
            'starts_at' => isset($entity['start_time']) && is_string($entity['start_time']) ? Carbon::parse($entity['start_time'])->toIso8601String() : null,
            'ends_at' => isset($entity['end_time']) && is_string($entity['end_time']) ? Carbon::parse($entity['end_time'])->toIso8601String() : null,
        ], static fn ($v, $k) => $k === 'status' || $k === 'daily_budget' || $v !== null, ARRAY_FILTER_USE_BOTH);
    }

    public function perform(ApiAdvertisingConnector $connector, WriteTarget $target, WriteAction $action, array $input): WriteOutcome
    {
        return match ($action) {
            WriteAction::Pause => $this->put($connector, $target, ['entity_status' => 'PAUSED'], $this->statusMirror($action)),
            WriteAction::Resume => $this->put($connector, $target, ['entity_status' => 'ACTIVE'], $this->statusMirror($action)),
            WriteAction::Rename => $this->put($connector, $target, ['name' => (string) $input['name']], ['name' => (string) $input['name']]),
            WriteAction::Budget => $this->budget($connector, $target, $input),
            WriteAction::Schedule => $this->schedule($connector, $target, $input),
            default => WriteOutcome::refused('X does not offer this change from CampaignsHub.'),
        };
    }

    private function path(WriteTarget $target): string
    {
        $resource = $target->level === WriteLevel::AdSet ? 'line_items' : 'campaigns';

        return "accounts/{$target->accountExternalId}/{$resource}/".rawurlencode($target->externalId);
    }

    /**
     * @param  array<string, mixed>  $params
     * @param  array<string, mixed>  $mirror
     */
    private function put(ApiAdvertisingConnector $connector, WriteTarget $target, array $params, array $mirror): WriteOutcome
    {
        return $this->verdict($this->send($connector, 'PUT', $this->path($target), $params, idempotent: false, asForm: true), $mirror);
    }

    /** @param  array<string, mixed>  $input */
    private function budget(ApiAdvertisingConnector $connector, WriteTarget $target, array $input): WriteOutcome
    {
        if ($target->level !== WriteLevel::Campaign) {
            return WriteOutcome::refused('X holds the budget on the campaign here; change it there.');
        }
        $params = [];
        if (isset($input['daily_budget'])) {
            $params['daily_budget_amount_local_micro'] = $this->micros((float) $input['daily_budget']);
        }
        if (isset($input['lifetime_budget'])) {
            $params['total_budget_amount_local_micro'] = $this->micros((float) $input['lifetime_budget']);
        }
        if ($params === []) {
            return WriteOutcome::refused('Give a daily or a total budget.');
        }

        return $this->put($connector, $target, $params, $this->budgetMirror($input));
    }

    /** @param  array<string, mixed>  $input */
    private function schedule(ApiAdvertisingConnector $connector, WriteTarget $target, array $input): WriteOutcome
    {
        $params = [];
        $mirror = [];
        foreach (['starts_at' => 'start_time', 'ends_at' => 'end_time'] as $key => $field) {
            if (isset($input[$key])) {
                $params[$field] = Carbon::parse((string) $input[$key])->utc()->format('Y-m-d\TH:i:s\Z');
                $mirror[$key] = $input[$key];
            }
        }
        if ($params === []) {
            return WriteOutcome::refused('Give a start or an end time.');
        }

        return $this->put($connector, $target, $params, $mirror);
    }

    private function microsToMajor(mixed $micros): ?float
    {
        return is_numeric($micros) && (float) $micros > 0 ? round((float) $micros / 1_000_000, 4) : null;
    }
}
