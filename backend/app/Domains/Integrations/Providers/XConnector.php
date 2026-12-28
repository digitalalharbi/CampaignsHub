<?php

declare(strict_types=1);

namespace App\Domains\Integrations\Providers;

use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\Reporting\ReportingWindow;
use App\Domains\Integrations\Support\PlatformCreatedAt;
use App\Domains\Integrations\ValueObjects\SyncResult;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * X (Twitter) Ads API (`ads-api.x.com/12`).
 *
 * Its stats endpoint is the strictest of the six: it will not report on an account, only on named
 * entities, at most 20 at a time, and it returns metrics as ARRAYS indexed by day rather than one row
 * per day. So campaigns are fetched first, then their ids are chunked, and each chunk's day-indexed
 * arrays are unrolled back into ordinary daily rows.
 *
 * Money is in micros of the account currency, as with Snapchat and Google.
 *
 * Awaiting credentials — and X Ads access is a separate approval tier that a normal developer account
 * does not carry.
 */
final class XConnector extends ApiAdvertisingConnector implements ReportsCreativeInsights
{
    private const MICRO = 1_000_000;

    /** The documented ceiling for `entity_ids` on a single stats call. */
    private const ENTITIES_PER_CALL = 20;

    /**
     * X answers synchronous DAY stats for at most 604,800 seconds (seven days) per request; longer windows are asked in pieces.
     *
     * Pieces are SIX local days, not seven: a seven-day piece that crosses a daylight-saving change in the account's timezone is
     * 604,800 + 3,600 seconds long, and X refuses it («requested 608400 seconds») — which failed a 52-day manual sync outright.
     */
    private const MAX_DAYS_PER_REQUEST = 6;

    /** A runaway-cursor guard: 50 pages of 200 is 10,000 entities of one kind in one ad account. */
    private const MAX_PAGES = 50;

    /** `GET accounts/:account_id/tweet_previews` takes up to 200 ids; its bodies are large, so fewer are asked at a time. */
    private const PREVIEWS_PER_CALL = 50;

    /** A preview's unpacked payload is a few kilobytes; anything near this is not one. */
    private const MAX_PREVIEW_BYTES = 2_000_000;

    /** X-PREVIEW-PICTURE-001 — X refused the public embed read in this pass, so the remaining posts are not asked for one by one. */
    private bool $embedRefused = false;

    protected function platform(): string
    {
        return 'x';
    }

    protected function fetchAdAccounts(OAuthTokens $tokens): array
    {
        $body = $this->read($this->api($tokens)->get($this->url('accounts')), 'ad accounts');

        $accounts = [];

        foreach ((array) ($body['data'] ?? []) as $a) {
            if (($a['id'] ?? null) === null) {
                continue;
            }

            $accounts[] = [
                'external_id' => (string) $a['id'],
                'name' => (string) ($a['name'] ?? $a['id']),
                'currency' => $this->fundingCurrency($tokens, (string) $a['id']),
                'timezone' => isset($a['timezone']) ? (string) $a['timezone'] : null,
                'status' => ($a['deleted'] ?? false) === true ? 'inactive' : 'active',
                'parent_external_id' => null,
                'raw' => (array) $a,
            ];
        }

        return $accounts;
    }

    /**
     * X-ACCOUNT-CURRENCY-001 — the account object states no currency, but every funding instrument does (ISO 4217).
     *
     * An account whose live funding instruments all state ONE currency is recorded in it; none, a mixture or a refused read leaves
     * NULL — the currency is never guessed, and money without one stays withheld (MONEY-CURRENCY-NEVER-ASSUMED-001).
     */
    private function fundingCurrency(OAuthTokens $tokens, string $adAccountId): ?string
    {
        try {
            $instruments = $this->allPages($tokens, "accounts/{$adAccountId}/funding_instruments", [], 'funding instruments');
        } catch (\Throwable) {
            return null;
        }

        $currencies = [];
        foreach ($instruments as $i) {
            if (($i['deleted'] ?? false) === true || ($i['cancelled'] ?? false) === true) {
                continue;
            }
            if (is_string($i['currency'] ?? null) && preg_match('/^[A-Za-z]{3}$/', $i['currency']) === 1) {
                $currencies[strtoupper($i['currency'])] = true;
            }
        }

        return count($currencies) === 1 ? (string) array_key_first($currencies) : null;
    }

    protected function fetchCampaigns(OAuthTokens $tokens, string $adAccountId): array
    {
        $campaigns = [];

        foreach ($this->allPages($tokens, "accounts/{$adAccountId}/campaigns", [], 'campaigns') as $c) {
            if (($c['id'] ?? null) === null) {
                continue;
            }

            $campaigns[] = [
                'external_id' => (string) $c['id'],
                'name' => (string) ($c['name'] ?? $c['id']),
                'status' => strtolower((string) ($c['entity_status'] ?? 'unknown')),
                'objective' => isset($c['objective']) ? (string) $c['objective'] : null,
                'daily_budget' => isset($c['daily_budget_amount_local_micro'])
                    ? (float) $c['daily_budget_amount_local_micro'] / self::MICRO
                    : null,
                'lifetime_budget' => isset($c['total_budget_amount_local_micro'])
                    ? (float) $c['total_budget_amount_local_micro'] / self::MICRO
                    : null,
                'currency' => isset($c['currency']) ? (string) $c['currency'] : null,
                'platform_created_at' => PlatformCreatedAt::from($c['created_at'] ?? null), // CONS-I-AGE
                'raw' => (array) $c,
            ];
        }

        return $campaigns;
    }

