import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { AudienceReportBlocks, AudienceSlideBody } from './AudienceBlocks'
import { withAudienceSlides } from '@/features/reports/reportSections'
import { AudiencePanel } from './AudiencePanel'
import type { AudienceReading, DeliveryGroup } from './types'
import { useUi } from '@/stores/ui'

vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  getData: vi.fn(),
}))

import { getData } from '@/lib/api/client'

function group(provider: string, rows: DeliveryGroup['rows'], dimension = 'region'): DeliveryGroup {
  return {
    kind: 'paid_delivery', provider, dimension, metric: 'impressions', source_field: `${provider}:insights.breakdowns=${dimension}`,
    denominator: rows.reduce((a, r) => a + (r.impressions ?? 0), 0), reach_note: null,
    coverage: { days_with_rows: 1, days_in_period: 1, ad_sets_with_rows: 1, ad_sets_delivering: 1 }, synced_at: null, rows,
  }
}

const meta = group('meta', [
  { value: 'Najran Province', impressions: 300, share: { numerator: 300, denominator: 400, ratio: 0.75 }, clicks: 6, reach: 250 },
  { value: 'Makkah Province', impressions: 100, share: { numerator: 100, denominator: 400, ratio: 0.25 }, clicks: 2, reach: 90 },
])
const snap = group('snapchat', [{ value: 'Najran', impressions: 1000, share: { numerator: 1000, denominator: 1000, ratio: 1 }, clicks: 20, reach: 800 }])

function reading(over: Partial<AudienceReading> = {}): AudienceReading {
  return {
    period: { from: '2026-11-12', to: '2026-11-12', days: 1 }, providers: ['meta', 'snapchat'], cross_platform: { summed: false, reason: 'x' },
    targeting: { state: 'ready', items: [{ kind: 'targeting', provider: 'meta', level: 'ad_set', ad_set_id: 'a1', ad_set: 'Set A', settings: { cities: ['Najran'] }, not_stored: ['excluded_locations'], synced_at: null }] },
    paid_delivery: { state: 'ready', groups: [meta, snap], unavailable: [] },
    site_events: { state: 'unavailable', reason: 'no_ga4_property', groups: [] },
    organic: { state: 'unavailable', reason: 'not_fetched' },
    capabilities: { meta: { dimensions: { region: { targeting: false, delivery: 'stored' }, city: { targeting: true, delivery: 'unavailable_provider' } }, docs: null } },
    ...over,
  }
}

