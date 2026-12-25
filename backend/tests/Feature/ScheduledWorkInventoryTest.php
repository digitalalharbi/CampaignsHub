<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Integrations\Console\SyncAdPlatformsCommand;
use Illuminate\Console\Scheduling\Schedule;
use Tests\TestCase;

/**
 * AUTOMATION-FIRST-OPERATIONS-001 — the inventory, pinned so it cannot shrink in silence.
 *
 * The row's next step was «inventory existing schedulers/queues before adding anything», and the
 * inventory turned out to be substantial: sync, structure sync, token refresh, digests, alerts,
 * commerce, FX rates, scheduled reports, pruning, SLA and subscription lifecycle all run on the
 * scheduler already. So the work here is not to build automation — it is to stop it disappearing.
 *
 * The failure this exists to catch is specific and quiet: a command dropped from `routes/console.php`
 * during a refactor. Nothing breaks, no test fails, no page changes — the product simply stops
 * syncing, or stops emailing, and the first person to notice is a customer whose figures went stale
 * a week ago. «No silent background magic» cuts both ways: work that vanishes silently is the same
 * defect as work that appears silently.
 *
 * Written OUT rather than derived from the schedule, deliberately. A test that reads the schedule
 * and asserts the schedule agrees with itself would pass on the day somebody deletes half of it.
 */
