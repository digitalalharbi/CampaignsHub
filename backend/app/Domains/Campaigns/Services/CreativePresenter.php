<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Services;

use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Support\CreativeKind;
use App\Domains\Campaigns\Support\PresentationAudience;
use App\Domains\Campaigns\Support\RefusedCreativeAccess;
use App\Domains\Integrations\Providers\Snapchat\SnapchatVocabulary;

/**
 * What a creative may safely show, and what it must admit it cannot (§15.1, §15.15).
 *
 * ## The rule about asset links
 *
 * A platform's asset and preview URLs are not ours to hand out. Three separate hazards:
 *
 *   1. **Tokens.** Several providers sign asset links with a query parameter derived from the access
 *      token. Passing one to a browser — worse, into a client's shared report — leaks a credential
 *      into a URL bar, a proxy log and a referrer header. Any link carrying an obvious credential
 *      parameter is withheld outright.
 *   2. **Expiry.** These links die, often within hours. Rendering an expired one produces a broken
 *      frame that reads as a broken product; knowing it expired lets the page say «needs a refresh»
 *      and lets the sync know what to go back for.
 *   3. **Absence.** Some platforms simply do not expose the asset. The honest answer is a placeholder
 *      that says so — never a fabricated thumbnail, and never a generic image that implies we have
 *      the creative when we do not.
 *
 * `state` carries which of those applies, so the UI renders a real preview, an «expired» notice or an
 * honest placeholder rather than guessing from a null.
 */
final class CreativePresenter
{
    /**
     * Query parameters that mean the URL is carrying a credential.
     *
     * Matched case-insensitively as WHOLE parameter names, never substrings — `Key-Pair-Id` must not
     * trip the `key` rule, and it is half of how a signed CDN URL is formed.
     *
     * Broad on credentials: a false negative publishes a token, which is unrecoverable. But see the
     * note below on signatures — being broad about the WRONG thing cost every preview in the
     * product, which is its own kind of failure.
     */
    private const CREDENTIAL_PARAMS = [
        'access_token', 'accesstoken', 'token', 'auth', 'authorization',
        'apikey', 'api_key', 'key', 'secret', 'bearer', 'oauth_token',
    ];

    /*
     * SNAP-SIGNED-MEDIA-001 — a CDN signature is not a credential, and treating it as one hid
     * every asset the platform actually supplied.
     *
     * `signature` and `sig` were on the list above. That is how essentially every CDN serves private
     * media — Snapchat's `download_link` included — so a media URL fetched perfectly and stored
     * correctly was then classified «withheld» and never rendered. The Content library said the
     * platform's link carried a credential when what it carried was a time-limited grant for one
     * object.
     *
     * The distinction is not stylistic. An `access_token` or `bearer` is a key to the ACCOUNT: leak
     * it and someone can read and change a customer's advertising. A CloudFront-style `Signature`,
     * with its `Expires` and `Key-Pair-Id`, authorises exactly one file for a short window and can
     * do nothing else, which is why the same URL is what the platform's own UI puts in an `<img>`.
     *
     * So the rule stays absolute where it matters — a token, key or secret in a query still withholds
     * the whole URL — and stops blocking the one thing that makes provider media visible at all.
     */

    /** @return array<string, mixed> the card shape used by the library, the dashboard and reports */
    public function card(ExternalCreative $creative, ?UnifiedCampaign $campaign): array
    {
        $preview = $this->preview($creative);

        return [
            'id' => (string) $creative->getKey(),
            'name' => (string) ($creative->client_display_name ?: $creative->name),
            /*
             * CONTENT-KIND-VOCABULARY-001 — what the creative IS, beside what the platform CALLED it.
             *
             * `format` is the provider's own token and stays, because an operator pastes it back into
             * the platform. It is not a reader's word for the shape: Snapchat's importer maps the
             * types it knows and stores `strtolower($type)` for the rest, so `story_ad` and
             * `collection_dynamic` are real values here, as are X's `text` and the chat card's
             * `chat_card`. The preview dialog labelled this column «النوع» and printed it, which is
             * how a provider token reached a reader as the ad's type.
             *
             * `kind` is the answer `CreativeKind` already gives the card and the filter. Sending it
             * means the label, the badge and the filter cannot disagree about one row.
             */
            'format' => $creative->format,
            'kind' => CreativeKind::of($creative),
            'provider' => $creative->provider,
            'status' => $creative->status,
            'campaign_id' => $creative->campaign_id === null ? null : (string) $creative->campaign_id,
            'campaign_name' => $campaign?->name,
            /*
             * The two rungs between the campaign and the creative.
             *
             * The dashboard's drill-down is campaign → ad set → ad → creative, and every step of it
             * has to be a link the card can build. Without these the chain stops at the campaign and
             * the last two steps become filters the reader has to set by hand.
             */
            'ad_set_id' => $creative->external_ad_set_id === null ? null : (string) $creative->external_ad_set_id,
            /*
             * CREATIVE-PRESENTER-ADS-BACKEND-001 — the ads running this creative, and only these.
             *
             * A singular `ad_id` used to sit here, reading `external_creatives.external_ad_id` —
             * which `creativeFor()` rewrites on every upsert, so it named whichever ad was imported
             * last. On the live Snapchat account four ads share each creative, so a drill-down built
             * from it pointed at one of four while looking definite. The frontend has migrated, so
             * it is gone rather than kept as a field that looks like a relation and is not.
             *
             * Read through `ExternalCreative::ads()` — the `hasMany` on `external_ads.creative_id`,
             * which is the canonical relation. Ordered by `external_id` so the same creative renders
             * identically on every request; an unordered collection would make a card's first ad
             * depend on the database's row order.
             */
            'ads' => $creative->ads
                ->sortBy('external_id')
                ->map(static fn (ExternalAd $ad): array => [
                    'id' => (string) $ad->getKey(),
                    'external_id' => (string) $ad->external_id,
                    'name' => $ad->name,
                    'status' => $ad->status,
                    'external_ad_set_id' => $ad->external_ad_set_id === null ? null : (string) $ad->external_ad_set_id,
                    'external_campaign_id' => $ad->external_campaign_id === null ? null : (string) $ad->external_campaign_id,
                ])->values()->all(),
            'preview' => $preview,
            'aspect_ratio' => $creative->aspect_ratio,
            'duration_seconds' => $creative->duration_seconds,
            // On the CARD, not only the detail view: §15.3 asks for the dimensions and weight beside
            // a full-size preview, and the viewer opens from a card without fetching the detail.
            // Nullable throughout — a platform that does not report a file size has not sent zero.
            'width' => $creative->width,
            'height' => $creative->height,
            'file_size' => $creative->file_size === null ? null : (int) $creative->file_size,
            'grouped' => $creative->creative_group_id !== null,
            // The group itself, not only the fact of one: «this asset ran on three platforms» is a
            // per-GROUP question, and a boolean cannot be grouped by. Null for a lone creative.
            'group_id' => $creative->creative_group_id === null ? null : (string) $creative->creative_group_id,
            'is_demo' => (bool) $creative->is_demo,
            'freshness' => [
                'last_synced_at' => $creative->last_synced_at?->toIso8601String(),
                'source_updated_at' => $creative->source_updated_at?->toIso8601String(),
                'first_seen_at' => $creative->first_seen_at?->toIso8601String(),
                'last_active_at' => $creative->last_active_at?->toIso8601String(),
            ],
        ];
    }

