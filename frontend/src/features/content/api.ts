import { deleteData, getData, postData } from '@/lib/api/client'

/**
 * §15 — the creative library, over one pipeline.
 *
 * These types mirror `CreativeAnalysisController`, which is the SAME controller the project-scoped
 * analysis and the report creative sections read. There used to be a second endpoint behind this
 * page with its own SQL; it coalesced missing metrics to `0`, so this page and Creative Analysis
 * could disagree about one creative and both look right. §15.17 treats that as an architectural
 * defect rather than a discrepancy, which is why there is exactly one shape here.
 *
 * ## `null` is not `0`
 *
 * Every metric is `number | null`, deliberately. A platform that does not report video completions
 * sends nothing, and a video nobody finished reports zero — the two must not render the same. Read
 * these with `reported` (below) or with an explicit `=== null`, never with `|| 0`, which collapses
 * exactly the distinction the backend went to the trouble of preserving.
 */

/**
 * One card of a carousel — its own picture, its own copy, its own destination.
 *
 * The optional fields are optional because a client link REMOVES them rather than blanking them: an
 * empty `headline` would tell the reader a headline exists and is being kept from them, which is a
 * different disclosure. Read them with `in` or `?.`, never with `?? ''`.
 */
export interface CreativeCardSlide {
  index: number
  kind: 'image' | 'video'
  image_url: string | null
  video_url: string | null
  thumbnail_url: string | null
  headline?: string | null
  body?: string | null
  cta?: string | null
  destination_url?: string | null
}

/** What the browser may load for a creative, and why when it may not. */
export interface CreativePreview {
  /** `available` renders; the other three explain themselves and never fabricate an image. */
  /**
   * AD-MEDIA-RECOVERY-001 — `never_fetched` is distinct from `unavailable` on purpose.
   *
   * `unavailable` is a fact about the PLATFORM: the ad was fetched and it exposed no asset.
   * `never_fetched` is a fact about US: the row was derived from ad-level performance and the ad
   * itself was never requested, so blaming the platform would send an operator to debug an
   * integration that is working.
   */
  /*
   * CONTENT-PREVIEW-SHAPES-001 — `shape_not_fetched` is the fifth, and it is about US.
   *
   * A collection ad's tiles live behind a call this product does not make yet. Reporting that as
   * `unavailable` — «the platform exposed no asset» — is a false accusation of exactly the kind
   * `never_fetched` was added to stop. Five states, five sentences.
   */
  /*
   * CREATIVE-PREVIEWS-001 — `cover_pending` and `cover_failed`: the platform gave a still and our copy of it
   * is not there yet, or could not be taken. Neither may draw the platform's short-lived link.
   */
  state: 'available' | 'withheld' | 'expired' | 'unavailable' | 'never_fetched' | 'shape_not_fetched' | 'cover_pending' | 'cover_failed'
  /**
   * CONTENT-PREVIEW-SHAPES-001 — the shapes a real ad takes, including the two that have no single
   * asset to show.
   *
   * `collection` is a hero over a grid of tiles; `catalog` is composed per product at delivery and
   * has no fixed creative at all. Both used to arrive as `other` and be rendered as a still or as
   * «no media», and neither is true of them.
   */
  kind: 'image' | 'video' | 'carousel' | 'collection' | 'catalog' | 'other'
  /**
   * The SHAPE of the frame this ad fills, measured from the provider's own dimensions.
   *
   * A story or a reel is 9:16, and shown in a square frame it is letterboxed into a third of the
   * space or cropped through its own subject — the reader is comparing a different ad from the one
   * that ran. Null is «the platform did not say», which is not «tall»: a frame with no answer keeps
   * the neutral shape it has always had rather than guessing.
   *
   * Optional, and it means the same thing as null. A browser can be a version ahead of the server it
   * is talking to, and «this build's payload has no aspect field» is the same fact as «the platform
   * did not say» — both leave the frame neutral, and neither is a reason to fail a render.
   */
  aspect?: 'vertical' | 'square' | 'horizontal' | null
  image_url: string | null
  video_url: string | null
  thumbnail_url: string | null
  expires_at: string | null
  note_ar: string | null
  note_en: string | null
  /**
   * A carousel's cards. `null` means the provider sent no breakdown — NOT that there are none.
   *
   * The distinction is the whole point: a five-card carousel synced into the singular columns keeps
   * its first card, and a UI that could not tell the two apart would render a fifth of what ran with
   * nothing on screen saying so.
   */
  cards?: CreativeCardSlide[] | null
  cards_reported?: boolean
  /** Cards whose link was refused for carrying a credential — counted, so «3 of 5» is sayable. */
  cards_withheld?: number
  /**
   * OPENAI-CHAT-CARD-TEXT-001 — the ad's own title and body, for a chat card whose image the platform
   * will not give back. Null for every other creative. It never stands in for the picture: the state
   * stays `unavailable`.
   */
  text?: { headline: string | null; body: string | null } | null
  /** CREATIVE-PREVIEWS-001 — the state of OUR copy of the cover; optional for an older server's payload. */
  cover?: { state: 'cached' | 'pending' | 'none' | 'failed'; reason: string | null } | null
  /** Set only on a client link: whether the reader may zoom, and whether the asset may be downloaded. */
  can_zoom?: boolean
  /** META-WATCH-ON-PLATFORM-001 — the platform's own shareable preview of the ad (Meta only); a page, never drawn. */
  watch_url?: string | null
  /**
   * MEDIA-PLATFORM-EMBED-001 — the platform's own embed player for a public post (a TikTok Spark ad, a Google YouTube video).
   * Played where we hold no film, and taken over to when our film will not play. Null when the platform has none.
   */
  embed_url?: string | null
  can_download?: boolean
}

