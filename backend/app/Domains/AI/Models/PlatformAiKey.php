<?php

declare(strict_types=1);

namespace App\Domains\AI\Models;

use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Cache;

/**
 * AI-PLATFORM-KEY-001 — the platform's own AI key, used when a workspace has none of its own.
 *
 * The PLATFORM's row, so no `BelongsToTenant` (like `ProviderConfiguration`). One row per provider; the first enabled row in
 * `ORDER` is the one used. The secret is encrypted at rest AND hidden from serialisation, and the API only ever returns
 * `last_four`. Usage on this key is the platform's cost: every reply is counted per person (`ai_messages_platform`) against the
 * person's monthly allowance, and the tokens are recorded (`ai_tokens_platform`) so the operator sees what it costs.
 */
final class PlatformAiKey extends Model
{
    use HasUuidKey;

    /** The providers this product has a client for, in the order a platform key is chosen (AI-PLATFORM-AGENT-001 adds the three compatible ones). */
    public const ORDER = ['anthropic', 'openai', 'gemini', 'deepseek', 'kimi', 'openrouter'];

    /** Providers whose model the operator must name: the code holds no model for them. */
    public const NEEDS_MODEL = ['openai', 'gemini', 'deepseek', 'kimi', 'openrouter'];

    protected $table = 'platform_ai_keys';

    protected $fillable = ['provider', 'encrypted_secret', 'last_four', 'model', 'enabled', 'configured_by'];

    protected $casts = [
        'encrypted_secret' => 'encrypted',
        'enabled' => 'boolean',
    ];

    protected $hidden = ['encrypted_secret'];

    public function setSecret(string $plain): void
    {
        $this->encrypted_secret = $plain;
        $this->last_four = substr($plain, -4);
    }

    /** Server-side only: never returned to a client. */
    public function revealSecret(): string
    {
        return (string) $this->encrypted_secret;
    }

    public function maskedKey(): string
    {
        return $this->last_four !== null ? '••••'.$this->last_four : '••••';
    }

    /** The model the operator named, else the configured one for this role; '' when neither exists. */
    public function modelFor(string $role): string
    {
        $named = is_string($this->model) ? trim($this->model) : '';

        return $named !== '' ? $named : (string) (config("agents.models.{$this->provider}.{$role}") ?? '');
    }

    /**
     * AI-PLATFORM-AGENT-001 — a provider that answered «too many requests» rests a few minutes, so a free tier that ran out
     * hands the next turn to the next enabled key instead of failing every person until its limit resets.
     */
    public static function coolDown(string $provider, int $seconds = 300): void
    {
        Cache::put('platform_ai_cooldown:'.$provider, true, $seconds);
    }

    /** The key that answers the next turn: the first enabled one not resting; when every one rests, the first enabled. */
    public static function usable(): ?self
    {
        $rows = self::query()->where('enabled', true)->whereIn('provider', self::ORDER)->get()
            ->filter(fn (self $k): bool => $k->last_four !== null)
            ->sortBy(fn (self $k): int => (int) array_search($k->provider, self::ORDER, true))->values();

        return $rows->first(fn (self $k): bool => ! Cache::has('platform_ai_cooldown:'.$k->provider)) ?? $rows->first();
    }

    /** The key in use: the first enabled provider in `ORDER` that holds a secret, or null. */
    public static function active(): ?self
    {
        $rows = self::query()->where('enabled', true)->whereIn('provider', self::ORDER)->get()
            ->filter(fn (self $k): bool => $k->last_four !== null);

        foreach (self::ORDER as $provider) {
            $row = $rows->firstWhere('provider', $provider);
            if ($row !== null) {
                return $row;
            }
        }

        return null;
    }
}
