<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Providers;

use App\Domains\Integrations\MetaCandidate\MetaUsageHeader;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\Support\AssetExpiry;
use App\Domains\Integrations\Support\MetaGraphRefusal;
use App\Domains\Integrations\Support\PlatformCreatedAt;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Domains\Integrations\ValueObjects\SyncResult;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Log;

/**
 * Meta Marketing API — Facebook and Instagram.
 *
 * The awkward part is conversions. Meta does not return a `conversions` number; it returns an
 * `actions` array of every action type the campaign produced — page engagement, video views, link
 * clicks, purchases — and a matching `action_values` array for the money. Summing all of them would
 * count a page like as a purchase, so {@see self::ACTIONS} names which action type carries which
 * canonical metric, and everything else is left where it is rather than quietly inflating a ROAS.
 *
 * The subtler trap, and the one that was live here until META-001, is that Meta reports the SAME
 * sale under several action types at once. Adding those together is not a bigger truth, it is the
 * same purchase counted three times — see the note on `ACTIONS`.
 *
 * Awaiting credentials on this install.
 */
final class MetaConnector extends ApiAdvertisingConnector implements ReportsAudienceBreakdowns, ReportsCreativeInsights, ReportsEntityGrains, ReportsPeriodReach
{
    /**
     * A ceiling on paging, so a wrong `paging.next` cannot become an unbounded loop.
     */
    private const MAX_PAGES = 50;

    /** META-RESILIENCE-001 — how small a page may become before a too-large refusal is reported as it stands. */
    private const MIN_PAGE_SIZE = 25;

    /** META-RESILIENCE-001 — this many per-node refusals in a row, of one kind, is the kind and not the node. */
    private const MAX_CONSECUTIVE_REFUSALS = 10;

    /**
     * META-VIDEO-EACH-ASKED-001 — a video belongs to whoever posted it (a Page, an Instagram account, the ad account's own
     * library), so one video's permission refusal says nothing of the next. They are all asked; this many permission
     * refusals in one pass is where the asking ends, so an account that is refused every film costs a bounded pass.
     */
    private const MAX_OWNED_NODE_REFUSALS = 150;

    /** META-VIDEO-LIBRARY-001 — the pages of an account's video library one pass may read; the rest are asked by their own id. */
    private const MAX_LIBRARY_PAGES = 10;

    /**
     * META-ATTRIB-001 — the window these figures are measured over, ASKED FOR rather than inherited.
     *
     * Meta's insights reference gives `action_attribution_windows` a default of `default`, and then
     * says what that word means: «يشير الخيار default إلى ["7d_click","1d_view"]» — seven days after
     * a click, one day after a view. So the previous code, which sent nothing, was not measuring
     * over «no window». It was measuring over THIS window without knowing it, and storing the string
     * `default` beside every figure as though the window were unknown or neutral.
     *
     * Two things follow from naming it. The stored window becomes a fact a reader can act on rather
     * than a placeholder. And it becomes DIFFERENT from the placeholder the other providers still
     * carry — which is what lets a mixed-window total be seen as mixed, instead of being flattened
     * into a single reassuring group by the very panel that exists to catch it.
     *
     * The value stays Meta's own default deliberately. A shorter or longer window would be a
     * reporting policy nobody here has chosen, applied retroactively to every client's history; this
     * changes what we KNOW about the numbers, not what the numbers are.
     *
     * @var list<string>
     */
    private const ATTRIBUTION_WINDOWS = ['7d_click', '1d_view'];

    /**
     * Canonical metric ← the Meta action types that could carry it, in priority order.
     *
     * ## First present wins. They are NOT summed (META-001)
     *
     * This used to add together every matching type, and the three purchase spellings are not three
     * different sales — they are three VIEWS OF THE SAME SALES. `offsite_conversion.fb_pixel_purchase`
     * is what the pixel saw, `purchase` is Meta's consolidated standard-event total, `omni_purchase`
     * is the cross-surface rollup. A typical account reports all three, so summing them counted every
     * sale up to three times: purchases tripled, revenue tripled, and ROAS tripled with them, on the
     * number a client judges the whole engagement by.
     *
     * The previous comment shows how it happened — it was written to fix the opposite worry, that
     * reading only one spelling «silently halves the conversions on accounts that report the other».
     * The fix for that is a fallback ORDER, which is what this is; addition was never it.
     *
     * ## And each canonical is its own event
     *
     * `view_content` appears nowhere: looking at a product is not putting it in a basket, and
     * `offsite_conversion.fb_pixel_view_content` is the single easiest way to make add-to-cart look
     * healthy. `initiate_checkout` is its own stage and never a purchase. `landing_page_view` is the
     * real landing metric — `link_click` counts the click, which is a different moment and a larger
     * number, and using it would make the funnel's landing step look better than it was.
     *
     * @var array<string, list<string>>
     */
    private const ACTIONS = [
        'purchases' => ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'],
        'add_to_cart' => ['add_to_cart', 'omni_add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart'],
        'checkout' => ['initiate_checkout', 'omni_initiated_checkout', 'offsite_conversion.fb_pixel_initiate_checkout'],
        'landing_page_views' => ['landing_page_view'],
        /*
         * NASEL — leads from Meta's OWN instant forms («All On-Facebook Leads»), kept apart from `leads` (the messaging result) and from
         * the pixel's `lead` / `offsite_conversion.fb_pixel_lead`, which is a website event. Measured in Production on 2026-10-28: the
         * NASEL lead-form campaign's rows carried `onsite_conversion.lead_grouped` and the connector dropped it.
         */
        'form_leads' => ['onsite_conversion.lead_grouped'],
        // Meta, unlike Snapchat and TikTok, DOES publish a single engagement total for the ad, so
        // this one is read rather than left null. `page_engagement` is deliberately not added to it:
        // it overlaps with post engagement and adding the two would invent interactions.
        'engagements' => ['post_engagement'],
        /*
         * LEAD-DESTINATION-001 — the platform's own messaging result.
         *
         * «Conversations started» is Meta's attributed count of people who opened a thread from the
         * ad; it is NOT a WhatsApp Business conversation identity (that needs a WhatsApp
         * authorisation this install does not hold). The first type Meta sent is read, never the sum
         * of several: `total_messaging_connection` already contains the started conversations.
         *
         * @see \App\Domains\Campaigns\Enums\CampaignOutcome::Messaging
         */
        'messaging' => ['onsite_conversion.messaging_conversation_started_7d', 'onsite_conversion.total_messaging_connection'],
    ];

    protected function platform(): string
    {
        return 'meta';
    }

    /**
     * Read a Graph collection to its END, not just its first page.
     *
     * Meta pages every edge and hands back the next page as an absolute URL in `paging.next`. A
     * `limit` of 500 is not a guarantee of completeness — it is a page size, and an account with 600
     * ads answered with 500 of them and no indication that anything was missing. The hundred that
     * vanished took their spend out of every total on every surface.
     *
     * The cursor is followed rather than rebuilt: `paging.next` already carries the `after` token,
     * the field list and the time range, and reconstructing it by hand is how one of them gets
     * dropped and the same page is fetched until the ceiling.
     *
     * @param  array<string,mixed>  $query
     * @return list<array<string,mixed>>
     */
    private function readAll(OAuthTokens $tokens, string $path, string $what, array $query): array
    {
        $url = $this->url($path);
        $items = [];

        for ($page = 0; $page < self::MAX_PAGES && $url !== null; $page++) {
            try {
                // Only the FIRST request carries the query; every later one is the cursor URL entire.
                $body = $this->read(
                    $page === 0 ? $this->api($tokens)->get($url, $query) : $this->api($tokens)->get($url),
                    $what,
                );
            } catch (\RuntimeException $e) {
                /*
                 * META-RESILIENCE-001 — «Please reduce the amount of data you're asking for». Meta sends it
                 * for a page too heavy to build (`creative{…}` over 500 ads), and the same page never
                 * succeeds. `limit` is the documented paging parameter: the same page is asked for smaller
                 * rather than the whole account being lost, down to a floor.
                 */
                $smaller = MetaGraphRefusal::read($e->getMessage())?->kind === MetaGraphRefusal::DATA_VOLUME
                    ? intdiv((int) ($query['limit'] ?? 0), 2)
                    : 0;

                if ($smaller < self::MIN_PAGE_SIZE) {
                    throw $e;
                }

                $query['limit'] = $smaller;
                $url = $page === 0 ? $url : (string) preg_replace('/([?&]limit=)\d+/', '${1}'.$smaller, $url);
                $page--;

                continue;
            }

            /*
             * META-NO-DATA-READING-001 — a 2xx answer with no `data` list is not an empty list.
             *
             * Every Graph collection edge answers `{"data":[…]}`, and `{"data":[]}` is how it says «nothing».
             * A body with no such list — an async report handle, a proxy's page, an empty or unparseable
             * body — used to be read as zero items, so an answer that said nothing at all was filed as
             * «the account had no delivery» (or «no campaigns»). Refused in the platform's name instead,
             * with the key names it did carry and never a value.
             */
            if (! is_array($body['data'] ?? null)) {
                throw new \RuntimeException(sprintf(
                    '%s could not return %s: the answer arrived without a `data` list (keys: %s).',
                    $this->label(),
                    $what,
                    $body === [] ? 'none' : implode(', ', array_map(strval(...), array_slice(array_keys($body), 0, 8))),
                ));
            }

            foreach ($body['data'] as $item) {
                $items[] = (array) $item;
            }

            $next = $body['paging']['next'] ?? null;
            $url = is_string($next) && $next !== '' ? $next : null;
        }

        if ($url !== null) {
            $this->noteTruncatedRead($what);
        }

        return $items;
    }

