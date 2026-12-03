import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { LiveSharedReport } from '../LiveSharedReport'
import { LivePlatformComparison } from '../LiveDetailTables'
import type { LivePayload } from '../api'
import type { ReportAd } from '../ReportAdsSection'
import { ContentGroupStrip } from './LiveContentGroups'
import { LeadFigure } from './LeadFigure'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  fetchLiveShared: vi.fn(),
  fetchLiveContent: vi.fn(),
}))

import { fetchLiveShared } from '../api'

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

/*
 * REPORT-TABLES-USUAL-001 — Owner 2026-12-03 03:40, with the same picture: «هل تم معالجة الخط تحت الارقام لانه مزعج جدا اعتمد بنفس
 * الفكرة بالصورة المرفقة». The tables tab follows it too: the daily log, platforms, accounts and content each carry one bar a row
 * beside the leading figure and none under a number.
 */
const days = Array.from({ length: 6 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, impressions: 1000 + i * 100, clicks: 10 + i, purchases: 5 + i, spend: 100 + i }))
const ad = (name: string, provider: string, spend: number) => ({ name, provider, content_key: `${provider}-${name}`, metrics: { spend, impressions: 4000, clicks: 80, roas: 2.1 } })

function serve(extra: Record<string, unknown> = {}) {
  vi.mocked(fetchLiveShared).mockImplementation(async () => ({
    status: 200,
    envelope: { data: {
      period: { from: '2026-11-01', to: '2026-11-06', days: 6, mode: 'rolling', kind: 'custom', grain: 'day' },
      currency: 'USD',
      totals: { spend: 940, impressions: 487_000, clicks: 7170, conversions: 52, purchases: 52, revenue: 3200, roas: 3.4, ctr: 0.0147 },
      deltas: {},
      timeseries: days,
      daily_rows: days,
      platforms: [snap, meta],
      campaigns: [],
      funnel: [],
      ads: [], ads_weakest: [], ads_groups: [], ads_roster: [ad('Reel one', 'snapchat', 300), ad('Reel two', 'meta', 120)],
      creatives_in_scope: 2,
      sections: {},
      store_funnel: null,
      freshness: [],
      available: { providers: ['snapchat', 'meta'], campaigns: [], earliest: '2026-11-01', latest: '2026-11-06' },
      metrics: [],
      applied: { from: '2026-11-01', to: '2026-11-06', providers: [], campaigns: [] },
      detail_level: 'detailed',
      accounts: [{ provider: 'snapchat', account_name: 'Account A', spend: 630, impressions: 367_000, clicks: 5070, purchases: 40, revenue: 2500 }],
      report_views: ['summary', 'platforms', 'content', 'tables'],
      report_sections: ['kpis', 'platform_comparison', 'content_performance', 'daily_records', 'detailed_tables', 'account_breakdown'],
      ...extra,
    } },
  }) as never)
}

afterEach(() => vi.clearAllMocks())

describe('the tables tab of a live link', () => {
  it('gives each row of each table exactly one bar, beside its leading figure, and none under a number', async () => {
    serve()
    renderWithProviders(<LiveSharedReport token="tok" currency="USD" form="detailed" />, { route: '/r/tok?view=tables' })

    for (const id of ['tables-days', 'tables-platforms', 'tables-accounts', 'tables-content']) {
      const table = await screen.findByTestId(id)
      const rows = within(table).getAllByRole('row').slice(1).filter((r) => r.getAttribute('aria-hidden') !== 'true')

      expect(rows.length, id).toBeGreaterThan(0)
      for (const row of rows) expect(within(row).getAllByTestId('lead-figure'), id).toHaveLength(1)
      expect(barUnderAFigure(table), `${id} draws a bar under a figure`).toBeNull()
      expect(table.querySelector('.decoration-dotted'), `${id} underlines a figure`).toBeNull()
    }
  })

  it('keeps the daily log to delivery — date, impressions, clicks, spend last — and leads it with impressions', async () => {
    serve()
    renderWithProviders(<LiveSharedReport token="tok" currency="USD" form="detailed" />, { route: '/r/tok?view=tables' })

    const log = await screen.findByTestId('tables-days')
    const heads = within(log).getAllByRole('columnheader').map((h) => h.textContent?.replace(/[↑↓↕]/g, '').trim())
    expect(heads).toEqual(['Date', 'Impressions', 'Clicks', 'Spend'])

    const first = within(log).getAllByRole('row')[1]!
    const cells = within(first).getAllByRole('cell')
    // Newest day first: 2026-11-06 with 1,500 impressions, the most of the period.
    expect(within(first).getByRole('rowheader')).toHaveTextContent('2026-11-06')
    expect(within(cells[0]!).getByTestId('lead-figure')).toHaveTextContent('1.5K')
    expect(within(cells[cells.length - 1]!).queryByTestId('lead-figure')).toBeNull()
  })

  it('moves the bar to the next figure the link shows: clicks when impressions are not a chosen column', async () => {
    serve({ columns: { days: ['clicks', 'spend'] } })
    renderWithProviders(<LiveSharedReport token="tok" currency="USD" form="detailed" />, { route: '/r/tok?view=tables' })

    const log = await screen.findByTestId('tables-days')
    const first = within(log).getAllByRole('row')[1]!
    const cells = within(first).getAllByRole('cell')

    expect(cells).toHaveLength(2)
    expect(within(cells[0]!).getByTestId('lead-figure')).toHaveTextContent('15')
    expect(within(cells[1]!).queryByTestId('lead-figure')).toBeNull()
  })

  it('draws the return as a plain figure', async () => {
    serve()
    renderWithProviders(<LiveSharedReport token="tok" currency="USD" form="detailed" />, { route: '/r/tok?view=tables' })

    const platforms = await screen.findByTestId('tables-platforms')
    const roas = within(platforms).getByText('3.97×')

    expect(roas.className).not.toMatch(/text-success|text-danger|font-extrabold/)
  })
})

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
