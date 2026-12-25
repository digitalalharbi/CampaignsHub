<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Management\Write;

use App\Domains\Audit\AuditLogger;
use App\Domains\Campaigns\Management\WriteCapabilityRegistry;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Services\CoverCache;
use App\Domains\Integrations\Enums\ConnectorStatus;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Providers\TikTokConnector;
use App\Domains\Integrations\Registry\AdvertisingConnectorRegistry;
use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Integrations\Support\PlatformHttp;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;

/**
 * CAMPAIGN-MGMT-WRITE-001 — the one road from a button to a provider.
 *
 * UI → permission → capability registry → provider adapter → real provider API → response →
 * audit → mirror. Every gate is here, in this order, and nothing reaches an adapter without passing
 * all of them:
 *
 *   1. the entity is read from THIS project's mirror of THIS campaign (global project and tenant
 *      scopes apply), so an id from another project is simply not found;
 *   2. demo rows are refused — they exist on no platform;
 *   3. the adapter must implement the action, and the registry must not be awaiting credentials;
 *   4. the reader must hold the capability's permission;
 *   5. the ad account must be SELECTED for this project (ACCOUNT-SCOPE-ISOLATION-001) — an account
 *      the workspace can see but this project has not chosen is not this project's to change;
 *   6. the account's connection must be connected.
 *
 * Then the provider is called, and only what the provider CONFIRMED is written to the local mirror.
 * Every attempt — confirmed or refused — is recorded with who, what, the provider and its answer,
 * which is what the campaign's change history reads.
 */
final class CampaignWriteService
{
    /** Columns a confirmed write may touch on each mirror. Anything else in an outcome is ignored. */
    private const MIRRORED = [
        ExternalCampaign::class => ['status', 'name', 'daily_budget', 'lifetime_budget', 'starts_at', 'ends_at'],
        ExternalAdSet::class => ['status', 'name', 'daily_budget', 'lifetime_budget', 'starts_at', 'ends_at', 'bid_strategy', 'targeting'],
        ExternalAd::class => ['status', 'name', 'destination_url', 'creative_id'],
    ];

    /**
     * ENTITY-CONTROL-FAST-001 — what one `options()` call has already read: the capability table and each account's
     * refusal. Null outside that call, so every other path reads afresh exactly as before.
     *
     * @var array{entries: list<array{provider: string, capability: string, status: string, permission: string, evidence: ?string}>, accounts: array<string, ?string>}|null
     */
    private ?array $memo = null;

    public function __construct(
        private readonly WriteAdapterRegistry $adapters,
        private readonly AdvertisingConnectorRegistry $connectors,
        private readonly AuditLogger $audit,
    ) {}

    /**
     * Every entity under the campaign, with each action's state — `available` or the reason it is not.
     *
     * @return array<string, mixed>
     */
    public function options(User $user, string $projectId, UnifiedCampaign $campaign): array
    {
        /*
         * ENTITY-CONTROL-FAST-001 — every entity asks every action the same two questions: what the capability table says
         * and whether the account may be written to. Both are answered once for the whole call and forgotten after it.
         */
        $this->memo = ['entries' => WriteCapabilityRegistry::entries(), 'accounts' => []];
        try {
            return $this->buildOptions($user, $projectId, $campaign);
        } finally {
            $this->memo = null;
        }
    }

    /** @return array{entities: list<array<string, mixed>>, create: list<array<string, mixed>>, creatives: array<string, mixed>} */
    private function buildOptions(User $user, string $projectId, UnifiedCampaign $campaign): array
    {
        $selected = BoundAccountVisibility::activeAccountIds($projectId);
        $externals = ExternalCampaign::query()->where('unified_campaign_id', $campaign->id)->orderBy('name')->get();
        $accounts = ExternalAccount::query()->whereIn('id', $externals->pluck('external_account_id')->filter()->unique()->all())->with('connection')->get()->keyBy('id');
        $adSets = $externals->isEmpty() ? collect() : ExternalAdSet::query()->whereIn('external_campaign_id', $externals->pluck('id'))->orderBy('name')->get();
        $ads = $externals->isEmpty() ? collect() : ExternalAd::query()->whereIn('external_campaign_id', $externals->pluck('id'))->orderBy('name')->get();
        $byId = $externals->keyBy('id');

        $entities = [];
        foreach ($externals as $e) {
            $entities[] = $this->describe($user, WriteLevel::Campaign, $e, $e, $accounts[$e->external_account_id] ?? null, $selected, null);
        }
        foreach ($adSets as $s) {
            $parent = $byId[$s->external_campaign_id] ?? null;
            $entities[] = $this->describe($user, WriteLevel::AdSet, $s, $parent, $parent ? ($accounts[$parent->external_account_id] ?? null) : null, $selected, $s->external_campaign_id);
        }
        foreach ($ads as $a) {
            $parent = $byId[$a->external_campaign_id] ?? null;
            $entities[] = $this->describe($user, WriteLevel::Ad, $a, $parent, $parent ? ($accounts[$parent->external_account_id] ?? null) : null, $selected, $a->external_ad_set_id);
        }

        return ['entities' => $entities, 'create' => $this->createOptions($user, $projectId), 'creatives' => $this->creatives($externals->pluck('provider')->unique()->values()->all())];
    }

