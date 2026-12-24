import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CompositionTree } from './CompositionTree'
import { StoreReportTab } from './StoreReportTab'
import type { StoreBlockForBoard } from './storeReportDetail'
import { partShown } from './reportSections'

/**
 * REPORT-PART-SWITCHES-001 — every card the server can switch off is known to, and asked for by, the page that draws it. A part in the
 * registry that no renderer asks about would be a switch that does nothing: the defect the Owner found on 2026-12-24.
 */
const read = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8')
const registry = readFileSync(join(__dirname, '..', '..', '..', '..', 'backend', 'app', 'Domains', 'Reports', 'Sections', 'ReportParts.php'), 'utf8')
const parts = [...registry.slice(registry.indexOf('const PARTS'), registry.indexOf('];\n', registry.indexOf('const PARTS'))).matchAll(/^\s+'([a-z_]+)' => \[/gm)].map((m) => m[1])
const typed = [...read('features/reports/reportSections.ts').split('export type ReportPartKey =')[1].split('\n\n')[0].matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
const renderers = ['reports/live/LiveViews.tsx', 'reports/live/LiveSections.tsx', 'reports/live/LiveTables.tsx', 'reports/live/ExecutiveSummary.tsx', 'analytics/StoreOrdersBoard.tsx', 'analytics/StoreIntelligenceBoards.tsx']
  .map((f) => read(`features/${f}`)).join('\n')

/** Drawn from their own payload key, which the server removes: the absence is the switch. */
const BY_ABSENCE = ['ads_funnel', 'store_orders_funnel']
/** `StoreOrdersBoard` filters its ranked cards by `store_${key}`. */
const BY_KEY = ['store_cities', 'store_products']

describe('report parts', () => {
  it('has the same list on the server and here', () => {
    expect(parts.length).toBeGreaterThan(25)
    expect([...typed].sort()).toEqual([...parts].sort())
  })

  it('asks for every part where it is drawn', () => {
    const silent = parts.filter((p) => !renderers.includes(`'${p}'`) && !BY_ABSENCE.includes(p) && !BY_KEY.includes(p))

    expect(silent).toEqual([])
  })

  it('draws every card when the server names none', () => {
    expect(partShown({}, 'store_cities')).toBe(true)
    expect(partShown({ report_parts_off: ['store_cities'] }, 'store_cities')).toBe(false)
    expect(partShown({ report_parts_off: ['store_cities'] }, 'store_status')).toBe(true)
  })

  it('lists a card under its section, after it', () => {
    render(<CompositionTree ar offersViews viewState={() => 'on'} onView={() => {}} control={() => null} rows={[
      { key: 'store_analytics', title_ar: 'المتجر', title_en: 'Store', view: 'store' },
      { key: 'store_match', title_ar: 'مطابقة', title_en: 'Match', view: 'store' },
      { key: 'store_cities', title_ar: 'المدن', title_en: 'Cities', view: 'store', parent: 'store_analytics' },
    ]} />)
    const rows = [...document.querySelectorAll('[data-depth]')].map((e) => [e.getAttribute('data-testid'), e.getAttribute('data-depth')])

    expect(rows).toEqual([['composition-tree-row-store_analytics', '0'], ['composition-tree-row-store_cities', '1'], ['composition-tree-row-store_match', '0']])
  })
})

const c = (current: number) => ({ current, previous: null, change_pct: null })
const store: StoreBlockForBoard = {
  currency: 'SAR',
  orders: { live: 10, confirmed: 9, cancelled: 1, refunded: 0 },
  sales: { gross: c(900), net: c(800), discounts: c(100), shipping: c(20), tax: c(50), refunded: c(0) },
  averages: { aov: 90, items_per_order: 2 },
  customers: { new: 5, returning: 5, repeat_rate: 0.5 },
  top_products: [{ name: 'معمول', quantity: 4, orders: 3, revenue: 300 }],
  trend: [{ date: '2026-12-01', orders: 4, net: 300 }, { date: '2026-12-02', orders: 6, net: 500 }],
  money_withheld_orders: 0,
}

describe('the store cards of a report', () => {
  it('draws them all, and leaves out only the ones switched off', () => {
    const { rerender } = render(<StoreReportTab store={store} ar parts={{}} />)
    for (const id of ['store-board-hero', 'store-board-ladder', 'store-board-products', 'store-board-total']) expect(screen.getByTestId(id)).toBeTruthy()

    rerender(<StoreReportTab store={store} ar parts={{ report_parts_off: ['store_sales_detail', 'store_products', 'store_kpis'] }} />)
    expect(screen.getByTestId('store-board-hero').className).toContain('col-span-3')
    for (const id of ['store-board-ladder', 'store-board-products', 'store-board-total']) expect(screen.queryByTestId(id)).toBeNull()
    expect(screen.queryByTestId('store-board-grid')).toBeNull()
  })
})