    protected function fetchAdSets(OAuthTokens $tokens, string $adAccountId): array
    {
        $items = [];

        foreach ($this->allPages($tokens, "accounts/{$adAccountId}/line_items", [], 'line items') as $l) {
            if (($l['id'] ?? null) === null || ($l['campaign_id'] ?? null) === null) {
                continue;
            }

            $items[] = [
                'external_id' => (string) $l['id'],
                'campaign_external_id' => (string) $l['campaign_id'],
                'name' => (string) ($l['name'] ?? $l['id']),
                'status' => strtolower((string) ($l['entity_status'] ?? 'unknown')),
                'optimization_goal' => isset($l['goal']) ? strtolower((string) $l['goal']) : null,
                /*
                 * OBJECTIVE-GAPS-001 — X's objective lives HERE, not on the campaign.
                 *
                 * docs.x.com/x-ads-api/campaign-management («Objective Based Campaigns»): «The parameter
                 * used on the line item write endpoints and returned on the read endpoints, is
                 * `objective`» — APP_ENGAGEMENTS, APP_INSTALLS, FOLLOWERS, ENGAGEMENTS, REACH,
                 * VIDEO_VIEWS, PREROLL_VIEWS, WEBSITE_CLICKS — and «Line items with different objectives
                 * are not allowed under the same campaign». The campaign object carries none, which is
                 * why 66 Production campaigns sat unclassified. `ImportExternalStructure` lifts the
                 * agreed value onto the campaign; the `x` table in `PlatformObjectiveMap` translates it.
                 */
                'campaign_objective' => isset($l['objective']) && trim((string) $l['objective']) !== ''
                    ? strtoupper(trim((string) $l['objective']))
                    : null,
                'bid_strategy' => isset($l['bid_strategy']) ? strtolower((string) $l['bid_strategy']) : null,
                // X budgets the campaign; a line item carries a bid and a total, not a daily budget.
                'daily_budget' => null,
                'lifetime_budget' => isset($l['total_budget_amount_local_micro'])
                    ? (float) $l['total_budget_amount_local_micro'] / self::MICRO
                    : null,
                'currency' => isset($l['currency']) ? (string) $l['currency'] : null,
                'targeting' => array_filter([
                    'product_type' => isset($l['product_type']) ? strtolower((string) $l['product_type']) : null,
                    'placements' => $l['placements'] ?? null,
                ], static fn ($v) => $v !== null && $v !== []) ?: null,
                'starts_at' => isset($l['start_time']) ? (string) $l['start_time'] : null,
                'ends_at' => isset($l['end_time']) ? (string) $l['end_time'] : null,
                'raw' => (array) $l,
            ];
        }

        return $items;
    }

    /**
     * X's ads are promoted tweets, and a promoted tweet names only its line item.
     *
     * The campaign is therefore resolved from the line items — one extra call, rather than leaving
     * every ad unattached to a campaign and letting the importer guess.
     */
    protected function fetchAds(OAuthTokens $tokens, string $adAccountId): array
    {
        $campaignOfLineItem = [];

        foreach ($this->fetchAdSets($tokens, $adAccountId) as $lineItem) {
            $campaignOfLineItem[$lineItem['external_id']] = $lineItem['campaign_external_id'];
        }

        $promoted = $this->allPages($tokens, "accounts/{$adAccountId}/promoted_tweets", [], 'promoted tweets');

        $ads = [];
        $tweets = $this->tweetsById($tokens, $adAccountId, array_values(array_filter(array_map(
            static fn ($p): ?string => is_array($p) && isset($p['tweet_id']) ? (string) $p['tweet_id'] : null,
            $promoted,
        ))));

        foreach ($promoted as $p) {
            if (($p['id'] ?? null) === null) {
                continue;
            }

            $lineItemId = isset($p['line_item_id']) ? (string) $p['line_item_id'] : null;
            $tweetId = isset($p['tweet_id']) ? (string) $p['tweet_id'] : null;

            $ads[] = array_filter([
                'external_id' => (string) $p['id'],
                'ad_set_external_id' => $lineItemId,
                'campaign_external_id' => $lineItemId === null ? null : ($campaignOfLineItem[$lineItemId] ?? null),
                // A promoted tweet has no name of its own; the tweet it promotes is its identity.
                'name' => $tweetId !== null ? "Tweet {$tweetId}" : (string) $p['id'],
                'status' => strtolower((string) ($p['entity_status'] ?? 'unknown')),
                'review_status' => match (strtoupper((string) ($p['approval_status'] ?? ''))) {
                    'ACCEPTED' => 'approved',
                    'UNDER_APPEAL', 'PENDING' => 'pending',
                    'REJECTED' => 'rejected',
                    default => null,
                },
                'destination_url' => null,
                'creative' => $tweetId === null ? null : ($tweets[$tweetId] ?? [
                    'external_id' => $tweetId,
                    'name' => "Tweet {$tweetId}",
                    'format' => 'text',
                ]),
                'raw' => (array) $p,
            ], static fn ($v) => $v !== null);
        }

        return $ads;
    }

