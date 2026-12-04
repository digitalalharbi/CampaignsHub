<?php

declare(strict_types=1);

namespace App\Domains\Agents\Jobs;

use App\Domains\Agents\WhatsApp\WhatsAppAssistant;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\DB;

/**
 * WHATSAPP-AGENT-001 — one received WhatsApp message, answered off the webhook's request.
 *
 * Meta waits a few seconds for the webhook's 200 and retries when it does not get one; an answer that reads data and calls a
 * model takes longer than that. The webhook records the message id (so a retry is a no-op) and queues this; one try only,
 * because a second try would answer the same question twice.
 */
final class HandleWhatsAppMessageJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 1;

    public int $timeout = 300;

    /** @param  array<string, mixed>  $message */
    public function __construct(public readonly array $message) {}

    public function handle(WhatsAppAssistant $assistant): void
    {
        $assistant->handle($this->message);

        // The dedupe ledger only has to outlive Meta's retries; a month is far beyond them.
        if (random_int(1, 200) === 1) {
            DB::table('whatsapp_inbound_messages')->where('created_at', '<', now()->subDays(30))->delete();
        }
    }
}