    protected function fetchAdAccounts(OAuthTokens $tokens): array
    {
        $accounts = [];
        $this->discoveryWarnings = [];

        foreach ($this->readAll($tokens, 'me/adaccounts', 'ad accounts', [
            'fields' => self::ACCOUNT_FIELDS,
            'limit' => 200,
        ]) as $a) {
            $row = $this->accountRow($a, null, null);
            if ($row !== null) {
                $accounts[$row['external_id']] = $row;
            }
        }

        /*
         * META-BUSINESS-ACCOUNTS-001 — partner and client accounts.
         *
         * `me/adaccounts` lists the accounts the person was added to directly. An agency reaches most
         * client accounts through a Business Manager instead — owned by the business, or shared with
         * it by the client as a partner — and those never appear there (Owner: «Henka» was missing).
         * Each business the token can see is read for its owned and client ad accounts; a duplicate of
         * a direct account is kept once, and the business is recorded as the parent. Reading
         * businesses needs `business_management`: a token granted without it is not an error for the
         * direct accounts, it is a warning that partner accounts need a re-authorisation.
         */
        try {
            $businesses = $this->readAll($tokens, 'me/businesses', 'businesses', ['fields' => 'id,name', 'limit' => 200]);
        } catch (\RuntimeException $e) {
            // Only a permission refusal is about the grant; a throttle told to re-authorise sends somebody the wrong way.
            $this->discoveryWarnings[] = [
                'customer' => 'business_management',
                'reason' => (MetaGraphRefusal::read($e->getMessage())?->kind === MetaGraphRefusal::PERMISSION_MISSING
                    ? 'Partner and client ad accounts need a re-authorisation that grants business_management: '
                    : 'Partner and client ad accounts could not be read on this pass: ').$e->getMessage(),
            ];
            $businesses = [];
        }

        foreach ($businesses as $business) {
            $businessId = isset($business['id']) ? (string) $business['id'] : '';
            if ($businessId === '') {
                continue;
            }
            $businessName = isset($business['name']) ? (string) $business['name'] : null;

            foreach (['owned_ad_accounts', 'client_ad_accounts'] as $edge) {
                try {
                    foreach ($this->readAll($tokens, "{$businessId}/{$edge}", 'business ad accounts', [
                        'fields' => self::ACCOUNT_FIELDS,
                        'limit' => 200,
                    ]) as $a) {
                        $row = $this->accountRow($a, $businessId, $businessName);
                        if ($row === null) {
                            continue;
                        }
                        $id = $row['external_id'];
                        if (! isset($accounts[$id])) {
                            $accounts[$id] = $row;
                        } elseif ($accounts[$id]['parent_external_id'] === null) {
                            // A direct account keeps its row; the business only fills in where it sits.
                            $accounts[$id]['parent_external_id'] = $businessId;
                            $accounts[$id]['parent_name'] = $businessName;
                        }
                    }
                } catch (\RuntimeException $e) {
                    $this->discoveryWarnings[] = ['customer' => $businessId, 'reason' => "{$edge}: ".$e->getMessage()];

                    // META-RESILIENCE-001 — a dead token or a throttle answers every remaining edge the same way.
                    if (MetaGraphRefusal::read($e->getMessage())?->stopsFurtherCalls() === true) {
                        break 2;
                    }
                }
            }
        }

        return array_values($accounts);
    }

    /**
     * INTEG-ON-DEMAND-DISCOVERY-001 — the businesses, in ONE call, plus «direct» for the accounts the person
     * was added to themselves. No ad account is read here.
     *
     * A token without `business_management` cannot list businesses; that is not a failure of the journey —
     * the directly-held accounts are still reachable, so «direct» is all it offers.
     */
    protected function fetchOrganisations(OAuthTokens $tokens): array
    {
        $organisations = [];

        try {
            foreach ($this->readAll($tokens, 'me/businesses', 'businesses', ['fields' => 'id,name', 'limit' => 200]) as $business) {
                if (($business['id'] ?? null) !== null) {
                    $organisations[] = ['external_id' => (string) $business['id'], 'name' => isset($business['name']) ? (string) $business['name'] : null];
                }
            }
        } catch (\RuntimeException) {
            // Offered below: the accounts held without a business.
        }

        $organisations[] = ['external_id' => null, 'name' => null];

        return $organisations;
    }

    /** INTEG-ON-DEMAND-DISCOVERY-001 — the two edges of the CHOSEN business, or `me/adaccounts` for «direct». Nothing else is walked. */
    protected function fetchAdAccountsOf(OAuthTokens $tokens, ?string $organisationId): array
    {
        $accounts = [];
        $query = ['fields' => self::ACCOUNT_FIELDS, 'limit' => 200];

        if ($organisationId === null) {
            foreach ($this->readAll($tokens, 'me/adaccounts', 'ad accounts', $query) as $a) {
                $row = $this->accountRow($a, null, null);
                if ($row !== null) {
                    $accounts[$row['external_id']] = $row;
                }
            }

            return array_values($accounts);
        }

        $refused = null;
        $answered = false;
        foreach (['owned_ad_accounts', 'client_ad_accounts'] as $edge) {
            try {
                foreach ($this->readAll($tokens, "{$organisationId}/{$edge}", 'business ad accounts', $query) as $a) {
                    $row = $this->accountRow($a, $organisationId, null);
                    if ($row !== null) {
                        $accounts[$row['external_id']] ??= $row;
                    }
                }
                $answered = true;
            } catch (\RuntimeException $e) {
                $refused = $e;
            }
        }

        // One refused edge is a partial answer; both refused is the provider saying no, and is said.
        if (! $answered && $refused !== null) {
            throw $refused;
        }

        return array_values($accounts);
    }

    /** INTEG-ON-DEMAND-DISCOVERY-001 — one ad account, asked by its own id (`act_<number>`). */
    protected function fetchAdAccount(OAuthTokens $tokens, string $externalId): ?array
    {
        $body = $this->read(
            $this->api($tokens)->get($this->url($externalId), ['fields' => self::ACCOUNT_FIELDS]),
            'ad account',
        );

        return $this->accountRow($body, null, null);
    }

    private const ACCOUNT_FIELDS = 'id,account_id,name,currency,timezone_name,account_status';

    /** @var list<array{customer:string,reason:string}> */
    private array $discoveryWarnings = [];

    /**
     * META-BUSINESS-ACCOUNTS-001 — what the last discovery could not read (a missing permission, a
     * business edge refused), shown beside the accounts it did find.
     *
     * @return list<array{customer:string,reason:string}>
     */
    public function lastDiscoveryWarnings(): array
    {
        return $this->discoveryWarnings;
    }

    /**
     * @param  array<string,mixed>  $a
     * @return array<string,mixed>|null
     */
    private function accountRow(array $a, ?string $parentId, ?string $parentName): ?array
    {
        if (($a['id'] ?? null) === null) {
            return null;
        }

        return [
            // `id` is already `act_<number>`, which is the form every other endpoint wants.
            'external_id' => (string) $a['id'],
            'name' => (string) ($a['name'] ?? $a['id']),
            'currency' => isset($a['currency']) ? (string) $a['currency'] : null,
            'timezone' => isset($a['timezone_name']) ? (string) $a['timezone_name'] : null,
            'status' => ((int) ($a['account_status'] ?? 1)) === 1 ? 'active' : 'inactive',
            'parent_external_id' => $parentId,
            'parent_name' => $parentName,
            'raw' => (array) $a,
        ];
    }

    protected function fetchCampaigns(OAuthTokens $tokens, string $adAccountId): array
    {
        $campaigns = [];

        foreach ($this->readAll($tokens, "{$adAccountId}/campaigns", 'campaigns', [
            'fields' => 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,spend_cap,budget_remaining,start_time,stop_time,created_time',
            'limit' => 500,
        ]) as $c) {
            if (($c['id'] ?? null) === null) {
                continue;
            }

            $campaigns[] = [
                'external_id' => (string) $c['id'],
                'name' => (string) ($c['name'] ?? $c['id']),
                'status' => strtolower((string) ($c['status'] ?? 'unknown')),
                'objective' => isset($c['objective']) ? (string) $c['objective'] : null,
                // Budgets arrive in minor units of the account currency (halalas, cents).
                'daily_budget' => isset($c['daily_budget']) ? (float) $c['daily_budget'] / 100 : null,
                'lifetime_budget' => isset($c['lifetime_budget']) ? (float) $c['lifetime_budget'] / 100 : null,
                'currency' => null,
                // DELIVERY-ELIGIBILITY-001 — the campaign's own schedule (it was only ever inside `raw`). `spend_cap`,
                // `budget_remaining` and `effective_status` stay in `raw` in the platform's own units and spelling.
                'starts_at' => isset($c['start_time']) ? (string) $c['start_time'] : null,
                'ends_at' => isset($c['stop_time']) ? (string) $c['stop_time'] : null,
                // CONS-I-AGE — when the campaign was CREATED on the platform, not when we first synced it.
                'platform_created_at' => PlatformCreatedAt::from($c['created_time'] ?? null),
                'raw' => (array) $c,
            ];
        }

        return $campaigns;
    }

    protected function fetchAdSets(OAuthTokens $tokens, string $adAccountId): array
    {
        $sets = [];

        foreach ($this->readAll($tokens, "{$adAccountId}/adsets", 'ad sets', [
            'fields' => 'id,name,status,effective_status,budget_remaining,campaign_id,optimization_goal,bid_strategy,destination_type,daily_budget,lifetime_budget,targeting,start_time,end_time',
            'limit' => 500,
        ]) as $s) {
            if (($s['id'] ?? null) === null || ($s['campaign_id'] ?? null) === null) {
                continue;
            }

            $sets[] = [
                'external_id' => (string) $s['id'],
                'campaign_external_id' => (string) $s['campaign_id'],
                'name' => (string) ($s['name'] ?? $s['id']),
                'status' => strtolower((string) ($s['status'] ?? 'unknown')),
                'optimization_goal' => isset($s['optimization_goal']) ? strtolower((string) $s['optimization_goal']) : null,
                'bid_strategy' => isset($s['bid_strategy']) ? strtolower((string) $s['bid_strategy']) : null,
                // LEAD-DESTINATION-001 — kept in the platform's own spelling (`WHATSAPP`, `WEBSITE`…).
                'destination_type' => isset($s['destination_type']) && $s['destination_type'] !== '' ? strtoupper((string) $s['destination_type']) : null,
                // Minor units of the account currency, as with campaigns.
                'daily_budget' => isset($s['daily_budget']) ? (float) $s['daily_budget'] / 100 : null,
                'lifetime_budget' => isset($s['lifetime_budget']) ? (float) $s['lifetime_budget'] / 100 : null,
                'currency' => null,
                'targeting' => $this->readableTargeting($s['targeting'] ?? null),
                'starts_at' => isset($s['start_time']) ? (string) $s['start_time'] : null,
                'ends_at' => isset($s['end_time']) ? (string) $s['end_time'] : null,
                'raw' => (array) $s,
            ];
        }

        return $sets;
    }