    /**
     * @param  array<string, mixed>  $input  validated for this action by the controller
     * @return array{status: int, body: array<string, mixed>}
     */
    public function perform(User $user, string $projectId, UnifiedCampaign $campaign, WriteLevel $level, string $entityId, WriteAction $action, array $input): array
    {
        [$entity, $external, $parentExternalId] = $this->resolve($campaign, $level, $entityId);
        $account = $external?->external_account_id ? ExternalAccount::query()->with('connection')->find($external->external_account_id) : null;

        $refusal = $this->refusal($user, (string) $entity->provider, $level, $action, $account, BoundAccountVisibility::activeAccountIds($projectId), (bool) ($entity->is_demo ?? false));
        if ($refusal !== null) {
            return ['status' => $refusal === WriteRefusal::NO_PERMISSION ? 403 : 409, 'body' => ['refusal' => $refusal, 'message' => $this->refusalText($refusal)]];
        }

        // SPEND-CAP-KIND-001 — a TikTok object keeps ONE budget under its own mode (daily or total) and its budget write sends the
        // amount alone, so a lifetime amount sent to a day-budget object would silently become its DAILY budget (and the reverse).
        // Only a positive reading of the other kind refuses; an object whose budget this product never read is left to the platform.
        $kindConflict = $this->budgetKindConflict($entity, $action, $input);
        if ($kindConflict !== null) {
            return ['status' => 409, 'body' => ['refusal' => 'budget_type_mismatch', 'message' => $kindConflict]];
        }

        $adapter = $this->adapters->for((string) $entity->provider);
        $connector = $this->connector($account);
        $target = new WriteTarget(
            level: $level,
            provider: (string) $entity->provider,
            externalId: (string) $entity->external_id,
            accountExternalId: (string) $account->external_id,
            parentExternalId: $parentExternalId,
            managerExternalId: $account->parent_external_id !== null ? (string) $account->parent_external_id : null,
            currency: $entity->currency ?? $account->currency,
        );

        $original = $entity->only(self::MIRRORED[$entity::class]);
        $outcome = $adapter->perform($connector, $target, $action, $input);

        $mirror = $this->mirrorFrom($entity, $outcome->mirror);
        // What the change replaced — only the fields it touched, so the history reads «from → to».
        $before = array_intersect_key($original, $mirror);
        if ($outcome->ok && $mirror !== []) {
            $entity->forceFill($mirror)->save();
        }
        $child = null;
        if ($outcome->ok && $action->createsChild() && $outcome->newExternalId !== null) {
            $child = $this->mirrorChild($campaign, $projectId, $entity, $action, $outcome->newExternalId, $input);
        }

        $this->record($campaign, $outcome, [
            'level' => $level->value, 'action' => $action->value, 'provider' => $entity->provider,
            'entity_id' => (string) $entity->getKey(), 'external_id' => (string) $entity->external_id, 'name' => $entity->name,
            'account' => $account->name, 'values' => $before,
        ], ['input' => $input, 'values' => $mirror]);

        return $outcome->ok
            ? ['status' => 200, 'body' => [
                'ok' => true, 'level' => $level->value, 'action' => $action->value, 'provider' => $entity->provider,
                'entity_id' => (string) $entity->getKey(), 'mirror' => $mirror,
                'new_external_id' => $outcome->newExternalId, 'request_id' => $outcome->requestId,
                'child_id' => $child !== null ? (string) $child->getKey() : null,
            ]]
            : ['status' => $outcome->httpStatus, 'body' => ['ok' => false, 'refusal' => 'provider_refused', 'message' => $outcome->message, 'request_id' => $outcome->requestId]];
    }

