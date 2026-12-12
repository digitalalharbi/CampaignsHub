<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Audit\AuditLogger;
use App\Domains\Tenancy\Context\TenantContext;
use App\Models\User;
use Illuminate\Support\Facades\Cache;

/**
 * MCP-WORKSPACE-001 / MCP-REPORTS-001 — one of the product's own routes, previewed, approved in the conversation, then sent once.
 *
 * The tools hand over a fixed action list: method, route, the permission the page asks, the fields the conversation may fill and
 * any value the tool adds itself. The route's `{name}` parts are filled from the named arguments and nothing else (an id, never a
 * path); a field outside the list is dropped. Nothing is written here: `InternalApi` runs the route as the person, so the page's
 * permissions, plan limits, validation, audit and notices answer exactly as on the page.
 *
 * Without `confirm_token` the call changes nothing: it reads the record as it stands (where the action has one), says exactly what
 * would be sent and returns a token. With the token it sends. The token is an HMAC of the workspace, the scope, the action, the route
 * as filled, every value, the record as read and the time it was issued; it lasts 30 minutes and is spent once (a second send
 * answers what the first did), so it cannot send another change, the same change in another workspace, or after the record moved.
 */
final class ConfirmedRoutes
{
    private const TOKEN_MINUTES = 30;

    private const ID = '/^[0-9A-Za-z-]{1,64}$/';

    /** Fields that are switches on the report routes (never text). */
    private const SWITCHES = ['clear_expiry', 'allow_download', 'hide_spend', 'hide_revenue', 'hide_campaign_names', 'watermark', 'follow_accounts', 'campaign_breakdown', 'results_off'];

    public function __construct(private readonly InternalApi $api, private readonly TenantContext $tenants, private readonly AuditLogger $audit) {}

    /**
     * @param  array{0: string, 1: string, 2: string, 3: list<string>, 4?: array<string, mixed>}  $def  method, route, permission, fields, fixed
     * @param  array{0: string, 1?: string}|null  $show  where the record is read (a route, and the argument to pick a row by from a list)
     * @param  list<string>  $keep  the record's fields a person reads on the page
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $scope, string $action, array $def, ?array $show, array $keep, array $args): array
    {
        [$method, $route, $permission, $fields] = $def;
        // MCP-FULL-001 — the full-control tools name no permission: the route they run asks its own.
        if ($permission !== '' && ! $user->hasPermission($permission)) {
            return ['error' => 'This person cannot do that on the page, so it is not offered here.'];
        }

        $uri = $this->fill($action, $route, $args);
        if (is_array($uri)) {
            return $uri;
        }
        $body = array_intersect_key($args, array_flip($fields));
        // A client may send a switch as the word "true"/"false"; the page's routes validate real booleans.
        foreach (self::SWITCHES as $key) {
            if (isset($body[$key]) && is_string($body[$key]) && in_array(strtolower($body[$key]), ['true', 'false'], true)) {
                $body[$key] = strtolower($body[$key]) === 'true';
            }
        }
        ksort($body);

        $now = null;
        if ($show !== null) {
            $path = $this->fill($action, $show[0], $args);
            if (is_array($path)) {
                return $path;
            }
            $now = $this->current($user, $path, isset($show[1]) ? (string) ($args[$show[1]] ?? '') : null, $keep);
            if (isset($now['error'])) {
                return $now;
            }
        }
        $state = $now === null ? '' : hash('sha256', (string) json_encode($now));
        $tenantId = (string) $this->tenants->tenantId();

        $token = trim((string) ($args['confirm_token'] ?? ''));
        if ($token === '') {
            $issued = (string) now()->getTimestamp();

            return [
                'preview' => true,
                'action' => $action,
                'will_send' => [$method => $uri, 'values' => $body],
                'record_now' => $now,
                'confirm_token' => $issued.'.'.$this->sign($scope, $tenantId, $action, $uri, $body, $state, $issued),
                'note' => 'Nothing has changed. Show this to the person; call again with the same values and confirm_token once they approve.',
            ];
        }

        [$issued, $mac] = array_pad(explode('.', $token, 2), 2, '');
        if (! ctype_digit($issued) || (int) $issued < now()->subMinutes(self::TOKEN_MINUTES)->getTimestamp()) {
            return ['error' => 'This confirm_token has expired. Ask for a new preview.'];
        }
        if (! hash_equals($this->sign($scope, $tenantId, $action, $uri, $body, $state, $issued), $mac)) {
            return ['error' => 'This confirm_token is for another change, or the record changed since the preview. Ask for a new preview.'];
        }

        $spent = "mcp-{$scope}:".hash('sha256', $tenantId.'|'.$token);
        $earlier = Cache::get($spent);
        if (is_array($earlier)) {
            return $earlier + ['already_done' => true];
        }

        $fixed = [];
        foreach ($def[4] ?? [] as $key => $value) {
            // A value the tool adds from the record it read (`@record.name`), never one the conversation wrote.
            $fixed[$key] = is_string($value) && str_starts_with($value, '@record.') ? ($now[substr($value, 8)] ?? null) : $value;
        }
        $res = $this->api->call($user, $method, $uri, $body + $fixed);
        if ($res['status'] < 200 || $res['status'] >= 300) {
            return self::refusal($res);
        }

        $out = ['done' => true, 'action' => $action, 'result' => self::slim($res['body']['data'] ?? null, $keep), 'message' => $res['body']['message'] ?? null];
        Cache::put($spent, $out, now()->addMinutes(self::TOKEN_MINUTES + 5));
        $this->audit->log(action: "mcp.{$scope}.changed", entityType: 'mcp_tool', entityId: $action, after: ['action' => $action, 'route' => $route, 'fields' => array_keys($body)]);

        return $out;
    }

    /**
     * The fields a person reads on the page, not the whole resource. A link's raw token is never among them.
     *
     * @param  list<string>  $keep
     * @return array<string, mixed>|null
     */
    public static function slim(mixed $data, array $keep): ?array
    {
        if (! is_array($data)) {
            return null;
        }
        // MCP-FULL-001 — the whole answer of any action, with anything secret-looking hidden.
        if ($keep === ['*']) {
            return ActionMcpTools::redact($data);
        }

        return array_intersect_key($data, array_flip(array_diff($keep, ['token', 'token_encrypted', 'password', 'password_hash'])));
    }

