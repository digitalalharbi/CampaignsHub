<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;
use Illuminate\Routing\Route;
use Illuminate\Routing\Router;

/**
 * MCP-FULL-001 — everything the person can do on the pages, from the conversation (owner 2026-12-12: «كامل قراءة وكتابة
 * وتحكم وفق صلاحيات كل مستخدم»).
 *
 * `find_actions` lists the product's own signed-in routes; `run_action` runs one of them in-process as the person, so the
 * route's permissions, portal, project reach, plan limits, spend caps, validation, audit and notices answer exactly as on the
 * page. A read is answered at once. A change is previewed first and sent once with the preview's token, and only a token made
 * to decide may send it. What is never offered is listed below: sign-in and keys, the platform's own console, payments and
 * subscriptions, mail sending, changes to reports and client links (they keep their own tool and its limits), third-party
 * tool runs and permanent deletion.
 */
final class ActionMcpTools
{
    public const FIND = 'find_actions';

    public const RUN = 'run_action';

    /** First path segment (after api/v1) never offered. */
    private const AREAS_REFUSED = ['admin', 'ai', 'auth', 'client', 'connections', 'contact', 'data-deletion', 'data-requests', 'dev', 'external-tools',
        'health', 'invitations', 'legal', 'mcp', 'me', 'oauth', 'onboarding', 'payments', 'public', 'push', 'ready', 'salla', 'subscriptions', 'support', 'webhooks'];

    /** Anywhere in the path: secrets, sign-in, money movement, files leaving the product. */
    private const WORDS_REFUSED = '#(key|secret|token|password|credential|oauth|two-factor|2fa|session|smtp|provider-settings|pay|checkout|refund|purchase|download|export|/print|shared/)#i';

    /** Changes (not reads) never offered: reports and links, anything that sends mail or a message, and connecting accounts. */
    private const CHANGES_REFUSED = '#(report|share|send|mail|email|connect|influencers-access|/test$)#i';

    private const MAX_CHARS = 60000;

    private const PAGE = 60;