export interface CreativeMetrics {
  spend: number | null
  impressions: number | null
  clicks: number | null
  conversions: number | null
  revenue: number | null
  video_views: number | null
  video_p25: number | null
  video_p50: number | null
  video_p75: number | null
  video_p100: number | null
  frequency: number | null
  ctr: number | null
  cpc: number | null
  cpm: number | null
  cpa: number | null
  roas: number | null
  conversion_rate: number | null
  view_rate: number | null
  completion_rate: number | null
  active_days: number | null
  /** Which keys the provider actually sent. A key that is `false` here is «Not Provided», not zero. */
  reported: Record<string, boolean>
  /**
   * CONTENT-RESULT-AVAILABILITY-001 — WHY a result metric is or is not answerable.
   *
   * `reported` answers «did a value arrive», which is the right question for a null column and the
   * wrong one for a provider that answers every question it is asked. A platform asked for
   * purchases on an account that measures none returns a zero, and a zero and a «—» are different
   * claims about somebody's advertising. Present only for the RESULT metrics a provider can answer
   * that way; a key with no entry keeps the older reading exactly as before.
   */
  availability?: Record<string, import('./metrics').ResultAvailability>
  /*
   * CREATIVE-MONEY-TRUTH-001 — the withheld half of the money, which this type used to deny.
   *
   * `CreativeMetrics` declared the converted columns and an index signature admitting only numbers,
   * booleans and `reported`. The backend has emitted these six alongside them since
   * CREATIVE-MONEY-TRUTH-001, and `readMoney` reads exactly them — so every money call site had to
   * launder the object through `as never` or `as MoneyTotals` to get past a type that said the
   * fields could not exist. A cast is not a contract: it silenced the one check that would have
   * caught a surface reading the converted column alone, which is the defect this whole family of
   * rows keeps being about.
   *
   * `money_original_currency` is why the index signature needed widening: it is a STRING, the only
   * non-numeric figure in the bag, and the reader refuses to name a currency unless
   * `money_original_currencies` is exactly 1.
   */
  spend_original?: number | null
  revenue_original?: number | null
  spend_withheld_rows?: number | null
  revenue_withheld_rows?: number | null
  money_original_currency?: string | null
  money_original_currencies?: number | null
  /*
   * Widened once more for `availability`, for the same reason `money_original_currency` widened it:
   * the index signature has to admit every shape the bag actually carries, or a real field has to
   * be cast past the one check that would catch a surface reading it wrongly.
   */
  [key: string]: number | string | null | boolean | Record<string, boolean> | Record<string, string> | undefined
}

export type FatigueStatus = 'improving' | 'stable' | 'watch' | 'fatigued' | 'insufficient_data'

export interface CreativeFatigue {
  status: FatigueStatus
  /** The signals that produced the verdict — never a single fixed rule, and never empty. */
  signals: Array<{ metric: string; direction: string; change: number | null }>
  reason_ar: string
  reason_en: string
}

