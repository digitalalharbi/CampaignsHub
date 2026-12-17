import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { JourneyFunnel, type JourneyStage } from './JourneyFunnel'

const st = (key: string, value: number | null, kind: string, ar = key, en = key): JourneyStage => ({ key, label_ar: ar, label_en: en, value, source: { kind, ar: 'لا يوجد مصدر', en: 'No source' } })
const stages: JourneyStage[] = [
  st('impressions', 1000, 'ad_platforms'), st('clicks', 100, 'ad_platforms'), st('visits', 40, 'ad_platforms'),
  st('product_views', null, 'none'), st('add_to_cart', 20, 'stores'), st('checkout_started', 9528, 'ad_platforms'),
  st('orders', 10, 'stores', 'الطلبات'), st('purchases', 5, 'stores', 'الطلبات'), st('revenue', 871.01, 'stores'),
]

describe('JourneyFunnel', () => {
  it('measures the step rate and the drop-off only between consecutive MEASURED stages of one source', () => {
    render(<JourneyFunnel ar={false} stages={stages} revenue={871.01} currency="USD" aov={87.1} roas={2.5} />)
    expect(screen.getByTestId('journey-rate-clicks')).toHaveTextContent('10%')
    expect(screen.getByTestId('journey-drop-clicks')).toHaveTextContent('90%')
    // The unmeasured product-view stage is skipped: visits → (nothing) → checkout is a different witness, so no rate crosses it.
    expect(screen.getByTestId('journey-stage-product_views')).toHaveTextContent('Not measured')
    // Orders → paid orders is inside the store segment.
    expect(screen.getByTestId('journey-rate-purchases')).toHaveTextContent('50%')
  })

  it('never turns a larger stage into a percentage over 100 — it says the definitions differ', () => {
    render(<JourneyFunnel ar={false} stages={stages} revenue={null} currency="USD" />)
    expect(screen.getByTestId('journey-differs-checkout_started')).toBeInTheDocument()
    expect(screen.queryByTestId('journey-rate-checkout_started')).toBeNull()
  })

  it('names the two stages the payload calls «الطلبات» by what each counts, and closes with revenue', () => {
    render(<JourneyFunnel ar stages={stages} revenue={871.01} currency="USD" aov={87.1} roas={2.5} />)
    expect(screen.getByTestId('journey-stage-orders')).toHaveTextContent('الطلبات (غير الملغاة)')
    expect(screen.getByTestId('journey-stage-purchases')).toHaveTextContent('الطلبات المدفوعة')
    expect(screen.getByTestId('journey-close')).toBeInTheDocument()
  })

  it('states a cross-source bridge as indicative, and draws it only when both ends are measured', () => {
    const { rerender } = render(<JourneyFunnel ar={false} stages={stages} revenue={null} currency="USD" />)
    expect(screen.getByTestId('journey-bridge')).toHaveTextContent('indicative')
    rerender(<JourneyFunnel ar={false} stages={stages.map((s) => (s.key === 'orders' ? { ...s, value: null } : s))} revenue={null} currency="USD" />)
    expect(screen.queryByTestId('journey-bridge')).toBeNull()
  })
})
