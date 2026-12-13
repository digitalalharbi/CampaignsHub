<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Adapters;

use App\Domains\Integrations\Catalogue\ProviderCapability;
use App\Domains\Integrations\Enums\ConnectorStatus;
use App\Domains\Integrations\Exceptions\CapabilityNotDeclared;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\ValueObjects\HealthResult;
use App\Domains\Integrations\ValueObjects\ResourceSyncOutcome;
use Illuminate\Support\Carbon;

/**
 * SOCIAL-ACCOUNTS-001 — a social platform answers who it is here; its profiles are read by
 * `Social\Services\SocialSync`, which keeps them out of the ad-account tables. It declares no discovery
 * through this contract, so neither door is ever reached with a row.
 */
final class SocialAdapter extends ThinProviderAdapter
{
    public function label(): string
    {
        return $this->definition()->label;
    }

    public function status(): ConnectorStatus
    {
        return PlatformCredentials::for($this->provider)->isConfigured()
            ? ConnectorStatus::Disconnected
            : ConnectorStatus::AwaitingCredentials;
    }

    public function healthCheck(): HealthResult
    {
        return $this->status() === ConnectorStatus::AwaitingCredentials
            ? HealthResult::down($this->label().' is awaiting credentials.')
            : HealthResult::down($this->label().' is health-checked per connected profile, by reading it.');
    }

    protected function runDiscovery(ProviderConnection $connection): void
    {
        throw CapabilityNotDeclared::for($this->key(), ProviderCapability::Discovery);
    }

    protected function runSync(ExternalAccount $resource, Carbon $from, Carbon $to): ResourceSyncOutcome
    {
        throw CapabilityNotDeclared::for($this->key(), ProviderCapability::Discovery);
    }
}