    /** @return array<string, mixed> the card, plus everything only the detail view needs */
    public function detail(ExternalCreative $creative, ?UnifiedCampaign $campaign): array
    {
        return $this->card($creative, $campaign) + [
            'copy' => [
                // CONTENT-TEXT-CTA-001 — a TikTok row synced before `ad_text` was written as the body still holds it in `raw`.
                // Under `copy`, so every client surface's «نص الإعلان» switch removes it exactly as it removes the column.
                'body' => $creative->body ?? (strtolower((string) $creative->provider) === 'tiktok' ? $this->plain(((array) ($creative->raw ?? []))['ad_text'] ?? null) : null),
                'headline' => $creative->headline,
                'description' => $creative->description,
                'cta' => $creative->cta,
            ],
            'dimensions' => [
                'width' => $creative->width,
                'height' => $creative->height,
                'aspect_ratio' => $creative->aspect_ratio,
                'file_size' => $creative->file_size,
            ],
            /*
             * The click-through destination, shown as text and never auto-followed.
             *
             * It is the advertiser's own URL rather than the platform's, so it carries no credential
             * of ours — but it is still content from an external system, and a page that opened it
             * automatically would be following a link chosen by whoever wrote the ad.
             */
            'destination_url' => $creative->destination_url,
            /*
             * No `ad` here either, and for the same reason as the card's `ad_id`.
             *
             * A provider id labelled «Ad» reads as THE ad's id. It was
             * `external_creatives.external_ad_id` — whichever ad was imported last — so on an account
             * where four ads share a creative it named one and looked authoritative. The ads are in
             * `ads` above, each with its own `external_id`, which is the same fact without the
             * false singular.
             */
            // SNAP-OCT26-AI-MEDIA-DECLARATION — stated when the platform stated it; «not declared» otherwise, never guessed.
            'ai_media' => $this->aiMedia($creative),
            'external_ids' => [
                'creative' => $creative->external_creative_id,
                'ad_set' => $creative->external_ad_set_id === null ? null : (string) $creative->external_ad_set_id,
                'campaign' => $creative->external_campaign_id === null ? null : (string) $creative->external_campaign_id,
            ],
        ];
    }

    /**
     * The expired note — and, for an OPERATOR only, whose door is closed.
     *
     * «needs a fresh sync» is false when the platform refuses the account: no sync will help until
     * the owner re-authorises. That sentence names a connection problem, so it is given only when the
     * request's audience is an operator; every client surface keeps the neutral note.
     *
     * @return array{note_ar: string, note_en: string, access_refused?: true}
     */
    /** @return array{declared: bool, source: ?string, label_ar: ?string, label_en: ?string} */
    private function aiMedia(ExternalCreative $creative): array
    {
        $raw = (array) ($creative->raw ?? []);
        $source = isset($raw['ai_content_source']) && is_string($raw['ai_content_source']) ? strtoupper($raw['ai_content_source']) : null;
        $words = $source === null ? null : (SnapchatVocabulary::AI_MEDIA[$source] ?? ['ar' => $source, 'en' => $source]);

        return [
            'declared' => $source !== null,
            'source' => $source,
            'label_ar' => $words['ar'] ?? null,
            'label_en' => $words['en'] ?? null,
        ];
    }

    private function expiredNote(ExternalCreative $creative): array
    {
        if (app(PresentationAudience::class)->isOperator()
            && app(RefusedCreativeAccess::class)->refuses($creative->external_campaign_id)) {
            return [
                'note_ar' => 'انتهت صلاحية رابط المنصة — والحساب الإعلاني يرفض الوصول، فلن يتجدد حتى يُعاد التفويض.',
                'note_en' => 'The platform link has expired — the ad account refuses access, so it cannot refresh until it is re-authorised.',
                'access_refused' => true,
            ];
        }

        return [
            'note_ar' => 'انتهت صلاحية رابط المنصة — يحتاج مزامنة جديدة.',
            'note_en' => 'The platform link has expired — it needs a fresh sync.',
        ];
    }

