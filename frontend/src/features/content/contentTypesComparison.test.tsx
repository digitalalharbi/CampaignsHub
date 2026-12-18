import { describe, expect, it } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { barMetrics, ContentTypesComparison, rankedFormats } from './ContentTypesComparison'
import type { FormatComparisonObjective, FormatComparisonPayload, FormatComparisonRow, FormatComparisonTable } from './api'
import { withFormatComparisonSlides } from '@/features/reports/reportSections'
import { FormatComparisonReportBlock, FormatComparisonSlide } from '@/features/reports/FormatComparisonBlocks'

/**
 * CONTENT-FORMAT-COMPARISON-001 — the comparison draws what the server decided, with switches a reader can use by
 * keyboard, a drill into a format's creatives, and no money on a client's copy.
 */
const row = (format: string, over: Partial<FormatComparisonRow> = {}): FormatComparisonRow => ({
  format, tokens: [], creatives: 2, creatives_with_metrics: 2, spend: 100, spend_withheld: false, spend_original: null, original_currency: null,
  impressions: 10000, clicks: 100, results: 10, results_partial: false, cost_per_result: 10, ctr: 0.01, cpm: 10, cpc: 1, conversion_rate: 0.1,
  roas: null, revenue: null, share_of_spend: 0.5, share_of_results: 0.5, small_sample: false, small_sample_reason: null,
  creative_list: [{ id: `${format}-1`, name: `${format} ad one`, token: format, spend: 60, results: 6, cost_per_result: 10, ctr: 0.01, impressions: 6000, clicks: 60, results_not_attributable: false }],
  creative_list_total: 1, previous: { cost_per_result: 20, results: 5 }, ...over,
})

const sales = (formats: FormatComparisonRow[], over: Partial<FormatComparisonObjective> = {}): FormatComparisonObjective => ({
  family: 'sales', label: { ar: 'المبيعات', en: 'Sales' }, result_metric: 'conversions', cost_metric: 'cpa', lower_is_better: true,
  totals: { creatives: 6, spend: 300, results: 35, cost_per_result: 8.57 }, coverage: { spend_known_share: 0.9, results_known_share: 0.8 },
  reconciles: true, formats, winner: { format: 'video', metric: 'cpa', value: 4 }, winner_refusal: null,
  trend: { metric: 'cpa', result: 'conversions', points: [{ from: '2026-09-01', to: '2026-09-04', formats: { video: { results: 5, cost_per_result: 4 }, image: { results: 2, cost_per_result: 9 } } }] },
  ...over,
})

const payload = (objectives: FormatComparisonObjective[], over: Partial<FormatComparisonPayload> = {}): FormatComparisonPayload => ({
  period: { from: '2026-09-01', to: '2026-09-30' }, previous_period: { from: '2026-08-02', to: '2026-08-31' }, currency: 'SAR',
  totals: { creatives: 6, creatives_with_metrics: 6, spend: 300, reconciles: true }, coverage: { creatives_total: 6, creatives_known: 5, spend_known_share: 0.9 },
  objectives, sample_rule: { minimum_creatives: 2, material_share: 0.01 }, ...over,
})

const formats = [
  row('image', { cost_per_result: 9, share_of_spend: 0.6, share_of_results: 0.3, ctr: 0.02 }),
  row('video', { cost_per_result: 4, share_of_spend: 0.3, share_of_results: 0.6, ctr: 0.005 }),
  row('carousel', { creatives: 1, small_sample: true, small_sample_reason: 'fewer_creatives_than_minimum', cost_per_result: 1, share_of_spend: 0.05, share_of_results: 0.05 }),
  row('unclassified', { tokens: [{ token: 'story_ad', creatives: 1 }], cost_per_result: 12, share_of_spend: 0.05, share_of_results: 0.05 }),
]