export interface CreativeCard {
  id: string
  name: string
  /** The PROVIDER's own token — `story_ad`, `collection_dynamic`, `text` — not a reader's word. */
  format: string
  /**
   * CREATIVE-GRAIN-TRUTH-001 — the campaign sold and no creative under it did.
   *
   * True when the platform reported results for this creative's campaign and attributed none of
   * them to any creative beneath it. The result metrics are then absent from `headline_metrics`
   * rather than present as zeros, and the surface says why.
   */
  results_not_attributable?: boolean
  /**
   * What the creative IS, from `CreativeKind` — the same answer the filter and the badge use.
   *
   * Optional because older payloads and a client report's boundary do not carry it; every labeller
   * treats an absent kind the same as an unknown one and says «غير مصنّف» rather than a raw token.
   */
  kind?: string | null
  provider: string
  status: string
  campaign_id: string | null
  campaign_name: string | null
  /**
   * CONTENT-BROWSER-PARITY-001 — WHICH ad account ran this.
   *
   * A project reads more than one, and «which of ours was this on» was a question the library could
   * not answer: two creatives with the same name under two accounts were indistinguishable. It is
   * also the axis ACCOUNT-SCOPE-ISOLATION-001 is about, and a reader who cannot see it cannot check
   * the isolation they are being promised.
   *
   * Null where the creative carries no external campaign yet, which is a real state — a creative can
   * be imported before its campaign is linked. Optional because older payloads do not send it.
   */
  ad_account?: { id: string; name: string } | null
  /** The two rungs between the campaign and the creative — the dashboard's drill-down needs both. */
  ad_set_id: string | null
  /**
   * CREATIVE-FRONTEND-ADS-001 — every ad running this creative.
   *
   * The singular `ad_id` that used to sit here is gone. It read a column the importer rewrites on
   * every upsert, so it named whichever ad was imported last: on the live Snapchat account four ads
   * share each creative, and a card built from it pointed at one of four while looking definite.
   * `external_ads.creative_id` is the canonical relation, and it is the only one now.
   */
  /*
   * Optional because the payloads are. `CreativePresenter` sends it, and a row that reached this
   * type through a client report's boundary or an older snapshot does not — which is how a dialog
   * reading `creative.ads.length` took a whole page down the first time a new surface opened it.
   */
  ads?: CreativeAd[]
  preview: CreativePreview
  aspect_ratio: string | null
  duration_seconds: number | null
  width: number | null
  height: number | null
  file_size: number | null
  grouped: boolean
  /** The group itself, not only that there is one — «best platform» is a per-group question. */
  group_id: string | null
  is_demo: boolean
  freshness: {
    last_synced_at: string | null
    source_updated_at: string | null
    first_seen_at: string | null
    last_active_at: string | null
  }
  objective: string | null
  path: string
  /** The metrics this creative is judged on, chosen by its objective — never a fixed KPI set. */
  headline_metrics: string[]
  metrics: CreativeMetrics | null
  /**
   * Whether this creative's AD delivered in the window — a fact about the AD, never a figure.
   *
   * It decides which sentence an empty card gets: a creative whose ad ran while the platform named
   * no creative-level figures did not «fail to run», and saying so is false in the direction that
   * costs money. No ad metric is copied onto the creative anywhere (CONTENT-AD-DELIVERED-001).
   */
  ad_delivered: boolean
  fatigue: CreativeFatigue
}

export interface LibraryFilterOptions {
  providers: string[]
  formats: string[]
  statuses: string[]
  campaigns: Array<{ id: string; name: string; objective: string | null }>
  ad_sets: string[]
  /** Labelled, because a select of provider ids is not a control somebody can use. */
  ads: Array<{ value: string; label: string }>
  /** Every shape the product can name, with how many rows each reaches under the other filters. */
  kinds: Array<{ key: string; count: number }>
  /**
   * The five PRODUCT objectives, each with what it can reach under the other filters.
   *
   * This was `string[]` of RAW provider objectives, so the picker offered «التحويلات» beside
   * «المبيعات» as if a reader had to choose between a conversion and a sale — and «المبيعات» narrowed
   * to the single raw value, silently excluding every conversions campaign. Analytics has used the
   * canonical five since ANALYTICS-OBJECTIVE-SYSTEM-001; this is Content catching up.
   */
  objectives: Array<{ key: string; count: number }>
  /**
   * `paths` is GONE, not empty.
   *
   * «المسار التسويقي» was a second primary control over the same server axis — it never filtered
   * anything itself, it expanded into objectives. The key is absent so a control built from it cannot
   * render at all, rather than rendering empty and reading as «this account has no paths».
   */
  projects: Array<{ id: string; name: string; client_id: string | null }>
  clients: Array<{ id: string; name: string }>
  health: FatigueStatus[]
}

