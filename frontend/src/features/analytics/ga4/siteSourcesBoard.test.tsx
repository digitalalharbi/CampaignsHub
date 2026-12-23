import { describe, expect, it } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import SiteSourcesBoard from './SiteSourcesBoard'
import { withView } from '@/features/reports/CompositionTree'
import { Ga4ReportBlocks } from '@/features/reports/Ga4ReportBlocks'
import type { MatchPayload } from './matchTypes'

/**
 * SITE-SOURCES-BOARD-001 — the website read like the store: four figures that add up, who brought the orders, and each platform against
 * the website in three states, never proven nor denied. Karam Alnakhil's shape, 1–22 Dec: the website counted 3,793 orders.
 */
const row = (key: string, kind: string, purchases: number, label: string | null = null) => ({ key, kind, label, sessions: purchases * 20, purchases, revenue: purchases * 300, revenue_usd: purchases * 80 })
const data = {
  state: 'ready', basis: 'ga4', order_level: false,
  property: { currency: 'SAR' },
  platforms: [
    { platform: 'snapchat', claimed: { conversions: 1794, revenue_usd: null }, ga4: { sessions: 21255, purchases: 221, revenue: 54204, revenue_usd: null, aov_usd: null, conversion_rate: null }, matched_share: null },
    { platform: 'google', claimed: { conversions: 818, revenue_usd: null }, ga4: { sessions: 13493, purchases: 500, revenue: 147257, revenue_usd: null, aov_usd: null, conversion_rate: null }, matched_share: null },
    { platform: 'tiktok', claimed: { conversions: 365, revenue_usd: null }, ga4: { sessions: 8465, purchases: 50, revenue: 13015, revenue_usd: null, aov_usd: null, conversion_rate: null }, matched_share: null },
  ],
  sources: {
    total: { sessions: 105754, purchases: 3793, revenue: 1248321, revenue_usd: null },
    groups: [
      { key: 'ads', sessions: 51288, purchases: 780, revenue: 217203, revenue_usd: null, rows: [row('google', 'platform', 500), row('snapchat', 'platform', 221), row('tiktok', 'platform', 50), row('meta', 'platform', 8), row('other_paid', 'other_paid', 1)] },
      { key: 'others', sessions: 20000, purchases: 1646, revenue: 600000, revenue_usd: null, rows: [row('snapchat', 'social', 1376, 'snapchat'), row('google', 'search', 103, 'google'), row('الرمث', 'utm', 84, 'الرمث'), row('rest', 'rest', 83)] },
      { key: 'unknown', sessions: 32448, purchases: 1367, revenue: 431118, revenue_usd: null, rows: [row('direct', 'direct', 1308), row('not_set', 'not_set', 59)] },
    ],
  },
} as unknown as MatchPayload

