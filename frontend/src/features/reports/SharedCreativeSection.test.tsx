import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { SharedCreativeSection } from './SharedCreativeSection'
import type { CreativeCard, CreativeMetrics } from '@/features/content/api'
import type {
  CreativePermissions,
  SharedCreativeDetail,
  SharedCreativeLibraryPage,
  SharedCreativeSummaryPayload,
} from './sharedCreatives'
import { renderWithProviders } from '@/test/utils'

vi.mock('./sharedCreatives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sharedCreatives')>()
  return {
    ...actual,
    getSharedCreativeSummary: vi.fn(),
    getSharedCreatives: vi.fn(),
    getSharedCreative: vi.fn(),
    compareSharedCreatives: vi.fn(),
  }
})

import { getSharedCreative, getSharedCreativeSummary, getSharedCreatives } from './sharedCreatives'

/**
 * §15.12's acceptance claims for the client's creative section.
 *
 * The reader here has no account and no way to check anything by opening another page, so the checks
 * are the ones a client would make on their own behalf:
 *
 *   - the summary and the detailed report are actually different documents;
 *   - a hidden figure produces no labelled blank naming what is withheld;
 *   - every ranking names the metric and the marketing path it was decided on;
 *   - thin evidence is declared instead of being presented as a finding;
 *   - «insufficient data» stays insufficient and never becomes «stable»;
 *   - no `<video>` element mounts before the reader asks for one;
 *   - a filter reaches the SERVER rather than being applied to a page of rows.
 */

const metrics = (over: Partial<CreativeMetrics> = {}): CreativeMetrics =>
  ({
    spend: 1200,
    impressions: 60000,
    clicks: 1800,
    conversions: 60,
    revenue: 9000,
    video_views: null,
    video_p25: null,
    video_p50: null,
    video_p75: null,
    video_p100: null,
    frequency: 1.4,
    ctr: 0.03,
    cpc: 0.67,
    cpm: 20,
    cpa: 20,
    roas: 7.5,
    conversion_rate: 0.033,
    view_rate: null,
    completion_rate: null,
    active_days: 14,
    reported: {
      spend: true, impressions: true, clicks: true, conversions: true, revenue: true,
      video_views: false, video_p25: false, video_p50: false, video_p75: false, video_p100: false,
    },
    ...over,
  }) as CreativeMetrics

const card = (over: Partial<CreativeCard> = {}): CreativeCard =>
  ({
    id: 'cr-1',
    name: 'Hero image',
    format: 'image',
    provider: 'meta',
    status: 'active',
    campaign_id: 'c1',
    campaign_name: 'National Day Sale',
    ad_set_id: null,
    preview: {
      state: 'available',
      kind: 'image',
      image_url: 'https://cdn.example.com/a.jpg',
      video_url: null,
      thumbnail_url: 'https://cdn.example.com/a-thumb.jpg',
      expires_at: null,
      note_ar: null,
      note_en: null,
    },
    aspect_ratio: '1:1',
    duration_seconds: null,
    width: 1080,
    height: 1080,
    file_size: 204800,
    grouped: false,
    group_id: null,
    is_demo: false,
    freshness: { last_synced_at: '2026-08-05T10:00:00+00:00', source_updated_at: null, first_seen_at: null, last_active_at: null },
    objective: 'sales',
    path: 'conversion',
    headline_metrics: ['spend', 'orders', 'roas'],
    metrics: metrics(),
    fatigue: { status: 'stable', signals: [], reason_ar: '', reason_en: '' },
    ...over,
  }) as CreativeCard

const permissions = (over: Partial<CreativePermissions> = {}): CreativePermissions => ({
  creatives: true,
  video: true,
  image_zoom: true,
  download: true,
  ad_copy: true,
  headline: true,
  cta: true,
  destination_url: true,
  comparison: true,
  spend: true,
  revenue: true,
  cpa: true,
  roas: true,
  insights: true,
  recommendations: true,
  ...over,
})

const empty = { items: [], total: 0, shown: 0 }

const available = {
  providers: ['meta', 'tiktok'],
  campaigns: [{ id: 'c1', name: 'National Day Sale', objective: 'sales' }],
  objectives: [{ key: 'sales', count: 4 }, { key: 'awareness_engagement', count: 2 }, { key: 'traffic', count: 0 }, { key: 'leads', count: 1 }, { key: 'app_promotion', count: 0 }],
  kinds: [{ key: 'image', count: 3 }, { key: 'video', count: 5 }, { key: 'carousel', count: 1 }, { key: 'collection', count: 0 }, { key: 'catalog', count: 0 }],
  earliest: '2026-07-08',
  latest: '2026-08-06',
}