/** One ad placing a creative. The id is the address; the name is what a person recognises. */
export interface CreativeAd {
  id: string
  external_id: string
  name: string | null
  status: string | null
  external_ad_set_id: string | null
  external_campaign_id: string | null
}

export interface LibraryPage {
  creatives: CreativeCard[]
  page: number
  per_page: number
  total: number
  period: { from: string; to: string }
  /**
   * CREATIVE-MONEY-TRUTH-001 — what the money on these cards is in.
   *
   * Null when the reach spans projects reporting in different currencies, or when the pipeline has
   * recorded nothing to convert into yet. The card then refuses the figure rather than labelling it.
   */
  currency: string | null
  /**
   * CONTENT-KPI-TOTALS-001 — the headline figures for the FILTERED library, not for this page.
   *
   * `null` when the scope holds no reported day at all, which is a different fact from every figure
   * being zero — the strip says «not reported» rather than drawing a row of zeros over an account
   * that has never sent one. Shaped exactly like a card's `metrics`, by the same server reader, so
   * the strip and the cards under it cannot derive a rate differently.
   */
  totals: CreativeMetrics | null
  /**
   * CONTENT-STATE-SEMANTICS-001 — why an empty card is empty, keyed by provider.
   *
   * Written by the sync at the moment it knew, because an absent metrics object looks identical
   * whether the platform was never asked, the request failed, or the creative did not run.
   */
  metrics_availability: Record<string, import('./availability').MetricsAvailability>
  /**
   * CONTENT-OBJECTIVE-SORT-001 — the order the server actually applied, and where it came from.
   *
   * `metric` is the column the automatic sort ranked by; `objective` is the one it read that from, or
   * null where the filter named none or several and the order fell back to spend. Stated rather than
   * inferred, because an order a reader cannot account for is indistinguishable from a bug — which is
   * the reason this field exists at all.
   */
  sort?: { applied: string; metric: string; objective: string | null }
  filters: LibraryFilterOptions
}

/** Everything the library can be narrowed by (§15.2). Empty axes are omitted, never sent as `[]`. */
export interface LibraryQuery {
  from?: string
  to?: string
  page?: number
  per_page?: number
  sort?: string
  search?: string
  client_ids?: string[]
  project_ids?: string[]
  providers?: string[]
  campaign_ids?: string[]
  ad_set_ids?: string[]
  ad_ids?: string[]
  objectives?: string[]
  paths?: string[]
  kinds?: string[]
  statuses?: string[]
  health?: string
  /** CONTENT-FORMAT-COMPARISON-001 — one page of a format's creatives, for the comparison's drill-down. */
  creative_ids?: string[]
}

/**
 * An axis nobody touched is LEFT OUT rather than sent empty.
 *
 * `?providers[]=` and no `providers` at all mean different things to a fail-closed backend — absent
 * is «no bound», and an empty list is reserved for «this narrowed to nothing». Sending `[]` for an
 * untouched filter is how a bound quietly becomes «everything».
 */
export function libraryQueryString(query: LibraryQuery): string {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue

    if (Array.isArray(value)) {
      if (value.length === 0) continue
      for (const item of value) params.append(`${key}[]`, String(item))
    } else {
      params.append(key, String(value))
    }
  }

  const qs = params.toString()
  return qs === '' ? '' : `?${qs}`
}

/**
 * The library across everything the caller may reach, or pinned to one project.
 *
 * The ceiling is the membership's either way — the project id narrows, it never widens, and a
 * project outside the caller's clients is refused rather than answered emptily.
 */
export const listCreatives = (query: LibraryQuery, projectId?: string | null) =>
  getData<LibraryPage>(
    `${projectId ? `/projects/${projectId}/creatives` : '/creatives'}${libraryQueryString(query)}`,
  )

/**
 * ANALYTICS-DIFFERENTIATION-001 — the content READING that sits above the ranked table.
 *
 * The table answers «which ad won». This answers «what kind of content earns its money here», which
 * is the only content question whose answer transfers to the next brief.
 *
 * `refusal` is the load-bearing field: this block declines rather than inventing a comparison, and
 * every one of its reasons is a true statement about the account — one format ran, one asset cannot
 * speak for a category, no metric was reported by both sides.
 */
