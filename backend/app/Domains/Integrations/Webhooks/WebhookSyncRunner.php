<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Webhooks;

use App\Domains\Commerce\Services\StoreSyncer;
use App\Domains\Integrations\Catalogue\ProviderKind;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationWebhookEvent;
use App\Domains\Metrics\Services\AccountMetricsSyncer;
use Illuminate\Support\Carbon;

/**
 * INTEG-WEBHOOK-ENGINE-001 — the one place a webhook turns into a read.
 *
 * It is the SAME syncer the scheduler runs, over a short window; a webhook never becomes a second path by
 * which numbers arrive (see `IntegrationWebhookController`). The store window is wider than the ad one
 * because a store event is frequently about an OLDER order: a refund on a three-week-old purchase is a
 * delivery today.
 *
 * Not final, so a test can stand a recording runner in for the two final syncers.
 */
class WebhookSyncRunner
{
    private const COMMERCE_WINDOW_DAYS = 30;

    private const ADS_WINDOW_DAYS = 2;

    public function __construct(
        private readonly StoreSyncer $stores,
        private readonly AccountMetricsSyncer $metrics,
    ) {}

    /** @return object{status: mixed, error?: mixed}|null the run the syncer recorded, or null when the kind has no webhook sync */
    public function run(ExternalAccount $account, ProviderKind $kind, IntegrationWebhookEvent $event): ?object
    {
        $meta = ['source' => 'webhook', 'topic' => $event->topic, 'webhook_event_id' => (string) $event->getKey()];

        /*
         * SALLA-ORDER-WEBHOOK-001 (Owner 2026-12-22: «سجّل في webhook سلة الحدثين order.created/order.updated عشان يوصل كل طلب جديد
         * بمصدره لحظة إنشائه»). A Salla order event names its order: that one order is read from its details, source included,
         * instead of re-reading thirty days of the store for it. A store taking hundreds of orders a day sent as many thirty-day
         * reads, each of which reached the source of at most 500 orders.
         */
        if ($kind === ProviderKind::Commerce && ($id = self::oneOrder($event)) !== null) {
            $out = $this->stores->readOrders($account, [$id]);

            return (object) [
                'status' => $out['stopped'] || ! in_array($out['refused'], [null, 'nothing'], true) ? 'failed' : 'success',
                'error' => $out['stopped'] ? 'Salla refused or throttled the order read.' : ($out['refused'] === null ? null : 'The order was not read: '.$out['refused'].'.'),
            ];
        }

        return match ($kind) {
            ProviderKind::Commerce => $this->stores->sync(
                $account,
                Carbon::now()->subDays(self::COMMERCE_WINDOW_DAYS),
                Carbon::now(),
                $meta,
            ),
            ProviderKind::Advertising => $this->metrics->sync(
                $account,
                Carbon::now()->subDays(self::ADS_WINDOW_DAYS),
                Carbon::now(),
                $meta + ['queued_at' => Carbon::parse($event->received_at)->toIso8601String()],
            ),
            // A measurement source has no webhook to arrive from (GA4 is polling only).
            ProviderKind::Measurement, ProviderKind::Social => null,
        };
    }

    /**
     * The one order a Salla order event is about, or null when the event asks for the store's wider read (a deleted order, an event
     * of another kind, a payload without an id).
     */
    public static function oneOrder(IntegrationWebhookEvent $event): ?string
    {
        $topic = (string) $event->topic;
        if ($event->provider !== 'salla' || ! str_starts_with($topic, 'order.') || $topic === 'order.deleted') {
            return null;
        }

        $id = (is_array($event->payload) ? $event->payload : [])['data']['id'] ?? null;

        return (is_string($id) || is_int($id)) && (string) $id !== '' ? (string) $id : null;
    }
}
