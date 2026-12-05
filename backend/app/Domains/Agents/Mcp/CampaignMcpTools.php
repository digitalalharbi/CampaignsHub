<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Support\ExecutionGate;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Models\User;

/**
 * MCP-PARITY-001 — what the campaign page, the integrations page and the alerts page do, from the conversation.
 * Owner 2026-12-05: «Functional Parity كاملة بين النظام وMCP».
 *
 * Nothing is written here. Reads are the pages' own GET routes. Every change is one of the product's own routes, previewed and sent
 * once through `ConfirmedRoutes` (the same engine as the workspace, budget and report tools), so the page's validation (the
 * platform's own bid strategies, budget kinds, placements, the https landing page), its permissions, the capability registry, the
 * audit rows and the platform read-back answer exactly as when a person presses the button.
 *
 * Two rules stay on top of that and are not the person's to waive from here:
 *  - a platform that is not switched on for execution (`agents.execute_providers`) is refused before the preview, with the reason;
 *    the Owner's reversible test per platform decides that, not a tool.
 *  - nothing is removed: archive and delete are not offered, and a new campaign is created PAUSED (switching it on is the launch
 *    plan's own step, which shows the spend and asks for the person's acknowledgement).
 */
final class CampaignMcpTools
{
    public const WRITE_OPTIONS = 'get_campaign_write_options';

    public const CHANGE = 'change_campaign';

    public const CREATE = 'create_provider_campaign';

    public const INTEGRATIONS = 'list_integrations';

    public const SYNC_RUNS = 'list_sync_runs';

    public const CHANGE_INTEGRATION = 'change_integration';

    public const ALERTS = 'list_alerts';

    public const CHANGE_ALERT = 'change_alert';

    private const P = 'projects/{project_id}';

    /** Every write the page offers except removing: archive and delete are left out on purpose. */
    public const CAMPAIGN_ACTIONS = ['pause', 'resume', 'rename', 'budget', 'schedule', 'bid_strategy', 'targeting', 'placements', 'creative', 'destination', 'create_ad_set', 'create_ad', 'duplicate'];

    private const LEVELS = ['campaign', 'ad_set', 'ad'];

    private const CHANGE_FIELDS = [
        'level', 'entity_id', 'action', 'name', 'daily_budget', 'lifetime_budget', 'starts_at', 'ends_at', 'strategy', 'bid_amount',
        'countries', 'age_min', 'age_max', 'genders', 'mode', 'platforms', 'creative_id', 'url', 'optimization_goal',
        'ad_text', 'call_to_action', 'headlines', 'descriptions',
    ];

    private const ALERT_ACTIONS = [
        'resolve' => ['POST', 'alerts/events/{alert_id}/resolve', ['note']],
        'snooze' => ['POST', 'alerts/events/{alert_id}/snooze', ['minutes']],
        'note' => ['POST', 'alerts/events/{alert_id}/note', ['note']],
        'assign' => ['POST', 'alerts/events/{alert_id}/assign', ['owner_id', 'note']],
    ];

    private const INTEGRATION_ACTIONS = [
        'sync_account' => ['POST', self::P.'/sync-runs', 'integrations.connect', ['external_account_id', 'from', 'to']],
        'sync_binding' => ['POST', self::P.'/integrations/bindings/{binding_id}/sync', 'integrations.view', []],
    ];

    private const KEEP = [
        'ok', 'level', 'action', 'refusal', 'message', 'mirror', 'request_id', 'id', 'name', 'status', 'provider', 'external_id',
        'state', 'severity', 'title', 'summary', 'finished_at', 'started_at', 'rows', 'error', 'external_account_id',
    ];