    protected function fetchAds(OAuthTokens $tokens, string $adAccountId): array
    {
        $ads = [];

        foreach ($this->readAll($tokens, "{$adAccountId}/ads", 'ads', [
            'fields' => 'id,name,status,effective_status,adset_id,campaign_id,preview_shareable_link,'
                // CONTENT-TEXT-CTA-001 — `body`, `title`, `call_to_action_type` and `asset_feed_spec` are AdCreative fields
                // (Marketing API reference, «Ad Creative»): the copy of a post-based or dynamic creative lives there, not in a story spec.
                .'creative{id,name,thumbnail_url,object_type,image_url,image_hash,video_id,object_story_spec,object_story_id,effective_object_story_id,body,title,call_to_action_type,asset_feed_spec}',
            'limit' => 500,
        ]) as $a) {
            if (($a['id'] ?? null) === null) {
                continue;
            }

            /** @var array<string,mixed> $creative */
            $creative = (array) ($a['creative'] ?? []);

            $ads[] = array_filter([
                'external_id' => (string) $a['id'],
                'ad_set_external_id' => isset($a['adset_id']) ? (string) $a['adset_id'] : null,
                'campaign_external_id' => isset($a['campaign_id']) ? (string) $a['campaign_id'] : null,
                'name' => (string) ($a['name'] ?? $a['id']),
                'status' => strtolower((string) ($a['status'] ?? 'unknown')),
                'review_status' => $this->reviewStatus($a['effective_status'] ?? null),
                'destination_url' => null, // Read from the creative's story spec below, where Meta states it
                'creative' => isset($creative['id']) ? $this->creativeFrom($creative, $a) : null,
                'raw' => (array) $a,
            ], static fn ($v) => $v !== null);
        }

        $this->resetMediaOutcome();

        return $this->withFullSizeMedia($tokens, $adAccountId, $ads);
    }

    /* META-RESILIENCE-001 — what the media reads of the last pass did. Counts and a reason, never a link. */
    private int $mediaAsked = 0;

    private int $mediaResolved = 0;

    private int $mediaNotAsked = 0;

    private ?string $mediaFailure = null;

    private ?string $mediaStoppedBy = null;

    /**
     * META-VIDEO-PAGE-DIAG-001 — what the Page-token film route did, as counts only: videos it was asked for, how many
     * named no Page, how many named a Page the user's Page list does not hold, the Pages the list returned, the reads made
     * and answered, and the refusals by kind. It says WHY a film is still missing, which `resolved` cannot.
     *
     * @var array<string,mixed>|null
     */
    private ?array $pageFilms = null;

    /**
     * META-VIDEO-FILES-DIAG-001 — per ad video id the pass wanted: how many Meta answered with a playable file (`source`), how many
     * with a picture only, how many it did not answer at all. `page_films` says who was asked; this says what came back.
     *
     * @var array{wanted:int,with_source:int,picture_only:int,not_answered:int}|null
     */
    private ?array $videoFiles = null;

    /** META-VIDEO-STOP-SCOPE-001 — a dead session or a throttle: no media read of any kind follows in this pass. */
    private bool $mediaHalted = false;

    /** @var array{max_call_count: int|null, max_total_cputime: int|null, max_total_time: int|null, regain_minutes: int}|null */
    private ?array $usage = null;

    private function resetMediaOutcome(): void
    {
        $this->mediaAsked = $this->mediaResolved = $this->mediaNotAsked = 0;
        $this->mediaFailure = $this->mediaStoppedBy = null;
        $this->mediaHalted = false;
        $this->pageFilms = null;
        $this->videoFiles = null;
    }

    /**
     * The same shape as Snapchat's outcome, so `integrations:diagnose` reads both, plus how the pass ended.
     *
     * @return array{asked:int,resolved:int,not_asked:int,stopped_by:?string,error:?string,page_films:?array<string,mixed>}
     */
    public function lastMediaOutcome(): array
    {
        return [
            'asked' => $this->mediaAsked,
            'resolved' => $this->mediaResolved,
            'not_asked' => $this->mediaNotAsked,
            'stopped_by' => $this->mediaStoppedBy,
            'error' => $this->mediaFailure,
            'page_films' => $this->pageFilms,
            'video_files' => $this->videoFiles,
        ];
    }

    /** @return array{max_call_count: int|null, max_total_cputime: int|null, max_total_time: int|null, regain_minutes: int}|null */
    public function lastUsage(): ?array
    {
        return $this->usage;
    }

    /**
     * Every answer passes here, so Meta's own statement of how close the app is to its ceiling is never missed.
     *
     * @return array<string,mixed>
     */
    protected function read(Response $response, string $what): array
    {
        $header = $response->header('X-Business-Use-Case-Usage') ?: $response->header('X-Business-Use-Case');
        $seen = MetaUsageHeader::summarise($header);

        if ($seen['present']) {
            $known = $this->usage ?? ['max_call_count' => null, 'max_total_cputime' => null, 'max_total_time' => null, 'regain_minutes' => 0];

            foreach (['max_call_count', 'max_total_cputime', 'max_total_time'] as $key) {
                $known[$key] = $seen[$key] === null ? $known[$key] : max((int) $known[$key], $seen[$key]);
            }

            $known['regain_minutes'] = max($known['regain_minutes'], MetaUsageHeader::regainMinutes($header));
            $this->usage = $known;
        }

        return parent::read($response, $what);
    }

    /** Meta said it is throttling, or the call count is spent: asking per node now only extends the wait. */
    private function usageExhausted(): bool
    {
        return $this->usage !== null
            && ($this->usage['regain_minutes'] > 0 || (int) $this->usage['max_call_count'] >= 100);
    }

    /**
     * Record one refused media read. Credentials are removed before it reaches a log or a run row.
     *
     * @param  array<string,mixed>  $context
     */
    private function noteMediaRefusal(\RuntimeException $e, string $line, array $context = []): ?MetaGraphRefusal
    {
        $this->mediaFailure ??= ProviderErrorText::forStorage($e->getMessage());
        Log::warning($line, [...$context, 'reason' => ProviderErrorText::forDisplay($e->getMessage())]);

        return MetaGraphRefusal::read($e->getMessage());
    }

    /**
     * EXPIRED-MEDIA-RENEWAL — the same reads a sweep makes, for creatives no listing returned this pass.
     *
     * `/act_{id}/ads` answers with the ads it lists today, so a creative outside it (its ad archived, say) keeps
     * a CDN link that has expired, and no sweep ever touches it. Its own node still answers.
     *
     * @param  list<array{external_id:string,format:?string,media_refs:array<string,mixed>}>  $creatives
     * @return array{creatives: array<string, array<string,mixed>>, outcome: array{asked:int,resolved:int,not_asked:int,stopped_by:?string,error:?string}}
     */
    public function renewCreativeMedia(string $adAccountId, array $creatives): array
    {
        $this->resetMediaOutcome();

        $ads = array_map(static function (array $c): array {
            // `poster` says the listing named a poster; here the poster is what expired, so its node is read again.
            $refs = array_diff_key($c['media_refs'], ['poster' => true]);

            return ['creative' => ['external_id' => $c['external_id'], 'format' => $c['format'], 'raw' => ['media_refs' => $refs]]];
        }, $creatives);

        $renewed = [];
        foreach ($this->withFullSizeMedia($this->tokens(), $adAccountId, $ads) as $ad) {
            $renewed[(string) $ad['creative']['external_id']] = array_intersect_key(
                (array) $ad['creative'],
                ['asset_url' => true, 'video_url' => true, 'thumbnail_url' => true, 'asset_expires_at' => true],
            );
        }

        return ['creatives' => $renewed, 'outcome' => $this->lastMediaOutcome()];
    }

    /**
     * META-CONTENT-MEDIA-001 — the full-size image and the playable video, not the 64px listing thumb.
     *
     * Meta's creative `thumbnail_url` is 64×64 unless a size is asked for, and a video creative has no
     * `image_url` at all — so every opened Meta video, and every ad built from an image hash, showed a
     * 64px thumbnail stretched across the viewer. Meta names the full assets by id: an image by its
     * hash (`GET /act_{id}/adimages?hashes=[…]` → `url`), a video by its id (`GET /{video_id}?fields=
     * source,picture` → the file and its poster). Both are read in batches after the ads, and a
     * refused read costs the full-size media only — the structure and the existing thumbnail stay.
     *
     * @param  list<array<string,mixed>>  $ads
     * @return list<array<string,mixed>>
     */
    private function withFullSizeMedia(OAuthTokens $tokens, string $adAccountId, array $ads): array
    {
        $hashes = [];
        $videos = [];
        foreach ($ads as $ad) {
            $refs = (array) (($ad['creative'] ?? [])['raw']['media_refs'] ?? []);
            if (isset($refs['image_hash'])) {
                $hashes[] = (string) $refs['image_hash'];
            }
            if (isset($refs['video_id'])) {
                $videos[] = (string) $refs['video_id'];
            }
        }

        $images = [];
        $uniqueHashes = array_values(array_unique($hashes));
        $this->mediaAsked += count($uniqueHashes);
        try {
            foreach (array_chunk($uniqueHashes, 50) as $chunk) {
                foreach ($this->readAll($tokens, "{$adAccountId}/adimages", 'ad images', [
                    'hashes' => json_encode($chunk, JSON_THROW_ON_ERROR),
                    'fields' => 'hash,url,permalink_url',
                ]) as $image) {
                    if (isset($image['hash'])) {
                        $images[(string) $image['hash']] = $image;
                    }
                }
            }
        } catch (\RuntimeException $e) {
            $refusal = $this->noteMediaRefusal($e, 'Meta full-size media could not be read; thumbnails kept.');

            if ($refusal?->stopsFurtherCalls() === true) {
                $this->mediaStoppedBy = $refusal->kind;
                $this->mediaHalted = true;
            }
        }
        // META-VIDEO-LIBRARY-001 — the account's own library first, in pages; a video it does not list is asked by its own id.
        $wanted = array_values(array_unique(array_filter($videos, static fn (string $id): bool => $id !== '')));
        $files = $this->libraryVideos($tokens, $adAccountId, $wanted);
        $files += $this->readEach(
            $tokens,
            array_values(array_diff($wanted, array_map(strval(...), array_keys($files)))),
            ['fields' => 'source,picture'],
            'ad video',
            ownedApart: true,
        );
        // META-VIDEO-NO-SOURCE-001 — a video node the user's token may read but that answers `{id, picture}` with no `source` is
        // not an answer to the question asked (production 2026-12-05: every one of 1kcoffee's ad videos). Only a file counts as
        // answered; the rest go to the Page-token route, and a Page's answer replaces the picture-only one.
        $sourced = array_values(array_filter(array_map(strval(...), array_keys($files)), static fn (string $id): bool => is_string($files[$id]['source'] ?? null) && trim($files[$id]['source']) !== ''));
        foreach ($this->pageTokenVideos($tokens, $ads, $wanted, $sourced) as $id => $video) {
            if (is_string($video['source'] ?? null) && trim($video['source']) !== '') {
                $files[$id] = $video;
            } else {
                $files[$id] ??= $video;
            }
        }

        $str = static fn (mixed $v): ?string => is_string($v) && trim($v) !== '' ? $v : null;

        $this->videoFiles = ['wanted' => count($wanted), 'with_source' => 0, 'picture_only' => 0, 'not_answered' => 0];
        foreach ($wanted as $id) {
            $file = $files[$id] ?? null;
            $key = ! is_array($file) ? 'not_answered' : ($str($file['source'] ?? null) !== null ? 'with_source' : 'picture_only');
            $this->videoFiles[$key]++;
        }

        foreach ($ads as $n => $ad) {
            $creative = $ad['creative'] ?? null;
            if (! is_array($creative)) {
                continue;
            }
            $refs = (array) ($creative['raw']['media_refs'] ?? []);
            $image = $images[(string) ($refs['image_hash'] ?? '')] ?? null;
            $video = $files[(string) ($refs['video_id'] ?? '')] ?? null;

            if ($image !== null && ($url = $str($image['url'] ?? null) ?? $str($image['permalink_url'] ?? null)) !== null) {
                $creative['asset_url'] = $url;
                $creative['thumbnail_url'] = $url;
                $this->mediaResolved++;
            }
            if ($video !== null) {
                if (($source = $str($video['source'] ?? null)) !== null) {
                    $creative['video_url'] = $source;
                    $this->mediaResolved++;
                }
                if (($picture = $str($video['picture'] ?? null)) !== null && ! isset($creative['asset_url']) && ($refs['poster'] ?? false) !== true) {
                    $creative['thumbnail_url'] = $picture;
                }
            }
            $chosen = $creative['video_url'] ?? $creative['asset_url'] ?? $creative['thumbnail_url'] ?? null;
            $expiry = AssetExpiry::fromUrl(is_string($chosen) ? $chosen : null)?->toIso8601String();
            if ($expiry !== null) {
                $creative['asset_expires_at'] = $expiry;
            }

            $ads[$n]['creative'] = $creative;
        }

        return $this->withSizedThumbnails($tokens, $ads);
    }