    /**
     * CREATIVE-SYNC-MEDIA-001 / X-TWEET-CONTENT-001 — the promoted tweets' own words and picture, through the Ads API itself.
     *
     * `GET /12/accounts/:account_id/tweets` (docs.x.com/x-ads-api/creatives/reference, «Tweets») answers on the host and with the
     * OAuth 1.0a signing this connector already uses — no second credential and no new scope. Three of its documented defaults
     * hid exactly the tweets an advertiser promotes most, and on Production 49 promoted tweets came back with no row at all
     * (stored as `format=text` with nothing else):
     *
     *  - `timeline_type` defaults to `NULLCAST` — «Whether to return nullcasted (a.k.a. "Promoted-only") Tweets, organic Tweets,
     *    or both». An ORGANIC post the advertiser promotes was never returned. Asked with `ALL`.
     *  - `include_mentions_and_replies` defaults to `false` — «Whether to filter out mentions and replies». A promoted reply was
     *    filtered out. Asked with `true`.
     *  - `user_id` «Defaults to the FULL promotable user on the account». A tweet of another promotable user
     *    (`GET accounts/:account_id/promotable_users`) is asked for again under that user's id.
     *
     * A tweet whose picture is in its CARD (website and app cards: `card_uri`, no `entities.media`) takes it from
     * `GET accounts/:account_id/cards/all?card_uris=…` (`video_poster_url`, `wide_app_image`, or a `MEDIA` / `SWIPEABLE_MEDIA`
     * component's `media_key` resolved through `GET accounts/:account_id/media_library/:media_key` — `poster_media_url`, else the
     * image's `media_url`). A retweet promoted for another account (`retweeted_status`) is read from the original.
     *
     * A tweet X still does not return keeps its id and states why (`raw.media_reason = x_tweet_not_returned`); nothing is invented.
     *
     * @param  list<string>  $tweetIds
     * @return array<string, array<string, mixed>> keyed by tweet id
     */
    private function tweetsById(OAuthTokens $tokens, string $adAccountId, array $tweetIds): array
    {
        $wanted = array_values(array_unique($tweetIds));
        $found = $this->tweetsFor($tokens, $adAccountId, $wanted, null);

        $missing = array_values(array_diff($wanted, array_keys($found)));
        if ($missing !== []) {
            foreach ($this->promotableUserIds($tokens, $adAccountId) as $userId) {
                $found += $this->tweetsFor($tokens, $adAccountId, $missing, $userId);
                $missing = array_values(array_diff($missing, array_keys($found)));
                if ($missing === []) {
                    break;
                }
            }
        }

        $cards = $this->cardFaces($tokens, $adAccountId, array_values(array_unique(array_filter(array_map(
            static fn (array $t): ?string => $t['_still'] === null && is_string($t['_card_uri']) ? $t['_card_uri'] : null,
            $found,
        )))));

        $faceless = [];
        foreach ($found as $id => $t) {
            if ($t['_still'] === null && is_string($t['_card_uri']) && ($cards[$t['_card_uri']]['still'] ?? null) === null) {
                $faceless[] = (string) $id;
            }
        }
        $previews = $this->previewPictures($tokens, $adAccountId, $faceless);

        $out = [];
        foreach ($found as $id => $t) {
            $id = (string) $id; // a numeric tweet id becomes an int array key in PHP
            $card = is_string($t['_card_uri']) ? ($cards[$t['_card_uri']] ?? null) : null;
            $still = $t['_still'] ?? $card['still'] ?? null;
            $isFilm = $t['_still'] !== null ? $t['_film'] : (bool) ($card['film'] ?? false);
            $text = $t['_text'];

            // X-CARD-IMAGE-FALLBACK-001 — the Ads API answers `cards/all` empty for the composer's cards (Production
            // 2026-11-21, Ettifaq: 9 card_uris, data: [] even with include_legacy_cards). Owner decision: take the
            // picture from X's public embed read, and keep the text card when that read gives nothing.
            $source = null;
            // X-PREVIEW-PICTURE-001 — the Ads API's own preview of the post comes before the public read.
            if ($still === null && isset($previews[$id])) {
                [$still, $isFilm] = $previews[$id];
                $source = 'x_ads_preview';
            }
            if ($still === null && is_string($t['_card_uri']) && (bool) config('ad_platforms.platforms.x.embed_fallback', true)) {
                $embed = $this->embedPicture($id);
                if ($embed !== null) {
                    [$still, $isFilm] = $embed;
                    $source = 'x_embed';
                }
            }

            $out[$id] = array_filter([
                'external_id' => $id,
                'name' => "Tweet {$id}",
                'headline' => $card['title'] ?? null,
                'body' => $text,
                // A photo is an image; a film is named a film but only its poster frame is stored.
                'format' => $still === null ? ($text === null ? 'text' : 'text_card') : ($isFilm ? 'video' : 'image'),
                'thumbnail_url' => $still,
                'asset_url' => $isFilm ? null : $still,
                'preview_url' => null,
                'destination_url' => $card['destination'] ?? null,
                'raw' => array_filter([
                    'card_uri' => $t['_card_uri'],
                    'card_type' => $card['type'] ?? null,
                    'media_type' => $t['_media_type'] ?? ($card === null && $source === null ? null : ($isFilm ? 'video' : ($still === null ? null : 'photo'))),
                    'media_source' => $source,
                ], static fn ($v) => $v !== null),
            ], static fn ($v) => $v !== null && $v !== []);
        }

        foreach (array_diff($wanted, array_map('strval', array_keys($out))) as $id) {
            $out[(string) $id] = [
                'external_id' => (string) $id,
                'name' => "Tweet {$id}",
                'format' => 'text',
                'raw' => ['media_reason' => 'x_tweet_not_returned'],
            ];
        }

        return $out;
    }

    /**
     * One user's tweets for these ids, parsed. `null` user = the account's FULL promotable user (the endpoint's default).
     *
     * @param  list<string>  $tweetIds
     * @return array<string, array{_text: ?string, _still: ?string, _film: bool, _media_type: ?string, _card_uri: ?string}>
     */
    private function tweetsFor(OAuthTokens $tokens, string $adAccountId, array $tweetIds, ?string $userId): array
    {
        $out = [];

        foreach (array_chunk($tweetIds, self::ENTITIES_PER_CALL) as $chunk) {
            try {
                $rows = $this->allPages($tokens, "accounts/{$adAccountId}/tweets", array_filter([
                    'tweet_ids' => implode(',', $chunk),
                    'tweet_type' => 'PUBLISHED',
                    'timeline_type' => 'ALL',
                    'include_mentions_and_replies' => 'true',
                    'trim_user' => 'true',
                    'user_id' => $userId,
                ], static fn ($v) => $v !== null), 'tweets');
            } catch (\Throwable) {
                continue;
            }

            foreach ($rows as $t) {
                $id = is_array($t) ? (string) ($t['id_str'] ?? $t['tweet_id'] ?? $t['id'] ?? '') : '';
                if ($id === '') {
                    continue;
                }

                // A promoted retweet carries the post it promotes; its words and media are the original's.
                $source = is_array($t['retweeted_status'] ?? null) ? $t['retweeted_status'] : $t;
                $text = $this->plainText($source['full_text'] ?? null) ?? $this->plainText($source['text'] ?? null) ?? $this->plainText($t['full_text'] ?? null);
                // X-MEDIA-FIELDS-002 — X documents a tweet's single image at `entities.media[0].media_url`
                // (docs.x.com «Identifying media»), and an extended tweet carries its media under `extended_tweet`.
                // Reading only `media_url_https` left every such promoted tweet with no picture at all.
                $media = (array) (($source['extended_entities']['media'] ?? null)
                    ?: ($source['extended_tweet']['extended_entities']['media'] ?? null)
                    ?: ($source['entities']['media'] ?? null)
                    ?: ($source['extended_tweet']['entities']['media'] ?? []));
                $first = is_array($media[0] ?? null) ? $media[0] : [];
                $still = self::twimgHttps($first['media_url_https'] ?? null) ?? self::twimgHttps($first['media_url'] ?? null);
                $cardUri = $source['card_uri'] ?? $t['card_uri'] ?? null;

                $out[$id] = [
                    '_text' => $text,
                    '_still' => $still,
                    '_film' => in_array($first['type'] ?? null, ['video', 'animated_gif'], true),
                    '_media_type' => is_string($first['type'] ?? null) ? $first['type'] : null,
                    '_card_uri' => is_string($cardUri) && $cardUri !== '' ? $cardUri : null,
                ];
            }
        }

        return $out;
    }

