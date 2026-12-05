<?php

declare(strict_types=1);

namespace App\Domains\AI\Models;

use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/**
 * AI-PERSONAL-KEY-001 — a person's own AI key for «مساعدك» (Owner 2026-12-05 16:01: «لي شخصيا فقط ولكل مستخدم يحط مفتاحه هو»).
 *
 * One row per person and no `BelongsToTenant`: the key answers THAT person's assistant turns in every workspace they work in
 * and on WhatsApp, and is never read for anybody else. It comes before the workspace's key and the platform's agent; a person
 * without one keeps those, free, as before. The secret is encrypted at rest AND hidden from serialisation; only `last_four`
 * ever leaves. What it spends is the person's own money, so it is recorded, never charged and never capped by the platform.
 */
final class UserAiKey extends Model
{
    use HasUuidKey;

    /** Providers a person may bring, each with a client in this product. */
    public const PROVIDERS = ['openai', 'anthropic', 'gemini', 'deepseek', 'kimi', 'openrouter'];

    /** Providers whose model the person must name: the code holds no model for them. */
    public const NEEDS_MODEL = ['openai', 'gemini', 'deepseek', 'kimi', 'openrouter'];

    protected $table = 'user_ai_keys';

    protected $fillable = ['user_id', 'provider', 'encrypted_secret', 'last_four', 'model', 'enabled', 'last_used_at'];

    protected $casts = [
        'encrypted_secret' => 'encrypted',
        'enabled' => 'boolean',
        'last_used_at' => 'datetime',
    ];

    protected $hidden = ['encrypted_secret'];

    /** The person's key that answers now, or null. */
    public static function usableFor(int|string|null $userId): ?self
    {
        if ($userId === null) {
            return null;
        }
        $key = self::query()->where('user_id', $userId)->where('enabled', true)->first();

        return $key !== null && $key->last_four !== null && $key->modelFor('orchestrator') !== '' ? $key : null;
    }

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

    /** The model the person named, else the configured one for this role; '' when neither exists. */
    public function modelFor(string $role): string
    {
        $named = is_string($this->model) ? trim($this->model) : '';

        return $named !== '' ? $named : (string) (config("agents.models.{$this->provider}.{$role}") ?? '');
    }
}
