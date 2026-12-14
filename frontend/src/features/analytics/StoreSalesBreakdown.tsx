import { ArrowDownRight, ArrowUpRight, Banknote, Lock } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ChartCard } from './charts'
import { money, percent } from './format'
import { salesBeforeDiscounts, type Depth } from './StoreInsightsBoard'

/**
 * STORE-SALES-BREAKDOWN-001 (Owner 2026-12-14) — «ادراج كامل تفاصيل المتجر: إجمالي المبيعات مع التخفيض وبدون التخفيض وكل التفاصيل،
 * وبالآخر الصافي، لا تدخل بالصافي مباشرة لأنها عملية داخلية».
 *
 * The sales as a merchant reads them, line by line: total sales before discounts, the coupons and discounts taken off, total sales
 * after them, the product costs, shipping, taxes and payment fees — and only at the very end, set apart and quieter, the net, because it
 * is an internal figure and the merchant's own number is the first. A line the store did not send reads «—» and says why; it is
 * never drawn as zero, and nothing here is invented (product costs and payment fees are not in the order data a store sends).
 */
export function StoreSalesBreakdown({ d, ar }: { d: Depth; ar: boolean }) {
  const cur = d.currency ?? ''
  const s = d.sales
  const before = salesBeforeDiscounts(s)
  const m = (n: number | null | undefined, sign: '' | '-' = '') => (n == null ? '—' : `${sign}${money(Math.abs(n), cur)}`)
  const rows: Array<{ key: string; label: string; value: string; change: number | null; strong?: boolean; note?: string; negative?: boolean }> = [
    { key: 'total', label: ar ? 'إجمالي المبيعات (قبل التخفيضات)' : 'Total sales (before discounts)', value: m(before.current), change: before.change, strong: true },
    { key: 'discounts', label: ar ? 'كوبونات وتخفيضات' : 'Coupons and discounts', value: m(s.discounts.current, '-'), change: s.discounts.change_pct, negative: true },
    { key: 'after', label: ar ? 'إجمالي المبيعات (بعد التخفيضات)' : 'Total sales (after discounts)', value: m(s.gross.current), change: s.gross.change_pct, strong: true },
    { key: 'costs', label: ar ? 'تكاليف المنتجات' : 'Product costs', value: '—', change: null, note: ar ? 'لا يرسلها المتجر' : 'Not sent by the store' },
    { key: 'shipping', label: ar ? 'الشحن' : 'Shipping', value: m(s.shipping.current, '-'), change: s.shipping.change_pct, negative: true },
    { key: 'tax', label: ar ? 'الضرائب' : 'Taxes', value: m(s.tax.current, '-'), change: s.tax.change_pct, negative: true },
    { key: 'fees', label: ar ? 'رسوم الدفع الإلكتروني' : 'Payment fees', value: '—', change: null, note: ar ? 'لا يرسلها المتجر' : 'Not sent by the store' },
  ]

  return (
    <ChartCard title={ar ? 'المبيعات' : 'Sales'}>
      <div data-testid="store-sales-breakdown" className="flex min-w-0 flex-col">
        <ul className="flex flex-col">
          {rows.map((r) => (
            <li key={r.key} data-testid={`store-sales-${r.key}`} className="flex min-w-0 items-center gap-3 border-b border-border/60 py-2.5 last:border-b-0">
              <span className={`min-w-0 flex-1 truncate text-sm ${r.strong ? 'font-extrabold text-text-primary' : 'font-semibold text-text-secondary'}`}>
                {r.label}
                {r.note && <span className="ms-2 text-xs font-medium text-text-muted">{r.note}</span>}
              </span>
              <span className={`tnum shrink-0 text-sm font-extrabold ${r.negative ? 'text-danger' : 'text-text-primary'}`}><Num>{r.value}</Num></span>
              <Change pct={r.change} />
            </li>
          ))}
        </ul>
        <div data-testid="store-sales-net" className="mt-2 flex min-w-0 items-center gap-3 rounded-xl bg-surface-secondary/60 px-3 py-2.5">
          <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 truncate text-xs font-semibold text-text-muted"><Lock size={12} aria-hidden />{ar ? 'صافي المبيعات · رقم داخلي' : 'Net sales · internal figure'}</span>
          <span className="tnum shrink-0 text-sm font-bold text-text-secondary"><Num>{m(s.net.current)}</Num></span>
          <Change pct={s.net.change_pct} />
        </div>
        <span className="sr-only"><Banknote aria-hidden /></span>
      </div>
    </ChartCard>
  )
}

function Change({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined) return <span className="w-14 shrink-0" aria-hidden />
  const up = pct >= 0
  const Icon = up ? ArrowUpRight : ArrowDownRight

  return (
    <span className="tnum inline-flex w-14 shrink-0 items-center justify-center gap-0.5 rounded-full bg-surface-secondary px-1.5 text-xs font-bold text-text-secondary">
      <Icon size={11} aria-hidden /><Num>{percent(Math.abs(pct), 1)}</Num>
    </span>
  )
}
