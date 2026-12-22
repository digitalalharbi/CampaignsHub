import { ArrowLeft, ArrowRight, CircleDashed, Eye, Footprints, ShoppingBag, ShoppingCart, CreditCard } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent } from './format'
import type { StoreJourneyPayload, StoreJourneyRow } from './storeAnalyticsApi'

/**
 * STORE-JOURNEY-001 (Owner 2026-12-22) — one board for the analytics store tab and the live and saved reports: for each source, the
 * shoppers it brought to the store, how many added to cart, started checkout and ordered. Each rate is read from the step before it.
 * A step the store's script has not reported yet is «—», never a zero, and the board says it is still collecting.
 */
const STAGES = [
  { key: 'visitors', ar: 'زوار', en: 'Visitors', icon: Eye },
  { key: 'carts', ar: 'سلة', en: 'Cart', icon: ShoppingCart },
  { key: 'checkouts', ar: 'دفع', en: 'Checkout', icon: CreditCard },
  { key: 'orders', ar: 'طلب', en: 'Order', icon: ShoppingBag },
] as const
const RATE = { carts: 'cart', checkouts: 'checkout', orders: 'order' } as const
const SEEN = { carts: 'cart', checkouts: 'checkout', orders: 'order' } as const

function Row({ row, peak, data, ar }: { row: StoreJourneyRow; peak: number; data: StoreJourneyPayload; ar: boolean }) {
  const key = row.platform ?? ''
  const color = row.platform ? platformColor(row.platform) : 'var(--text-muted)'
  const Arrow = ar ? ArrowLeft : ArrowRight

  return (
    <div data-testid="store-journey-row" className="flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-surface-elevated p-3">
      <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
        {row.platform ? <ProviderMark provider={key} size={16} bare /> : <Footprints className="size-4 shrink-0 text-ink-muted" aria-hidden />}
        <span className="truncate" title={row.platform ? providerLabel(key, ar ? 'ar' : 'en') : undefined}>{row.platform ? providerLabel(key, ar ? 'ar' : 'en') : (ar ? 'بدون أثر إعلاني' : 'No ad evidence')}</span>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {STAGES.map((s, i) => {
          const value = row[s.key]
          const unseen = s.key !== 'visitors' && !data.steps_seen[SEEN[s.key]]
          const rate = s.key === 'visitors' ? null : row.rates[RATE[s.key]]
          const Icon = s.icon

          return (
            <div key={s.key} className="flex min-w-0 flex-col gap-1">
              <div className="flex items-center gap-1 text-[11px] text-ink-muted"><Icon className="size-3 shrink-0" aria-hidden /><span className="truncate">{ar ? s.ar : s.en}</span>{i > 0 && rate !== null && !unseen && <span className="ms-auto inline-flex items-center gap-0.5 tabular-nums" dir="ltr" title={ar ? 'من الخطوة السابقة' : 'From the step before'}><Arrow className="size-2.5" aria-hidden />{percent(rate)}</span>}</div>
              <div className="text-base font-bold text-ink tabular-nums">{unseen ? '—' : <Num>{num(value)}</Num>}</div>
              <span className="block h-1.5 overflow-hidden rounded-full bg-surface" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${unseen || peak <= 0 ? 0 : Math.max(value > 0 ? 3 : 0, (value / peak) * 100)}%`, background: color }} /></span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function StoreJourneyBoard({ data, ar }: { data: StoreJourneyPayload | undefined; ar: boolean }) {
  if (!data || data.state === 'empty' || !Array.isArray(data.rows) || data.rows.length === 0) return null
  const peak = Math.max(...data.rows.map((r) => r.visitors), 1)

  return (
    <section data-testid="store-journey" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <h3 className="text-sm font-bold text-ink">{ar ? 'رحلة المتسوق حسب المصدر' : 'Shopper journey by source'}</h3>
        {data.state === 'collecting' && (
          <span data-testid="store-journey-collecting" className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[11px] text-ink-muted" title={ar ? 'السلة والدفع تظهر بعد ما يصل أول حدث منها من المتجر' : 'Cart and checkout appear once the store reports its first one'}>
            <CircleDashed className="size-3" aria-hidden />{ar ? 'جارٍ الجمع' : 'Collecting'}
          </span>
        )}
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
        {data.rows.map((r) => <Row key={r.platform ?? '_none'} row={r} peak={peak} data={data} ar={ar} />)}
      </div>
    </section>
  )
}