    public function __construct(private readonly Router $router, private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return $name === self::FIND || $name === self::RUN;
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $object = static fn (string $d): array => ['type' => 'object', 'description' => $d];

        return [
            [
                'name' => self::FIND,
                'description' => 'Find anything the product can do: every page action as «METHOD path». Search by word (e.g. campaigns, budget, content, influencers, alerts, settings). Then call run_action with one of them.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'search' => ['type' => 'string', 'description' => 'A word in the path.'],
                    'offset' => ['type' => 'integer'],
                ], 'additionalProperties' => false],
            ],
            [
                'name' => self::RUN,
                'description' => 'Run one action from find_actions as this person, with exactly their permissions. A GET answers at once. Anything else changes nothing until you show the preview to the person and, once they approve, call again with the same values and confirm_token. If it refuses a value, the answer names the field.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'action' => ['type' => 'string', 'description' => 'Exactly as find_actions wrote it, e.g. «GET projects/{project_id}/campaigns».'],
                    'params' => $object('The {name} parts of the path: ids only.'),
                    'values' => $object('Query values for a GET, or the fields to send for a change.'),
                    'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
                ], 'required' => ['action'], 'additionalProperties' => false],
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @param  bool  $mayChange  whether this token was made to decide
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args, bool $mayChange): array
    {
        return $name === self::FIND ? $this->find($args, $mayChange) : $this->perform($user, $args, $mayChange);
    }

    /**
     * Every «METHOD path» that may be offered.
     *
     * @return list<string>
     */
    public function catalogue(): array
    {
        $out = [];
        foreach ($this->router->getRoutes()->getRoutes() as $route) {
            /** @var Route $route */
            $uri = $route->uri();
            if (! str_starts_with($uri, 'api/v1/') || str_contains($uri, '?}') || ! in_array('auth:sanctum', $route->gatherMiddleware(), true)) {
                continue;
            }
            $path = substr($uri, 7);
            foreach (array_diff($route->methods(), ['HEAD', 'OPTIONS', 'DELETE']) as $method) {
                if (self::offered($method, $path)) {
                    $out[] = "{$method} {$path}";
                }
            }
        }
        $out = array_values(array_unique($out));
        sort($out);

        return $out;
    }

    public static function offered(string $method, string $path): bool
    {
        return self::refusal($method, $path) === null;
    }

    /**
     * MCP-COVERAGE-001 — why an action is not offered through `run_action`, or null when it is. The one rule `offered()` has always
     * applied, named so the coverage count can say what each refusal is.
     */
    public static function refusal(string $method, string $path): ?string
    {
        return match (true) {
            $method === 'DELETE' => 'delete_not_offered',
            in_array(explode('/', $path)[0], self::AREAS_REFUSED, true) => 'area_not_offered',
            preg_match(self::WORDS_REFUSED, $path) === 1 => 'secrets_signin_money_or_files',
            $method !== 'GET' && preg_match(self::CHANGES_REFUSED, $path) === 1 => 'dedicated_tool_or_page_only',
            default => null,
        };
    }

    /**
     * MCP-COVERAGE-001 — every signed-in API action of the product and whether the conversation can run it: the register's real count,
     * recomputed from the route table each time, so it cannot drift from the code.
     *
     * @return array{total: int, offered: int, not_offered: array<string, int>, by_area: array<string, array{offered: int, not_offered: int}>}
     */
    public function coverage(): array
    {
        $total = 0;
        $offered = 0;
        $reasons = [];
        $areas = [];
        $seen = [];
        foreach ($this->router->getRoutes()->getRoutes() as $route) {
            /** @var Route $route */
            $uri = $route->uri();
            if (! str_starts_with($uri, 'api/v1/') || ! in_array('auth:sanctum', $route->gatherMiddleware(), true)) {
                continue;
            }
            $path = substr($uri, 7);
            $area = explode('/', $path)[0];
            foreach (array_diff($route->methods(), ['HEAD', 'OPTIONS']) as $method) {
                if (isset($seen["{$method} {$path}"])) {
                    continue;
                }
                $seen["{$method} {$path}"] = true;
                $total++;
                $areas[$area] ??= ['offered' => 0, 'not_offered' => 0];
                $reason = self::refusal($method, $path);
                if ($reason === null) {
                    $offered++;
                    $areas[$area]['offered']++;
                } else {
                    $reasons[$reason] = ($reasons[$reason] ?? 0) + 1;
                    $areas[$area]['not_offered']++;
                }
            }
        }
        ksort($areas);
        ksort($reasons);

        return ['total' => $total, 'offered' => $offered, 'not_offered' => $reasons, 'by_area' => $areas];
    }

    /** @param  array<string, mixed>  $args */
    private function find(array $args, bool $mayChange): array
    {
        $search = strtolower(trim((string) ($args['search'] ?? '')));
        $all = array_values(array_filter($this->catalogue(), static fn (string $a): bool => ($search === '' || str_contains(strtolower($a), $search))
            && ($mayChange || str_starts_with($a, 'GET '))));
        $offset = max(0, (int) ($args['offset'] ?? 0));

        return ['total' => count($all), 'offset' => $offset, 'actions' => array_slice($all, $offset, self::PAGE),
            'can_change' => $mayChange];
    }

    /** @param  array<string, mixed>  $args */
    private function perform(User $user, array $args, bool $mayChange): array
    {
        $action = trim((string) ($args['action'] ?? ''));
        if (! in_array($action, $this->catalogue(), true)) {
            return ['error' => 'Not an action offered here. Use find_actions.'];
        }
        [$method, $path] = explode(' ', $action, 2);
        $params = is_array($args['params'] ?? null) ? $args['params'] : [];
        $values = is_array($args['values'] ?? null) ? $args['values'] : [];

        if ($method === 'GET') {
            $uri = preg_replace_callback('/\{([A-Za-z_]+)\}/', static function (array $m) use ($params): string {
                $v = trim((string) ($params[$m[1]] ?? ''));

                return preg_match('/^[0-9A-Za-z_-]{1,64}$/', $v) === 1 ? $v : '{'.$m[1].'}';
            }, $path);
            if (str_contains((string) $uri, '{')) {
                return ['error' => "Fill every {name} of {$path} in params."];
            }
            $res = $this->api->call($user, 'GET', 'api/v1/'.$uri, $values);
            if ($res['status'] < 200 || $res['status'] >= 300) {
                return ConfirmedRoutes::refusal($res);
            }

            return $this->bounded(['data' => self::redact($res['body']['data'] ?? $res['body']), 'meta' => $res['body']['meta'] ?? null]);
        }

        if (! $mayChange) {
            return ['error' => 'This connection is read-only. Reconnect with full control to make changes.'];
        }
        // The engine fills the path from the arguments and sends only the fields named here; the route decides the rest.
        $out = $this->routes->run($user, 'action', $action, [$method, preg_replace('/\{([A-Za-z_]+)\}/', '{$1}', $path), '', array_keys($values)], null, ['*'],
            $values + $params + (isset($args['confirm_token']) ? ['confirm_token' => (string) $args['confirm_token']] : []));

        return $this->bounded($out);
    }

    /** Never a secret, whatever a route answers. */
    public static function redact(mixed $data): mixed
    {
        if (! is_array($data)) {
            return $data;
        }
        $out = [];
        foreach ($data as $key => $value) {
            $out[$key] = is_string($key) && preg_match('/(token|secret|password|encrypted|api_?key|authorization|credential)/i', $key) === 1
                ? '[hidden]' : self::redact($value);
        }

        return $out;
    }

    /**
     * @param  array<string, mixed>  $out
     * @return array<string, mixed>
     */
    private function bounded(array $out): array
    {
        $json = (string) json_encode($out, JSON_UNESCAPED_UNICODE);

        return strlen($json) <= self::MAX_CHARS ? $out
            : ['truncated' => true, 'note' => 'The answer is too long. Narrow it with values (page, per_page, filters).', 'start' => mb_strcut($json, 0, self::MAX_CHARS)];
    }
}