    /**
     * AGENTS-VERIFY-001 — what the platform shows for one entity now. Reads only; the entity is resolved from this project's own mirror
     * exactly as a write resolves it. `supported` is false when the provider's adapter cannot read back (the change is unverifiable);
     * `state` is null when it can but the platform gave no usable answer.
     *
     * @return array{supported: bool, state: array{status: string, daily_budget: float|null, lifetime_budget?: float|null, spend_limit?: float|null, name?: string|null, bid_strategy?: string|null, starts_at?: string|null, ends_at?: string|null, countries?: list<string>, age_min?: int, age_max?: int, placement_platforms?: list<string>, creative_external_id?: string}|null}
     */
    public function readBack(UnifiedCampaign $campaign, WriteLevel $level, string $entityId): array
    {
        [$entity, $external, $parentExternalId] = $this->resolve($campaign, $level, $entityId);
        $adapter = $this->adapters->for((string) $entity->provider);
        $account = $external?->external_account_id ? ExternalAccount::query()->with('connection')->find($external->external_account_id) : null;
        if (! $adapter instanceof ReadsBackState || $account === null) {
            return ['supported' => false, 'state' => null];
        }

        $target = new WriteTarget(
            level: $level,
            provider: (string) $entity->provider,
            externalId: (string) $entity->external_id,
            accountExternalId: (string) $account->external_id,
            parentExternalId: $parentExternalId,
            managerExternalId: $account->parent_external_id !== null ? (string) $account->parent_external_id : null,
            currency: $entity->currency ?? $account->currency,
        );

        return ['supported' => true, 'state' => $adapter->readBack($this->connector($account), $target)];
    }

    /**
     * Push the campaign to a provider account: create it there PAUSED, mirror it linked to this
     * campaign, and — only when asked and permitted — launch it.
     *
     * @return array{status: int, body: array<string, mixed>}
     */
    public function create(User $user, string $projectId, UnifiedCampaign $campaign, string $accountId, string $objective, ?float $dailyBudget, bool $launch): array
    {
        $account = ExternalAccount::query()->with('connection')->find($accountId);
        $refusal = $this->createRefusal($user, $projectId, $account, $launch);
        if ($refusal !== null) {
            return ['status' => $refusal === WriteRefusal::NO_PERMISSION ? 403 : 409, 'body' => ['refusal' => $refusal, 'message' => $this->refusalText($refusal)]];
        }

        $adapter = $this->adapters->for((string) $account->provider);
        if (! in_array($objective, $adapter->objectives(), true)) {
            return ['status' => 422, 'body' => ['refusal' => 'invalid_objective', 'message' => 'That objective is not one this platform offers.']];
        }

        $connector = $this->connector($account);
        $outcome = $adapter->create($connector, new CreateCampaignCommand(
            provider: (string) $account->provider,
            accountExternalId: (string) $account->external_id,
            managerExternalId: $account->parent_external_id !== null ? (string) $account->parent_external_id : null,
            currency: $account->currency,
            name: (string) $campaign->name,
            objective: $objective,
            dailyBudget: $dailyBudget,
        ));

        $mirror = null;
        $launched = false;
        $launchMessage = null;
        if ($outcome->ok && $outcome->newExternalId !== null) {
            $mirror = ExternalCampaign::query()->create([
                'tenant_id' => $campaign->tenant_id,
                'project_id' => $projectId,
                'client_workspace_id' => $campaign->client_workspace_id,
                'unified_campaign_id' => $campaign->id,
                'external_account_id' => $account->id,
                'provider' => $account->provider,
                'external_id' => $outcome->newExternalId,
                'name' => $campaign->name,
                'status' => 'paused',
                'objective' => $objective,
                'daily_budget' => $dailyBudget,
                'currency' => $account->currency,
                'linked_at' => now(),
                'linked_by' => $user->getKey(),
            ]);

            if ($launch) {
                $resume = $adapter->perform($connector, new WriteTarget(WriteLevel::Campaign, (string) $account->provider, $outcome->newExternalId, (string) $account->external_id, null, $account->parent_external_id, $account->currency), WriteAction::Resume, []);
                $launched = $resume->ok;
                $launchMessage = $resume->ok ? null : $resume->message;
                if ($resume->ok) {
                    $mirror->forceFill(['status' => 'active'])->save();
                }
            }
        }

        $this->record($campaign, $outcome, [
            'level' => 'campaign', 'action' => 'create', 'provider' => $account->provider, 'account' => $account->name,
        ], ['objective' => $objective, 'daily_budget' => $dailyBudget, 'launch' => $launch, 'launched' => $launched, 'launch_message' => $launchMessage], 'campaign.provider_created');

        return $outcome->ok
            ? ['status' => 201, 'body' => [
                'ok' => true, 'provider' => $account->provider, 'external_id' => $outcome->newExternalId,
                'entity_id' => $mirror ? (string) $mirror->getKey() : null, 'launched' => $launched, 'launch_message' => $launchMessage,
                'request_id' => $outcome->requestId,
            ]]
            : ['status' => $outcome->httpStatus, 'body' => ['ok' => false, 'refusal' => 'provider_refused', 'message' => $outcome->message, 'request_id' => $outcome->requestId]];
    }

