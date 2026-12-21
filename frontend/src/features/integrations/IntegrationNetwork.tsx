import type { ReactNode } from 'react'
import { useState } from 'react'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Plug } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'

export interface NetworkSource {
  id: string
  provider: string
  name: string
  needsAction: boolean
}

/** Flat figures in the same surface as the map, never large nested KPI cards. */
export function IntegrationFigures({ figures, label, testid }: {
  figures: ReadonlyArray<{ id: string; label: string; value: ReactNode; hint?: string; warning?: boolean }>
  label: string
  testid?: string
}) {
  return (
    <section className="flex min-w-0 flex-wrap items-start gap-x-2 gap-y-2" aria-label={label} data-testid={testid}>
      {figures.map((figure) => <div key={figure.id} data-testid={figure.id} className="min-w-0 flex-[1_1_7rem] px-1 text-center" title={figure.hint}>
        <div dir="auto" className={`tnum break-words text-[22px] font-bold leading-tight @lg:text-[26px] ${figure.warning ? 'text-warning' : 'text-text-primary'}`}>{figure.value}</div>
        <div className="break-words text-[14px] font-medium leading-snug text-text-secondary" title={figure.label}>{figure.label}</div>
        {figure.hint && <div className="break-words text-xs leading-snug text-text-muted" title={figure.hint}>{figure.hint}</div>}
      </div>)}
    </section>
  )
}

/** Shared two-column workbench: the diagram and the rows stay together; the inspector is outside their flow. */
export function IntegrationWorkspace({ inspector, children }: { inspector?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col items-start gap-2 lg:flex-row" data-testid="integration-workspace">
      <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-2 self-stretch" data-testid="integration-workspace-main">{children}</div>
      {inspector && <div className="min-w-0 w-full lg:w-[30%] lg:max-w-[23rem] lg:shrink-0" data-testid="integration-workspace-inspector">{inspector}</div>}
    </div>
  )
}

/** Curved rails are topology, not a quantitative Sankey: no invented weights or downstream totals. */
function Rails({ count, towardCenter, ar, highlighted = -1 }: { count: number; towardCenter: boolean; ar: boolean; highlighted?: number }) {
  return (
    <svg aria-hidden="true" className={`h-full min-w-0 w-full ${ar ? '-scale-x-100' : ''}`} viewBox="0 0 100 100" preserveAspectRatio="none">
      {Array.from({ length: count }, (_, index) => {
        const y = (index + 0.5) * 100 / count
        const from = towardCenter ? y : 50
        const to = towardCenter ? 50 : y
        return <path key={index} d={`M 0 ${from} C 52 ${from}, 48 ${to}, 100 ${to}`} fill="none" stroke="currentColor" strokeWidth={index === highlighted ? 3.5 : towardCenter ? 2.5 : 2} vectorEffect="non-scaling-stroke" strokeLinecap="round" className={index === highlighted ? 'text-brand-600 opacity-100' : 'text-text-secondary opacity-70'} />
      })}
    </svg>
  )
}

const PAGE_SIZE = 7

