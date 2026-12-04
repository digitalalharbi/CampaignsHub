<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Services;

use App\Domains\Audit\AuditLogger;
use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Linking a WhatsApp number to a person by a message FROM that number — WHATSAPP-AGENT-001.
 *
 * The person ticks consent in their settings and receives a short code that lives `agents.whatsapp.link_minutes` (10). The
 * screen opens `wa.me/<the business number>?text=ربط <code>`: the person sends it from their own WhatsApp, and the webhook
 * matches the code. A message can only come from the number it was sent from, so the number is proved by the act of
 * sending, and the consent was given on the screen that issued the code.
 *
 * ## Why the code is long and counted
 *
 * Whoever redeems a code links THEIR number to the code's owner. A guessed code would point a stranger's WhatsApp at
 * someone else's account and let it read that account's data. So a code is 8 characters from a 31-symbol alphabet (about
 * 2^40), lives ten minutes, is single-use, replaces the person's previous code, and a number may send only
 * `link_attempts` (5) wrong codes an hour.
 *
 * One number belongs to one person: linking a number that another person had on WhatsApp ends that person's link (the
 * audit trail says so). The earlier proof by an SMS-style code (`WhatsAppOptInController::start/confirm`) is unchanged.
 */
final class WhatsAppLink
{
    /** No 0/O, 1/I/L: a code is read off a screen and typed by hand when the link does not open. */
    private const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

    private const LENGTH = 8;

    public function __construct(private readonly AuditLogger $audit) {}

    /**
     * A fresh code for this person in this workspace, and the link that sends it. Null while the business number is not
     * configured (the link would have nowhere to go).
     *
     * @return array{code: string, expires_at: string, url: string}|null
     */
    public function mint(User $user, string $tenantId): ?array
    {
        $number = MetaCloudWhatsAppProvider::displayNumber();
        if ($number === null) {
            return null;
        }

        $minutes = (int) config('agents.whatsapp.link_minutes', 10);
        $previous = Cache::pull('wa-link-user:'.$user->getKey());
        if (is_string($previous)) {
            Cache::forget('wa-link:'.$previous);
        }

        $code = '';
        for ($i = 0; $i < self::LENGTH; $i++) {
            $code .= self::ALPHABET[random_int(0, strlen(self::ALPHABET) - 1)];
        }

        Cache::put('wa-link:'.$code, ['user_id' => (int) $user->getKey(), 'tenant_id' => $tenantId], now()->addMinutes($minutes));
        Cache::put('wa-link-user:'.$user->getKey(), $code, now()->addMinutes($minutes));

        return [
            'code' => $code,
            'expires_at' => now()->addMinutes($minutes)->toIso8601String(),
            'url' => 'https://wa.me/'.$number.'?text='.rawurlencode(self::phrase($code)),
        ];
    }

    /** The words the person sends. Arabic first: the product's language. */
    public static function phrase(string $code): string
    {
        return 'ربط '.$code;
    }

    /** The code in a message, when the message is a linking message («ربط X» or «link X»); null otherwise. */
    public static function parse(string $body): ?string
    {
        $alphabet = preg_quote(self::ALPHABET, '/');

        return preg_match('/^\s*(?:ربط|link)\s*[:：]?\s*(['.$alphabet.']{'.self::LENGTH.'})\s*$/iu', mb_strtoupper(trim($body)), $m) === 1 ? $m[1] : null;
    }

    /**
     * Links `$e164` to the code's owner. Null for a wrong, used or expired code, or when this number has sent too many
     * wrong codes this hour.
     */
    public function redeem(string $e164, string $code): ?User
    {
        $limit = 'wa-link-attempt:'.hash('sha256', $e164);
        if (RateLimiter::tooManyAttempts($limit, (int) config('agents.whatsapp.link_attempts', 5))) {
            return null;
        }

        $entry = Cache::pull('wa-link:'.$code);
        $user = is_array($entry) ? User::query()->whereNull('disabled_at')->find($entry['user_id'] ?? null) : null;
        if ($user === null) {
            RateLimiter::hit($limit, 3600);

            return null;
        }
        Cache::forget('wa-link-user:'.$user->getKey());
        $tenantId = (string) ($entry['tenant_id'] ?? '');

        DB::transaction(function () use ($user, $e164, $tenantId): void {
            $others = User::query()->where('whatsapp_number', $e164)->whereKeyNot($user->getKey())->whereNotNull('whatsapp_opt_in_at')->get();
            foreach ($others as $other) {
                $other->forceFill(['whatsapp_opted_out_at' => now()])->save();
                $this->audit->log('user.whatsapp_opted_out', 'user', (string) $other->uuid, null, ['via' => 'number_linked_elsewhere'], userId: (int) $user->getKey(), tenantId: $tenantId === '' ? null : $tenantId);
            }

            $user->forceFill([
                'whatsapp_number' => $e164,
                'whatsapp_opt_in_at' => now(),
                'whatsapp_opt_in_source' => 'whatsapp_link',
                'whatsapp_opted_out_at' => null,
            ])->save();
            $this->audit->log('user.whatsapp_opted_in', 'user', (string) $user->uuid, null, ['source' => 'whatsapp_link'], userId: (int) $user->getKey(), tenantId: $tenantId === '' ? null : $tenantId);
        });

        return $user;
    }

    /** Whether this person has a live link for their number (opted in, not opted out since, account not disabled). */
    public static function linkedUser(string $e164): ?User
    {
        return User::query()
            ->where('whatsapp_number', $e164)
            ->whereNotNull('whatsapp_opt_in_at')
            ->whereNull('disabled_at')
            ->where(fn ($q) => $q->whereNull('whatsapp_opted_out_at')->orWhereColumn('whatsapp_opted_out_at', '<', 'whatsapp_opt_in_at'))
            ->orderByDesc('whatsapp_opt_in_at')
            ->first();
    }
}
