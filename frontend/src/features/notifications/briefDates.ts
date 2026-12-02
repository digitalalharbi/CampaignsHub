/** FOLLOWUP-BRIEF-VISUAL-001 — the brief's day words: «19 نوفمبر», «3 أيام», days late. Latin digits, Gregorian. */
const MONTHS = {
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
}

/** «19 نوفمبر» / «19 Nov» — Latin digits, Gregorian, no time zone shift (a date, not an instant). */
export function dayMonth(iso: string | null, ar: boolean): string {
  if (!iso) return ''
  const [, m, d] = iso.slice(0, 10).split('-').map(Number)
  return m && d ? `${d} ${(ar ? MONTHS.ar : MONTHS.en)[m - 1]}` : iso
}

/** «3 أيام» / «17 يوم» / «3 days» — the count with its word. */
export function daysLabel(n: number, ar: boolean): string {
  if (!ar) return `${n} ${n === 1 ? 'day' : 'days'}`
  return `${n} ${n >= 3 && n <= 10 ? 'أيام' : 'يوم'}`
}

/** Whole days from `due` to `today` (both Y-m-d); 0 when not late. */
export function daysLate(due: string | null, today: string): number {
  if (!due) return 0
  const diff = Math.round((Date.parse(`${today.slice(0, 10)}T00:00:00Z`) - Date.parse(`${due.slice(0, 10)}T00:00:00Z`)) / 86_400_000)
  return Number.isFinite(diff) && diff > 0 ? diff : 0
}