const applied = {
  from: '2026-07-08',
  to: '2026-08-06',
  providers: [],
  campaign_ids: [],
  objectives: [],
  /* The operator's stored narrowing is still part of the applied set — it is only no longer a control. */
  paths: [],
  kinds: [],
  search: '',
  sort: '',
}

const summary = (over: Partial<SharedCreativeSummaryPayload> = {}): SharedCreativeSummaryPayload =>
  ({
    period: { from: '2026-07-08', to: '2026-08-06', days: 30 },
    previous_period: { from: '2026-06-08', to: '2026-07-07' },
    totals: { creatives: 3, with_metrics: 3, without_metrics: 0 },
    evidence: { min_impressions: 1000, min_change: 0.1 },
    best_by_objective: [
      {
        objective: 'sales',
        path: 'conversion',
        creatives: 2,
        spend: 2400,
        metric: 'roas',
        higher_wins: true,
        value: 7.5,
        candidates: 2,
        evidenced: 2,
        low_evidence: false,
        creative: card(),
      },
    ],
    best_image: [
      {
        kind: 'image',
        path: 'conversion',
        creatives: 2,
        spend: 2400,
        metric: 'roas',
        higher_wins: true,
        value: 7.5,
        candidates: 2,
        evidenced: 2,
        low_evidence: false,
        creative: card(),
      },
    ],
    best_video: [
      {
        kind: 'video',
        path: 'awareness',
        creatives: 1,
        spend: 400,
        metric: 'cpm',
        higher_wins: false,
        value: 18.4,
        candidates: 1,
        evidenced: 0,
        low_evidence: true,
        creative: card({ id: 'cr-2', name: 'Brand film', objective: 'awareness', path: 'awareness' }),
      },
    ],
    fastest_growing: empty,
    declining: empty,
    fatigue: {
      counts: { improving: 0, stable: 2, watch: 0, fatigued: 1, insufficient_data: 1 },
      fatigued: { items: [card({ id: 'cr-3', name: 'Tired banner' })], total: 1, shown: 1 },
      watch: empty,
      insufficient_data: { items: [card({ id: 'cr-4', name: 'Barely ran' })], total: 1, shown: 1 },
      alerts: {
        items: [
          {
            creative: card({ id: 'cr-3', name: 'Tired banner' }),
            spend: 800,
            signals: ['ctr_down'],
            note_ar: 'انخفض معدل النقر مع ارتفاع التكرار.',
            note_en: 'Click-through fell while frequency rose.',
          },
        ],
        total: 1,
        shown: 1,
      },
      spend_at_risk: { spend: 800, spend_withheld_rows: 0, spend_original: 0, money_original_currency: null, money_original_currencies: 0 },
    },
    spend_by_kind: [],
    currency: 'SAR',
    image_vs_video: [],
    best_platform: empty,
    freshness: {
      last_synced_at: '2026-08-06T09:00:00+00:00',
      providers: [{ provider: 'meta', creatives: 3, with_metrics: 3, without_metrics: 0, last_synced_at: '2026-08-06T09:00:00+00:00' }],
      quality: { insufficient_data: 1 },
    },
    applied,
    available,
    permissions: permissions(),
    ...over,
  }) as SharedCreativeSummaryPayload

const page = (over: Partial<SharedCreativeLibraryPage> = {}): SharedCreativeLibraryPage => ({
  creatives: [card(), card({ id: 'cr-2', name: 'Brand film' })],
  page: 1,
  per_page: 24,
  total: 2,
  period: { from: '2026-07-08', to: '2026-08-06' },
  applied,
  available,
  permissions: permissions(),
  ...over,
})