    /**
     * META-VIDEO-LIBRARY-001 — the films of an ad account, from the account's own library.
     *
     * A video node answers by who owns the video, and the structure probe on Production (2026-12-03) shows Meta refusing
     * every one of an account's video nodes with code 10 while the same token reads that account's ads and images. Meta's
     * Marketing API reference gives the account its own edge for them: `GET /act_{id}/advideos` returns «a list of Video
     * nodes», and a Video node names `source` (the playable file) and `picture`. So the library is read first — a few pages,
     * one call each, instead of one refused call per video — and only a video it does not list is asked by its own id.
     *
     * Nothing is assumed about what it answers: a video listed without a `source` keeps no film, a body with no `data`
     * list reads as «the library said nothing», and a refusal is recorded and leaves every video to its own node.
     *
     * @param  list<string>  $wanted
     * @return array<int|string, array<string,mixed>> by video id
     */
    private function libraryVideos(OAuthTokens $tokens, string $adAccountId, array $wanted): array
    {
        if ($wanted === [] || $this->mediaHalted || $this->usageExhausted()) {
            return [];
        }

        $need = array_fill_keys($wanted, true);
        $found = [];
        $url = $this->url("{$adAccountId}/advideos");

        try {
            for ($page = 0; $page < self::MAX_LIBRARY_PAGES && $url !== null && count($found) < count($need); $page++) {
                // Only the first request carries the query; every later one is Meta's own cursor URL.
                $body = $this->read(
                    $page === 0 ? $this->api($tokens)->get($url, ['fields' => 'id,source,picture', 'limit' => 100]) : $this->api($tokens)->get($url),
                    'ad video library',
                );

                if (! is_array($body['data'] ?? null)) {
                    break;
                }

                foreach ($body['data'] as $video) {
                    if (! is_array($video)) {
                        continue;
                    }
                    $id = (string) ($video['id'] ?? '');
                    if ($id !== '' && isset($need[$id])) {
                        $found[$id] = $video;
                    }
                }

                $next = $body['paging']['next'] ?? null;
                $url = is_string($next) && $next !== '' ? $next : null;
            }
        } catch (\RuntimeException $e) {
            $refusal = $this->noteMediaRefusal($e, 'Meta ad video library could not be read; each video is asked by its own id.');

            if ($refusal?->stopsFurtherCalls() === true) {
                $this->mediaStoppedBy = $refusal->kind;
                $this->mediaHalted = true;
            }
        }

        $this->mediaAsked += count($found);

        return $found;
    }

    /**
     * META-IDS-DEPRECATED-001 — one node, one request.
     *
     * Media and sized thumbnails were read in batches through `GET /?ids=a,b,c`. Production (probe run
     * 38622993787) shows Meta now answers that with HTTP 500, code 100, «The ids query parameter is
     * deprecated in v26.0+». The batch was caught and its absence logged, so every catalog creative
     * kept its 64px listing thumb and every video its missing source — silently, after a sweep that
     * reported success.
     *
     * Each node is read at its own path. One refused node is logged and skipped; it no longer costs
     * the rest of the batch.
     *
     * META-RESILIENCE-001 — and that loop cannot be allowed to run on. A sweep holds thousands of nodes, each a
     * call: a dead token or a throttle stops it at once, Meta's usage header stops it before the refusal, and a
     * run of refusals of one kind says the kind is the cause. What was not asked is counted on the run.
     *
     * META-VIDEO-STOP-SCOPE-001 — Owner 2026-12-03, a client link whose every Meta video drew as a 64px picture. Production
     * (media outcome of that account: asked 98, resolved 29, not asked 64, stopped by `permission_missing`; structure probe:
     * every `/{video_id}?fields=source,picture` answered «(#10) Application does not have permission for this action»). The
     * refusals were about the VIDEO nodes, and the stop they set was read by the next loop too, so the creatives' own
     * `thumbnail_url` at 1080 — a different node, which answers — was never asked and the 64px listing thumb stayed the
     * cover. A run of refusals now ends the kind of read it was met on; a dead session or a throttle still ends them all.
     *
     * META-VIDEO-EACH-ASKED-001 — Owner 2026-12-03 «كانت تشتغل فيديوهات ميتا ليش واقفه!». Production, the pass of 15:14 UTC:
     * on 11 of 14 accounts the video reads ended at ten refusals in a row and left 3 to 188 videos unasked (26 on the
     * account he was reading), while other projects in the same workspace still held films. A video node's grant is its
     * owner's, not the ad account's, so with `$ownedApart` a permission refusal no longer counts toward the run: every
     * video is asked, up to MAX_OWNED_NODE_REFUSALS refusals in the pass. A dead session, a throttle and Meta's usage
     * header end the read as before, and so does a run of refusals of any other kind.
     *
     * @param  list<string>  $ids
     * @param  array<string,mixed>  $query
     * @return array<string, array<string,mixed>>
     */
    private function readEach(OAuthTokens $tokens, array $ids, array $query, string $what, bool $ownedApart = false): array
    {
        $out = [];
        $nodes = array_values(array_unique(array_filter($ids, static fn (string $id): bool => $id !== '')));
        $this->mediaAsked += count($nodes);
        $inARow = 0;
        $lastKind = null;
        $refusedGrants = 0;

        // META-VIDEO-STOP-SCOPE-001 — a run of refusals ends THIS kind of read; only a dead session or a throttle ends the next.
        $refusedHere = false;

        foreach ($nodes as $position => $id) {
            if (! $this->mediaHalted && $this->usageExhausted()) {
                $this->mediaStoppedBy = MetaGraphRefusal::RATE_LIMITED;
                $this->mediaHalted = true;
            }

            if ($this->mediaHalted || $refusedHere) {
                $this->mediaNotAsked += count($nodes) - $position;

                break;
            }

            try {
                $body = $this->read($this->api($tokens)->get($this->url($id), $query), $what);
                $out[$id] = $body;
                $inARow = 0;
                $lastKind = null;
            } catch (\RuntimeException $e) {
                $refusal = $this->noteMediaRefusal($e, "Meta {$what} could not be read; kept what the listing gave.", ['id' => $id]);
                $kind = $refusal === null ? MetaGraphRefusal::UNCLASSIFIED : $refusal->kind;
                $inARow = $kind === $lastKind ? $inARow + 1 : 1;
                $lastKind = $kind;

                if ($refusal?->stopsFurtherCalls() === true) {
                    $this->mediaStoppedBy = $kind;
                    $this->mediaHalted = true;
                } elseif ($ownedApart && $kind === MetaGraphRefusal::PERMISSION_MISSING) {
                    // META-VIDEO-EACH-ASKED-001 — each of these nodes has its own owner: the next one is still asked.
                    if (++$refusedGrants >= self::MAX_OWNED_NODE_REFUSALS) {
                        $this->mediaStoppedBy ??= $kind;
                        $refusedHere = true;
                    }
                } elseif ($inARow >= self::MAX_CONSECUTIVE_REFUSALS) {
                    $this->mediaStoppedBy ??= $kind;
                    $refusedHere = true;
                }
            }
        }

        return $out;
    }

    /** META-VIDEO-PAGE-TOKEN-001 — a post id is «{page id}_{post id}»: its owner is the part before the underscore. */
    private function pageOfStory(?string $storyId): ?string
    {
        if ($storyId === null || ! str_contains($storyId, '_')) {
            return null;
        }

        $page = explode('_', $storyId, 2)[0];

        return $page !== '' ? $page : null;
    }

