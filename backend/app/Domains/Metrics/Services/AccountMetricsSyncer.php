<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Services;

use App\Domains\Campaigns\Actions\UpsertCreativeDailyMetrics;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Integrations\Enums\ConnectorStatus;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationRawPayload;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Providers\ReportsAudienceBreakdowns;
use App\Domains\Integrations\Providers\ReportsCreativeInsights;
use App\Domains\Integrations\Providers\ReportsEntityGrains;
use App\Domains\Integrations\Providers\SnapchatConnector;
use App\Domains\Integrations\Registry\AdvertisingConnectorRegistry;
use App\Domains\Integrations\Services\AccountAssignment;
use App\Domains\Integrations\Services\AccountCurrencyLookup;
use App\Domains\Integrations\Services\SharedAccounts;
use App\Domains\Integrations\Support\InsightsAuthorisation;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Domains\Integrations\Support\ProviderRefusal;
use App\Domains\Integrations\Support\ProviderSessionInvalidation;
use App\Domains\Integrations\ValueObjects\SyncResult;
use App\Domains\Metrics\Actions\UpsertDailyMetrics;
use App\Domains\Metrics\Actions\UpsertEntityDailyMetrics;
use App\Domains\Metrics\Audience\AudienceBreakdownSync;
use App\Domains\Metrics\Enums\SyncRunStatus;
use App\Domains\Metrics\Models\EntityDailyMetric;
use App\Domains\Metrics\Models\MetricSyncRun;
use App\Domains\Metrics\Models\PeriodReach;
use App\Domains\Metrics\Support\NoDataReading;
use App\Domains\Projects\Models\Project;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Throwable;

/**
 * SYNC-001 — the pipeline that turns a connector's insights into normalized daily metrics, and records
 * an auditable run for every attempt.
 *
 * The honesty contract this class enforces:
 *  - A connector without real credentials is NOT called. The run says so in words, and its error
 *    category stays `awaiting_credentials`, so "we never tried" is still tellable from "we tried and
 *    it broke" even though both are recorded under the one word §8 allows.
 *  - Every outcome leaves a MetricSyncRun row with its window, its four counts and its error text —
 *    see {@see SyncRunStatus}. A sync that produced nothing says WHERE the rows stopped instead of
 *    silently looking healthy.
 *  - Metrics go through the SAME UpsertDailyMetrics action the rest of the system uses, so a synced
 *    figure and a seeded figure are indistinguishable downstream and the upsert stays idempotent.
 */
final class AccountMetricsSyncer
{
    /** `integrations:sync` runs every thirty minutes (routes/console.php) — this is that, named. */
    private const SWEEP_INTERVAL_MINUTES = 30;

    /** INTEG-UNIFIED-BOUNDARIES-001 — what a run says when the binding went away while it was reading. */
    private const UNLINKED_MID_RUN = 'The account was unlinked from this project (or syncing was switched off) while this run was reading from the provider, so what it read was not stored.';

    public function __construct(
        private readonly AdvertisingConnectorRegistry $registry,
        private readonly UpsertDailyMetrics $upsert,
        private readonly InsightRowNormaliser $normaliser,
        private readonly AccountAssignment $assignment,
        private readonly SyncCheckpoints $checkpoints,
    ) {}

