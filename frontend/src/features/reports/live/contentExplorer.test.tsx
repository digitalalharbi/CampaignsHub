import { describe, expect, it } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useState } from 'react'
import type { ReportAd } from '../ReportAdsSection'
import { metricOf, normalizeText, presetOf, productOf, readRows, searchRows, sortKeysFor, sortRows } from './contentExplorerLogic'
import type { LivePayload } from '../api'
import { ContentExplorerToolbar } from './ContentExplorer'
import { applyExplorer, type ExplorerState } from './contentExplorerLogic'

const ad = (name: string, provider: string, spend: number | null, conversions: number | null, roas: number | null, extra: Partial<ReportAd> = {}): ReportAd =>
  ({ name, provider, spend, conversions, roas, ...extra }) as ReportAd

const rows: ReportAd[] = [
  ad('03Dec 2026ــ Ajwa 20 ــ Dastour ــ Story', 'snapchat', 400, 150, 28),
  ad('03Dec 2026ــ Ajwa 6 ــ Dastour ــ Story', 'snapchat', 700, 270, 27),
  ad('04Dec 2026ــ Maamoul 17 ــ Abu Bilal ــ Video', 'tiktok', 600, 40, 5.5),
  ad('04Dec 2026ــ Maamoul 21 ــ Abu Mutref ــ Video', 'tiktok', 520, 165, 20),
  ad('عجوة كرم النخيل', 'google', 980, 531, 36),
  ad('No figures', 'meta', null, null, null),
]

describe('explorer logic', () => {
  it('normalises Arabic and Latin text alike', () => {
    expect(normalizeText('العَجْوَة')).toBe(normalizeText('العجوه'))
    expect(normalizeText('أبو')).toBe(normalizeText('ابو'))
    expect(normalizeText('٢٠٢٦')).toBe('2026')
  })

  it('reads the product from the agency naming style and never guesses otherwise', () => {
    expect(productOf('03Dec 2026ــ Ajwa 20 ــ Dastour ــ Story')).toBe('Ajwa')
    expect(productOf('x ــ Ajwa 2 Maamoul 8 ــ Abu Bilal')).toBe('Ajwa + Maamoul')
    expect(productOf('عجوة كرم النخيل')).toBeNull()
    expect(productOf(null)).toBeNull()
  })

  it('searches every word, across name, platform and product', () => {
    expect(searchRows(rows, 'dastour story')).toHaveLength(2)
    expect(searchRows(rows, 'tiktok')).toHaveLength(2)
    expect(searchRows(rows, 'maamoul')).toHaveLength(2)
    // The platform is found by its Arabic name too, the same as by its English one.
    expect(searchRows(rows, 'تيك توك')).toHaveLength(searchRows(rows, 'tiktok').length)
    expect(searchRows(rows, 'تيك').length).toBeGreaterThan(0)
    expect(searchRows(rows, 'nothing here')).toHaveLength(0)
    expect(searchRows(rows, '   ')).toHaveLength(rows.length)
  })

  it('orders by a figure, rows without it last in either direction, cost lowest first', () => {
    const desc = sortRows(rows, { key: 'spend', dir: 'desc' }).map((r) => r.name)
    expect(desc[0]).toBe('عجوة كرم النخيل')
    expect(desc[desc.length - 1]).toBe('No figures')
    const asc = sortRows(rows, { key: 'spend', dir: 'asc' }).map((r) => r.name)
    expect(asc[asc.length - 1]).toBe('No figures')
  })

  it('totals only what rows carry and never turns a missing figure into zero', () => {
    const r = readRows(rows, 'roas', true)
    expect(r.spend).toBe(3200)
    expect(r.orders).toBe(1156)
    expect(r.roas).not.toBeNull()
    expect(r.count).toBe(6)
    const empty = readRows([ad('x', 'meta', null, null, null)], 'roas', true)
    expect(empty.spend).toBeNull()
    expect(empty.orders).toBeNull()
    expect(empty.roas).toBeNull()
  })

  it('the waste reading keeps big spenders with a weak return', () => {
    const keep = presetOf('waste', rows).keep
    expect(rows.filter(keep).map((r) => r.name)).toContain('04Dec 2026ــ Maamoul 17 ــ Abu Bilal ــ Video')
    expect(rows.filter(keep).map((r) => r.name)).not.toContain('عجوة كرم النخيل')
  })

  it('applies platform and product filters together, and the count matches what is drawn', () => {
    const s: ExplorerState = { query: '', sort: { key: 'spend', dir: 'desc' }, providers: ['snapchat'], formats: [], products: ['Ajwa'], preset: null }
    expect(applyExplorer(rows, s)).toHaveLength(2)
  })
})