    /**
     * X-TWEET-CONTENT-001 — every page of a list endpoint, not only the first.
     *
     * docs.x.com/x-ads-api/fundamentals/pagination: «If a response has more than `count` entities, these endpoints will now
     * return the first `count` entities and a `next_cursor` key»; the next page is asked with `cursor=<next_cursor>`, and
     * `next_cursor` is `null` on the last page. `count` defaults to 200 (max 1,000). `GET accounts/:account_id/campaigns`,
     * `line_items`, `promoted_tweets`, `promotable_users` and `tweets` each document `count` and `cursor`. Reading one page
     * silently dropped every promoted tweet after the 200th — no row, no stats, no picture.
     *
     * @param  array<string, string>  $query
     * @return list<array<string, mixed>>
     */
    private function allPages(OAuthTokens $tokens, string $path, array $query, string $what): array
    {
        $rows = [];
        $cursor = null;
        $seen = [];

        for ($page = 0; $page < self::MAX_PAGES; $page++) {
            $body = $this->read(
                $this->api($tokens)->get($this->url($path), array_filter(['count' => 200] + $query + ['cursor' => $cursor], static fn ($v) => $v !== null)),
                $what,
            );

            foreach ((array) ($body['data'] ?? []) as $row) {
                if (is_array($row)) {
                    $rows[] = $row;
                }
            }

            $next = $body['next_cursor'] ?? null;
            if (! is_string($next) || $next === '' || isset($seen[$next])) {
                break;
            }
            $seen[$next] = true;
            $cursor = $next;
        }

        return $rows;
    }

    /**
     * The account's promotable users other than the FULL one (whose tweets the default read already asked for).
     *
     * @return list<string>
     */
    private function promotableUserIds(OAuthTokens $tokens, string $adAccountId): array
    {
        try {
            $users = $this->allPages($tokens, "accounts/{$adAccountId}/promotable_users", [], 'promotable users');
        } catch (\Throwable) {
            return [];
        }

        $ids = [];
        foreach ($users as $u) {
            if (is_array($u) && isset($u['user_id']) && strtoupper((string) ($u['promotable_user_type'] ?? '')) !== 'FULL' && ! ($u['deleted'] ?? false)) {
                $ids[] = (string) $u['user_id'];
            }
        }

        return array_values(array_unique($ids));
    }

    /**
     * The picture, title and destination of these cards, keyed by `card_uri`.
     *
     * @param  list<string>  $cardUris
     * @return array<string, array{still: ?string, film: bool, title: ?string, destination: ?string, type: ?string}>
     */
    private function cardFaces(OAuthTokens $tokens, string $adAccountId, array $cardUris): array
    {
        $out = [];
        $https = static fn (mixed $u): ?string => is_string($u) && str_starts_with($u, 'https://') ? $u : null;

        foreach (array_chunk($cardUris, 200) as $chunk) {
            try {
                // X-LEGACY-CARDS-001 — `include_legacy_cards` defaults to false, and a website card made in the X Ads composer is
                // a legacy card: Production 2026-11-21 (Ettifaq, 9 tweets, 9 card_uris) answered `data: []` without it.
                $body = $this->read($this->api($tokens)->get($this->url("accounts/{$adAccountId}/cards/all"), [
                    'card_uris' => implode(',', $chunk),
                    'include_legacy_cards' => 'true',
                ]), 'cards');
            } catch (\Throwable) {
                continue;
            }

            foreach ((array) ($body['data'] ?? []) as $c) {
                if (! is_array($c) || ! is_string($c['card_uri'] ?? null)) {
                    continue;
                }

                // X-MEDIA-FIELDS-002 — every documented still a card body carries: video cards name their poster
                // `video_poster_url` or `poster_media_url`; image cards `image` / `wide_app_image`, and conversation
                // cards `media_url` (an image there; a video's `media_url` is a .vmap/.mp4 and is never a still).
                $poster = self::twimgHttps($c['video_poster_url'] ?? null) ?? self::twimgHttps($c['poster_media_url'] ?? null);
                $still = $poster ?? self::twimgHttps($c['wide_app_image'] ?? null) ?? self::twimgHttps($c['image'] ?? null)
                    ?? self::stillImage($c['media_url'] ?? null);
                $film = $poster !== null;

                // Component cards (POST accounts/:id/cards): the media is a key, the words sit in DETAILS / BUTTON.
                // A multi-destination carousel puts the same components inside `slides`; its first slide is the face.
                $components = (array) ($c['components'] ?? []);
                if ($components === [] && is_array($c['slides'][0] ?? null)) {
                    $components = $c['slides'][0];
                }
                $title = null;
                $destination = null;
                $metadata = is_array($c['media_metadata'] ?? null) ? $c['media_metadata'] : [];
                foreach ($components as $component) {
                    if (! is_array($component)) {
                        continue;
                    }
                    if (in_array($component['type'] ?? null, ['DETAILS', 'BUTTON'], true)) {
                        $title ??= is_string($component['title'] ?? null) && trim($component['title']) !== '' ? trim($component['title']) : null;
                        $destination ??= $https($component['destination']['url'] ?? null);

                        continue;
                    }
                    $key = $component['media_key'] ?? ((array) ($component['media_keys'] ?? []))[0] ?? null;
                    if ($still !== null || ! in_array($component['type'] ?? null, ['MEDIA', 'SWIPEABLE_MEDIA'], true) || ! is_string($key)) {
                        continue;
                    }
                    // Some card bodies carry the media inline, keyed by media key; read it before asking the library.
                    $inline = is_array($metadata[$key] ?? null) ? $metadata[$key] : [];
                    $inlinePoster = self::twimgHttps($inline['poster_media_url'] ?? null) ?? self::twimgHttps($inline['poster_url'] ?? null);
                    $still = $inlinePoster ?? self::stillImage($inline['url'] ?? null) ?? self::stillImage($inline['media_url'] ?? null);
                    $film = $inlinePoster !== null;
                    if ($still === null) {
                        $media = $this->mediaLibrary($tokens, $adAccountId, $key);
                        $libraryPoster = self::twimgHttps($media['poster_media_url'] ?? null);
                        $isVideo = in_array(strtoupper((string) ($media['media_type'] ?? '')), ['VIDEO', 'GIF'], true);
                        $still = $libraryPoster ?? ($isVideo ? null : self::stillImage($media['media_url'] ?? null));
                        $film = $libraryPoster !== null;
                    }
                }

                $out[$c['card_uri']] = [
                    'still' => $still,
                    'film' => $film,
                    'title' => $this->cardTitle($c['title'] ?? null) ?? $this->cardTitle($c['website_title'] ?? null) ?? $title,
                    'destination' => $https($c['website_dest_url'] ?? null) ?? $https($c['website_url'] ?? null) ?? $destination,
                    'type' => is_string($c['card_type'] ?? null) ? $c['card_type'] : null,
                ];
            }
        }

        return $out;
    }

