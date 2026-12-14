<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * A fixed set of nominations somebody outside the workspace may answer (INFLUENCER-APPROVAL-LINK-001).
 *
 * The token is the only proof, so only its hash is stored and the plain value is shown once, at creation.
 *
 * @property list<string> $nomination_ids
 * @property Carbon $expires_at
 * @property Carbon|null $revoked_at
 */
final class NominationLink extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    protected $table = 'influencer_nomination_links';

    protected $fillable = [
        'tenant_id', 'token_hash', 'title', 'nomination_ids', 'show_fees',
        'created_by', 'expires_at', 'revoked_at', 'last_opened_at',
    ];

    protected $casts = [
        'nomination_ids' => 'array',
        'show_fees' => 'boolean',
        'expires_at' => 'datetime',
        'revoked_at' => 'datetime',
        'last_opened_at' => 'datetime',
    ];

    /** Short enough to read out, without look-alike letters: 10 of 55 is about 58 bits, behind a throttle. */
    private const ALPHABET = '23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';

    public const CODE_LENGTH = 10;

    public static function newCode(): string
    {
        $code = '';
        for ($i = 0; $i < self::CODE_LENGTH; $i++) {
            $code .= self::ALPHABET[random_int(0, strlen(self::ALPHABET) - 1)];
        }

        return $code;
    }

    public static function hash(string $token): string
    {
        return hash('sha256', $token);
    }

    public function isOpen(): bool
    {
        return $this->revoked_at === null && $this->expires_at->isFuture();
    }
}