function Harness() {
  const [state, setState] = useState<ExplorerState>({ query: '', sort: { key: 'spend', dir: 'desc' }, providers: [], formats: [], products: [], preset: null })
  const visible = applyExplorer(rows, state)

  return (
    <div>
      <ContentExplorerToolbar rows={rows} available={['spend', 'conversions', 'roas']} state={state} setState={(fn) => setState(fn)} shown={visible.length} ar />
      <ul>{visible.map((r) => <li key={r.name} data-testid="row">{r.name}</li>)}</ul>
    </div>
  )
}

describe('explorer UI', () => {
  it('searches live and the count always equals the rows drawn', () => {
    render(<Harness />)
    expect(screen.getAllByTestId('row')).toHaveLength(6)
    expect(screen.getByTestId('live-content-shown').textContent).toContain('6')
    fireEvent.change(screen.getByTestId('live-content-search'), { target: { value: 'maamoul' } })
    expect(screen.getAllByTestId('row')).toHaveLength(2)
    expect(screen.getByTestId('live-content-shown').textContent).toMatch(/2.*6/)
    fireEvent.click(screen.getByTestId('live-content-search-clear'))
    expect(screen.getAllByTestId('row')).toHaveLength(6)
  })

  it('has one order list and nothing else to configure', () => {
    render(<Harness />)
    expect(screen.getByTestId('live-content-search')).toBeInTheDocument()
    expect(screen.getByTestId('live-content-sort')).toBeInTheDocument()
    expect(screen.queryByTestId('live-content-preset-waste')).toBeNull()
    expect(screen.queryByTestId('live-content-analysis')).toBeNull()
  })

  it('switches between highest and lowest first and reorders the rows', () => {
    render(<Harness />)
    const first = () => screen.getAllByTestId('row')[0].textContent
    const high = first()
    expect(screen.getByTestId('live-content-direction')).toHaveAttribute('data-dir', 'desc')
    fireEvent.click(screen.getByTestId('live-content-direction'))
    expect(screen.getByTestId('live-content-direction')).toHaveAttribute('data-dir', 'asc')
    expect(first()).not.toBe(high)
    fireEvent.click(screen.getByTestId('live-content-direction'))
    expect(first()).toBe(high)
  })

  it('draws the four bars of the direction switch in a colour the theme defines', () => {
    render(<Harness />)
    const bars = screen.getByTestId('live-content-direction').querySelectorAll('span[aria-hidden] > span')
    expect(bars).toHaveLength(4)
    bars.forEach((b) => expect(b.className).toMatch(/\bbg-brand-\d+\b/))
  })
})


// CONTENT-SORT-OBJECTIVE-001 — shaped like the rows of a real lead-generation link: the platform's «orders» are a purchase event
// (13) beside 393 leads, the return is 0, and the card's result is the server's verified result.
const lead = (name: string, leads: number | null, orders: number, extra: Partial<ReportAd> = {}): ReportAd =>
  ({ name, provider: 'snapchat', spend: 100, conversions: orders, orders, roas: 0, impressions: 5000, clicks: 50, leads, verified_result: leads === null ? null : { metric: 'form_leads', path: 'lead_form', value: leads }, ...extra }) as ReportAd

