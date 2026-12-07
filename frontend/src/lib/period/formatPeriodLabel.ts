import { MONTHS_AR, MONTHS_EN, matchPreset, parseYmd, presetLabel, riyadhToday, type PeriodKey } from './periodMath'

/**
 * PERIOD-LABEL-001 — the ONE way a period is written, on every surface (Owner order 2026-11-19).
 *
 *   «{اسم الاختيار}: {تاريخ البداية} – {تاريخ النهاية} {السنة}»
 *
 *   آخر 7 أيام: 12 نوفمبر – 18 نوفمبر 2026        Last 7 days: Nov 12 – Nov 18, 2026
 *   أمس: 18 نوفمبر 2026                           (a one-day period is one date)
 *   15 ديسمبر 2025 – 14 يناير 2026                (two years: both years; a custom range has NO name)
 *
 * Latin digits, Gregorian, the en-dash «–», the year once at the end (written on the first date too only when the
 * two ends are in different years). No `Intl`: it is identical in every engine and never swaps the digits.
 *
 * The PHP twin is `App\Support\PeriodLabel`; both read the same examples from `periodLabelExamples.json`, so the
 * two cannot drift. Do not write a period any other way — `periodLabelGuard.test.ts` fails the build when a file
 * formats one by hand.
 */

export type PeriodLocale = 'ar' | 'en'

export interface PeriodLabelInput {
  /** The preset the person chose. Absent or `custom` → a custom range (dates only) unless `inferName` is set. */
  key?: PeriodKey | null
  from: string
  to: string
  locale: PeriodLocale
  /** Today's Riyadh date — only used with `inferName`. Injectable so a test holds the clock still. */
  today?: string
  /** Name the period after the preset its dates match today (a page that has dates but not the person's choice). */
  inferName?: boolean
}

function day(s: string, ar: boolean, withYear: boolean): string {
  const p = parseYmd(s)
  if (!p) return s
  if (ar) return `${p.d} ${MONTHS_AR[p.m - 1]}${withYear ? ` ${p.y}` : ''}`

  return `${MONTHS_EN[p.m - 1].slice(0, 3)} ${p.d}${withYear ? `, ${p.y}` : ''}`
}

/**
 * PERIOD-RTL-001 — an Arabic period that starts with a digit gets a right-to-left mark (U+200F) in front, so the first digit
 * stays on the Arabic side inside a left-to-right island («1 نوفمبر – 30 نوفمبر 2026», never «نوفمبر – 30 نوفمبر 2026 1»).
 * The PHP twin does the same (`PeriodLabel::RLM`).
 */
export const RLM = '\u200F'
const mark = (text: string, locale: PeriodLocale): string => (locale === 'ar' && /^\d/.test(text) ? RLM + text : text)

/** The two dates alone: «12 نوفمبر – 18 نوفمبر 2026». The label of a custom range, and the tail of every other. */
export function formatPeriodRange(from: string, to: string, locale: PeriodLocale): string {
  return mark(plainRange(from, to, locale), locale)
}

function plainRange(from: string, to: string, locale: PeriodLocale): string {
  const ar = locale === 'ar'
  const [a, b] = from <= to ? [from, to] : [to, from]
  if (a === b) return day(a, ar, true)
  const pa = parseYmd(a)
  const pb = parseYmd(b)
  if (!pa || !pb) return `${a} – ${b}`

  return `${day(a, ar, pa.y !== pb.y)} – ${day(b, ar, true)}`
}

export function formatPeriodLabel(input: PeriodLabelInput): string {
  const { from, to, locale } = input
  let key: PeriodKey | null = input.key && input.key !== 'custom' ? input.key : null
  if (!key && input.inferName) key = matchPreset({ from, to }, { today: input.today ?? riyadhToday() })
  if (!key) return formatPeriodRange(from, to, locale)

  return `${presetLabel(key, locale === 'ar')}: ${plainRange(from, to, locale)}`
}

/** One day, written the way a period writes its ends: «7 ديسمبر 2026» / «Dec 7, 2026». */
export function formatPeriodDay(date: string, locale: PeriodLocale): string {
  return mark(day(date, locale === 'ar', true), locale)
}

/**
 * A period read as «من … إلى …» in the fewest words that stay exact: the year once when both days share it, the month once when
 * they share that too («من 1 إلى 31 ديسمبر 2026», «من 4 نوفمبر إلى 7 ديسمبر 2026»).
 */
export function formatPeriodFromTo(from: string, to: string, locale: PeriodLocale): string {
  const a = parseYmd(from)
  const b = parseYmd(to)
  const ar = locale === 'ar'
  if (!a || !b) return `${ar ? 'من' : 'From'} ${from} ${ar ? 'إلى' : 'to'} ${to}`
  const [f, t] = ar ? ['من', 'إلى'] : ['From', 'to']
  if (a.y !== b.y) return `${f} ${day(from, ar, true)} ${t} ${day(to, ar, true)}`
  if (a.m !== b.m) return `${f} ${day(from, ar, false)} ${t} ${day(to, ar, true)}`
  const month = ar ? MONTHS_AR[a.m - 1] : MONTHS_EN[a.m - 1].slice(0, 3)

  return ar ? `${f} ${a.d} ${t} ${b.d} ${month} ${a.y}` : `${f} ${month} ${a.d} ${t} ${b.d}, ${a.y}`
}

/** A range that may be open at either end (a campaign's flight, a contract): «1 نوفمبر – …». Both ends → the normal range. */
export function formatPeriodBounds(from: string | null | undefined, to: string | null | undefined, locale: PeriodLocale): string {
  if (from && to) return formatPeriodRange(from, to, locale)
  const ar = locale === 'ar'
  if (from) return mark(`${day(from, ar, true)} – …`, locale)
  if (to) return `… – ${day(to, ar, true)}`

  return ''
}