    /**
     * What the browser may load for this creative, and why when it may not.
     *
     * @return array{
     *     state: string,
     *     kind: string,
     *     image_url: string|null,
     *     video_url: string|null,
     *     thumbnail_url: string|null,
     *     aspect: 'vertical'|'square'|'horizontal'|null,
     *     expires_at: string|null,
     *     note_ar: string|null,
     *     note_en: string|null,
     *     cards: list<array<string, mixed>>|null,
     *     cards_reported: bool,
     *     cards_withheld: int,
     *     text: array{headline: string|null, body: string|null}|null,
     *     cover: array{state: string, reason: string|null},
     *     watch_url: string|null,
     *     embed_url: string|null
     * }
     */
    public function preview(ExternalCreative $creative): array
    {
        $kind = $this->kind($creative);
        $aspect = $this->aspect($creative);

        /*
         * AD-PREVIEW-001 — `preview_url` is a PAGE, and this put it in an `<img>`.
         *
         * The live Meta account's first page: six of twelve cards fetched `fb.me/…`, got 200 with
         * `text/html`, 260KB of it, and decoded nothing. Six blank rectangles, in production, on the
         * page the owner opens. Every one of them a dynamic product ad — no `asset_url` ever
         * resolves for those, because the platform composes the creative per product at delivery —
         * so the fallback fired and handed the browser a web page to draw.
         *
         * `MetaConnector` is the only writer of this column and it writes `preview_shareable_link`.
         * The field's own name says what it is. There has never been a provider that puts an image
         * here, so this fallback could not have worked for anybody: its only possible outcome was a
         * link where a picture belongs.
         *
         * Two of this product's own docblocks already said so — `CampaignCreativesController` calls
         * it «too generous» and `adPreview.ts` says «the card asked for a picture that would never
         * arrive» — and the withholding rule kept it hidden, because a share link that happens to
         * carry a credential IS suppressed. `fb.me` carries none, so it sailed through.
         *
         * A row with nothing but a share link now reads as what it is: an ad the platform exposed no
         * asset for. That sentence is true, and a reader can act on it. A blank rectangle is neither.
         */
        /*
         * CREATIVE-PREVIEWS-001 — our copy first; a short-lived platform grant is never given to the browser.
         *
         * Owner, 2026-11-07: Meta and TikTok drew no preview and no cover; Snapchat did. Meta's still was its
         * `asset_url` — a `scontent-*.fbcdn.net` link signed with an `oe=` expiry — read BEFORE the cover we had
         * already copied, so a dead link won over a good file. TikTok's were `*-sign.tiktokcdn.com` links that
         * live an hour (images) or six (video covers). The cached cover now IS the still, for every kind; where
         * there is none yet, a Meta or TikTok link is withheld and the card says the cover is on its way (or
         * why it is not), and anyone else's link (Snapchat's) is shown exactly as before.
         * The playable film (`video_url`) is left alone: it is fetched on a click, and copying films is not
         * what a cover cache is for.
         */
        $cover = CoverCache::urlFor($creative);
        $still = fn (?string $url): ?string => CoverCache::hotlinkable($url) ? $url : null;
        $image = $cover ?? $still($this->safe($creative->asset_url));
        $video = $this->safe($creative->video_url);
        // TIKTOK-MEDIA-002 — cached cover first, the provider's live link second, the honest absence last.
        $thumb = $cover ?? $still($this->safe($creative->thumbnail_url));
        $expired = $creative->assetExpired();
        /*
         * MEDIA-FILM-FRESH-001 — a film whose platform link expires is offered through our own address, which renews it on
         * play. Owner 2026-12-06: 32 of a link's 120 TikTok films drew only their cover because the stored link had lapsed and
         * the arm below then dropped the film. With a renewable film, a lapsed link is no longer a reason to show no player.
         */
        $film = $video === null ? null : FilmLink::forCreative($creative);
        if ($film !== null) {
            $video = $film;
        }
        if ($expired && $film !== null) {
            $expired = false;
        }
        if ($cover !== null && $expired) {
            // The film's link has lapsed; the cover has not. The card draws the cover and offers no dead film.
            $video = null;
            $expired = false;
        }
        $awaitingCopy = $cover === null && $image === null && $thumb === null
            && ($this->safe($creative->asset_url) !== null || $this->safe($creative->thumbnail_url) !== null);

        $blocked = $this->wasWithheld($creative);

        /*
         * CONTENT-MEDIA-RECOVERY-002 — a multi-asset ad shows the media it HAS.
         *
         * The three columns above are the ad's own hero, and a carousel or a collection frequently
         * has none of them: the media lives on the CARDS, in the JSON this class already parses a
         * few lines further down to build the strip. Every absence arm below is guarded by
         * `cards === null`, so an ad with four real pictures and no hero matched none of them and
         * fell to `default` — state `available`, all three URLs null. The grid drew an empty frame
         * and the payload said nothing was wrong.
         *
         * «Use the strongest real available preview; unavailable only after all canonical recovery
         * paths fail.» The first usable card is a canonical path: the platform's own asset for this
         * ad, already fetched, already through the same credential guard as the hero.
         *
         * Not for a withheld or an expired ad. The cards arrived in the SAME response as the hero,
         * so they carry the same credential and the same expiry — `cards()` says exactly that — and
         * promoting one would be reaching around a refusal this product made on purpose.
         */
        if ($image === null && $video === null && $thumb === null && ! $blocked && ! $expired && ! $awaitingCopy) {
            [$image, $video, $thumb] = $this->heroFromCards($creative);
        }

        $shape = match (true) {
            $blocked => [
                'state' => 'withheld',
                'kind' => $kind,
                'aspect' => $aspect,
                'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                'expires_at' => null,
                'note_ar' => 'رابط المعاينة من المنصة يحمل بيانات اعتماد، فلا يُعرض.',
                'note_en' => 'The platform’s preview link carries a credential, so it is not shown.',
            ],
            $expired => [
                'state' => 'expired',
                'kind' => $kind,
                'aspect' => $aspect,
                'image_url' => null, 'video_url' => null,
                'thumbnail_url' => $thumb,
                'expires_at' => $creative->asset_expires_at?->toIso8601String(),
                ...$this->expiredNote($creative),
            ],
            /*
             * CREATIVE-PREVIEWS-001 — the platform gave a still, and our copy of it is not there yet (or could
             * not be taken). Neither is «the platform exposed nothing», and neither may draw the platform's link.
             */
            $awaitingCopy && $video === null => [
                'state' => CoverCache::stateOf($creative) === CoverCache::STATE_FAILED ? 'cover_failed' : 'cover_pending',
                'kind' => $kind,
                'aspect' => $aspect,
                'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                'expires_at' => null,
                ...(CoverCache::stateOf($creative) === CoverCache::STATE_FAILED ? [
                    'note_ar' => 'تعذّر جلب الغلاف من المنصة — سيُعاد المحاولة تلقائيًا.',
                    'note_en' => 'The cover could not be fetched from the platform — it will be retried automatically.',
                ] : [
                    'note_ar' => 'الغلاف قيد التجهيز.',
                    'note_en' => 'The cover is being prepared.',
                ]),
            ],
            /*
             * AD-MEDIA-RECOVERY-001 — «never fetched» is not «the platform refused».
             *
             * Every asset-less creative said «This platform does not expose the creative's asset»,
             * and for most of them that sentence was a false accusation. A row whose `source_type` is
             * `estimated` was DERIVED from ad-level performance — the product inferred that a
             * creative existed because spend and impressions were attributed to one — and no request
             * for its asset was ever made. Blaming Google for an asset nobody asked Google for tells
             * the reader the integration is failing when it is not, and hides the real reason, which
             * is that this row is an inference rather than a fetched ad.
             *
             * The owner met this on the content library: cards reading «Video · Hero Video · Demo ·
             * Google Ads» above «This platform does not expose the creative's asset».
             */
            $image === null && $video === null && $thumb === null && $creative->cards === null
                && $creative->source_type === 'estimated' => [
                    'state' => 'never_fetched',
                    'kind' => $kind,
                    'aspect' => $aspect,
                    'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                    'expires_at' => null,
                    'note_ar' => 'هذا الصف مُستنتج من أداء الإعلان، ولم يُجلب الإعلان نفسه من المنصة — فلا يوجد أصل لعرضه.',
                    'note_en' => 'This row was derived from ad-level performance; the ad itself was never fetched from the platform, so there is no asset to show.',
                ],
            /*
             * CONTENT-PREVIEW-SHAPES-001 — «the platform exposed no asset» is FALSE for these.
             *
             * A collection ad is a hero over a grid of product tiles, and a catalog ad has no fixed
             * asset at all — the platform composes one per product at delivery. For a collection the
             * tiles live behind a call this product does not yet make: Snapchat's connector resolves
             * `top_snap_media_id` and nothing else, and `MetaConnector` is the only place in the tree
             * that has ever written `cards`.
             *
             * So an empty collection reached the reader as «This ad was fetched from the platform,
             * and the platform exposed no asset for it» — the same false accusation AD-MEDIA-
             * RECOVERY-001 removed for `estimated` rows, made again for a different reason. Snapchat
             * exposes the tiles; nobody asked for them.
             *
             * The sentence says whose gap it is. It is deliberately NOT a promise about when: a
             * status line that says «coming soon» ages into a lie, and this one stays true either
             * way. The `catalog` kind keeps its own separate wording in the UI — a catalog ad is not
             * missing anything, it simply has no fixed asset — so only `collection` lands here.
             */
            /*
             * CONTENT-PREVIEW-SHAPES-001 — a DYNAMIC collection is missing nothing.
             *
             * Production: four promoted Snapchat collections came back from the creatives edge with no
             * `top_snap_media_id`, and each read «the platform does expose the tiles; this product does
             * not fetch them yet» — true of a static collection, false of these. Snapchat's Dynamic
             * Collection Ads guide says their top snap is «a product picked dynamically based on the
             * Product Catalog», so no file exists to fetch, exactly as for a catalog ad. The connector
             * keeps the platform's own `render_type` in the format, which is what makes the two
             * tellable apart here rather than guessed at.
             *
             * `available`, because nothing is absent — the same judgement the catalog arm below makes,
             * for the same reason. The note says what the reader is looking at, and no asset is
             * invented: a dynamic collection that DID resolve a hero keeps it, because this arm is
             * reached only when the row holds nothing.
             */
            /*
             * AND THE TILE FETCH TOOK THIS SENTENCE AWAY AGAIN — the regression this guard now names.
             *
             * The arm below used to require `cards === null`, which was correct while a collection's
             * tiles were never fetched: null meant «nobody asked». CONTENT-COLLECTION-TILES-001 then
             * taught the connector to read the interaction zone, and a dynamic collection's zone
             * answers — with elements that carry a product's COPY and no asset link, because the
             * picture is composed from the catalogue at delivery.
             *
             * So `cards` became a three-element array of nothing drawable, this arm stopped matching,
             * the one below it stopped matching for the same reason, and the creative fell to
             * `default`: state `available`, three null urls, and NO NOTE. Production says it plainly —
             * `kind=collection state=available hero=no tiles=not fetched draws=stated absence`. The
             * reader was left with an empty frame and no sentence, which is worse than the wrong
             * sentence this row was opened to fix.
             *
             * The condition that matters was never «were tiles fetched». It is «is there anything to
             * draw» — and `heroFromCards()` above has already answered it: it ran over these cards and
             * promoted nothing. Proven against the live payload for
             * `72f9ae37-c58c-4988-a021-0f9457a721c4`, whose body carries `render_type: DYNAMIC`,
             * `dynamic_render_properties.product_set_id`, a `top_snap_crop_position` — and no
             * `top_snap_media_id` at all. There is no file. There was never going to be one.
             */
            str_contains(strtolower((string) $creative->format), 'collection_dynamic')
                && $image === null && $video === null && $thumb === null => [
                    'state' => 'available',
                    'kind' => $kind,
                    'aspect' => $aspect,
                    'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                    'expires_at' => null,
                    'note_ar' => 'إعلان تشكيلة ديناميكية — تختار المنصة صورته الرئيسية من كتالوج المنتجات لكل منتج عند العرض، فلا يوجد ملف واحد له.',
                    'note_en' => 'A dynamic collection ad — the platform picks its top snap from the product catalogue per product at delivery, so it has no single file.',
                ],
            /*
             * A STATIC collection whose zone DID answer, and answered with nothing drawable.
             *
             * Distinct from both neighbours, and the distinction is the operator's next move. The arm
             * above is «nothing is missing». The arm below is «we never asked» — which is a re-sync.
             * This one is «we asked, the platform answered, and what it sent carries no picture»,
             * which is neither: re-syncing it again will return the same elements.
             *
             * Reached only when `heroFromCards()` has already refused every card, so it cannot hide a
             * collection that does have a tile to promote.
             */
            $kind === 'collection' && $image === null && $video === null && $thumb === null
                && is_array($creative->cards) => [
                    'state' => 'unavailable',
                    'kind' => $kind,
                    'aspect' => $aspect,
                    'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                    'expires_at' => null,
                    'note_ar' => 'إعلان تشكيلة — قرأ النظام منطقة التفاعل، والبطاقات التي أعادتها المنصة لا تحمل أي ملف صورة أو فيديو.',
                    'note_en' => 'A collection ad — the interaction zone was read, and the tiles the platform returned carry no image or video file.',
                ],
            $kind === 'collection' && $image === null && $video === null && $thumb === null
                && $creative->cards === null => [
                    'state' => 'shape_not_fetched',
                    'kind' => $kind,
                    'aspect' => $aspect,
                    'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                    'expires_at' => null,
                    'note_ar' => 'هذا إعلان تشكيلة: صورة رئيسية فوق شبكة منتجات. المنصة تتيح البطاقات، ولم يطلبها النظام بعد — فلا شيء يُعرض هنا، والنقص عندنا لا عند المنصة.',
                    'note_en' => 'This is a collection ad — a hero asset over a grid of product tiles. The platform does expose the tiles; this product does not fetch them yet, so there is nothing to show and the gap is ours, not the platform’s.',
                ],
            /*
             * CONTENT-PREVIEW-SHAPES-001 — a catalog ad has nothing missing, so it is not «unavailable».
             *
             * The platform composes one image per product at delivery: there is no fixed asset to
             * have sent, and «the platform exposed no asset for it» reads as a fault and sends an
             * operator looking for a sync problem that does not exist. `absenceLabel` has had the
             * right sentence for this since the shape was added — «إعلان كتالوج — تُركّب المنصة صورته
             * لكل منتج عند العرض» — and could never reach it, because the frontend only asks what
             * KIND an ad is once the state is `available`, and an asset-less catalog ad fell into the
             * arm below first.
             *
             * `available` is the honest state for it. Nothing is absent.
             */
            $kind === 'catalog' => [
                'state' => 'available',
                'kind' => $kind,
                'aspect' => $aspect,
                'image_url' => $image, 'video_url' => $video, 'thumbnail_url' => $thumb,
                'expires_at' => $creative->asset_expires_at?->toIso8601String(),
                'note_ar' => null,
                'note_en' => null,
            ],
            /*
             * CONTENT-MEDIA-RECOVERY-002 — cards fetched, none of them usable, is its own sentence.
             *
             * Recovery ran and found nothing: every card's only link carried a credential, so the
             * guard refused it and `cards()` counts it as withheld. Before this arm existed, such an
             * ad fell past every absence — all of them require `cards` to be null — and called itself
             * `available` with nothing to draw. Blaming the platform for exposing no asset would be
             * wrong here too: it exposed several and we are the ones not showing them.
             */
            $image === null && $video === null && $thumb === null && $creative->cards !== null => [
                'state' => 'unavailable',
                'kind' => $kind,
                'aspect' => $aspect,
                'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                'expires_at' => null,
                'note_ar' => 'جُلبت بطاقات هذا الإعلان، ولم يحمل أيٌّ منها أصلًا صالحًا للعرض.',
                'note_en' => 'This ad’s cards were fetched and none of them carried a usable asset.',
            ],
            /*
             * OPENAI-CHAT-CARD-TEXT-001 — a ChatGPT Ads card whose picture the single-ad read did not resolve.
             *
             * CREATIVE-SYNC-MEDIA-001 — the connector now reads `GET /ads/{id}`, which resolves the
             * card's `image_url` / `images[]`; a card reaching this branch is one OpenAI returned with
             * a null URL (or a text-only card), so no picture is claimed and its own words are shown.
             */
            $image === null && $video === null && $thumb === null && strtolower((string) $creative->format) === 'chat_card' => [
                'state' => 'unavailable',
                'kind' => $kind,
                'aspect' => $aspect,
                'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                'expires_at' => null,
                'note_ar' => 'بطاقة محادثة من إعلانات ChatGPT: لم تُرجع المنصة رابطًا لصورتها (أو أنها بطاقة نصية)، فيُعرض نصّ الإعلان بدلًا منها.',
                'note_en' => 'A ChatGPT Ads chat card: the platform returned no image link for it (or it is text-only), so the ad’s own text is shown instead.',
            ],
            $image === null && $video === null && $thumb === null && strtolower((string) $creative->format) === 'text_card' => [
                'state' => 'unavailable',
                'kind' => $kind,
                'aspect' => $aspect,
                'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                'expires_at' => null,
                'note_ar' => 'إعلان نصّي: لا صورة له على المنصة، فيُعرض نصّ الإعلان.',
                'note_en' => 'A text ad: it has no picture on the platform, so the ad’s own words are shown.',
            ],
            $image === null && $video === null && $thumb === null => [
                'state' => 'unavailable',
                'kind' => $kind,
                'aspect' => $aspect,
                'image_url' => null, 'video_url' => null, 'thumbnail_url' => null,
                'expires_at' => null,
                // CONTENT-PREVIEW-COVERAGE-001 — the connector's stored reason, when it kept one, beats the generic sentence.
                ...($this->storedReasonNote($creative) ?? [
                    'note_ar' => 'جُلب هذا الإعلان من المنصة، ولم تُتِح المنصة أصل المحتوى.',
                    'note_en' => 'This ad was fetched from the platform, and the platform exposed no asset for it.',
                ]),
            ],
            default => [
                'state' => 'available',
                'kind' => $kind,
                'aspect' => $aspect,
                'image_url' => $image,
                'video_url' => $video,
                'thumbnail_url' => $thumb,
                'expires_at' => $creative->asset_expires_at?->toIso8601String(),
                'note_ar' => null,
                'note_en' => null,
            ],
        };

        return $shape + [
            'text' => $this->copyText($creative),
            // CREATIVE-PREVIEWS-001 — the cover's own state, so a card can say «pending» or «failed» in a chip.
            'cover' => ['state' => CoverCache::stateOf($creative), 'reason' => $creative->cover_error],
            // META-WATCH-ON-PLATFORM-001 — a link to see the ad where it runs, for an ad whose film we cannot play.
            'watch_url' => $this->watchUrl($creative),
            // MEDIA-PLATFORM-EMBED-001 — the platform's own player for a post we may not hold a film for.
            'embed_url' => $this->embedUrl($creative),
        ] + $this->cards($creative, $shape['state']);
    }

