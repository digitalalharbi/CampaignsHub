import { NoteChip } from './NoteChip'
import { ArrowLeft, ArrowRight, Banknote, MousePointerClick, ShoppingBag, Wallet } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { canonicalPlatform } from '@/lib/platforms'
import { providerLabel } from '@/features/campaigns/labels'
import { money, num, ratio } from './format'

/**
 * STORE-CHAIN-001 (Owner 2026-12-14) — «ربط الترويج بالمتجر: كل شيء سلسلة متكاملة: كم صُرف، كم جاك».
 *
 * The one chain that is the product's reason to exist, drawn inside the store classification and nowhere else: what was spent on
 * the platforms → the clicks it bought → the orders the STORE counted → the sales those orders came to, with the cost of an order
 * and the return between the links. Beside it, the gap: what the platforms each claim against what the store confirmed, said
 * plainly as a difference of method (attribution window, one order counted by two platforms), never as a doubt about either side.
 * A link with no figure is dropped from the chain, never drawn as zero.
 */
export interface StoreChainInput {
  spend: number | null
  clicks: number | null
  storeOrders: number
  salesBefore: number | null
  net: number | null
  cur: string
  platforms: Array<{ provider: string; spend: number | null; claimed: number | null }>
}

export function StoreChain({ c, ar }: { c: StoreChainInput; ar: boolean }) {
  const hasSpend = c.spend !== null && c.spend > 0
  if (!hasSpend) return null
  const Arrow = ar ? ArrowLeft : ArrowRight
  const claimed = c.platforms.reduce((a, p) => a + (p.claimed ?? 0), 0)
  const cpo = c.storeOrders > 0 ? (c.spend as number) / c.storeOrders : null
  const mer = c.salesBefore !== null ? c.salesBefore / (c.spend as number) : null
  const links: Array<{ key: string; icon: React.ReactNode; label: string; value: string; note?: string }> = [
    { key: 'spend', icon: <Wallet size={15} aria-hidden />, label: ar ? 'صُرف على المنصات' : 'Spent on platforms', value: money(c.spend, c.cur) },
    ...(c.clicks ? [{ key: 'clicks', icon: <MousePointerClick size={15} aria-hidden />, label: ar ? 'نقرة جلبتها' : 'Clicks it bought', value: num(c.clicks), note: ar ? `${money((c.spend as number) / c.clicks, c.cur)} للنقرة` : `${money((c.spend as number) / c.clicks, c.cur)} per click` }] : []),
    { key: 'orders', icon: <ShoppingBag size={15} aria-hidden />, label: ar ? 'طلب أكّده المتجر' : 'Orders the store confirmed', value: num(c.storeOrders), note: cpo === null ? undefined : (ar ? `${money(cpo, c.cur)} للطلب` : `${money(cpo, c.cur)} per order`) },
    { key: 'sales', icon: <Banknote size={15} aria-hidden />, label: ar ? 'مبيعات جاءت' : 'Sales that came', value: money(c.salesBefore, c.cur), note: mer === null ? undefined : `MER ${ratio(mer)}` },
  ]
  const maxSpend = Math.max(1, ...c.platforms.map((p) => p.spend ?? 0))
  const ratioGap = c.storeOrders > 0 && claimed > 0 ? claimed / c.storeOrders : null

  return (
    <section data-testid="store-chain" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      <ol data-testid="store-chain-links" className="grid min-w-0 grid-cols-2 items-stretch gap-2 sm:flex sm:flex-wrap sm:items-center">
        {links.map((l, i) => (
          <li key={l.key} className="contents sm:flex sm:min-w-0 sm:flex-1 sm:items-center sm:gap-2">
            <div data-testid={`store-chain-${l.key}`} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-xl bg-surface-secondary/60 px-3 py-2.5">
              <span className="inline-flex items-center gap-1.5 truncate text-xs font-semibold text-text-muted">{l.icon}{l.label}</span>
              <span className="tnum truncate text-lg font-extrabold text-text-primary"><Num>{l.value}</Num></span>
              {l.note && <span className="tnum truncate text-xs font-bold text-success"><Num>{l.note}</Num></span>}
            </div>
            {i < links.length - 1 && <Arrow size={16} className="hidden shrink-0 text-text-muted sm:block" aria-hidden />}
          </li>
        ))}
      </ol>

      {c.platforms.length > 0 && (
        <ul data-testid="store-chain-platforms" className="flex min-w-0 flex-wrap gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-64">
          {c.platforms.map((p) => {
            const key = canonicalPlatform(p.provider)

            return (
              <li key={p.provider} data-testid={`store-chain-platform-${key}`} className="flex min-w-0 items-center gap-3 rounded-xl border border-border px-3 py-2">
                <ProviderMark provider={key} size={20} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-2 text-xs"><span className="truncate font-bold text-text-primary">{providerLabel(key, ar ? 'ar' : 'en')}</span><span className="tnum shrink-0 font-extrabold text-text-primary"><Num>{money(p.spend, c.cur)}</Num></span></span>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary"><div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.max(2, ((p.spend ?? 0) / maxSpend) * 100)}%` }} /></div>
                  <span className="tnum text-xs text-text-muted"><Num>{p.claimed === null ? (ar ? 'لم تُرسل المنصة طلبات' : 'No orders sent by the platform') : (ar ? `ادّعت ${num(p.claimed)} طلب` : `Claims ${num(p.claimed)} orders`)}</Num></span>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {ratioGap !== null && (
        <NoteChip testId="store-chain-gap" tone="info" short={ar ? `المنصات ×${ratioGap.toFixed(1)} · فرق طريقة قياس` : `Platforms ×${ratioGap.toFixed(1)} · a method gap`}
          full={ar ? `المنصات ادّعت ${num(claimed)} طلب والمتجر أكّد ${num(c.storeOrders)} (×${ratioGap.toFixed(1)}). الفرق فرق طريقة قياس: المنصة تُسند بالنقرة والمشاهدة وقد يحسب أكثر من منصة الطلب نفسه، والمتجر يعدّ الطلب مرة واحدة.` : `Platforms claimed ${num(claimed)} orders and the store confirmed ${num(c.storeOrders)} (×${ratioGap.toFixed(1)}). The difference is method: a platform attributes by click and view and two platforms may count the same order, the store counts it once.`} />
      )}
    </section>
  )
}
