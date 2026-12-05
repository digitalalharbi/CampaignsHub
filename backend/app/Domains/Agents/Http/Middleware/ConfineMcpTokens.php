<?php

declare(strict_types=1);

namespace App\Domains\Agents\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

/**
 * MCP-SCOPE-001 — a connector token (Claude, ChatGPT, Cursor…) opens the MCP door and no other.
 *
 * Its whole promise to the person is «reads as you, proposes changes that wait for your approval». A token that
 * could also call the REST API would break that promise: it could change a budget directly. So a token whose
 * abilities are `mcp` (and not `*`) is answered 403 everywhere except `/api/v1/mcp`.
 *
 * Two more refusals:
 *   - platform staff never get a connector session of the ordinary kind: their requests would run in platform scope,
 *     across every tenant. The one exception is MCP-PLATFORM-SCOPE-001: a token the platform owner approved through
 *     OAuth with an authenticator app (`mcp:platform`). It resolves to NO tenant at all (ResolveMembership leaves the
 *     scope empty, so every query returns nothing), and the MCP server pins each call to the one workspace it names.
 *   - a token pinned to a workspace (`membership:<id>`) is resolved to that workspace only — see ResolveMembership.
 *
 * Appended to the api group, so it runs before route middleware; the token is read straight from Sanctum's guard.
 */
final class ConfineMcpTokens
{
    private const DOOR = 'api/v1/mcp';

    public function handle(Request $request, Closure $next): Response
    {
        if ($request->bearerToken() === null) {
            return $next($request);
        }

        $user = Auth::guard('sanctum')->user();
        if (! $user instanceof User || ! self::isConnectorToken($user)) {
            return $next($request);
        }

        if ($user->is_platform_admin && ! self::isPlatformToken($user)) {
            return response()->json(['message' => 'A connector cannot act as platform staff.'], 403);
        }

        if (trim($request->path(), '/') !== self::DOOR) {
            return response()->json(['message' => 'This token only opens the MCP server.'], 403);
        }

        return $next($request);
    }

    /** The ability a platform-owner grant carries (MCP-PLATFORM-SCOPE-001). Only the OAuth approval issues it. */
    public const PLATFORM = 'mcp:platform';

    /**
     * MCP-PLATFORM-SCOPE-001 — a connector token the platform owner approved for every workspace. Both halves are needed:
     * the ability on the token and the flag on the account today, so a demoted account's old token is an ordinary one.
     */
    public static function isPlatformToken(User $user): bool
    {
        if (! $user->is_platform_admin || ! self::isConnectorToken($user)) {
            return false;
        }
        /** @var PersonalAccessToken $token */
        $token = $user->currentAccessToken();

        return in_array(self::PLATFORM, (array) $token->abilities, true);
    }

    /** A Sanctum personal token that carries `mcp` and not the all-abilities `*`. */
    public static function isConnectorToken(User $user): bool
    {
        $token = $user->currentAccessToken();
        if (! $token instanceof PersonalAccessToken) {
            return false;
        }
        $abilities = (array) $token->abilities;

        return in_array('mcp', $abilities, true) && ! in_array('*', $abilities, true);
    }

    /**
     * MCP-ANALYTICS-001 — a token carrying `mcp:read` can only read: no proposal tool is listed or answered for it.
     * Tokens made before this scope existed do not carry it and keep what they had.
     */
    public static function isReadOnly(User $user): bool
    {
        $token = $user->currentAccessToken();

        return $token instanceof PersonalAccessToken && in_array('mcp:read', (array) $token->abilities, true);
    }

    /**
     * MCP-DECIDE-001 — a token made with `mcp:decide` (an explicit opt-in on the token page) may approve or reject a change
     * request from the conversation. A read-only token never may, whatever it carries.
     */
    public static function canDecide(User $user): bool
    {
        $token = $user->currentAccessToken();

        return $token instanceof PersonalAccessToken
            && in_array('mcp:decide', (array) $token->abilities, true)
            && ! in_array('mcp:read', (array) $token->abilities, true);
    }

    /**
     * MCP-RULES-001 — a token made with `mcp:rules` (its own opt-in on the token page) may create, edit and switch automation
     * rules from the conversation. A read-only token never may, whatever it carries.
     */
    public static function canManageRules(User $user): bool
    {
        $token = $user->currentAccessToken();

        return $token instanceof PersonalAccessToken
            && in_array('mcp:rules', (array) $token->abilities, true)
            && ! in_array('mcp:read', (array) $token->abilities, true);
    }

    /** The Sanctum token row behind this request, for the audit trail (id only). */
    public static function tokenId(User $user): string
    {
        $token = $user->currentAccessToken();

        return $token instanceof PersonalAccessToken ? (string) $token->getKey() : '';
    }

    /** The membership a connector token was approved in, when it was pinned to one. */
    public static function pinnedMembership(User $user): ?string
    {
        if (! self::isConnectorToken($user)) {
            return null;
        }
        /** @var PersonalAccessToken $token */
        $token = $user->currentAccessToken();
        foreach ((array) $token->abilities as $ability) {
            if (is_string($ability) && str_starts_with($ability, 'membership:')) {
                return substr($ability, strlen('membership:'));
            }
        }

        return null;
    }
}