export interface FormatRow {
  format: string
  value: number
  /** Null where the money contract withheld the figure — never read as zero. */
  spend: number | null
  creatives: number
}

export interface ContentIntelligence {
  metric: string | null
  lower_is_better: boolean
  objective: string | null
  formats: FormatRow[]
  best: string | null
  worst: string | null
  /** Null when any format withheld its spend: a share over an incomplete total overstates itself. */
  share_of_spend_not_on_the_leading_format: number | null
  /** WHICH silence left it absent — «nobody reports spend here» is not «a format withheld it». */
  why_no_spend_share: string | null
  too_few_to_speak_for_their_format: { format: string; creatives: number }[]
  refusal: string | null
}

export interface ContentIntelligencePayload {
  period: { from: string; to: string }
  /** How many creatives the reading actually spans — the whole filtered set, never one page. */
  creatives_read: number
  currency: string | null
  by_format: ContentIntelligence
}

/**
 * CREATIVE-FORMAT-INTELLIGENCE-001 — the canonical answer, for a scope anybody can reproduce.
 *
 * `contentIntelligence` above answers the LIBRARY's question: whatever the operator has filtered to.
 * That is the screen's state rather than a scope, so a dashboard, a campaign page and a client's
 * report each reading it would get their own answer about the same advertiser. This takes the scope
 * explicitly and every surface reads it, so only the DEPTH drawn may differ, never the figures.
 */
export interface FormatIntelligencePayload {
  period: { from: string; to: string }
  scope: { project_id: string; external_account_id: string | null; campaign_id: string | null }
  /** The ad accounts this answer is about — the axis a project rollup is drilled into. */
  accounts: Array<{ id: string; name: string; provider: string }>
  /**
   * What the spend figures are denominated in — a money figure without one is a count.
   *
   * Null when the project's rows disagree about it, and the surface then prints the amount BARE
   * rather than under a guessed symbol. That is the money contract's own rule, applied here so this
   * module cannot be the place that breaks it.
   */
  currency?: string | null
  /**
   * The evidence base, per format. Stated because «90% of spend on video» reads as «video is 90%
   * better» until the reader knows how many creatives stood behind each format.
   */
  coverage: Record<string, { creatives: number; with_metrics: number; without_metrics: number }>
  /**
   * Every format group, not only the two being ranked — a reader deciding what to commission needs
   * to see the money already sitting somewhere else. `share` is null, never 0, where any format
   * withheld its spend: a proportion over an incomplete denominator overstates itself.
   */
  spend_mix: {
    formats: Array<{ format: string; spend: number | null; share: number | null }>
    total: number | null
    complete: boolean
  }
  /**
   * Is the leading format's advantage STRENGTHENING or decaying?
   *
   * The same metric the verdict was decided on, read over BUCKETS rather than days: a daily ratio
   * over a handful of creatives is noise wearing the shape of a trend, and a reader shown that line
   * acts on weather. A bucket a format could not answer is `null` — a gap in the line, never a zero,
   * because a missing point drawn at zero reads as a collapse.
   */
  trend?: {
    metric: string | null
    lower_is_better: boolean
    points: Array<{ from: string; to: string } & Record<string, string | number | null>>
  } | null
  /** One comparison per objective family — incompatible jobs are split, never ranked together. */
  objectives: Array<{
    family: string
    label: { ar: string; en: string }
    comparison: ContentIntelligence
    evidence: 'high' | 'moderate' | 'insufficient'
  }>
}

export const formatIntelligence = (
  projectId: string,
  query: { from?: string; to?: string; external_account_id?: string | null; campaign_id?: string | null } = {},
) => {
  const params = new URLSearchParams()
  if (query.from) params.set('from', query.from)
  if (query.to) params.set('to', query.to)
  if (query.external_account_id) params.set('external_account_id', query.external_account_id)
  if (query.campaign_id) params.set('campaign_id', query.campaign_id)
  const qs = params.toString()

  return getData<FormatIntelligencePayload>(
    `/projects/${projectId}/creatives/format-intelligence${qs === '' ? '' : `?${qs}`}`,
  )
}

/**
 * CONTENT-FORMAT-COMPARISON-001 — «مقارنة أنواع المحتوى», one comparison per objective family.
 *
 * Every figure is the canonical creative reader's: `null` is «not reported» or «withheld», never zero; ratios are pooled
 * on the server; the winner is the one ranker's on a cost per result (never ROAS) and absent with a reason when the
 * formats cannot be compared. A client's copy arrives with every money field nulled and `spend_hidden: true`.
 */