    /**
     * MEDIA-PLATFORM-EMBED-001 — the platform's official embed player, for a film that lives as a PUBLIC post.
     *
     * Owner 2026-12-06: «كل المحتويات تعمل من كل المنصات 100%». Two kinds of video ad never had a file this product could
     * hold, whatever the sync did:
     *
     *   * a TikTok Spark ad runs an organic post (`tiktok_item_id`, the creative's own id here). TikTok answers its file only
     *     under the identity that owns it, and on the link read that night 16 live Spark posts — 3,274 USD on one of them —
     *     answered nothing. The post is public, and TikTok's Embed Player plays any public post by its id:
     *     `https://www.tiktok.com/player/v1/{post_id}` (developers.tiktok.com/docs/en/embed-player).
     *   * a Google Ads video ad is a YouTube video (`raw.youtube_video_id`); Google never hands out a file for it. YouTube's
     *     privacy-enhanced embed plays it: `https://www.youtube-nocookie.com/embed/{id}`.
     *
     *   * X-POST-EMBED-001 — an X post whose picture X gives neither the Ads API nor a file for. X's own embedded post draws it
     *     whole (the page X's widgets load), so it is named only while we hold no picture of our own.
     *
     * Only the platform's own player host, only an id of the platform's own shape — nothing is composed from free text.
     * A player falls back to this when our film will not play, and a card with no film plays it in the popup.
     */
    private function embedUrl(ExternalCreative $creative): ?string
    {
        if ((bool) $creative->is_demo) {
            return null;
        }
        $raw = (array) ($creative->raw ?? []);

        return match (strtolower((string) $creative->provider)) {
            'tiktok' => ($raw['media'] ?? null) === 'spark' && preg_match('/^\d{8,25}$/', (string) $creative->external_creative_id) === 1
                ? 'https://www.tiktok.com/player/v1/'.$creative->external_creative_id
                : null,
            'google' => is_string($raw['youtube_video_id'] ?? null) && preg_match('/^[A-Za-z0-9_-]{6,20}$/', $raw['youtube_video_id']) === 1
                ? 'https://www.youtube-nocookie.com/embed/'.$raw['youtube_video_id']
                : null,
            'x' => ($raw['media_reason'] ?? null) !== 'x_tweet_not_returned'
                && CoverCache::urlFor($creative) === null && CoverCache::sourceOf($creative) === null
                && preg_match('/^\d{8,25}$/', (string) $creative->external_creative_id) === 1
                ? 'https://platform.twitter.com/embed/Tweet.html?id='.$creative->external_creative_id
                : null,
            default => null,
        };
    }