    /**
     * META-VIDEO-PAGE-TOKEN-001 — a film a Page posted is the Page's node: the user's token is refused with code 10 and the
     * Page's own token (`/me/accounts`, granted with `pages_show_list`) is answered. Only the videos the library and the
     * user's token did not return are asked, each with the token of the Page the ad names and no other.
     *
     * A Page list Meta refuses costs this route only; the reads that already answered stand. A dead session or a throttle
     * still ends every later media read, and the refusals are bounded as the user-token reads are.
     *
     * @param  list<array<string,mixed>>  $ads
     * @param  list<string>  $wanted  every video id the ads name
     * @param  list<string>  $answered  the ids that already have a file
     * @return array<string, array<string,mixed>>
     */
    private function pageTokenVideos(OAuthTokens $tokens, array $ads, array $wanted, array $answered): array
    {
        $pageOf = [];
        foreach ($ads as $ad) {
            $refs = (array) (($ad['creative'] ?? [])['raw']['media_refs'] ?? []);
            if (isset($refs['video_id'], $refs['page_id'])) {
                $pageOf[(string) $refs['video_id']] = (string) $refs['page_id'];
            }
        }

        $unanswered = array_values(array_diff($wanted, $answered));
        $missing = array_values(array_filter($unanswered, static fn (string $id): bool => isset($pageOf[$id])));
        $this->pageFilms = [
            'unanswered' => count($unanswered),
            'no_page_named' => count($unanswered) - count($missing),
            'pages_listed' => null,
            'page_not_listed' => 0,
            'asked' => 0,
            'answered' => 0,
            'refused' => [],
        ];
        if ($missing === [] || $this->mediaHalted) {
            return [];
        }

        $pageTokens = [];
        try {
            foreach ($this->readAll($tokens, 'me/accounts', 'pages', ['fields' => 'id,access_token', 'limit' => 100]) as $page) {
                if (is_string($page['id'] ?? null) && is_string($page['access_token'] ?? null) && $page['access_token'] !== '') {
                    $pageTokens[$page['id']] = $page['access_token'];
                }
            }
        } catch (\RuntimeException $e) {
            $refusal = $this->noteMediaRefusal($e, 'Meta page list could not be read; page films stay unread.');
            $this->pageFilms['refused']['page_list:'.($refusal->kind ?? 'unclassified')] = 1;
            if ($refusal?->stopsFurtherCalls() === true) {
                $this->mediaStoppedBy = $refusal->kind;
                $this->mediaHalted = true;
            }

            return [];
        }

        $this->pageFilms['pages_listed'] = count($pageTokens);

        // META-PARTNER-PAGES-001 — `/me/accounts` lists only the Pages the person holds a role on. A Page an
        // advertiser shared with the agency's business as a partner is not there, so its films were never asked.
        // Those Pages are asked for their token through the businesses' own page edges, then one by one.
        $needed = array_values(array_unique(array_filter(
            array_map(static fn (string $id): ?string => $pageOf[$id] ?? null, $missing),
            static fn (?string $page): bool => $page !== null && ! isset($pageTokens[$page]),
        )));
        // `mediaHalted` was checked above and nothing since can set it (`readAll` does not), so it is not asked again.
        if ($needed !== []) {
            $found = $this->partnerPageTokens($tokens, $needed);
            $pageTokens += $found;
            $this->pageFilms['partner_pages'] = ['needed' => count($needed), 'found' => count($found)];
        }

        $out = [];
        $refused = 0;
        foreach ($missing as $id) {
            $token = $pageTokens[$pageOf[$id]] ?? null;
            if ($token === null) {
                $this->pageFilms['page_not_listed']++;

                continue;
            }
            if (! $this->mediaHalted && $this->usageExhausted()) {
                $this->mediaStoppedBy = MetaGraphRefusal::RATE_LIMITED;
                $this->mediaHalted = true;
            }
            if ($this->mediaHalted || $refused >= self::MAX_OWNED_NODE_REFUSALS) {
                break;
            }

            $this->pageFilms['asked']++;
            try {
                $out[$id] = $this->read($this->api(new OAuthTokens($token))->get($this->url($id), ['fields' => 'source,picture']), 'page video');
                $this->pageFilms['answered']++;
            } catch (\RuntimeException $e) {
                $refusal = $this->noteMediaRefusal($e, 'Meta page video could not be read; kept what the listing gave.', ['id' => $id]);
                $kind = $refusal->kind ?? 'unclassified';
                $this->pageFilms['refused'][$kind] = ($this->pageFilms['refused'][$kind] ?? 0) + 1;
                $refused++;
                if ($refusal?->stopsFurtherCalls() === true) {
                    $this->mediaStoppedBy = $refusal->kind;
                    $this->mediaHalted = true;
                }
            }
        }

        return $out;
    }

    /**
     * META-PARTNER-PAGES-001 — the token of each Page that is not in the person's own list: first through the
     * businesses' `owned_pages` and `client_pages` edges, then by asking the Page itself. A refusal is counted by
     * kind and never stops the pass, since a Page that does not answer here is the same as a Page not listed.
     *
     * @param  list<string>  $needed
     * @return array<string,string> page id => its token
     */
    private function partnerPageTokens(OAuthTokens $tokens, array $needed): array
    {
        $found = [];
        $take = function (array $page) use (&$found, $needed): void {
            $id = $page['id'] ?? null;
            $token = $page['access_token'] ?? null;
            if (is_string($id) && in_array($id, $needed, true) && is_string($token) && $token !== '') {
                $found[$id] = $token;
            }
        };

        try {
            $businesses = $this->readAll($tokens, 'me/businesses', 'businesses', ['fields' => 'id', 'limit' => 200]);
        } catch (\RuntimeException $e) {
            $this->pageFilms['refused']['businesses:'.($this->noteMediaRefusal($e, 'Meta businesses could not be read for partner Pages.')->kind ?? 'unclassified')] = 1;
            $businesses = [];
        }

        foreach ($businesses as $business) {
            if (! is_string($business['id'] ?? null)) {
                continue;
            }
            foreach (['owned_pages', 'client_pages'] as $edge) {
                if (count($found) === count($needed)) {
                    break 2;
                }
                try {
                    foreach ($this->readAll($tokens, $business['id'].'/'.$edge, 'pages', ['fields' => 'id,access_token', 'limit' => 100]) as $page) {
                        $take($page);
                    }
                } catch (\RuntimeException $e) {
                    $kind = $this->noteMediaRefusal($e, 'Meta business Pages could not be read.')->kind ?? 'unclassified';
                    $this->pageFilms['refused'][$edge.':'.$kind] = ($this->pageFilms['refused'][$edge.':'.$kind] ?? 0) + 1;
                }
            }
        }

        foreach ($needed as $pageId) {
            if (isset($found[$pageId])) {
                continue;
            }
            try {
                $take($this->read($this->api($tokens)->get($this->url($pageId), ['fields' => 'id,access_token']), 'page token'));
            } catch (\RuntimeException $e) {
                $kind = $this->noteMediaRefusal($e, 'Meta Page token could not be read.', ['id' => $pageId])->kind ?? 'unclassified';
                $this->pageFilms['refused']['page_token:'.$kind] = ($this->pageFilms['refused']['page_token:'.$kind] ?? 0) + 1;
            }
        }

        return $found;
    }

    /**
     * META-CATALOG-THUMBNAILS-001 — a creative with no image hash and no video (an Advantage+ catalog
     * ad, whose picture is the product's) still had only Meta's 64×64 listing thumbnail: the media
     * probe on Production read six such creatives at 64x64 beside full-size stills. Meta sizes
     * `thumbnail_url` only when the CREATIVE is read with `thumbnail_width`/`thumbnail_height`, so
     * those creatives are read again by id, in batches, at 1080. A refused read keeps the small one.
     *
     * @param  list<array<string,mixed>>  $ads
     * @return list<array<string,mixed>>
     */
    private function withSizedThumbnails(OAuthTokens $tokens, array $ads): array
    {
        $ids = [];
        foreach ($ads as $ad) {
            $c = $ad['creative'] ?? null;
            if (is_array($c) && ! isset($c['video_url']) && isset($c['external_id'])
                && (! isset($c['asset_url']) || $this->isTemplateStill($c))) {
                $ids[] = (string) $c['external_id'];
            }
        }

        $sized = [];
        foreach ($this->readEach($tokens, $ids, [
            'fields' => 'thumbnail_url',
            'thumbnail_width' => 1080,
            'thumbnail_height' => 1080,
        ], 'creative thumbnail') as $id => $creative) {
            if (is_string($creative['thumbnail_url'] ?? null) && $creative['thumbnail_url'] !== '') {
                $sized[$id] = $creative['thumbnail_url'];
                $this->mediaResolved++;
            }
        }

        foreach ($ads as $n => $ad) {
            $id = (string) (($ad['creative'] ?? [])['external_id'] ?? '');
            if ($id !== '' && isset($sized[$id])) {
                if ($this->isTemplateStill($ads[$n]['creative'])) {
                    // The template's own `image_url` is the 64px listing image too; Meta's render replaces it.
                    $ads[$n]['creative']['asset_url'] = $sized[$id];
                }
                $ads[$n]['creative']['thumbnail_url'] = $sized[$id];
                // COVER-FOLLOWS-FULL-STILL-001 — said on the row, so the import knows a cover copied before this was the 64px thumb.
                $ads[$n]['creative']['raw'] = [
                    ...(array) ($ads[$n]['creative']['raw'] ?? []),
                    'media_refs' => [...(array) ($ads[$n]['creative']['raw']['media_refs'] ?? []), 'still' => 'sized'],
                ];
                $expiry = AssetExpiry::fromUrl($sized[$id])?->toIso8601String();
                if ($expiry !== null) {
                    $ads[$n]['creative']['asset_expires_at'] = $expiry;
                }
            }
        }

        return $ads;
    }

    /**
     * META-CATALOG-ASSET-001 — a catalog (DPA) creative whose still is the template's, not a file.
     *
     * #692 asked for the 1080 render only when no asset had arrived, and a catalog creative DOES carry
     * one: the template's `image_url`, which Meta serves at 64×64 like the listing thumb. Production
     * after the sweep still probed six at 64x64. A still resolved from an image hash is a real file at
     * full size and is never replaced.
     *
     * @param  array<string,mixed>  $creative
     */
    private function isTemplateStill(array $creative): bool
    {
        return ($creative['format'] ?? null) === 'catalog'
            && (string) (((array) ($creative['raw']['media_refs'] ?? []))['image_hash'] ?? '') === '';
    }

