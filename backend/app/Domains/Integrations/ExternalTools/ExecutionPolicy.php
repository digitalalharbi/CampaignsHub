<?php

declare(strict_types=1);

namespace App\Domains\Integrations\ExternalTools;

/**
 * MCP-CLIENT-002 — what may be run. An external tool is outside every control this product has: no approval gateway, no
 * spend cap, no read-back. So it may only be one that declares itself read-only, on a server that is not an ad or payment
 * platform, that an admin allowed by name, run by a person who confirmed that one run. Changes to advertising go through
 * the product's own gateway, never through here.
 */
final class ExecutionPolicy
{
    /** Ad and payment platforms: their changes belong to the product's own, controlled write path. */
    private const RESERVED = [
        'facebook.com', 'instagram.com', 'meta.com', 'google.com', 'googleapis.com', 'snapchat.com', 'snap.com', 'tiktok.com',
        'tiktokapis.com', 'linkedin.com', 'x.com', 'twitter.com', 'openai.com', 'stripe.com', 'paypal.com', 'moyasar.com', 'tap.company',
    ];

    public static function hostIsReserved(string $url): bool
    {
        $host = strtolower(rtrim((string) parse_url($url, PHP_URL_HOST), '.'));
        foreach (self::RESERVED as $domain) {
            if ($host === $domain || str_ends_with($host, '.'.$domain)) {
                return true;
            }
        }

        return false;
    }

    /** @param  list<array{name: string, read_only: bool}>  $tools */
    public static function declaredReadOnly(array $tools, string $name): bool
    {
        foreach ($tools as $tool) {
            if ($tool['name'] === $name) {
                return $tool['read_only'] === true;
            }
        }

        return false;
    }
}
