import { describe, expect, it } from 'vitest'
import { withGa4Slides } from './reportSections'

/** REPORT-WEBSITE-TAB-001 — the saved report's pages follow the live link's tab order, and the summary strip sits with the summary. */
interface Page { id: string; type: string; order: number; visible: boolean; range?: [number, number] }

const data = {
  website_layout: 1,
  report_sections: ['ga4_overview', 'ga4_acquisition', 'ga4_attribution', 'ga4_platform_gap', 'ga4_gap_reasons', 'ga4_classification', 'ga4_tables', 'ga4_products', 'ga4_pulse'],
  ga4_pulse: { kpis: [] }, ga4_overview: {}, ga4_acquisition: {}, ga4_attribution: { platforms: [{}] }, ga4_platform_gap: {}, ga4_gap_reasons: {},
  ga4_classification: { groups: { channel: { rows: [{}] } } }, ga4_tables: { tables: { sources: { rows: [{}] } } }, ga4_products: { table: { rows: [{}] } },
}
const base: Page[] = [
  { id: 'cover', type: 'cover', order: 0, visible: true },
  { id: 'exec', type: 'executive_summary', order: 1, visible: true },
  { id: 'cmp', type: 'platform_comparison', order: 2, visible: true },
]

describe('the saved report and the PDF follow the website tab', () => {
  it('places the website pages in the live tab order and prints no page for the headline strip', () => {
    const slides = withGa4Slides<Page>([...base], data)

    expect(slides.map((s) => s.type)).toEqual([
      'cover', 'executive_summary', 'platform_comparison',
      '__ga4_overview', '__ga4_acquisition', '__ga4_attribution', '__ga4_reasons', '__ga4_classification', '__ga4_tables', '__ga4_products',
    ])
  })

  it('prints one comparison page and one products table: the match replaces the older comparison, the products part owns products', () => {
    const withProducts = { ...data, ga4_tables: { tables: { sources: { rows: [{}] }, products: { rows: [{}] } } } }
    const paper = withGa4Slides<Page>([...base], withProducts, true)

    expect(paper.some((s) => s.type === '__ga4_gap')).toBe(false)
    expect(paper.filter((s) => s.id.startsWith('__ga4_table:products'))).toEqual([])
    expect(paper.filter((s) => s.type === '__ga4_products')).toHaveLength(1)
    // Without the attribution part the older comparison stands, and without the products part the sources table keeps its products.
    const noMatch = withGa4Slides<Page>([...base], { ...withProducts, report_sections: (data.report_sections ?? []).filter((k) => k !== 'ga4_attribution' && k !== 'ga4_products') }, true)
    expect(noMatch.some((s) => s.type === '__ga4_gap')).toBe(true)
    expect(noMatch.some((s) => s.id.startsWith('__ga4_table:products'))).toBe(true)
  })

  it('never prints a page twice', () => {
    for (const paged of [false, true]) {
      const ids = withGa4Slides<Page>([...base], data, paged).map((s) => s.id)
      expect(new Set(ids).size, `paged=${paged}`).toBe(ids.length)
    }
  })

  it('renders a snapshot frozen before the website tab exactly as it was frozen: old order, the pulse page kept', () => {
    const { website_layout: _stamp, ...frozen } = data
    expect(withGa4Slides<Page>([...base], frozen).map((s) => s.type)).toEqual([
      'cover', 'executive_summary', 'platform_comparison',
      '__ga4_overview', '__ga4_acquisition', '__ga4_gap', '__ga4_pulse', '__ga4_attribution', '__ga4_reasons', '__ga4_classification', '__ga4_products', '__ga4_tables',
    ])
    // A new snapshot (stamped) prints no pulse page.
    expect(withGa4Slides<Page>([...base], data).some((s) => s.type === '__ga4_pulse')).toBe(false)
  })

  it('prints the website funnel on its own page, so channels, devices and the funnel never need a page taller than the sheet', () => {
    const funnel = [{ stage: 'sessions', count: 1000 }, { stage: 'add_to_carts', count: 120 }, { stage: 'purchases', count: 30 }]
    const acq = (over: object) => ({ ...data, ga4_acquisition: { channels: [{ key: 'Direct', sessions: 400 }], devices: [{ key: 'mobile', sessions: 380 }], funnel, ...over } })
    const ids = (d: object, paged: boolean) => withGa4Slides<Page>([], d as typeof data, paged).filter((s) => s.type === '__ga4_acquisition').map((s) => s.id)

    // PDF-WEBSITE-FUNNEL-PAGE-001: two pages on paper, one on the screen and on the live link.
    expect(ids(acq({}), true)).toEqual(['__ga4_acquisition:parts', '__ga4_acquisition:funnel'])
    expect(ids(acq({}), false)).toEqual(['__ga4_acquisition'])
    // No funnel to draw (a stage alone, or stages at zero): the one page as before.
    expect(ids(acq({ funnel: [{ stage: 'sessions', count: 1000 }, { stage: 'purchases', count: 0 }] }), true)).toEqual(['__ga4_acquisition'])
    // A funnel and no channel or device: the funnel page alone, never a page of «غير متاح».
    expect(ids(acq({ channels: [], devices: null }), true)).toEqual(['__ga4_acquisition:funnel'])
    // A snapshot frozen before the website tab keeps its one page.
    const { website_layout: _stamp, ...frozen } = acq({})
    expect(ids(frozen, true)).toEqual(['__ga4_acquisition'])
  })

  it('gives a snapshot from before the parts existed no website page', () => {
    expect(withGa4Slides<Page>([...base], { ...data, report_sections: undefined })).toEqual(base)
  })
})
