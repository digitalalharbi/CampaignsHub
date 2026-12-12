<?php

declare(strict_types=1);

namespace App\Domains\Integrations\ExternalTools;

/**
 * MCP-CLIENT-001 — a tenant types this address and OUR server calls it, so it may only reach the public internet: https on
 * the default port, no credentials in the address, and every address the name resolves to must be public. The caller pins the
 * connection to the returned address, so a second DNS answer cannot move it inside.
 */
class PublicAddress
{
    /** @return array{host: string, ip: string}|null null when the address is not allowed. */
    public function check(string $url): ?array
    {
        $parts = parse_url($url);
        if (! is_array($parts) || strtolower((string) ($parts['scheme'] ?? '')) !== 'https'
            || isset($parts['user']) || isset($parts['pass']) || isset($parts['fragment'])
            || (isset($parts['port']) && $parts['port'] !== 443)) {
            return null;
        }
        $host = strtolower((string) ($parts['host'] ?? ''));
        // A name with a dot; IP literals (v4 or bracketed v6) are refused — a public tool has a name.
        if (! preg_match('/^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z]$/', $host)) {
            return null;
        }
        $ips = $this->resolve($host);
        if ($ips === []) {
            return null;
        }
        foreach ($ips as $ip) {
            if (! $this->isPublic($ip)) {
                return null;
            }
        }

        return ['host' => $host, 'ip' => $ips[0]];
    }

    /** @return list<string> */
    protected function resolve(string $host): array
    {
        $records = @dns_get_record($host, DNS_A | DNS_AAAA) ?: [];

        return array_values(array_filter(array_map(static fn (array $r): ?string => $r['ip'] ?? $r['ipv6'] ?? null, $records)));
    }

    private function isPublic(string $ip): bool
    {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            return false;
        }
        // Ranges PHP's flags let through: shared address space (100.64/10) and IPv6 forms that carry an IPv4 address.
        $long = ip2long($ip);
        if ($long !== false) {
            return ($long & 0xFFC00000) !== ip2long('100.64.0.0');
        }
        $lower = strtolower($ip);

        return ! str_starts_with($lower, '::') && ! str_starts_with($lower, '64:ff9b:') && ! str_starts_with($lower, '2002:');
    }
}