    /**
     * Sync one ad account's insights for a window. Always returns the recorded run.
     *
     * @param  array<string,mixed>  $meta  extra context stored on the run (e.g. ['demo' => true])
     */
    public function sync(ExternalAccount $account, Carbon $from, Carbon $to, array $meta = []): MetricSyncRun
    {
        $connector = $this->registry->get($account->provider);

        $run = new MetricSyncRun;
        $run->forceFill([
            'tenant_id' => $account->tenant_id,
            'project_id' => $this->projectIdFor($account),
            'connection_id' => $account->provider_connection_id,
            'external_account_id' => $account->id,
            'provider' => $account->provider,
            'status' => SyncRunStatus::Running->value,
            'window_start' => $from->toDateString(),
            'window_end' => $to->toDateString(),
            // INTEG-SYNC-ENGINE-001 — the delivery this is. A retry opens its own run, so the ledger shows every attempt.
            'attempts' => is_int($meta['attempt'] ?? null) ? $meta['attempt'] : 1,
            // Written by the JOB at dispatch, so the row can say how long this waited to begin.
            'queued_at' => isset($meta['queued_at']) && is_string($meta['queued_at'])
                ? Carbon::parse($meta['queued_at'])
                : null,
            'started_at' => Carbon::now(),
            'meta' => $meta,
        ])->save();

        /*
         * RUNTIME-100 §15 — an unassigned account is not synced, and its refusal is its own status.
         *
         * Not `failed`: nothing broke. Somebody has authorised us to SEE this account and has not
         * said which project it feeds, and the operator's next move — choose a project — is entirely
         * different from the next move for a provider error. `AccountStructureSyncer` reports the
         * same state under the same name.
         */
        if ($run->project_id === null) {
            return $this->finish(
                $run,
                SyncRunStatus::AwaitingAssignment,
                0,
                'This account is not assigned to a project yet, so nothing was fetched. Assign it to a project first.',
                $account,
            );
        }

        if ($connector === null) {
            return $this->finish($run, SyncRunStatus::Failed, 0, "No connector is registered for provider '{$account->provider}'.", $account);
        }

        /*
         * Bind the account's own connection before asking the connector anything (INTEG-OAUTH-001).
         *
         * The registry hands out ONE instance per platform for the whole process, so an unbound
         * connector has no tokens and — worse — a connector bound in place would carry one tenant's
         * connection into the next tenant's job. `withConnection()` returns a clone for exactly that
         * reason, and this is the only place in the sync path that binds one.
         */
        if ($connector instanceof ApiAdvertisingConnector) {
            $connection = ProviderConnection::withoutGlobalScopes()->find($account->provider_connection_id);

            if ($connection === null) {
                return $this->finish($run, SyncRunStatus::Failed, 0, 'The ad account has no provider connection to sync through.', $account);
            }

            $connector = $connector->withConnection($connection);
        }

        /*
         * Never pretend to call a platform we have no credentials for.
         *
         * Recorded as `failed`, because §8 gives the sync six words and this is not one of them — and
         * the sentence below carries the whole distinction anyway: nothing was fetched, and the fix is
         * an operator's, not a customer's. `last_sync_error_category` still says `awaiting_credentials`
         * so the account can be counted and routed as the setup problem it is.
         */
        if ($connector->status() === ConnectorStatus::AwaitingCredentials) {
            return $this->finish(
                $run,
                SyncRunStatus::Failed,
                0,
                'No credentials for '.$connector->label().' — nothing was fetched, and no request was made. Add credentials to enable this sync.',
                $account,
                category: 'awaiting_credentials',
            );
        }

        /*
         * MONEY-CURRENCY-NEVER-ASSUMED-001 — an account stored without a currency is asked about BEFORE any
         * money is read.
         *
         * Row currency, else account currency, else this: the provider is asked once (see
         * `AccountCurrencyLookup` for what «once» means and why it is not a full discovery refresh) and the
         * answer is recorded on the account. If it still has none, every monetary figure of this run is
         * withheld by the normalisers — original kept, no value, no currency claimed — and the run ends
         * `partial_mapping` / `currency_unknown` below. It is never stored as the reporting currency.
         */
        if ($connector instanceof ApiAdvertisingConnector) {
            $lookup = app(AccountCurrencyLookup::class)->ensure($account, $connector);

            if ($lookup !== AccountCurrencyLookup::KNOWN) {
                $run->forceFill(['meta' => [...(array) ($run->meta ?? []), 'currency_lookup' => $lookup]])->save();
            }
        }

        try {
            $result = $connector->syncInsights($account->external_id, $from->toDateString(), $to->toDateString());
        } catch (Throwable $e) {
            $this->noteInsightsRefusal($connection ?? null, $e->getMessage());

            return $this->finish($run, SyncRunStatus::Failed, 0, $e->getMessage(), $account, $this->counts($connector), $this->categorise($e->getMessage(), $connection ?? null));
        }

        if (! $result->success) {
            $this->noteInsightsRefusal($connection ?? null, $result->message);

            return $this->finish(
                $run,
                SyncRunStatus::Failed,
                0,
                $result->message ?? 'The provider reported a failed sync.',
                $account,
                $this->counts($connector),
                $this->categorise($result->message, $connection ?? null),
            );
        }

        /*
         * Insights ANSWERED, so whatever refusal was remembered is no longer true.
         *
         * Cleared on the evidence rather than on a schedule: the grant that was missing is now
         * present, and the one thing that could prove it just happened. Written only when there is
         * something to clear, so an ordinary sync does not touch the row.
         */
        if (($connection ?? null) !== null && $connection->insights_denied_at !== null) {
            $connection->forceFill(['insights_denied_at' => null])->save();
        }

        /*
         * INTEG-UNIFIED-BOUNDARIES-001 — the binding is re-proved AT the write, not only when the job started.
         *
         * The provider call above took as long as it took; the customer may have unlinked the account, switched syncing off or
         * moved it to another project in the meantime. The write goes through `whileBound()`, which holds the binding row for
         * the length of the write, so a detach cannot slip between the check and the rows.
         */
        $ingested = [0, 0, 0, 0];
        // INTEG-SYNC-ENGINE-001 — a read cut off at a connector's page ceiling is real rows and an incomplete window.
        $truncated = $connector instanceof ApiAdvertisingConnector ? $connector->takeTruncatedReads() : [];
        $held = $this->assignment->whileBound($account, (string) $run->project_id, function () use (&$ingested, $account, $result, $run, $from, $to, $truncated): void {
            $ingested = $this->ingest($account, $result->records, (string) $run->project_id);

            /*
             * INTEG-SYNC-ENGINE-001 — in this transaction, so the rows and the claim that they landed commit together.
             * Whole window or nothing: every page answered, every row placed, no metric refused, no money withheld.
             */
            [$upserted, $skipped, , $unlabelled] = $ingested;
            if ($truncated === [] && $result->refusedMetrics === [] && $skipped === 0 && $unlabelled === 0 && ($result->records === [] || $upserted > 0)) {
                $this->checkpoints->advance($account, (string) $run->project_id, SyncCheckpoints::CAMPAIGN, $from, $to, $run);
            }
        });

        if (! $held) {
            return $this->finish($run, SyncRunStatus::AwaitingAssignment, 0, self::UNLINKED_MID_RUN, $account, $this->counts($connector));
        }

        [$upserted, $skipped, $misfiled, $unlabelled] = $ingested;

        /*
         * REACH-PERIOD-001 — a stored window reach that this sync may have changed is marked stale.
         *
         * A window's reach is the provider's answer at the moment it was fetched. Once new delivery for
         * any day inside that window has arrived, the old answer describes fewer days than the cards
         * now show. Nothing is fetched here — a sweep over many accounts and stored windows used to
         * queue hundreds of jobs. One UPDATE marks the overlapping windows `stale_at`; PeriodReachReader
         * re-requests a stale window lazily, only when a report actually reads it. Windows entirely
         * before the sync are untouched: their delivery did not change.
         */
        PeriodReach::withoutGlobalScopes()
            ->where('external_account_id', $account->getKey())
            ->whereDate('date_to', '>=', $from->toDateString())
            ->whereDate('date_from', '<=', $to->toDateString())
            ->update(['stale_at' => Carbon::now()]);

        /*
         * SNAP-CREATIVE-METRICS-001 — the same window, asked again at the creative level.
         *
         * Campaign totals answer «how is the account doing». They cannot answer «which creative is
         * working», which is what the content library exists for — and until now it had nothing to
         * show, because nobody had asked. This is a separate call to a separate table
         * (`creative_daily_metrics`), so a failure here cannot cost the campaign figures that have
         * already been ingested above.
         *
         * Guarded by the interface: a provider that reports no creative level is never asked, and
         * pays no round trip for it. Failures are swallowed deliberately — creative numbers are an
         * enrichment, and turning a healthy metrics run red because one extra call was throttled
         * would trade a working pipeline for a nicer screen.
         */
        $unlinkedMidRun = false;
        if ($connector instanceof ReportsCreativeInsights) {
            try {
                if ($connector instanceof ApiAdvertisingConnector) {
                    $connector->takeTruncatedReads();
                }

                $creative = $connector->syncCreativeInsights(
                    $account->external_id,
                    $from->toDateString(),
                    $to->toDateString(),
                );

                $creativeTruncated = $connector instanceof ApiAdvertisingConnector ? $connector->takeTruncatedReads() : [];
                $written = null;
                $creativeHeld = $creative->success
                    ? $this->assignment->whileBound($account, (string) $run->project_id, function () use (&$written, $account, $creative, $creativeTruncated, $run, $from, $to): void {
                        $written = app(UpsertCreativeDailyMetrics::class)->execute($account, $creative->records);

                        if ($creativeTruncated === [] && $written['skipped'] === 0 && $written['ambiguous'] === 0 && $written['currency_unknown'] === 0) {
                            $this->checkpoints->advance($account, (string) $run->project_id, SyncCheckpoints::CREATIVE, $from, $to, $run);
                        }
                    })
                    : true;

                if (! $creativeHeld) {
                    $unlinkedMidRun = true;
                    $run->forceFill([
                        'creative_status' => 'failed',
                        'creative_rows' => 0,
                        'creative_error' => Str::limit(self::UNLINKED_MID_RUN, 480),
                    ])->save();
                } elseif ($creative->success) {
                    $unlabelled += $written['currency_unknown'];

                    /*
                     * CONTENT-STATE-SEMANTICS-001 — «it worked and there was nothing» is an ANSWER.
                     *
                     * Recording success with a row count is what lets the Content Library say «لم
                     * يعمل خلال هذه الفترة» for a creative that genuinely did not run, instead of
                     * «لا توجد بيانات» — which is what it also says when a request failed. Those
                     * are opposite situations for an operator: one is a campaign to leave alone,
                     * the other is a pipeline to go and fix.
                     */
                    $run->forceFill([
                        'creative_status' => 'success',
                        'creative_rows' => $written['upserted'],
                        'creative_error' => null,
                        /*
                         * CONTENT-KPI-COVERAGE-002 — what the sweep received, beside what it wrote.
                         *
                         * `creative_rows` alone cannot explain a creative with no figures whose ad
                         * demonstrably ran: «the platform returned nothing for it» and «the platform
                         * named it and this project could not resolve the id» produce the identical
                         * empty table, and they are fixed in different places.
                         *
                         * Merged into the existing meta rather than replacing it — the media sweep
                         * and the entity sweep write their own keys here.
                         */
                        'meta' => [
                            ...(array) ($run->meta ?? []),
                            'creative_rows_received' => $written['rows_received'],
                            'creative_ids_received' => $written['ids_received'],
                            'creative_ids_mapped' => $written['ids_mapped'],
                            'creative_ids_unmapped' => $written['ids_unmapped'],
                            'creative_ids_ambiguous' => $written['ambiguous'],
                            'creative_rows_skipped' => $written['skipped'],
                            'creative_unmapped_sample' => $written['unmapped_sample'],
                            ...($written['currency_unknown'] > 0 ? ['creative_currency_unknown_rows' => $written['currency_unknown']] : []),
                        ],
                    ])->save();
                } else {
                    $run->forceFill([
                        'creative_status' => 'failed',
                        'creative_rows' => 0,
                        // The provider's own words. «Rate limited» and «this account reports no
                        // creative stats» both arrive here and mean entirely different things.
                        'creative_error' => Str::limit((string) ProviderErrorText::forStorage((string) $creative->message), 480),
                    ])->save();
                }
            } catch (Throwable $e) {
                /*
                 * Still swallowed for the RUN's verdict — creative numbers are an enrichment, and
                 * turning a healthy metrics run red because one extra call was throttled would
                 * trade a working pipeline for a nicer screen. But it is no longer swallowed for
                 * the READER: the failure is now written down where the Content Library can find
                 * it and say what actually happened.
                 */
                $run->forceFill([
                    'creative_status' => 'failed',
                    'creative_rows' => 0,
                    'creative_error' => Str::limit((string) ProviderErrorText::forStorage($e->getMessage()), 480),
                ])->save();
            }
        } else {
            /*
             * Never asked, and that is not a failure — it is a fact about the provider.
             *
             * Snapchat, TikTok, Meta, X and LinkedIn implement `ReportsCreativeInsights`. A creative showing «no
             * data» implies numbers that failed to arrive; «هذه المنصة لا توفر بيانات أداء لكل
             * محتوى» is the truth, and it is a different sentence.
             */
            $run->forceFill([
                'creative_status' => 'unsupported',
                'creative_rows' => 0,
                'creative_error' => null,
            ])->save();
        }

        /*
         * METRICS-BACKBONE-001 — the two rungs between a campaign and a creative.
         *
         * `entity_daily_metrics`, `UpsertEntityDailyMetrics`, `fetchEntityInsights()` and
         * `EntityMetricsAggregator` all existed and NOTHING CALLED THEM. The table stayed empty in
         * production, so the Ad Set and Ads tabs had nothing to render and the drill-down stopped at
         * the campaign. A backbone nobody calls is not a backbone.
         *
         * The shape is forced by the API: `breakdown=adsquad` lives on the CAMPAIGN stats endpoint
         * and `breakdown=ad` on the AD SQUAD endpoint, so each rung is swept from its own parents —
         * campaigns give ad squads, ad squads give ads.
         *
         * Same guarantees as the creative call above: a separate table, so a failure here cannot
         * cost the campaign figures already ingested, and failures do not turn a healthy run red.
         */
        /*
         * ADSET-METRICS-TRUTH-001 — asked of every provider that can answer, not of one.
         *
         * This read `instanceof SnapchatConnector`. Everything underneath it — the sweep, the
         * upsert, the aggregator, the drill-down, the Ad Set and Ads tabs — was provider-agnostic
         * and worked for any of them; one `instanceof` decided that of eight platforms exactly one
         * would ever fill the table. A Meta account therefore showed «—» for ad-set spend, CPC, CPM
         * and CPA, which Meta reports perfectly well, and the product printed our silence as the
         * platform's.
         */
        $entityFailure = null;
        if ($unlinkedMidRun) {
            $entityFailure = self::UNLINKED_MID_RUN;
        } elseif ($connector instanceof ReportsEntityGrains) {
            $entityFailure = $this->syncEntityGrains($connector, $account, $run, $from, $to);
            $unlabelled += (int) (($run->meta ?? [])['entity_currency_unknown_rows'] ?? 0);
        }

        /*
         * AUDIENCE-001 — paid delivery by audience dimension, for the providers that declare it.
         * Enrichment: contained, throttled, recorded on the run, never turns the run red.
         */
        if (! $unlinkedMidRun && $connector instanceof ReportsAudienceBreakdowns) {
            try {
                $audience = app(AudienceBreakdownSync::class)->sync($connector, $account, $run, $from, $to);
            } catch (Throwable $e) {
                $audience = ['state' => 'failed', 'reason' => Str::limit((string) ProviderErrorText::forStorage($e->getMessage()), 300)];
            }
            $run->forceFill(['meta' => [...(array) ($run->meta ?? []), 'audience' => $audience]])->save();
        }

        /*
         * MONEY-CURRENCY-NEVER-ASSUMED-001 — the run SAYS that money was withheld for want of a currency.
         *
         * Counted across the three grains (campaign rows here, ad-set/ad and creative rows from their own
         * upserts). The number is written to `meta` whatever the final status is, and appended to any
         * other partial reason, so an operator reading a run that is partial for two reasons sees both.
         */
        $currencyNote = null;
        if ($unlabelled > 0) {
            $campaignRows = $unlabelled - (int) (($run->meta ?? [])['entity_currency_unknown_rows'] ?? 0)
                - (int) (($run->meta ?? [])['creative_currency_unknown_rows'] ?? 0);
            $run->forceFill(['meta' => [
                ...(array) ($run->meta ?? []),
                'currency_unknown_rows' => $campaignRows,
                'currency_unknown_rows_all_grains' => $unlabelled,
            ]])->save();

            $currencyNote = "The ad account's currency is unknown: neither the report rows nor the account state one"
                .match (((array) ($run->meta ?? []))['currency_lookup'] ?? null) {
                    AccountCurrencyLookup::NOT_STATED => ', and '.$connector->label().' did not state one when asked',
                    AccountCurrencyLookup::FAILED => ', and '.$connector->label().' could not be asked',
                    AccountCurrencyLookup::ASKED_RECENTLY => ', and '.$connector->label().' did not state one when last asked',
                    default => '',
                }
            .". The money on {$unlabelled} row(s) was stored WITHHELD (original amount kept, no converted figure, no currency assumed); counts were stored. Refresh the connection's accounts once the platform shows the account's currency, then re-sync the window.";
        }

        /*
         * Keep what the platform said, beside what we made of it (INTEG-RAW-001).
         *
         * Written after the ingest so `normalised_rows` can record how many metrics came OUT of this
         * payload — a body with four hundred rows that produced zero metrics is the signature of a
         * mapping bug, and that comparison is invisible from either half alone.
         */
        if ($connector instanceof ApiAdvertisingConnector) {
            $this->retainRaw($account, $run, $connector->takeRawResponses(), $from, $to, $upserted);
        }

        $parsed = count($result->records);
        $mapped = $parsed - $skipped;

        $counts = [
            'provider_raw_rows' => $this->counts($connector)['provider_raw_rows'] ?? $parsed,
            'parsed_rows' => $parsed,
            'mapped_campaign_rows' => $mapped,
        ];

        /*
         * INTEG-RUNTIME §8 — where the rows stopped decides the word, and the words no longer overlap.
         *
         * The order matters. `no_data` is asked FIRST, because a window the provider had nothing for
         * is not a partial anything and must never be dressed as one: it is the ordinary answer for a
         * paused campaign, a weekend, an account that had not spent yet. It is not an error and no
         * screen may colour it as one.
         *
         * `partial_mapping` is the one that IS ours: the provider answered, and rows named campaigns
         * we have not discovered. On a first sync that usually means structure has not landed yet; on
         * a later one it means discovery is behind. Either way the rows are missing from the client's
         * report and somebody has to act.
         *
         * And `success` requires metrics to have actually landed. `$upserted === 0` with rows mapped
         * means every figure in those rows was one this pipeline does not carry — which is a real
         * gap, reported as `partial_mapping` rather than as a green tick over an empty dashboard.
         */
        if ($parsed === 0) {
            /*
             * META-NO-DATA-READING-001 — rows that arrived and could not be read are not «no data».
             *
             * `no_data` says the provider had nothing for the window. A body holding rows of which not one
             * named an entity we could file it under says something else entirely — the request or the
             * mapping is wrong — and it used to be filed under the same quiet word, where nobody looks.
             */
            if (NoDataReading::of($counts['provider_raw_rows'], $parsed) === NoDataReading::UNREAD_ROWS) {
                return $this->finish(
                    $run,
                    SyncRunStatus::PartialMapping,
                    0,
                    $connector->label()." returned {$counts['provider_raw_rows']} row(s) for this window and none of them could be read as a campaign figure, so nothing was stored. This is not «no data»: the rows arrived. Read the retained provider body for this run.",
                    $account,
                    $counts,
                    NoDataReading::UNREAD_ROWS,
                );
            }

            /*
             * The provider answered with an empty list, and the run says so — with the last day this
             * account does hold a figure for, read once here so «it stopped delivering on the 28th» is on
             * the run rather than something to be worked out from the tables afterwards.
             */
            $run->forceFill(['meta' => [
                ...(array) ($run->meta ?? []),
                'no_data_reading' => NoDataReading::NO_DELIVERY,
                'last_delivery_date' => NoDataReading::lastDeliveryDate((string) $account->getKey()),
            ]])->save();

            return $this->finish(
                $run,
                SyncRunStatus::NoData,
                0,
                null,
                $account,
                $counts,
            );
        }

        if ($skipped > 0) {
            /*
             * SEC-CLUSTER-2 — rows for a campaign still filed under ANOTHER project are not stored.
             *
             * The account is bound to this run's project, but the campaign row says a different one
             * (the structure sync that re-files it has not run, or failed). Stamping the row with the
             * campaign's project would put this account's data into the project it left; stamping it
             * with the binding's would pair it with a campaign filed elsewhere. Neither: it is
             * counted here and lands on the first sync after the structure sync re-files the campaign.
             */
            $note = $misfiled > 0
                ? " {$misfiled} of them named a campaign still filed under another project (the account was re-bound and its structure has not been re-filed yet)."
                : '';

            return $this->finish(
                $run,
                SyncRunStatus::PartialMapping,
                $upserted,
                "{$skipped} of {$parsed} row(s) named a campaign that has not been discovered yet or is not yet filed under this project, so they were not stored.{$note}"
                    .($currencyNote === null ? '' : ' '.$currencyNote),
                $account,
                $counts,
                $misfiled > 0 ? 'campaign_not_refiled' : 'unmapped_rows',
            );
        }

        if ($upserted === 0) {
            return $this->finish(
                $run,
                SyncRunStatus::PartialMapping,
                0,
                "{$parsed} row(s) were matched to a campaign but carried no metric this pipeline stores.",
                $account,
                $counts,
                'unmapped_rows',
            );
        }

        /*
         * ENTITY-GRAIN-FAILURE-001 — a run whose ad-set or ad grain failed is not a success.
         *
         * The campaign figures landed, so this is not `failed`; but the ad and ad-set rows in the
         * window were left as they were, and a green run over them is how a re-sync of 3,979 stale
         * rows reported success while rewriting none of them.
         */
        if ($entityFailure !== null) {
            return $this->finish(
                $run,
                SyncRunStatus::PartialMapping,
                $upserted,
                'Campaign figures were stored; the ad-set/ad grain was not: '.$entityFailure.($currencyNote === null ? '' : ' '.$currencyNote),
                $account,
                $counts,
                // INTEG-THROTTLE-STATUS-001 — a platform that said «too many requests» is waited out, not reported as a failed link.
                ProviderRefusal::isThrottle($entityFailure) ? 'provider_rate_limited' : 'entity_grain_failed',
            );
        }

        if ($currencyNote !== null) {
            return $this->finish(
                $run,
                SyncRunStatus::PartialMapping,
                $upserted,
                $currencyNote,
                $account,
                $counts,
                'currency_unknown',
            );
        }

        /*
         * INTEG-SYNC-ENGINE-001 — stopped at the page ceiling with the provider still holding pages. What was read is stored; the rest
         * of the window is missing from every total, so this is not a success and the checkpoint did not move.
         */
        if ($truncated !== []) {
            return $this->finish(
                $run,
                SyncRunStatus::PartialMapping,
                $upserted,
                'The read stopped at the page ceiling with more pages to come ('.implode(', ', $truncated).'), so this window was stored incomplete.',
                $account,
                $counts,
                'pages_truncated',
            );
        }

        /*
         * TIKTOK-METRIC-REFUSAL-001 — the provider refused some metric fields by name; the rest of the
         * report landed. Partial, and it says which, so nobody reads the missing stage as «none».
         */
        if ($result->refusedMetrics !== []) {
            return $this->finish(
                $run,
                SyncRunStatus::PartialMapping,
                $upserted,
                $connector->label().' refused the metric field(s) '.implode(', ', $result->refusedMetrics).'; they were left out and the rest of the report was stored.',
                $account,
                $counts,
                'metrics_refused',
            );
        }

        /*
         * X-NO-ACTIVITY-001 — a success whose every stored figure is zero says so, on the run, so the screens can read
         * «ناجحة — لا نشاط». The status stays `success`: the platform answered in full and the zeros were stored.
         */
        if ($this->recordsAreAllZero($result->records)) {
            $run->forceFill(['meta' => [...(array) ($run->meta ?? []), 'no_activity' => true]])->save();
        }

        return $this->finish($run, SyncRunStatus::Success, $upserted, null, $account, $counts);
    }

