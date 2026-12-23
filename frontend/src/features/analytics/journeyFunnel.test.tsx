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
    // MEASURES-BY-NATURE: impression → click is the click-through rate, drawn in the head, never a drop; the bars start at the click.
    expect(screen.getByTestId('journey-head-impressions')).toHaveTextContent('1,000')
    expect(screen.getByTestId('journey-head-ctr')).toHaveTextContent('10%')
    expect(screen.queryByTestId('journey-stage-impressions')).toBeNull()
    expect(screen.queryByTestId('journey-drop-clicks')).toBeNull()
    expect(screen.getByTestId('journey-rate-visits')).toHaveTextContent('40%')
    expect(screen.getByTestId('journey-drop-visits')).toHaveTextContent('60%')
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


  it('reads each source in two marks: from its first measured stage to its last, and where it loses the most', () => {
    const journey = [st('impressions', 7_770_000, 'ad_platforms'), st('clicks', 60_092, 'ad_platforms', 'النقرات'), st('visits', 18_088, 'ad_platforms', 'الزيارات'),
      st('product_views', null, 'none'), st('checkout_started', 5_461, 'ad_platforms', 'بدء الدفع')]
    render(<JourneyFunnel ar stages={journey} revenue={null} currency="USD" />)
    expect(screen.getByTestId('journey-overall-platform')).toHaveTextContent('من النقرات إلى بدء الدفع')
    expect(screen.getByTestId('journey-overall-platform')).toHaveTextContent('9.1%')
    expect(screen.getByTestId('journey-leak-platform')).toHaveTextContent('أكبر تسرّب:')
    expect(screen.getByTestId('journey-leak-platform')).toHaveTextContent('الزيارات')
    expect(screen.getByTestId('journey-drop-visits')).toHaveTextContent('تسرّب 70%')
  })

  it('draws a partial stage but measures no rate from it: carts that equal the orders never read 100%', () => {
    const journey = [{ ...st('add_to_cart', 5_650, 'stores'), state: 'partial' as const, note_ar: 'لم تصل من المتجر أي سلة متروكة' }, st('orders', 5_650, 'stores'), st('purchases', 5_514, 'stores')]
    render(<JourneyFunnel ar stages={journey} revenue={null} currency="USD" />)
    expect(screen.getByTestId('journey-stage-add_to_cart').querySelector('[data-partial]')).not.toBeNull()
    expect(screen.queryByTestId('journey-rate-orders')).toBeNull()
    expect(screen.getByTestId('journey-rate-purchases')).toHaveTextContent('98%')
  })

  it('closes on one footer band: the period orders with the store mark, the clock as a city, and the orders make-up', () => {
    const journey = [st('orders', 5_650, 'stores'), st('purchases', 5_514, 'stores')]
    render(<JourneyFunnel ar stages={journey} revenue={402_000} currency="USD" facts={{ orders: 5_690, stores: 1, providers: ['salla'], syncedAt: '2026-12-23T17:23:00Z', timezone: 'Asia/Riyadh' }} />)
    expect(screen.getByTestId('journey-footer-orders')).toHaveTextContent('5,690 طلبًا')
    expect(screen.getByTestId('journey-footer-zone')).toHaveTextContent('بتوقيت الرياض')
    expect(screen.getByTestId('journey-footer-zone')).not.toHaveTextContent('Asia/Riyadh')
    expect(screen.getByTestId('journey-footer-paid')).toHaveTextContent('5,514')
    expect(screen.getByTestId('journey-footer-pending')).toHaveTextContent('136')
    expect(screen.getByTestId('journey-footer-cancelled')).toHaveTextContent('40')
    expect(screen.getByTestId('journey-footer-cancelled')).toHaveTextContent('0.7%')
    expect(screen.getByTestId('journey-footer-bar').children).toHaveLength(3)
  })
})
