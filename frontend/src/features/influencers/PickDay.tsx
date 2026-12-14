import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const MONTHS = {
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}
const DAYS = { ar: ['أحد', 'اثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'], en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] }

/** A month to tap a day in. Today and after; the chosen day is confirmed by a button that names what it does. */
export function PickDay({ ar, busy, onPick, onCancel }: { ar: boolean; busy: boolean; onPick: (day: string) => void; onCancel: () => void }) {
  const today = iso(new Date())
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [day, setDay] = useState('')
  const lang = ar ? 'ar' : 'en'
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const move = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))
  const Back = ar ? ChevronRight : ChevronLeft
  const Next = ar ? ChevronLeft : ChevronRight

  return (
    <div data-testid="pick-day" className="flex w-full flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
      <div className="flex items-center justify-between">
        <button type="button" aria-label={ar ? 'الشهر السابق' : 'Previous month'} onClick={() => move(-1)} disabled={iso(month) <= today.slice(0, 8) + '01'} className="p-1 text-text-secondary disabled:opacity-30"><Back size={16} aria-hidden /></button>
        <b className="tnum text-sm text-text-primary">{MONTHS[lang][month.getMonth()]} {month.getFullYear()}</b>
        <button type="button" aria-label={ar ? 'الشهر التالي' : 'Next month'} onClick={() => move(1)} className="p-1 text-text-secondary"><Next size={16} aria-hidden /></button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
        {DAYS[lang].map((d) => <span key={d} aria-hidden className="truncate text-text-muted">{d}</span>)}
        {Array.from({ length: month.getDay() }, (_, i) => <span key={`gap-${i}`} />)}
        {Array.from({ length: count }, (_, i) => {
          const value = iso(new Date(month.getFullYear(), month.getMonth(), i + 1))

          return (
            <button key={value} type="button" data-day={value} disabled={value < today} aria-pressed={day === value} onClick={() => setDay(value)}
              className={`tnum aspect-square rounded-full font-bold disabled:opacity-25 ${day === value ? 'bg-brand-600 text-white' : 'text-text-primary hover:bg-surface-hover'}`}>{i + 1}</button>
          )
        })}
      </div>
      <button type="button" data-testid="confirm-day" disabled={day === '' || busy} onClick={() => onPick(day)} className="rounded-full bg-success py-2 text-xs font-bold text-white disabled:opacity-40">
        {ar ? 'اعتمد في هذا الموعد' : 'Approve for this day'}{day !== '' && <bdi className="tnum"> {day}</bdi>}
      </button>
      <button type="button" onClick={onCancel} className="text-xs font-semibold text-text-secondary">{ar ? 'رجوع' : 'Back'}</button>
    </div>
  )
}