    /**
     * @param  list<array<string,mixed>>  $records
     */
    private function recordsAreAllZero(array $records): bool
    {
        if ($records === []) {
            return false;
        }

        foreach ($records as $row) {
            foreach ($row as $key => $value) {
                if (in_array($key, ['date', 'campaign_id', 'currency'], true) || $value === null) {
                    continue;
                }
                if (! is_numeric($value) || (float) $value !== 0.0) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * What the platform handed the connector, when the connector is one that counts.
     *
     * The sandbox connector is not an `ApiAdvertisingConnector` and measures nothing, so its runs
     * record NULL rather than a zero it never observed.
     *
     * @return array<string,int|null>
     */
    /**
     * WHICH account was refused — META-INSIGHTS-GRANT-001, the account half.
     *
     * «(#200) Ad account owner has NOT grant ads_management or ads_read permission» names an AD
     * ACCOUNT's grant, and one authorisation can hold many accounts with different answers. Filed as
     * `provider_error` it read as «Meta is broken»; filed here it reads as «this account is not
     * granted», which is the sentence somebody can act on — they go to Business Manager and grant it
     * on that asset, for that user.
     *
     * The connection-level record beside this answers a different question — «can this authorisation
     * read insights at all?» — and both are needed: the connection decides what the card offers, the
     * account decides which name the card says.
     */
    private function categorise(?string $message, ?ProviderConnection $connection = null): string
    {
        // META-SESSION-190-001 — an invalidated token is the connection's to fix by reconnecting, and is marked there.
        if (app(ProviderSessionInvalidation::class)->record($connection, $message)) {
            return 'token_invalidated';
        }

        return InsightsAuthorisation::refusedBy($message) ? 'insights_not_authorised' : 'provider_error';
    }

    /**
     * META-INSIGHTS-GRANT-001 — remember a refusal the scope list could never have predicted.
     *
     * «(#200) Ad account owner has NOT grant ads_management or ads_read permission» is decided by the
     * ad account's owner in Business Manager AFTER consent, so a token whose granted scopes name
     * `ads_read` is refused all the same. Nothing but the provider's own answer can establish it, and
     * without this the page kept showing a green connection over a sync that could never succeed —
     * every layer reporting success and no figure ever arriving.
     *
     * Stamped once. A second failure does not move the timestamp, because «since when» is the useful
     * fact and re-stamping it every half hour would make an old problem look new.
     */
    private function noteInsightsRefusal(?ProviderConnection $connection, ?string $message): void
    {
        if ($connection === null || $connection->insights_denied_at !== null) {
            return;
        }

        if (! InsightsAuthorisation::refusedBy($message)) {
            return;
        }

        $connection->forceFill(['insights_denied_at' => Carbon::now()])->save();
    }

    private function counts(object $connector): array
    {
        return $connector instanceof ApiAdvertisingConnector
            ? ['provider_raw_rows' => $connector->takeRawInsightRows()]
            : [];
    }

    /**
     * Every metric a connector may report and this pipeline will carry (PIPELINE-METRICS-001).
     *
     * Read from `MetricsAggregator::readKeys()` rather than written out here, and that is the whole
     * point. This used to be a literal list of seven — `spend, impressions, clicks, conversions,
     * revenue, reach, video_views` — while the aggregator read eighteen. So a connector could map
     * `add_to_cart` perfectly, from the platform's own correct field, and the figure was DROPPED on
     * this line before it ever reached storage. Nothing failed, nothing was logged: the funnel simply
     * had no add-to-cart stage, on every platform, forever.
     *
     * Two lists describing one thing is how that happens, so there is now one. A key the engine reads
     * is a key the syncer carries, by construction.
     *
     * DERIVED metrics are deliberately absent and must stay absent. `readKeys()` returns only the
     * additive keys — the ones `metric_definitions.is_additive` marks true — because `frequency`,
     * `roas`, `ctr`, `cpa` and the rest are computed FROM sums and are meaningless when summed
     * themselves. A stored daily `frequency` added across thirty days is not a frequency; it is a
     * number with no referent. They are computed at read time, and a zero denominator yields null
     * rather than 0.
     *
     * @return list<string>
     */
    private static function carriedKeys(): array
    {
        return MetricsAggregator::readKeys();
    }

    /**
     * METRICS-BACKBONE-001 — ad-squad then ad metrics, each swept from its own parents.
     *
     * Runs after the campaign ingest and writes only to `entity_daily_metrics`, so nothing here can
     * disturb a figure any existing surface already reads.
     *
     * Every failure is contained. `fetchEntityInsights()` already isolates one parent's failure from
     * the rest; this wraps the whole grain so a provider change cannot cost the metrics run.
     */
    private function syncEntityGrains(
        ReportsEntityGrains $connector,
        ExternalAccount $account,
        MetricSyncRun $run,
        Carbon $from,
        Carbon $to,
    ): ?string {
        /*
         * The campaigns this account owns — the parents of the ad-squad grain.
         *
         * SANDBOX-PROD-001 / SNAP-AD-STATS-ROUTE-001 — a row the SANDBOX wrote is never asked of a
         * live provider.
         *
         * Production recorded «Snapchat Marketing API could not return ad stats: Request URL can not
         * be correctly processed [path: /v1/campaigns/sbx-cmp-1/stats]» on the live bound account,
         * and the diagnosis then counted them: TWO sandbox campaigns sitting under that account —
         * `sbx-cmp-1` and `sbx-cmp-2`, the pair `SandboxAdvertisingConnector` seeds. This plucked
         * every `external_id` it found, so both became live Snapchat requests on every sweep: 48
         * sweeps a day, 96 refusals the provider was right to give, each one an unexplained line in
         * a run log somebody has to read past to find a real failure.
         *
         * The rule is the one SANDBOX-PROD-001 already draws, one layer down: the sandbox may write
         * rows, and those rows may never leave for a real API. Filtered on the connector's own
         * `raw.sandbox` marker rather than on an `sbx-` prefix — a prefix is a guess about a string,
         * and a provider is entitled to name a real campaign anything it likes.
         *
         * The rows are NOT deleted and the census that found them is not removed: `integrations:diagnose`
         * keeps printing «SANDBOX campaigns on this account: N», so they stay visible instead of
         * becoming a silent exclusion nobody can audit. Why they are there at all is still open.
         */
        $campaigns = ExternalCampaign::withoutGlobalScopes()
            ->where('external_account_id', $account->id)
            ->where(function ($q): void {
                // NOT `orWhereJsonDoesntContain('raw->sandbox', true)`: on PostgreSQL a live campaign's
                // body has no `sandbox` key, `NOT (NULL @> 'true')` is NULL, and every real campaign
                // dropped out — the sweep asked for 0 campaigns and the ad grains were never refreshed.
                $q->whereNull('raw')
                    ->orWhereNull('raw->sandbox')
                    ->orWhereJsonDoesntContain('raw->sandbox', true);
            })
            ->pluck('external_id', 'id');

        $squadThrown = null;
        $squadRows = $this->grain(
            fn (): SyncResult => $connector->entityInsights(
                $account->external_id, ReportsEntityGrains::AD_SET,
                $campaigns->values()->all(), $from->toDateString(), $to->toDateString(),
            ),
            $squadThrown,
        );
        // Read now: the ad sweep below resets the connector's own record of a refusal.
        $squadFailure = ProviderErrorText::forStorage($squadThrown ?? $connector->lastEntityFailure()) ?? $this->cutOffAtPageCeiling($connector);

        /*
         * The sweep resolves the provider's ids against what the structure sync already discovered.
         * An entity we have not discovered is skipped by the upsert rather than invented — the
         * structure sweep owns identity and this owns numbers.
         */
        $squads = ExternalAdSet::withoutGlobalScopes()
            ->whereIn('external_campaign_id', $campaigns->keys())
            ->get(['id', 'external_id', 'project_id', 'tenant_id', 'external_campaign_id']);

        $knownSquads = [];
        foreach ($squads as $squad) {
            $knownSquads[(string) $squad->external_id] = [
                'id' => (string) $squad->getKey(),
                'project_id' => (string) $squad->project_id,
                'tenant_id' => (string) $squad->tenant_id,
                'campaign_id' => $squad->external_campaign_id === null ? null : (string) $squad->external_campaign_id,
                'ad_set_id' => null,
            ];
        }

        // SEC-CLUSTER-2 — only entities filed under the project the account is bound to are written to.
        $knownSquads = $this->filedUnder($knownSquads, $account, (string) $run->project_id);

        // INTEG-UNIFIED-BOUNDARIES-001 — each grain's write re-proves the binding, like the campaign write.
        $unlinked = false;
        $parents = $campaigns->count();
        $upsertGrain = function (string $type, array $rows, array $known, ?string $fetchFailure) use ($account, $run, &$unlinked, $from, $to, $parents): array {
            $result = ['upserted' => 0, 'skipped' => 0, 'unkeyed' => 0, 'currency_unknown' => 0];
            $held = $this->assignment->whileBound($account, (string) $run->project_id, function () use (&$result, $account, $type, $rows, $known, $run, $fetchFailure, $from, $to, $parents): void {
                $result = app(UpsertEntityDailyMetrics::class)->execute($account, $type, $rows, $known, (string) $run->getKey());

                // INTEG-SYNC-ENGINE-001 — a grain with no parent to ask read nothing, so it claims nothing.
                if ($fetchFailure === null && $parents > 0 && $result['skipped'] === 0 && $result['unkeyed'] === 0 && $result['currency_unknown'] === 0 && ($rows === [] || $result['upserted'] > 0)) {
                    $this->checkpoints->advance($account, (string) $run->project_id, $type === EntityDailyMetric::AD_SET ? SyncCheckpoints::AD_SET : SyncCheckpoints::AD, $from, $to, $run);
                }
            });
            $unlinked = $unlinked || ! $held;

            return $result;
        };

        $squadResult = $upsertGrain(EntityDailyMetric::AD_SET, $squadRows, $knownSquads, $squadFailure);
        $squadFailure = $unlinked
            ? self::UNLINKED_MID_RUN
            : ($squadFailure ?? $this->nothingPlaced('ad-set', count($squadRows), $squadResult['upserted'], $squadResult['unkeyed'], $squadRows));

        $adThrown = null;
        $adRows = $unlinked ? [] : $this->grain(
            /*
             * Ads come from the CAMPAIGN endpoint, not the ad-squad one.
             *
             * The current API documents both `breakdown=ad` and `breakdown=adsquad` on
             * `campaigns/{id}/stats`; the ad-squad endpoint documents no breakdown at all. Sweeping
             * ads from their squads therefore asked 187 times for something that endpoint does not
             * offer — which is exactly the shape of «every call refused, table silently empty».
             *
             * Asking campaigns for both grains is also 89 calls instead of 187 + 89.
             */
            fn (): SyncResult => $connector->entityInsights(
                $account->external_id, ReportsEntityGrains::AD,
                $campaigns->values()->all(),
                $from->toDateString(), $to->toDateString(),
            ),
            $adThrown,
        );
        $adFailure = $unlinked ? self::UNLINKED_MID_RUN : (ProviderErrorText::forStorage($adThrown ?? $connector->lastEntityFailure()) ?? $this->cutOffAtPageCeiling($connector));

        $ads = ExternalAd::withoutGlobalScopes()
            ->whereIn('external_ad_set_id', $squads->modelKeys())
            ->get(['id', 'external_id', 'project_id', 'tenant_id', 'external_campaign_id', 'external_ad_set_id']);

        $knownAds = [];
        foreach ($ads as $ad) {
            $knownAds[(string) $ad->external_id] = [
                'id' => (string) $ad->getKey(),
                'project_id' => (string) $ad->project_id,
                'tenant_id' => (string) $ad->tenant_id,
                'campaign_id' => $ad->external_campaign_id === null ? null : (string) $ad->external_campaign_id,
                'ad_set_id' => $ad->external_ad_set_id === null ? null : (string) $ad->external_ad_set_id,
            ];
        }

        $knownAds = $this->filedUnder($knownAds, $account, (string) $run->project_id);

        $adResult = $unlinked
            ? ['upserted' => 0, 'skipped' => 0, 'unkeyed' => 0, 'currency_unknown' => 0]
            : $upsertGrain(EntityDailyMetric::AD, $adRows, $knownAds, $adFailure);
        $adFailure = $unlinked
            ? self::UNLINKED_MID_RUN
            : ($adFailure ?? $this->nothingPlaced('ad', count($adRows), $adResult['upserted'], $adResult['unkeyed'], $adRows));

        /*
         * Record WHY the grains are empty, when they are.
         *
         * An empty `entity_daily_metrics` has two completely different causes — no sweep has run
         * since the ingest was wired, or the platform refused every call — and a row count cannot
         * tell them apart. The run already carries a `meta` column; putting the first refusal there
         * costs no migration and makes the next diagnostic explain itself instead of guessing.
         */
        $run->forceFill([
            'meta' => [
                ...(array) ($run->meta ?? []),
                'entity_ad_sets' => $squadResult['upserted'],
                'entity_ads' => $adResult['upserted'],
                /*
                 * What was ASKED and what CAME BACK, beside what was written: «0 rows written» is three
                 * different facts — no parent to ask, the platform answered with nothing, or rows came
                 * back that matched no discovered entity — and only these numbers tell them apart.
                 */
                'entity_parents_asked' => $campaigns->count(),
                'entity_ad_sets_fetched' => count($squadRows),
                'entity_ad_sets_skipped' => $squadResult['skipped'],
                'entity_ad_sets_unkeyed' => $squadResult['unkeyed'],
                'entity_ads_fetched' => count($adRows),
                'entity_ads_skipped' => $adResult['skipped'],
                'entity_ads_unkeyed' => $adResult['unkeyed'],
                'entity_failure' => $squadFailure ?? $adFailure,
                'entity_ad_sets_failure' => $squadFailure,
                'entity_ads_failure' => $adFailure,
                ...($squadResult['currency_unknown'] + $adResult['currency_unknown'] > 0
                    ? ['entity_currency_unknown_rows' => $squadResult['currency_unknown'] + $adResult['currency_unknown']]
                    : []),
            ],
        ])->save();

        return $squadFailure ?? $adFailure;
    }

    /** INTEG-SYNC-ENGINE-001 — the grain's failure, when the read it just made stopped at the connector's page ceiling. */
    private function cutOffAtPageCeiling(object $connector): ?string
    {
        $cut = $connector instanceof ApiAdvertisingConnector ? $connector->takeTruncatedReads() : [];

        return $cut === [] ? null : 'The read stopped at the page ceiling with more pages to come ('.implode(', ', $cut).').';
    }

    /**
     * SEC-CLUSTER-2 — drop discovered entities still filed under a project other than the account's binding.
     *
     * Their rows would otherwise be stamped with the project the account left. They are skipped (and
     * counted as skipped by the upsert), and land once the structure sync re-files them.
     *
     * @param  array<string,array{id:string,project_id:string,tenant_id:string,campaign_id:?string,ad_set_id:?string}>  $known
     * @return array<string,array{id:string,project_id:string,tenant_id:string,campaign_id:?string,ad_set_id:?string}>
     */
    private function filedUnder(array $known, ExternalAccount $account, string $projectId): array
    {
        // SHARED-ACCOUNT-PROJECTS-001 — an account shared by campaign feeds its home project AND each project whose
        // campaigns it carries; an entity filed under any of them is current, and its row keeps the entity's project.
        $fed = app(SharedAccounts::class)->projectsFed($account, $projectId);

        return array_filter($known, static fn (array $e): bool => in_array($e['project_id'], $fed, true));
    }

    /**
     * One grain's fetch, with its failure contained.
     *
     * The failure is contained, not discarded: `$failure` receives what was thrown, so the run can
     * say the grain failed instead of reading success over rows it never rewrote.
     *
     * @param  callable(): (SyncResult|list<array<string,mixed>>)  $fetch
     * @return list<array<string,mixed>>
     */
    private function grain(callable $fetch, ?string &$failure = null): array
    {
        try {
            $result = $fetch();

            /*
             * A connector may report a failure without throwing: Snapchat's `syncEntityInsights()`
             * catches everything and returns `SyncResult::failed($message)`. Reading only `->records`
             * turned that into an empty, successful grain — the message is kept now.
             */
            if ($result instanceof SyncResult) {
                if (! $result->success) {
                    $failure = Str::limit((string) ProviderErrorText::forStorage($result->message ?? 'The platform reported a failure with no message.'), 480);
                }

                return $result->records;
            }

            return $result;
        } catch (Throwable $e) {
            $failure = Str::limit((string) ProviderErrorText::forStorage(class_basename($e).': '.$e->getMessage()), 480);

            return [];
        }
    }

    /** Rows came back and none matched a discovered entity: nothing was written, and that is not a success. */
    /**
     * Why a grain that answered stored nothing — and WHOSE gap it is.
     *
     * «None matched a discovered entity» sends an operator to the structure sweep. When every row
     * came back with no `entity_id` at all, the structure sweep is innocent: the connector built its
     * rows under another key and the upsert never read an id to match. That is a defect in this
     * product, and the sentence names it so the next diagnostic reads the cause and not the symptom.
     *
     * @param  list<array<string,mixed>>  $rows
     */
    private function nothingPlaced(string $grain, int $fetched, int $upserted, int $unkeyed = 0, array $rows = []): ?string
    {
        if ($fetched === 0 || $upserted > 0) {
            return null;
        }

        if ($unkeyed === $fetched) {
            $keys = implode(', ', array_keys($rows[0] ?? []));

            return "{$fetched} {$grain} row(s) came back and none carried an entity_id — the connector does not speak the grain contract (row keys: {$keys}), so none was stored.";
        }

        return "{$fetched} {$grain} row(s) came back and none matched a discovered {$grain}, so none was stored.";
    }

    /**
     * Map provider insight rows onto normalized metrics.
     *
     * @param  array<int,array<string,mixed>>  $records
     * @return array{0:int,1:int,2:int,3:int} [upserted metric rows, skipped records, of which: campaign still filed under another
     *                                        project, records whose money was withheld for want of a currency]
     */
    private function ingest(ExternalAccount $account, array $records, string $projectId): array
    {
        // Mapping lives in its own class (FX-001): this method is pipeline plumbing, and what a row
        // MEANS — including which currency its money is in — is a separate question with its own tests.
        [$metrics, $skipped, $misfiled, $unlabelled] = $this->normaliser->normalise($account, $records, self::carriedKeys(), $projectId);

        if ($metrics !== []) {
            $this->upsert->handle($metrics);
        }

        return [count($metrics), $skipped, $misfiled, $unlabelled];
    }

    /**
     * Store the platform's own bodies for this run.
     *
     * One row per response — not one concatenated blob — because a window that needed three paginated
     * calls is three answers, and a dispute about one of them should not require unpicking the others.
     *
     * @param  list<array<string,mixed>>  $payloads
     */
    private function retainRaw(
        ExternalAccount $account,
        MetricSyncRun $run,
        array $payloads,
        Carbon $from,
        Carbon $to,
        int $normalisedRows,
    ): void {
        foreach ($payloads as $index => $payload) {
            IntegrationRawPayload::withoutGlobalScopes()->create([
                'tenant_id' => $account->tenant_id,
                'external_account_id' => $account->id,
                'sync_run_id' => $run->getKey(),
                'provider' => $account->provider,
                'resource' => 'insights',
                'window_start' => $from->toDateString(),
                'window_end' => $to->toDateString(),
                'payload' => $payload,
                // The count belongs to the run, so it is attributed to the first payload rather than
                // divided by a guess about which call produced which row.
                'normalised_rows' => $index === 0 ? $normalisedRows : 0,
                'fetched_at' => Carbon::now(),
            ]);
        }
    }

    /**
     * @param  array<string,int|null>  $counts  whichever of the four numbers this outcome measured
     * @param  string|null  $category  why it did not work, as something countable
     */
    private function finish(
        MetricSyncRun $run,
        SyncRunStatus $status,
        int $upserted,
        ?string $error,
        ?ExternalAccount $account = null,
        array $counts = [],
        ?string $category = null,
    ): MetricSyncRun {
        $run->forceFill([
            'status' => $status->value,
            'metrics_upserted' => $upserted,
            // Absent stays absent: a refusal that never reached the provider measured nothing, and
            // writing 0 would claim a count that was never taken.
            'provider_raw_rows' => $counts['provider_raw_rows'] ?? null,
            'parsed_rows' => $counts['parsed_rows'] ?? null,
            'mapped_campaign_rows' => $counts['mapped_campaign_rows'] ?? null,
            'finished_at' => Carbon::now(),
            // Guzzle appends the failing URL to a connection error, and Meta's `paging.next` carries the access token in its query.
            'error' => ProviderErrorText::forStorage($error),
        ])->save();

        if ($account !== null) {
            $this->checkpoint($account, $status, $category);

            /*
             * The connection's last successful sync, written where the fact occurs. The project panel
             * read this column and nothing had ever written it, so it was always «never». A partial
             * or failed run is not a success; a `no_data` run is — the platform answered in full.
             */
            if (in_array($status, [SyncRunStatus::Success, SyncRunStatus::NoData], true) && $account->provider_connection_id !== null) {
                ProviderConnection::withoutGlobalScopes()
                    ->whereKey($account->provider_connection_id)
                    ->update(['last_successful_sync_at' => Carbon::now()]);
            }
        }

        return $run;
    }

    /**
     * Which project this run belongs to — METRICS-RUN-PROJECT-001.
     *
     * ## The half of ASSIGN-PROJECT-001 that survived its own fix
     *
     * `AccountStructureSyncer` had exactly this method and exactly this bug, and it was fixed. This
     * copy was not, and it ended:
     *
     * ```php
     * return Project::withoutGlobalScopes()->where('tenant_id', …)->orderBy('created_at')->value('id');
     * ```
     *
     * `MetricSyncRun` carries `BelongsToProject`, and `SyncRunController` lists runs project-scoped.
     * So a metrics run for an account assigned to client B — doing exactly what it was told — was
     * filed under client A's oldest project for as long as it had no campaigns yet, which is
     * precisely the window a FIRST sync runs in. Client A's operator then read sync history naming
     * client B's provider, account and row counts, and `DataFreshnessService` computed A's freshness
     * from B's runs.
     *
     * Two copies of one rule, one of them corrected. That is what let it survive a review of the fix,
     * and is why the answer now comes from `AccountAssignment` — the single place that knows.
     *
     * There is no second answer, deliberately. An «existing campaign wins» fallback reads as harmless
     * — it only keeps work where it already is — but it is a second route by which data can enter a
     * project nobody assigned it to, and it can only fire for an account the worker has already
     * refused. One rule, one source, and nothing that was filed before is moved or deleted.
     */
    private function projectIdFor(ExternalAccount $account): ?string
    {
        return $this->assignment->projectIdFor($account);
    }

    /**
     * RUNTIME-100 §30 — write the account's checkpoint from the outcome, once, in one place.
     *
     * `last_synced_at` used to be set inside `retainRaw()`, which is a method about keeping the
     * provider's raw bodies. Two consequences, both wrong and both quiet: a connector that is not an
     * `ApiAdvertisingConnector` synced successfully and the account still read «never synced»; and
     * the stamp was written BEFORE `finish()` decided the status, so a run that ended «the provider
     * returned no insight rows» had already claimed a sync.
     *
     * A checkpoint belongs to the outcome, so it is written where the outcome is decided.
     */
    private function checkpoint(ExternalAccount $account, SyncRunStatus $status, ?string $category): void
    {
        /*
         * `no_data` counts as a successful reach.
         *
         * We asked, the provider answered, and the answer was «nothing happened». That is a completed
         * conversation, and stamping `last_synced_at` for it is what stops a quiet account drifting
         * into «never synced» and then into a staleness alert nobody should receive.
         */
        $succeeded = in_array($status, [SyncRunStatus::Success, SyncRunStatus::NoData, SyncRunStatus::PartialMapping], true);

        $account->forceFill([
            // Every outcome is an attempt, including the refusals. «We tried and it failed» and «we
            // never tried» were the same absent timestamp until this line existed.
            'last_sync_attempt_at' => Carbon::now(),
            'last_synced_at' => $succeeded ? Carbon::now() : $account->last_synced_at,
            'last_sync_error_category' => $this->errorCategory($status, $category),
            'next_sync_at' => Carbon::now()->addMinutes(self::SWEEP_INTERVAL_MINUTES),
        ])->save();
    }

    /**
     * WHY it did not work, as a category — because the category is what decides who acts.
     *
     * An operator adds credentials; a customer re-authorises; nobody at all acts on a provider having
     * a bad minute. A free-text message cannot be grouped, counted or routed, and every screen that
     * wanted to say «1 حساب يحتاج انتباه» had nothing to count.
     */
    private function errorCategory(SyncRunStatus $status, ?string $category): ?string
    {
        return match ($status) {
            SyncRunStatus::AwaitingAssignment => 'awaiting_assignment',
            // `awaiting_credentials` and `provider_error` are both `failed` runs and are NOT the same
            // problem: one is an operator adding keys, the other is a platform having a bad minute.
            SyncRunStatus::Failed => $category ?? 'provider_error',
            SyncRunStatus::PartialMapping => $category ?? 'unmapped_rows',
            /*
             * `success` and `no_data` carry NO category, and `no_data` is the one worth stating.
             *
             * A window the provider genuinely had no rows for is not a fault and nobody should be
             * paged about it. Marking an account as needing attention because it did not spend last
             * Tuesday would fill the attention count with noise and train people to ignore it.
             */
            default => null,
        };
    }
}
