import { DetailPanel } from '@/components/fit/DetailPanel'
import { AgencyFit, FitPanel, useMeasuredPage } from '@/components/fit/AgencyFit'
import { FitPaged } from '@/components/fit/FitPaged'
import { Pager } from '@/components/fit/Pager'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router-dom'
import { History, ListChecks, Plus, ShieldCheck, Zap } from 'lucide-react'
import {
  deleteRule, dryRunRule, getCatalog, getSummary, listActions, listChanges, listRules, runRuleNow, saveRule, toggleRule,
  type AutomationRule, type DryRunResult, type RuleInput, type RuleMode,
} from './api'
import { RuleBuilder } from './RuleBuilder'
import { AutomationSide, AutomationTiles } from './AutomationBoard'
import { RuleCard } from './RuleCard'
import { agentDraft, availableAgents } from './readyAgents'
import { MODE_WORDS, STATUS_WORDS, actionWord, readingText, statusWord } from './ruleCopy'
import { Badge } from '@/components/ui/Badge'
import { Num } from '@/components/ui/Num'
import { Button } from '@/components/ui/Button'
import { EmptyState, Skeleton } from '@/components/ui/States'
import { PageIntro } from '@/components/ui/PageIntro'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { toApiError } from '@/lib/api/client'
import { platformLabel } from '@/lib/platforms'
import { ProviderMark } from '@/components/ProviderMark'
import { usePortalPath } from '@/app/portalPath'
import { useAuth } from '@/stores/auth'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'
import { confirmDialog } from '@/stores/dialogs'

type Tab = 'rules' | 'history' | 'changes'

/**
 * AUTO-RULES-DASHBOARD-002 — Automated Rules, the operating surface (TikTok Ads Manager's model, across
 * every platform this project reads): what the rules did, the rules themselves with their last result,
 * every action with its before and after values, and the change log. Chat is not here on purpose: the
 * Agent Center helps write rules; this is where they live.
 */
