import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { LivePlatformComparison } from '../LiveDetailTables'
import type { LivePayload } from '../api'
import type { ReportAd } from '../ReportAdsSection'
import { ContentGroupStrip } from './LiveContentGroups'
import { LeadFigure } from './LeadFigure'

/*
 * REPORT-PLATFORM-TABLE-USUAL-001 — Owner 2026-12-03 02:42, on the Karam Alnakhil link, with a picture of the summary's «مقارنة نتائج
 * المنصات»: «الخطوط اسفل كل رقم مزعجة جدا وغير واضح الهدف منها يبدو انه خطآ! مثل مقارنة آداء المنصات — هذا الانسب الصورة المرفقة وفق
 * العادة». The dashboard's «مقارنة أداء المنصات» is drawn the way that picture is: plain figures, ONE bar a row beside the leading
 * figure, and no line of any kind under a number.
 */
const snap = { provider: 'snapchat', impressions: 367_000, clicks: 5070, purchases: 40, conversions: 40, spend: 630, revenue: 2500, roas: 3.97, ctr: 0.0138 }
const meta = { provider: 'meta', impressions: 120_000, clicks: 2100, purchases: 12, conversions: 12, spend: 310, revenue: 700, roas: 2.26, ctr: 0.0175 }

/** A bar drawn UNDER a figure: the stacked cell the Owner read as an error. */
const barUnderAFigure = (table: HTMLElement) => table.querySelector('td .flex-col > .rounded-full[aria-hidden], th .flex-col > .rounded-full[aria-hidden]')

describe('«مقارنة أداء المنصات» on the dashboard', () => {
  const payload = {
    period: { from: '2026-11-01', to: '2026-11-06', days: 6 }, currency: 'USD',
    totals: { spend: 940 }, platforms: [snap, meta],
    available: { providers: ['snapchat', 'meta'], campaigns: [] }, applied: {}, sections: {},
  } as unknown as LivePayload

  it('draws one bar a row beside the leading figure and no line under any number, keeping the exact figure on hover', () => {
    renderWithProviders(<LivePlatformComparison payload={payload} currency="USD" locale="ar" />)

    const table = screen.getByTestId('live-platform-comparison')
    const rows = within(table).getAllByRole('row').slice(1)

    expect(rows).toHaveLength(2)
    for (const row of rows) expect(within(row).getAllByTestId('lead-figure')).toHaveLength(1)
    expect(barUnderAFigure(table)).toBeNull()
    expect(table.querySelector('.decoration-dotted, .underline')).toBeNull()
    // The exact figure still travels with the abbreviated one.
    expect(table.querySelectorAll('td[title]').length).toBeGreaterThan(0)
    // The ratio is a plain figure, not a pill.
    expect(table.querySelector('td .rounded-full.bg-surface-secondary.px-2')).toBeNull()
  })
})

describe('the bar itself', () => {
  it('sits beside the figure, measures the row’s share, and leaves a phone the figure alone', () => {
    render(<LeadFigure text="27" value={27} max={54} color="#ffcc00" />)

    const figure = screen.getByTestId('lead-figure')
    const track = figure.querySelector('[aria-hidden]') as HTMLElement

    expect(figure.className).toContain('inline-flex')
    expect(figure.className).not.toContain('flex-col')
    expect(track.className).toContain('max-sm:hidden')
    expect((track.firstElementChild as HTMLElement).style.width).toBe('50%')
    expect(figure).toHaveTextContent('27')
  })

  it('draws an empty track for a row with nothing to measure', () => {
    render(<LeadFigure text="—" value={null} max={54} color="#ffcc00" />)

    expect((screen.getByTestId('lead-figure').querySelector('[aria-hidden]')!.firstElementChild as HTMLElement).style.width).toBe('0%')
  })
})

/*
 * CONTENT-GROUPS-HEADING-001 — Owner 2026-12-03: «عالج التداخل بين العنوان "المحتوى في كل المنصات" والبطاقة». `tokens.css` zeroes a
 * heading's own margin outside any layer, so `mb-3` on the h3 never applied and the title sat on the first card (measured on
 * Production: the title's bottom and the card's top on the same pixel).
 */
describe('«المحتوى في كل المنصات»', () => {
  const row = (name: string, provider: string): ReportAd => ({ name, provider, content_key: `${provider}-${name}`, metrics: { spend: 10, orders: 1, revenue: 30 } } as unknown as ReportAd)

  it('keeps its title clear of the cards through a spacing wrapper, never the heading’s own margin', () => {
    render(<ContentGroupStrip rows={[row('24Nov 2026ــ Maamoul ــ Abu Bilal', 'meta'), row('24Nov 2026ــ Ajwa ــ Abu Bilal', 'snapchat')]} currency="USD" ar onOpen={vi.fn()} />)

    const title = within(screen.getByTestId('live-content-groups')).getByRole('heading', { name: 'المحتوى في كل المنصات' })

    expect(title.className).not.toMatch(/(^|\s)m[btyxse]?-/)
    expect(title.parentElement?.className).toContain('mb-3')
  })
})