    /**
     * META-WATCH-ON-PLATFORM-001 — the platform's own shareable preview of the ad, Meta only.
     *
     * `preview_shareable_link` is Meta's sentence for «show this ad to someone who has no access to the
     * account». It is a page (never an image), so it is offered as a link and never drawn. It goes through
     * the same credential guard as every asset, and only a Meta-owned https host is kept: a value that is
     * anything else is withheld rather than guessed at.
     */
    private function watchUrl(ExternalCreative $creative): ?string
    {
        if (strtolower((string) $creative->provider) !== 'meta') {
            return null;
        }

        $url = $this->safe($creative->preview_url);
        if ($url === null) {
            return null;
        }

        $parts = parse_url($url);
        $host = strtolower((string) ($parts['host'] ?? ''));
        if (($parts['scheme'] ?? '') !== 'https' || $host === '') {
            return null;
        }

        $owned = $host === 'fb.me' || $host === 'facebook.com' || $host === 'instagram.com'
            || str_ends_with($host, '.facebook.com') || str_ends_with($host, '.instagram.com');

        return $owned ? $url : null;
    }

    /**
     * The ad's own words, for a creative whose picture cannot be drawn — or null when it has none.
     *
     * A chat card carries a title and a body. Rows imported before the copy columns were written still
     * hold the body in the retained payload, so that is read too; the title is the creative's name,
     * which is how this connector stores it.
     *
     * @return array{headline: string|null, body: string|null}|null
     */
    private function copyText(ExternalCreative $creative): ?array
    {
        // CREATIVE-SYNC-MEDIA-001 — `text_card`: a Google responsive search ad / X text post, whose words are the creative.
        if (! in_array(strtolower((string) $creative->format), ['chat_card', 'text_card'], true)) {
            return null;
        }

        $raw = (array) ($creative->raw ?? []);
        // CONTENT-TEXT-CTA-001 — TikTok keeps the ad's text as `ad_text` in rows synced before it was written as the body.
        $body = $this->plain($creative->body) ?? $this->plain($raw['body'] ?? null) ?? $this->plain($raw['ad_text'] ?? null);
        $headline = $this->plain($creative->headline) ?? $this->plain($creative->name);

        return $body === null && $headline === null ? null : ['headline' => $headline, 'body' => $body];
    }

