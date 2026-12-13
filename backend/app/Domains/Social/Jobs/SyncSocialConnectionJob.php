<?php

declare(strict_types=1);

namespace App\Domains\Social\Jobs;

use App\Domains\Social\Models\SocialConnection;
use App\Domains\Social\Services\SocialSync;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Foundation\Queue\Queueable;

final class SyncSocialConnectionJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use Queueable;

    public int $timeout = 300;

    public int $tries = 1;

    public int $uniqueFor = 600;

    public function __construct(public readonly string $connectionId) {}

    public function uniqueId(): string
    {
        return $this->connectionId;
    }

    public function handle(SocialSync $sync, TenantContext $tenant): void
    {
        $connection = SocialConnection::withoutGlobalScopes()->find($this->connectionId);

        if ($connection === null) {
            return;
        }

        $tenant->setTenantId((string) $connection->tenant_id);
        $sync->connection($connection);
    }
}
