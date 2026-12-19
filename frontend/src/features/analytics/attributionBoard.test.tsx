import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/utils'
import { AttributionBoard, boardInput, figureOf } from './AttributionBoard'
import type { MatchPayload } from './ga4/matchTypes'
import type { ThreeSourcesPayload } from './storeAnalyticsApi'

const side = (purchases: number, revenue_usd: number) => ({ sessions: 100, purchases, revenue: revenue_usd, revenue_usd, aov_usd: null, conversion_rate: null })
const match = {
  state: 'ready', basis: 'ga4', order_level: false,
  platforms: [
    { platform: 'meta', claimed: { conversions: 120, revenue_usd: 6000, spend_usd: 1200 }, ga4: side(60, 2900), matched_share: null },
    { platform: 'snapchat', claimed: { conversions: 80, revenue_usd: 4000, spend_usd: 800 }, ga4: side(70, 3400), matched_share: null },
  ],
  other_paid: { ga4: side(5, 200) },
  unattributed: { sessions: 10, classes: [{ class: 'direct', ...side(30, 1300) }] },
} as unknown as MatchPayload
const cell = (orders: number) => ({ orders, revenue: orders * 50, currency: 'SAR' })
const three = {
  period: { from: '2026-12-01', to: '2026-12-18', timezone: 'Asia/Riyadh' }, summed: false,
  available: { platform_reported: true, store_confirmed: true, ga4_measured: true }, sources: [],
  rows: [
    { platform: 'meta', platform_reported: cell(120), store_confirmed: cell(55), ga4_measured: cell(60), differences: { platform_minus_store_orders: 65, material: true }, explanation: { ar: '', en: '' } },
    { platform: 'snapchat', platform_reported: cell(80), store_confirmed: cell(65), ga4_measured: cell(70), differences: { platform_minus_store_orders: 15, material: false }, explanation: { ar: '', en: '' } },
  ],
  store_unattributed: { orders: 25, revenue: 1250 }, store_currency: 'SAR',
} as unknown as ThreeSourcesPayload

describe('the attribution board (ATTRIBUTION-BOARD-001)', () => {
  it('builds one row per platform from both payloads and keeps the three sources apart', () => {
    const input = boardInput(match, three)
    expect(input.has).toEqual({ platform: true, site: true, store: true })
    const meta = input.rows.find((r) => r.platform === 'meta')!
    expect(meta.orders).toEqual({ platform: 120, site: 60, store: 55 })
    expect(figureOf('cost', 'platform', meta)).toBeCloseTo(10)
    expect(figureOf('cost', 'site', meta)).toBeCloseTo(20)
    expect(figureOf('roas', 'platform', meta)).toBeCloseTo(5)
    // The store's money is in its own currency: it is never a USD figure in the comparison.
    expect(figureOf('revenue', 'store', meta)).toBeNull()
    expect(input.storeUnattributed).toBe(25)
    expect(input.storeRevenue).toEqual({ amount: 6000, currency: 'SAR' })
  })

  it('draws the path cards, a paired row per platform, the ring, and switches the measure — no sentence of explanation', () => {
    renderWithProviders(<AttributionBoard input={boardInput(match, three)} ar={false} />, { locale: 'en' })
    expect(screen.getByTestId('attribution-board-card-platform')).toHaveTextContent('200')
    expect(screen.getByTestId('attribution-board-card-site')).toHaveTextContent('130')
    expect(screen.getByTestId('attribution-board-card-store')).toHaveTextContent('120')
    // gap = platforms − store (the store is the reference when the project has one): 200 − 120.
    expect(screen.getByTestId('attribution-board-card-gap')).toHaveTextContent('+80')
    expect(screen.getByTestId('attribution-board-gap-meta')).toHaveTextContent('+65')
    expect(screen.getByTestId('attribution-board-ring')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('attribution-board-metric-cost'))
    expect(screen.getByTestId('attribution-board-card-platform')).toHaveTextContent(/^Platforms10(\.0+)? \$$/)
    expect(screen.getByTestId('attribution-board-card-site')).toHaveTextContent(/^Website15(\.\d+)? \$$/)
    // a difference of method is never called a duplicate
    expect(document.body.textContent).not.toMatch(/duplicate|ازدواج/i)
  })

  it('draws without a store: two sources, the gap against the website, and no store card or store ring part', () => {
    renderWithProviders(<AttributionBoard input={boardInput(match, null)} ar={false} />, { locale: 'en' })
    expect(screen.queryByTestId('attribution-board-card-store')).toBeNull()
    expect(screen.getByTestId('attribution-board-card-gap')).toHaveTextContent('+70')
  })

  it('draws the daily line only when a host has at least two days of a source', () => {
    const input = boardInput(match, three)
    const { rerender } = renderWithProviders(<AttributionBoard input={input} ar={false} daily={[{ date: '2026-12-01', platform: 3, site: 2, store: 2 }]} />, { locale: 'en' })
    expect(screen.queryByTestId('attribution-board-line')).toBeNull()
    rerender(<AttributionBoard input={input} ar={false} daily={[{ date: '2026-12-01', platform: 3, site: 2, store: 2 }, { date: '2026-12-02', platform: 4, site: 3, store: null }]} />)
    expect(screen.getByTestId('attribution-board-line')).toBeInTheDocument()
  })

  it('does not use a store that attributes nothing as the reference: no gap against zero, only a neutral total chip', () => {
    const none = { ...three, rows: three.rows.map((r) => ({ ...r, store_confirmed: { orders: 0, revenue: 0, currency: 'SAR' } })), store_unattributed: { orders: 1, revenue: 46.4 } } as unknown as ThreeSourcesPayload
    const input = boardInput(match, none)
    expect(input.has.store).toBe(false)
    expect(input.storeTotal).toBe(1)
    renderWithProviders(<AttributionBoard input={input} ar={false} />, { locale: 'en' })
    expect(screen.queryByTestId('attribution-board-card-store')).toBeNull()
    // the gap is the platforms against the WEBSITE, never against a store with nothing attributed
    expect(screen.getByTestId('attribution-board-card-gap')).toHaveTextContent('+70')
    expect(screen.getByTestId('attribution-board-store-total')).toHaveTextContent('1')
  })

  it('paints each platform in its one fixed platform colour in the ring, whatever its position', () => {
    renderWithProviders(<AttributionBoard input={boardInput(match, three)} ar={false} />, { locale: 'en' })
    const slice = (k: string) => screen.getByTestId(`attribution-board-ring-${k}`).getAttribute('stroke')
    const reversed = { ...match, platforms: [...(match as unknown as { platforms: unknown[] }).platforms].reverse() } as unknown as MatchPayload
    const first = [slice('meta'), slice('snapchat')]
    renderWithProviders(<AttributionBoard input={boardInput(reversed, three)} ar={false} testId="rev" />, { locale: 'en' })
    expect([screen.getByTestId('rev-ring-meta').getAttribute('stroke'), screen.getByTestId('rev-ring-snapchat').getAttribute('stroke')]).toEqual(first)
  })
})