    public function __construct(private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::WRITE_OPTIONS, self::CHANGE, self::CREATE, self::INTEGRATIONS, self::SYNC_RUNS, self::CHANGE_INTEGRATION, self::ALERTS, self::CHANGE_ALERT], true);
    }

    public static function isWrite(string $name): bool
    {
        return in_array($name, [self::CHANGE, self::CREATE, self::CHANGE_INTEGRATION, self::CHANGE_ALERT], true);
    }

    /** Listed for a person who may do it on the page. */
    public static function allows(User $user, string $tool): bool
    {
        return match ($tool) {
            self::WRITE_OPTIONS => $user->hasPermission('campaigns.view'),
            self::CHANGE => $user->hasPermission('campaigns.update') || $user->hasPermission('campaigns.pause') || $user->hasPermission('campaigns.budget.change'),
            self::CREATE => $user->hasPermission('campaigns.create'),
            self::INTEGRATIONS, self::SYNC_RUNS => $user->hasPermission('integrations.view') || $user->hasPermission('analytics.view'),
            self::CHANGE_INTEGRATION => $user->hasPermission('integrations.connect') || $user->hasPermission('integrations.view'),
            self::ALERTS => $user->hasPermission('alerts.view'),
            self::CHANGE_ALERT => $user->hasPermission('alerts.manage'),
            default => false,
        };
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];
        $obj = static fn (array $props, array $required) => ['type' => 'object', 'properties' => $props, 'required' => $required, 'additionalProperties' => false];
        $strings = ['type' => 'array', 'items' => ['type' => 'string']];

        return [
            ['name' => self::WRITE_OPTIONS, 'description' => 'For one campaign: every campaign, ad set and ad on each platform, what can be done to each (rename, budget, schedule, bid strategy, targeting, placements, creative, landing page, new ad set or ad, duplicate), the platform\'s own bid strategies, budget kinds, optimisation goals and placement families, and whether that platform is switched on to carry changes out. Read it before change_campaign. Changes nothing.', 'inputSchema' => $obj(['project_id' => $project, 'campaign_id' => ['type' => 'string', 'description' => 'The campaign\'s id from list_campaigns.']], ['project_id', 'campaign_id'])],
            [
                'name' => self::CHANGE,
                'description' => 'Change a campaign, ad set or ad on its platform through the campaign page\'s own logic: pause, resume, rename, budget (daily or lifetime), schedule, bid_strategy, targeting (countries, age, gender), placements, creative (bind an existing one), destination (landing page, https), create_ad_set, create_ad, duplicate. Removing (archive, delete) is not offered. Call it first WITHOUT confirm_token: that changes nothing, answers what would be sent and which platform will carry it out, and returns a confirm_token. Show that to the person; once they approve, call again with the same values and the token. The answer says whether the platform confirmed it. A platform that is not switched on for execution refuses before the preview.',
                'inputSchema' => $obj([
                    'project_id' => $project, 'campaign_id' => ['type' => 'string', 'description' => 'From list_campaigns.'],
                    'level' => ['type' => 'string', 'enum' => self::LEVELS], 'entity_id' => ['type' => 'string', 'description' => 'The campaign / ad set / ad id from get_campaign_write_options.'],
                    'action' => ['type' => 'string', 'enum' => self::CAMPAIGN_ACTIONS],
                    'name' => ['type' => 'string'], 'daily_budget' => ['type' => 'number'], 'lifetime_budget' => ['type' => 'number'],
                    'starts_at' => ['type' => 'string'], 'ends_at' => ['type' => 'string'],
                    'strategy' => ['type' => 'string', 'description' => 'One of the platform\'s own bid strategies from get_campaign_write_options.'], 'bid_amount' => ['type' => 'number'],
                    'countries' => $strings + ['description' => 'Two-letter codes, e.g. ["SA"].'], 'age_min' => ['type' => 'integer'], 'age_max' => ['type' => 'integer'],
                    'genders' => ['type' => 'string', 'enum' => ['all', 'male', 'female']],
                    'mode' => ['type' => 'string', 'enum' => ['automatic', 'custom'], 'description' => 'Placements.'], 'platforms' => $strings + ['description' => 'Placement families, when mode is custom.'],
                    'creative_id' => ['type' => 'string', 'description' => 'A synced creative of this project on that platform.'], 'url' => ['type' => 'string', 'description' => 'https landing page.'],
                    'optimization_goal' => ['type' => 'string'], 'ad_text' => ['type' => 'string'], 'call_to_action' => ['type' => 'string'],
                    'headlines' => $strings, 'descriptions' => $strings,
                    'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
                ], ['project_id', 'campaign_id', 'level', 'entity_id', 'action']),
            ],
            [
                'name' => self::CREATE,
                'description' => 'Create a new campaign on one ad account of the project, PAUSED (nothing is spent). Switching campaigns on, with their ad sets, ads and daily spend, is draft_launch_plan and publish_launch_plan. Call it first WITHOUT confirm_token for the preview, then with it once the person approves.',
                'inputSchema' => $obj([
                    'project_id' => $project, 'campaign_id' => ['type' => 'string', 'description' => 'The unified campaign it belongs to, from list_campaigns.'],
                    'external_account_id' => ['type' => 'string', 'description' => 'From get_launch_options.'], 'objective' => ['type' => 'string', 'description' => 'One of that platform\'s objectives from get_launch_options.'],
                    'daily_budget' => ['type' => 'number'], 'confirm_token' => ['type' => 'string'],
                ], ['project_id', 'campaign_id', 'external_account_id', 'objective']),
            ],
            ['name' => self::INTEGRATIONS, 'description' => 'The project\'s integrations by platform: what is connected, which accounts are bound, their state and last sync.', 'inputSchema' => $obj(['project_id' => $project], ['project_id'])],
            ['name' => self::SYNC_RUNS, 'description' => 'What the sync pipeline ran for this project, newest first: account, provider, state, rows and the error when one failed.', 'inputSchema' => $obj(['project_id' => $project], ['project_id'])],
            [
                'name' => self::CHANGE_INTEGRATION,
                'description' => 'Sync now: sync_account (an ad account of the project, optionally for a date range) or sync_binding (one binding). Nothing is connected, reconnected or removed from here: a sign-in is the person\'s own, on the platform. Preview first without confirm_token, then with it once the person approves.',
                'inputSchema' => $obj([
                    'project_id' => $project, 'action' => ['type' => 'string', 'enum' => array_keys(self::INTEGRATION_ACTIONS)],
                    'external_account_id' => ['type' => 'string'], 'binding_id' => ['type' => 'string'],
                    'from' => ['type' => 'string', 'description' => 'YYYY-MM-DD'], 'to' => ['type' => 'string', 'description' => 'YYYY-MM-DD'],
                    'confirm_token' => ['type' => 'string'],
                ], ['project_id', 'action']),
            ],
            ['name' => self::ALERTS, 'description' => 'The alerts of a project, newest first, with their state, severity and owner.', 'inputSchema' => $obj(['project_id' => $project, 'status' => ['type' => 'string', 'description' => 'open, resolved or snoozed; leave out for all.']], ['project_id'])],
            [
                'name' => self::CHANGE_ALERT,
                'description' => 'Act on one alert: resolve, snooze (minutes), note, or assign (owner_id). Preview first without confirm_token, then with it once the person approves.',
                'inputSchema' => $obj([
                    'project_id' => $project, 'alert_id' => ['type' => 'string', 'description' => 'From list_alerts.'], 'action' => ['type' => 'string', 'enum' => array_keys(self::ALERT_ACTIONS)],
                    'note' => ['type' => 'string'], 'minutes' => ['type' => 'integer'], 'owner_id' => ['type' => 'integer'], 'confirm_token' => ['type' => 'string'],
                ], ['project_id', 'alert_id', 'action']),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        return match ($name) {
            self::CHANGE => $this->change($user, $args),
            self::CREATE => $this->create($user, $args),
            self::CHANGE_INTEGRATION => $this->integration($user, $args),
            self::CHANGE_ALERT => $this->alert($user, $args),
            default => $this->read($user, $name, $args),
        };
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function change(User $user, array $args): array
    {
        $action = (string) ($args['action'] ?? '');
        $level = (string) ($args['level'] ?? '');
        if (! in_array($action, self::CAMPAIGN_ACTIONS, true) || ! in_array($level, self::LEVELS, true)) {
            return ['error' => 'action must be one of: '.implode(', ', self::CAMPAIGN_ACTIONS).'; level one of: '.implode(', ', self::LEVELS).'. Removing is not offered.'];
        }
        $provider = $this->providerOf((string) ($args['project_id'] ?? ''), (string) ($args['campaign_id'] ?? ''), $level, (string) ($args['entity_id'] ?? ''));
        if ($provider === null) {
            return ['error' => 'No such campaign, ad set or ad in this project (entity_id is the id from get_campaign_write_options).'];
        }
        $gate = ExecutionGate::state($provider);
        if (! $gate['can_execute']) {
            return ['error' => 'Not carried out: '.$gate['note'], 'execution' => $gate];
        }

        $def = ['POST', self::P.'/campaigns/{campaign_id}/provider-writes', 'campaigns.update', self::CHANGE_FIELDS];
        $out = $this->routes->run($user, 'campaign', 'campaign_'.$action, $def, null, self::KEEP, $args);

        return $out + ['execution' => $gate];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function create(User $user, array $args): array
    {
        $account = ExternalAccount::withoutGlobalScopes()->whereKey((string) ($args['external_account_id'] ?? ''))->first();
        if ($account === null) {
            return ['error' => 'No such ad account (external_account_id is from get_launch_options).'];
        }
        $gate = ExecutionGate::state((string) $account->provider);
        if (! $gate['can_execute']) {
            return ['error' => 'Not created: '.$gate['note'], 'execution' => $gate];
        }
        // Created paused, always: the fixed value is the tool's, never the conversation's.
        $def = ['POST', self::P.'/campaigns/{campaign_id}/provider-campaigns', 'campaigns.create', ['external_account_id', 'objective', 'daily_budget'], ['launch' => false]];

        return $this->routes->run($user, 'campaign', 'campaign_create', $def, null, self::KEEP, $args) + ['execution' => $gate];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function integration(User $user, array $args): array
    {
        $action = (string) ($args['action'] ?? '');
        $def = self::INTEGRATION_ACTIONS[$action] ?? null;
        if ($def === null) {
            return ['error' => 'action must be one of: '.implode(', ', array_keys(self::INTEGRATION_ACTIONS)).'.'];
        }
        if ($action === 'sync_account') {
            $account = ExternalAccount::withoutGlobalScopes()->whereKey((string) ($args['external_account_id'] ?? ''))->first();
            if ($account === null) {
                return ['error' => 'No such ad account in this workspace.'];
            }
        }

        return $this->routes->run($user, 'integration', $action, $def, null, self::KEEP, $args);
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function alert(User $user, array $args): array
    {
        $action = (string) ($args['action'] ?? '');
        $def = self::ALERT_ACTIONS[$action] ?? null;
        if ($def === null) {
            return ['error' => 'action must be one of: '.implode(', ', array_keys(self::ALERT_ACTIONS)).'.'];
        }

        return $this->routes->run($user, 'alert', 'alert_'.$action, [$def[0], $def[1], 'alerts.manage', $def[2]], ['alerts/events/{alert_id}'], self::KEEP, $args);
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function read(User $user, string $name, array $args): array
    {
        foreach ($name === self::WRITE_OPTIONS ? ['project_id', 'campaign_id'] : ['project_id'] as $key) {
            if (preg_match('/^[0-9A-Za-z-]{1,64}$/', (string) ($args[$key] ?? '')) !== 1) {
                return ['error' => "{$name} needs {$key}."];
            }
        }
        $p = 'api/v1/projects/'.$args['project_id'];
        $res = match ($name) {
            self::WRITE_OPTIONS => $this->api->call($user, 'GET', $p.'/campaigns/'.$args['campaign_id'].'/provider-writes'),
            self::INTEGRATIONS => $this->api->call($user, 'GET', $p.'/integrations/platforms'),
            self::SYNC_RUNS => $this->api->call($user, 'GET', $p.'/sync-runs'),
            default => $this->api->call($user, 'GET', 'api/v1/alerts/events', array_filter(['project' => $args['project_id'], 'status' => $args['status'] ?? null])),
        };
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }
        $data = $res['body']['data'] ?? $res['body'] ?? [];

        if ($name === self::WRITE_OPTIONS && is_array($data)) {
            $providers = array_values(array_unique(array_filter(array_map(static fn ($e): ?string => is_array($e) ? ($e['provider'] ?? null) : null, self::flatten($data)))));
            $data['execution'] = array_map(static fn (string $p): array => ExecutionGate::state($p), $providers);
        }

        return ['data' => $data];
    }

    /**
     * @param  array<mixed>  $data
     * @return list<mixed>
     */
    private static function flatten(array $data): array
    {
        $out = [];
        array_walk_recursive($data, static function (): void {});
        foreach ($data as $v) {
            if (is_array($v)) {
                $out[] = $v;
                array_push($out, ...self::flatten($v));
            }
        }

        return $out;
    }

    /** The platform the addressed campaign, ad set or ad belongs to, inside this project only. */
    private function providerOf(string $projectId, string $campaignId, string $level, string $entityId): ?string
    {
        if ($projectId === '' || $campaignId === '' || $entityId === '') {
            return null;
        }
        $query = match ($level) {
            'campaign' => ExternalCampaign::withoutGlobalScopes(),
            'ad_set' => ExternalAdSet::withoutGlobalScopes(),
            default => ExternalAd::withoutGlobalScopes(),
        };
        $provider = $query->where('project_id', $projectId)->where('unified_campaign_id', $campaignId)->whereKey($entityId)->value('provider');

        return $provider !== null ? (string) $provider : null;
    }
}
