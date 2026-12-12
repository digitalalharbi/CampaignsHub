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