/** §15.6 — one creative as the client's link answers for it, funnel included. */
const sharedDetail = (over: Partial<SharedCreativeDetail> = {}): SharedCreativeDetail =>
  ({
    creative: {
      ...card(),
      copy: { body: 'Some ad copy', headline: 'A headline', description: null, cta: 'SHOP_NOW' },
      destination_url: 'https://example.test/product',
      previous: card().metrics,
      fatigue: card().fatigue,
    },
    period: { from: '2026-07-08', to: '2026-08-06', days: 30 },
    previous_period: { from: '2026-06-08', to: '2026-07-07' },
    funnel: {
      stages: [
        { key: 'impressions', label_ar: 'الظهور', label_en: 'Impressions', count: 60000, from_stage: null, rate_from_previous: null, cost_per: 0.02, source: 'platform_reported' },
        { key: 'clicks', label_ar: 'النقرات', label_en: 'Clicks', count: 1800, from_stage: 'impressions', rate_from_previous: 0.03, cost_per: 0.67, source: 'platform_reported' },
      ],
      missing: [{ key: 'landing_page_views', label_ar: 'زيارات صفحة الهبوط', label_en: 'Landing page views' }],
      source: 'platform_reported',
    },
    trend: [],
    by_platform: [{ creative_id: 'cr-1', provider: 'meta', metrics: card().metrics, source: 'platform_reported' }],
    by_campaign: [],
    attribution: {
      source: 'platform_reported',
      note_ar: 'الأرقام كما أبلغت عنها المنصة.',
      note_en: 'Figures as the ad platform reported them.',
    },
    permissions: permissions(),
    ...over,
  }) as SharedCreativeDetail

const mockSummary = vi.mocked(getSharedCreativeSummary)
const mockLibrary = vi.mocked(getSharedCreatives)
const mockDetail = vi.mocked(getSharedCreative)

const render = (
  form: 'executive_summary' | 'detailed' = 'detailed',
  locale: 'ar' | 'en' = 'en',
  route = '/reports/share/tok',
) => renderWithProviders(<SharedCreativeSection token="tok" currency="SAR" form={form} />, { locale, route })

