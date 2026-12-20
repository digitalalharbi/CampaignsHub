import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, type LucideIcon } from 'lucide-react'
import { Num } from '@/components/ui/Num'

/** A workflow record, not a KPI: the actual state, identifier, contents and next navigation. */
export function PortalWorkCard({ to, icon: Icon, reference, status, children, date, details }: {
  to: string
  icon: LucideIcon
  reference: string
  status: { label: string; tone: string }
  children: ReactNode
  date: ReactNode
  details: string
}) {
  return (
    <Link to={to} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4 transition-colors hover:border-brand-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface-secondary text-brand-600"><Icon size={18} aria-hidden /></span>
          <span dir="ltr" className="min-w-0 truncate font-mono text-xs font-semibold text-brand-600" title={reference}>{reference}</span>
        </div>
        <span className={`max-w-full break-words rounded-full px-2.5 py-1 text-[11px] font-semibold ${status.tone}`}>{status.label}</span>
      </div>
      <div className="min-w-0 flex-1">{children}</div>
      <div className="mt-auto flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-text-muted">
        <span className="min-w-0 break-words">{date}</span>
        <span className="flex shrink-0 items-center gap-1 font-semibold text-brand-600">{details} <ArrowRight size={13} className="rtl:rotate-180" aria-hidden /></span>
      </div>
    </Link>
  )
}

/** Counts are for the rows actually received, never for a hidden or capped server-side collection. */
export function PortalStatusStrip({ rows, value, onChange, label, ar }: {
  rows: string[]
  value: string
  onChange: (status: string) => void
  label: (status: string) => string
  ar: boolean
}) {
  const counts = new Map<string, number>()
  for (const status of rows) counts.set(status, (counts.get(status) ?? 0) + 1)
  if (counts.size < 2) return null
  const active = counts.has(value) ? value : ''
  return (
    <div role="group" aria-label={ar ? 'تصفية السجلات المعروضة' : 'Filter displayed records'} className="mb-3 flex min-w-0 flex-wrap gap-1.5" data-testid="portal-status-strip">
      {[['', rows.length] as const, ...counts].map(([status, count]) => (
        <button key={status} type="button" aria-pressed={active === status} onClick={() => onChange(status)}
          className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${active === status ? 'border-brand-500 bg-brand-primary-soft text-brand-700' : 'border-border bg-surface text-text-secondary'}`}>
          <span>{status ? label(status) : (ar ? 'كل المعروض' : 'All displayed')} · </span><Num className="tnum">{count}</Num>
        </button>
      ))}
    </div>
  )
}