    /**
     * The confirmed changes, in the mirror's own columns: targeting is MERGED into what the mirror holds
     * (the adapter changed only some keys), and a provider creative id becomes the local creative row.
     *
     * @param  array<string, mixed>  $confirmed
     * @return array<string, mixed>
     */
    private function mirrorFrom(Model $entity, array $confirmed): array
    {
        if (isset($confirmed['targeting']) && is_array($confirmed['targeting'])) {
            $confirmed['targeting'] = array_merge((array) ($entity->getAttribute('targeting') ?? []), $confirmed['targeting']);
        }
        if (isset($confirmed['creative_external_id'])) {
            $local = BoundAccountVisibility::apply(ExternalCreative::query(), 'external_creatives')
                ->where('provider', $entity->getAttribute('provider'))
                ->where('external_creative_id', (string) $confirmed['creative_external_id'])
                ->value('id');
            unset($confirmed['creative_external_id']);
            if ($local !== null) {
                $confirmed['creative_id'] = (string) $local;
            }
        }

        return array_intersect_key($confirmed, array_flip(self::MIRRORED[$entity::class]));
    }

    /**
     * The new child the platform confirmed, mirrored PAUSED under its parent so it appears at once —
     * the next structure sync then reads it as the platform holds it.
     *
     * @param  array<string, mixed>  $input
     */
    private function mirrorChild(UnifiedCampaign $campaign, string $projectId, Model $parent, WriteAction $action, string $externalId, array $input): Model
    {
        if ($action === WriteAction::CreateAdSet) {
            return ExternalAdSet::query()->create([
                'tenant_id' => $campaign->tenant_id,
                'project_id' => $projectId,
                'external_campaign_id' => $parent->getKey(),
                'unified_campaign_id' => $campaign->id,
                'provider' => $parent->getAttribute('provider'),
                'external_id' => $externalId,
                'name' => (string) $input['name'],
                'status' => 'paused',
                'optimization_goal' => $input['optimization_goal'] ?? null,
                'daily_budget' => $input['daily_budget'] ?? null,
                'currency' => $parent->getAttribute('currency'),
                'targeting' => isset($input['countries']) ? ['countries' => array_values((array) $input['countries'])] : null,
            ]);
        }

        return ExternalAd::query()->create([
            'tenant_id' => $campaign->tenant_id,
            'project_id' => $projectId,
            'external_ad_set_id' => $parent->getKey(),
            'external_campaign_id' => $parent->getAttribute('external_campaign_id'),
            'unified_campaign_id' => $campaign->id,
            'provider' => $parent->getAttribute('provider'),
            'external_id' => $externalId,
            'name' => (string) $input['name'],
            'status' => 'paused',
            'destination_url' => isset($input['url']) ? (string) $input['url'] : null,
            'creative_id' => isset($input['creative_external_id'])
                ? BoundAccountVisibility::apply(ExternalCreative::query(), 'external_creatives')->where('provider', $parent->getAttribute('provider'))->where('external_creative_id', (string) $input['creative_external_id'])->value('id')
                : null,
        ]);
    }

    /** @return array{0: ExternalCampaign|ExternalAdSet|ExternalAd, 1: ?ExternalCampaign, 2: ?string} */
    private function resolve(UnifiedCampaign $campaign, WriteLevel $level, string $entityId): array
    {
        $entity = match ($level) {
            WriteLevel::Campaign => ExternalCampaign::query()->where('unified_campaign_id', $campaign->id)->find($entityId),
            WriteLevel::AdSet => ExternalAdSet::query()->where('unified_campaign_id', $campaign->id)->find($entityId),
            WriteLevel::Ad => ExternalAd::query()->where('unified_campaign_id', $campaign->id)->find($entityId),
        };
        abort_if($entity === null, 404, 'That entity is not part of this campaign.');

        $external = $entity instanceof ExternalCampaign ? $entity : ExternalCampaign::query()->find($entity->external_campaign_id);
        $parentExternalId = match (true) {
            $entity instanceof ExternalAdSet => $external?->external_id,
            $entity instanceof ExternalAd => $entity->external_ad_set_id !== null
                ? ExternalAdSet::query()->whereKey($entity->external_ad_set_id)->value('external_id')
                : null,
            default => null,
        };

        return [$entity, $external, $parentExternalId !== null ? (string) $parentExternalId : null];
    }

