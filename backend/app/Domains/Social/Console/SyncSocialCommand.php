<?php

declare(strict_types=1);

namespace App\Domains\Social\Console;

use App\Domains\Ops\Services\ScheduledRunRows;
use App\Domains\Social\Jobs\SyncSocialConnectionJob;
use App\Domains\Social\Models\SocialConnection;
use Illuminate\Console\Command;

final class SyncSocialCommand extends Command
{
    protected $signature = 'social:sync';

    protected $description = 'Queue a read of every connected social account';

    public function handle(): int
    {
        $ids = SocialConnection::withoutGlobalScopes()->where('status', 'connected')
            ->whereHas('project')->pluck('id');

        foreach ($ids as $id) {
            SyncSocialConnectionJob::dispatch((string) $id);
        }

        app(ScheduledRunRows::class)->report($ids->count());

        $this->info($ids->count().' social connection(s) queued.');

        return self::SUCCESS;
    }
}
