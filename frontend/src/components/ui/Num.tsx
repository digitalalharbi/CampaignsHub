import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useUi } from '@/stores/ui'

/**
 * KPI-ALIGNMENT-002 — a number reads in Latin order WITHOUT dragging its block to the other side.
 *
 * ## The defect this replaces, and why the first fix was wrong
 *
 * «56.3K SAR» inside an Arabic paragraph needs Latin reading order, or the currency jumps to the
 * wrong end of the amount. The product solved that by putting `dir="ltr"` on the element holding the
 * figure — and `dir` does two things, not one. It sets reading order, and it re-bases every logical
 * property on that element: `text-align: start` inside a `dir="ltr"` box means LEFT, whatever the
 * page direction is.
 *
 * So on an Arabic page the label sat at the right edge of the card and its own figure sat at the
 * left, with the width of the card between them. KPI-ALIGNMENT-001 «fixed» this by ADDING
 * `text-start` to every such element — twenty-four of them — which is the same left-alignment
 * written more explicitly. The source guard went green and the screen did not change, which is what
 * the owner saw and what a source-shaped guard can never catch.
 *
 * ## The rule
 *
 * Reading order is an INLINE concern and alignment is a BLOCK one. So the block keeps the page's
 * direction and its `text-start` resolves to the right edge in Arabic, and only the run of digits is
 * isolated — which is precisely what `<bdi>` is for: it opens a bidi isolate, so the number cannot
 * reorder the text around it and the text around it cannot reorder the number.
 *
 * `dir="ltr"` explicitly rather than `<bdi>`'s default `auto`: auto reads the first STRONG character,
 * and «٪12» or a figure that begins with a currency symbol has none, so auto would inherit RTL and
 * put the sign on the wrong end. The whole point is that this does not depend on the value.
 *
 * ## Where it does NOT belong
 *
 * A whole table cell, a card, a form field. Those are blocks, and a block that needs its content in
 * Latin order needs `text-start` plus this around the value — not `dir` on itself.
 */
/*
 * NUM-PAGE-DIRECTION-001 (Owner 2026-12-23 19:47, «لاحظ الارقام لتاريخ معكوسه! كذلك العملة ! صحح هذه الاخطآ بشكل جذري بالتحليلات
 * وبالتقارير وبالنظام»).
 *
 * Left to right is right for a figure alone — «4,996», «12.5%», «#307965288», «79,219.29 USD». It is wrong for anything that carries
 * words or a mark read from the right: «22 ديسمبر، 11:54 م» laid out left to right read «ديسمبر، 11:54 م 22» (the day after the time),
 * «296.00 ر.س» put the riyal before the amount, «1,139 طلب» read «طلب 1,139». A source guard (STORE-NUMBERS-DIRECTION-001) cannot see
 * these: the words arrive in a variable. So the rule is decided here, from what is actually drawn: content with an Arabic letter or a
 * currency symbol ($ € £ ¥) or a currency code (USD, SAR …) follows the PAGE's direction — the amount still reads in Latin order inside it, its digits being a left to
 * right run of their own — and everything else keeps the left-to-right isolate it always had.
 */
