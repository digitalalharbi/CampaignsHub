<?php

declare(strict_types=1);

namespace App\Domains\Agents\Engine;

use Anthropic\Core\Exceptions\APIConnectionException;
use Anthropic\Core\Exceptions\APIStatusException;
use Illuminate\Http\Client\ConnectionException;
use RuntimeException;
use Throwable;

/**
 * AI-FALLBACK-ANY-001 — whether a failed model call is the PROVIDER's failure, and how long that provider rests.
 *
 * A provider's failure (too many requests, a server error, a timeout, a refused key or an unknown model) hands the same turn to
 * the next platform key; anything else (the thread too long, a spend cap) is this product's answer and is never retried
 * elsewhere. The rest is a guess at how long the failure lasts: a rate limit resets in minutes, a server error sooner, a
 * refused key or model only when the operator fixes it. A request the provider would not accept (400, 422, a malformed call)
 * moves on without resting the provider, since the next request may be fine.
 */
final class ProviderFailure
{
    /** Seconds the provider rests; 0 = try the next key without resting this one; null = not a provider failure. */
    public static function rest(Throwable $e): ?int
    {
        if ($e instanceof ConnectionException || $e instanceof APIConnectionException) {
            return 60;
        }
        if ($e instanceof APIStatusException) {
            return self::forStatus((int) $e->status);
        }
        if ($e instanceof RuntimeException) {
            if ($e->getMessage() === 'model_malformed_call') {
                return 0;
            }
            if (preg_match('/^model_request_failed_(\d{3})$/', $e->getMessage(), $m) === 1) {
                return self::forStatus((int) $m[1]);
            }
        }

        return null;
    }

    private static function forStatus(int $status): int
    {
        return match (true) {
            $status === 429 => 300,
            $status === 408, $status >= 500 => 60,
            in_array($status, [401, 402, 403, 404], true) => 900,
            default => 0,
        };
    }
}