    /**
     * X-MEDIA-FIELDS-002 — an X media link, on https. X still serves `media_url` as `http://pbs.twimg.com/…`; the same
     * object is served on https from the same host, so only X's own image hosts are upgraded — nothing else is trusted.
     */
    private static function twimgHttps(mixed $url): ?string
    {
        if (! is_string($url) || $url === '') {
            return null;
        }
        if (str_starts_with($url, 'https://')) {
            return $url;
        }
        if (preg_match('#^http://((?:pbs|ton|video)\.twimg\.com)/#', $url) === 1) {
            return 'https://'.substr($url, 7);
        }

        return null;
    }

    private function cardTitle(mixed $value): ?string
    {
        return is_string($value) && trim($value) !== '' ? trim($value) : null;
    }

    /** An image link only: a video's `media_url` (.vmap, .mp4, .m3u8) is never a still. */
    private static function stillImage(mixed $url): ?string
    {
        $url = self::twimgHttps($url);
        if ($url === null) {
            return null;
        }
        $path = strtolower((string) parse_url($url, PHP_URL_PATH));

        return preg_match('/\.(vmap|mp4|m3u8|mov|webm)$/', $path) === 1 ? null : $url;
    }

    /**
     * X-PREVIEW-PICTURE-001 — the picture of a card post, from the Ads API's own preview of it.
     *
     * Production 2026-12-28 (Ettifaq): the Ads API still answers `cards/all` empty for the composer's cards, and the public embed
     * read that stood in for it now answers 403 «Forbidden», so every post created since then had no picture. The Ads API documents
     * `GET accounts/:account_id/tweet_previews` (docs.x.com/x-ads-api/creatives/reference, «Tweet Previews»): the same host and
     * signing as every other call here, one iframe per post, whose `data` parameter is the post packed as base64 + gzip.
     * The picture is read from there. Only a card, post or film still on `pbs.twimg.com` is taken, never an avatar; a refusal or an
     * unknown shape gives nothing and the post falls to the next source.
     *
     * @param  list<string>  $tweetIds
     * @return array<string, array{0: string, 1: bool}> keyed by tweet id: [still, is_film]
     */
    private function previewPictures(OAuthTokens $tokens, string $adAccountId, array $tweetIds): array
    {
        $out = [];

        foreach (array_chunk($tweetIds, self::PREVIEWS_PER_CALL) as $chunk) {
            try {
                $body = $this->read($this->api($tokens)->get($this->url("accounts/{$adAccountId}/tweet_previews"), [
                    'tweet_ids' => implode(',', $chunk),
                    'tweet_type' => 'PUBLISHED',
                ]), 'tweet previews');
            } catch (\Throwable) {
                continue;
            }

            foreach ((array) ($body['data'] ?? []) as $row) {
                if (! is_array($row) || ! is_scalar($row['tweet_id'] ?? null) || ! is_string($row['preview'] ?? null)) {
                    continue;
                }
                $picture = self::pictureInPreview($row['preview']);
                if ($picture !== null) {
                    $out[(string) $row['tweet_id']] = $picture;
                }
            }
        }

        return $out;
    }

    /** @return array{0: string, 1: bool}|null [still, is_film] */
    private static function pictureInPreview(string $iframe): ?array
    {
        $iframe = html_entity_decode($iframe, ENT_QUOTES | ENT_HTML5);
        if (preg_match('/[?&]data=([^&"\'\s>]+)/', $iframe, $m) !== 1) {
            return null;
        }

        // rawurldecode, not urldecode: a bare «+» is a base64 character here, not a space.
        $packed = base64_decode(strtr(rawurldecode($m[1]), '-_', '+/'), true);
        $text = $packed === false ? false : @gzdecode($packed, self::MAX_PREVIEW_BYTES);
        if (! is_string($text)) {
            return null;
        }

        $text = str_replace(['\\/', '\\u0026', '&amp;'], ['/', '&', '&'], $text);
        $film = '(?:amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb)';
        if (preg_match('#https?://pbs\.twimg\.com/(?:card_img|media|'.$film.')/[A-Za-z0-9_\-./]+(?:\?[A-Za-z0-9_\-=&]+)?#', $text, $m) !== 1) {
            return null;
        }
        $still = self::twimgHttps($m[0]);

        return $still === null ? null : [$still, preg_match('#/'.$film.'/#', $still) === 1];
    }

    /**
     * X-CARD-IMAGE-FALLBACK-001 — a promoted tweet's picture from X's public embed read (the endpoint X's own embedded
     * tweets load), for tweets whose card the Ads API does not return. No credential is sent. Only an https still on
     * X's own image hosts is accepted; any failure, refusal or unknown shape answers null and the text card stays.
     *
     * @return array{0: string, 1: bool}|null [still, is_film]
     */
    private function embedPicture(string $tweetId): ?array
    {
        if ($this->embedRefused || preg_match('/^\d{5,25}$/', $tweetId) !== 1) {
            return null;
        }

        try {
            $response = Http::timeout(6)->acceptJson()
                ->get('https://cdn.syndication.twimg.com/tweet-result', ['id' => $tweetId, 'lang' => 'en', 'token' => self::embedToken($tweetId)]);
        } catch (\Throwable) {
            return null;
        }
        if (in_array($response->status(), [401, 403], true)) {
            $this->embedRefused = true;

            return null;
        }
        if (! $response->successful() || ! is_array($body = $response->json())) {
            return null;
        }

        $twimg = static function (mixed $url): ?string {
            $url = self::twimgHttps($url);

            return $url !== null && preg_match('#^https://(pbs|ton)\.twimg\.com/#', $url) === 1 ? $url : null;
        };

        // The post's own media first.
        foreach ((array) ($body['mediaDetails'] ?? []) as $m) {
            if (is_array($m) && ($still = $twimg($m['media_url_https'] ?? null)) !== null) {
                return [$still, in_array($m['type'] ?? null, ['video', 'animated_gif'], true)];
            }
        }
        foreach ((array) ($body['photos'] ?? []) as $p) {
            if (is_array($p) && ($still = $twimg($p['url'] ?? null)) !== null) {
                return [$still, false];
            }
        }

        // Then the card: classic cards keep their image in binding_values; a unified card keeps a JSON string.
        $values = (array) ($body['card']['binding_values'] ?? []);
        foreach (['photo_image_full_size_large', 'summary_photo_image_large', 'thumbnail_image_large', 'player_image_large', 'photo_image_full_size', 'thumbnail_image'] as $key) {
            if (($still = $twimg($values[$key]['image_value']['url'] ?? null)) !== null) {
                return [$still, $key === 'player_image_large'];
            }
        }
        $unified = $values['unified_card']['string_value'] ?? null;
        if (is_string($unified) && is_array($decoded = json_decode($unified, true))) {
            foreach ((array) ($decoded['media_entities'] ?? []) as $m) {
                if (is_array($m) && ($still = $twimg($m['media_url_https'] ?? null)) !== null) {
                    return [$still, in_array($m['type'] ?? null, ['video', 'animated_gif'], true)];
                }
            }
        }

        return null;
    }

