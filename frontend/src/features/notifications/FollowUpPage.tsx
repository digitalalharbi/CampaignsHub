import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAgencyListScope } from '@/features/agency/scopeAddress'
import { Sunrise } from 'lucide-react'
import { PageIntro } from '@/components/ui/PageIntro'
import { getBrief, isUpgradeRequired } from './followupApi'
import { BriefBoard } from './BriefBoard'
import { dayMonth } from './briefDates'
import { useUi } from '@/stores/ui'
import { TaskList } from './FollowUpTasks'
import { useFollowupTasks } from './useFollowupTasks'
import { UpgradeLock } from './UpgradeLock'
import { useCopy, type CopyKey } from './centerCopy'

/**
 * NOTIF-V2-FOLLOWUP-001 — «المتابعة»: the morning brief and the automatic task list, at one address that every workspace type
 * mounts (`/followup`). The page knows no workspace type: the words «project / client» come from the server (`terms`), and a
 * plan without the feature shows the lock and «ترقية» with the data kept.
 *
 * FOLLOWUP-BRIEF-VISUAL-001 — the brief is drawn (`BriefBoard`) and each task is a card with its lateness ring (`TaskList`).
 */
const TABS: { key: 'open' | 'snoozed' | 'done'; label: CopyKey }[] = [
  { key: 'open', label: 'status_open' },
  { key: 'snoozed', label: 'status_snoozed' },
  { key: 'done', label: 'status_done' },
]

export function FollowUpPage() {
  const c = useCopy()
  const [params] = useSearchParams()
  const day = /^\d{4}-\d{2}-\d{2}$/.test(params.get('brief') ?? '') ? (params.get('brief') as string) : undefined
  const [tab, setTab] = useState<'open' | 'snoozed' | 'done'>('open')
  // SCOPE-DRIVES-PAGE-001 — the client on the bar narrows the tasks, their counts and the brief, as on Home.
  const { clientId: client, projectId: project } = useAgencyListScope()
  const tasks = useFollowupTasks(tab, true, { client, project })
  // The email's link names the day (`?brief=2026-12-02`): that day's brief, otherwise the latest.
  const brief = useQuery({ queryKey: ['followup', 'brief', day ?? 'latest', client, project], queryFn: () => getBrief(day, { client, project }), retry: false })
  const locked = isUpgradeRequired(tasks.error)
  const briefLocked = isUpgradeRequired(brief.error)
  const word = tasks.data?.terms.project ?? brief.data?.terms.project ?? ''
  const b = brief.data?.brief ?? null
  const ar = useUi((st) => st.locale) === 'ar'

  return (
    <div className="flex min-w-0 flex-col gap-5" data-testid="followup-page">
      <PageIntro title={c('page_title')} testid="followup-intro" />

      <section aria-labelledby="brief-h" className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-warning-soft text-warning" aria-hidden="true"><Sunrise size={22} /></span>
          <div className="flex min-w-0 flex-col">
            <h2 id="brief-h" className="text-lg font-bold text-text-primary">{c('brief_title')}</h2>
            {b && <span className="tnum text-xs text-text-muted" data-testid="brief-date">{dayMonth(b.date, ar)} {b.date.slice(0, 4)}</span>}
          </div>
        </div>
        {briefLocked ? <UpgradeLock name={c('brief_title')} /> : b ? <BriefBoard brief={b} counts={tasks.data?.counts ?? null} /> : <p className="text-sm text-text-muted" data-testid="brief-none">{c('brief_none')}</p>}
      </section>

      <section aria-labelledby="tasks-h" className="min-w-0 rounded-2xl border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 id="tasks-h" className="text-base font-bold text-text-primary">{c('followup_all')}</h2>
          <div role="tablist" aria-label={c('page_title')} className="flex gap-1 rounded-full bg-surface-secondary p-1">
            {TABS.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} data-testid={`followup-tab-${t.key}`} onClick={() => setTab(t.key)}
                className={`h-9 rounded-full px-4 text-xs font-semibold ${tab === t.key ? 'bg-brand-500 text-white' : 'text-text-secondary hover:bg-surface-hover'}`}>
                {c(t.label)}{tasks.data ? ` ${tasks.data.counts[t.key]}` : ''}
              </button>
            ))}
          </div>
        </div>
        {locked ? <div className="p-3"><UpgradeLock name={c('page_title')} /></div> : <TaskList tasks={tasks.data?.items ?? []} projectWord={word} today={b?.date} />}
      </section>
    </div>
  )
}