    /** @param  list<string>  $selected */
    private function refusal(User $user, string $provider, WriteLevel $level, WriteAction $action, ?ExternalAccount $account, array $selected, bool $demo): ?string
    {
        $adapter = $this->adapters->for($provider);
        if ($adapter === null) {
            return WriteRefusal::NOT_IMPLEMENTED;
        }
        // The platform's own limits first: they are true of a demo row too, and say more than «demo».
        $refusal = $adapter->refusal($level, $action);
        if ($refusal !== null) {
            return $refusal;
        }
        if ($demo) {
            return 'demo';
        }
        $capability = $action->capability();
        $entries = $this->memo['entries'] ?? WriteCapabilityRegistry::entries();
        $entry = collect($entries)->first(fn (array $e) => $e['provider'] === $provider && $e['capability'] === $capability);
        if (($entry['status'] ?? null) === WriteCapabilityRegistry::AWAITING_CREDENTIALS) {
            return WriteRefusal::AWAITING_CREDENTIALS;
        }
        $can = static fn (string $p): bool => $user->hasPermission($p);
        $allowed = $this->memo !== null
            ? WriteCapabilityRegistry::allowedIn($this->memo['entries'], $provider, $capability, $can)
            : WriteCapabilityRegistry::allowed($provider, $capability, $can);
        if (! $allowed) {
            return $user->hasPermission(WriteCapabilityRegistry::CAPABILITIES[$capability]) ? WriteRefusal::NOT_IMPLEMENTED : WriteRefusal::NO_PERMISSION;
        }

        if ($this->memo === null) {
            return $this->accountRefusal($account, $selected);
        }
        $key = $account === null ? '' : (string) $account->getKey();
        if (! array_key_exists($key, $this->memo['accounts'])) {
            $this->memo['accounts'][$key] = $this->accountRefusal($account, $selected);
        }

        return $this->memo['accounts'][$key];
    }

    private function createRefusal(User $user, string $projectId, ?ExternalAccount $account, bool $launch): ?string
    {
        if ($account === null) {
            return WriteRefusal::ACCOUNT_NOT_SELECTED;
        }
        $adapter = $this->adapters->for((string) $account->provider);
        if ($adapter === null || $adapter->createRefusal() !== null) {
            return $adapter?->createRefusal() ?? WriteRefusal::NOT_IMPLEMENTED;
        }
        $entry = collect(WriteCapabilityRegistry::entries())->first(fn (array $e) => $e['provider'] === $account->provider && $e['capability'] === 'create_campaign');
        if (($entry['status'] ?? null) === WriteCapabilityRegistry::AWAITING_CREDENTIALS) {
            return WriteRefusal::AWAITING_CREDENTIALS;
        }
        $can = static fn (string $p): bool => $user->hasPermission($p);
        if (! WriteCapabilityRegistry::allowed((string) $account->provider, 'create_campaign', $can) || ($launch && ! $user->hasPermission(WriteCapabilityRegistry::CAPABILITIES['publish']))) {
            return WriteRefusal::NO_PERMISSION;
        }

        return $this->accountRefusal($account, BoundAccountVisibility::activeAccountIds($projectId));
    }

    /** @param  list<string>  $selected */
    private function accountRefusal(?ExternalAccount $account, array $selected): ?string
    {
        if ($account === null || ! in_array((string) $account->id, $selected, true)) {
            return WriteRefusal::ACCOUNT_NOT_SELECTED;
        }
        if ($account->connection === null) {
            return WriteRefusal::NOT_CONNECTED;
        }
        $connector = $this->connectors->get((string) $account->provider);
        if (! $connector instanceof ApiAdvertisingConnector) {
            return WriteRefusal::NOT_IMPLEMENTED;
        }

        return match ($connector->withConnection($account->connection)->status()) {
            ConnectorStatus::Connected => null,
            ConnectorStatus::AwaitingCredentials => WriteRefusal::AWAITING_CREDENTIALS,
            default => WriteRefusal::NOT_CONNECTED,
        };
    }

    private function connector(ExternalAccount $account): ApiAdvertisingConnector
    {
        $connector = $this->connectors->get((string) $account->provider);
        assert($connector instanceof ApiAdvertisingConnector);

        return $connector->withConnection($account->connection);
    }

    /**
     * @param  list<string>  $selected
     * @return array<string, mixed>
     */
    private function describe(User $user, WriteLevel $level, Model $entity, ?ExternalCampaign $parent, ?ExternalAccount $account, array $selected, ?string $parentId): array
    {
        $provider = (string) $entity->getAttribute('provider');
        $adapter = $this->adapters->for($provider);
        $actions = [];
        foreach (WriteAction::cases() as $action) {
            $refusal = $this->refusal($user, $provider, $level, $action, $account, $selected, (bool) ($entity->getAttribute('is_demo') ?? false));
            $actions[$action->value] = $refusal ?? 'available';
        }

        return [
            'id' => (string) $entity->getKey(),
            'level' => $level->value,
            'parent_id' => $parentId,
            'provider' => $provider,
            'external_id' => (string) $entity->getAttribute('external_id'),
            'name' => $entity->getAttribute('name'),
            'status' => $entity->getAttribute('status'),
            'daily_budget' => $entity->getAttribute('daily_budget') !== null ? (float) $entity->getAttribute('daily_budget') : null,
            'lifetime_budget' => $entity->getAttribute('lifetime_budget') !== null ? (float) $entity->getAttribute('lifetime_budget') : null,
            'currency' => $entity->getAttribute('currency') ?? $account?->currency,
            'bid_strategy' => $entity->getAttribute('bid_strategy'),
            'account' => $account ? ['id' => (string) $account->id, 'name' => $account->name, 'external_id' => $account->external_id] : null,
            'actions' => $actions,
            'budget_kinds' => $adapter?->budgetKinds($level) ?? [],
            'bid_strategies' => $adapter?->bidStrategies($level) ?? [],
            'optimization_goals' => $level === WriteLevel::Campaign ? ($adapter?->optimizationGoals() ?? []) : [],
            'placement_families' => $level === WriteLevel::AdSet ? ($adapter?->placementFamilies() ?? []) : [],
            'targeting' => $level === WriteLevel::AdSet ? $entity->getAttribute('targeting') : null,
            'destination_url' => $level === WriteLevel::Ad ? $entity->getAttribute('destination_url') : null,
        ];
    }