    /** The token X's embed loader sends with the id: (id / 1e15 · π) in base 36, zeros and the point removed. */
    private static function embedToken(string $tweetId): string
    {
        $n = ((float) $tweetId / 1e15) * M_PI;
        $int = (int) floor($n);
        $frac = $n - $int;
        $digits = '0123456789abcdefghijklmnopqrstuvwxyz';
        $out = $int === 0 ? '0' : '';
        for ($i = $int; $i > 0; $i = intdiv($i, 36)) {
            $out = $digits[$i % 36].$out;
        }
        $out .= '.';
        for ($k = 0; $k < 12 && $frac > 0; $k++) {
            $frac *= 36;
            $d = (int) floor($frac);
            $out .= $digits[$d];
            $frac -= $d;
        }

        return (string) preg_replace('/(0+|\.)/', '', $out);
    }

    /** @return array<string, mixed> one media library object, or nothing when it cannot be read */
    private function mediaLibrary(OAuthTokens $tokens, string $adAccountId, string $mediaKey): array
    {
        try {
            $body = $this->read($this->api($tokens)->get($this->url("accounts/{$adAccountId}/media_library/".rawurlencode($mediaKey))), 'media library');
        } catch (\Throwable) {
            return [];
        }

        return is_array($body['data'] ?? null) ? $body['data'] : [];
    }

    private function plainText(mixed $value): ?string
    {
        return is_string($value) && trim($value) !== '' ? trim($value) : null;
    }

    protected function fetchInsights(OAuthTokens $tokens, string $adAccountId, string $from, string $to): array
    {
        $campaigns = $this->fetchCampaigns($tokens, $adAccountId);
        $campaignIds = array_map(static fn (array $c): string => $c['external_id'], $campaigns);

        /*
         * MONEY-CURRENCY-NEVER-ASSUMED-001 — the unit of every `*_local_micro` figure, per campaign.
         *
         * The X account object carries no currency (docs.x.com/x-ads-api/campaign-management, Accounts:
         * `name`, `timezone`, `timezone_switch_at`, `id`, `created_at`, `salt`, `updated_at`,
         * `approval_status`, `deleted`), so `fetchAdAccounts()` can only ever record NULL, and the stats
         * endpoint answers bare micros. The CAMPAIGN object does state `currency` (same page, Campaigns;
         * ISO 4217, taken from its funding instrument), so each stats row is labelled from the campaign it
         * belongs to. A campaign that states none gives a row with no `currency` key, and the pipeline
         * withholds that money — it is never assumed to be the reporting currency.
         */
        $currencies = [];
        foreach ($campaigns as $c) {
            if (is_string($c['currency'] ?? null) && preg_match('/^[A-Za-z]{3}$/', $c['currency']) === 1) {
                $currencies[$c['external_id']] = strtoupper($c['currency']);
            }
        }

        if ($campaignIds === []) {
            return []; // nothing to ask about; the account has no campaigns in this window
        }

        /*
         * X-STATS-WINDOW-001 — Production refused every stats call with «Expect time to be midnight in the
         * account's local timezone for day granularity · INVALID_TIME_WINDOW». The window was built at UTC
         * midnight; X wants midnight in the AD ACCOUNT's own timezone, which discovery already records, and it
         * answers at most seven days per synchronous request. `ReportingWindow` — the same rule Snapchat uses —
         * places the days in that zone (refusing, rather than guessing, when none was recorded), and `chunked`
         * cuts a longer backfill into seven-day pieces that reassemble idempotently on (campaign, date, metric).
         * The end is exclusive: midnight after the last day.
         */
        $window = ReportingWindow::localDays($this->accountTimezone($adAccountId), $from, $to);
        $rows = [];

        foreach ($window->chunked(self::MAX_DAYS_PER_REQUEST) as $piece) {
            foreach (array_chunk($campaignIds, self::ENTITIES_PER_CALL) as $chunk) {
                $rows = [...$rows, ...$this->fetchStatsPiece($tokens, $adAccountId, $chunk, $piece)];
            }
        }

        return array_map(
            static fn (array $row): array => isset($currencies[$row['campaign_id']])
                ? ['currency' => $currencies[$row['campaign_id']], ...$row]
                : $row,
            $rows,
        );
    }

