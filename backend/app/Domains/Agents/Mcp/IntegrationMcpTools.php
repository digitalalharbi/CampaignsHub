<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;

/**
 * MCP-INTEGRATIONS-001 — what is connected, and a sync, from the conversation.
 *
 * `get_integrations` reads the project integrations page's own answer (`/projects/{id}/integrations/platforms`): per platform the
 * connections, the ad accounts the project reads, the campaigns found, and the last sync with its status and error — the same
 * picture the page draws, never a figure of its own. `sync_integration` asks for ONE account's sync through the page's «زامن» route,
 * previewed first and sent once with the preview's token; only a token made to decide holds it. A sync reads from the platform and
 * changes nothing there.
 */
final class IntegrationMcpTools
{
    public const GET = 'get_integrations';

    public const SYNC = 'sync_integration';

    private const ID = '/^[0-9A-Za-z-]{1,64}$/';

    public function __construct(private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::GET, self::SYNC], true);
    }

    public static function allows(User $user, string $tool): bool
    {
        return match ($tool) {
            self::GET => $user->hasPermission('integrations.view'),
            self::SYNC => $user->hasPermission('integrations.connect'),
            default => false,
        };
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];
        $obj = static fn (array $props, array $required) => ['type' => 'object', 'properties' => $props, 'required' => $required, 'additionalProperties' => false];

        return [
            ['name' => self::GET, 'description' => 'What the project has connected, platform by platform: connections and their state, the ad accounts the project reads (each with its id), campaigns found, and the last sync with its status and error. Read it before saying a platform is fine or stuck, and to find the account id sync_integration needs.', 'inputSchema' => $obj(['project_id' => $project], ['project_id'])],
            [
                'name' => self::SYNC,
                'description' => 'Ask for one ad account\'s data to be read again from its platform, as the «زامن» button does. Reads only; nothing on the platform changes. Call it first WITHOUT confirm_token: that changes nothing and answers exactly what would be sent and a confirm_token. Show it to the person; once they approve, call again with the same values and the token.',
                'inputSchema' => $obj([
                    'project_id' => $project,
                    'external_account_id' => ['type' => 'string', 'description' => 'The ad account\'s id from get_integrations.'],
                    'from' => ['type' => 'string', 'description' => 'Optional first day (YYYY-MM-DD).'],
                    'to' => ['type' => 'string', 'description' => 'Optional last day (YYYY-MM-DD).'],
                    'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
                ], ['project_id', 'external_account_id']),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        if (preg_match(self::ID, (string) ($args['project_id'] ?? '')) !== 1) {
            return ['error' => $name.' needs project_id.'];
        }
        if ($name === self::SYNC) {
            $def = ['POST', 'projects/{project_id}/sync-runs', 'integrations.connect', ['external_account_id', 'from', 'to']];

            return $this->routes->run($user, 'integration_sync', 'sync', $def, null, [], $args);
        }
        $res = $this->api->call($user, 'GET', 'api/v1/projects/'.$args['project_id'].'/integrations/platforms');
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }

        return ConfirmedRoutes::slim($res['body']['data'] ?? null, ['platforms', 'accounts', 'summary']) ?? [];
    }
}