const leadRows: ReportAd[] = [lead('A', 393, 13), lead('B', 300, 7), lead('C', 313, 8), lead('D', null, 4)]
const leadPayload = { totals: { spend: 1, impressions: 1, clicks: 1, conversions: 1, roas: 0, leads: 1 }, result_kind: { kind: 'leads', result: { ar: 'العملاء المحتملون', en: 'Leads' }, cost: { ar: 'تكلفة العميل المحتمل', en: 'Cost per lead' } } } as unknown as LivePayload

describe('the order list follows the report objective', () => {
  it('a lead-generation report offers its leads and no orders or return', () => {
    const keys = sortKeysFor(leadPayload, leadRows)
    expect(keys).toEqual(['spend', 'results', 'impressions', 'clicks'])
    expect(keys).not.toContain('conversions')
    expect(keys).not.toContain('roas')
  })

  it('a sales report keeps the list it had', () => {
    const sales = { totals: { spend: 1, conversions: 1, roas: 1, impressions: 1, clicks: 1 } } as unknown as LivePayload
    expect(sortKeysFor(sales, rows)).toEqual(['spend', 'conversions', 'roas'])
  })

  it('orders by the leads the card prints, never by the purchase event, and an absent result goes last', () => {
    const top = sortRows(leadRows, { key: 'results', dir: 'desc' }).map((r) => r.name)
    expect(top).toEqual(['A', 'C', 'B', 'D'])
    expect(sortRows(leadRows, { key: 'results', dir: 'asc' }).map((r) => r.name)).toEqual(['B', 'C', 'A', 'D'])
    expect(metricOf(leadRows[3], 'results')).toBeNull()
  })

  it('reads a row with no verified result from its own reported leads, and never a zero it did not report', () => {
    expect(metricOf({ name: 'x', leads: 40 } as ReportAd, 'results')).toBe(40)
    expect(metricOf({ name: 'x', leads: 0, reported: { leads: false } } as unknown as ReportAd, 'results')).toBeNull()
  })

  it('the toolbar names the figure «النتائج» and shows no orders or return', () => {
    const keys = sortKeysFor(leadPayload, leadRows)
    render(<ContentExplorerToolbar rows={leadRows} available={keys} state={{ query: '', sort: { key: 'spend', dir: 'desc' }, providers: [], formats: [], products: [], preset: null }} setState={() => undefined} shown={4} ar />)
    const text = screen.getByTestId('live-content-explorer').textContent ?? ''
    expect(text).toContain('النتائج')
    expect(text).not.toContain('الطلبات')
    expect(text).not.toContain('العائد')
  })
})

describe('the toolbar on a phone (CONTENT-TOOLBAR-MOBILE-001)', () => {
  it('keeps every control and gives the phone a compact two-row layout: search with an icon-only direction button, then one self-scrolling chip row', () => {
    render(<Harness />)

    const bar = screen.getByTestId('live-content-explorer')
    expect(bar.className).toContain('grid-cols-[minmax(0,1fr)_auto]')
    expect(bar.className).toContain('sm:flex')

    const direction = screen.getByTestId('live-content-direction')
    expect(direction.className).toContain('size-11')
    // The word moves into the button's name on a phone: nothing is lost for a screen reader or a long press.
    expect(direction.getAttribute('aria-label')).toMatch(/اضغط للتبديل|press to switch/i)
    expect(direction.querySelector('span.hidden.sm\\:inline')).not.toBeNull()

    const sort = screen.getByTestId('live-content-sort')
    expect(sort.className).toContain('flex-nowrap')
    expect(sort.className).toContain('overflow-x-auto')
    expect(sort.className).toContain('sm:flex-wrap')
    expect(sort.querySelectorAll('button').length).toBe(3)

    expect(screen.getByTestId('live-content-shown')).toBeInTheDocument()
    expect(screen.getByTestId('live-content-search')).toBeInTheDocument()
  })
})