/** AUDIENCE-001 — each platform on its own denominator, targeting never shown as delivery, missing never zero. */
describe('audience blocks', () => {
  beforeEach(() => { vi.clearAllMocks(); signInWith(['analytics.view']); useUi.setState({ locale: 'en' }) })
  afterEach(() => signOut())

  it('draws one interactive card: a platform at a time on its own denominator, never a total across platforms (REPORT-AUDIENCE-INTERACTIVE-001)', async () => {
    renderWithProviders(<AudienceReportBlocks payload={{ audience_regions: { groups: [meta, snap] } }} locale="en" />)
    const card = await screen.findByTestId('audience-interactive')
    // The platform with the larger delivery opens first; each share is of that platform alone.
    expect(card).toHaveTextContent('100%')
    fireEvent.click(screen.getByTestId('audience-platform-meta'))
    expect(card).toHaveTextContent('75%')
    expect(card).toHaveTextContent('25%')
    expect(screen.queryByText(/1,400/)).toBeNull()
    expect(screen.queryByText(/Spend/)).toBeNull()
  })

  it('switches the bars to one campaign objective and shows that objective\'s targeting as marks', async () => {
    const g = {
      ...meta,
      objectives: [{ objective: 'sales', impressions: 300 }, { objective: 'awareness', impressions: 100 }],
      rows: [
        { ...meta.rows[0], value: 'Makkah Region', by_objective: [{ objective: 'sales', impressions: 300 }] },
        { ...meta.rows[1], value: 'Najran Region', by_objective: [{ objective: 'awareness', impressions: 100 }] },
      ],
    }
    const targeting = [
      { kind: 'targeting' as const, provider: 'meta', level: 'ad_set' as const, objective: 'awareness', settings: { radius_m: [20000, 20000], age_min: 18, age_max: 65 }, not_stored: [], synced_at: null },
      { kind: 'targeting' as const, provider: 'meta', level: 'ad_set' as const, objective: 'sales', settings: { regions: ['Makkah'] }, not_stored: [], synced_at: null },
    ]
    renderWithProviders(<AudienceReportBlocks payload={{ audience_regions: { groups: [g] }, audience_targeting: { items: targeting } }} locale="ar" />)
    fireEvent.click(await screen.findByTestId('audience-objective-awareness'))
    const rows = screen.getAllByTestId('audience-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('منطقة نجران')
    expect(rows[0]).toHaveTextContent('100%')
    const marks = screen.getByTestId('audience-targeting-marks')
    expect(marks).toHaveTextContent('20 كم')
    expect(marks).not.toHaveTextContent('NaN')
    expect(marks).not.toHaveTextContent('مكة')
  })

  it('draws nothing for no parts', () => {
    const { container } = renderWithProviders(<AudienceReportBlocks payload={{}} locale="en" />)
    expect(container.querySelector('[data-testid="live-audience"]')).toBeNull()
  })

  it('groups targeting by campaign objective in the client\'s words and never prints an internal key', () => {
    const items = reading().targeting.items.map((i, n) => ({ ...i, objective: n === 0 ? 'sales' : 'awareness' }))
    renderWithProviders(<AudienceReportBlocks payload={{ audience_targeting: { items } }} locale="ar" />)
    const block = screen.getByTestId('audience-targeting')
    expect(block).toHaveTextContent('الاستهداف حسب هدف الحملة')
    expect(screen.getByTestId('audience-targeting-sales')).toHaveTextContent('حملات المبيعات')
    expect(block).not.toHaveTextContent('excluded_locations')
  })

  it('the analytics panel switches kinds, keeps unpaid unavailable and folds the availability matrix', async () => {
    vi.mocked(getData).mockResolvedValue(reading())
    renderWithProviders(<AudiencePanel projectId="p1" range={{ from: '2026-11-12', to: '2026-11-12' }} />)
    expect(await screen.findByTestId('audience-delivery-meta-region')).toBeInTheDocument()
    expect(vi.mocked(getData).mock.calls[0][0]).toBe('/projects/p1/audience?from=2026-11-12&to=2026-11-12')
    fireEvent.click(screen.getByTestId('audience-kind-organic'))
    expect(screen.getByText(/not fetched — unavailable/)).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('audience-kind-site_events'))
    expect(screen.getByText(/No site measurement/)).toBeInTheDocument()
    expect(screen.getByTestId('audience-availability')).toHaveTextContent('Not offered by platform')
  })
})

describe('audience pages of the deck and the PDF', () => {
  type S = { id: string; type: string; order: number; visible: boolean; range?: [number, number] }
  const four = [meta, snap, group('tiktok', [], 'age'), group('tiktok', [], 'gender')]

  it('splits delivery cards three to a page and prints only the parts the server named', () => {
    const slides = withAudienceSlides<S>([], { report_sections: ['audience_regions', 'audience_age'], audience_regions: { groups: [meta, snap] }, audience_age: { groups: four.slice(2) }, audience_targeting: { items: reading().targeting.items } })
    expect(slides.map((s) => [s.type, s.range])).toEqual([['__audience_delivery', [0, 3]], ['__audience_delivery', [3, 4]]])
  })

  it('prints nothing for a payload without the section list or with every part hidden', () => {
    expect(withAudienceSlides<S>([], { audience_regions: { groups: [meta] } })).toEqual([])
    expect(withAudienceSlides<S>([], { report_sections: ['kpis'] })).toEqual([])
  })

  it('a page never draws a part the server did not name', () => {
    renderWithProviders(<AudienceSlideBody type="__audience_delivery" range={[0, 3]} payload={{ audience_regions: { groups: [meta] }, audience_age: { groups: [snap] } }} named={['audience_age']} />)
    expect(screen.queryByTestId('audience-delivery-meta-region')).toBeNull()
    expect(screen.getByTestId('audience-delivery-snapchat-region')).toBeInTheDocument()
  })

  it('a delivery page draws its own slice of cards', () => {
    renderWithProviders(<AudienceSlideBody type="__audience_delivery" range={[1, 2]} payload={{ audience_regions: { groups: [meta, snap] } }} />)
    expect(screen.queryByTestId('audience-delivery-meta-region')).toBeNull()
    expect(screen.getByTestId('audience-delivery-snapchat-region')).toBeInTheDocument()
  })
})

