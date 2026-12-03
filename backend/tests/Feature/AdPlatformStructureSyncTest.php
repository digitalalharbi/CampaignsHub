<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Enums\LeadDestination;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Services\CampaignDestinations;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Jobs\SyncAccountStructureJob;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationRawPayload;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Integrations\Sync\AccountStructureSyncer;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * STRUCT-001 — the discovery half of the pipeline: campaigns → ad sets → ads → creatives.
 *
 * ## What these tests prove, and what they cannot
 *
 * They prove the adapters read each platform's OWN shape correctly and that the importer places rows
 * against parents it already holds. Every response here is faked, so they are statements about our
 * parsing and never about anybody's API — no install in this repository holds credentials for any of
 * the six, and all six remain **Awaiting Credentials**.
 *
 * The two claims worth writing down separately are the ones a generic model would have got wrong:
 * LinkedIn has no ad-set level and must not be given a synthetic one, and a row naming a parent we
 * have not discovered is skipped and COUNTED rather than attached to a guess.
 */
final class AdPlatformStructureSyncTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Project $project;

    /** @var list<string> */
    private array $strayRequests = [];

    protected function assertPostConditions(): void
    {
        $this->assertSame([], $this->strayRequests, 'A test in this class asked for a URL its Http::fake does not answer.');
    }

    protected function setUp(): void
    {
        parent::setUp();

        /*
         * Hermetic by construction. `Http::fake([...])` lets an unmatched URL through to the real network,
         * and a Meta per-node read (`v25.0/420?fields=thumbnail_url`) reached graph.facebook.com in a local
         * run: a DNS stall then failed the suite on cURL 28. `MetaConnector::readEach()` catches what a
         * refused node throws, so a stray request would be swallowed, and tearDown fails on the log line.
         */
        Http::preventStrayRequests();
        $this->strayRequests = [];
        Log::listen(function (MessageLogged $log): void {
            if (str_contains(json_encode($log->context) ?: '', 'without a matching fake')) {
                $this->strayRequests[] = (string) json_encode($log->context);
            }
        });

        $this->tenant = Tenant::create(['name' => 'Struct', 'slug' => 'struct-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);

        $workspace = ClientWorkspace::create([
            'tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active',
        ]);

        $this->project = Project::create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $workspace->id,
            'name' => 'P', 'status' => 'active',
        ]);
    }

    // ── The full chain, on the platform with all three levels ─────────────────────────────────

    public function test_meta_discovers_campaigns_then_ad_sets_then_ads_and_their_creatives(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/420?*' => Http::response(['id' => '420']),
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [
                ['id' => '120', 'name' => 'Ramadan', 'status' => 'ACTIVE', 'objective' => 'OUTCOME_SALES', 'daily_budget' => '15000'],
            ]]),
            'graph.facebook.com/*/adsets*' => Http::response(['data' => [
                [
                    'id' => '220', 'campaign_id' => '120', 'name' => 'Riyadh 25-45', 'status' => 'ACTIVE',
                    'optimization_goal' => 'OFFSITE_CONVERSIONS', 'bid_strategy' => 'LOWEST_COST_WITHOUT_CAP',
                    'daily_budget' => '5000',
                    'targeting' => ['geo_locations' => ['countries' => ['SA']], 'age_min' => 25, 'age_max' => 45],
                ],
            ]]),
            'graph.facebook.com/*/ads*' => Http::response(['data' => [
                [
                    'id' => '320', 'adset_id' => '220', 'campaign_id' => '120', 'name' => 'Video A',
                    'status' => 'ACTIVE', 'effective_status' => 'PENDING_REVIEW',
                    'creative' => ['id' => '420', 'name' => 'Ramadan Hero', 'object_type' => 'VIDEO', 'thumbnail_url' => 'https://scontent.example/t.jpg'],
                ],
            ]]),
        ]);

        $run = app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame('success', $run->status, (string) $run->error);

        $campaign = ExternalCampaign::withoutGlobalScopes()->where('external_id', '120')->firstOrFail();
        $this->assertSame($this->project->id, $campaign->project_id);
        // Meta states budgets in minor units; the edge divides so nothing downstream has to know.
        $this->assertSame('150.0000', $campaign->daily_budget);

        $set = ExternalAdSet::withoutGlobalScopes()->where('external_id', '220')->firstOrFail();
        $this->assertSame($campaign->id, $set->external_campaign_id);
        $this->assertSame('offsite_conversions', $set->optimization_goal);
        $this->assertSame('50.0000', $set->daily_budget);
        $this->assertSame(['SA'], $set->targeting['countries']);
        $this->assertSame('api', $set->source_type);
        $this->assertFalse((bool) $set->is_demo);

        $ad = ExternalAd::withoutGlobalScopes()->where('external_id', '320')->firstOrFail();
        $this->assertSame($set->getKey(), $ad->external_ad_set_id);
        $this->assertSame($campaign->id, $ad->external_campaign_id);
        $this->assertSame('pending', $ad->review_status);

        $creative = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '420')->firstOrFail();
        $this->assertSame($creative->getKey(), $ad->creative_id);
        $this->assertSame('video', $creative->format);
        $this->assertSame('https://scontent.example/t.jpg', $creative->thumbnail_url);

        // The account now knows when its STRUCTURE was last pulled — a different clock from metrics.
        $this->assertNotNull($account->refresh()->last_structure_synced_at);
        $this->assertNull($account->last_synced_at);
    }

    /**
     * META-CATALOG-THUMBNAILS-001 — a catalog creative (no hash, no video) is read again at 1080, so
     * it stops opening as Meta's 64×64 listing thumbnail (Production media probe: six at 64x64).
     */
    public function test_a_catalog_creative_is_read_again_at_full_width(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');
        $asked = null;

        Http::fake(function ($request) use (&$asked) {
            $url = urldecode($request->url());
            if (str_contains($url, '/431?')) {
                $asked = $url;

                return Http::response(['id' => '431', 'thumbnail_url' => 'https://scontent.example/catalog-1080.jpg']);
            }
            if (str_contains($url, '/campaigns')) {
                return Http::response(['data' => [['id' => '120', 'name' => 'Catalog', 'status' => 'ACTIVE', 'objective' => 'OUTCOME_SALES']]]);
            }
            if (str_contains($url, '/adsets')) {
                return Http::response(['data' => [['id' => '220', 'campaign_id' => '120', 'name' => 'All products', 'status' => 'ACTIVE']]]);
            }
            if (str_contains($url, '/ads')) {
                return Http::response(['data' => [[
                    'id' => '331', 'adset_id' => '220', 'campaign_id' => '120', 'name' => '{{product.name}}', 'status' => 'ACTIVE',
                    'creative' => ['id' => '431', 'object_type' => 'SHARE', 'thumbnail_url' => 'https://scontent.example/64px-cat.jpg',
                        'object_story_spec' => ['template_data' => ['link' => 'https://shop.example/p/{{product.id}}']]],
                ]]]);
            }

            return Http::response(['data' => []]);
        });

        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        $creative = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '431')->firstOrFail();
        $this->assertSame('https://scontent.example/catalog-1080.jpg', $creative->thumbnail_url, 'a catalog creative kept the 64px listing thumbnail');
        $this->assertNotNull($asked);
        $this->assertStringContainsString('thumbnail_width=1080', $asked);
        $this->assertStringContainsString('thumbnail_height=1080', $asked);
    }

    /**
     * META-CATALOG-ASSET-001 — a real catalog creative also carries the template's `image_url`, at
     * 64×64. It must not stop the 1080 read, and the render replaces it as the card's still.
     */
    public function test_a_catalog_creative_with_a_template_image_is_still_read_at_full_width(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake(function ($request) {
            $url = urldecode($request->url());
            if (str_contains($url, '/432?')) {
                return Http::response(['id' => '432', 'thumbnail_url' => 'https://scontent.example/catalog-1080.jpg']);
            }
            if (str_contains($url, '/campaigns')) {
                return Http::response(['data' => [['id' => '120', 'name' => 'Catalog', 'status' => 'ACTIVE', 'objective' => 'OUTCOME_SALES']]]);
            }
            if (str_contains($url, '/adsets')) {
                return Http::response(['data' => [['id' => '220', 'campaign_id' => '120', 'name' => 'All products', 'status' => 'ACTIVE']]]);
            }
            if (str_contains($url, '/ads')) {
                return Http::response(['data' => [[
                    'id' => '332', 'adset_id' => '220', 'campaign_id' => '120', 'name' => '{{product.name}}', 'status' => 'ACTIVE',
                    'creative' => ['id' => '432', 'object_type' => 'SHARE',
                        'image_url' => 'https://scontent.example/64px-template.jpg',
                        'thumbnail_url' => 'https://scontent.example/64px-cat.jpg',
                        'object_story_spec' => ['template_data' => ['link' => 'https://shop.example/p/{{product.id}}']]],
                ]]]);
            }

            return Http::response(['data' => []]);
        });

        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        $creative = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '432')->firstOrFail();
        $this->assertSame('https://scontent.example/catalog-1080.jpg', $creative->asset_url, 'the 64px template image stayed the card\'s still');
        $this->assertSame('https://scontent.example/catalog-1080.jpg', $creative->thumbnail_url);
    }

    /**
     * LEAD-DESTINATION-001 — `OUTCOME_SALES` is how Meta spells a click-to-WhatsApp buy as well as a
     * website one; the ad set's `destination_type` is the only field that tells them apart.
     */
    private function destinationFixture(string $destination): UnifiedCampaign
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [
                ['id' => '120', 'name' => 'Sales WhatsApp', 'status' => 'ACTIVE', 'objective' => 'OUTCOME_SALES'],
            ]]),
            'graph.facebook.com/*/adsets*' => Http::response(['data' => [
                ['id' => '220', 'campaign_id' => '120', 'name' => 'KSA', 'status' => 'ACTIVE', 'destination_type' => $destination],
            ]]),
            'graph.facebook.com/*/ads*' => Http::response(['data' => []]),
        ]);

        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        $external = ExternalCampaign::withoutGlobalScopes()->where('external_id', '120')->firstOrFail();

        return UnifiedCampaign::withoutGlobalScopes()->findOrFail($external->unified_campaign_id);
    }

    public function test_a_sales_objective_with_a_whatsapp_destination_is_lead_generation(): void
    {
        $unified = $this->destinationFixture('WHATSAPP');

        $this->assertSame('WHATSAPP', ExternalAdSet::withoutGlobalScopes()->where('external_id', '220')->value('destination_type'));
        $this->assertSame('leads', $unified->objective, 'a click-to-WhatsApp sales buy was classified as generic sales');
        $this->assertSame('OUTCOME_SALES', $unified->objective_platform_value, 'the platform\'s own word was overwritten');
        $this->assertSame(
            LeadDestination::Whatsapp,
            app(CampaignDestinations::class)->for([$unified->id])[$unified->id],
        );
    }

    public function test_a_sales_objective_with_a_website_destination_stays_sales(): void
    {
        $unified = $this->destinationFixture('WEBSITE');

        $this->assertSame('sales', $unified->objective);
    }

    /**
     * META-IDS-DEPRECATED-001 — Meta refuses `?ids=` (Production: HTTP 500, code 100, «The ids query
     * parameter is deprecated in v26.0+»). Each node is read at its own path, the batch form is never
     * sent, and one refused node does not cost the others.
     */
    public function test_catalog_thumbnails_are_read_per_node_and_one_refusal_costs_only_itself(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake(function ($request) {
            $url = urldecode($request->url());
            if (str_contains($url, 'ids=')) {
                return Http::response(['error' => ['message' => 'The ids query parameter is deprecated in v26.0+.', 'code' => 100]], 500);
            }
            if (str_contains($url, '/441?')) {
                return Http::response(['error' => ['message' => 'Unsupported get request.', 'code' => 100]], 400);
            }
            if (str_contains($url, '/442?')) {
                return Http::response(['id' => '442', 'thumbnail_url' => 'https://scontent.example/442-1080.jpg']);
            }
            if (str_contains($url, '/campaigns')) {
                return Http::response(['data' => [['id' => '120', 'name' => 'Catalog', 'status' => 'ACTIVE', 'objective' => 'OUTCOME_SALES']]]);
            }
            if (str_contains($url, '/adsets')) {
                return Http::response(['data' => [['id' => '220', 'campaign_id' => '120', 'name' => 'All products', 'status' => 'ACTIVE']]]);
            }
            if (str_contains($url, '/ads')) {
                $ad = fn (string $ad, string $cr) => [
                    'id' => $ad, 'adset_id' => '220', 'campaign_id' => '120', 'name' => '{{product.name}}', 'status' => 'ACTIVE',
                    'creative' => ['id' => $cr, 'object_type' => 'SHARE', 'image_url' => "https://scontent.example/64-{$cr}.jpg",
                        'object_story_spec' => ['template_data' => ['link' => 'https://shop.example/p/{{product.id}}']]],
                ];

                return Http::response(['data' => [$ad('341', '441'), $ad('342', '442')]]);
            }

            return Http::response(['data' => []]);
        });

        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        $ok = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '442')->firstOrFail();
        $this->assertSame('https://scontent.example/442-1080.jpg', $ok->asset_url, 'one refused node cost its neighbour the render');
        $refused = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '441')->firstOrFail();
        $this->assertSame('https://scontent.example/64-441.jpg', $refused->asset_url, 'a refused node keeps what the listing gave');
        Http::assertNotSent(fn ($r) => str_contains(urldecode($r->url()), 'ids='));
    }

    /**
     * META-CONTENT-MEDIA-001 — the full-size asset, not Meta's 64px listing thumbnail.
     *
     * Real Meta answers carry `creative.thumbnail_url` (64×64) on every creative. Preferring it over
     * the video's poster, and never reading the image by its hash or the video by its id, left every
     * opened Meta video — and every hash-built image ad — showing a 64px thumbnail in the viewer.
     */
    public function test_meta_resolves_full_size_images_and_playable_videos(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [['id' => '120', 'name' => 'Ramadan', 'status' => 'ACTIVE', 'objective' => 'OUTCOME_SALES']]]),
            'graph.facebook.com/*/adsets*' => Http::response(['data' => [['id' => '220', 'campaign_id' => '120', 'name' => 'Riyadh', 'status' => 'ACTIVE']]]),
            'graph.facebook.com/*/adimages*' => Http::response(['data' => [['hash' => 'h-abc', 'url' => 'https://scontent.example/full-from-hash.jpg', 'permalink_url' => 'https://www.facebook.com/ads/image/?d=x']]]),
            'graph.facebook.com/*/ads*' => Http::response(['data' => [
                [
                    'id' => '311', 'adset_id' => '220', 'campaign_id' => '120', 'name' => 'Hash still', 'status' => 'ACTIVE',
                    'creative' => ['id' => '411', 'object_type' => 'SHARE', 'thumbnail_url' => 'https://scontent.example/64px-a.jpg',
                        'object_story_spec' => ['link_data' => ['image_hash' => 'h-abc', 'link' => 'https://shop.example/a']]],
                ],
                [
                    'id' => '312', 'adset_id' => '220', 'campaign_id' => '120', 'name' => 'Film', 'status' => 'ACTIVE',
                    'creative' => ['id' => '412', 'object_type' => 'VIDEO', 'thumbnail_url' => 'https://scontent.example/64px-b.jpg',
                        'object_story_spec' => ['video_data' => ['video_id' => '9002', 'image_url' => 'https://scontent.example/poster-full.jpg']]],
                ],
            ]]),
            // META-VIDEO-LIBRARY-001 — the account's library is asked first; it lists nothing here, so the video's own node answers.
            'graph.facebook.com/*/advideos*' => Http::response(['data' => []]),
            'graph.facebook.com/*/9002?*' => Http::response(['id' => '9002', 'source' => 'https://video.example/9002.mp4', 'picture' => 'https://scontent.example/9002-pic.jpg']),
        ]);

        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        $still = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '411')->firstOrFail();
        $this->assertSame('https://scontent.example/full-from-hash.jpg', $still->asset_url, 'an image ad built from a hash had no full-size image');
        $this->assertSame('https://scontent.example/full-from-hash.jpg', $still->thumbnail_url);

        $film = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '412')->firstOrFail();
        $this->assertSame('https://scontent.example/poster-full.jpg', $film->thumbnail_url, 'the 64px listing thumb was preferred over the video poster');
        $this->assertSame('https://video.example/9002.mp4', $film->video_url, 'the video itself was never read');

        Http::assertSent(fn ($r) => str_contains(urldecode($r->url()), 'adimages') && str_contains(urldecode($r->url()), 'h-abc'));
    }

    /**
     * AD-MEDIA-RECOVERY-001 — the media, from the fields Meta actually offers.
     *
     * The ads request asked for `creative{id,name,thumbnail_url,object_type}`. Meta answered that
     * faithfully, so `asset_url` was never written for a Meta creative in the product's history: the
     * only image that ever arrived was the small square Meta generates for listings, and a video with
     * no square reached «this platform does not expose the creative's asset» — a sentence about Meta
     * that was really about this field list.
     *
     * Three shapes, one response, because that is how they arrive:
     *
     *   * an IMAGE ad, whose full-size file is `creative.image_url`;
     *   * a VIDEO ad, whose poster is `object_story_spec.video_data.image_url` — the frame Meta
     *     itself shows, not one derived here;
     *   * a CAROUSEL, whose cards are `object_story_spec.link_data.child_attachments` and which had
     *     rendered as ONE PICTURE on every surface since the column was added.
     */
    public function test_meta_reads_the_image_the_poster_and_the_carousel_cards(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/advideos*' => Http::response(['data' => []]),
            'graph.facebook.com/*/9001?*' => Http::response(['id' => '9001']),
            'graph.facebook.com/*/402?*' => Http::response(['id' => '402']),
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [
                ['id' => '120', 'name' => 'Ramadan', 'status' => 'ACTIVE', 'objective' => 'OUTCOME_SALES'],
            ]]),
            'graph.facebook.com/*/adsets*' => Http::response(['data' => [
                ['id' => '220', 'campaign_id' => '120', 'name' => 'Riyadh', 'status' => 'ACTIVE'],
            ]]),
            'graph.facebook.com/*/ads*' => Http::response(['data' => [
                [
                    'id' => '301', 'adset_id' => '220', 'campaign_id' => '120', 'name' => 'Still',
                    'status' => 'ACTIVE',
                    'creative' => [
                        'id' => '401', 'name' => 'Hero still', 'object_type' => 'SHARE',
                        'thumbnail_url' => 'https://scontent.example/small.jpg',
                        'image_url' => 'https://scontent.example/full.jpg',
                        'object_story_spec' => ['link_data' => ['link' => 'https://shop.example/eid']],
                    ],
                ],
                [
                    'id' => '302', 'adset_id' => '220', 'campaign_id' => '120', 'name' => 'Film',
                    'status' => 'ACTIVE',
                    'creative' => [
                        'id' => '402', 'name' => 'Hero film', 'object_type' => 'VIDEO',
                        'object_story_spec' => [
                            'video_data' => [
                                'video_id' => '9001',
                                'image_url' => 'https://scontent.example/poster.jpg',
                                'call_to_action' => ['value' => ['link' => 'https://shop.example/film']],
                            ],
                        ],
                    ],
                ],
                [
                    'id' => '303', 'adset_id' => '220', 'campaign_id' => '120', 'name' => 'Carousel',
                    'status' => 'ACTIVE',
                    'creative' => [
                        'id' => '403', 'name' => 'Five cards', 'object_type' => 'SHARE',
                        'object_story_spec' => ['link_data' => [
                            'picture' => 'https://scontent.example/cover.jpg',
                            'link' => 'https://shop.example/collection',
                            'child_attachments' => [
                                ['name' => 'Abaya', 'description' => 'From 199', 'picture' => 'https://scontent.example/c1.jpg', 'link' => 'https://shop.example/abaya'],
                                ['name' => 'Thobe', 'picture' => 'https://scontent.example/c2.jpg', 'link' => 'https://shop.example/thobe'],
                            ],
                        ]],
                    ],
                ],
            ]]),
        ]);

        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        /*
         * The request ASKED for these fields.
         *
         * Everything below reads a faked response, which arrives whatever we asked for — so with only
         * those assertions, reverting the field list to `creative{id,name,thumbnail_url,object_type}`
         * left the whole suite green while the live sync went back to returning no media at all. A
         * mapping test that cannot see the request is a test of the fixture.
         */
        Http::assertSent(function ($request): bool {
            if (! str_contains($request->url(), '/ads?') && ! str_contains($request->url(), '/ads&')) {
                return false;
            }

            $fields = urldecode($request->url());

            return str_contains($fields, 'image_url')
                && str_contains($fields, 'object_story_spec')
                && str_contains($fields, 'thumbnail_url');
        });

        $still = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '401')->firstOrFail();
        $this->assertSame('https://scontent.example/full.jpg', $still->asset_url, 'the full-size image was never read');
        $this->assertSame('https://scontent.example/small.jpg', $still->thumbnail_url);
        $this->assertSame('https://shop.example/eid', $still->destination_url, 'the destination sits in the story spec Meta was never asked for');
        $this->assertNull($still->cards, 'an ad with no child attachments reports no breakdown, not an empty one');

        $film = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '402')->firstOrFail();
        $this->assertSame('video', $film->format);
        $this->assertSame('https://scontent.example/poster.jpg', $film->thumbnail_url, 'a video with no square thumbnail still has the poster Meta chose');
        $this->assertSame('https://shop.example/film', $film->destination_url);
        /* No `video_url`: turning `video_id` into a playable source is a separate call per asset. */
        $this->assertNull($film->video_url);

        $carousel = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '403')->firstOrFail();
        $this->assertSame('https://scontent.example/cover.jpg', $carousel->asset_url);
        $this->assertCount(2, (array) $carousel->cards, 'a carousel rendered as one picture on every surface');
        /*
         * `assertEquals`, not `assertSame`: the column is `jsonb`, which does not store key order —
         * Postgres returns keys shortest-first, so `name, image_url, description` comes back from a
         * row written as `name, description, image_url`. The ORDER OF THE CARDS is what matters and
         * is asserted; the order of a card's keys is a storage detail, and a test that pinned it
         * would fail on a rename of a field it does not care about.
         */
        $this->assertEquals([
            ['name' => 'Abaya', 'description' => 'From 199', 'image_url' => 'https://scontent.example/c1.jpg', 'destination_url' => 'https://shop.example/abaya'],
            ['name' => 'Thobe', 'image_url' => 'https://scontent.example/c2.jpg', 'destination_url' => 'https://shop.example/thobe'],
        ], $carousel->cards);
        $this->assertSame(['Abaya', 'Thobe'], array_column((array) $carousel->cards, 'name'), 'the cards must stay in the order they ran');
    }

    /**
     * And a creative Meta sends no media for is stored with nulls, not with something invented.
     *
     * This is the half that makes the test above safe to trust. A mapping that reached for a
     * placeholder — the account's picture, a derived frame, the thumbnail of another ad — would make
     * every assertion above pass and would put a picture of the wrong thing on a client's report.
     */
    public function test_meta_invents_no_media_when_the_response_carries_none(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/404?*' => Http::response(['id' => '404']),
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [
                ['id' => '120', 'name' => 'Ramadan', 'status' => 'ACTIVE', 'objective' => 'OUTCOME_SALES'],
            ]]),
            'graph.facebook.com/*/adsets*' => Http::response(['data' => [
                ['id' => '220', 'campaign_id' => '120', 'name' => 'Riyadh', 'status' => 'ACTIVE'],
            ]]),
            'graph.facebook.com/*/ads*' => Http::response(['data' => [
                [
                    'id' => '304', 'adset_id' => '220', 'campaign_id' => '120', 'name' => 'Bare',
                    'status' => 'ACTIVE',
                    'creative' => ['id' => '404', 'name' => 'Bare', 'object_type' => 'VIDEO'],
                ],
            ]]),
        ]);

        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        $bare = ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '404')->firstOrFail();

        $this->assertNull($bare->asset_url);
        $this->assertNull($bare->thumbnail_url);
        $this->assertNull($bare->video_url);
        $this->assertNull($bare->destination_url);
        $this->assertNull($bare->cards);
    }

    /** An empty `child_attachments` is «it sent a breakdown and it was empty» — a third sentence. */
    public function test_an_empty_card_list_is_not_the_same_as_no_card_list(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/405?*' => Http::response(['id' => '405']),
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [
                ['id' => '120', 'name' => 'R', 'status' => 'ACTIVE', 'objective' => 'OUTCOME_SALES'],
            ]]),
            'graph.facebook.com/*/adsets*' => Http::response(['data' => [
                ['id' => '220', 'campaign_id' => '120', 'name' => 'S', 'status' => 'ACTIVE'],
            ]]),
            'graph.facebook.com/*/ads*' => Http::response(['data' => [
                [
                    'id' => '305', 'adset_id' => '220', 'campaign_id' => '120', 'name' => 'Empty',
                    'status' => 'ACTIVE',
                    'creative' => [
                        'id' => '405', 'name' => 'Empty', 'object_type' => 'SHARE',
                        'object_story_spec' => ['link_data' => ['child_attachments' => []]],
                    ],
                ],
            ]]),
        ]);

        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        $this->assertSame([], ExternalCreative::withoutGlobalScopes()->where('external_creative_id', '405')->firstOrFail()->cards);
    }

    /**
     * Meta's `effective_status` answers two questions and only one of them is about review.
     *
     * `PAUSED` says somebody turned the ad off. Reading it as a review verdict would print «مرفوض» or
     * «معتمد» beside an ad Meta has said nothing about.
     */
    public function test_a_paused_ad_gets_no_review_verdict_at_all(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [['id' => '120', 'name' => 'C', 'status' => 'PAUSED']]]),
            'graph.facebook.com/*/adsets*' => Http::response(['data' => [['id' => '220', 'campaign_id' => '120', 'name' => 'S', 'status' => 'PAUSED']]]),
            'graph.facebook.com/*/ads*' => Http::response(['data' => [
                ['id' => '320', 'adset_id' => '220', 'campaign_id' => '120', 'name' => 'A', 'status' => 'PAUSED', 'effective_status' => 'ADSET_PAUSED'],
            ]]),
        ]);

        app(AccountStructureSyncer::class)->sync($account);

        $ad = ExternalAd::withoutGlobalScopes()->firstOrFail();
        $this->assertNull($ad->review_status);
        // No creative was named, so none was invented.
        $this->assertNull($ad->creative_id);
        $this->assertSame(0, ExternalCreative::withoutGlobalScopes()->count());
    }

    // ── The platform that does not have the middle level ──────────────────────────────────────

    /**
     * LinkedIn is campaign group → campaign → creative. What this product calls an external campaign
     * IS a LinkedIn campaign, so beneath it there is a creative and nothing in between.
     *
     * The generic model would have made one ad set per campaign to fill the hole — a row LinkedIn
     * never returned, shown to a client as if it had.
     */
    public function test_linkedin_produces_ads_with_no_ad_set_rather_than_a_synthetic_one(): void
    {
        $this->configure('linkedin');
        $account = $this->account('linkedin');

        Http::fake([
            'api.linkedin.com/rest/adAccounts/*/adCampaigns*' => Http::response(['elements' => [
                ['id' => 771, 'name' => 'Leads', 'status' => 'ACTIVE', 'objectiveType' => 'LEAD_GENERATION'],
            ]]),
            'api.linkedin.com/rest/adAccounts/*/creatives*' => Http::response(['elements' => [
                [
                    'id' => 'urn:li:sponsoredCreative:991',
                    'campaign' => 'urn:li:sponsoredCampaign:771',
                    'intendedStatus' => 'ACTIVE',
                    'reviewStatus' => 'APPROVED',
                ],
            ]]),
        ]);

        $run = app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame('success', $run->status, (string) $run->error);
        $this->assertSame(0, ExternalAdSet::withoutGlobalScopes()->count(), 'LinkedIn has no ad-set level to invent');

        $ad = ExternalAd::withoutGlobalScopes()->firstOrFail();
        $this->assertNull($ad->external_ad_set_id);
        $this->assertSame('991', $ad->external_id);
        $this->assertSame('approved', $ad->review_status);
        $this->assertSame(
            ExternalCampaign::withoutGlobalScopes()->where('external_id', '771')->value('id'),
            $ad->external_campaign_id,
        );
    }

    /**
     * The unique index still holds for an ad with no ad set.
     *
     * Postgres treats NULLs as distinct, so the OLD `(external_ad_set_id, external_id)` uniqueness
     * stopped preventing anything the moment the column could be null — every LinkedIn creative would
     * have been re-inserted on every six-hourly sweep. The replacement keys on the campaign.
     */
    public function test_a_second_linkedin_sweep_updates_the_same_ad_instead_of_adding_another(): void
    {
        $this->configure('linkedin');
        $account = $this->account('linkedin');

        Http::fake([
            'api.linkedin.com/rest/adAccounts/*/adCampaigns*' => Http::response(['elements' => [
                ['id' => 771, 'name' => 'Leads', 'status' => 'ACTIVE'],
            ]]),
            'api.linkedin.com/rest/adAccounts/*/creatives*' => Http::response(['elements' => [
                ['id' => 'urn:li:sponsoredCreative:991', 'campaign' => 'urn:li:sponsoredCampaign:771', 'intendedStatus' => 'ACTIVE'],
            ]]),
        ]);

        app(AccountStructureSyncer::class)->sync($account);
        app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame(1, ExternalAd::withoutGlobalScopes()->count());
        $this->assertSame(1, ExternalCampaign::withoutGlobalScopes()->count());
    }

    // ── Placement is resolved, never guessed ──────────────────────────────────────────────────

    /**
     * An ad set naming a campaign we have not discovered is SKIPPED and counted.
     *
     * Attaching it to whichever campaign happened to be first would put one client's ad set under
     * another's campaign. The count is what turns the run `partial`, which is how "the campaign call
     * failed and the ad-set call did not" stays visible.
     */
    public function test_a_row_naming_an_undiscovered_parent_is_skipped_and_makes_the_run_partial(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [['id' => '120', 'name' => 'Known', 'status' => 'ACTIVE']]]),
            'graph.facebook.com/*/adsets*' => Http::response(['data' => [
                ['id' => '220', 'campaign_id' => '999-never-seen', 'name' => 'Orphan', 'status' => 'ACTIVE'],
            ]]),
            'graph.facebook.com/*/ads*' => Http::response(['data' => []]),
        ]);

        $run = app(AccountStructureSyncer::class)->sync($account);

        // INTEG-RUNTIME §8 — rows arrived and one could not be placed: `partial_mapping`.
        $this->assertSame('partial_mapping', $run->status);
        $this->assertStringContainsString('skipped', (string) $run->error);
        $this->assertSame(0, ExternalAdSet::withoutGlobalScopes()->count());
    }

    /** Snapchat names only the squad on an ad; the campaign is read off the squad, which is a fact. */
    public function test_snapchat_places_an_ad_through_its_squad_because_the_ad_does_not_name_a_campaign(): void
    {
        $this->configure('snapchat');
        $account = $this->account('snapchat');

        Http::fake([
            'adsapi.snapchat.com/*/campaigns' => Http::response(['campaigns' => [
                ['campaign' => ['id' => 'cmp-1', 'name' => 'Snap', 'status' => 'ACTIVE']],
            ]]),
            'adsapi.snapchat.com/*/adsquads' => Http::response(['adsquads' => [
                ['adsquad' => ['id' => 'sq-1', 'campaign_id' => 'cmp-1', 'name' => 'Squad', 'status' => 'ACTIVE', 'daily_budget_micro' => 25_000_000]],
            ]]),
            'adsapi.snapchat.com/*/creatives' => Http::response(['creatives' => [
                ['creative' => ['id' => 'crv-1', 'name' => 'Snap Video', 'type' => 'SNAP_AD']],
            ]]),
            'adsapi.snapchat.com/*/ads' => Http::response(['ads' => [
                ['ad' => ['id' => 'ad-1', 'ad_squad_id' => 'sq-1', 'creative_id' => 'crv-1', 'name' => 'Snap Ad', 'status' => 'ACTIVE', 'review_status' => 'APPROVED']],
            ]]),
        ]);

        $run = app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame('success', $run->status, (string) $run->error);

        $ad = ExternalAd::withoutGlobalScopes()->firstOrFail();
        $this->assertSame(
            ExternalCampaign::withoutGlobalScopes()->where('external_id', 'cmp-1')->value('id'),
            $ad->external_campaign_id,
        );
        // Micro-units divided at the edge, as everywhere else Snapchat is read.
        $this->assertSame('25.0000', ExternalAdSet::withoutGlobalScopes()->value('daily_budget'));
        // The creative's real name and format, from the creatives call — not the ad's name reused.
        $this->assertSame('Snap Video', ExternalCreative::withoutGlobalScopes()->value('name'));
    }

    /**
     * TikTok has no creative OBJECT — the media is fields on the ad — so the creative's identity is
     * the video or image it carries, and an ad carrying neither gets no creative row at all.
     */
    public function test_tiktok_builds_a_creative_from_the_media_on_the_ad_and_none_when_there_is_none(): void
    {
        $this->configure('tiktok');
        $account = $this->account('tiktok');

        Http::fake([
            'business-api.tiktok.com/*/file/video/ad/info/*' => Http::response(['code' => 0, 'message' => 'OK', 'data' => ['list' => []]]),
            'business-api.tiktok.com/*/campaign/get/*' => Http::response(['code' => 0, 'data' => ['list' => [
                ['campaign_id' => 'c1', 'campaign_name' => 'TT', 'operation_status' => 'ENABLE'],
            ]]]),
            'business-api.tiktok.com/*/adgroup/get/*' => Http::response(['code' => 0, 'data' => ['list' => [
                [
                    'adgroup_id' => 'g1', 'campaign_id' => 'c1', 'adgroup_name' => 'Group', 'operation_status' => 'ENABLE',
                    'optimization_goal' => 'CONVERT', 'budget_mode' => 'BUDGET_MODE_DAY', 'budget' => 300,
                    'location_ids' => ['682'], 'gender' => 'GENDER_FEMALE',
                ],
            ]]]),
            'business-api.tiktok.com/*/ad/get/*' => Http::response(['code' => 0, 'data' => ['list' => [
                ['ad_id' => 'a1', 'adgroup_id' => 'g1', 'campaign_id' => 'c1', 'ad_name' => 'With video', 'operation_status' => 'ENABLE', 'video_id' => 'v-9', 'secondary_status' => 'AD_STATUS_DELIVER_OK'],
                ['ad_id' => 'a2', 'adgroup_id' => 'g1', 'campaign_id' => 'c1', 'ad_name' => 'No media', 'operation_status' => 'ENABLE', 'secondary_status' => 'AD_STATUS_AUDIT'],
            ]]]),
        ]);

        $run = app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame('success', $run->status, (string) $run->error);
        $this->assertSame('convert', ExternalAdSet::withoutGlobalScopes()->value('optimization_goal'));
        $this->assertSame(['682'], ExternalAdSet::withoutGlobalScopes()->value('targeting')['locations']);

        $withVideo = ExternalAd::withoutGlobalScopes()->where('external_id', 'a1')->firstOrFail();
        $this->assertSame('approved', $withVideo->review_status);
        $this->assertSame('video', ExternalCreative::withoutGlobalScopes()->where('external_creative_id', 'v-9')->value('format'));

        $withoutMedia = ExternalAd::withoutGlobalScopes()->where('external_id', 'a2')->firstOrFail();
        $this->assertNull($withoutMedia->creative_id);
        $this->assertSame('pending', $withoutMedia->review_status);
        $this->assertSame(1, ExternalCreative::withoutGlobalScopes()->count());
    }

    /**
     * TIKTOK-CAMPAIGN-STATUS-001 — TikTok says `ENABLE` / `DISABLE`, and the campaign follows it on every sync.
     *
     * The generic vocabulary only knew `enabled` / `disabled`, so every TikTok campaign landed `unknown` (11 on «حلويات برديسي»,
     * one spending), and the visible campaign kept the status it was adopted with for ever. A campaign the sync adopted follows
     * the platform; one somebody authored does not; a value TikTok has not documented stays `unknown` and is logged by name.
     */
    public function test_tiktok_campaign_status_maps_and_the_adopted_campaign_follows_it(): void
    {
        $this->configure('tiktok');
        $account = $this->account('tiktok');
        Log::spy();
        // ONE fake reading a variable: `Http::fake` merges stubs and the first match wins, so a second fake would be ignored.
        $list = [];
        Http::fake([
            'business-api.tiktok.com/*/campaign/get/*' => function () use (&$list) {
                return Http::response(['code' => 0, 'data' => ['list' => $list]]);
            },
            'business-api.tiktok.com/*' => Http::response(['code' => 0, 'data' => ['list' => []]]),
        ]);
        $fake = function (array $campaigns) use (&$list): void {
            $list = $campaigns;
        };

        $fake([
            ['campaign_id' => 'run', 'campaign_name' => 'Running', 'operation_status' => 'ENABLE', 'secondary_status' => 'CAMPAIGN_STATUS_ENABLE'],
            ['campaign_id' => 'off', 'campaign_name' => 'Off', 'operation_status' => 'DISABLE', 'secondary_status' => 'CAMPAIGN_STATUS_DISABLE'],
            ['campaign_id' => 'odd', 'campaign_name' => 'Odd', 'operation_status' => 'FROZEN_NEW'],
        ]);
        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        $unified = fn (string $id): UnifiedCampaign => UnifiedCampaign::withoutGlobalScopes()->findOrFail(
            ExternalCampaign::withoutGlobalScopes()->where('external_id', $id)->value('unified_campaign_id'));
        $this->assertSame('active', ExternalCampaign::withoutGlobalScopes()->where('external_id', 'run')->value('status'));
        $this->assertSame('active', $unified('run')->status);
        $this->assertSame('paused', $unified('off')->status);
        $this->assertSame('unknown', $unified('odd')->status);
        Log::shouldHaveReceived('warning')->withArgs(fn (string $m, array $c = []) => str_contains($m, 'TikTok campaign status')
            && ($c['unmapped'] ?? null) === ['operation_status' => 'FROZEN_NEW'] && ($c['campaign_id'] ?? null) === 'odd');

        // Somebody authored a status on a campaign the sync did NOT adopt: the platform does not overwrite it.
        $authored = $unified('off');
        $authored->forceFill(['meta' => ['authored' => true], 'status' => 'completed'])->save();
        // A campaign adopted while the mapping was broken is backfilled on the next sync.
        $unified('run')->forceFill(['status' => 'unknown'])->save();

        $fake([
            ['campaign_id' => 'run', 'campaign_name' => 'Running', 'operation_status' => 'DISABLE', 'secondary_status' => 'CAMPAIGN_STATUS_DISABLE'],
            ['campaign_id' => 'off', 'campaign_name' => 'Off', 'operation_status' => 'ENABLE', 'secondary_status' => 'CAMPAIGN_STATUS_ENABLE'],
            ['campaign_id' => 'odd', 'campaign_name' => 'Odd', 'operation_status' => 'ENABLE', 'secondary_status' => 'CAMPAIGN_STATUS_BUDGET_EXCEED'],
        ]);
        $this->assertSame('success', app(AccountStructureSyncer::class)->sync($account)->status);

        $this->assertSame('paused', $unified('run')->status, 'the adopted campaign follows the platform');
        $this->assertSame('completed', $unified('off')->status, 'an authored status is not overwritten');
        $this->assertSame('active', $unified('odd')->status, 'a daily budget spent is still a running campaign');
        $this->assertSame('budget_exhausted', ExternalCampaign::withoutGlobalScopes()->where('external_id', 'odd')->value('raw')['delivery_signal'] ?? null);
    }

    /**
     * Google budgets a CAMPAIGN, never an ad group.
     *
     * Copying the campaign's budget down would show the same figure on every ad group beneath it, and
     * an operator reading four ad groups at «100 ر.س / يوم» would conclude the campaign spends four
     * hundred. Google also has no creative object — the ad IS the creative.
     */
    public function test_google_ad_groups_carry_no_budget_and_its_ads_carry_no_separate_creative(): void
    {
        $this->configure('google');
        $account = $this->account('google_ads');

        Http::fake([
            'googleads.googleapis.com/*' => Http::sequence()
                // campaigns
                ->push([['results' => [[
                    'campaign' => ['id' => '55', 'name' => 'Search', 'status' => 'ENABLED'],
                    'campaignBudget' => ['amountMicros' => '100000000'],
                ]]]])
                // ad groups
                ->push([['results' => [[
                    'adGroup' => ['id' => '66', 'name' => 'Brand', 'status' => 'ENABLED', 'cpcBidMicros' => '2000000'],
                    'campaign' => ['id' => '55'],
                ]]]])
                // ads
                ->push([['results' => [[
                    'adGroupAd' => [
                        'ad' => ['id' => '77', 'name' => 'RSA', 'finalUrls' => ['https://example.sa/x']],
                        'status' => 'ENABLED',
                        'policySummary' => ['approvalStatus' => 'DISAPPROVED'],
                    ],
                    'adGroup' => ['id' => '66'],
                    'campaign' => ['id' => '55'],
                ]]]]),
        ]);

        $run = app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame('success', $run->status, (string) $run->error);
        $this->assertSame('100.0000', ExternalCampaign::withoutGlobalScopes()->value('daily_budget'));

        $group = ExternalAdSet::withoutGlobalScopes()->firstOrFail();
        $this->assertNull($group->daily_budget);
        $this->assertNull($group->optimization_goal);
        $this->assertSame('manual_cpc', $group->bid_strategy);

        $ad = ExternalAd::withoutGlobalScopes()->firstOrFail();
        $this->assertSame('rejected', $ad->review_status);
        $this->assertSame('https://example.sa/x', $ad->destination_url);
        $this->assertSame(0, ExternalCreative::withoutGlobalScopes()->count());
    }

    /** A promoted tweet names only its line item, so X's campaign is resolved through the line items. */
    public function test_x_resolves_a_promoted_tweets_campaign_through_its_line_item(): void
    {
        $this->configure('x');
        $account = $this->account('x');

        Http::fake([
            'ads-api.x.com/*/campaigns*' => Http::response(['data' => [
                ['id' => 'cmp-x', 'name' => 'X Launch', 'entity_status' => 'ACTIVE'],
            ]]),
            'ads-api.x.com/*/line_items*' => Http::response(['data' => [
                ['id' => 'li-1', 'campaign_id' => 'cmp-x', 'name' => 'Line', 'entity_status' => 'ACTIVE', 'goal' => 'WEBSITE_CLICKS', 'total_budget_amount_local_micro' => 40_000_000],
            ]]),
            'ads-api.x.com/*/promoted_tweets*' => Http::response(['data' => [
                ['id' => 'pt-1', 'line_item_id' => 'li-1', 'tweet_id' => '1789', 'entity_status' => 'ACTIVE', 'approval_status' => 'ACCEPTED'],
            ]]),
        ]);

        $run = app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame('success', $run->status, (string) $run->error);
        $this->assertSame('40.0000', ExternalAdSet::withoutGlobalScopes()->value('lifetime_budget'));

        $ad = ExternalAd::withoutGlobalScopes()->firstOrFail();
        $this->assertSame(
            ExternalCampaign::withoutGlobalScopes()->where('external_id', 'cmp-x')->value('id'),
            $ad->external_campaign_id,
        );
        $this->assertSame('approved', $ad->review_status);
        $this->assertSame('text', ExternalCreative::withoutGlobalScopes()->value('format'));
    }

    /**
     * OBJECTIVE-GAPS-001 — X states the objective on the LINE ITEM, never on the campaign.
     *
     * docs.x.com/x-ads-api/campaign-management («Objective Based Campaigns»): «The parameter used on
     * the line item write endpoints and returned on the read endpoints, is `objective`», and «Line
     * items with different objectives are not allowed under the same campaign». Production: 66 X
     * campaigns, none with an objective, all in the Unknown family.
     */
    public function test_x_takes_the_campaign_objective_from_its_line_items_when_they_agree(): void
    {
        $this->configure('x');
        $account = $this->account('x');
        $this->fakeX([
            ['id' => 'li-1', 'campaign_id' => 'cmp-x', 'objective' => 'WEBSITE_CLICKS', 'entity_status' => 'ACTIVE'],
            ['id' => 'li-2', 'campaign_id' => 'cmp-x', 'objective' => 'WEBSITE_CLICKS', 'entity_status' => 'ACTIVE'],
        ]);

        $run = app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame('success', $run->status, (string) $run->error);
        $external = ExternalCampaign::withoutGlobalScopes()->where('external_id', 'cmp-x')->firstOrFail();
        $this->assertSame('WEBSITE_CLICKS', $external->objective);
        $unified = UnifiedCampaign::withoutGlobalScopes()->findOrFail($external->unified_campaign_id);
        $this->assertSame('traffic', $unified->objective);
        $this->assertSame('platform', $unified->objective_source);

        // A second sweep — the campaigns endpoint again answers no objective — does not undo it.
        app(AccountStructureSyncer::class)->sync($account);
        $this->assertSame('WEBSITE_CLICKS', $external->fresh()->objective);
        $this->assertSame('traffic', $unified->fresh()->objective);
    }

    /** Line items that disagree leave the campaign for a person, and the disagreement is written down. */
    public function test_x_line_items_that_disagree_leave_the_campaign_unclassified_and_recorded(): void
    {
        $this->configure('x');
        $account = $this->account('x');
        $this->fakeX([
            ['id' => 'li-1', 'campaign_id' => 'cmp-x', 'objective' => 'WEBSITE_CLICKS', 'entity_status' => 'ACTIVE'],
            ['id' => 'li-2', 'campaign_id' => 'cmp-x', 'objective' => 'REACH', 'entity_status' => 'ACTIVE'],
        ]);

        app(AccountStructureSyncer::class)->sync($account);

        $external = ExternalCampaign::withoutGlobalScopes()->where('external_id', 'cmp-x')->firstOrFail();
        $this->assertNull($external->objective);
        $unified = UnifiedCampaign::withoutGlobalScopes()->findOrFail($external->unified_campaign_id);
        $this->assertSame('unset', $unified->objective_source);
        $this->assertNotSame('traffic', $unified->objective);
        $this->assertSame('REACH · WEBSITE_CLICKS', $unified->objective_platform_value);
    }

    /** A person's objective survives the line items' answer. */
    public function test_x_line_items_never_overwrite_a_manual_objective(): void
    {
        $this->configure('x');
        $account = $this->account('x');
        $this->fakeX([['id' => 'li-1', 'campaign_id' => 'cmp-x', 'objective' => 'WEBSITE_CLICKS', 'entity_status' => 'ACTIVE']]);
        app(AccountStructureSyncer::class)->sync($account);

        $external = ExternalCampaign::withoutGlobalScopes()->where('external_id', 'cmp-x')->firstOrFail();
        $unified = UnifiedCampaign::withoutGlobalScopes()->findOrFail($external->unified_campaign_id);
        $unified->forceFill(['objective' => 'sales', 'objective_source' => 'manual'])->save();

        app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame('sales', $unified->fresh()->objective);
        $this->assertSame('manual', $unified->fresh()->objective_source);
    }

    /** @param list<array<string, mixed>> $lineItems */
    private function fakeX(array $lineItems): void
    {
        Http::fake([
            'ads-api.x.com/*/campaigns*' => Http::response(['data' => [
                ['id' => 'cmp-x', 'name' => 'X Launch', 'entity_status' => 'ACTIVE'],
            ]]),
            'ads-api.x.com/*/line_items*' => Http::response(['data' => $lineItems]),
            'ads-api.x.com/*/promoted_tweets*' => Http::response(['data' => []]),
        ]);
    }

    // ── Honest refusals ───────────────────────────────────────────────────────────────────────

    /**
     * An unconfigured platform is not CALLED — and §8 gives that outcome the word `failed`.
     *
     * The point of the test is unchanged and is asserted below: `Http::assertNothingSent()`. Nothing
     * was fabricated and nothing went out; the run says so in words, and the account's error category
     * still separates «add keys» from «the platform had a bad minute».
     */
    public function test_an_unconfigured_platform_calls_nothing_and_records_a_failed_run(): void
    {
        Http::preventStrayRequests();
        Http::fake();

        $run = app(AccountStructureSyncer::class)->sync($this->account('tiktok'));

        $this->assertSame('failed', $run->status);
        $this->assertSame(0, $run->records);
        Http::assertNothingSent();
    }

    /** One failed call does not throw away the three that worked. */
    public function test_a_failing_ad_set_call_still_keeps_the_campaigns_it_discovered(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [['id' => '120', 'name' => 'Kept', 'status' => 'ACTIVE']]]),
            'graph.facebook.com/*/adsets*' => Http::response(['error' => ['message' => 'Application request limit reached']], 400),
            'graph.facebook.com/*/ads*' => Http::response(['data' => []]),
        ]);

        $run = app(AccountStructureSyncer::class)->sync($account);

        $this->assertSame('partial_mapping', $run->status);
        $this->assertStringContainsString('request limit', (string) $run->error);
        $this->assertSame(1, ExternalCampaign::withoutGlobalScopes()->count());
    }

    /** What the platform said is kept beside what we made of it, for structure as well as figures. */
    public function test_the_structure_payloads_are_retained_with_no_window(): void
    {
        $this->configure('meta');
        $account = $this->account('meta');

        Http::fake([
            'graph.facebook.com/*/campaigns*' => Http::response(['data' => [['id' => '120', 'name' => 'C', 'status' => 'ACTIVE']]]),
            'graph.facebook.com/*/adsets*' => Http::response(['data' => []]),
            'graph.facebook.com/*/ads*' => Http::response(['data' => []]),
        ]);

        app(AccountStructureSyncer::class)->sync($account);

        $raw = IntegrationRawPayload::withoutGlobalScopes()->get();
        $this->assertGreaterThan(0, $raw->count());
        $this->assertSame('structure', $raw->first()->resource);
        // Structure is a statement about now, not about a date range.
        $this->assertNull($raw->first()->window_start);
    }

    // ── The sweep ─────────────────────────────────────────────────────────────────────────────

    public function test_the_sweep_queues_one_structure_job_per_connected_account_only(): void
    {
        Queue::fake();

        $connected = $this->account('meta');

        $revoked = $this->account('tiktok');
        ProviderConnection::withoutGlobalScopes()
            ->whereKey($revoked->provider_connection_id)
            ->update(['status' => 'revoked']);

        $this->artisan('integrations:sync-structure')->assertSuccessful();

        Queue::assertPushed(SyncAccountStructureJob::class, 1);
        $this->assertNotNull($connected->fresh());
    }

    /** One in-flight discovery per account — pressing sync during a sweep costs nothing. */
    public function test_two_structure_jobs_for_the_same_account_are_one_job(): void
    {
        $account = $this->account('meta');

        $this->assertSame(
            (new SyncAccountStructureJob((string) $account->id))->uniqueId(),
            (new SyncAccountStructureJob((string) $account->id, ['source' => 'campaign_page']))->uniqueId(),
        );
    }

    // ── Helpers ───────────────────────────────────────────────────────────────────────────────

    private function configure(string $platform): void
    {
        foreach (PlatformCredentials::for($platform)->requires() as $key) {
            config()->set("ad_platforms.platforms.{$platform}.{$key}", "test-{$key}");
        }
    }

    private function account(string $provider): ExternalAccount
    {
        $connection = app(TokenVault::class)->open(
            tenantId: $this->tenant->id,
            provider: $provider,
            tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDays(30), null, $provider === 'x' ? ['token_secret' => 'TS'] : []),
            connectionName: $provider,
        );

        $account = ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'provider_connection_id' => $connection->getKey(),
            'provider' => $provider,
            'account_type' => 'ad_account',
            'external_id' => "act_{$provider}",
            'name' => ucfirst($provider),
            'status' => 'active',
            'discovered_at' => Carbon::now(),
        ]);

        /*
         * ORCH-100 — the account is ASSIGNED to this project.
         *
         * These tests are about the mapping chain (campaigns → ad sets → ads → creatives), and the
         * fixture could previously leave the assignment out because `projectIdFor()` invented one by
         * taking the tenant's oldest project. It no longer does, so a realistic fixture has to
         * include the deliberate act that a real account goes through before it syncs at all.
         */
        ProjectIntegrationBinding::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'client_workspace_id' => $this->project->client_workspace_id,
            'project_id' => $this->project->id,
            'external_account_id' => $account->id,
            'provider' => $provider,
            'purpose' => 'advertising',
            'is_active' => true,
            'campaign_management_enabled' => true,
        ]);

        return $account;
    }
}
