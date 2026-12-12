<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Tenancy\Context\TenantContext;
use App\Models\User;
use Illuminate\Routing\Route;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\Cache;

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

    public const OPERATION = 'run_operation';

    public const GET_OPERATION = 'get_operation';

    private const MAX_STEPS = 10;

    private const OPERATION_MINUTES = 30;

    /** First path segment (after api/v1) never offered. */
    private const AREAS_REFUSED = ['admin', 'ai', 'auth', 'client', 'connections', 'contact', 'data-deletion', 'data-requests', 'dev', 'external-tools',
        'health', 'invitations', 'legal', 'mcp', 'me', 'oauth', 'onboarding', 'payments', 'public', 'push', 'ready', 'salla', 'subscriptions', 'support', 'webhooks'];

    /** Anywhere in the path: secrets, sign-in, money movement, files leaving the product. */
    private const WORDS_REFUSED = '#(key|secret|token|password|credential|oauth|two-factor|2fa|session|smtp|provider-settings|pay|checkout|refund|purchase|download|export|/print|shared/)#i';

    /** Changes (not reads) never offered: reports and links, anything that sends mail or a message, and connecting accounts. */
    private const CHANGES_REFUSED = '#(report|share|send|mail|email|connect|influencers-access|/test$)#i';

    /** Reasons that are a standing policy, not missing work: they leave the coverage denominator. */
    private const POLICY_REASONS = ['delete_not_offered', 'area_not_offered', 'secrets_signin_money_or_files'];

    private const MAX_CHARS = 60000;

    private const PAGE = 60;

    public function __construct(private readonly Router $router, private readonly InternalApi $api, private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::FIND, self::RUN, self::OPERATION, self::GET_OPERATION], true);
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
            [
                'name' => self::OPERATION,
                'description' => 'Run several page actions as ONE operation (up to 10 steps, each exactly as find_actions wrote it). Call first without operation_token: every change is previewed, nothing changes, and you get one operation_token. Show the person the whole plan; once they approve, call again with the same steps and that operation_token. Steps run in order, each as the person with their own permissions; it stops at the first step that fails and says which steps ran, failed or were not run. Asking again with the same token never runs it twice.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'steps' => ['type' => 'array', 'minItems' => 1, 'maxItems' => self::MAX_STEPS, 'items' => ['type' => 'object', 'properties' => [
                        'action' => ['type' => 'string'],
                        'params' => $object('The {name} parts of the path: ids only.'),
                        'values' => $object('Query values for a GET, or the fields to send for a change.'),
                    ], 'required' => ['action'], 'additionalProperties' => false]],
                    'operation_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved the whole plan.'],
                ], 'required' => ['steps'], 'additionalProperties' => false],
            ],
            [
                'name' => self::GET_OPERATION,
                'description' => 'Read what an operation did, by its execution_id: each step executed, failed or not run.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'execution_id' => ['type' => 'string'],
                ], 'required' => ['execution_id'], 'additionalProperties' => false],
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
        return match ($name) {
            self::FIND => $this->find($args, $mayChange),
            self::OPERATION => $this->operation($user, $args, $mayChange),
            self::GET_OPERATION => $this->operationResult($args),
            default => $this->perform($user, $args, $mayChange),
        };
    }

    /**
     * MCP-OPERATIONS-002 — several page actions as one approved plan, run in order, stopping at the first failure.
     *
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function operation(User $user, array $args, bool $mayChange): array
    {
        $steps = [];
        foreach (is_array($args['steps'] ?? null) ? array_values($args['steps']) : [] as $step) {
            if (! is_array($step)) {
                return ['error' => 'Every step is an object with an action.'];
            }
            $steps[] = ['action' => trim((string) ($step['action'] ?? '')),
                'params' => is_array($step['params'] ?? null) ? $step['params'] : [],
                'values' => is_array($step['values'] ?? null) ? $step['values'] : []];
        }
        if ($steps === [] || count($steps) > self::MAX_STEPS) {
            return ['error' => 'Give between 1 and '.self::MAX_STEPS.' steps.'];
        }
        $catalogue = $this->catalogue();
        $changes = 0;
        foreach ($steps as $i => $step) {
            if (! in_array($step['action'], $catalogue, true)) {
                return ['error' => 'Step '.($i + 1).' is not an action offered here. Use find_actions.'];
            }
            $changes += str_starts_with($step['action'], 'GET ') ? 0 : 1;
        }
        if ($changes > 0 && ! $mayChange) {
            return ['error' => 'This connection is read-only. Reconnect with full control to run changes.'];
        }

        $tenantId = (string) app(TenantContext::class)->tenantId();
        $fingerprint = hash('sha256', (string) json_encode($steps));
        $token = trim((string) ($args['operation_token'] ?? ''));

        if ($token === '') {
            $previews = [];
            foreach ($steps as $i => $step) {
                $previews[] = ['step' => $i + 1, 'action' => $step['action']]
                    + (str_starts_with($step['action'], 'GET ')
                        ? ['kind' => 'read']
                        : ['kind' => 'change', 'preview' => $this->perform($user, $step, true)]);
            }
            $issued = (string) now()->getTimestamp();

            return $this->bounded([
                'preview' => true,
                'steps' => $previews,
                'operation_token' => $issued.'.'.$this->operationMac($user, $tenantId, $fingerprint, $issued),
                'note' => 'Nothing has changed. Show the whole plan to the person; call again with the same steps and this operation_token once they approve.',
            ]);
        }

        [$issued, $mac] = array_pad(explode('.', $token, 2), 2, '');
        if (! ctype_digit($issued) || (int) $issued < now()->subMinutes(self::OPERATION_MINUTES)->getTimestamp()) {
            return ['error' => 'This operation_token has expired. Ask for a new preview.'];
        }
        if (! hash_equals($this->operationMac($user, $tenantId, $fingerprint, $issued), $mac)) {
            return ['error' => 'This operation_token is for another plan. Ask for a new preview.'];
        }
        $executionId = 'op_'.substr(hash('sha256', $tenantId.'|'.$token), 0, 24);
        $key = 'mcp-operation:'.$executionId;
        $earlier = Cache::get($key);
        if (is_array($earlier)) {
            return $earlier + ['already_done' => true];
        }

        $lock = Cache::lock($key.':lock', 120);
        if (! $lock->get()) {
            return ['error' => 'This operation is running now. Read it with get_operation.', 'execution_id' => $executionId];
        }
        try {
            $report = [];
            $failed = false;
            foreach ($steps as $i => $step) {
                if ($failed) {
                    $report[] = ['step' => $i + 1, 'action' => $step['action'], 'status' => 'not_run'];

                    continue;
                }
                $out = $this->perform($user, $step, $mayChange);
                if (! str_starts_with($step['action'], 'GET ') && ! isset($out['error']) && isset($out['confirm_token'])) {
                    $out = $this->perform($user, $step + ['confirm_token' => (string) $out['confirm_token']], $mayChange);
                }
                $ok = ! isset($out['error']) && ! isset($out['preview']);
                $failed = ! $ok;
                $report[] = ['step' => $i + 1, 'action' => $step['action'], 'status' => $ok ? 'executed' : 'failed']
                    + ($ok ? ['result' => $out] : ['error' => $out['error'] ?? 'not confirmed']);
            }
            $result = ['execution_id' => $executionId, 'status' => $failed ? 'stopped_on_failure' : 'completed',
                'executed' => count(array_filter($report, static fn (array $r): bool => $r['status'] === 'executed')),
                'steps' => $report, 'at' => now()->toIso8601String()];
            Cache::put($key, $result, now()->addDay());
        } finally {
            $lock->release();
        }

        return $this->bounded($result);
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function operationResult(array $args): array
    {
        $id = trim((string) ($args['execution_id'] ?? ''));
        $out = preg_match('/^op_[0-9a-f]{24}$/', $id) === 1 ? Cache::get('mcp-operation:'.$id) : null;

        return is_array($out) ? $this->bounded($out) : ['error' => 'No such operation, or it is older than a day.'];
    }

    private function operationMac(User $user, string $tenantId, string $fingerprint, string $issued): string
    {
        return hash_hmac('sha256', (string) json_encode([$tenantId, (string) $user->getKey(), $fingerprint, $issued]), 'mcp-operation:'.config('app.key'));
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
                $areas[$area] ??= ['offered' => 0, 'not_offered' => 0, 'limits' => []];
                $reason = self::refusal($method, $path);
                if ($reason === null) {
                    $offered++;
                    $areas[$area]['offered']++;
                } else {
                    $reasons[$reason] = ($reasons[$reason] ?? 0) + 1;
                    $areas[$area]['not_offered']++;
                    $areas[$area]['limits'][$reason] = ($areas[$area]['limits'][$reason] ?? 0) + 1;
                }
            }
        }
        ksort($areas);
        ksort($reasons);

        $register = [];
        foreach ($areas as $area => $row) {
            ksort($row['limits']);
            $all = $row['offered'] + $row['not_offered'];
            // MCP-REGISTER-001 — one line per feature area. «dashboard» and «api» are the same signed-in routes the pages use; the
            // ChatGPT, Claude, executed and verified columns stay untested until a recorded test says otherwise (never guessed).
            $register[] = ['area' => $area, 'actions' => $all, 'dashboard' => true, 'api' => true,
                'mcp' => $row['offered'] === 0 ? 'none' : ($row['not_offered'] === 0 ? 'full' : 'partial'), 'mcp_actions' => $row['offered'],
                'chatgpt' => 'untested', 'claude' => 'untested', 'executed' => 'not_recorded', 'verified' => false,
                // MCP-ACCEPTANCE-001 — the acceptance gate's vocabulary. Nothing here can read VERIFIED_*: no recorded test exists in code.
                'status' => $row['offered'] === 0 ? 'NOT_IMPLEMENTED' : 'IMPLEMENTED_NOT_VERIFIED',
                'policy_excluded_actions' => array_sum(array_intersect_key($row['limits'], array_flip(self::POLICY_REASONS))),
                'remaining_limits' => $row['limits']];
        }

        // Three different numbers, never merged: what the code offers, what a recorded real execution proved, what was verified end to end.
        $policy = array_sum(array_intersect_key($reasons, array_flip(self::POLICY_REASONS)));
        $offerable = max(1, $total - $policy);
        $summary = [
            'code_coverage_pct' => round(100 * $offered / $offerable, 1),
            'operational_coverage_pct' => 0.0,
            'verified_end_to_end_pct' => 0.0,
            'offerable_actions' => $offerable,
            'policy_excluded_actions' => $policy,
            'basis' => 'code_coverage = actions run_action offers / actions that may be offered (policy exclusions removed: delete, secrets, sign-in, money, files, platform console). operational and verified read 0 until a recorded real execution or an end-to-end test exists; none is recorded in code.',
        ];

        return ['total' => $total, 'offered' => $offered, 'not_offered' => $reasons, 'by_area' => $areas, 'register' => $register, 'summary' => $summary];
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