describe('the content type comparison', () => {
  it('switches the donut between spend and results, and the bars between metrics', () => {
    renderWithProviders(<ContentTypesComparison data={payload([sales(formats)])} ar={false} />, { locale: 'en' })

    const donut = screen.getByTestId('format-donut')
    expect(donut).toHaveAttribute('data-basis', 'spend')
    expect(donut.getAttribute('data-slices')).toContain('image:0.6000')
    fireEvent.click(screen.getByTestId('format-share-results'))
    expect(screen.getByTestId('format-donut')).toHaveAttribute('data-basis', 'results')
    expect(screen.getByTestId('format-donut').getAttribute('data-slices')).toContain('video:0.6000')
    expect(screen.getByTestId('format-share-results')).toHaveAttribute('aria-checked', 'true')

    expect(screen.getByTestId('format-bars')).toHaveAttribute('data-metric', 'cost_per_result')
    fireEvent.click(screen.getByTestId('format-metric-ctr'))
    expect(screen.getByTestId('format-bars')).toHaveAttribute('data-metric', 'ctr')
    expect(screen.getByTestId('format-bars').getAttribute('data-values')).toContain('Image:0.02')
    // ROAS is not offered where no format reported a return.
    expect(screen.queryByTestId('format-metric-roas')).toBeNull()
  })

  it('names the kinds through the one vocabulary, marks the small sample, and states the server’s verdict', () => {
    renderWithProviders(<ContentTypesComparison data={payload([sales(formats)])} ar />, { locale: 'ar' })

    expect(screen.getByTestId('format-winner')).toHaveTextContent('فيديو · الأقل تكلفة للنتيجة')
    const carousel = screen.getByTestId('format-row-carousel')
    expect(within(carousel).getByTestId('format-small-sample')).toHaveTextContent('عينة صغيرة')
    expect(within(screen.getByTestId('format-row-unclassified')).getByText('غير مصنّف')).toBeInTheDocument()
    expect(screen.getByTestId('format-tokens')).toHaveTextContent('story_ad')
    expect(screen.getByTestId('format-coverage')).toHaveTextContent('90%')
    // The unclassified slice ranks last whatever its cost; a format without a figure is never ranked as a zero.
    // The server's verdict leads the ranking: a small sample (carousel, cheaper on two ads) never sits above the format
    // the card calls «الأقل تكلفة», and a client — who has no cost to sort on — sees «الأنسب» first, not second.
    expect(rankedFormats(sales(formats)).map((f) => f.format)).toEqual(['video', 'carousel', 'image', 'unclassified'])
    const clientCopy = sales(formats.map((f) => ({ ...f, cost_per_result: null, results: f.format === 'image' ? 30 : 10 })))
    expect(rankedFormats(clientCopy)[0].format).toBe('video')
  })

  it('leads with a big card per format — result and cost of a result — with sub-cards, then charts, then a short table', () => {
    renderWithProviders(<ContentTypesComparison data={payload([sales(formats)])} ar />, { locale: 'ar' })

    const order = Array.from(screen.getByTestId('format-objective-sales').querySelectorAll('[data-testid]')).map((e) => e.getAttribute('data-testid'))
    expect(order.indexOf('format-cards')).toBeLessThan(order.indexOf('format-donut'))
    expect(order.indexOf('format-donut')).toBeLessThan(order.indexOf('format-top-creatives'))
    const video = screen.getByTestId('format-card-video')
    expect(within(video).getByText('فيديو')).toBeInTheDocument()
    expect(screen.getByTestId('format-card-results-video')).toHaveTextContent('10')
    expect(screen.getByTestId('format-card-cost-video')).toHaveTextContent('4')
    expect(within(video).getByText('CPM')).toBeInTheDocument()
    expect(within(screen.getByTestId('format-card-shares-video')).getByText('60.0%')).toBeInTheDocument()
    // The only table on screen is the short top-content list: five rows a page.
    expect(screen.queryByTestId('format-table')).toBeNull()
    expect(screen.getByTestId('format-top-creatives')).toBeInTheDocument()
  })

  it('never lets a percentage trail a cost label in the page text (the Analytics unit guard)', () => {
    // The e2e guard flattens the page to text and refuses «CPM|CPA|ROAS|تكلفة النتيجة … 12%» within 24 characters.
    const MONEY_AS_PERCENT = /\b(CPC|CPM|CPA|ROAS|تكلفة النقرة|تكلفة الألف ظهور|تكلفة النتيجة|معدل العائد)\b[^%\n]{0,24}\d[\d,.]*\s*%/
    for (const ar of [true, false]) {
      const { container, unmount } = renderWithProviders(<ContentTypesComparison data={payload([sales(formats)])} ar={ar} />, { locale: ar ? 'ar' : 'en' })
      const text = (container.textContent ?? '')
      const flat = Array.from(container.querySelectorAll('article')).map((a) => (a as HTMLElement).innerText ?? a.textContent ?? '').join(' ').replace(/\s+/g, ' ')
      expect(flat).not.toMatch(MONEY_AS_PERCENT)
      expect(text).toContain('ر.س')
      unmount()
    }
  })

  it('opens a format’s creatives and closes them again, by keyboard-reachable buttons', () => {
    renderWithProviders(<ContentTypesComparison data={payload([sales(formats)])} ar={false} />, { locale: 'en' })

    const open = screen.getByTestId('format-drill-video')
    expect(open.tagName).toBe('BUTTON')
    expect(open).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(open)
    expect(screen.getByTestId('format-drill-video')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('format-drill')).toHaveAttribute('data-format', 'video')
    expect(within(screen.getByTestId('format-drill')).getByText('video ad one')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('format-drill-close'))
    expect(screen.queryByTestId('format-drill')).toBeNull()
  })

  it('gives a client results and shares — no spend, no cost, no money metric', () => {
    const client = payload([sales(formats.map((f) => ({ ...f, spend: null, cost_per_result: null, cpm: null, cpc: null, share_of_spend: null })), { winner: { format: 'video', metric: 'cpa', value: null } })], { currency: null, spend_hidden: true })
    renderWithProviders(<ContentTypesComparison data={client} ar />, { locale: 'ar' })

    expect(screen.queryByTestId('format-share')).toBeNull()
    expect(screen.getByTestId('format-donut')).toHaveAttribute('data-basis', 'results')
    expect(screen.queryByTestId('format-metric-cost_per_result')).toBeNull()
    expect(screen.queryByTestId('format-metric-cpm')).toBeNull()
    expect(screen.getByTestId('format-winner')).toHaveTextContent('الأنسب للهدف')
    expect(within(screen.getByTestId('format-top-creatives')).queryByText('التكلفة')).toBeNull()
    expect(screen.queryByTestId('format-card-cost-video')).toBeNull()
    expect(within(screen.getByTestId('format-card-shares-video')).queryByText('الإنفاق')).toBeNull()
    expect(barMetrics(client.objectives[0], true)).toEqual(['results', 'ctr', 'conversion_rate'])
  })

  it('never compares results across objectives: one tab per objective', () => {
    const traffic = sales([row('image', { cost_per_result: 0.5 })], { family: 'traffic', label: { ar: 'الزيارات', en: 'Traffic' }, result_metric: 'clicks', cost_metric: 'cpc', winner: null, winner_refusal: 'fewer_than_two_comparable_formats' })
    renderWithProviders(<ContentTypesComparison data={payload([sales(formats), traffic])} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('format-objective-sales')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('format-objective-tab-traffic'))
    expect(screen.getByTestId('format-objective-traffic')).toBeInTheDocument()
    expect(screen.queryByTestId('format-objective-sales')).toBeNull()
    expect(screen.getByTestId('format-no-winner')).toHaveTextContent('Not enough to compare')
  })
})