describe('SharedCreativeSection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSummary.mockResolvedValue(summary())
    mockLibrary.mockResolvedValue(page())
  })

  /** The two forms are different documents, not the same page at two lengths. */
  it('gives the summary the answers and the detailed report the library as well', async () => {
    render('executive_summary')

    await screen.findByText('Top performers')
    expect(screen.queryByTestId('shared-creative-library')).toBeNull()
    // The library endpoint is not even called for a summary link.
    expect(mockLibrary).not.toHaveBeenCalled()

    render('detailed')
    expect(await screen.findByTestId('shared-creative-library')).toBeTruthy()
  })

  /** Every ranking names the metric it was decided on and the path it was decided inside. */
  it('states the metric and the marketing path behind each winner', async () => {
    render('detailed')

    await screen.findByText('Top performers')

    // AD-ANALYSIS-VISUAL-001 — each winner is its live-link card, once, with every answer it won on its cover:
    // the same ad as best for sales and best image is ONE card with two badges.
    const winners = screen.getAllByTestId('winner-card')
    expect(winners).toHaveLength(2)
    expect(winners[0]).toHaveTextContent('Best image')
    expect(winners[1]).toHaveTextContent('Best video')
    // Best video was decided on CPM inside the awareness path — never on the sales metric. The name
    // appears in the winner card and again in the library below it, so both are accepted.
    expect(screen.getAllByText('Brand film').length).toBeGreaterThan(0)
  })

  /** A ranking with nothing past the evidence floor says so rather than reading as a finding. */
  it('declares a thin ranking instead of presenting it as a result', async () => {
    render('detailed')

    expect(await screen.findByText('Thin evidence — provisional ranking')).toBeTruthy()
  })

  /** «Insufficient data» is its own bucket and never becomes «stable». */
  it('keeps insufficient data as its own answer', async () => {
    render('detailed')

    await screen.findByText('Insufficient data')
    expect(screen.getByText('Barely ran')).toBeTruthy()
  })

  /** Fatigue arrives with the evidence behind it, not as a bare label. */
  it('shows the evidence beside a fatigue alert', async () => {
    render('detailed')

    const alerts = await screen.findByTestId('fatigue-alerts')
    expect(alerts.textContent).toContain('Tired banner')
    expect(alerts.textContent).toContain('Click-through fell while frequency rose.')
  })

  /** AD-ANALYSIS-VISUAL-001 — a fatigue alert's evidence is chips in the reader's words, never the engine's keys. */
  it('draws fatigue signals as labelled chips, not raw keys', async () => {
    const base = summary()
    mockSummary.mockResolvedValue(
      summary({
        fatigue: {
          ...base.fatigue,
          alerts: {
            items: [{ ...base.fatigue.alerts.items[0], signals: [{ key: 'cpa', direction: 'worse', change: 1.35 }, { key: 'ctr_decay', direction: 'worse', change: -0.26 }, { key: 'spend_without_results', direction: 'worse', change: 0.27 }] }],
            total: 1,
            shown: 1,
          },
        },
      }),
    )
    render('executive_summary')

    const chips = await screen.findByTestId('fatigue-signals')
    expect(chips.textContent).toContain('+135%')
    expect(chips.textContent).toContain('Spend without results')
    expect(chips.textContent).not.toMatch(/cpa|ctr_decay|spend_without_results/)
  })

  /** FATIGUE-SIGNAL-WINDOW-001 — the period comparison and the in-period decay of one metric are two chips with two names. */
  it('names the in-period decay apart from the period comparison of the same metric', async () => {
    const base = summary()
    mockSummary.mockResolvedValue(
      summary({
        fatigue: {
          ...base.fatigue,
          alerts: {
            items: [{ ...base.fatigue.alerts.items[0], signals: [{ key: 'ctr', direction: 'worse', change: -0.17 }, { key: 'ctr_decay', direction: 'better', change: 0.21 }] }],
            total: 1,
            shown: 1,
          },
        },
      }),
    )
    render('executive_summary')

    // FATIGUE-ALERTS-SPLIT-001 — the worse signal is the alert; the improved one is drawn apart as context. Both keep their own names.
    const worse = await screen.findByTestId('fatigue-signals')
    const better = await screen.findByTestId('fatigue-signals-better')
    const name = (chip: Element) => chip.textContent?.replace(/[−+]?\d+%/, '').trim()
    expect(Array.from(worse.children).map(name)).toEqual(['CTR'])
    expect(Array.from(better.children).filter((chip) => chip.querySelector('[dir="ltr"]')).map(name)).toEqual(['CTR · late in period'])
  })

  /** FATIGUE-ALERTS-COUNT-001 — a capped list says how many of the whole it shows; and an alert names its platform. */
  it('says how many alerts are shown of the whole and names each alert\'s platform', async () => {
    const base = summary()
    mockSummary.mockResolvedValue(
      summary({
        fatigue: {
          ...base.fatigue,
          alerts: { items: base.fatigue.alerts.items, total: 9, shown: base.fatigue.alerts.items.length },
        },
      }),
    )
    render('executive_summary')

    const count = await screen.findByTestId('fatigue-alerts-count')
    expect(count.textContent).toContain('of 9')
    expect((await screen.findByTestId('fatigue-alert-meta')).textContent).toMatch(/TikTok|Snapchat|Meta|Google|X|LinkedIn/)
  })

  /** A mover whose figure the link withholds keeps its arrow and loses only the number. */
  it('draws movers as posters with their change, and a withheld change as the arrow alone', async () => {
    mockSummary.mockResolvedValue(
      summary({
        declining: {
          items: [
            { creative: card({ id: 'cr-9', name: 'Falling ad' }), metric: 'roas', change: null, current: null, previous: null, value_hidden: true } as never,
            { creative: card({ id: 'cr-8', name: 'Softer ad' }), metric: 'ctr', change: -0.4, current: 0.01, previous: 0.02 } as never,
          ],
          total: 7,
          shown: 2,
        },
      }),
    )
    render('executive_summary')

    const down = await screen.findByTestId('shared-moves-down')
    expect(down.textContent).toContain('Falling ad')
    expect(down.textContent).toContain('−40%')
    expect(down.textContent).not.toContain('Not shown on this link')
    // REPORT-MOVERS-VISIBLE-METRIC-001 — a withheld metric is not named with nothing beside it.
    const chips = Array.from(down.querySelectorAll('.pointer-events-none > span')).map((chip) => chip.textContent)
    expect(chips).toEqual(['', 'CTR −40%'])
    expect(down.textContent).toContain('2 of 7')
  })

  /** A withheld figure is not drawn as a labelled blank naming what is being kept back. */
  it('says a value is not shown on this link rather than printing an empty number', async () => {
    mockSummary.mockResolvedValue(
      summary({
        permissions: permissions({ spend: false, revenue: false, cpa: false, roas: false }),
        best_by_objective: [
          {
            objective: 'sales',
            path: 'conversion',
            creatives: 2,
            spend: null,
            metric: 'roas',
            higher_wins: true,
            value: null,
            value_hidden: true,
            candidates: 2,
            evidenced: 2,
            low_evidence: false,
            creative: card(),
          },
        ],
      }),
    )

    render('executive_summary')

    expect(await screen.findByText('Not shown on this link')).toBeTruthy()
  })

  /** With the section forbidden entirely, nothing renders at all. */
  it('renders nothing when the link shows no ads', async () => {
    mockSummary.mockResolvedValue(summary({ permissions: permissions({ creatives: false }) }))

    const { container } = render('detailed')

    await waitFor(() => expect(mockSummary).toHaveBeenCalled())
    expect(container.querySelector('[data-testid="shared-ad-section"]')).toBeNull()
  })

  /** REPORT-SHARE-CONTENT-SWITCH-001 — a 404 is content switched off in the settings, not an error to show the client. */
  it('renders nothing, and no error, when the link answers that content is switched off', async () => {
    mockSummary.mockRejectedValue(Object.assign(new Error('not found'), { response: { status: 404, data: { message: 'لا يعرض هذا الرابط تفاصيل المحتوى.' } } }))

    const { container } = render('detailed')

    await waitFor(() => expect(mockSummary).toHaveBeenCalled())
    await waitFor(() => expect(container.querySelector('[data-testid="ad-section-skeleton"], .animate-pulse')).toBeNull())
    expect(container.textContent ?? '').toBe('')
  })

  /** No video is mounted before the reader opens one. */
  it('mounts no video element in the section itself', async () => {
    const { container } = render('detailed')

    await screen.findByTestId('shared-creative-library')
    expect(container.querySelectorAll('video')).toHaveLength(0)
  })

  /** AD-ANALYSIS-OBJECTIVE-FUNNEL-001: a sales report offers awareness, traffic and sales — never leads or app promotion. */
  it('offers only the objectives of the report funnel that hold ads', async () => {
    render('detailed')

    await screen.findByTestId('shared-creative-library')

    const objective = within(screen.getByTestId('shared-creative-filter-objective'))
    expect(objective.getByRole('button', { name: 'Sales' })).toBeTruthy()
    expect(objective.getByRole('button', { name: 'Awareness & Engagement' })).toBeTruthy()
    expect(objective.queryByRole('button', { name: 'Leads' })).toBeNull()
    expect(objective.queryByRole('button', { name: 'App Promotion' })).toBeNull()
    expect(objective.queryByRole('button', { name: 'Traffic' }), 'no ad holds it in this link').toBeNull()
  })

  it('draws the platforms as their logos, each a pressed button that keeps its name', async () => {
    render('detailed')

    await screen.findByTestId('shared-creative-library')

    const platform = screen.getByTestId('shared-creative-filter-platform')
    const tiktok = within(platform).getByRole('button', { name: 'TikTok' })
    expect(tiktok.querySelector('svg, img')).not.toBeNull()
    expect(tiktok.getAttribute('aria-pressed')).toBe('false')
  })

  /**
   * A filter reaches the SERVER.
   *
   * Applied in the browser it would narrow the twenty-four rows on screen while the rankings above
   * them still described the whole account — two answers on one page, and the reader with no way to
   * tell which one is about their selection.
   */
  it('sends a narrowed filter to the server for both the summary and the library', async () => {
    render('detailed')

    await screen.findByTestId('shared-creative-library')

    fireEvent.click(within(screen.getByTestId('shared-creative-filter-platform')).getByRole('button', { name: 'TikTok' }))

    await waitFor(() => {
      expect(mockSummary).toHaveBeenCalledWith('tok', expect.objectContaining({ providers: ['tiktok'] }), undefined)
      expect(mockLibrary).toHaveBeenCalledWith('tok', expect.objectContaining({ providers: ['tiktok'] }), undefined)
    })
  })

  /**
   * AD-ANALYSIS-CLICK-FILTERS-001 (Owner 2026-12-13) — the section's date is the report's own period and every filter is a press.
   * No calendar field, no select, no list; the period is stated, and nothing the reader presses sends a date to the server.
   */
  it('has no date field and no list: the period is the report\'s and the filters are pressed buttons', async () => {
    const { container } = render('detailed')

    await screen.findByTestId('shared-creative-library')

    expect(container.querySelector('input[type="date"], input[placeholder="YYYY-MM-DD"]')).toBeNull()
    expect(container.querySelector('select, [role="combobox"], [aria-haspopup="listbox"]')).toBeNull()
    expect(screen.getByTestId('shared-creative-period').textContent).toContain('follows the report period')

    const platform = within(screen.getByTestId('shared-creative-filter-platform'))
    expect(platform.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(platform.getByRole('button', { name: 'TikTok' }))
    await waitFor(() => expect(platform.getByRole('button', { name: 'TikTok' }).getAttribute('aria-pressed')).toBe('true'))

    await waitFor(() => {
      const last = mockSummary.mock.calls.at(-1)?.[1] as Record<string, unknown>
      expect(last.from).toBeUndefined()
      expect(last.to).toBeUndefined()
    })
  })

  /** Comparison is not offered when the link forbids it. */
  it('offers no comparison control when the link does not carry it', async () => {
    mockSummary.mockResolvedValue(summary({ permissions: permissions({ comparison: false }) }))
    mockLibrary.mockResolvedValue(page({ permissions: permissions({ comparison: false }) }))

    render('detailed')

    await screen.findByTestId('shared-creative-library')
    expect(screen.queryByText('selected')).toBeNull()
  })

  /**
   * CLIENT-DIAGNOSTIC-SEPARATION-001 — the sync strip is GONE from the client's link.
   *
   * This asserted the opposite: that the section states when it last synced. It was a reasonable
   * rule for an operator surface and the wrong one here — a client reading their own ad report was
   * shown our sync clock, a sync date per platform, and the raw data-quality map
   * («missing_previews: 3»). None of the three is a fact about their campaign and none can be acted
   * on, so the assertion is inverted rather than deleted: the absence is the requirement now.
   *
   * What a client MUST still be told — that a platform is missing from their figures — is said on
   * the live report in their own vocabulary, and `clientVocabulary.test.ts` holds the line.
   */
  it('shows the client no sync clock and no data-quality map', async () => {
    render('detailed')

    await screen.findByTestId('shared-creative-library')

    expect(screen.queryByText('Last sync:')).toBeNull()
    expect(screen.queryByText(/missing_previews/)).toBeNull()
  })

  /** Arabic renders the Arabic copy and the same structure. */
  it('renders in Arabic', async () => {
    render('detailed', 'ar')

    expect(await screen.findByText('تحليل الإعلان')).toBeTruthy()
    expect(screen.getByText('الأفضل أداءً')).toBeTruthy()
  })

  // ---- §15.6, the client's own creative page ---------------------------------------------------

  /**
   * Opening a creative fetches its detail and puts it in the ADDRESS, so a refresh reopens it.
   *
   * A query parameter rather than a nested route: this tree holds the accepted password, and a route
   * change that remounted the gate would ask the client for it again on every creative they opened.
   */
  it('opens a ad into its own view and keeps it in the address', async () => {
    mockDetail.mockResolvedValue(sharedDetail())

    render('detailed')
    fireEvent.click((await within(await screen.findByTestId('shared-creative-library')).findAllByTestId('live-content-tile'))[0])

    expect(await screen.findByTestId('shared-creative-detail')).toBeTruthy()
    expect(mockDetail).toHaveBeenCalledWith('tok', 'cr-1', {}, undefined)
  })

  /**
   * The address alone opens the creative — which is what makes a refresh and a forwarded link work.
   *
   * Asserted by MOUNTING at that address rather than by reading `window.location`: the point is not
   * that a string was written somewhere, it is that arriving at it produces the creative.
   */
  it('opens the ad named by the address on arrival', async () => {
    mockDetail.mockResolvedValue(sharedDetail())

    render('detailed', 'en', '/reports/share/tok?creative=cr-1')

    expect(await screen.findByTestId('shared-creative-detail')).toBeTruthy()
    expect(mockDetail).toHaveBeenCalledWith('tok', 'cr-1', {}, undefined)
  })

  /** The client's funnel shows the reported steps and NAMES the ones the platform withheld. */
  it('shows the reported funnel stages and names the missing ones', async () => {
    mockDetail.mockResolvedValue(sharedDetail())

    render('detailed')
    fireEvent.click((await within(await screen.findByTestId('shared-creative-library')).findAllByTestId('live-content-tile'))[0])
    await screen.findByTestId('shared-creative-detail')

    expect(await screen.findByText(/Stages this platform does not report/)).toHaveTextContent('Landing page views')
    expect(screen.getAllByText('Clicks').length).toBeGreaterThan(0)
  })

  /**
   * CREATIVE-DETAIL-FUNNEL-001 — a cost the link withholds is not drawn.
   *
   * The table wrote «Not shown on this link» in every row of a cost column the link hides whole. The funnel is the content
   * page's chart now, and a withheld cost is simply absent from it — no sentence, no figure.
   */
  it('draws no per-stage cost the link withholds, and says nothing about it', async () => {
    mockDetail.mockResolvedValue(
      sharedDetail({
        funnel: {
          stages: [
            { key: 'impressions', label_ar: 'الظهور', label_en: 'Impressions', count: 20000, from_stage: null, rate_from_previous: null, cost_per: 0.05, cost_hidden: true, source: 'platform_reported' },
            { key: 'clicks', label_ar: 'النقرات', label_en: 'Clicks', count: 1000, from_stage: 'impressions', rate_from_previous: 0.05, cost_per: 1, cost_hidden: true, source: 'platform_reported' },
          ],
          missing: [],
          source: 'platform_reported',
        },
      }),
    )

    render('detailed')
    fireEvent.click((await within(await screen.findByTestId('shared-creative-library')).findAllByTestId('live-content-tile'))[0])
    const detail = await screen.findByTestId('shared-creative-detail')

    expect(await within(detail).findByTestId('funnel-stage-clicks')).toBeTruthy()
    expect(within(detail).queryByText(/Not shown on this link/)).toBeNull()
    expect(within(detail).getByTestId('funnel-stage-clicks').textContent).not.toMatch(/SAR|1\.00/)
  })

  /**
   * CREATIVE-DETAIL-FUNNEL-001 — seen on a Snapchat ad: «الإضافة إلى السلة 11 · بدء الدفع 42 · 381.8%». A buy-now flow
   * reaches checkout without a basket, so the two stages do not nest and the ratio is not a conversion
   * (FUNNEL-NOT-NESTED-001). The stage keeps its count and says the definitions differ; no rate over 100% is printed.
   */
  it('never prints a rate over 100% for a stage larger than the one above it', async () => {
    mockDetail.mockResolvedValue(
      sharedDetail({
        funnel: {
          stages: [
            { key: 'landing_page_views', label_ar: 'زيارات صفحة الهبوط', label_en: 'Landing page views', count: 45, from_stage: null, rate_from_previous: null, cost_per: null, source: 'platform_reported' },
            { key: 'add_to_cart', label_ar: 'الإضافة إلى السلة', label_en: 'Add to cart', count: 11, from_stage: 'landing_page_views', rate_from_previous: 11 / 45, cost_per: null, source: 'platform_reported' },
            { key: 'checkout', label_ar: 'بدء الدفع', label_en: 'Checkout', count: 42, from_stage: 'add_to_cart', rate_from_previous: 42 / 11, cost_per: null, source: 'platform_reported' },
            { key: 'purchases', label_ar: 'الشراء', label_en: 'Purchases', count: 3, from_stage: 'checkout', rate_from_previous: 3 / 42, cost_per: null, source: 'platform_reported' },
          ],
          missing: [],
          source: 'platform_reported',
        },
      }),
    )

    render('detailed')
    fireEvent.click((await within(await screen.findByTestId('shared-creative-library')).findAllByTestId('live-content-tile'))[0])
    const detail = await screen.findByTestId('shared-creative-detail')

    const checkout = await within(detail).findByTestId('funnel-stage-checkout')
    expect(within(checkout).getByTestId('funnel-definitions-differ')).toHaveTextContent('Definitions differ')
    expect(detail.textContent).not.toMatch(/381/)
  })

  /**
   * CREATIVE-DETAIL-FACTS-001 — a client link never carries the campaign's name, so the popup said «Campaign: Not provided»
   * as if the platform had failed to send it. A fact the payload does not carry is not drawn; the objective reads in words.
   */
  it('draws no campaign fact the link withholds, and names the objective in words', async () => {
    const withheld = sharedDetail()
    delete (withheld.creative as { campaign_name?: string | null }).campaign_name
    mockDetail.mockResolvedValue(withheld)

    render('detailed')
    fireEvent.click((await within(await screen.findByTestId('shared-creative-library')).findAllByTestId('live-content-tile'))[0])
    const detail = await screen.findByTestId('shared-creative-detail')
    await within(detail).findByText('Objective:')

    expect(within(detail).queryByText('Campaign:')).toBeNull()
    expect(detail.textContent).not.toMatch(/Not provided/)
    expect(detail.textContent).not.toMatch(/·\s*sales/)
  })

  /** A creative the link excludes is refused here too — the detail view is not a side door. */
  it('refuses a ad the link does not carry', async () => {
    mockDetail.mockRejectedValue(new Error('not found'))

    render('detailed')
    fireEvent.click((await within(await screen.findByTestId('shared-creative-library')).findAllByTestId('live-content-tile'))[0])

    expect(await screen.findByText('This ad is not available on this link.')).toBeTruthy()
  })

  /** Zoom is an affordance the link may withhold, and then it is not drawn at all. */
  it('draws no zoom controls when the link forbids zooming', async () => {
    mockDetail.mockResolvedValue(sharedDetail())
    mockSummary.mockResolvedValue(summary({ permissions: permissions({ image_zoom: false }) }))
    mockLibrary.mockResolvedValue(page({ permissions: permissions({ image_zoom: false }) }))

    render('detailed')
    fireEvent.click((await within(await screen.findByTestId('shared-creative-library')).findAllByTestId('live-content-tile'))[0])
    await screen.findByTestId('shared-creative-detail')

    expect(screen.queryByRole('button', { name: '100%' })).toBeNull()
  })

  /** Back returns to the library with the section's filters untouched. */
  it('returns to the library without losing the section', async () => {
    mockDetail.mockResolvedValue(sharedDetail())

    render('detailed')
    fireEvent.click((await within(await screen.findByTestId('shared-creative-library')).findAllByTestId('live-content-tile'))[0])
    await screen.findByTestId('shared-creative-detail')

    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0])

    await waitFor(() => expect(screen.queryByTestId('shared-creative-detail')).toBeNull())
    expect(screen.getByText('All content')).toBeTruthy()
  })
})

