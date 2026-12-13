import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Banknote, Check, Megaphone, PenLine, Send, UserPlus, Zap, type LucideIcon } from 'lucide-react'
import { fetchNominations } from './api'

export type Stage = 'draft' | 'awaiting' | 'active' | 'published' | 'paid'

/** INFLUENCER-PIPELINE-001 — the work as steps: each with its picture, its number, and a tap to see only it. */
export const STAGES: Array<{ key: Stage; ar: string; en: string; Icon: LucideIcon; tone: string }> = [
  { key: 'draft', ar: 'تجهيز', en: 'Preparing', Icon: PenLine, tone: 'bg-surface-secondary text-text-secondary' },
  { key: 'awaiting', ar: 'بانتظار المؤثر', en: 'With creator', Icon: Send, tone: 'bg-warning/15 text-warning' },
  { key: 'active', ar: 'محجوز', en: 'Booked', Icon: Zap, tone: 'bg-info/15 text-info' },
  { key: 'published', ar: 'منشور', en: 'Published', Icon: Megaphone, tone: 'bg-success/15 text-success' },
  { key: 'paid', ar: 'مدفوع', en: 'Paid', Icon: Banknote, tone: 'bg-brand-primary-soft text-brand-700' },
]

const TILE = 'flex min-w-0 flex-col items-center gap-1 rounded-2xl border bg-surface px-1 py-2.5 text-center transition-colors'

function Face({ Icon, tone, count, label }: { Icon: LucideIcon; tone: string; count: number | null; label: string }) {
  return (
    <>
      <span className={`grid h-9 w-9 place-items-center rounded-full ${tone}`}><Icon size={17} aria-hidden /></span>
      <b className="tnum text-lg leading-none text-text-primary">{count ?? '·'}</b>
      <span className="w-full truncate text-xs text-text-muted">{label}</span>
    </>
  )
}

export function PipelineBar({ ar, counts, chosen, onChoose }: { ar: boolean; counts: Record<Stage, number> | undefined; chosen: string; onChoose: (stage: string) => void }) {
  const proposed = useQuery({ queryKey: ['influencers', 'nominations', 'proposed'], queryFn: () => fetchNominations('proposed'), retry: false })

  return (
    <nav aria-label={ar ? 'مسار العمل' : 'Pipeline'} className="mb-4 grid grid-cols-3 gap-2 lg:grid-cols-6" data-testid="pipeline">
      <Link to="/influencers/nominations" className={`${TILE} border-border hover:border-brand-600`}>
        <Face Icon={UserPlus} tone="bg-surface-secondary text-text-secondary" count={proposed.data?.length ?? null} label={ar ? 'مرشّحون' : 'Nominated'} />
      </Link>
      {STAGES.map((s) => (
        <button key={s.key} type="button" aria-pressed={chosen === s.key} onClick={() => onChoose(chosen === s.key ? '' : s.key)}
          className={`${TILE} ${chosen === s.key ? 'border-brand-600' : 'border-border hover:border-brand-600'}`}>
          <Face Icon={s.Icon} tone={s.tone} count={counts?.[s.key] ?? null} label={ar ? s.ar : s.en} />
        </button>
      ))}
    </nav>
  )
}

/** One agreement's place on the same steps, drawn small. */
export function Steps({ stage, ar }: { stage: Stage; ar: boolean }) {
  const at = STAGES.findIndex((s) => s.key === stage)

  return (
    <ol className="mt-2 flex items-center gap-1" aria-label={ar ? STAGES[at].ar : STAGES[at].en}>
      {STAGES.map(({ key, Icon, ar: nameAr, en }, i) => (
        <li key={key} title={ar ? nameAr : en} aria-current={i === at ? 'step' : undefined} className="flex flex-1 items-center gap-1 last:flex-none">
          <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${i < at ? 'bg-brand-600 text-white' : i === at ? 'border-2 border-brand-600 text-brand-600' : 'bg-surface-secondary text-text-muted'}`}>
            {i < at ? <Check size={12} aria-hidden /> : <Icon size={12} aria-hidden />}
          </span>
          {i < STAGES.length - 1 && <span className={`h-0.5 flex-1 rounded ${i < at ? 'bg-brand-600' : 'bg-border'}`} />}
        </li>
      ))}
    </ol>
  )
}
