<?php

declare(strict_types=1);

namespace App\Domains\Agents\Http\Controllers;

use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Domains\Audit\AuditLogger;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\PersonalAccessToken;

/**
 * MCP-SERVER-001 — the person's own access tokens for connecting Claude, Gemini or ChatGPT to CampaignsHub over MCP.
 *
 * A token acts as the person who created it, inside their workspace and permissions, and is shown ONCE when created (only its
 * hash is stored). Each is named, listed with when it was last used, and revocable. At most ten per person.
 */
final class McpTokenController extends Controller
{
    private const PREFIX = 'mcp:';

    private const MAX = 10;

    public function __construct(private readonly AuditLogger $audit) {}

    /** GET /api/v1/me/mcp-tokens */
    public function index(Request $request): JsonResponse
    {
        return ApiResponse::success(['tokens' => $this->list($this->user($request))], 'MCP tokens.');
    }

    /** POST /api/v1/me/mcp-tokens — {name} → the token, once */
    public function store(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $data = $request->validate(['name' => ['required', 'string', 'min:2', 'max:60'], 'read_only' => ['sometimes', 'boolean'], 'decide' => ['sometimes', 'boolean'], 'rules' => ['sometimes', 'boolean']]);
        // MCP-ANALYTICS-001 — least privilege: read-only unless the person explicitly asks for the proposal tool as well.
        $readOnly = (bool) ($data['read_only'] ?? true);
        // MCP-DECIDE-001 — deciding from the conversation is a second, separate opt-in, and only on a token that proposes.
        $decide = (bool) ($data['decide'] ?? false);
        abort_if($decide && $readOnly, 422, 'decide_needs_proposals');
        // MCP-RULES-001 — managing automation rules from the conversation is its own opt-in too, never on a read-only token.
        $rules = (bool) ($data['rules'] ?? false);
        abort_if($rules && $readOnly, 422, 'rules_need_proposals');
        abort_if($user->tokens()->where('name', 'like', self::PREFIX.'%')->count() >= self::MAX, 422, 'too_many_tokens');

        // MCP-SCOPE-001 — pinned to the workspace it was made in; it answers from that workspace alone.
        $membership = app(MembershipContext::class)->membership()?->getKey();
        $token = $user->createToken(
            self::PREFIX.trim($data['name']),
            ['mcp', ...($readOnly ? ['mcp:read'] : []), ...($decide ? ['mcp:decide'] : []), ...($rules ? ['mcp:rules'] : []), ...($membership === null ? [] : ['membership:'.$membership])],
        );
        $this->audit->log(action: 'mcp.token.created', entityType: PersonalAccessToken::class, entityId: (string) $token->accessToken->getKey(), after: ['name' => trim($data['name']), 'read_only' => $readOnly, 'decide' => $decide, 'rules' => $rules]);

        return ApiResponse::success(['token' => $token->plainTextToken, 'tokens' => $this->list($user)], 'Created.', status: 201);
    }

    /** DELETE /api/v1/me/mcp-tokens/{id} */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $user = $this->user($request);
        $row = $user->tokens()->where('name', 'like', self::PREFIX.'%')->whereKey($id)->firstOrFail();
        $row->delete();
        // MCP-REVOKE-GRANT-001 — a connection made through «سماح» renews itself from its refresh token; revoking only the access
        // token let the app mint a new one at its next refresh. The grant behind this token ends with it.
        DB::table('mcp_oauth_refresh_tokens')->where('user_id', $user->getKey())->where('access_token_id', $id)->whereNull('revoked_at')
            ->update(['revoked_at' => now(), 'updated_at' => now()]);
        $this->audit->log(action: 'mcp.token.revoked', entityType: PersonalAccessToken::class, entityId: $id);

        return ApiResponse::success(['tokens' => $this->list($user)], 'Revoked.');
    }

    /**
     * PUT /api/v1/me/mcp-tokens/{id}/access — {access: full|read}
     *
     * MCP-TIER-001 — a connection keeps the tier it was granted with, so one made before «تحكم كامل» existed (or approved as read
     * only) lists only the read tools and no deploy changes that. The person who owns the connection can now raise it, or lower
     * it again, from the signed-in page, without removing the app. It is the person's own choice, made as themselves, audited,
     * and it changes nothing else: the same workspace, the same permissions, the same previews, caps and approvals.
     * The platform owner's connection is never changed here (it needs the authenticator code at «سماح»).
     */
    public function access(Request $request, string $id): JsonResponse
    {
        $user = $this->user($request);
        $data = $request->validate(['access' => ['required', 'in:full,read']]);
        $row = $user->tokens()->where('name', 'like', self::PREFIX.'%')->whereKey($id)->firstOrFail();
        $abilities = (array) $row->abilities;
        abort_if(in_array(ConfineMcpTokens::PLATFORM, $abilities, true), 422, 'platform_connection_not_changed_here');
        $full = $data['access'] === 'full';
        $keep = array_values(array_filter($abilities, static fn ($a): bool => ! in_array($a, ['mcp:read', 'mcp:decide', 'mcp:rules'], true)));
        $row->forceFill(['abilities' => $full ? [...$keep, 'mcp:decide', 'mcp:rules'] : [...$keep, 'mcp:read']])->save();
        // The grant behind an app's connection renews itself with its own scope: it follows, or the next refresh would undo this.
        DB::table('mcp_oauth_refresh_tokens')->where('user_id', $user->getKey())->where('access_token_id', $id)->whereNull('revoked_at')
            ->update(['read_only' => ! $full, 'full_access' => $full, 'updated_at' => now()]);
        $this->audit->log(action: 'mcp.token.access_changed', entityType: PersonalAccessToken::class, entityId: $id, after: ['access' => $data['access']]);

        return ApiResponse::success(['tokens' => $this->list($user)], 'Updated.');
    }

    private function user(Request $request): User
    {
        $user = $request->user();
        abort_unless($user instanceof User, 401);

        return $user;
    }

    /** @return list<array<string, mixed>> */
    private function list(User $user): array
    {
        return $user->tokens()->where('name', 'like', self::PREFIX.'%')->orderByDesc('id')->get()
            ->map(fn (PersonalAccessToken $t): array => [
                'id' => (string) $t->getKey(),
                'name' => substr((string) $t->name, strlen(self::PREFIX)),
                'created_at' => $t->created_at?->toIso8601String(),
                'last_used_at' => $t->last_used_at?->toIso8601String(),
                'read_only' => in_array('mcp:read', (array) $t->abilities, true),
                'decide' => in_array('mcp:decide', (array) $t->abilities, true) && ! in_array('mcp:read', (array) $t->abilities, true),
                'rules' => in_array('mcp:rules', (array) $t->abilities, true) && ! in_array('mcp:read', (array) $t->abilities, true),
                'full' => in_array('mcp:decide', (array) $t->abilities, true) && in_array('mcp:rules', (array) $t->abilities, true) && ! in_array('mcp:read', (array) $t->abilities, true),
                // MCP-PLATFORM-SCOPE-001 — the platform owner's connection over every workspace, shown so he can end it.
                'platform' => in_array(ConfineMcpTokens::PLATFORM, (array) $t->abilities, true),
                'expires_at' => $t->expires_at?->toIso8601String(),
                // MCP-SUMMARY-001 — what this connection is offered and why the rest is not, read as the token would be answered.
                'summary' => app(McpController::class)->connectionSummary($user, $t),
            ])->values()->all();
    }
}