/** The approved topology: real sources converge on the scoped ring, then split into its measured health facts. */
export function IntegrationNetwork({ sources, scope, ar, onOpen, label, summary, selectedId }: {
  sources: readonly NetworkSource[]
  scope: string
  ar: boolean
  onOpen: (id: string) => void
  label: string
  summary?: ReactNode
  selectedId?: string | null
}) {
  const [offset, setOffset] = useState(0)
  const total = sources.length
  const attention = sources.filter((source) => source.needsAction).length
  const healthy = total - attention
  const ratio = total > 0 ? 100 * healthy / total : 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(offset, pages - 1)
  const visible = sources.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const facts = [
    { name: ar ? 'المشروع' : 'Project', value: scope, Icon: Plug },
    { name: ar ? 'المصادر' : 'Sources', value: total, Icon: Plug },
    { name: ar ? 'بلا إجراء مطلوب' : 'No action required', value: healthy, Icon: Check },
    { name: ar ? 'تحتاج إجراء' : 'Needs action', value: attention, Icon: AlertTriangle },
  ]

  return (
    <section className="@container min-w-0 shrink-0 rounded-2xl border border-border bg-surface p-3" data-testid="integration-network">
      {summary && <div className="mb-2 min-w-0 border-b border-border/50 pb-2" data-testid="integration-network-summary">{summary}</div>}
      <div className="mb-1.5 flex min-w-0 flex-wrap items-center justify-between gap-1.5">
        <h2 className="flex items-center gap-1.5 text-[16px] font-bold text-text-primary"><Plug size={18} className="text-brand-600" /> {ar ? 'خريطة الربط' : 'Connection map'}</h2>
        <span className="min-w-0 text-sm text-text-secondary" title={label}>{label}</span>
      </div>
      <div className="grid min-w-0 grid-cols-2 items-center gap-2 @lg:grid-cols-[minmax(0,1.3fr)_minmax(14px,.32fr)_auto_minmax(14px,.32fr)_minmax(0,1.3fr)] @lg:gap-0" data-testid="integration-network-topology">
        <div className="grid min-w-0 content-center gap-1 @lg:col-start-1 @lg:row-start-1" data-testid="integration-network-sources">
          {visible.map((source) => (
            <button key={source.id} type="button" onClick={() => onOpen(source.id)} title={source.name}
              aria-pressed={selectedId === undefined ? undefined : selectedId === source.id}
              data-testid={`integration-network-source-${source.id}`}
              className={`flex min-h-8 min-w-0 items-center gap-1.5 rounded-lg border px-2 text-start hover:border-brand-600 focus-visible:outline-2 focus-visible:outline-brand-600 ${selectedId === source.id ? 'border-brand-600 bg-brand-primary-soft' : 'border-border bg-background'}`}>
              <ProviderMark provider={source.provider} size={20} />
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-snug text-text-primary">{source.name}</span>
              {source.needsAction
                ? <AlertTriangle size={14} className="shrink-0 text-warning" aria-label={ar ? 'يحتاج إجراء' : 'Needs action'} />
                : <span className="size-2 shrink-0 rounded-full bg-brand-600" aria-hidden />}
            </button>
          ))}
          {total === 0 && <span className="text-sm text-text-muted">{ar ? 'لا مصادر' : 'No sources'}</span>}
        </div>
        <div className="hidden self-stretch @lg:col-start-2 @lg:row-start-1 @lg:block"><Rails count={visible.length} towardCenter ar={ar} highlighted={visible.findIndex((source) => source.id === selectedId)} /></div>
        <div className="relative col-span-2 row-start-1 grid size-[96px] shrink-0 place-items-center justify-self-center @lg:col-span-1 @lg:col-start-3 @lg:size-[112px]" data-testid="integration-network-count">
          <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" strokeWidth="8" className="text-border" />
            {total > 0 && <>
              <circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" strokeWidth="8" className={attention > 0 ? 'text-warning' : 'text-brand-600'} />
              <circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" pathLength="100" strokeDasharray={`${ratio} ${100 - ratio}`} className="text-brand-600" />
            </>}
          </svg>
          <div className="min-w-0 text-center">
            <div className="tnum text-[22px] font-bold leading-tight text-text-primary @lg:text-[24px]" data-testid="integration-network-value"><Num>{healthy}/{total}</Num></div>
            <div className="text-xs font-medium leading-tight text-text-secondary">{ar ? 'بلا إجراء' : 'Healthy'}</div>
          </div>
        </div>
        <div className="hidden self-stretch @lg:col-start-4 @lg:row-start-1 @lg:block"><Rails count={facts.length} towardCenter={false} ar={ar} /></div>
        <div className="grid h-full min-w-0 grid-rows-4 items-center gap-1 @lg:col-start-5 @lg:row-start-1">
          {facts.map(({ name, value, Icon }, index) => (
            <div key={name} className="flex min-h-8 min-w-0 items-center gap-1 rounded-lg border border-border bg-background px-2 py-1">
              <Icon size={15} aria-hidden className={`shrink-0 ${index === facts.length - 1 && attention > 0 ? 'text-warning' : 'text-text-muted'}`} />
              <span className="min-w-0 flex-1 break-words text-[13px] font-medium leading-snug text-text-secondary" title={name}>{name}</span>
              <b className="tnum max-w-[50%] truncate text-[14px] leading-snug text-text-primary" title={String(value)} data-testid={index === facts.length - 1 ? 'integration-network-attention' : undefined}>{value}</b>
            </div>
          ))}
        </div>
      </div>
      {pages > 1 && <div className="mt-1.5 flex items-center justify-center gap-2 text-sm text-text-muted">
        <button type="button" disabled={page === 0} aria-label={ar ? 'المصادر السابقة' : 'Previous sources'} onClick={() => setOffset(page - 1)} className="rounded-md p-1 disabled:opacity-40"><ChevronRight size={14} className={ar ? '' : 'rotate-180'} /></button>
        <Num className="tnum">{page + 1}/{pages}</Num>
        <button type="button" disabled={page === pages - 1} aria-label={ar ? 'المصادر التالية' : 'Next sources'} onClick={() => setOffset(page + 1)} className="rounded-md p-1 disabled:opacity-40"><ChevronLeft size={14} className={ar ? '' : 'rotate-180'} /></button>
      </div>}
    </section>
  )
}