    /**
     * The creatives an ad can be bound to, per platform: this project's own, with a platform id.
     *
     * @param  list<string>  $providers
     * @return array<string, list<array<string, mixed>>>
     */
    /**
     * LAUNCH-001 — the launcher reads the same account states and creative options the control panel does.
     *
     * Public wrappers over the two private builders so a launch plan can never disagree with a campaign's own
     * control tab about which account may be written to or which creative may be bound.
     *
     * @return list<array<string, mixed>>
     */
    public function accountOptions(User $user, string $projectId): array
    {
        return $this->createOptions($user, $projectId);
    }

    /**
     * META-PAGES-001 — the Facebook Pages the connected Meta user manages (`pages_show_list`), with the public figures a person
     * needs to tell them apart (`pages_read_engagement`): picture, category, followers. Read live from Meta on every call, for
     * an account selected for this project only. The chosen page is the identity a Meta ad is published under.
     *
     * @return array{ok: bool, pages: list<array<string, mixed>>, message: ?string}
     */
    /**
     * LAUNCH-IDENTITY-001 — the TikTok profiles a new ad can be published under, read live from TikTok (`identity/get/`) for one
     * TikTok ad account of this project: the linked TikTok account (TT_USER), the ones authorised to its Business Center
     * (BC_AUTH_TT, asked with the advertiser's owner Business Center) and authorised creators (AUTH_CODE). A type TikTok refuses
     * costs only that type.
     *
     * @return array{ok: bool, identities: list<array{type: string, id: string, bc: ?string, name: ?string, avatar: ?string}>, message: ?string}
     */
    public function tiktokIdentities(string $projectId, string $accountId): array
    {
        $account = ExternalAccount::query()->with('connection')->find($accountId);
        $refusal = $this->accountRefusal($account, BoundAccountVisibility::activeAccountIds($projectId));
        if ($refusal !== null || $account === null || $account->provider !== 'tiktok') {
            return ['ok' => false, 'identities' => [], 'message' => $refusal !== null ? $this->refusalText($refusal) : 'That is not a TikTok ad account of this project.'];
        }

        $connector = $this->connector($account);
        $advertiser = (string) $account->external_id;
        $info = $connector->providerRequest()->get($connector->providerUrl('advertiser/info/'), [
            'advertiser_ids' => json_encode([$advertiser], JSON_THROW_ON_ERROR),
            'fields' => json_encode(['advertiser_id', 'owner_bc_id'], JSON_THROW_ON_ERROR),
        ]);
        $ownerBc = PlatformHttp::succeeded($info) ? ((($info->json() ?? [])['data']['list'][0]['owner_bc_id'] ?? null)) : null;
        $ownerBc = is_scalar($ownerBc) && (string) $ownerBc !== '' ? (string) $ownerBc : null;

        $found = [];
        $reasons = [];
        foreach (['TT_USER', 'BC_AUTH_TT', 'AUTH_CODE'] as $type) {
            if ($type === 'BC_AUTH_TT' && $ownerBc === null) {
                continue;
            }
            $response = $connector->providerRequest()->get($connector->providerUrl('identity/get/'), array_filter([
                'advertiser_id' => $advertiser,
                'identity_type' => $type,
                'identity_authorized_bc_id' => $type === 'BC_AUTH_TT' ? $ownerBc : null,
                'page_size' => 100,
            ], static fn ($v) => $v !== null));
            if (! PlatformHttp::succeeded($response)) {
                $reasons[] = PlatformHttp::reason($response);

                continue;
            }
            foreach ((array) ((($response->json() ?? [])['data']['identity_list']) ?? []) as $row) {
                if (! is_array($row) || ! is_scalar($row['identity_id'] ?? null) || (string) $row['identity_id'] === '') {
                    continue;
                }
                $avatar = $row['profile_image'] ?? $row['avatar_url'] ?? null;
                $bc = $row['identity_authorized_bc_id'] ?? ($type === 'BC_AUTH_TT' ? $ownerBc : null);
                $found[] = [
                    'type' => is_string($row['identity_type'] ?? null) ? $row['identity_type'] : $type,
                    'id' => (string) $row['identity_id'],
                    'bc' => is_scalar($bc) && (string) $bc !== '' ? (string) $bc : null,
                    'name' => is_string($row['display_name'] ?? null) && $row['display_name'] !== '' ? $row['display_name'] : null,
                    'avatar' => is_string($avatar) && str_starts_with($avatar, 'https://') ? $avatar : null,
                ];
            }
        }

        return [
            'ok' => $found !== [] || $reasons === [],
            'identities' => $found,
            'message' => $found === [] ? (ProviderErrorText::forStorage($reasons[0] ?? null) ?? 'TikTok returned no profile for this ad account. Link a TikTok account to it in TikTok Business Center.') : null,
        ];
    }