    /**
     * CONTENT-PREVIEW-COVERAGE-001 — WHY a TikTok creative draws nothing, in the connector's own stored word.
     *
     * `TikTokConnector` writes `raw.media_reason` for every creative it could not resolve, and nothing read it:
     * 352 live creatives said «the platform exposed no asset» whether TikTok refused the file, no longer serves
     * the post, or never named the account that owns it. Rows synced before the reason existed have none and
     * keep the generic sentence — no reason is invented for them.
     *
     * @return array{note_ar: string, note_en: string}|null
     */
    private function storedReasonNote(ExternalCreative $creative): ?array
    {
        // X-TWEET-CONTENT-001 — the Ads API answered and did not return this tweet (deleted, or out of every promotable user's reach).
        if (strtolower((string) $creative->provider) === 'x' && (((array) ($creative->raw ?? []))['media_reason'] ?? null) === 'x_tweet_not_returned') {
            return [
                'note_ar' => 'إعلان إكس: لم تُرجع إكس هذه التغريدة عند طلبها من حساب الإعلانات، فلا نص ولا صورة لها — غالبًا حُذفت التغريدة.',
                'note_en' => 'An X ad: X did not return this post when the ads account asked for it, so it has no text or picture — usually the post was deleted.',
            ];
        }

        if (strtolower((string) $creative->provider) === 'linkedin') {
            $raw = (array) ($creative->raw ?? []);
            $said = is_string($raw['provider_message'] ?? null) && trim($raw['provider_message']) !== '' ? trim($raw['provider_message']) : null;

            return $this->linkedinReasonNote((string) ($raw['media_reason'] ?? ''), $said);
        }

        if (strtolower((string) $creative->provider) !== 'tiktok') {
            return null;
        }

        return match ((string) (((array) ($creative->raw ?? []))['media_reason'] ?? '')) {
            'video_info_missing' => [
                'note_ar' => 'لم تُرجع مكتبة أصول TikTok بيانات هذا الفيديو — غالبًا لأن التطبيق لا يملك صلاحية الوصول إلى ملفه، أو لأنه حُذف من المكتبة.',
                'note_en' => 'TikTok’s Asset Library returned no data for this video — usually because the app has no access to its file, or it was removed from the library.',
            ],
            'image_info_missing' => [
                'note_ar' => 'لم تُرجع مكتبة أصول TikTok بيانات هذه الصورة — غالبًا لأن التطبيق لا يملك صلاحية الوصول إلى ملفها، أو حُذفت من المكتبة.',
                'note_en' => 'TikTok’s Asset Library returned no data for this image — usually because the app has no access to its file, or it was removed from the library.',
            ],
            'spark_post_info_missing' => [
                'note_ar' => 'إعلان Spark: سُئلت TikTok عن المنشور فلم تُعد غلافًا ولا ملفًا — المنشور محذوف أو غير متاح للهوية المرتبطة به.',
                'note_en' => 'A Spark ad: TikTok was asked for the post and returned no cover or file — the post is removed or not available to its linked identity.',
            ],
            'spark_identity_unknown' => [
                'note_ar' => 'إعلان Spark: لم ترسل TikTok هوية الحساب الناشر للمنشور، فلا يمكن طلب غلافه.',
                'note_en' => 'A Spark ad: TikTok did not name the identity that owns the post, so its cover cannot be requested.',
            ],
            default => null,
        };
    }

