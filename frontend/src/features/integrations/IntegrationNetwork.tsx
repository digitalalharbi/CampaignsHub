import { AlertTriangle, ArrowLeftRight, Check, Plug } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'

export interface NetworkSource {
  id: string
  provider: string
  name: string
  needsAction: boolean
}

/** A map of the sources returned for this scope, not a claim that every source delivered data. */
export function IntegrationNetwork({ sources, scope, ar, onOpen, label }: {
  sources: readonly NetworkSource[]
  scope: string
  ar: boolean
  onOpen: (id: string) => void
  label: string
}) {
  const total = sources.length
  const attention = sources.filter((source) => source.needsAction).length
  const ratio = total > 0 ? 100 * attention / total : 0

  return (
    <section className="min-w-0 shrink-0 rounded-2xl border border-border bg-surface p-3" data-testid="integration-network">
      <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-text-primary"><Plug size={15} className="text-brand-600" /> {ar ? 'خريطة الربط' : 'Connection map'}</h2>
        <span className="truncate text-xs text-text-muted" title={label}>{label}</span>
      </div>
      <div className="grid min-w-0 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-2 gap-1.5 sm:max-h-28 sm:overflow-y-auto" data-testid="integration-network-sources">
          {sources.map((source) => (
            <button key={source.id} type="button" onClick={() => onOpen(source.id)} title={source.name}
              data-testid={`integration-network-source-${source.id}`}
              className="flex min-w-0 items-center gap-1.5 rounded-lg border border-border bg-surface-secondary px-2 py-1.5 text-start hover:border-brand-600">
              <ProviderMark provider={source.provider} size={19} />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-text-primary">{source.name}</span>
              {source.needsAction
                ? <AlertTriangle size={13} className="shrink-0 text-warning" aria-label={ar ? 'يحتاج إجراء' : 'Needs action'} />
                : <span className="size-2 shrink-0 rounded-full bg-brand-600" aria-hidden />}
            </button>
          ))}
          {total === 0 && <span className="col-span-2 text-xs text-text-muted">{ar ? 'لا مصادر' : 'No sources'}</span>}
        </div>
        <div className="flex items-center justify-center gap-2">
          <ArrowLeftRight size={16} aria-hidden className="text-text-muted" />
          <div className="relative grid size-[86px] shrink-0 place-items-center" data-testid="integration-network-count">
            <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="43" fill="none" stroke="currentColor" strokeWidth="7" className={total > 0 ? 'text-brand-600' : 'text-text-muted'} />
              {attention > 0 && <circle cx="50" cy="50" r="43" fill="none" stroke="currentColor" strokeWidth="7" pathLength="100" strokeDasharray={`${ratio} ${100 - ratio}`} className="text-warning" />}
            </svg>
            <div className="min-w-0 text-center">
              <div className="tnum text-xl font-bold text-text-primary">{total.toLocaleString('en-US')}</div>
              <div className="text-[10px] text-text-muted">{ar ? 'المصادر' : 'Sources'}</div>
            </div>
          </div>
          <ArrowLeftRight size={16} aria-hidden className="text-text-muted" />
        </div>
        <div className="min-w-0 space-y-1.5">
          <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-surface-secondary px-2.5 py-2">
            <Plug size={15} aria-hidden className="shrink-0 text-brand-600" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] text-text-muted">{ar ? 'نطاق الربط' : 'Connection scope'}</p>
              <p className="truncate text-xs font-bold text-text-primary" title={scope}>{scope}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <div className="flex min-w-0 items-center gap-1 rounded-lg bg-surface-secondary px-2 py-1.5">
              <Check size={12} aria-hidden className="shrink-0 text-brand-600" />
              <span className="min-w-0 flex-1 truncate text-text-secondary" title={ar ? 'بلا إجراء مطلوب' : 'No action required'}>{ar ? 'بلا إجراء' : 'No action'}</span>
              <b className="tnum text-text-primary">{total - attention}</b>
            </div>
            <div className="flex min-w-0 items-center gap-1 rounded-lg bg-surface-secondary px-2 py-1.5">
              <AlertTriangle size={12} aria-hidden className="shrink-0 text-warning" />
              <span className="min-w-0 flex-1 truncate text-text-secondary" title={ar ? 'تحتاج إجراء' : 'Needs action'}>{ar ? 'تحتاج إجراء' : 'Needs action'}</span>
              <b className="tnum text-text-primary" data-testid="integration-network-attention">{attention}</b>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