// Letters only: the Arabic letter mark, the Arabic percent sign, comma and digits a formatter may put beside a figure are not words.
const ARABIC_LETTER = /[\u0621-\u064A\u0671-\u06D3\u06FA-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/
const CURRENCY_SYMBOL = /[$€£¥]/
/*
 * Owner 2026-12-23 20:42 «120,025.27 USD لاحظ مقلوبة»: a currency named by its code is money too, and reads in the page order like a
 * mark — «120,025.27 USD» drawn left to right put USD first for an Arabic reader.
 */
const CURRENCY_CODE = /(^|[^A-Za-z])(USD|SAR|EUR|AED|GBP|KWD|QAR|BHD|OMR|EGP|JOD|TRY|INR|PKR|CNY|JPY|CAD|AUD|CHF)(?![A-Za-z])/

/** The text a run of children draws, or null when any of them is an element (then nothing is guessed). */
export function plainText(children: ReactNode): string | null {
  if (children === null || children === undefined || typeof children === 'boolean') return ''
  if (typeof children === 'string' || typeof children === 'number' || typeof children === 'bigint') return String(children)
  if (Array.isArray(children)) {
    let out = ''
    for (const c of children) {
      const t = plainText(c as ReactNode)
      if (t === null) return null
      out += t
    }

    return out
  }

  return null
}

/** Whether drawn text carries words or a currency, so it reads in the page's order. */
export function followsPage(text: string): boolean {
  return ARABIC_LETTER.test(text) || CURRENCY_SYMBOL.test(text) || CURRENCY_CODE.test(text)
}

/** The direction a figure's isolate takes on a page of `locale`, decided from its children when they are plain text. */
export function numDirection(children: ReactNode, locale: string): 'ltr' | 'rtl' {
  const text = plainText(children)

  return text !== null && followsPage(text) && locale === 'ar' ? 'rtl' : 'ltr'
}

/**
 * The budgets classification keeps the look it was approved in (Owner 2026-12-21, «لا تعدل شيء على الميزانيات !»): its pages are
 * wrapped in this at the route, and every figure in them keeps the left-to-right isolate it had.
 */
const KeepLtr = createContext(false)

export function NumKeepsLtr({ children }: { children: ReactNode }) {
  return <KeepLtr.Provider value>{children}</KeepLtr.Provider>
}

/*
 * NUM-COMPACT-ORDER-001 (Owner 2026-12-24, «متوافق التقرير كامل للجوال 100%»): one board drew «USD 71» beside «409K USD». In the page
 * order the amount and its code are two runs — but a compact amount ends in a Latin letter (K, M, B), and a Latin letter, a space and a
 * Latin code are ONE left to right run, so the code jumped back to the end. The amount is isolated on its own, so «409K USD» reads in the
 * same order as «71 USD». Only that case is split: an amount that ends in a digit already reads in that order, and its text node stays
 * whole for whatever reads it.
 */
const COMPACT_FIGURE = /([-+\u2212]?\d[\d.,]*[KMB])(?=\s)/g

/** The children of an isolate that follows the page: a compact amount beside its currency code drawn in its own left to right isolate. */
export function isolatedCompact(text: string): ReactNode {
  if (!CURRENCY_CODE.test(text) || !/\d[KMB]\s/.test(text)) return text
  const parts = text.split(COMPACT_FIGURE)

  return parts.map((part, i) => (i % 2 === 1 ? <bdi key={i} dir="ltr">{part}</bdi> : part))
}

export function Num({ children, className, title, 'data-testid': testId, 'aria-hidden': ariaHidden }: { children: ReactNode; className?: string; title?: string; 'data-testid'?: string; 'aria-hidden'?: boolean | 'true' | 'false' }) {
  const locale = useUi((s) => s.locale)
  const keepLtr = useContext(KeepLtr)
  const ref = useRef<HTMLElement>(null)
  const fromChildren = keepLtr ? 'ltr' : numDirection(children, locale)
  const drawnByComponents = !keepLtr && plainText(children) === null

  /*
   * A figure drawn by a component — `<Num><SpendValue /></Num>`, an amount beside an arrow icon — is not text React can read before it
   * renders. So its isolate is decided from the text it actually drew, before the browser paints: «120,025.27 USD» drawn by a cell
   * component follows the page like the same string passed directly.
   */
  useLayoutEffect(() => {
    const el = ref.current
    if (!drawnByComponents || el === null) return
    const dir = locale === 'ar' && followsPage(el.textContent ?? '') ? 'rtl' : 'ltr'
    if (el.getAttribute('dir') !== dir) el.setAttribute('dir', dir)
  })

  return (
    <bdi ref={ref} dir={fromChildren} className={className} title={title} data-testid={testId} aria-hidden={ariaHidden}>
      {fromChildren === 'rtl' ? isolatedCompact(plainText(children) ?? '') : children}
    </bdi>
  )
}