    /**
     * X-LINKEDIN-CONTENT-001 — why a LinkedIn sponsored post draws nothing, in the connector's stored word.
     *
     * LINKEDIN-SCOPES-001 — the remedy is the ADVERTISER's reconnect: a token holds only the scopes its consent asked
     * for, so approving a product on the LinkedIn app changes nothing until LinkedIn is linked again (proven on
     * Production 2026-11-13). The old note sent the Owner to the app, where everything was already approved. When
     * LinkedIn refused with the scope granted, its own sentence is shown — it names the API that refused.
     *
     * @return array{note_ar: string, note_en: string}|null
     */
    private function linkedinReasonNote(string $reason, ?string $said = null): ?array
    {
        $reconnect = [
            'note_ar' => 'أعد ربط لينكدإن لمنح صلاحية قراءة المنشورات',
            'note_en' => 'Reconnect LinkedIn to allow reading posts (r_organization_social).',
        ];

        return match ($reason) {
            'linkedin_reconnect_for_posts' => $reconnect,
            // A row written before the grant was read first carries no sentence; its cause was the missing grant.
            'linkedin_post_scope_missing' => $said === null ? $reconnect : [
                'note_ar' => 'لينكدإن رفضت قراءة المنشور: '.$said,
                'note_en' => 'LinkedIn refused to read the post: '.$said,
            ],
            'linkedin_media_scope_missing' => $said === null ? [
                'note_ar' => 'أعد ربط لينكدإن لمنح صلاحية قراءة الصور والفيديو',
                'note_en' => 'Reconnect LinkedIn to allow reading images and videos (rw_ads).',
            ] : [
                'note_ar' => 'لينكدإن رفضت قراءة ملف الصورة أو الفيديو: '.$said,
                'note_en' => 'LinkedIn refused to read the image or video file: '.$said,
            ],
            'linkedin_post_unreadable', 'linkedin_media_unreadable' => [
                'note_ar' => 'منشور ممول في لينكدإن: لم ترجع لينكدإن المنشور أو ملفه في آخر تحديث.',
                'note_en' => 'A LinkedIn sponsored post: LinkedIn did not return the post or its file on the last refresh.',
            ],
            'linkedin_no_post_reference' => [
                'note_ar' => 'إعلان لينكدإن لا يشير إلى منشور، فلا صورة له.',
                'note_en' => 'This LinkedIn ad names no post, so it has no picture.',
            ],
            default => null,
        };
    }

    private function plain(mixed $value): ?string
    {
        return is_string($value) && trim($value) !== '' ? trim($value) : null;
    }

    /**
     * The cards of a carousel — and an honest answer when there are none to give.
     *
     * ## Why this is not «nice to have»
     *
     * The columns a creative is synced into are singular: one `asset_url`, one `headline`, one
     * `destination_url`. A five-card carousel poured into them KEEPS THE FIRST and drops the rest, and
     * every surface then renders a fifth of what ran with nothing on screen saying so. That is a wrong
     * answer, not a missing feature — a reader comparing «the carousel» against a video is comparing
     * one of its cards.
     *
     * ## Three states, not two
     *
     *   - `cards_reported: false` — the provider sent no breakdown. The single asset above is all
     *     there is to show, and the UI says that rather than implying the carousel has one card.
     *   - `cards_reported: true` with a list — the real cards, in the order they ran.
     *   - `cards_reported: true` with `[]` — it sent a breakdown and it was empty. Rare, and still not
     *     the same sentence as the first.
     *
     * Every URL goes through the SAME `safe()` guard as the creative's own asset. A card link is a
     * platform link and carries the same signed credentials; withholding the parent's and passing the
     * children's straight through would have made this method the leak.
     *
     * @return array{cards: list<array<string, mixed>>|null, cards_reported: bool, cards_withheld: int}
     */
    /**
     * The strongest media the ad's own cards carry, for an ad with no hero of its own.
     *
     * The FIRST usable card, not the best-looking one: the cards are ordered as the platform
     * delivers them, so the first is the one a person scrolling past actually sees. A card is usable
     * when at least one of its links survives the same credential guard the hero goes through —
     * `safe()` here is the identical call, so nothing reaches a reader through this path that would
     * be refused through the other.
     *
     * @return array{0: ?string, 1: ?string, 2: ?string} image, video, thumbnail
     */
    private function heroFromCards(ExternalCreative $creative): array
    {
        $raw = $creative->cards;

        if (! is_array($raw)) {
            return [null, null, null];
        }

        foreach ($raw as $card) {
            if (! is_array($card)) {
                continue;
            }

            $given = static fn (string $key): ?string => is_string($card[$key] ?? null) ? $card[$key] : null;

            $image = $this->cardStill($creative, $given('image_url')) ?? $this->cardStill($creative, $given('asset_url'));
            $video = $this->safe($given('video_url'));
            $thumb = $this->cardStill($creative, $given('thumbnail_url'));

            if ($image !== null || $video !== null || $thumb !== null) {
                return [$image, $video, $thumb];
            }
        }

        return [null, null, null];
    }

    private function cards(ExternalCreative $creative, string $state): array
    {
        $raw = $creative->cards;

        if (! is_array($raw)) {
            return ['cards' => null, 'cards_reported' => false, 'cards_withheld' => 0];
        }

        // A withheld or expired parent means every child link is withheld or expired too — they came
        // from the same response and carry the same credential.
        if ($state === 'withheld' || $state === 'expired') {
            return ['cards' => [], 'cards_reported' => true, 'cards_withheld' => count($raw)];
        }

        $cards = [];
        $withheld = 0;

        foreach (array_values($raw) as $index => $card) {
            if (! is_array($card)) {
                continue;
            }

            $given = static fn (string $key): ?string => is_string($card[$key] ?? null) ? $card[$key] : null;

            $image = $this->cardStill($creative, $given('image_url')) ?? $this->cardStill($creative, $given('asset_url'));
            $video = $this->safe($given('video_url'));
            $thumb = $this->cardStill($creative, $given('thumbnail_url'));

            $hadLink = $given('image_url') ?? $given('asset_url') ?? $given('video_url') ?? $given('thumbnail_url');

            if ($image === null && $video === null && $thumb === null && $hadLink !== null) {
                // It HAD a link and the guard refused it. Counted rather than dropped silently, so
                // «three of five cards are shown» is a sentence the page can actually say.
                $withheld++;

                continue;
            }

            $cards[] = [
                'index' => $index,
                'kind' => $video !== null ? 'video' : 'image',
                'image_url' => $image,
                'video_url' => $video,
                'thumbnail_url' => $thumb,
                /*
                 * Meta's carousel children carry `name` and `description` — the connector stores them
                 * under the platform's own words — and this read only `headline` and `body`, so every
                 * Meta card showed no copy although the sync had it. Either spelling is the card's copy.
                 */
                'headline' => $this->text($card['headline'] ?? null) ?? $this->text($card['name'] ?? null),
                'body' => $this->text($card['body'] ?? null) ?? $this->text($card['description'] ?? null),
                'cta' => $this->text($card['cta'] ?? null),
                'destination_url' => $this->text($card['destination_url'] ?? null),
            ];
        }

        return ['cards' => $cards, 'cards_reported' => true, 'cards_withheld' => $withheld];
    }

