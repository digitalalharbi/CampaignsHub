<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Jobs;

use App\Domains\Commerce\Console\WarmStoreAnswersCommand;
use App\Domains\Commerce\Support\StoreResponseCache;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

/**
 * STORE-WARM-001 — builds one analytics store answer ahead ({@see WarmStoreAnswersCommand}), on the niced `live-refresh` worker
 * that builds live links ahead, so the web tier keeps the CPU. One per answer at a time; a copy built meanwhile by a reader is
 * left as it is.
 */
final class WarmStoreAnswerJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 120;

    /** @param  array<string, mixed>  $params */
    public function __construct(
        public readonly string $tenantId,
        public readonly string $projectId,
        public readonly string $endpoint,
        /** The first and last day (Y-m-d), parsed as the controllers parse a request's dates. */
        public readonly string $from,
        public readonly string $to,
        public readonly array $params,
    ) {
        $this->onQueue((string) config('reports.live_cache.queue', 'live-refresh'));
    }

    public function uniqueId(): string
    {
        return sha1((string) json_encode([$this->projectId, $this->endpoint, $this->from, $this->to, $this->params]));
    }

    public function uniqueFor(): int
    {
        return 600;
    }

    public function handle(StoreResponseCache $cache): void
    {
        $cache->warm($this->endpoint, $this->tenantId, $this->projectId, Carbon::parse($this->from)->startOfDay(), Carbon::parse($this->to)->endOfDay(), $this->params, WarmStoreAnswersCommand::WARM_AFTER_SECONDS);
    }
}
