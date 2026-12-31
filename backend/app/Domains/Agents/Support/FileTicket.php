<?php

declare(strict_types=1);

namespace App\Domains\Agents\Support;

use App\Domains\Notifications\Support\MailLinks;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Domains\Tenancy\Models\Membership;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Str;

/**
 * MCP-EXPORT-001 — a file made in a conversation, kept for half an hour behind an address that cannot be guessed.
 *
 * The bytes are the export's own, kept as they were checked, so what the person opens is what was read. They are encrypted in the
 * cache, which forgets them by itself; the address holds 64 random characters and the cache only their hash. It opens without a
 * session, because a browser that opens it from Claude or ChatGPT has none, and it stops opening when the person who asked loses
 * the membership (or the platform flag) it was made under.
 */
final class FileTicket
{
    public const MINUTES = 30;

    public const MAX_BYTES = 20 * 1024 * 1024;

    /** @return array{url: string, expires_at: string} */
    public static function issue(User $user, string $bytes, string $name, string $type, string $tenantId): array
    {
        $membership = app(MembershipContext::class)->membership();
        $token = Str::random(64);
        $expires = now()->addMinutes(self::MINUTES);
        Cache::put(self::key($token), Crypt::encrypt([
            'bytes' => base64_encode($bytes), 'name' => $name, 'type' => $type, 'tenant' => $tenantId, 'user' => $user->getKey(),
            'platform' => (bool) $user->is_platform_admin, 'membership' => $user->is_platform_admin ? null : $membership?->getKey(),
        ]), $expires);

        return ['url' => MailLinks::api().'/api/v1/mcp/files/'.$token, 'expires_at' => $expires->toIso8601String()];
    }

    /** @return array{bytes: string, name: string, type: string, tenant: string, user: int|string}|null null when unknown, expired or no longer theirs */
    public static function open(string $token): ?array
    {
        $held = Cache::get(self::key($token));
        if (! is_string($held)) {
            return null;
        }
        /** @var array<string, mixed> $file */
        $file = Crypt::decrypt($held);
        $theirs = $file['platform']
            ? User::query()->whereKey($file['user'])->where('is_platform_admin', true)->exists()
            : ($file['membership'] !== null && Membership::withoutGlobalScopes()->whereKey($file['membership'])->where('user_id', $file['user'])->where('status', 'active')->exists());
        if (! $theirs) {
            return null;
        }

        return ['bytes' => (string) base64_decode((string) $file['bytes'], true), 'name' => (string) $file['name'], 'type' => (string) $file['type'], 'tenant' => (string) $file['tenant'], 'user' => $file['user']];
    }

    private static function key(string $token): string
    {
        return 'mcp-file:'.hash('sha256', $token);
    }
}
