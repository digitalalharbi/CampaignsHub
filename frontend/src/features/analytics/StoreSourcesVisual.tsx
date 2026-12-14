import { Globe2, MousePointerClick, ShoppingBag } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ShareRing } from '@/features/reports/CompactShares'
import type { SharePart } from '@/features/reports/ShareTiles'
import { money, num, percent } from './format'
import type { SourceRow } from './storeAnalyticsApi'

/**
 * STORE-SOURCES-VISUAL-001 (Owner 2026-12-14, «التفاصيل بحاجة لتغيير جذري وإبداعي وبياني يوازي الملخص») — the order-sources
 * detail told as a picture before it is a table: a ring of the store's own orders by source, and a bar a source for the
 * website's sessions beside the share of those sessions that ended in a confirmed order. The two measurements stay apart:
 * the ring is the store's, the bars are the website's, and a source one of them cannot see reads «—», never zero.
 */
export function StoreSourcesVisual({ rows, ar, currency, name }: { rows: SourceRow[]; ar: boolean; currency: string; name: (r: SourceRow) => string }) {
  const withOrders = rows.filter((r) => r.orders > 0)
  const parts: SharePart[] = withOrders.map((r, i) => ({ key: `${r.kind}-${i}`, label: name(r), value: r.orders }))
  const sessions = rows.filter((r) => (r.ga4_sessions ?? 0) > 0).sort((a, b) => (b.ga4_sessions ?? 0) - (a.ga4_sessions ?? 0)).slice(0, 6)
  const top = Math.max(1, ...sessions.map((r) => r.ga4_sessions ?? 0))
  const best = withOrders.slice().sort((a, b) => b.net_revenue - a.net_revenue)[0]

  if (parts.length === 0 && sessions.length === 0) return null

  return (
    <div data-testid="store-sources-visual" className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-72">
      <section className="rounded-2xl border border-border bg-surface-secondary/40 p-3">
        <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-text-secondary"><ShoppingBag size={13} aria-hidden />{ar ? 'طلبات المتجر حسب المصدر' : 'Store orders by source'}</h4>
        {parts.length > 0 ? <ShareRing parts={parts} size={96} /> : <p className="text-xs text-text-muted">{ar ? 'لا طلبات في الفترة.' : 'No orders in the period.'}</p>}
        {best && best.net_revenue > 0 && (
          <p data-testid="store-sources-best" className="mt-2 rounded-lg bg-surface px-2.5 py-1.5 text-xs text-text-secondary">
            {ar ? 'الأعلى قيمة' : 'Highest value'}: <span className="font-bold text-text-primary" dir="auto">{name(best)}</span> · <span className="tnum" dir="ltr">{money(best.net_revenue, currency)}</span>
          </p>
        )}
      </section>
      <section className="rounded-2xl border border-border bg-surface-secondary/40 p-3">
        <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-text-secondary"><Globe2 size={13} aria-hidden />{ar ? 'جلسات الموقع ونسبة الشراء المؤكد' : 'Website sessions and confirmed-purchase rate'}</h4>
        {sessions.length > 0 ? (
          <ul className="space-y-2">
            {sessions.map((r) => (
              <li key={`${r.dimension_1}-${r.dimension_2 ?? ''}`} className="min-w-0">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 truncate font-semibold text-text-primary" dir="auto" title={name(r)}>{name(r)}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="tnum font-bold text-text-primary" dir="ltr"><Num>{num(r.ga4_sessions)}</Num></span>
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-surface px-1.5 py-0.5 text-[11px] font-bold text-text-secondary" title={ar ? 'مؤكد لكل جلسة' : 'Confirmed per session'}>
                      <MousePointerClick size={10} aria-hidden /><span className="tnum" dir="ltr">{r.confirmed_per_session === null ? '—' : percent(r.confirmed_per_session, 2)}</span>
                    </span>
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full" style={{ width: `${Math.max(3, ((r.ga4_sessions ?? 0) / top) * 100)}%`, background: 'color-mix(in oklab, var(--brand-600) 85%, var(--brand-700))' }} /></div>
              </li>
            ))}
          </ul>
        ) : <p className="text-xs text-text-muted">{ar ? 'لا قياس للموقع لهذا التقسيم — الفراغ ليس صفرًا.' : 'No website measurement for this grouping — a gap is not a zero.'}</p>}
      </section>
    </div>
  )
}