describe('the report part — one comparison table (REPORT-FORMAT-COMPARE-TABLE-001)', () => {
  interface Page { id: string; type: string; order: number; visible: boolean; range?: [number, number] }
  const salesTable = (over: Partial<FormatComparisonTable> = {}): FormatComparisonTable => ({
    rows: ['spend', 'impressions', 'clicks', 'add_to_cart', 'purchases', 'revenue', 'roas'],
    formats: [{ format: 'video', creatives: 6, small_sample: false }, { format: 'image', creatives: 5, small_sample: false }, { format: 'carousel', creatives: 1, small_sample: true }],
    cells: {
      spend: { video: 1000, image: 500, carousel: 0 },
      impressions: { video: 50000, image: 40000, carousel: 0 },
      clicks: { video: 900, image: 400, carousel: 0 },
      add_to_cart: { video: null, image: null, carousel: null },
      purchases: { video: 40, image: 10, carousel: 0 },
      revenue: { video: 4200, image: 1050, carousel: 0 },
      roas: { video: 4.2, image: 2.1, carousel: null },
    },
    better: { impressions: 'higher', clicks: 'higher', add_to_cart: 'higher', purchases: 'higher', revenue: 'higher', roas: 'higher' },
    labels: { spend: { ar: 'الإنفاق', en: 'Spend' }, impressions: { ar: 'مرات الظهور', en: 'Impressions' }, clicks: { ar: 'النقرات', en: 'Clicks' }, add_to_cart: { ar: 'الإضافة للسلة', en: 'Add to cart' }, purchases: { ar: 'الطلبات', en: 'Purchases' }, revenue: { ar: 'الإيراد', en: 'Revenue' }, roas: { ar: 'معدل العائد', en: 'ROAS' } },
    kinds: { spend: 'money', impressions: 'count', clicks: 'count', add_to_cart: 'count', purchases: 'count', revenue: 'money', roas: 'multiplier' },
    verdict_order: ['roas', 'purchases', 'revenue', 'cpa'],
    ...over,
  })
  const report = (table: FormatComparisonTable | null, audience = 'internal', over: Partial<FormatComparisonPayload> = {}) => ({
    audience, report_sections: ['content_format_comparison'], content_format_comparison: payload([sales(formats)], { table, ...over }),
  })

  it('adds ONE page per report, and none where the reader has nothing to read', () => {
    expect(withFormatComparisonSlides<Page>([], report(salesTable())).map((s) => s.type)).toEqual(['__formats'])
    expect(withFormatComparisonSlides<Page>([], { ...report(salesTable()), report_sections: ['kpis'] })).toEqual([])
    expect(withFormatComparisonSlides<Page>([], report(null))).toEqual([])
    const moneyOnly = salesTable({ rows: ['spend', 'roas'] })
    expect(withFormatComparisonSlides<Page>([], report(moneyOnly, 'client', { spend_hidden: true }))).toEqual([])
    expect(withFormatComparisonSlides<Page>([], report(moneyOnly))).toHaveLength(1)
  })

  it('draws a column per type and a row per KPI — no empty row, no empty column, no 0 or «—»', () => {
    renderWithProviders(<FormatComparisonSlide data={report(salesTable())} />, { locale: 'ar' })
    const table = screen.getByTestId('format-table')

    expect(within(table).getByTestId('format-col-video')).toBeInTheDocument()
    expect(within(table).getByTestId('format-col-image')).toBeInTheDocument()
    expect(within(table).queryByTestId('format-col-carousel')).toBeNull()
    expect(within(table).queryByTestId('format-row-add_to_cart')).toBeNull()
    expect(within(table).getAllByRole('row').slice(1).map((r) => r.getAttribute('data-testid'))).toEqual(
      ['format-row-spend', 'format-row-impressions', 'format-row-clicks', 'format-row-purchases', 'format-row-revenue', 'format-row-roas'],
    )
    expect(table.textContent).not.toMatch(/—/)
    expect(screen.getByTestId('format-cell-roas-video')).toHaveAttribute('data-winner', 'true')
    expect(screen.getByTestId('format-cell-spend-video')).not.toHaveAttribute('data-winner')
  })

  it('states one verdict line on the objective’s lead figure — only with data and a sufficient sample', () => {
    const shown = renderWithProviders(<FormatComparisonSlide data={report(salesTable())} />, { locale: 'ar' })
    expect(screen.getByTestId('format-table-verdict')).toHaveTextContent('فيديو أعلى معدل العائد: 4.20× مقابل 2.10×')
    shown.unmount()

    const small = salesTable({ formats: [{ format: 'video', creatives: 1, small_sample: true }, { format: 'image', creatives: 5, small_sample: false }] })
    renderWithProviders(<FormatComparisonSlide data={report(small)} />, { locale: 'ar' })
    expect(screen.queryByTestId('format-table-verdict')).toBeNull()
  })

  it('a client copy draws no money row and states its verdict on a result, not on money', () => {
    renderWithProviders(<FormatComparisonReportBlock payload={report(salesTable(), 'client', { spend_hidden: true })} ar />, { locale: 'ar' })
    const table = screen.getByTestId('format-table')

    for (const money of ['spend', 'revenue', 'roas']) expect(within(table).queryByTestId(`format-row-${money}`)).toBeNull()
    expect(within(table).getByTestId('format-row-purchases')).toBeInTheDocument()
    expect(screen.getByTestId('format-table-verdict')).toHaveTextContent('الطلبات')
    expect(screen.getByTestId('format-table-verdict').textContent).not.toMatch(/×|(?:SAR|ر\.س)/)
  })

  // FORMAT-COMPARE-INTERACTIVE-001 — the live report reads one figure at a time, as bars, with the table one click away.
  it('the live block draws the one board: ranked by the lead figure with the best type marked, and the figure switches on click', () => {
    renderWithProviders(<FormatComparisonReportBlock payload={report(salesTable())} ar />, { locale: 'ar' })
    // opens sorted on the objective's lead figure (ROAS for sales): the best type first and starred
    const rowsNow = () => screen.getAllByRole('row').slice(1)
    expect(rowsNow()[0]).toHaveTextContent('فيديو')
    expect(within(rowsNow()[0]).getByLabelText('الأفضل')).toBeInTheDocument()
    expect(screen.queryByTestId('format-board-row-carousel')).toBeNull()

    fireEvent.click(screen.getAllByRole('button', { name: 'النقرات' })[0])
    const video = screen.getByTestId('format-board-row-video').closest('tr') as HTMLElement
    expect(video).toHaveTextContent('900')
    expect(video).toHaveTextContent('69%') // 900 of 1,300 — a share only for an additive figure
    expect(screen.getByTestId('format-board-row-image').closest('tr')).toHaveTextContent('31%')
    // the server's table is still there, one click away
    expect(screen.getByTestId('format-table-toggle')).toBeInTheDocument()
  })

  it('a client never gets a money figure to choose, and a missing figure is a dash, not a zero', () => {
    const t = salesTable({ rows: ['clicks', 'ctr', 'revenue'], cells: { clicks: { video: 900, image: 400 }, ctr: { video: 0.018, image: 0.01 }, revenue: { video: 4200, image: 1050 } }, kinds: { clicks: 'count', ctr: 'rate', revenue: 'money' }, better: { clicks: 'higher', ctr: 'higher', revenue: 'higher' }, labels: { clicks: { ar: 'النقرات', en: 'Clicks' }, ctr: { ar: 'معدل النقر', en: 'CTR' }, revenue: { ar: 'الإيراد', en: 'Revenue' } }, verdict_order: [] })
    renderWithProviders(<FormatComparisonReportBlock payload={report(t, 'client', { spend_hidden: true })} ar />, { locale: 'ar' })
    expect(screen.queryByRole('button', { name: 'الإيراد' })).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'معدل النقر' })[0])
    expect(screen.getByTestId('format-board-row-video').closest('tr')?.textContent).toContain('1.8%')
  })

  // FORMAT-COMPARE-REPORT-UNIFY-001 — the report's page on screen is the same board; paper keeps the table.
  it('the report page on screen draws the board, with the table one click away', () => {
    renderWithProviders(<FormatComparisonSlide data={report(salesTable())} interactive />, { locale: 'ar' })
    expect(screen.getByTestId('format-interactive')).toBeInTheDocument()
    expect(screen.getByTestId('format-board')).toBeInTheDocument()
    expect(screen.getByTestId('format-table-toggle')).toBeInTheDocument()
    expect(screen.getAllByText('مقارنة أنواع المحتوى')).toHaveLength(1)
  })

  it('draws nothing where the server did not name the part', () => {
    renderWithProviders(<FormatComparisonReportBlock payload={{ ...report(salesTable()), report_sections: ['kpis'] }} ar />, { locale: 'ar' })
    expect(screen.queryByTestId('report-format-comparison')).toBeNull()
  })
})
