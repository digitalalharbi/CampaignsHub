/**
 * BUDGET-CURRENCY-001 — the ONE place a money figure of the budgets surfaces becomes text or a node (the backend twin is
 * `FundingMoney`): the number, Latin digits, then a SHORT currency mark beside it — ر.س for SAR, $ for USD, € for EUR, the ISO
 * code for any other — the same in Arabic and English.
 *
 * Policy (Owner 2026-11-14): the budget is SAR and totals, remaining and balances are shown in SAR; a platform's own spend is
 * shown in USD (one unit for platforms). A figure with no rate keeps its own currency's mark and says «بدون سعر صرف».
 * `fundingMoney.test.ts` fails when another funding file formats a figure on its own.
 */
import { currencyMark } from '@/lib/money/mark'

export { currencyMark }

/**
 * The digits a figure is shown with. Whole units — except a figure between 0 and 1 (a few halalas over or under), which would
 * read «0» or «−0» and hide a real difference: it keeps its two decimals. A figure under half a halala is a zero, with no sign.
 */
function shown(n: number, decimals: number): { neg: boolean; text: string } {
  const cents = Math.round(Math.abs(n) * 100)
  if (cents === 0) return { neg: false, text: moneyNumber(0, decimals) }
  const d = decimals === 0 && cents < 100 ? 2 : decimals

  return { neg: n < 0, text: moneyNumber(n, d) }
}

/** The number alone: Latin digits, thousands separators, whole units unless `decimals` says otherwise. */
export function moneyNumber(n: number, decimals = 0): string {
  return Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

/** `1,234 ر.س` as text (a minus stays in front of the number). */
export function formatMoney(n: number | null | undefined, currency = 'SAR', decimals = 0): string {
  if (n === null || n === undefined) return '—'
  const f = shown(n, decimals)

  return `${f.neg ? '−' : ''}${f.text} ${currencyMark(currency)}`
}

/** A figure with its mark beside it. The number is its own left-to-right island, so a minus stays in front of it in Arabic. */
export function Money({ n, currency = 'SAR', className = '', decimals = 0 }: { n: number | null | undefined; currency?: string; className?: string; decimals?: number }) {
  if (n === null || n === undefined) return <span className={className}>—</span>
  const f = shown(n, decimals)

  return (
    <span className={className} data-currency={currency.toUpperCase()}>
      <bdi dir="ltr" className="tnum">{`${f.neg ? '−' : ''}${f.text}`}</bdi> <span className="text-text-muted">{currencyMark(currency)}</span>
    </span>
  )
}