export interface FormatComparisonCreative {
  id: string
  name: string
  token: string | null
  spend: number | null
  results: number | null
  cost_per_result: number | null
  ctr: number | null
  impressions: number | null
  clicks: number | null
  results_not_attributable: boolean
}

export interface FormatComparisonFigures {
  spend: number | null
  results: number | null
  cost_per_result: number | null
  ctr: number | null
  cpm: number | null
  cpc: number | null
  conversion_rate: number | null
  roas: number | null
  impressions: number | null
  clicks: number | null
}

export interface FormatComparisonRow extends FormatComparisonFigures {
  /** A `CreativeKind` or `unclassified` — named through `creativeKindLabel`, never printed raw. */
  format: string
  /** The platform tokens behind the unclassified slice, labelled as the platform's own. */
  tokens: Array<{ token: string; creatives: number }>
  creatives: number
  creatives_with_metrics: number
  spend_withheld: boolean
  spend_original: number | null
  original_currency: string | null
  results_partial: boolean
  revenue: number | null
  share_of_spend: number | null
  share_of_results: number | null
  small_sample: boolean
  small_sample_reason: string | null
  creative_list: FormatComparisonCreative[]
  creative_list_total: number
  previous: Partial<FormatComparisonFigures> | null
}

export interface FormatComparisonObjective {
  family: string
  label: { ar: string; en: string }
  result_metric: string | null
  cost_metric: string | null
  lower_is_better: boolean | null
  totals: { creatives: number; spend: number | null; results: number | null; cost_per_result: number | null }
  coverage: { spend_known_share: number | null; results_known_share: number | null }
  reconciles: boolean | null
  formats: FormatComparisonRow[]
  winner: { format: string; metric: string; value: number | null } | null
  winner_refusal: string | null
  trend: {
    metric: string | null
    result: string | null
    points: Array<{ from: string; to: string; formats: Record<string, { results: number | null; cost_per_result: number | null }> }>
  } | null
}

export interface FormatComparisonPayload {
  period: { from: string; to: string }
  previous_period: { from: string; to: string }
  currency: string | null
  spend_hidden?: boolean
  totals: { creatives: number; creatives_with_metrics: number; spend: number | null; reconciles: boolean | null }
  coverage: { creatives_total: number; creatives_known: number; spend_known_share: number | null }
  objectives: FormatComparisonObjective[]
  sample_rule: { minimum_creatives: number; material_share: number }
  /** REPORT-FORMAT-COMPARE-TABLE-001 — a report's ONE table (server-built): a column per type, a row per KPI of the report. */
  table?: FormatComparisonTable | null
  /**
   * RECONCILIATION-001 — the scope's own total of a count, and what its creatives carry of it. The rest is reported at the campaign and no
   * creative carries it: the board draws it as its own row so the types and that row add up to the report's total. Null where the reader
   * chose content by hand (no whole to add up to); a key the report did not choose arrives as null.
   */
  reconciliation?: Record<string, { total: number; attributed: number; remainder: number } | null> | null
}

export interface FormatComparisonTable {
  rows: string[]
  formats: Array<{ format: string; creatives: number; small_sample: boolean }>
  /** KPI → type → figure. A row a later redaction removed arrives as null. */
  cells: Record<string, Record<string, number | null> | null>
  better: Record<string, 'higher' | 'lower'>
  labels: Record<string, { ar: string; en: string }>
  kinds: Record<string, 'money' | 'rate' | 'multiplier' | 'ratio' | 'count'>
  verdict_order: string[]
}

export const formatComparison = (
  projectId: string,
  query: { from?: string; to?: string; providers?: string[]; campaign_ids?: string[] } = {},
) => getData<FormatComparisonPayload>(`/projects/${projectId}/creatives/format-comparison${libraryQueryString(query)}`)

/**
 * `objective` chooses which metric the comparison is DECIDED on — it does not narrow the set.
 *
 * It is singular, and deliberately not the plural `objectives` the library filters by: a verdict has
 * one metric, so it is sent only when the reader has pinned exactly one objective. With several
 * selected there is no single campaign purpose to judge against, and the server falls back to the
 * metrics true of every campaign whatever it was bought to do.
 */
export const contentIntelligence = (
  query: LibraryQuery & { objective?: string },
  projectId: string,
) =>
  getData<ContentIntelligencePayload>(
    `/projects/${projectId}/creatives/content-intelligence${libraryQueryString(query)}`,
  )