    /**
     * One stats request: one window piece, up to twenty campaigns.
     *
     * @param  list<string>  $chunk
     * @return list<array<string, mixed>>
     */
    private function fetchStatsPiece(OAuthTokens $tokens, string $adAccountId, array $chunk, ReportingWindow $piece, string $entity = 'CAMPAIGN', bool $countRaw = true): array
    {
        $rows = [];
        $from = $piece->startAt()->toDateString();

        $body = $this->read(
            $this->api($tokens)->get($this->url("stats/accounts/{$adAccountId}"), [
                'entity' => $entity,
                'entity_ids' => implode(',', $chunk),
                'granularity' => 'DAY',
                /*
                 * X-001 — the groups this connector actually READS.
                 *
                 * It was `BILLING,ENGAGEMENT` while `unroll()` read `conversion_purchases` (a
                 * WEB_CONVERSION metric) and `video_total_views` (a VIDEO metric). Neither group
                 * was requested, so X never returned either one and both were mapped from a key
                 * that could not arrive. Downstream that is indistinguishable from a platform
                 * which does not report them: no error, no log, the metrics simply never existed.
                 *
                 * A metric mapped and never asked for is the quietest way to lose a figure, and
                 * this is why every connector here now builds its request FROM its own map.
                 */
                'metric_groups' => 'BILLING,ENGAGEMENT,VIDEO,WEB_CONVERSION',
                'placement' => 'ALL_ON_TWITTER',
                // ISO 8601 with the account's own offset and no fractional seconds — the shape X documents.
                'start_time' => $piece->startAt()->format('Y-m-d\TH:i:sP'),
                'end_time' => $piece->endAt()->format('Y-m-d\TH:i:sP'),
            ]),
            'daily stats',
        );

        /*
         * X-NO-ACTIVITY-001 — only a shape we do not recognise is an error; an empty answer is not.
         *
         * `data` absent or null is an empty answer; a `data` that is not a list, an entity that is not an object, an
         * `id_data` that is not a list or a `metrics` that is not an object is a body we cannot read, and the sync
         * fails and says so rather than storing a zero it never observed.
         */
        $data = $body['data'] ?? [];
        if (! is_array($data) || ! array_is_list($data)) {
            throw new RuntimeException('X stats answered an unexpected shape: `data` is not a list of entities.');
        }
        /** @var list<mixed> $entities */
        $entities = $data;

        // X returns one record per ENTITY, each carrying its own day series — so the unit here is
        // the entity. See the note on `$rawInsightRows`: the number is not cross-platform.
        if ($countRaw) {
            $this->countRawInsightRows(count($entities));
        }

        $kind = $entity;

        foreach ($entities as $entity) {
            if (! is_array($entity)) {
                throw new RuntimeException('X stats answered an unexpected shape: an entity is not an object.');
            }

            $campaignId = (string) ($entity['id'] ?? '');
            $idData = $entity['id_data'] ?? [];
            if (! is_array($idData)) {
                throw new RuntimeException('X stats answered an unexpected shape: `id_data` is not a list.');
            }
            $metrics = $idData[0]['metrics'] ?? null;
            if ($metrics !== null && ! is_array($metrics)) {
                throw new RuntimeException('X stats answered an unexpected shape: `metrics` is not an object.');
            }
            /** @var array<string,mixed> $series */
            $series = (array) $metrics;

            if ($campaignId === '') {
                continue;
            }

            if (! $this->hasAnyFigure($series)) {
                // Promoted-tweet (creative) grain keeps its old rule: no figure, no row — a zero there would mark a creative active.
                if ($kind !== 'CAMPAIGN') {
                    continue;
                }

                // A campaign we asked about, with nothing in it: it did not deliver. Zero for every day of the piece.
                foreach ($this->zeroDays($from, $piece->days()) as $row) {
                    $rows[] = ['campaign_id' => $campaignId, ...$row];
                }

                continue;
            }

            foreach ($this->unroll($series, $from) as $row) {
                $rows[] = ['campaign_id' => $campaignId, ...$row];
            }
        }

        return $rows;
    }

    /**
     * X-LINKEDIN-CONTENT-001 — daily figures per CREATIVE, the promoted tweet's tweet.
     *
     * X answers stats for `entity=PROMOTED_TWEET` exactly as for campaigns (same metric groups, same twenty-id and
     * seven-day bounds, same account-timezone window). Before this, X was asked only at the CAMPAIGN grain, so no X
     * creative ever had a figure or a `last_active_at`, and every surface that lists content active in the period —
     * the report, the live link, the content library — dropped all of them.
     *
     * The creative is the TWEET (`external_creatives.external_creative_id` = tweet id, see `fetchAds`), and one tweet
     * can be promoted by several line items, so promotions are summed per tweet and day, the provider's creative id
     * travelling in `campaign_id` as `ReportsCreativeInsights` defines the row. The money is labelled with the
     * currency of the campaign each promotion belongs to (the X account states none); a tweet whose promotions spend
     * in two currencies keeps its counts and has its money withheld rather than added across currencies.
     */
    public function syncCreativeInsights(string $adAccountId, string $from, string $to): SyncResult
    {
        try {
            return SyncResult::of($this->fetchCreativeInsights($this->tokens(), $adAccountId, $from, $to));
        } catch (\Throwable $e) {
            return SyncResult::failed($e->getMessage());
        }
    }

    /** @return list<array<string, mixed>> */
    public function fetchCreativeInsights(OAuthTokens $tokens, string $adAccountId, string $from, string $to): array
    {
        $currencyOfCampaign = [];
        foreach ($this->fetchCampaigns($tokens, $adAccountId) as $c) {
            if (is_string($c['currency'] ?? null) && preg_match('/^[A-Za-z]{3}$/', $c['currency']) === 1) {
                $currencyOfCampaign[$c['external_id']] = strtoupper($c['currency']);
            }
        }

        $campaignOfLineItem = [];
        foreach ($this->fetchAdSets($tokens, $adAccountId) as $lineItem) {
            $campaignOfLineItem[$lineItem['external_id']] = $lineItem['campaign_external_id'];
        }

        $tweetOf = [];
        $currencyOf = [];
        foreach ($this->allPages($tokens, "accounts/{$adAccountId}/promoted_tweets", [], 'promoted tweets') as $p) {
            if (! is_array($p) || ($p['id'] ?? null) === null || ($p['tweet_id'] ?? null) === null) {
                continue;
            }
            $tweetOf[(string) $p['id']] = (string) $p['tweet_id'];
            $campaign = $campaignOfLineItem[(string) ($p['line_item_id'] ?? '')] ?? null;
            $currencyOf[(string) $p['id']] = $campaign === null ? null : ($currencyOfCampaign[$campaign] ?? null);
        }

        if ($tweetOf === []) {
            return [];
        }

        $window = ReportingWindow::localDays($this->accountTimezone($adAccountId), $from, $to);
        $rows = [];
        $currencies = [];

        foreach ($window->chunked(self::MAX_DAYS_PER_REQUEST) as $piece) {
            foreach (array_chunk(array_keys($tweetOf), self::ENTITIES_PER_CALL) as $chunk) {
                foreach ($this->fetchStatsPiece($tokens, $adAccountId, array_map('strval', $chunk), $piece, 'PROMOTED_TWEET', countRaw: false) as $row) {
                    $promoted = (string) $row['campaign_id'];
                    $tweet = $tweetOf[$promoted] ?? null;
                    if ($tweet === null) {
                        continue;
                    }
                    $key = $tweet.'|'.$row['date'];
                    $rows[$key] ??= ['campaign_id' => $tweet, 'date' => $row['date']];
                    $currencies[$key][] = $currencyOf[$promoted] ?? null;

                    foreach ($row as $metric => $value) {
                        if (in_array($metric, ['campaign_id', 'date'], true) || ! is_numeric($value)) {
                            continue;
                        }
                        $rows[$key][$metric] = ($rows[$key][$metric] ?? 0.0) + (float) $value;
                    }
                }
            }
        }

        foreach ($rows as $key => $row) {
            $distinct = array_values(array_unique($currencies[$key] ?? []));
            if (count($distinct) === 1 && $distinct[0] !== null) {
                $rows[$key] = ['currency' => $distinct[0], ...$row];
            } elseif (count($distinct) > 1) {
                unset($rows[$key]['spend'], $rows[$key]['revenue']); // two currencies are never added together
            }
        }

        return array_values($rows);
    }