    /**
     * AD-MEDIA-RECOVERY-001 — the ad's media, from the fields Meta actually offers.
     *
     * ## What was asked for, and what that cost
     *
     * The ads request asked for `creative{id,name,thumbnail_url,object_type}` and nothing else. Meta
     * answers that faithfully, so:
     *
     *   * `asset_url` was NEVER written for Meta. The only image that ever arrived was
     *     `thumbnail_url` — a small square Meta generates for listings — and a card asked to render
     *     a preview from it showed a postage stamp or, on a video with no thumbnail, the
     *     «this platform does not expose the creative's asset» state. That sentence is about Meta,
     *     and it was really about this field list.
     *   * A CAROUSEL always rendered as one picture. `object_story_spec.link_data.child_attachments`
     *     is where its cards live; `ExternalCreative::$casts` has held a `cards` column since the
     *     presenter was written, the presenter reads it, the shared report reads it, and NOTHING HAS
     *     EVER WRITTEN IT.
     *   * `destination_url` was hardcoded null with a comment saying Meta states it inside the story
     *     spec — an accurate note about a field nobody then read.
     *
     * ## Nothing here is constructed
     *
     * Every value is a string Meta sent. A video's poster comes from `video_data.image_url`, which is
     * the frame Meta itself shows for that video — not a frame derived here, and not a placeholder.
     * A creative with no media in its response still stores nulls and still reaches the honest
     * «no preview» state, which is the whole reason those columns are nullable.
     *
     * `video_url` stays unset on purpose: Meta gives `video_id`, and turning it into a playable
     * source is a separate `/{video_id}?fields=source` call PER ASSET. That is the same per-asset
     * cost the TikTok connector declines, and it is a decision about sync budget rather than a
     * mapping — so the poster is read (free, already in this response) and the source is not.
     *
     * @param  array<string,mixed>  $creative
     * @param  array<string,mixed>  $ad
     * @return array<string,mixed>
     */
    private function creativeFrom(array $creative, array $ad): array
    {
        $spec = (array) ($creative['object_story_spec'] ?? []);
        $link = (array) ($spec['link_data'] ?? []);
        $video = (array) ($spec['video_data'] ?? []);
        /*
         * META-FLEXIBLE-MEDIA-001 — Owner 2026-12-01 on the Riwaq link: Meta's flexible-format ads («تملّك بمرونة أكثر …») drew the
         * page's 400px logo and never played. Their media is in the asset feed (`asset_feed_spec.videos[].video_id`,
         * `.thumbnail_url`, `asset_feed_spec.images[].hash`), not in the story spec, so no video id reached the full-size read and the
         * creative's own `thumbnail_url` — the page picture — became the cover. The feed's first video and image are read like a
         * story spec's: its poster before the listing thumb, its ids into the same full-size reads.
         */
        $feed = (array) ($creative['asset_feed_spec'] ?? []);
        $feedVideo = (array) (array_values(array_filter((array) ($feed['videos'] ?? []), 'is_array'))[0] ?? []);
        $feedImage = (array) (array_values(array_filter((array) ($feed['images'] ?? []), 'is_array'))[0] ?? []);

        $str = static fn (mixed $v): ?string => is_string($v) && trim($v) !== '' ? $v : null;

        $children = array_values(array_filter(
            (array) ($link['child_attachments'] ?? []),
            static fn (mixed $c): bool => is_array($c),
        ));

        return array_filter([
            'external_id' => (string) $creative['id'],
            /*
             * META-CONTENT-AD-NAME-001 — Owner 2026-12-01, NASEL Riwaq: the content cards read «تملّك بمرونة أكثر 2026-11-16» and
             * «بيتك القادم في رواق 2026-11-22», names nobody gave. Meta names a creative itself (the post's headline and a date);
             * the name the advertiser chose, and the one Ads Manager lists, is the AD's («16Nov 2026 ــ Riwaq ــ B2-12 …»). The
             * ad's name first, Meta's creative name only where the ad has none. Meta only: Snapchat's creative names are the
             * advertiser's own and stay (AdPlatformStructureSyncTest).
             */
            'name' => $str($ad['name'] ?? null) ?? $str($creative['name'] ?? null),
            'format' => $this->creativeFormat($creative['object_type'] ?? null, $spec),
            // The full-size image, then the story spec's own picture. Both are Meta's, never built here.
            'asset_url' => $str($creative['image_url'] ?? null) ?? $str($link['picture'] ?? null),
            // A video's poster is an image Meta already chose for it, at full size; the creative's
            // `thumbnail_url` is Meta's 64px listing thumb and only the fallback (META-CONTENT-MEDIA-001).
            'thumbnail_url' => $str($video['image_url'] ?? null) ?? $str($feedVideo['thumbnail_url'] ?? null) ?? $str($creative['thumbnail_url'] ?? null),
            'preview_url' => $str($ad['preview_shareable_link'] ?? null),
            /*
             * AD-MEDIA-RECOVERY-001 — Meta states when its CDN grant runs out, in `oe` (hex seconds).
             *
             * The column, the presenter's `expired` state and its sentence have all existed since the
             * table did, and no connector had ever emitted a value — so `assetExpired()` was always
             * false and a stale link reached the browser as `available`. The reader got a broken
             * rectangle instead of «انتهت صلاحية رابط المنصة — يحتاج مزامنة جديدة».
             *
             * Read from the asset first and the thumbnail second, matching the order the presenter
             * reads them in, so the recorded expiry belongs to the link a card will actually request.
             */
            'asset_expires_at' => AssetExpiry::fromUrl(
                $str($creative['image_url'] ?? null)
                ?? $str($link['picture'] ?? null)
                ?? $str($creative['thumbnail_url'] ?? null)
                ?? $str($video['image_url'] ?? null),
            )?->toIso8601String(),
            'destination_url' => $str($link['link'] ?? null)
                ?? $str($video['call_to_action']['value']['link'] ?? null)
                // CONTENT-TEXT-CTA-001 — a dynamic creative states its landing page in the asset feed's `link_urls`.
                ?? $str(((array) (((array) ($creative['asset_feed_spec']['link_urls'] ?? []))[0] ?? []))['website_url'] ?? null),
            /*
             * `null` when Meta sent no `child_attachments`, `[]` when it sent an empty list — two
             * different sentences the presenter already knows how to tell apart, and the reason an
             * empty array must survive the filter below. It does: only nulls are dropped.
             */
            'cards' => $children === []
                ? (isset($link['child_attachments']) ? [] : null)
                : array_map(
                    static fn (array $c): array => array_filter([
                        'name' => $str($c['name'] ?? null),
                        'description' => $str($c['description'] ?? null),
                        'image_url' => $str($c['picture'] ?? null) ?? $str($c['image_url'] ?? null),
                        'destination_url' => $str($c['link'] ?? null),
                    ], static fn ($v) => $v !== null),
                    $children,
                ),
            ...$this->copyFrom($creative, $spec),
            // META-CONTENT-MEDIA-001 — what the full-size reads ask for: the image's hash, the video's id.
            'raw' => ($refs = array_filter([
                'image_hash' => $str($creative['image_hash'] ?? null) ?? $str($link['image_hash'] ?? null) ?? $str($feedImage['hash'] ?? null),
                'video_id' => $str($creative['video_id'] ?? null) ?? $str($video['video_id'] ?? null) ?? $str($feedVideo['video_id'] ?? null),
                // META-VIDEO-PAGE-TOKEN-001 — the Page that owns the post; its own token is the one Meta answers a Page's film to.
                'page_id' => $str($spec['page_id'] ?? null)
                    ?? $this->pageOfStory($str($creative['effective_object_story_id'] ?? null) ?? $str($creative['object_story_id'] ?? null)),
                // Whether Meta named a full-size poster for the video — the 64px thumb does not count.
                'poster' => ($str($video['image_url'] ?? null) ?? $str($feedVideo['thumbnail_url'] ?? null)) === null ? null : true,
            ], static fn ($v) => $v !== null)) === [] ? null : ['media_refs' => $refs],
        ], static fn ($v) => $v !== null);
    }

    /**
     * CONTENT-TEXT-CTA-001 — the ad's own words and its call to action, from the fields Meta states them in.
     *
     * Production 2026-11-13: 0 of 959 Meta creatives carried a body, a headline or a call to action, although
     * `object_story_spec` was already requested — this mapping read only its media. Meta's Marketing API reference
     * names where each one lives, and they are read in that order, the most specific first:
     *
     *   * `object_story_spec.link_data` (AdCreativeLinkData): `message` (the primary text), `name` (the headline),
     *     `description`, `call_to_action.type`.
     *   * `object_story_spec.video_data` (AdCreativeVideoData): `message`, `title`, `link_description`,
     *     `call_to_action.type`.
     *   * `object_story_spec.template_data` (a catalogue template, same shape as link_data). A value holding Meta's
     *     `{{product.…}}` tokens is a template, rendered per product at delivery — never stored as if it were copy.
     *   * The AdCreative's own `body`, `title` and `call_to_action_type` — where a creative built from an existing
     *     post (`object_story_id`) states its copy, with no story spec at all.
     *   * `asset_feed_spec` (AdAssetFeedSpec, dynamic / Advantage+ creative): `bodies[].text`, `titles[].text`,
     *     `descriptions[].text`, `call_to_action_types[]`. Meta tries several and shows one; the first is kept,
     *     which is the one the advertiser listed first.
     *
     * Every value is a string Meta sent; nothing is composed. A creative with none keeps none.
     *
     * @param  array<string,mixed>  $creative
     * @param  array<string,mixed>  $spec
     * @return array{body?: string, headline?: string, description?: string, cta?: string}
     */
    private function copyFrom(array $creative, array $spec): array
    {
        $text = static function (mixed $v): ?string {
            if (! is_string($v) || trim($v) === '') {
                return null;
            }

            return preg_match('/\{\{\s*product\./i', $v) === 1 ? null : trim($v);
        };
        $first = static fn (mixed $list, string $key): ?string => $text(((array) (((array) ($list ?? []))[0] ?? []))[$key] ?? null);

        $link = (array) ($spec['link_data'] ?? []);
        $video = (array) ($spec['video_data'] ?? []);
        $template = (array) ($spec['template_data'] ?? []);
        $feed = (array) ($creative['asset_feed_spec'] ?? []);

        $cta = $text($link['call_to_action']['type'] ?? null)
            ?? $text($video['call_to_action']['type'] ?? null)
            ?? $text($template['call_to_action']['type'] ?? null)
            ?? $text($creative['call_to_action_type'] ?? null)
            ?? $text(((array) ($feed['call_to_action_types'] ?? []))[0] ?? null);

        return array_filter([
            'body' => $text($link['message'] ?? null) ?? $text($video['message'] ?? null) ?? $text($template['message'] ?? null)
                ?? $text($creative['body'] ?? null) ?? $first($feed['bodies'] ?? null, 'text'),
            'headline' => $text($link['name'] ?? null) ?? $text($video['title'] ?? null) ?? $text($template['name'] ?? null)
                ?? $text($creative['title'] ?? null) ?? $first($feed['titles'] ?? null, 'text'),
            'description' => $text($link['description'] ?? null) ?? $text($video['link_description'] ?? null)
                ?? $text($template['description'] ?? null) ?? $first($feed['descriptions'] ?? null, 'text'),
            'cta' => $cta === null ? null : strtoupper($cta),
        ], static fn ($v) => $v !== null);
    }

    /**
     * Meta's `effective_status` answers two questions at once, and only one of them is about review.
     *
     * `PAUSED`, `CAMPAIGN_PAUSED` and `ADSET_PAUSED` say who turned the ad off — nothing about whether
     * it was ever approved. Mapping them onto a review verdict would put «معتمد» or «مرفوض» on an ad
     * whose review Meta has not commented on, so anything that is not a review answer stays null.
     */
    private function reviewStatus(mixed $effective): ?string
    {
        return match (strtoupper((string) $effective)) {
            'ACTIVE' => 'approved',
            'PENDING_REVIEW', 'IN_PROCESS' => 'pending',
            'DISAPPROVED', 'WITH_ISSUES' => 'rejected',
            default => null,
        };
    }

