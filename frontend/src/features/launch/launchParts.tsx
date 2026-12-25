import type { ReactNode } from 'react'
import { CircleCheck, CircleDashed, ImageOff } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { providerLabel } from '@/features/campaigns/labels'
import { SECTION_TITLE, type SectionId } from './launchVocab'

/**
 * LAUNCH-STEPS-001 (Owner 2026-12-25, after TikTok's own «إنشاء إعلان») — the launcher as one page of sections: each says
 * what it holds and opens its own sheet with «تعديل», and one «نشر» at the foot. The parts here are the page's pieces.
 */
/** A choice pressed, never picked from a list (no dropdowns anywhere in the system). */
export function Chip({ on, onClick, children, testId, disabled }: { on: boolean; onClick: () => void; children: ReactNode; testId?: string; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick} data-testid={testId}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${on ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-secondary hover:border-brand-400'}`}>
      {children}
    </button>
  )
}

/** Two or three exclusive options shown as large rows, the way TikTok asks «تلقائي» or «مخصّص». */
export function ModeChoice<T extends string>({ value, options, onChange, testId }: {
  value: T
  options: Array<{ id: T; title: string; hint?: string; badge?: string }>
  onChange: (v: T) => void
  testId?: string
}) {
  return (
    <div role="radiogroup" className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid={testId}>
      {options.map((o) => {
        const on = value === o.id
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.id)} data-testid={testId ? `${testId}-${o.id}` : undefined}
            className={`flex items-start gap-3 rounded-xl border p-3 text-start ${on ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-400'}`}>
            <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-brand-600' : 'border-border-strong'}`}>{on && <span className="size-2 rounded-full bg-brand-600" />}</span>
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-text-primary">{o.title}{o.badge && <span className="rounded-md bg-brand-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-brand-600">{o.badge}</span>}</span>
              {o.hint && <span className="mt-0.5 block text-xs text-text-muted">{o.hint}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** One section of the page: its title, what it holds now, and «تعديل». */
export function SectionRow({ id, ar, done, onEdit, children }: { id: SectionId; ar: boolean; done: boolean; onEdit: () => void; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 py-4" data-testid={`launch-section-${id}`} data-done={done ? 'yes' : 'no'}>
      {done ? <CircleCheck size={18} className="mt-0.5 shrink-0 text-success" aria-label={ar ? 'مكتمل' : 'Complete'} /> : <CircleDashed size={18} className="mt-0.5 shrink-0 text-text-muted" aria-label={ar ? 'غير مكتمل' : 'Incomplete'} />}
      <div className="min-w-0 flex-1">
        <h3 className="text-base font-bold text-text-primary">{SECTION_TITLE[id][ar ? 0 : 1]}</h3>
        <div className="mt-1 space-y-1 text-sm text-text-secondary">{children}</div>
      </div>
      <button type="button" onClick={onEdit} data-testid={`launch-edit-${id}`} className="shrink-0 rounded-lg px-2 py-1 text-sm font-bold text-brand-600 hover:bg-brand-500/10">
        {ar ? 'تعديل' : 'Edit'}
      </button>
    </li>
  )
}

/** How far the campaign is: one bar per section, filled when it is complete. */
export function Segments({ done, ar }: { done: boolean[]; ar: boolean }) {
  const n = done.filter(Boolean).length
  return (
    <div className="flex gap-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={done.length} aria-valuenow={n} aria-label={ar ? `${n} من ${done.length} أقسام مكتملة` : `${n} of ${done.length} sections complete`} data-testid="launch-progress">
      {done.map((d, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${d ? 'bg-brand-500' : 'bg-surface-secondary'}`} />)}
    </div>
  )
}

/**
 * The ad as a person meets it in the feed — the content, the name it is published under, its text and its button — for each
 * platform the campaign goes to. Nothing here is invented: an empty part says so.
 */
export function AdPreview({ ar, providers, active, onPick, still, identity, text, cta, url }: {
  ar: boolean
  providers: string[]
  active: string | null
  onPick: (p: string) => void
  still: string | null
  identity: string | null
  text: string | null
  cta: string | null
  url: string | null
}) {
  return (
    <div className="space-y-3" data-testid="launch-preview">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-text-primary">{ar ? 'معاينة' : 'Preview'}</p>
        <div className="flex gap-1" role="tablist" aria-label={ar ? 'المنصة' : 'Platform'}>
          {providers.map((p) => (
            <button key={p} type="button" role="tab" aria-selected={active === p} onClick={() => onPick(p)} title={providerLabel(p, ar ? 'ar' : 'en')}
              className={`rounded-lg border p-1 ${active === p ? 'border-brand-500 bg-brand-500/10' : 'border-transparent hover:border-border'}`} data-testid={`launch-preview-${p}`}>
              <ProviderMark provider={p} size={18} />
            </button>
          ))}
        </div>
      </div>
      <div className="relative mx-auto aspect-[9/16] w-full max-w-[240px] overflow-hidden rounded-[1.75rem] border-4 border-text-primary/80 bg-surface-secondary">
        {still ? <img src={still} alt="" className="absolute inset-0 size-full object-cover" /> : (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-text-muted"><ImageOff size={22} aria-hidden />{ar ? 'اختر المحتوى' : 'Choose the content'}</span>
        )}
        <div className="absolute inset-x-0 bottom-0 space-y-1.5 bg-gradient-to-t from-black/75 to-transparent p-3 pt-10 text-white">
          <p className="truncate text-xs font-bold">{identity ?? (ar ? 'اسم الحساب' : 'Account name')}</p>
          <p className="line-clamp-2 text-[11px] leading-4 opacity-90">{text || (ar ? 'نص الإعلان' : 'Ad text')}</p>
          {cta && <span className="block rounded-md bg-white/90 py-1.5 text-center text-[11px] font-bold text-black">{cta}</span>}
        </div>
      </div>
      {url && <p className="truncate text-center text-[11px] text-text-muted" dir="ltr" title={url}>{url}</p>}
    </div>
  )
}