final class ScheduledWorkInventoryTest extends TestCase
{
    /**
     * Every command this product depends on running without anybody pressing a button.
     *
     * Adding one here is how a new piece of automation announces itself; removing one is a decision
     * somebody has to make deliberately, in a diff a reviewer can see.
     */
    private const EXPECTED = [
        // AGENTS-ROUTINES-001 — four schedules of one command, each only for projects that opted in.
        'agents:purge-chat',
        // PROPOSAL-LIFECYCLE-001 — pending agent requests past their window are closed hourly.
        'agents:expire-proposals',
        // REPORT-LINK-INSTANT-001 — live links clients read are built ahead (does nothing while the live cache is off).
        'reports:warm-live-links',
        // REPORT-MAIL-SCHEDULE-001 — a report's summary on its rhythm, to the addresses chosen, with a button to one link.
        'reports:send-mail-schedules',
        // STORE-WARM-001 — the analytics store windows read in the last three days are kept built ahead.
        'store:warm-answers',
        // BUDGET-GUARD-001 — a pause is asked for before the approved budget runs out.
        'agents:protect-budgets',
        // CONTINUOUS-015 — a project whose mandate asks for it has its budgets balanced again every N days.
        'agents:optimize-continuously',
        // REBALANCE-011 — a running cross-platform budget move is carried one step further: cuts read back first, then the raises.
        'agents:advance-rebalances',
        'agents:run-routines',
        'alerts:evaluate',
        // AUTO-RULES-001 — due automated rules, each on its own frequency and timezone.
        'automation:evaluate',
        'commerce:sync',
        // SALLA-SOURCE-BACKLOG-001 — the source of orders the sweeps left unread, every ten minutes until none is left.
        'commerce:read-order-sources',
        // INTEG-WEBHOOK-ENGINE-001 — webhook reconciliation, listed always and run only when WEBHOOK_RECONCILE_ENABLED is set.
        'webhooks:reconcile',
        // SALLA-ONBOARD-001 — a Salla store uninstalled 30 days ago has its synced data removed (the retention promised to the merchant).
        'commerce:purge-uninstalled',
        // TIKTOK-MEDIA-002 / CREATIVE-PREVIEWS-001 — covers into our own storage, hourly at :40, only what is due.
        'creatives:backfill-covers',
        // WD-SCHEDULE-001 — last week's DRAFT delivery packs, for the clients that opted in; sending stays the Owner's.
        'delivery:prepare-weekly',
        // DELIVERY-REMINDERS-001 — the chosen reviewer is nudged about a waiting, failed or unsent delivery.
        'delivery:remind',
        // FORMS-PDPL-001 — the evidence around a form submission is anonymised past its form's retention (02:30 daily); the consent record is kept.
        'forms:purge-evidence',
        // EMAIL-DELIVERY-LEDGER-001 — a failed digest comes back after its backoff; the hourly sweep never reached it again.
        'notifications:retry-failed',
        // NOTIF-PUSH-001 — pushes held through quiet hours go out as ONE summary per person; every ten minutes, a few rows.
        'notifications:flush-deferred-push',
        // NOTIF-V2-ENGINE-001 — the shared engine: due digests into the outbox (5 min), the outbox drained in spread batches
        // (1 min), the 7-day unconfirmed notice and the grace-period heads-up (daily).
        'notifications:v2-digests',
        'notifications:v2-send',
        'notifications:v2-internal-scan',
        'notifications:v2-morning-brief',
        'notifications:v2-consent-sweep',
        'notifications:v2-grace-heads-up',
        // NOTIF-V2-EXTERNAL-001 — the review window of held external messages (15 min).
        'notifications:v2-review-sweep',
        // NOTIF-V2-EXTERNAL-001 — the default external events, daily 07:30 Riyadh.
        'notifications:v2-external-events',
        'fx:rates',
        // FX-ENGINE-001 — in-app alerts for a used currency with no rate or a stale one, and the daily money guard (03:00).
        'fx:monitor',
        // ANALYTICS-DATA-001 — the heavy analytics sections pre-aggregated per project every 3 hours (:50), queued and bounded.
        'analytics:build-snapshots',
        /*
         * Added 2026-09-07. `SyncAccountStructureJob::failed()` cannot close a run whose worker
         * vanished, so a structure run had been «running» since 2026-08-26 — twelve days, on a job
         * whose timeout is fifteen minutes — and was blocking the accept command.
         *
         * This test caught its own omission the moment the schedule gained it, which is the whole
         * point of the inventory: a scheduled task nobody wrote down is one nobody maintains.
         */
        'integrations:close-abandoned-runs',
        'integrations:prune-raw',
        // INTEG-SOURCE-REMOVAL-001 — inert until INTEGRATIONS_ABANDONED_SWEEP_ENABLED; hides, never deletes.
        'integrations:sweep-abandoned',
        'integrations:refresh-tokens',
        // Scheduled TWICE under one name (PERF-SYNC-ISOLATION-001): the half-hourly 3-day sweep and the 03:50 `--days=14` pass.
        'integrations:sync',
        'integrations:sync-structure',
        /*
         * Added 2026-10-09 (GA4-INTEGRATION-001). Four-hourly at :25, not half-hourly: the GA4 Data
         * API meters in TOKENS per property per day rather than in requests, so a frequent sweep
         * would spend a client's whole daily allowance re-reading days that did not change — and the
         * exhaustion lands on the client's own Analytics usage as well as ours.
         *
         * This test caught its own omission the moment the schedule gained it, which is what the
         * inventory is for.
         */
        'measurement:sync',
        // SOCIAL-ACCOUNTS-001 — reads the connected social profiles; writes only the social tables.
        'social:sync',
        // PERF-RECOVERY-001 — logs an error when a route p95 or a queue backlog passes its limit.
        'ops:perf-check',
        'notifications:send-alerts',
        'notifications:send-digests',
        // SPEND-SUMMARY-EXTERNAL-RECIPIENTS-001 — hourly from 08:00 Riyadh; ledger rows make it idempotent.
        'notifications:send-spend-summaries',
        'reports:dispatch-scheduled',
        'requests:evaluate-sla',
        'requests:prune-uploads',
        // PRICING-SEATS-001 — hourly; stamps a released ad-account seat near when it was released.
        'seats:reconcile',
        'subscriptions:lifecycle',
        // PROJECT-LIFECYCLE-001 §4 (N2) — daily 02:30; purges only trashed projects past purge_after, warns owners 3 days before.
        'lifecycle:purge-expired',
        // PAY-RECONCILE-001 — every fifteen minutes; asks the gateway only about pending payments past their webhook's window.
        'subscriptions:reconcile-payments',
        // PLATFORM-PAYMENT-ALERTS-001 — every fifteen minutes, offset from the reconcile sweep; reads only, files owner alerts.
        'platform:payment-alerts',
        // FIN-LOOP-001 — at :20 and :50, after each sync; copies spend into each project budget, one replaced row per account-day.
        'funding:refresh',
        // FIN-LOOP-001 — daily at 02:40 Riyadh; fixes last month's summary once per project.
        'funding:close-month',
        // REPORT-LINK-REGION-001 — the free geo database, refreshed when a month old.
        'geoip:refresh',
    ];

    /** @return list<string> the artisan commands the scheduler will actually run */
    private function scheduled(): array
    {
        $commands = [];

        foreach (app(Schedule::class)->events() as $event) {
            // `Schedule::call()` closures have no command string; they are covered by their own tests.
            if (! property_exists($event, 'command') || $event->command === null) {
                continue;
            }

            /*
             * The command line is `'php' 'artisan' 'name' ...` — the artisan name is what a person
             * looking for «is the sync scheduled?» actually searches for.
             */
            if (preg_match("/artisan'?\s+'?([a-z0-9:_-]+)/i", (string) $event->command, $m) === 1) {
                $commands[] = $m[1];
            }
        }

        return array_values(array_unique($commands));
    }