    /**
     * CONTENT-PREVIEW-SHAPES-001 — a dynamic product ad, named by the shape Meta itself describes.
     *
     * Meta reports `object_type: SHARE` for a dynamic product ad, exactly as it does for an ordinary
     * link post, so this mapped six of the live account's twelve first-page creatives to `image`.
     * They have no image and never will: the platform composes one per product at delivery. The card
     * then went looking for a still it could not have, and the presenter's fallback handed it the
     * share link — six blank rectangles on the owner's screen.
     *
     * `object_story_spec.template_data` is the marker, and it is already fetched. A DPA carries
     * `template_data` where an ordinary link post carries `link_data`: the template IS the creative,
     * which is the whole reason there is no fixed asset. The stored names corroborate it — they read
     * `{{product.name}} 2026-08-01`, Meta's own template token, sitting unrendered in the database.
     *
     * Read from the spec rather than from the name. `{{product.name}}` is strong evidence and it is
     * still a string an advertiser could type; `template_data` is the platform describing its own
     * object, and it costs no extra field on the request.
     *
     * @param  array<string, mixed>  $spec
     */
    private function creativeFormat(mixed $objectType, array $spec = []): ?string
    {
        if (is_array($spec['template_data'] ?? null)) {
            return 'catalog';
        }

        return match (strtoupper((string) $objectType)) {
            'VIDEO' => 'video',
            'PHOTO', 'SHARE' => 'image',
            'DOMAIN' => 'carousel',
            default => null,
        };
    }

    /**
     * Meta's targeting object is enormous and mostly ids; the panel shows the few keys a human reads.
     *
     * The whole object is kept in `raw` regardless, so nothing is lost — this decides only what is
     * rendered as a chip, and a wall of numeric interest ids is not information.
     *
     * @return array<string,mixed>|null
     */
    private function readableTargeting(mixed $targeting): ?array
    {
        if (! is_array($targeting)) {
            return null;
        }

        $readable = array_filter([
            'countries' => $targeting['geo_locations']['countries'] ?? null,
            'cities' => array_map(
                static fn (array $c): string => (string) ($c['name'] ?? ''),
                array_filter((array) ($targeting['geo_locations']['cities'] ?? []), 'is_array'),
            ) ?: null,
            'age_min' => $targeting['age_min'] ?? null,
            'age_max' => $targeting['age_max'] ?? null,
            'genders' => $targeting['genders'] ?? null,
            'platforms' => $targeting['publisher_platforms'] ?? null,
        ], static fn ($v) => $v !== null && $v !== []);

        return $readable === [] ? null : $readable;
    }

    protected function fetchInsights(OAuthTokens $tokens, string $adAccountId, string $from, string $to): array
    {
        $reported = $this->readAll($tokens, "{$adAccountId}/insights", 'daily insights', [
            'level' => 'campaign',
            'time_increment' => 1, // one row per campaign per day
            /*
             * `video_play_actions`, not `video_30_sec_watched_actions`, for `video_views`.
             *
             * The thirty-second metric only exists for videos at least that long, so on the fifteen-
             * second creatives most of this market runs it is simply never returned — and the product
             * showed «video views» as unreported for ads that were watched hundreds of thousands of
             * times. `video_play_actions` is the play, which is what every other platform here means
             * by a view (Snapchat `video_views`, TikTok `video_play_actions`).
             */
            'fields' => 'campaign_id,date_start,spend,impressions,clicks,reach,actions,action_values,'
                .'video_play_actions,video_p100_watched_actions',
            'time_range' => json_encode(['since' => $from, 'until' => $to], JSON_THROW_ON_ERROR),
            /*
             * JSON, like the `time_range` above it. Graph reads `list<enum>` parameters as JSON, and
             * a PHP array would be serialised into `action_attribution_windows[0]=…`, which Graph
             * does not parse — it would be ignored, and an ignored parameter looks exactly like one
             * that was never sent.
             */
            'action_attribution_windows' => json_encode(self::ATTRIBUTION_WINDOWS, JSON_THROW_ON_ERROR),
            'limit' => 500,
        ]);

        $this->countRawInsightRows(count($reported));

        $rows = [];

        foreach ($reported as $row) {
            $mapped = $this->mapInsightRow($row, 'campaign_id', 'campaign_id', $from);

            if ($mapped !== null) {
                $rows[] = $mapped;
            }
        }

        return $rows;
    }

    /**
     * ADSET-METRICS-TRUTH-001 — one mapping, whichever level the row came from.
     *
     * Meta answers `level=campaign`, `level=adset` and `level=ad` with the SAME fields; only the id
     * on the row changes. Writing the mapping again per level is how one of them ends up with a
     * different idea of what a conversion is — so there is one, and the caller says which key names
     * the entity and what to call it in the canonical row.
     *
     * @param  array<string,mixed>  $row
     * @return array<string,mixed>|null null when the row names no entity
     */
    private function mapInsightRow(array $row, string $idField, string $idKey, string $from): ?array
    {
        $id = (string) ($row[$idField] ?? '');

        if ($id === '') {
            return null;
        }

        $actions = $row['actions'] ?? null;
        $purchases = $this->pick($actions, self::ACTIONS['purchases']);
        $messaging = $this->pick($actions, self::ACTIONS['messaging']);

        $mapped = [
            $idKey => $id,
            'date' => (string) ($row['date_start'] ?? $from),
            // What these figures MEAN, carried beside them. Read by `InsightRowNormaliser` in the
            // same way as a row's currency, and stored on every metric this row becomes.
            'attribution_window' => implode(',', self::ATTRIBUTION_WINDOWS),
            'spend' => isset($row['spend']) ? (float) $row['spend'] : null,
            'impressions' => isset($row['impressions']) ? (float) $row['impressions'] : null,
            'clicks' => isset($row['clicks']) ? (float) $row['clicks'] : null,
            'reach' => isset($row['reach']) ? (float) $row['reach'] : null,
            'revenue' => $this->pick($row['action_values'] ?? null, self::ACTIONS['purchases']),
            'video_views' => $this->total($row['video_play_actions'] ?? null),
            'video_completions' => $this->total($row['video_p100_watched_actions'] ?? null),
            /*
             * METRIC-COVERAGE-001 — the watch quartiles at the ad set and ad grains, where `entity_daily_metrics` has the
             * columns. Only the entity request asks for the p25–p75 fields, so the campaign and creative rows never carry
             * them (absent, not zero) and the campaign store ignores keys it does not read.
             */
            'video_p25' => $this->total($row['video_p25_watched_actions'] ?? null),
            'video_p50' => $this->total($row['video_p50_watched_actions'] ?? null),
            'video_p75' => $this->total($row['video_p75_watched_actions'] ?? null),
            'video_p100' => $this->total($row['video_p100_watched_actions'] ?? null),
            /*
             * Meta publishes no generic «conversions» figure — it publishes actions, and which of
             * them is the result depends on the objective. This connector's definition of a
             * conversion has always been a purchase, so the two are the same number HERE and are
             * stated as such rather than one being quietly derived from the other. On a platform
             * where they differ (TikTok's `conversion` against `complete_payment`) they are
             * mapped apart, which is why the funnel now reads `purchases` for its Purchase stage.
             */
            'purchases' => $purchases,
            /*
             * LEAD-DESTINATION-001 — a row with no purchase and a messaging result is a messaging
             * buy: its RESULT is the conversation, which is what Ads Manager calls «results» for it.
             * The same number is also published as `leads`, so the purchase figures stay purchases
             * and nothing downstream has to guess which kind of result `conversions` holds.
             */
            'conversions' => $purchases ?? $messaging,
            'leads' => $messaging,
        ];

        foreach (['add_to_cart', 'checkout', 'landing_page_views', 'engagements', 'form_leads'] as $canonical) {
            $mapped[$canonical] = $this->pick($actions, self::ACTIONS[$canonical]);
        }

        // ABSENT, not zero — every null drops out here and no surface can print it as a measured 0.
        return array_filter($mapped, static fn ($v) => $v !== null);
    }

    /** The first refusal of the last grain sweep, kept so the run log can say WHY the table is empty. */
    private ?string $entityFailure = null;

    public function lastEntityFailure(): ?string
    {
        return $this->entityFailure;
    }

    /**
     * ADSET-METRICS-TRUTH-001 — the two rungs between a campaign and an ad, from Meta.
     *
     * ## What was wrong
     *
     * Nothing here was broken; nothing here EXISTED. `AccountMetricsSyncer` asked for these grains
     * behind `if ($connector instanceof SnapchatConnector)`, so a Meta account showed «—» for
     * ad-set spend, CPC, CPM and CPA — and Meta reports all four perfectly well. The product was
     * printing our own silence as the platform's.
     *
     * ## One call, not a sweep
     *
     * Graph takes `level` on the ACCOUNT insights endpoint, so an ad-set grain is one request for
     * the whole account rather than one per campaign. The parent list the interface passes is for
     * providers whose API has no such breakdown, and is ignored here — asking Meta per campaign
     * would be eighty-nine requests for something one answers.
     *
     * The fields are the campaign grain's, plus the id of the level being asked for. Same window,
     * same attribution windows, same mapping: a figure that disagrees with the campaign total
     * because its two levels were mapped differently is worse than no figure at all, which is why
     * `mapInsightRow()` is shared rather than repeated.
     *
     * @param  list<string>  $campaignExternalIds  unused: Meta answers for the whole account at once
     */
    public function entityInsights(
        string $adAccountId,
        string $grain,
        array $campaignExternalIds,
        string $from,
        string $to,
    ): SyncResult {
        $this->entityFailure = null;

        $idField = $grain === ReportsEntityGrains::AD_SET ? 'adset_id' : 'ad_id';

        try {
            $reported = $this->readAll($this->tokens(), "{$adAccountId}/insights", "{$grain} insights", [
                'level' => $grain === ReportsEntityGrains::AD_SET ? 'adset' : 'ad',
                'time_increment' => 1,
                'fields' => "{$idField},campaign_id,date_start,spend,impressions,clicks,reach,actions,"
                    .'action_values,video_play_actions,video_p25_watched_actions,video_p50_watched_actions,'
                    .'video_p75_watched_actions,video_p100_watched_actions',
                'time_range' => json_encode(['since' => $from, 'until' => $to], JSON_THROW_ON_ERROR),
                'action_attribution_windows' => json_encode(self::ATTRIBUTION_WINDOWS, JSON_THROW_ON_ERROR),
                'limit' => 500,
            ]);
        } catch (\Throwable $e) {
            /*
             * Contained, and recorded. A grain that fails must not cost the campaign figures already
             * ingested — but a swallowed refusal is what makes an empty table unexplainable, because
             * «not swept yet» and «refused every call» look identical from a row count.
             */
            $this->entityFailure = $e->getMessage();

            return SyncResult::failed($e->getMessage());
        }

        $rows = [];

        foreach ($reported as $row) {
            /*
             * `entity_id` is what the upsert reads, and it resolves the provider's id against what
             * the structure sweep already discovered. A row naming an ad set we have never seen is
             * skipped there rather than invented here: structure owns identity, this owns numbers.
             */
            $mapped = $this->mapInsightRow($row, $idField, 'entity_id', $from);

            if ($mapped !== null) {
                $rows[] = $mapped;
            }
        }

        return SyncResult::of($rows);
    }

