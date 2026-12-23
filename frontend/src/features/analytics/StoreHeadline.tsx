import type { ReactNode } from 'react'
import { ArrowUpLeft, ArrowUpRight } from 'lucide-react'
import { StoreIcon } from '@/components/brand/StoreMark'
import { FitCompactProvider } from '@/components/fit/AgencyFit'
import { Sparkline } from '@/components/patterns/Visuals'
import { StatCard } from '@/components/ui/StatCard'
import { money, num, percent } from './format'
import { Num } from '@/components/ui/Num'

/**
 * DESIGN-CONSTITUTION-001 — the summary's store headline (Owner 2026-12-17: «الموقع · التفاصيل … عدّلها إلى شكل إبداعي واربطها
 * بالمتجر بدل الموقع», reference image 3).
 *
 * The strip used to print four website figures (visits, orders, sales, conversion) from the site's analytics — numbers the store
 * itself does not state. It now reads the MERCHANT'S ledger: a lead card with the orders and their daily line, small cards beside it
 * for sales before discounts (how a merchant counts them), the average order and the new-versus-returning customers as one
 * segmented bar, and the share of orders that were cancelled or refunded. Money is in the reporting currency; the net sales stay
 * out of the headline. Where no store is connected the caller keeps the website strip — a store figure is never invented.
 */
export interface StoreHeadlineData {
  currency: string | null
  orders: { live: number; confirmed: number; cancelled: number; refunded: number }
  sales: { gross?: { current: number | null; previous: number | null } }
  averages: { aov: number | null }
  customers: { new: number; returning: number; repeat_rate: number | null }
  trend: Array<{ date: string; orders: number; net: number | null }>
  /** True when only the summary's own orders are known: the cancelled share is then not a zero but unknown. */
  partial?: boolean
  /** STORE-MARK-FOLLOWS-STORE-001 — the linked stores' platforms: on the analytics reading itself, in a report under `detail`. */
  stores?: string[]
  detail?: { stores?: string[] } | null
}

export function StoreHeadline({ store, ar, onOpen, extraCards }: { store: StoreHeadlineData; ar: boolean; onOpen?: () => void; extraCards?: ReactNode }) {
  const gross = store.sales.gross
  const cancelledShare = store.partial ? null : store.orders.live + store.orders.cancelled > 0 ? (store.orders.cancelled + store.orders.refunded) / (store.orders.live + store.orders.cancelled) : null
  const people = store.customers.new + store.customers.returning
  const points = store.trend.map((p) => ({ date: p.date, value: p.orders }))

  return (
    <section data-testid="store-headline" aria-label={ar ? 'المتجر' : 'Store'} className="min-w-0 rounded-2xl border border-border bg-surface p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-text-primary"><StoreIcon stores={store.stores ?? store.detail?.stores} size={15} />{ar ? 'المتجر' : 'Store'}</span>
        {onOpen && (
          <button type="button" data-testid="store-headline-open" onClick={onOpen} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
            {ar ? 'تحليلات المتجر' : 'Store analytics'}<ArrowUpLeft size={13} className="rtl:hidden" aria-hidden /><ArrowUpRight size={13} className="hidden rtl:block" aria-hidden />
          </button>
        )}
      </div>
      <FitCompactProvider value={false}>
        <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <StatCard
            lead
            label={ar ? 'طلبات المتجر' : 'Store orders'}
            value={num(store.orders.live)}
            testid="store-headline-orders"
            hint={ar ? 'غير الملغاة' : 'Not cancelled'}
            spark={<Sparkline points={points} width={220} height={34} testId="store-headline-spark" />}
          />
          <FitCompactProvider value>
            <div className="grid min-w-0 grid-cols-2 gap-2">
              <StatCard label={ar ? 'المبيعات قبل الخصومات' : 'Sales before discounts'} value={money(gross?.current ?? null, store.currency ?? undefined)} testid="store-headline-gross" delta={gross ? { metric: 'revenue', current: gross.current, previous: gross.previous } : undefined} />
              <StatCard label={ar ? 'متوسط السلة' : 'Average order'} value={money(store.averages.aov, store.currency ?? undefined)} testid="store-headline-aov" />
              <div data-testid="store-headline-customers" className="min-w-0 rounded-2xl border border-border bg-surface px-3 py-2">
                <p className="text-xs font-semibold text-text-secondary">{ar ? 'عملاء جدد مقابل عائدين' : 'New vs returning customers'}</p>
                {people > 0 ? (
                  <>
                    <span className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                      <span className="h-full bg-brand-500" style={{ width: `${(store.customers.new / people) * 100}%` }} />
                      <span className="h-full bg-info" style={{ width: `${(store.customers.returning / people) * 100}%` }} />
                    </span>
                    <p className="mt-1 flex justify-between text-xs font-semibold text-text-primary"><Num className="tnum">{num(store.customers.new)}</Num><Num className="tnum">{num(store.customers.returning)}</Num></p>
                  </>
                ) : <p className="mt-1 text-sm font-bold text-text-muted">—</p>}
              </div>
              <StatCard label={ar ? 'ملغاة أو مستردة' : 'Cancelled or refunded'} value={cancelledShare === null ? '—' : percent(cancelledShare, cancelledShare < 0.1 ? 1 : 0)} testid="store-headline-cancelled" />
              {extraCards}
            </div>
          </FitCompactProvider>
        </div>
      </FitCompactProvider>
    </section>
  )
}
