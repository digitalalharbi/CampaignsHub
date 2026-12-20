import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { FormatBoard } from './FormatBoard'
import { FormatComparisonStrip } from '@/features/reports/FormatComparisonStrip'
import { unattributedOf, withFrozenWhole } from '@/features/reports/formatStrip'
import type { FormatComparisonPayload } from './api'

/**
 * RECONCILIATION-001 (Owner 2026-12-20) — «الطلبات في الصور 19 والفيديو 13 بينما الإجمالي 170، والباقي وين؟»
 * The types carry what the platforms attributed to an AD; the rest is a row of its own so the parts add up to the report's total.
 */
const payload = (over: Partial<FormatComparisonPayload> = {}): FormatComparisonPayload => ({
  period: { from: '2026-12-01', to: '2026-12-19' }, previous_period: { from: '2026-11-12', to: '2026-11-30' }, currency: 'USD',
  totals: { creatives: 4, creatives_with_metrics: 4, spend: 900, reconciles: true }, coverage: { creatives_total: 4, creatives_known: 4, spend_known_share: 1 },
  objectives: [], sample_rule: { minimum_creatives: 2, material_share: 0.01 },
  table: {
    rows: ['impressions', 'purchases'],
    formats: [{ format: 'image', creatives: 2, small_sample: false }, { format: 'video', creatives: 2, small_sample: false }],
    cells: { impressions: { image: 217134, video: 1920929 }, purchases: { image: 19, video: 13 } },
    better: { impressions: 'higher', purchases: 'higher' },
    labels: { impressions: { ar: 'مرات الظهور', en: 'Impressions' }, purchases: { ar: 'الطلبات', en: 'Orders' } },
    kinds: { impressions: 'count', purchases: 'count' },
    verdict_order: ['purchases', 'impressions'],
  },
  reconciliation: {
    purchases: { total: 170 },
    impressions: { total: 2138063 },
  },
  ...over,
})

describe('the remainder is a row of its own', () => {
  it('draws «not attributed» with the exact remainder, and never names it the best', () => {
    renderWithProviders(<FormatBoard data={payload()} ar={false} client={false} />, { locale: 'en' })

    const row = screen.getByTestId('format-board-row-__unattributed').closest('tr') as HTMLElement
    expect(row).toHaveTextContent('Not attributed')
    expect(row).toHaveTextContent('138')
    expect(within(row).queryByLabelText('Best')).toBeNull()
    // It is the table's last line, outside the sorted rows, whatever the figure chosen.
    expect(row.closest('tfoot')).not.toBeNull()
    // The contributors are still there, with their own figures.
    expect(screen.getByTestId('format-board-row-image').closest('tr')).toHaveTextContent('19')
    expect(screen.getByTestId('format-board-row-video').closest('tr')).toHaveTextContent('13')
  })

  it('states the identity on the coverage chip: the total, what the types carry and what no type carries', () => {
    renderWithProviders(<FormatBoard data={payload()} ar={false} client={false} />, { locale: 'en' })

    expect(screen.getByTestId('format-coverage')).toHaveAttribute('title', expect.stringContaining('170 = 32 + 138 Not attributed'))
  })

  it('draws no remainder row when the server stated no whole, or the types already carry all of it', () => {
    const none = renderWithProviders(<FormatBoard data={payload({ reconciliation: null })} ar={false} client={false} />, { locale: 'en' })
    expect(screen.queryByTestId('format-board-row-__unattributed')).toBeNull()
    none.unmount()

    renderWithProviders(<FormatBoard data={payload({ reconciliation: { purchases: { total: 32 } } })} ar={false} client={false} />, { locale: 'en' })
    expect(screen.queryByTestId('format-board-row-__unattributed')).toBeNull()
  })

  it('the details table adds a «not attributed» and a «total» column that add up on every reconciled row', () => {
    renderWithProviders(<FormatComparisonStrip data={payload()} ar={false} client={false} />, { locale: 'en' })

    expect(screen.getByTestId('format-col-unattributed')).toBeInTheDocument()
    const parts = ['image', 'video'].map((f) => Number(screen.getByTestId(`format-cell-purchases-${f}`).textContent?.replace(/[^\d.]/g, '')))
    const rest = Number(screen.getByTestId('format-unattributed-purchases').textContent?.replace(/[^\d.]/g, ''))
    const total = Number(screen.getByTestId('format-total-purchases').textContent?.replace(/[^\d.]/g, ''))

    expect(parts[0] + parts[1] + rest).toBe(total)
    expect(total).toBe(170)
    // Impressions are fully carried by the types: no remainder cell, and the total still stands.
    expect(screen.getByTestId('format-unattributed-impressions')).toBeEmptyDOMElement()
  })
})

describe('unattributedOf — the remainder is the total less exactly what is drawn', () => {
  const data = payload()

  it('computes it from what the screen shows, so the identity holds whatever was filtered', () => {
    expect(unattributedOf(data, 'purchases', 32)).toEqual({ total: 170, remainder: 138 })
    // A type filtered out of the screen: the remainder grows by exactly what left, the total never moves.
    expect(unattributedOf(data, 'purchases', 19)).toEqual({ total: 170, remainder: 151 })
  })

  it('returns nothing for a missing whole, a count the report did not choose, or half a unit of rounding', () => {
    expect(unattributedOf(data, 'leads', 5)).toBeNull()
    expect(unattributedOf(payload({ reconciliation: { purchases: null } }), 'purchases', 5)).toBeNull()
    expect(unattributedOf(data, 'purchases', 169.6)).toBeNull()
    expect(unattributedOf(null, 'purchases', 1)).toBeNull()
  })
})

describe('a saved report frozen before the server stated the whole', () => {
  it('reads the whole from its own frozen headline figures, so the types and the remainder still add up', () => {
    const frozen = withFrozenWhole(payload({ reconciliation: undefined }), { purchases: 286, conversions: 286, clicks: 38014, spend: 900 })

    expect(frozen.reconciliation?.purchases?.total).toBe(286)
    expect(unattributedOf(frozen, 'purchases', 32)).toEqual({ total: 286, remainder: 254 })
    // A figure the report did not keep has no whole; money is never taken from the headline here.
    expect(frozen.reconciliation?.leads).toBeUndefined()
    expect(frozen.reconciliation?.spend).toBeUndefined()
  })

  it('leaves a payload that already carries the server\'s whole, or a report with no headline, as it is', () => {
    const served = payload()
    expect(withFrozenWhole(served, { purchases: 999 })).toBe(served)
    const bare = payload({ reconciliation: undefined })
    expect(withFrozenWhole(bare, null)).toBe(bare)
    expect(withFrozenWhole(bare, { purchases: 0, clicks: null })).toBe(bare)
  })
})
