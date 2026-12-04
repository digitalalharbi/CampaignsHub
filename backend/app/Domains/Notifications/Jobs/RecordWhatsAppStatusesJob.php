<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Jobs;

use App\Domains\Notifications\Models\NotificationDelivery;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/**
 * WHATSAPP-AGENT-001 — Meta's own word on a WhatsApp notice: delivered, read or failed, written on the ledger row that sent it.
 *
 * `sent` in the ledger means Meta ACCEPTED the message; these callbacks say what became of it. A state never moves backwards
 * (a late «delivered» after «read» changes nothing), and «failed» keeps Meta's numeric code only. Rows are matched by the
 * message id Meta returned on send; a callback for an assistant reply (no ledger row) matches nothing.
 */
final class RecordWhatsAppStatusesJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    private const RANK = ['sent' => 1, 'delivered' => 2, 'read' => 3];

    /** Writing a state twice changes nothing (it never moves backwards), so a database hiccup may be retried, spaced. */
    public int $tries = 3;

    /** @return list<int> */
    public function backoff(): array
    {
        return [10, 60];
    }

    /** @param  list<array{id: string, status: string, error: string|null}>  $statuses */
    public function __construct(public readonly array $statuses) {}

    public function handle(): void
    {
        foreach ($this->statuses as $s) {
            $row = NotificationDelivery::withoutGlobalScopes()->where('channel', 'whatsapp')->where('provider_message_id', $s['id'])->first();
            if ($row === null) {
                continue;
            }

            if ($s['status'] === 'failed') {
                $row->forceFill(['status' => 'failed', 'error' => $s['error'] ?? 'unknown', 'last_attempt_at' => now()])->save();

                continue;
            }

            $new = self::RANK[$s['status']] ?? null;
            $current = self::RANK[$row->status] ?? null;
            if ($new !== null && ($current === null || $new > $current) && $row->status !== 'failed') {
                $row->forceFill(['status' => $s['status']])->save();
            }
        }
    }
}