    /**
     * The page's own answer when it refused: its status, message and the fields it named, never a stack.
     *
     * @param  array{status: int, body: mixed}  $res
     * @return array<string, mixed>
     */
    public static function refusal(array $res): array
    {
        $body = is_array($res['body']) ? $res['body'] : [];

        return ['error' => match (true) {
            $res['status'] === 403 => 'Refused: this person cannot do that in this workspace.',
            $res['status'] === 404 => 'No such record in this workspace, or this person cannot reach it.',
            $res['status'] === 402 => 'The workspace\'s plan limit is reached.',
            $res['status'] === 429 => 'Too many changes in a minute; try again shortly.',
            default => (string) ($body['message'] ?? 'The product could not complete this.'),
        }, 'status' => $res['status']] + (isset($body['errors']) && is_array($body['errors']) ? ['fields' => $body['errors']] : []);
    }

    /**
     * The route with its `{name}` parts filled from those arguments, each an id; an error when one is missing or is not an id.
     *
     * @param  array<string, mixed>  $args
     * @return string|array{error: string}
     */
    private function fill(string $action, string $route, array $args): string|array
    {
        $missing = null;
        $filled = preg_replace_callback('/\{([A-Za-z_]+)\}/', function (array $m) use ($args, &$missing): string {
            $value = trim((string) ($args[$m[1]] ?? ''));
            if (preg_match(self::ID, $value) !== 1) {
                $missing ??= $m[1];

                return '';
            }

            return $value;
        }, $route);

        return $missing !== null ? ['error' => "{$action} needs {$missing}."] : 'api/v1/'.$filled;
    }

    /**
     * @param  list<string>  $keep
     * @return array<string, mixed>
     */
    private function current(User $user, string $path, ?string $pick, array $keep): array
    {
        $res = $this->api->call($user, 'GET', $path);
        if ($res['status'] !== 200) {
            return self::refusal($res);
        }
        $data = $res['body']['data'] ?? null;
        if ($pick !== null) {
            $data = collect(is_array($data) ? $data : [])->first(static fn ($row): bool => is_array($row) && (string) ($row['id'] ?? '') === $pick);
            if ($data === null) {
                return ['error' => 'No such record in this workspace, or this person cannot reach it.'];
            }
        }

        return self::slim($data, $keep) ?? [];
    }

    /** @param  array<string, mixed>  $body */
    private function sign(string $scope, string $tenantId, string $action, string $uri, array $body, string $state, string $issued): string
    {
        return hash_hmac('sha256', (string) json_encode([$tenantId, $action, $uri, $body, $state, $issued]), "mcp-{$scope}:".config('app.key'));
    }
}