describe('the website sources board', () => {
  it('reads the website’s orders in four figures that add up, with the share and the money of each', () => {
    renderWithProviders(<SiteSourcesBoard data={data} ar />)

    expect(screen.getByTestId('site-sources-tier-total')).toHaveTextContent('3,793')
    expect(screen.getByTestId('site-sources-tier-ads')).toHaveTextContent('780')
    expect(screen.getByTestId('site-sources-tier-ads')).toHaveTextContent('21%')
    expect(screen.getByTestId('site-sources-tier-others')).toHaveTextContent('1,646')
    expect(screen.getByTestId('site-sources-tier-unknown')).toHaveTextContent('1,367')
    expect(780 + 1646 + 1367).toBe(3793)
  })

  it('lists who brought them: each platform by its mark, each other source by its name, and «غير مباشر» as one figure', () => {
    renderWithProviders(<SiteSourcesBoard data={data} ar />)

    const ads = screen.getByTestId('site-sources-group-ads')
    expect(within(ads).getByTestId('site-sources-source-google')).toHaveTextContent('500')
    expect(within(ads).getByTestId('site-sources-source-other_paid')).toHaveTextContent('إعلانات أخرى')
    const others = screen.getByTestId('site-sources-group-others')
    expect(within(others).getByTestId('site-sources-source-src-google')).toHaveTextContent('بحث')
    expect(within(others).getByTestId('site-sources-source-src-rest')).toHaveTextContent('مصادر أخرى')
    expect(within(screen.getByTestId('site-sources-group-unknown')).queryAllByTestId(/site-sources-source-/)).toHaveLength(0)
  })

  it('reads each platform against the website: confirmed, indirect out of the source-less orders, and unconfirmed beyond them', () => {
    renderWithProviders(<SiteSourcesBoard data={data} ar />)

    // Excess 1,573 + 318 + 315 = 2,206 against 1,367 orders with no source: shared by each platform's own share of the excess.
    expect(screen.getByTestId('site-sources-versus-confirmed')).toHaveTextContent('771')
    expect(screen.getByTestId('site-sources-versus-indirect')).toHaveTextContent('1,367')
    expect(screen.getByTestId('site-sources-versus-unconfirmed')).toHaveTextContent('839')
    expect(screen.getByTestId('site-sources-versus-claimed')).toHaveTextContent('2,977')
    expect(screen.getByTestId('site-sources-platform-snapchat')).toHaveTextContent('الموقع')
    expect(screen.getByTestId('site-sources-platform-snapchat-indirect')).toBeInTheDocument()
    expect(screen.getByTestId('site-sources-versus')).toHaveTextContent('المنصات مقابل الموقع')
  })

  it('draws no platform it was not sent: no names in the ads group, and no versus without the platforms’ own counts', () => {
    const cut = {
      ...data,
      platforms: data.platforms!.map((p) => ({ platform: p.platform, ga4: p.ga4, matched_share: null })),
      sources: { ...data.sources!, groups: data.sources!.groups.map((g) => (g.key === 'ads' ? { ...g, rows: [] } : g)) },
    } as unknown as MatchPayload
    renderWithProviders(<SiteSourcesBoard data={cut} ar />)

    expect(screen.getByTestId('site-sources-tier-ads')).toHaveTextContent('780')
    expect(within(screen.getByTestId('site-sources-group-ads')).queryAllByTestId(/site-sources-source-/)).toHaveLength(0)
    expect(screen.queryByTestId('site-sources-versus')).toBeNull()
  })

  it('lets the analyst hide each part that names platforms', () => {
    let shown = { platforms: true, versus: true }
    const { rerender } = renderWithProviders(<SiteSourcesBoard data={data} ar show={shown} onToggle={(k) => { shown = { ...shown, [k]: !shown[k] } }} />)
    fireEvent.click(screen.getByTestId('site-sources-toggle-versus'))
    fireEvent.click(screen.getByTestId('site-sources-toggle-platforms'))
    rerender(<SiteSourcesBoard data={data} ar show={shown} onToggle={() => {}} />)

    expect(screen.queryByTestId('site-sources-versus')).toBeNull()
    expect(within(screen.getByTestId('site-sources-group-ads')).queryAllByTestId(/site-sources-source-/)).toHaveLength(0)
    expect(screen.getByTestId('site-sources-toggle-versus')).toHaveAttribute('aria-pressed', 'false')
  })

  it('draws nothing for a website with no orders read', () => {
    renderWithProviders(<SiteSourcesBoard data={{ ...data, sources: { total: { sessions: 10, purchases: 0, revenue: 0, revenue_usd: 0 }, groups: [] } } as MatchPayload} ar />)
    expect(screen.queryByTestId('site-sources')).toBeNull()
  })
})

describe('the report’s website tab', () => {
  const payload = { report_sections: ['ga4_attribution', 'ga4_gap_reasons'], ga4_attribution: data, ga4_gap_reasons: { basis: 'ga4', order_level: false, state: 'ready', reasons: [] } }

  it('draws the same board, and never the older reading of the gap beside it', async () => {
    renderWithProviders(<Ga4ReportBlocks payload={payload as never} ar />)

    const part = await screen.findByTestId('report-ga4-attribution')
    expect(await within(part).findByTestId('site-sources')).toBeInTheDocument()
    expect(screen.queryByTestId('report-ga4-reasons')).toBeNull()
  })
})

describe('a report shows the website or the store', () => {
  it('switches the rival tab off when one comes on, and leaves the rest alone', () => {
    expect(withView(['summary', 'website', 'store', 'tables'], 'website', true)).toEqual(['summary', 'website', 'tables'])
    expect(withView(['summary', 'website', 'tables'], 'store', true)).toEqual(['summary', 'store', 'tables'])
    expect(withView(['summary', 'website', 'tables'], 'website', false)).toEqual(['summary', 'tables'])
    expect(withView(['summary', 'store'], 'content', true)).toEqual(['summary', 'content', 'store'])
  })
})
