<?php

declare(strict_types=1);

namespace App\Domains\Social\Readers;

/** CREATOR-DISCOVERY-API-001 — the agency's sign-in for creator search: it names the account and reads no posts. */
final class InstagramMarketplaceReader extends SocialReader
{
    public function profiles(string $token): array
    {
        return (new InstagramReader($this->provider))->profiles($token);
    }

    public function posts(string $token, string $externalId): array
    {
        return [];
    }
}