    /**
     * LAUNCH-IDENTITY-001 — the posts of one TikTok profile a Spark ad can run (`identity/video/get/`), with each post's still and
     * length as TikTok names them. A post is never composed or guessed: a row without its own id is left out.
     *
     * @param  array{type: string, id: string, bc?: ?string}  $identity
     * @return array{ok: bool, posts: list<array{item_id: string, text: ?string, poster: ?string, duration: ?float}>, message: ?string}
     */
    public function tiktokPosts(string $projectId, string $accountId, array $identity): array
    {
        $account = ExternalAccount::query()->with('connection')->find($accountId);
        $refusal = $this->accountRefusal($account, BoundAccountVisibility::activeAccountIds($projectId));
        if ($refusal !== null || $account === null || $account->provider !== 'tiktok') {
            return ['ok' => false, 'posts' => [], 'message' => $refusal !== null ? $this->refusalText($refusal) : 'That is not a TikTok ad account of this project.'];
        }

        $connector = $this->connector($account);
        $response = $connector->providerRequest()->get($connector->providerUrl('identity/video/get/'), array_filter([
            'advertiser_id' => (string) $account->external_id,
            'identity_type' => $identity['type'],
            'identity_id' => $identity['id'],
            'identity_authorized_bc_id' => $identity['bc'] ?? null,
        ], static fn ($v) => $v !== null && $v !== ''));
        if (! PlatformHttp::succeeded($response)) {
            return ['ok' => false, 'posts' => [], 'message' => ProviderErrorText::forStorage(PlatformHttp::reason($response)) ?? 'TikTok did not return this profile\'s posts.'];
        }

        $data = (array) ((($response->json() ?? [])['data']) ?? []);
        $posts = [];
        foreach ((array) ($data['video_list'] ?? $data['list'] ?? []) as $row) {
            if (! is_array($row) || ! is_scalar($row['item_id'] ?? null) || (string) $row['item_id'] === '') {
                continue;
            }
            $media = TikTokConnector::sparkMedia($row);
            $text = $row['text'] ?? $row['item_text'] ?? null;
            $posts[] = [
                'item_id' => (string) $row['item_id'],
                'text' => is_string($text) && $text !== '' ? $text : null,
                'poster' => $media['poster'] ?? null,
                'duration' => $media['duration'] ?? null,
            ];
        }

        return ['ok' => true, 'posts' => $posts, 'message' => $posts === [] ? 'TikTok returned no post for this profile.' : null];
    }

    public function metaPages(string $projectId, string $accountId): array
    {
        $account = ExternalAccount::query()->with('connection')->find($accountId);
        $refusal = $this->accountRefusal($account, BoundAccountVisibility::activeAccountIds($projectId));
        if ($refusal !== null || $account === null || $account->provider !== 'meta') {
            return ['ok' => false, 'pages' => [], 'message' => $refusal !== null ? $this->refusalText($refusal) : 'That is not a Meta ad account of this project.'];
        }

        $connector = $this->connector($account);
        $response = $connector->providerRequest()->get($connector->providerUrl('me/accounts'), [
            'fields' => 'id,name,category,picture.type(small){url},followers_count,fan_count,link',
            'limit' => 100,
        ]);
        if (! PlatformHttp::succeeded($response)) {
            return ['ok' => false, 'pages' => [], 'message' => ProviderErrorText::forStorage(PlatformHttp::reason($response)) ?? 'Meta did not return your pages.'];
        }

        $pages = [];
        foreach ((array) (($response->json() ?? [])['data'] ?? []) as $page) {
            if (! is_array($page) || ! isset($page['id'])) {
                continue;
            }
            $followers = $page['followers_count'] ?? $page['fan_count'] ?? null;
            $pages[] = [
                'id' => (string) $page['id'],
                'name' => (string) ($page['name'] ?? $page['id']),
                'category' => isset($page['category']) ? (string) $page['category'] : null,
                'picture_url' => isset($page['picture']['data']['url']) ? (string) $page['picture']['data']['url'] : null,
                'followers' => is_numeric($followers) ? (int) $followers : null,
                'link' => isset($page['link']) ? (string) $page['link'] : null,
            ];
        }

        return ['ok' => true, 'pages' => $pages, 'message' => null];
    }