export function AutomationPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const { currentProjectId } = useProject()
  const canManage = useAuth((s) => s.hasPermission('campaigns.view'))
  const portalTo = usePortalPath()
  const qc = useQueryClient()
  const [tab, setTab] = useState<Tab>('rules')
  /* AF2 — under /agency the page fits the screen: tables page themselves and a dry run opens in a layer. */
  const fit = useLocation().pathname.startsWith('/agency')
  const [editing, setEditing] = useState<AutomationRule | null | 'new'>(null)
  const [draft, setDraft] = useState<RuleInput | null>(null)
  const [filter, setFilter] = useState<'all' | 'on' | 'off'>('all')
  const [q, setQ] = useState('')
  const [dry, setDry] = useState<{ rule: AutomationRule; results: DryRunResult[] } | null>(null)

  const p = currentProjectId
  const catalog = useQuery({ queryKey: ['automation', 'catalog', p], queryFn: () => getCatalog(p!), enabled: Boolean(p), retry: false })
  const summary = useQuery({ queryKey: ['automation', 'summary', p], queryFn: () => getSummary(p!), enabled: Boolean(p), retry: false })
  const rules = useQuery({ queryKey: ['automation', 'rules', p], queryFn: () => listRules(p!), enabled: Boolean(p), retry: false })
  const history = useQuery({ queryKey: ['automation', 'history', p], queryFn: () => listActions(p!), enabled: Boolean(p) && tab === 'history', retry: false })
  const changes = useQuery({ queryKey: ['automation', 'changes', p], queryFn: () => listChanges(p!), enabled: Boolean(p) && tab === 'changes', retry: false })
  const refresh = () => void qc.invalidateQueries({ queryKey: ['automation'] })
  const toggle = useMutation({ mutationFn: ({ id, on }: { id: string; on: boolean }) => toggleRule(p!, id, on), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (id: string) => deleteRule(p!, id), onSuccess: refresh })
  const run = useMutation({ meta: { feedback: 'none' }, mutationFn: (id: string) => runRuleNow(p!, id), onSuccess: refresh })
  const dryRun = useMutation({ meta: { feedback: 'none' }, mutationFn: (r: AutomationRule) => dryRunRule(p!, r.id).then((d) => ({ rule: r, results: d.results })), onSuccess: setDry })
  /* OPS-V2-AUTOMATION-BOARD-001 — the mode is pressed on the card and saved with the rule as it stands; the server re-checks who may set it. */
  const mode = useMutation({ mutationFn: ({ r, m }: { r: AutomationRule; m: RuleMode }) => saveRule(p!, { ...r, mode: m }, r.id), onSuccess: refresh })
  const approvals = portalTo('/agents/approvals')
  const changeMode = async (r: AutomationRule, m: RuleMode) => {
    if (m === 'auto' && !(await confirmDialog({
      title: ar ? `«${r.name}» بتنفيذ تلقائي؟` : `Auto-execute «${r.name}»?`,
      body: ar ? MODE_WORDS.auto.hint_ar : MODE_WORDS.auto.hint_en,
      confirmLabel: ar ? 'فعّل التنفيذ التلقائي' : 'Turn on auto-execute',
    }))) return
    mode.mutate({ r, m })
  }

  // NAV-TITLE-PARITY-001 — the page is called what the sidebar calls it.
  // OPS-V2-AGENTS-001 (Owner, 2026-12-20) — the rules are «الأتمتة» again; «الوكلاء» is the team of named agents.
  const title = ar ? 'الأتمتة' : 'Automation'
  const purpose = ar
    ? 'قواعد تراقب الحملات على كل المنصات وتطلب التغيير وفق الوضع الذي تختاره: مراقبة، أو توصية للاعتماد، أو تنفيذ تلقائي حيث منحت الإذن.'
    : 'Rules that watch campaigns on every platform and ask for changes in the mode you choose: monitor, recommend for approval, or auto-execute where you granted it.'

  if (!p) {
    return <div className="space-y-6"><PageIntro title={title} purpose={purpose} /><ProjectChooser purpose="recommendations" /></div>
  }

  const s = summary.data
  const failure = [toggle, remove, run, dryRun, mode].find((m) => m.isError)?.error
  const all = rules.data?.rules ?? []
  const shown = all.filter((r) => (filter === 'all' || (filter === 'on') === r.enabled) && r.name.toLowerCase().includes(q.toLowerCase()))

  return (
    <AgencyFit className="space-y-4" testid="automation-page">
      <PageIntro title={title} purpose={purpose}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label={ar ? 'الأقسام' : 'Sections'} className="flex gap-1 rounded-full border border-border bg-surface p-1">
              {([['rules', ar ? 'القواعد' : 'Rules', <Zap key="i" size={14} aria-hidden />], ['history', ar ? 'سجل الإجراءات' : 'Action history', <History key="i" size={14} aria-hidden />], ['changes', ar ? 'سجل التغييرات' : 'Change log', <ListChecks key="i" size={14} aria-hidden />]] as const).map(([k, label, icon]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`automation-tab-${k}`}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ${tab === k ? 'bg-brand-600 text-white' : 'text-text-secondary hover:text-text-primary'}`}>{icon}{label}</button>
              ))}
            </div>
            <Link to={approvals} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary" data-testid="automation-approvals">
              <ShieldCheck size={15} aria-hidden />{ar ? 'طلبات الموافقة' : 'Approvals'}
            </Link>
            {canManage && <Button size="sm" onClick={() => { setDraft(null); setEditing('new') }} disabled={!catalog.data} data-testid="automation-new"><Plus size={14} /> {ar ? 'قاعدة جديدة' : 'Create new rule'}</Button>}
          </div>
        )} />

      {failure && <p role="alert" className="text-sm text-danger" data-testid="automation-error">{toApiError(failure).message}</p>}
      <FitPanel className="space-y-4">

      {tab === 'rules' && (
        <>
          {/* OPS-V2-AUTOMATION-BOARD-001 — the approved board: four tiles, the rules as cards, the authority ring and the ready rules beside them. */}
          {(summary.isLoading || rules.isLoading) && <Skeleton className="h-36" />}
          {rules.data && <AutomationTiles s={s} rules={all} ar={ar} onlyOn={filter === 'on'} onOnlyOn={() => setFilter(filter === 'on' ? 'all' : 'on')} approvalsTo={approvals} />}

          {rules.data && all.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5" role="group" aria-label={ar ? 'تصفية' : 'Filter'} data-testid="automation-filter">
                {([['all', ar ? 'كل القواعد' : 'All rules'], ['on', ar ? 'المفعّلة' : 'On'], ['off', ar ? 'المتوقفة' : 'Off']] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} data-testid={`automation-filter-${key}`}
                    className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${filter === key ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-secondary hover:border-brand-600'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={ar ? 'ابحث باسم القاعدة' : 'Search by rule name'} aria-label={ar ? 'بحث' : 'Search'} className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm" data-testid="automation-search" />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 xl:grid-cols-4">
            <div className="min-w-0 xl:col-span-3">
              {rules.data && shown.length === 0 && (
                <EmptyState title={ar ? 'لا قواعد بعد' : 'No rules yet'} description={ar ? 'اختر قالبًا جاهزًا أو أنشئ قاعدة: إذا تجاوز الإنفاق 500 خلال 3 أيام والعائد أقل من 3، أوقف الحملة.' : 'Pick a ready rule or create one: if spend over 3 days is above 500 and ROAS is below 3, turn the campaign off.'} />
              )}
              {shown.length > 0 && (
                <div className="grid auto-rows-fr grid-cols-1 gap-3 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2" data-testid="automation-rules">
                  {shown.map((r) => (
                    <RuleCard key={r.id} rule={r} catalog={catalog.data} ar={ar} canManage={canManage} approvalsTo={approvals}
                      busy={toggle.isPending || mode.isPending || remove.isPending || run.isPending}
                      onToggle={(on) => toggle.mutate({ id: r.id, on })}
                      onMode={(m) => void changeMode(r, m)}
                      onDry={() => dryRun.mutate(r)}
                      onRun={() => run.mutate(r.id)}
                      onEdit={() => setEditing(r)}
                      onDelete={async () => { if (await confirmDialog({ title: ar ? 'احذف القاعدة؟' : 'Delete this rule?', confirmLabel: ar ? 'احذف' : 'Delete', danger: true })) remove.mutate(r.id) }} />
                  ))}
                </div>
              )}
            </div>
            {rules.data && <AutomationSide rules={all} agents={catalog.data ? availableAgents(catalog.data) : []} ar={ar} canManage={canManage} onAgent={(a) => { setDraft(agentDraft(a, ar)); setEditing('new') }} />}
          </div>
          {dry && (fit ? (
            <DetailPanel open onClose={() => setDry(null)} title={dry.rule.name} closeLabel={ar ? 'إغلاق' : 'Close'} testid="automation-dry-panel">
            <section className="rounded-xl border border-border p-3" data-testid="automation-dry-results">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-text-primary">{ar ? `تجربة «${dry.rule.name}» — لم يتغير شيء` : `Dry run of «${dry.rule.name}» — nothing changed`}</h3>
                <button type="button" className="text-xs text-text-secondary hover:underline" onClick={() => setDry(null)}>{ar ? 'إغلاق' : 'Close'}</button>
              </div>
              {dry.results.length === 0 ? <p className="text-xs text-text-muted">{ar ? 'لا كائنات في نطاق القاعدة.' : 'No objects in the rule scope.'}</p> : (
                <ul className="divide-y divide-border text-xs">
                  {dry.results.map((x) => (
                    <li key={`${x.provider}-${x.external_id}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5" data-testid="automation-dry-row">
                      <span className="min-w-0 truncate font-semibold text-text-primary">{platformLabel(x.provider, ar)} · {x.name ?? x.external_id}</span>
                      {x.readings && x.readings.length > 0 ? (
                        <span className="flex flex-wrap gap-x-3 text-text-secondary" data-testid="automation-dry-readings">
                          {x.readings.map((r) => (
                            <span key={`${r.metric}-${r.window_days}`}>{ar ? r.name_ar : r.name_en}: <bdi dir={ar ? 'rtl' : 'ltr'} className="font-semibold text-text-primary">{readingText(r, ar)}</bdi></span>
                          ))}
                        </span>
                      ) : (
                        <span className="text-text-secondary" dir="ltr">{Object.entries(x.metrics).map(([k, v]) => `${k}: ${typeof v === 'number' ? Math.round(v * 100) / 100 : v ?? '—'}`).join(' · ')}</span>
                      )}
                      <Badge tone={x.matched ? 'warning' : 'neutral'}>{statusWord(x.status, ar)}</Badge>
                      {x.reason && <p className="basis-full text-text-muted" data-testid="automation-dry-reason">{x.reason.ar}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            </DetailPanel>
          ) : (
            <section className="rounded-xl border border-border p-3" data-testid="automation-dry-results">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-text-primary">{ar ? `تجربة «${dry.rule.name}» — لم يتغير شيء` : `Dry run of «${dry.rule.name}» — nothing changed`}</h3>
                <button type="button" className="text-xs text-text-secondary hover:underline" onClick={() => setDry(null)}>{ar ? 'إغلاق' : 'Close'}</button>
              </div>
              {dry.results.length === 0 ? <p className="text-xs text-text-muted">{ar ? 'لا كائنات في نطاق القاعدة.' : 'No objects in the rule scope.'}</p> : (
                <ul className="divide-y divide-border text-xs">
                  {dry.results.map((x) => (
                    <li key={`${x.provider}-${x.external_id}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5" data-testid="automation-dry-row">
                      <span className="min-w-0 truncate font-semibold text-text-primary">{platformLabel(x.provider, ar)} · {x.name ?? x.external_id}</span>
                      {x.readings && x.readings.length > 0 ? (
                        <span className="flex flex-wrap gap-x-3 text-text-secondary" data-testid="automation-dry-readings">
                          {x.readings.map((r) => (
                            <span key={`${r.metric}-${r.window_days}`}>{ar ? r.name_ar : r.name_en}: <bdi dir={ar ? 'rtl' : 'ltr'} className="font-semibold text-text-primary">{readingText(r, ar)}</bdi></span>
                          ))}
                        </span>
                      ) : (
                        <span className="text-text-secondary" dir="ltr">{Object.entries(x.metrics).map(([k, v]) => `${k}: ${typeof v === 'number' ? Math.round(v * 100) / 100 : v ?? '—'}`).join(' · ')}</span>
                      )}
                      <Badge tone={x.matched ? 'warning' : 'neutral'}>{statusWord(x.status, ar)}</Badge>
                      {x.reason && <p className="basis-full text-text-muted" data-testid="automation-dry-reason">{x.reason.ar}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}

      {tab === 'history' && (
        <div className="overflow-x-auto rounded-xl border border-border" data-testid="automation-history">
          {history.isLoading && <Skeleton className="h-32" />}
          {history.data && history.data.actions.length === 0 && <p className="p-4 text-sm text-text-muted">{ar ? 'لم تتخذ القواعد أي إجراء بعد.' : 'The rules have not acted yet.'}</p>}
          {history.data && history.data.actions.length > 0 && (
            <PagedTable
              className="stack-rows w-full min-w-[820px] text-xs"
              ar={ar}
              head={<thead className="bg-surface-secondary text-text-secondary"><tr>
                {[ar ? 'الوقت' : 'Time', ar ? 'القاعدة' : 'Rule', ar ? 'الكائن' : 'Object', ar ? 'الإجراء' : 'Action', ar ? 'قبل → بعد' : 'Before → after', ar ? 'النتيجة' : 'Result'].map((h) => <th key={h} className="px-3 py-2 text-start">{h}</th>)}
              </tr></thead>}
              rows={history.data.actions.map((a) => {
                  const w = STATUS_WORDS[a.status]
                  return (
                    <tr key={a.id} className="border-t border-border align-top" data-testid="automation-history-row">
                      <td data-label={ar ? 'الوقت' : 'Time'} className="px-3 py-2 text-text-muted"><Num>{a.at ? new Date(a.at).toLocaleString('en-GB', { hour12: false }) : '—'}</Num></td>
                      <td data-label={ar ? 'القاعدة' : 'Rule'} className="px-3 py-2">{a.rule ?? '—'}</td>
                      <td data-label={ar ? 'الكائن' : 'Object'} className="px-3 py-2"><span className="inline-flex min-w-0 items-center gap-1.5"><ProviderMark provider={a.provider} size={18} /><span className="truncate" title={platformLabel(a.provider, ar)}>{a.target}</span></span></td>
                      <td data-label={ar ? 'الإجراء' : 'Action'} className="px-3 py-2">{actionWord(catalog.data, { action: { type: a.action } }, ar)}</td>
                      <td data-label={ar ? 'قبل → بعد' : 'Before → after'} className="px-3 py-2 text-text-secondary"><Num>{`${a.before ? JSON.stringify(a.before) : '—'} → ${a.after ? JSON.stringify(a.after) : '—'}`}</Num></td>
                      <td data-label={ar ? 'النتيجة' : 'Result'} className="px-3 py-2"><Badge tone={w?.tone ?? 'neutral'}>{statusWord(a.status, ar)}</Badge>{a.note && <span className="mt-0.5 block text-text-muted">{a.note}</span>}</td>
                    </tr>
                  )
                })}
            />
          )}
        </div>
      )}

      {tab === 'changes' && (
        <FitPaged
          items={changes.data?.changes ?? []}
          itemHeight={44}
          gap={0}
          rowKey={(c) => `${c.rule_id}-${c.at}`}
          ar={ar}
          testid="automation-changes-fit"
          render={(c) => (
            <div className="flex h-full flex-wrap items-center justify-between gap-2 overflow-hidden border-b border-border px-3 py-2 text-sm" data-testid="automation-change-row">
              <span className="font-semibold text-text-primary">{c.rule ?? c.rule_id}</span>
              <span className="text-text-secondary">{CHANGE_WORDS[c.action] ? (ar ? CHANGE_WORDS[c.action].ar : CHANGE_WORDS[c.action].en) : c.action}</span>
              <span className="text-xs text-text-muted" dir="ltr">{c.at ? new Date(c.at).toLocaleString('en-GB', { hour12: false }) : ''}</span>
            </div>
          )}
          fallback={() => (
            <ul className="divide-y divide-border rounded-xl border border-border text-sm" data-testid="automation-changes">
                      {changes.isLoading && <li className="p-3"><Skeleton className="h-16" /></li>}
                      {changes.data?.changes.length === 0 && <li className="p-4 text-text-muted">{ar ? 'لا تغييرات بعد.' : 'No changes yet.'}</li>}
                      {changes.data?.changes.map((c, i) => (
                        <li key={`${c.rule_id}-${c.at}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2" data-testid="automation-change-row">
                          <span className="font-semibold text-text-primary">{c.rule ?? c.rule_id}</span>
                          <span className="text-text-secondary">{CHANGE_WORDS[c.action] ? (ar ? CHANGE_WORDS[c.action].ar : CHANGE_WORDS[c.action].en) : c.action}</span>
                          <span className="text-xs text-text-muted" dir="ltr">{c.at ? new Date(c.at).toLocaleString('en-GB', { hour12: false }) : ''}</span>
                        </li>
                      ))}
                    </ul>
          )}
        />
      )}

      </FitPanel>
      {editing !== null && catalog.data && (
        <RuleBuilder projectId={p} catalog={catalog.data} rule={editing === 'new' ? null : editing} draft={editing === 'new' ? draft : null} ar={ar} onClose={() => { setEditing(null); setDraft(null) }} />
      )}
    </AgencyFit>
  )
}

const CHANGE_WORDS: Record<string, { ar: string; en: string }> = {
  'automation.rule.created': { ar: 'أُنشئت', en: 'Created' },
  'automation.rule.updated': { ar: 'عُدّلت', en: 'Edited' },
  'automation.rule.enabled': { ar: 'شُغّلت', en: 'Turned on' },
  'automation.rule.disabled': { ar: 'أُوقفت', en: 'Turned off' },
  'automation.rule.deleted': { ar: 'حُذفت', en: 'Deleted' },
}

/**
 * AF2 — a plain table that pages itself to the screen on a fitted `/agency` page: as many rows as fit the panel, the
 * rest a page away. Everywhere else — a phone, a short window, `/app` — every row is drawn, as it always was.
 */
function PagedTable({ head, rows, className, testid, ar }: { head: React.ReactNode; rows: React.ReactNode[]; className: string; testid?: string; ar: boolean }) {
  const { ref, size } = useMeasuredPage(rows.length)
  const [page, setPage] = useState(1)
  const pages = size ? Math.max(1, Math.ceil(rows.length / size)) : 1
  const current = Math.min(page, pages)
  const shown = size ? rows.slice((current - 1) * size, current * size) : rows

  return (
    <div ref={ref}>
      <table className={className} data-testid={testid}>
        {head}
        <tbody>{shown}</tbody>
      </table>
      {size !== undefined && pages > 1 && <Pager page={current} pages={pages} onPage={setPage} total={rows.length} ar={ar} testid={testid ? `${testid}-pager` : undefined} />}
    </div>
  )
}