    /**
     * AUDIENCE-001 — paid delivery by REGION, per ad set and day: one Graph call per account.
     *
     * Documented at https://developers.facebook.com/docs/marketing-api/insights/breakdowns — `region` is
     * «the regions where people reached are located», derived by Meta from signals such as a person's
     * current city and hometown. It is therefore NOT the location targeted and NOT proof of where a
     * single impression was served; the label is stored verbatim and never re-mapped to a city.
     *
     * Only delivery fields are asked (impressions, reach, clicks, spend): off-Meta action metrics are
     * not returned with `region` (Type 1 breakdown), so no conversion is ever attributed to a region.
     * `reach` here is the daily unique count and is never added across days by any reader.
     */
    public function audienceDimensions(): array
    {
        return ['region'];
    }

    public function audienceMinimumImpressions(): int
    {
        return 1;
    }

    public function audienceSourceField(string $dimension): string
    {
        return 'meta:insights.level=adset.breakdowns='.$dimension;
    }

    public function audienceBreakdown(string $adAccountId, string $dimension, string $from, string $to, array $delivering = []): SyncResult
    {
        if (! in_array($dimension, $this->audienceDimensions(), true)) {
            return SyncResult::failed("Meta audience dimension «{$dimension}» is not asked for by this product.");
        }

        try {
            $reported = $this->readAll($this->tokens(), "{$adAccountId}/insights", "{$dimension} breakdown", [
                'level' => 'adset',
                'time_increment' => 1,
                'breakdowns' => $dimension,
                'fields' => 'adset_id,campaign_id,date_start,impressions,reach,clicks,spend,account_currency',
                'time_range' => json_encode(['since' => $from, 'until' => $to], JSON_THROW_ON_ERROR),
                'limit' => 500,
            ]);
        } catch (\Throwable $e) {
            return SyncResult::failed($e->getMessage());
        }

        return SyncResult::of(self::mapAudienceRows($reported, $dimension));
    }

    /**
     * @param  list<array<string,mixed>>  $reported
     * @return list<array<string,mixed>>
     */
    public static function mapAudienceRows(array $reported, string $dimension): array
    {
        $rows = [];
        foreach ($reported as $r) {
            $value = trim((string) ($r[$dimension] ?? ''));
            $entity = (string) ($r['adset_id'] ?? '');
            $date = substr((string) ($r['date_start'] ?? ''), 0, 10);
            if ($value === '' || $entity === '' || $date === '') {
                continue;
            }
            $row = ['entity_id' => $entity, 'campaign_id' => isset($r['campaign_id']) ? (string) $r['campaign_id'] : null, 'date' => $date, 'value' => $value];
            foreach (['impressions', 'reach', 'clicks', 'spend'] as $m) {
                if (isset($r[$m]) && is_numeric($r[$m])) {
                    $row[$m] = (float) $r[$m];
                }
            }
            if (isset($r['account_currency']) && is_string($r['account_currency']) && strlen($r['account_currency']) === 3) {
                $row['currency'] = strtoupper($r['account_currency']);
            }
            $rows[] = $row;
        }

        return $rows;
    }

    /**
     * META-CREATIVE-INSIGHTS-001 — daily figures per CREATIVE, so the content library has numbers.
     *
     * Meta already reported the ad grain (`entityInsights`), and the content library reads
     * `creative_daily_metrics`, which only a connector declaring `ReportsCreativeInsights` ever
     * fed. Meta did not, so every Meta creative read «no figures» while its ads had spent: the
     * numbers existed upstream and in `entity_daily_metrics`, and nothing carried them one table
     * across. HENKA's «best content» was empty for exactly that reason.
     *
     * Two reads — which creative each ad runs, and the ad-level insights — joined here. Several ads
     * can share one creative, so figures are SUMMED per creative and day; `reach` is not, because a
     * person reached by two ads is one person and adding them would overstate it.
     */
    public function syncCreativeInsights(string $adAccountId, string $from, string $to): SyncResult
    {
        try {
            $creativeOfAd = [];

            foreach ($this->readAll($this->tokens(), "{$adAccountId}/ads", 'ad creatives', [
                'fields' => 'id,creative{id}',
                'limit' => 500,
            ]) as $ad) {
                $creative = (string) (((array) ($ad['creative'] ?? []))['id'] ?? '');

                if ($creative !== '' && isset($ad['id'])) {
                    $creativeOfAd[(string) $ad['id']] = $creative;
                }
            }

            $reported = $this->readAll($this->tokens(), "{$adAccountId}/insights", 'creative insights', [
                'level' => 'ad',
                'time_increment' => 1,
                'fields' => 'ad_id,campaign_id,date_start,spend,impressions,clicks,actions,'
                    .'action_values,video_play_actions,video_p100_watched_actions',
                'time_range' => json_encode(['since' => $from, 'until' => $to], JSON_THROW_ON_ERROR),
                'action_attribution_windows' => json_encode(self::ATTRIBUTION_WINDOWS, JSON_THROW_ON_ERROR),
                'limit' => 500,
            ]);
        } catch (\Throwable $e) {
            return SyncResult::failed($e->getMessage());
        }

        $summed = [];
        $additive = ['spend', 'impressions', 'clicks', 'conversions', 'leads', 'revenue', 'video_views', 'video_completions', 'purchases', 'add_to_cart', 'checkout', 'landing_page_views', 'engagements', 'form_leads'];

        foreach ($reported as $row) {
            $creative = $creativeOfAd[(string) ($row['ad_id'] ?? '')] ?? null;
            $mapped = $creative === null ? null : $this->mapInsightRow($row, 'ad_id', 'campaign_id', $from);

            if ($creative === null || $mapped === null) {
                continue;
            }

            $key = $creative.'|'.$mapped['date'];
            $summed[$key] ??= [
                'campaign_id' => $creative,
                'date' => $mapped['date'],
                'attribution_window' => $mapped['attribution_window'],
            ];

            foreach ($additive as $measure) {
                if (isset($mapped[$measure])) {
                    $summed[$key][$measure] = ($summed[$key][$measure] ?? 0.0) + (float) $mapped[$measure];
                }
            }
        }

        return SyncResult::of(array_values($summed));
    }

    /**
     * The value of the FIRST action type present, out of a priority list. Never their sum.
     *
     * Meta reports the same sale under several action types at once — the pixel's own view, the
     * consolidated standard event, the cross-surface rollup — so adding them counts one purchase up
     * to three times. Only within a single type are values added, because Meta can repeat a type
     * across breakdown rows and those ARE different occurrences.
     *
     * Null when none of the types is present, and that is the honest answer rather than 0.0: Meta
     * omits an action type entirely when its count is zero, so «no purchase action» is
     * indistinguishable from «no pixel on this campaign». Storing a zero would state the first when
     * it might be the second, on the stage a client reads as their sales.
     *
     * @param  list<string>  $types
     */
    private function pick(mixed $actions, array $types): ?float
    {
        if (! is_array($actions)) {
            return null;
        }

        $byType = [];

        foreach ($actions as $action) {
            if (! is_array($action)) {
                continue;
            }

            $type = (string) ($action['action_type'] ?? '');

            if ($type === '') {
                continue;
            }

            $byType[$type] = ($byType[$type] ?? 0.0) + (float) ($action['value'] ?? 0);
        }

        foreach ($types as $type) {
            if (array_key_exists($type, $byType)) {
                return $byType[$type];
            }
        }

        return null;
    }

    /**
     * The whole of a single-purpose action array (`video_play_actions` and friends).
     *
     * These edges carry one action type broken down into rows, so summing them is right — unlike
     * {@see self::pick()}, where the types are competing views of the same event.
     */
    private function total(mixed $actions): ?float
    {
        if (! is_array($actions) || $actions === []) {
            return null;
        }

        $total = 0.0;

        foreach ($actions as $action) {
            if (is_array($action)) {
                $total += (float) ($action['value'] ?? 0);
            }
        }

        return $total;
    }

    /*
     * REACH-PERIOD-001 — Meta deduplicates `reach` over the requested `time_range` when the insights are
     * NOT split by day (`time_increment=all_days`), at every `level`. Asked at account and campaign: the
     * two grains a report card describes. No breakdowns are sent, because a breakdown query starting more
     * than 13 months back omits reach entirely.
     */
    public function periodReachGrains(): array
    {
        return [ReportsPeriodReach::ACCOUNT, ReportsPeriodReach::CAMPAIGN];
    }

    public function periodReachWindowSupported(string $from, string $to): bool
    {
        return true;
    }

    public function periodReach(string $adAccountId, string $grain, string $from, string $to): array
    {
        $account = $grain === ReportsPeriodReach::ACCOUNT;

        $reported = $this->readAll($this->tokens(), "{$adAccountId}/insights", 'period reach', [
            'level' => $account ? 'account' : 'campaign',
            'time_increment' => 'all_days',
            'fields' => ($account ? 'account_id' : 'campaign_id').',reach,frequency,impressions',
            'time_range' => json_encode(['since' => $from, 'until' => $to], JSON_THROW_ON_ERROR),
            'limit' => 500,
        ]);

        $rows = [];

        foreach ($reported as $row) {
            $id = $account ? $adAccountId : (string) ($row['campaign_id'] ?? '');

            if ($id === '') {
                continue;
            }

            $rows[] = [
                'external_id' => $id,
                'reach' => is_numeric($row['reach'] ?? null) ? (float) $row['reach'] : null,
                'impressions' => is_numeric($row['impressions'] ?? null) ? (float) $row['impressions'] : null,
                'frequency' => is_numeric($row['frequency'] ?? null) ? (float) $row['frequency'] : null,
            ];
        }

        return $rows;
    }
}