/**
 * §15.6 — one stage of a creative's funnel, as the platform reported it.
 *
 * A stage the provider never sent is NOT in `stages`; it is named in `missing` instead. So this list
 * is never padded with zeroes, and a four-step funnel means four steps were reported rather than
 * three of them having failed.
 */
export interface FunnelStage {
  key: string
  label_ar: string
  label_en: string
  count: number | null
  /** The step above this one IN THIS FUNNEL — not the step above it in theory. */
  from_stage: string | null
  rate_from_previous: number | null
  cost_per: number | null
  /** True on a client link that withholds spend: the cost is absent, not zero. */
  cost_hidden?: boolean
  source: string
}

export interface CreativeFunnelShape {
  stages: FunnelStage[]
  missing: Array<{ key: string; label_ar: string; label_en: string }>
  source: string
}

/** §15.10's findings, for one creative. Every field is evidence for the sentence it carries. */
export interface CreativeInsight {
  /**
   * The identity of this FINDING — the rule plus the creative it is about.
   *
   * `key` alone is the RULE, and one rule fires once per creative, so a list spanning an account
   * holds many items with the same `key`. Keying a list on it drops findings silently while the
   * total beside them stays honest.
   */
  id: string
  key: string
  severity: 'warning' | 'opportunity' | 'positive'
  comparison: 'previous_period' | 'peers'
  title_ar: string
  title_en: string
  detail_ar: string
  detail_en: string
  action_ar?: string
  action_en?: string
  supporting_metrics: Record<string, number>
  previous_metrics: Record<string, number> | null
  movement: { metric: string; current: number | null; previous: number | null; change: number | null } | null
  confidence: 'high' | 'medium' | 'insufficient_data'
  creative_id: string | null
  creative_name: string | null
  objective: string | null
  path: string | null
  provider: string | null
  campaign_name: string | null
  period: { from: string; to: string; days: number }
  previous_period: { from: string; to: string }
  /** `rules` today. A model-written insight cannot arrive undeclared. */
  generated_by: string
  needs_human_review: boolean
  fatigue_signals?: string[]
}

export interface CreativeDetail {
  creative: CreativeCard & {
    copy: { body: string | null; headline: string | null; description: string | null; cta: string | null }
    dimensions: { width: number | null; height: number | null; aspect_ratio: string | null; file_size: number | null }
    destination_url: string | null
    external_ids: { creative: string; ad_set: string | null; campaign: string | null }
    /** SNAP-OCT26-AI-MEDIA-DECLARATION — only what the platform stated; `declared: false` is «not declared», never «not AI». */
    ai_media?: { declared: boolean; source: string | null; label_ar: string | null; label_en: string | null }
  }
  period: { from: string; to: string; days: number }
  previous_period: { from: string; to: string }
  metrics: CreativeMetrics | null
  previous: CreativeMetrics | null
  headline_metrics: string[]
  path: string
  fatigue: CreativeFatigue
  funnel: CreativeFunnelShape
  /**
   * CONTENT-VIDEO-RETENTION-001 — where people stopped watching.
   *
   * The same shape as `funnel` and a different question: these quartiles NEST, so a tapering chart is
   * a true claim about them. `stages: []` is an image creative — a surface renders nothing rather
   * than an empty chart — and `undefined` is a server that does not send it yet.
   */
  video_retention?: CreativeFunnelShape
  trend: Array<Record<string, number | string | null>>
  weekly: Array<Record<string, number | string | null>>
  by_platform: Array<{ creative_id: string; provider: string; metrics: CreativeMetrics | null; source: string }>
  by_campaign: Array<Record<string, unknown>>
  peers: Record<string, number | null> | null
  group: Record<string, unknown> | null
  insights: {
    items: CreativeInsight[]
    total: number
    /** What the peer half of the analysis was actually taken against — stated, never assumed. */
    compared_against: { path: string; creatives: number; capped: boolean; cap: number }
  }
  attribution: { source: string; note_ar: string; note_en: string }
  /** What the pipeline normalised INTO. Null when the project has no daily rows yet. */
  currency: string | null
  timezone: string | null
  project_id: string
}

export const getCreative = (projectId: string, creativeId: string, window: { from?: string; to?: string }) =>
  getData<CreativeDetail>(
    `/projects/${projectId}/creatives/${creativeId}${libraryQueryString(window)}`,
  )