    /** The ad account's own timezone, as discovery recorded it — never defaulted (see ReportingWindow). */
    private function accountTimezone(string $adAccountId): ?string
    {
        if ($this->connection === null) {
            return null;
        }

        $timezone = ExternalAccount::withoutGlobalScopes()
            ->where('provider_connection_id', $this->connection->getKey())
            ->where('external_id', $adAccountId)
            ->where('account_type', 'ad_account')
            ->value('timezone');

        return is_string($timezone) && $timezone !== '' ? $timezone : null;
    }

    /**
     * Whether a metrics object holds a single figure — anything that is not null, an empty list or a list of nulls.
     *
     * @param  array<string,mixed>  $series
     */
    private function hasAnyFigure(array $series): bool
    {
        foreach ($series as $values) {
            if (! is_array($values)) {
                if ($values !== null) {
                    return true;
                }

                continue;
            }

            if ($this->hasAnyFigure($values)) {
                return true;
            }
        }

        return false;
    }

    /**
     * One all-zero row per day: the campaign was asked about and X reported nothing, which is «no activity».
     *
     * @return list<array<string,mixed>>
     */
    private function zeroDays(string $from, int $days): array
    {
        $start = Carbon::parse($from);
        $rows = [];

        for ($day = 0; $day < max(1, $days); $day++) {
            $rows[] = [
                'date' => $start->copy()->addDays($day)->toDateString(),
                'spend' => 0.0,
                'impressions' => 0.0,
                'clicks' => 0.0,
            ];
        }

        return $rows;
    }

    /**
     * Turn day-indexed metric arrays into one row per day.
     *
     * X answers `{"billed_charge_local_micro":[1000000,2000000], "impressions":[10,20]}` — position 0
     * is the first day of the window. A null at a position means "no data that day", which is not the
     * same as zero and is left out rather than written as one.
     *
     * @param  array<string,mixed>  $series
     * @return list<array<string,mixed>>
     */
    private function unroll(array $series, string $from): array
    {
        $start = Carbon::parse($from);

        /** @var array<int,float|null> $spend */
        $spend = (array) ($series['billed_charge_local_micro'] ?? []);
        /*
         * How many days the answer covers, measured across EVERY series X sent.
         *
         * It used to look only at spend, impressions and clicks. A window in which the account had
         * conversions but no billed spend — a paused campaign still converting from earlier
         * impressions — measured as zero days long, and every conversion in it was dropped before
         * anything could store it.
         */
        $length = 0;

        foreach ($series as $values) {
            // The conversion shape nests its arrays one level down; count the deepest list.
            $lists = is_array($values) && ! array_is_list($values) ? array_values($values) : [$values];

            foreach ($lists as $list) {
                if (is_array($list)) {
                    $length = max($length, count($list));
                }
            }
        }

        $rows = [];

        for ($day = 0; $day < $length; $day++) {
            /*
             * X-001 — the canonical set, each from the metric that means it.
             *
             * `purchases` and `conversions` are the same number HERE and are stated as such: X's
             * only conversion metric this connector reads IS the purchase one, so there is no wider
             * «results» figure to keep them apart from. On a platform where they differ — TikTok's
             * `conversion` against `complete_payment`, Google's conversion categories — they are
             * mapped apart, and the funnel reads `purchases` for its Purchase stage either way.
             *
             * `engagements` is X's own single total for the ad, which is why it is read here and
             * left null on Snapchat and TikTok: those two publish the parts and never the whole,
             * and adding the parts up would manufacture a metric.
             *
             * `landing_page_views` has no X equivalent — `clicks` is the click and
             * `conversion_site_visits` is a pixel event on arrival, which is a different
             * measurement from the delivery metric this canonical key means elsewhere. Absent.
             */
            $row = array_filter([
                'date' => $start->copy()->addDays($day)->toDateString(),
                'spend' => isset($spend[$day]) ? $this->number($spend[$day], 'billed_charge_local_micro') / self::MICRO : null,
                'impressions' => $this->at($series, 'impressions', $day),
                'clicks' => $this->at($series, 'clicks', $day),
                'engagements' => $this->at($series, 'engagements', $day),
                'purchases' => $this->at($series, 'conversion_purchases', $day),
                'conversions' => $this->at($series, 'conversion_purchases', $day),
                'add_to_cart' => $this->at($series, 'conversion_add_to_cart', $day),
                'checkout' => $this->at($series, 'conversion_checkouts_initiated', $day),
                'revenue' => $this->money($series, 'conversion_purchases', $day),
                'video_views' => $this->at($series, 'video_total_views', $day),
                'video_completions' => $this->at($series, 'video_views_100', $day),
            ], static fn ($v) => $v !== null);

            // A day with nothing but its own date is not a measurement.
            if (count($row) > 1) {
                $rows[] = $row;
            }
        }

        return $rows;
    }

    /** A figure X sent, or an error: a value we cannot read as a number is never stored as zero. */
    private function number(mixed $value, string $metric): float
    {
        if (! is_int($value) && ! is_float($value) && ! (is_string($value) && is_numeric($value))) {
            throw new RuntimeException("X stats sent a value for `{$metric}` that is not a number.");
        }

        return (float) $value;
    }

    /**
     * One day's value of a metric, whichever of X's two shapes it arrives in.
     *
     * The engagement and video groups answer a plain array — `"impressions":[10,20]`. The conversion
     * group answers an OBJECT per metric, with the count under `metric` and the money beside it:
     * `"conversion_purchases":{"metric":[3,4],"sale_amount_local_micro":[...]}`. Reading only the
     * first shape returns null for every conversion metric, which downstream is indistinguishable
     * from a platform that never reported one.
     *
     * A null AT a position is «no data that day», which is not zero, and stays null.
     *
     * @param  array<string,mixed>  $series
     */
    private function at(array $series, string $metric, int $day, string $key = 'metric'): ?float
    {
        $values = $series[$metric] ?? null;

        // The conversion shape: the numbers live one level down.
        if (is_array($values) && ! array_is_list($values)) {
            $values = $values[$key] ?? null;
        }

        if (! is_array($values) || ! isset($values[$day]) || $values[$day] === null) {
            return null;
        }

        return $this->number($values[$day], $metric);
    }

    /**
     * The money a conversion metric carries, in the account's currency.
     *
     * X states conversion value in millionths beside the count, under the same metric object, so it
     * is read from there and divided once — never inferred from a count and an average.
     *
     * @param  array<string,mixed>  $series
     */
    private function money(array $series, string $metric, int $day): ?float
    {
        $micro = $this->at($series, $metric, $day, 'sale_amount_local_micro');

        return $micro === null ? null : $micro / self::MICRO;
    }
}