    /** Nothing in the inventory has quietly stopped being scheduled. */
    public function test_every_expected_job_is_still_scheduled(): void
    {
        $scheduled = $this->scheduled();

        foreach (self::EXPECTED as $command) {
            $this->assertContains(
                $command,
                $scheduled,
                "«{$command}» is no longer scheduled — automation that disappears is as silent as automation that appears",
            );
        }
    }

    /**
     * …and nothing is scheduled that this inventory has never heard of.
     *
     * The other direction matters too: a job added without a line here is a job nobody reviewed as
     * automation, which is exactly what «no silent background magic» forbids.
     */
    public function test_nothing_runs_that_the_inventory_does_not_name(): void
    {
        $unknown = array_diff($this->scheduled(), self::EXPECTED);

        $this->assertSame(
            [],
            array_values($unknown),
            'a scheduled command is not named in the inventory: '.implode(', ', $unknown),
        );
    }

    /**
     * The jobs that can overlap say so.
     *
     * A sync, a structure sweep or a token refresh that starts while the last one is still running
     * does not merely waste time — it double-writes, and a duplicated row is the one failure this
     * product's whole money contract is built to prevent. `withoutOverlapping()` is what stops it,
     * and it is invisible unless something asserts it.
     */
    public function test_the_jobs_that_must_not_overlap_say_so(): void
    {
        $mustNotOverlap = [
            'integrations:sync',
            'integrations:sync-structure',
            'integrations:refresh-tokens',
            'notifications:send-digests',
            'notifications:send-spend-summaries',
            'notifications:send-alerts',
            // NOTIF-PUSH-001 — two overlapping flushes could each send a person's summary.
            'notifications:flush-deferred-push',
            // NOTIF-V2-ENGINE-001 — the claim makes a double send impossible; overlap would still be wasted work.
            'notifications:v2-send',
            'notifications:v2-digests',
            'notifications:v2-internal-scan',
            'notifications:v2-morning-brief',
            'commerce:sync',
            'commerce:read-order-sources',
            /*
             * Overlap here costs QUOTA rather than correctness: the unique key on
             * `measurement_daily_metrics` makes a double write an update. Two sweeps reading the
             * same properties would spend a client's Data API tokens twice for one answer, and
             * exhaustion is refused for everybody on that property until midnight.
             */
            'measurement:sync',
            'social:sync',
            'fx:rates',
            'fx:monitor',
            'subscriptions:lifecycle',
            'lifecycle:purge-expired',
            'subscriptions:reconcile-payments',
            'platform:payment-alerts',
            // Two overlapping refreshes write the same keys: harmless (an upsert), but doubled work for nothing.
            'funding:refresh',
        ];

        foreach (app(Schedule::class)->events() as $event) {
            if (! property_exists($event, 'command') || $event->command === null) {
                continue;
            }
            if (preg_match("/artisan'?\s+'?([a-z0-9:_-]+)/i", (string) $event->command, $m) !== 1) {
                continue;
            }
            if (! in_array($m[1], $mustNotOverlap, true)) {
                continue;
            }

            $this->assertNotEmpty(
                $event->withoutOverlapping,
                "«{$m[1]}» may overlap itself — a second run while the first is writing is how a row gets written twice",
            );
        }
    }

    /** PERF-SYNC-ISOLATION-001 — a 3-day half-hourly sweep plus a daily 14-day pass, neither overlapping itself. */
    public function test_the_sync_sweep_is_half_hourly_with_a_daily_fourteen_day_pass(): void
    {
        $events = array_values(array_filter(
            app(Schedule::class)->events(),
            fn ($e) => property_exists($e, 'command') && preg_match("/artisan'?\s+'?integrations:sync'?(\s|$)/", (string) $e->command) === 1,
        ));

        $this->assertCount(2, $events);

        $daily = array_values(array_filter($events, fn ($e) => str_contains((string) $e->command, '--days=14')));
        $this->assertCount(1, $daily);
        $this->assertSame('50 3 * * *', $daily[0]->expression);
        $this->assertSame('Asia/Riyadh', (string) $daily[0]->timezone);

        foreach ($events as $event) {
            $this->assertNotEmpty($event->withoutOverlapping);
        }

        $this->assertSame('3', app(SyncAdPlatformsCommand::class)->getDefinition()->getOption('days')->getDefault());
    }
}
