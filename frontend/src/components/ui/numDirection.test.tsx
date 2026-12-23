import { describe, expect, it, beforeEach } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { Num, NumKeepsLtr, numDirection } from './Num'
import { useUi } from '@/stores/ui'

/**
 * NUM-PAGE-DIRECTION-001 (Owner 2026-12-23 19:47, «لاحظ الارقام لتاريخ معكوسه! كذلك العملة ! صحح هذه الاخطآ بشكل جذري بالتحليلات
 * وبالتقارير وبالنظام»). The orders list drew «22 ديسمبر، 11:54 م» as «ديسمبر، 11:54 م 22» and the riyal before the amount: the date and
 * the money were put in a left-to-right isolate built for figures alone.
 */
describe('a figure reads in its own order and words read in the page order', () => {
  beforeEach(() => {
    useUi.setState({ locale: 'ar' })
  })

  it('keeps a figure alone left to right', () => {
    for (const s of ['4,996', '12.5%', '#307965288', '-1,250.00', '4.2×', '\u061C-12', '12٪', 'CTR 2.1%', 'USDT']) {
      expect(numDirection(s, 'ar'), s).toBe('ltr')
    }
  })

  it('reads a date with a month name, a count with its word and an amount with its mark or code in the page order', () => {
    for (const s of ['22 ديسمبر، 11:54 م', '296.00 ر.س', '78.93 $', '120,025.27 USD', '1,500 SAR', '1,139 طلب', ['× ', '3 قطع']]) {
      expect(numDirection(s, 'ar'), String(s)).toBe('rtl')
    }
  })

  it('keeps left to right on an English page, and anywhere it cannot read the content', () => {
    expect(numDirection('296.00 ر.س', 'en')).toBe('ltr')
    expect(numDirection('22 Dec, 11:54', 'en')).toBe('ltr')
    // Elements are not read here; `<Num>` reads what they drew once they render (next case).
    expect(numDirection(<b>296.00 ر.س</b>, 'ar')).toBe('ltr')
  })

  it('draws the isolate with that direction, and the budgets keep theirs', () => {
    render(<><Num>22 ديسمبر، 11:54 م</Num><Num>4,996</Num><NumKeepsLtr><Num>296.00 ر.س</Num></NumKeepsLtr></>)
    expect(screen.getByText('22 ديسمبر، 11:54 م')).toHaveAttribute('dir', 'rtl')
    expect(screen.getByText('4,996')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('296.00 ر.س')).toHaveAttribute('dir', 'ltr')
  })

  it('decides from what a component drew when the children are not plain text', () => {
    const Amount = ({ v }: { v: string }) => <>{v}</>
    render(<><Num data-testid="a"><Amount v="120,025.27 USD" /></Num><Num data-testid="b"><Amount v="4,996" /><i aria-hidden /></Num><Num data-testid="c"><span className="block h-1" /></Num></>)
    expect(screen.getByTestId('a')).toHaveAttribute('dir', 'rtl')
    expect(screen.getByTestId('b')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByTestId('c')).toHaveAttribute('dir', 'ltr')
  })
})

/** No raw left-to-right isolate stays around money or a date: they go through `<Num>`, which decides from what is drawn. */
describe('money and dates are never put in a raw left-to-right isolate', () => {
  const MONEY_OR_DATE = /oney\(|withMark|fmtDate|formatDate|toLocaleDateString|toLocaleString\(ar|toLocaleString\(locale|\{when\}|period\(|currency\}|Currency\}|fullMoney|dualOf|amount\(|\.main\}|formatMoney|fmtMoney|moneyText|MoneyReading/
  const BUDGETS = /src\/features\/(funding|budget)\//
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : []
  })

  it('finds none outside the budgets, which keep their approved look', () => {
    const offenders: string[] = []
    for (const f of walk('src')) {
      if (BUDGETS.test(f) || f.endsWith('components/ui/Num.tsx')) continue
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/<bdi dir="ltr"/.test(line)) offenders.push(`${f}:${i + 1} raw bdi`)
        if (/<span[^>]*dir="ltr"[^>]*>/.test(line) && MONEY_OR_DATE.test(line)) offenders.push(`${f}:${i + 1} span`)
      })
    }
    expect(offenders).toEqual([])
  })
})
