<?php

declare(strict_types=1);

namespace App\Domains\Integrations\ExternalTools;

use App\Domains\Audit\AuditLogger;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** MCP-CLIENT-001 — the workspace's external tools: connect, check what each offers, remove. Read only: nothing is executed. */
final class ExternalToolServerController extends Controller
{
    private const LIMIT = 20;

    public function __construct(private readonly McpToolReader $reader, private readonly AuditLogger $audit) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorizeAs($request, 'integrations.view');

        return ApiResponse::success(ExternalToolServer::query()->orderBy('created_at')->get()->map->view()->all());
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeAs($request, 'integrations.connect');
        $data = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'url' => ['required', 'string', 'max:500'],
            'token' => ['nullable', 'string', 'max:4000'],
        ]);
        abort_if(ExternalToolServer::query()->count() >= self::LIMIT, 422, 'limit_reached');

        $token = isset($data['token']) && trim($data['token']) !== '' ? trim($data['token']) : null;
        $answer = $this->reader->read($data['url'], $token);
        abort_if($answer['error'] === 'address_blocked', 422, 'address_blocked');

        $server = ExternalToolServer::create([
            'name' => $data['name'], 'url' => $data['url'], 'encrypted_token' => $token,
            'last_four' => $token !== null && strlen($token) >= 12 ? substr($token, -4) : ($token !== null ? '' : null),
            'tools' => $answer['tools'], 'last_error' => $answer['error'], 'last_checked_at' => now(),
            'created_by' => $request->user()->getKey(),
        ]);
        $this->audit->log(action: 'external_tools.connected', entityType: ExternalToolServer::class, entityId: (string) $server->id,
            after: ['name' => $server->name, 'url' => $server->url]);

        return ApiResponse::success($server->view(), 'Saved.', status: 201);
    }

    public function check(Request $request, string $server): JsonResponse
    {
        $this->authorizeAs($request, 'integrations.connect');
        $row = ExternalToolServer::query()->findOrFail($server);
        $answer = $this->reader->read($row->url, $row->encrypted_token);
        // A failed check keeps the last list: it is what the tool offered when it last answered.
        $row->fill(['tools' => $answer['tools'] ?? $row->tools, 'last_error' => $answer['error'], 'last_checked_at' => now()])->save();

        return ApiResponse::success($row->view(), 'Checked.');
    }

    /** MCP-CLIENT-002 — allow (or stop allowing) one read-only tool to be run. */
    public function allow(Request $request, string $server): JsonResponse
    {
        $this->authorizeAs($request, 'integrations.connect');
        $data = $request->validate(['tool' => ['required', 'string', 'max:100'], 'allowed' => ['required', 'boolean']]);
        $row = ExternalToolServer::query()->findOrFail($server);
        if ($data['allowed']) {
            abort_if(ExecutionPolicy::hostIsReserved($row->url), 422, 'platform_reserved');
            abort_unless(ExecutionPolicy::declaredReadOnly($row->tools ?? [], $data['tool']), 422, 'not_read_only');
        }
        $allowed = array_values(array_diff($row->allowed_tools ?? [], [$data['tool']]));
        if ($data['allowed']) {
            $allowed[] = $data['tool'];
        }
        $row->fill(['allowed_tools' => $allowed])->save();
        $this->audit->log(action: $data['allowed'] ? 'external_tools.tool_allowed' : 'external_tools.tool_stopped',
            entityType: ExternalToolServer::class, entityId: (string) $row->id, after: ['tool' => $data['tool']]);

        return ApiResponse::success($row->view(), 'Saved.');
    }

    /** MCP-CLIENT-002 — one run, confirmed by the person pressing it. The answer is shown, never stored, never given to an agent. */
    public function run(Request $request, string $server): JsonResponse
    {
        $this->authorizeAs($request, 'integrations.connect');
        $data = $request->validate([
            'tool' => ['required', 'string', 'max:100'], 'arguments' => ['sometimes', 'array', 'max:20'],
            'confirm' => ['required', 'accepted'],
        ]);
        $arguments = $data['arguments'] ?? [];
        abort_if(strlen((string) json_encode($arguments)) > 8000, 422, 'arguments_too_large');
        $row = ExternalToolServer::query()->findOrFail($server);
        abort_if(ExecutionPolicy::hostIsReserved($row->url), 422, 'platform_reserved');
        abort_unless(in_array($data['tool'], $row->allowed_tools ?? [], true), 422, 'not_allowed');

        // Recorded before the call: what was asked is on record even when the answer never comes. Argument names only.
        $this->audit->log(action: 'external_tools.tool_run', entityType: ExternalToolServer::class, entityId: (string) $row->id,
            after: ['tool' => $data['tool'], 'argument_names' => array_keys($arguments)]);
        $answer = $this->reader->call($row->url, $row->encrypted_token, $data['tool'], $arguments);
        abort_if($answer['error'] !== null, 422, (string) $answer['error']);

        return ApiResponse::success(['text' => $answer['text'], 'failed' => $answer['failed']], 'Done.');
    }

    public function destroy(Request $request, string $server): JsonResponse
    {
        $this->authorizeAs($request, 'integrations.disconnect');
        $row = ExternalToolServer::query()->findOrFail($server);
        $row->delete();
        $this->audit->log(action: 'external_tools.removed', entityType: ExternalToolServer::class, entityId: $server,
            before: ['name' => $row->name, 'url' => $row->url]);

        return ApiResponse::success(null, 'Removed.');
    }

    private function authorizeAs(Request $request, string $permission): void
    {
        abort_unless($request->user()->hasPermission($permission), 403);
    }
}