    /**
     * CREATIVE-PREVIEWS-001 — a card's still obeys the hero's rule: a short-lived platform grant is not drawn.
     *
     * A carousel card's link is a Meta `fbcdn` grant like the hero's. It is withheld (and counted, so the strip
     * can say how many it is not showing) rather than drawn as a frame that breaks once its `oe=` passes.
     */
    private function cardStill(ExternalCreative $creative, ?string $url): ?string
    {
        $safe = $this->safe($url);

        return CoverCache::hotlinkable($safe) ? $safe : null;
    }

    private function text(mixed $value): ?string
    {
        return is_string($value) && trim($value) !== '' ? trim($value) : null;
    }

    /**
     * The SHAPE of the frame this creative fills — CONTENT-PREVIEW-SHAPES-001.
     *
     * A story or a reel is 9:16. Shown in the square frame every preview used, it is letterboxed into
     * a third of the space or cropped through its own subject, and the reader is looking at a
     * different ad from the one that ran. The columns to answer this have been synced all along —
     * `width`, `height`, `aspect_ratio` — and no surface could see them, because the preview payload
     * did not carry the answer.
     *
     * Measured before it is parsed: real pixel dimensions are the provider's own measurement, while
     * `aspect_ratio` is a label somebody wrote. Null when neither is present, which is «the platform
     * did not say» — a frame then keeps the neutral shape it has always had rather than guessing tall.
     */
    private function aspect(ExternalCreative $creative): ?string
    {
        $w = (int) ($creative->width ?? 0);
        $h = (int) ($creative->height ?? 0);

        if ($w > 0 && $h > 0) {
            return $this->nameRatio($w / $h);
        }

        $label = trim((string) ($creative->aspect_ratio ?? ''));

        if (preg_match('/^(\d+(?:\.\d+)?)\s*[:x\/]\s*(\d+(?:\.\d+)?)$/i', $label, $m) === 1 && (float) $m[2] > 0) {
            return $this->nameRatio((float) $m[1] / (float) $m[2]);
        }

        return null;
    }

    /**
     * Where the line between «square» and the two others falls.
     *
     * A 15% band, so 4:5 (0.8) reads as vertical — Meta's most common feed portrait, and tall enough
     * that a square frame crops it — while 1:1 and the small rounding errors either side of it do not.
     */
    private function nameRatio(float $ratio): string
    {
        return match (true) {
            $ratio < 0.87 => 'vertical',
            $ratio > 1.15 => 'horizontal',
            default => 'square',
        };
    }

    /**
     * What this creative IS — delegated to `CreativeKind`, which the FILTER reads too.
     *
     * The rule used to live here alone, and `CreativeRows` had its own shorter version, so a Snapchat
     * row labelled `SNAP_AD` carrying a film rendered as «فيديو» on this card and was removed by the
     * Video filter. One rule, two spellings, a parity test over real provider formats.
     */
    private function kind(ExternalCreative $creative): string
    {
        return CreativeKind::of($creative);
    }

    /** True when the row HAS a link but every one of them was withheld for carrying a credential. */
    private function wasWithheld(ExternalCreative $creative): bool
    {
        /*
         * The ASSET links only — a share link is not something we were going to show.
         *
         * `preview_url` used to count here, so a row whose only link was a credentialed share link
         * reported «the platform's preview link carries a credential, so it is not shown» — which
         * tells the reader we are holding a picture back. We are not: there was never an asset on
         * that row, and «no asset was exposed» is the fact they need in order to stop waiting for one.
         */
        $links = array_filter([
            $creative->asset_url, $creative->video_url, $creative->thumbnail_url,
        ]);

        if ($links === []) {
            return false;
        }

        foreach ($links as $link) {
            if ($this->safe($link) !== null) {
                return false;
            }
        }

        return true;
    }

    /**
     * The URL, or null when it must not reach a browser.
     *
     * Withheld rather than stripped: removing a signature parameter from a signed URL leaves a link
     * that 403s, and a broken image with no explanation is worse than an honest refusal.
     */
    private function safe(?string $url): ?string
    {
        if ($url === null || trim($url) === '') {
            return null;
        }

        /*
         * An inline image is not a network request, and carries nothing to leak.
         *
         * `data:image/…` is how a self-contained asset travels — the demo library uses it so the
         * preview renders on a laptop with no credentials and no network. Restricted to `image/`
         * deliberately: an `<img>` will not execute a `data:text/html` payload, but nothing in this
         * product needs one, and the narrower rule is the one that stays true if the value is ever
         * rendered somewhere other than an `<img>`.
         */
        if (str_starts_with(strtolower($url), 'data:image/')) {
            return $url;
        }

        /*
         * A ROOT-RELATIVE path is ours, and it is the only portable way to store our own asset.
         *
         * AD-MEDIA-RECOVERY-001: the demo video was stored as an absolute URL built from `APP_URL` at
         * SEED time — «http://127.0.0.1:8000/demo/creative-sample.mp4». It plays only while a server
         * happens to be listening on that exact port, so every demo video died the moment the app ran
         * anywhere else, which is most of the time. A path resolves against whatever origin serves
         * the page and survives a port, a host and a deploy.
         *
         * `//host/path` is deliberately excluded: it looks relative and is protocol-relative, which
         * points at another origin entirely — exactly what the scheme check below exists to stop.
         */
        if (str_starts_with($url, '/') && ! str_starts_with($url, '//')) {
            return $url;
        }

        $scheme = strtolower((string) parse_url($url, PHP_URL_SCHEME));
        if (! in_array($scheme, ['http', 'https'], true)) {
            return null;
        }

        $query = (string) parse_url($url, PHP_URL_QUERY);
        if ($query !== '') {
            parse_str($query, $params);
            foreach (array_keys($params) as $name) {
                if (in_array(strtolower((string) $name), self::CREDENTIAL_PARAMS, true)) {
                    return null;
                }
            }
        }

        return $url;
    }
}