    /**
     * @param  list<string>  $providers
     * @return array<string, list<array<string, mixed>>>
     */
    public function creativeOptions(array $providers): array
    {
        return $this->creatives($providers);
    }

    private function creatives(array $providers): array
    {
        $out = [];
        foreach ($providers as $provider) {
            // The picker offers only creatives whose account is selected for this project.
            $out[$provider] = BoundAccountVisibility::apply(ExternalCreative::query(), 'external_creatives')
                ->where('provider', $provider)
                ->whereNotNull('external_creative_id')
                ->orderByDesc('last_active_at')
                ->limit(60)
                ->get(['id', 'name', 'format', 'thumbnail_url', 'external_creative_id', 'cover_path', 'external_account_id'])
                // CREATIVE-PREVIEWS-001 — our copy of the cover; never a Meta/TikTok signed grant.
                // LAUNCH-CREATIVES-PER-ACCOUNT-001 — the account that ran it, so the launcher offers an account only its own content.
                ->map(fn (ExternalCreative $c) => ['id' => (string) $c->id, 'name' => $c->name, 'format' => $c->format, 'thumbnail_url' => CoverCache::displayUrlFor($c->cover_path, $c->thumbnail_url), 'account_id' => $c->external_account_id !== null ? (string) $c->external_account_id : null])
                ->values()->all();
        }

        return $out;
    }

    /** @return list<array<string, mixed>> */
    private function createOptions(User $user, string $projectId): array
    {
        $selected = BoundAccountVisibility::activeAccountIds($projectId);
        if ($selected === []) {
            return [];
        }

        return ExternalAccount::query()->whereIn('id', $selected)->with('connection')->orderBy('provider')->orderBy('name')->get()
            ->map(fn (ExternalAccount $a) => [
                'id' => (string) $a->id,
                'provider' => $a->provider,
                'name' => $a->name,
                'currency' => $a->currency,
                'state' => $this->createRefusal($user, $projectId, $a, false) ?? 'available',
                'launch_permitted' => $user->hasPermission(WriteCapabilityRegistry::CAPABILITIES['publish']),
                'objectives' => $this->adapters->for((string) $a->provider)?->objectives() ?? [],
            ])->values()->all();
    }

    /**
     * @param  array<string, mixed>  $before
     * @param  array<string, mixed>  $after
     */
    private function record(UnifiedCampaign $campaign, WriteOutcome $outcome, array $before, array $after, string $confirmedAction = 'campaign.provider_write'): void
    {
        $this->audit->log(
            action: $outcome->ok ? $confirmedAction : 'campaign.provider_write_refused',
            entityType: UnifiedCampaign::class,
            entityId: (string) $campaign->id,
            before: $before,
            after: $after + ['provider_request_id' => $outcome->requestId, 'new_external_id' => $outcome->newExternalId],
            reason: $outcome->ok ? null : $outcome->message,
        );
    }

    private function refusalText(string $refusal): string
    {
        return match ($refusal) {
            WriteRefusal::PROVIDER_UNSUPPORTED => 'The platform does not allow this change through its API.',
            WriteRefusal::NOT_IMPLEMENTED => 'CampaignsHub does not perform this change on this platform yet.',
            WriteRefusal::AWAITING_CREDENTIALS => 'This platform is awaiting its app credentials on this installation.',
            WriteRefusal::NOT_CONNECTED => 'The ad account’s connection is not authorised — reconnect it in Integrations.',
            WriteRefusal::ACCOUNT_NOT_SELECTED => 'This ad account is not selected for this project.',
            WriteRefusal::NO_PERMISSION => 'You do not have the permission this change needs.',
            'demo' => 'Demo data exists on no platform — there is nothing to change.',
            default => 'This change is not available.',
        };
    }

    /**
     * SPEND-CAP-KIND-001 — null when the write may go ahead; otherwise why it would change the budget's TYPE.
     *
     * @param  array<string, mixed>  $input
     */
    private function budgetKindConflict(Model $entity, WriteAction $action, array $input): ?string
    {
        if ($action !== WriteAction::Budget || (string) $entity->getAttribute('provider') !== 'tiktok') {
            return null;
        }
        $lifetime = isset($input['lifetime_budget']);
        if ($lifetime && $entity->getAttribute('daily_budget') !== null) {
            return 'This TikTok object keeps a DAILY budget. A total (lifetime) amount would overwrite it, so nothing was changed. Change the daily budget instead, or switch the budget type on TikTok itself.';
        }
        if (! $lifetime && $entity->getAttribute('lifetime_budget') !== null) {
            return 'This TikTok object keeps a TOTAL (lifetime) budget. A daily amount would overwrite it, so nothing was changed. Change the total budget instead, or switch the budget type on TikTok itself.';
        }

        return null;
    }
}