/**
 * The detail page's own address — no project id (§15.6).
 *
 * A library card does not carry a project id, so a page that needed one could not be linked to from
 * the page that lists them. The ceiling is the caller's membership either way, and a creative
 * outside it answers 404 rather than 403 — a 403 would confirm the id exists and is someone else's.
 */
export const getCreativeInReach = (creativeId: string, window: { from?: string; to?: string }) =>
  getData<CreativeDetail>(`/creatives/${creativeId}${libraryQueryString(window)}`)

/**
 * §15.8, §15.13 — the same asset on more than one platform.
 *
 * `mixed_objectives` is the field that keeps this honest. Spend and impressions add across
 * platforms; CPA and ROAS do not add across OBJECTIVES, so a group holding an awareness cut and a
 * sales cut of one film carries an empty `headline_metrics` and a stated reason instead of a blended
 * figure that answers neither question.
 */
export interface CreativeGroupSummary {
  id: string
  name: string
  /** Ordered by how much it proves: a hash is evidence, a person's judgement is a decision. */
  method: string
  confirmed: boolean
  confirmed_at: string | null
  project_id: string
  creative_count: number
  providers: string[]
  objectives: string[]
  paths: string[]
  objective: string | null
  mixed_objectives: boolean
  /** Empty exactly when the members disagree about the objective — never a fallback KPI set. */
  headline_metrics: string[]
  metrics: CreativeMetrics | null
  mixed_reason_ar: string | null
  mixed_reason_en: string | null
}

export interface CreativeGroupAuditEntry {
  id: string
  action: string
  at: string | null
  actor: string | null
  creative_ids: string[]
  group_dissolved: boolean
}

export interface CreativeGroupDetail extends CreativeGroupSummary {
  members: CreativeCard[]
  by_platform: Array<{
    provider: string
    creative_count: number
    creative_ids: string[]
    metrics: CreativeMetrics | null
  }>
  period: { from: string; to: string }
  /** What this group's money is in — null when its members report in different currencies. */
  currency: string | null
  audit: CreativeGroupAuditEntry[]
}

export interface CreativeGroupsPage {
  groups: CreativeGroupSummary[]
  page: number
  per_page: number
  total: number
  period: { from: string; to: string }
  /** A group's money is no more self-describing than a creative's — see `LibraryPage`. */
  currency: string | null
}

export const listCreativeGroups = (query: LibraryQuery) =>
  getData<CreativeGroupsPage>(`/creatives/groups${libraryQueryString(query)}`)

export const getCreativeGroup = (groupId: string, window: { from?: string; to?: string }) =>
  getData<CreativeGroupDetail>(`/creatives/groups/${groupId}${libraryQueryString(window)}`)

/**
 * Merge a selection into one asset.
 *
 * No project id: the library spans projects and a card does not carry one, so the backend derives
 * the project from the selection — and refuses a selection that spans two, because a group is one
 * asset and one asset cannot belong to two clients' books.
 */
export const groupCreatives = (creativeIds: string[], name?: string) =>
  postData<{ id: string; name: string; method: string; creative_ids: string[] }>('/creatives/group', {
    creative_ids: creativeIds,
    ...(name ? { name } : {}),
  })

export const ungroupCreative = (creativeId: string) =>
  deleteData<{ creative_id: string; group_dissolved: boolean }>(`/creatives/${creativeId}/group`)

export interface CreativeComparison {
  creatives: CreativeCard[]
  /** Per-metric winners only. There is deliberately no overall winner in this shape. */
  winners: Record<string, string | null>
  /**
   * Null when the compared creatives report in different currencies — the caller supplies the ids
   * here, so that is reachable. Money is then refused rather than presented as a contest.
   */
  currency: string | null
  comparable: boolean
  reason_ar: string | null
  reason_en: string | null
}

/**
 * Compared across the caller's reach, not within one project.
 *
 * The library spans projects, so a selection legitimately can too. The ids are still filtered by the
 * membership ceiling on the way in — a comparison is the one call where a list of ids arrives
 * straight from a browser, and an id outside the caller's clients is dropped rather than trusted
 * because it was asked for.
 */
export const compareCreatives = (
  creativeIds: string[],
  window: { from?: string; to?: string },
  projectId?: string | null,
) =>
  postData<CreativeComparison>(
    `${projectId ? `/projects/${projectId}/creatives` : '/creatives'}/compare${libraryQueryString(window)}`,
    { creative_ids: creativeIds },
  )