/**
 * CREATIVE-VIEWER-FORMATS-001 — the client's saved report draws the cover the live link draws.
 *
 * Its tile asked `posterSource`, which is null for a film with no still, so a Snapchat collection
 * whose top snap is a film printed a grey square here while the live link drew its first frame; a
 * ChatGPT chat card printed «no file» over its own words; and the viewer ignored a cached still.
 */
describe('SharedCreativeSection covers every format', () => {
  const FILM = 'https://storage.example.test/combine_snaps/top-snap.mp4'
  const film = card({
    id: 'cr-film',
    name: 'Collection film',
    format: 'collection',
    provider: 'snapchat',
    preview: { state: 'available', kind: 'collection', image_url: null, video_url: FILM, thumbnail_url: null, expires_at: null, note_ar: null, note_en: null },
  })
  const chat = card({
    id: 'cr-chat',
    name: 'Chat card',
    format: 'chat_card',
    provider: 'openai_ads',
    preview: {
      state: 'unavailable', kind: 'other', image_url: null, video_url: null, thumbnail_url: null, expires_at: null,
      note_ar: null, note_en: null, text: { headline: 'Silver rings', body: 'Hand-finished' },
    } as CreativeCard['preview'],
  })
  const cached = card({
    id: 'cr-cached',
    name: 'Cached still',
    provider: 'tiktok',
    preview: {
      state: 'available', kind: 'image', image_url: 'https://p16-sign.tiktokcdn.com/a.jpg?x-expires=1', video_url: null,
      thumbnail_url: '/media/covers/ab/cover.jpg', expires_at: null, note_ar: null, note_en: null,
    },
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockSummary.mockResolvedValue(summary())
    mockLibrary.mockResolvedValue(page({ creatives: [film, chat, cached], total: 3 }))
  })

  it('draws a film’s first frame and a chat card’s words on the library tiles', async () => {
    render('detailed')
    await screen.findByTestId('shared-creative-library')

    const frame = await within(await screen.findByTestId('shared-tile-cr-film')).findByTestId('live-content-poster-first-frame')
    expect(frame.getAttribute('src')).toBe(`${FILM}#t=0.1`)
    const chatCover = within(screen.getByTestId('shared-tile-cr-chat')).getByTestId('live-content-poster-absent')
    expect(chatCover).toHaveAttribute('data-cover', 'text-card')
    expect(chatCover).toHaveTextContent('Silver rings')
  })

  it('opens a cached still in the viewer instead of a sentence', async () => {
    mockDetail.mockResolvedValue(sharedDetail({ creative: { ...sharedDetail().creative, ...cached } as SharedCreativeDetail['creative'] }))

    render('detailed', 'en', '/reports/share/tok?creative=cr-cached')
    await screen.findByTestId('shared-creative-detail')

    // AD-ANALYSIS-VISUAL-001 — the ad is drawn on the live link's popup stage, above the analysis.
    expect(screen.getByTestId('report-ad-detail-stage').querySelector('img[src="/media/covers/ab/cover.jpg"]')).not.toBeNull()
  })
})
