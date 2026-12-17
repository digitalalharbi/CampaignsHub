import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { NamePicker } from './NamePicker'
import { DateField } from '@/components/ui/DateField'
import { ModeChips, PeriodChoice, PlanEditor, anchorDay, emptyPlan, planPayload, planState, presetRange, type PeriodPreset, type PlanDraftRow } from './BudgetOptions'
import type { PaymentMode } from './fundingApi'
import { toApiError } from '@/lib/api/client'
import { sameName } from '@/lib/nameKey'
import { useUi } from '@/stores/ui'
import { getBudgetOptions, openEnded, useAddBudget } from './fundingApi'
import { L, sar } from './labels'

const QUICK = [5_000, 10_000, 20_000, 50_000]

const today = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const newKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`

/**
 * FIN-LOOP-001 — add a budget in ONE step: client, project, amount, date, reference, then one button.
 *
 * Client and project are typed or picked; a name that already exists is the same client or project on
 * the server, so nothing is doubled. Renewing from a project opens this with both fixed. The key that
 * makes a double click count once is made when the dialog opens and kept until it closes.
 */
export function AddBudgetDialog({
  open,
  onClose,
  fixed,
  defaults,
  onAdded,
}: {
  open: boolean
  onClose: () => void
  fixed?: { clientId: string; clientName: string; projectId: string; projectName: string; remaining?: number | null; periodEnd?: string | null; mode?: PaymentMode }
  /** Smart defaults: the project the reader is looking at is already chosen. */
  defaults?: { clientName: string; projectName: string }
  onAdded?: (projectId: string, entryId?: string) => void
}) {
  const ar = useUi((s) => s.locale) === 'ar'
  const t = (k: keyof typeof L) => {
    const v = L[k] as { ar: unknown; en: unknown }
    return (ar ? v.ar : v.en) as string
  }
  const add = useAddBudget()
  const [client, setClient] = useState('')
  const [project, setProject] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today())
  const [reference, setReference] = useState('')
  // The period: empty start means «from the first day of spend» (the server's default); an empty end means open.
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [preset, setPreset] = useState<PeriodPreset>('open')
  // BUDGET-MODES-001 — the mode (direct by default), the platform split (مخطّطة only) and the ceiling (بالأجل only, behind «+ حد»).
  const [mode, setMode] = useState<PaymentMode>('direct')
  const [planned, setPlanned] = useState(false)
  const [planRows, setPlanRows] = useState<PlanDraftRow[]>(emptyPlan)
  const [ceilingOpen, setCeilingOpen] = useState(false)
  const [key, setKey] = useState(newKey)
  const [error, setError] = useState<string | null>(null)

  // Reset only when the dialog OPENS: a refetch while it is open must not wipe what was typed or the key.
  const wasOpen = useRef(false)
  useEffect(() => {
    const opening = open && !wasOpen.current
    wasOpen.current = open
    if (!opening) return
    setClient(fixed?.clientName ?? defaults?.clientName ?? '')
    setProject(fixed?.projectName ?? defaults?.projectName ?? '')
    setPeriodStart('')
    setPeriodEnd('')
    setPreset('open')
    setMode('direct')
    setPlanned(false)
    setPlanRows(emptyPlan())
    setCeilingOpen(false)
    setAmount('')
    setDate(today())
    setReference('')
    setKey(newKey())
    setError(null)
  }, [open, fixed, defaults])

  // FINANCE-FULL-REACH-001 — one answer for both lists: every client and project of the workspace, whatever the member's saved client list.
  const options = useQuery({ queryKey: ['funding', 'options'], enabled: open && !fixed, queryFn: getBudgetOptions })
  const clients = { data: options.data ? { data: options.data.clients } : undefined, isSuccess: options.isSuccess, isLoading: options.isLoading }
  const projects = { data: options.data?.projects, isSuccess: options.isSuccess, isLoading: options.isLoading }

  // CLIENT-NAME-ONE-001 — a name is found the way people type it («أفق» is «افق»), exactly as the server reads it.
  const clientId = useMemo(
    () => clients.data?.data.find((c) => sameName(c.name, client))?.id,
    [client, clients.data],
  )
  const projectKnown = useMemo(
    () => (projects.data ?? []).some((p) => clientId !== undefined && p.client_workspace_id === clientId && sameName(p.name, project)),
    [project, projects.data, clientId],
  )
  /* A client name that is already a project of another client is that project, never a new client: the dialog says
     whose project it is and picks both with one press (the server refuses a second client of that name either way). */
  const projectHome = useMemo(() => {
    if (clientId !== undefined || client.trim() === '') return null
    const found = (projects.data ?? []).filter((p) => sameName(p.name, client))
    const owner = found.length === 1 ? clients.data?.data.find((c) => c.id === found[0].client_workspace_id) : undefined
    return owner ? { project: found[0].name, client: owner.name } : null
  }, [client, clientId, projects.data, clients.data])
  // FIN-ADD-NEW-CLIENT-001 — a name not in the list is created with the budget; the dialog says so instead of refusing it.
  const listsLoaded = clients.isSuccess && projects.isSuccess
  const newClient = listsLoaded && client.trim() !== '' && clientId === undefined && projectHome === null
  const newProject = listsLoaded && project.trim() !== '' && !projectKnown
  const projectOptions = useMemo(
    () => (projects.data ?? []).filter((p) => clientId !== undefined && p.client_workspace_id === clientId),
    [projects.data, clientId],
  )

  const value = Number(amount)
  // A renewal keeps the budget's own period; only a first amount states one.
  const period = fixed ? {} : { period_start: periodStart || null, period_end: periodEnd || null }
  const periodOk = !(periodStart && periodEnd && periodEnd < periodStart)

  const credit = !fixed && mode === 'credit'
  // BUDGET-PERFORMANCE-OPEN-001 — «على الأداء»: an open budget, recorded with no amount, no ceiling and no split.
  const performance = !fixed && mode === 'performance'
  const needsAmount = !performance && (!credit || ceilingOpen)
  const body = fixed ? {} : {
    payment_mode: mode,
    ...(needsAmount && value > 0 ? { amount: value } : {}),
    ...(planned && !performance ? { platform_plan: planPayload(planRows) } : {}),
  }

  // BUDGET-CARRY-001 — the carry preview: what is left now, plus the new amount, is the new month's budget.
  const carry = fixed && !openEnded(fixed.mode) && typeof fixed.remaining === 'number' ? fixed.remaining : null

  // BUDGET-ADD-FIXED-001 — adding to a known budget sends its ids; a row with no client name (the drawer) must not hold the button off.
  const ready = (fixed !== undefined || (client.trim() !== '' && project.trim() !== '' && projectHome === null)) && (!needsAmount || value > 0) && date !== '' && reference.trim() !== '' && periodOk && (!planned || performance || fixed || planState(planRows).ok)

  // BUDGET-MONTH-FOLLOWS-DATE-001 — «حتى نهاية الشهر» is the month of the budget's date: changing the date after picking it
  // moves the period with it (a budget for November entered on 1 December covers 1–30 November).
  const changeDate = (v: string) => {
    setDate(v)
    if (!fixed && preset === 'this_month' && v !== '') {
      const r = presetRange('this_month', anchorDay(v))
      if (r) { setPeriodStart(r.start); setPeriodEnd(r.end) }
    }
  }

  const submit = () => {
    setError(null)
    add.mutate(
      fixed
        ? { client_workspace_id: fixed.clientId, project_id: fixed.projectId, amount: value, paid_on: date, reference: reference.trim(), idempotency_key: key }
        : { client_name: client.trim(), project_name: project.trim(), paid_on: date, reference: reference.trim(), idempotency_key: key, ...body, ...period },
      {
        onSuccess: (res) => { onAdded?.(res.project_id, res.payment_id); onClose() },
        onError: (e) => setError(toApiError(e).message),
      },
    )
  }

  const label = (txt: string, htmlFor?: string, required = false) => (
    <label htmlFor={htmlFor} className="mb-1 block text-xs font-bold text-text-primary">{txt}{required && <span className="text-danger"> *</span>}</label>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={fixed ? t('renewTitle') : t('add')}
      footer={
        <Button onClick={submit} disabled={!ready} loading={add.isPending} data-testid="budget-submit" className="w-full sm:w-auto">
          {ready && value > 0 && needsAmount ? (ar ? L.addAmount.ar(sar(value)) : L.addAmount.en(sar(value))) : t('add')}
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2" data-testid="budget-form">
        {fixed ? (
          <p className="min-w-0 truncate text-sm font-bold sm:col-span-2" data-testid="budget-fixed-target">
            {[fixed.clientName, fixed.projectName].filter((n) => n.trim() !== '').join(' · ')}
          </p>
        ) : (
          <>
            <div className="min-w-0">
              {label(t('client'), 'budget-client', true)}
              <NamePicker
                id="budget-client"
                testid="budget-client"
                value={client}
                onChange={(v) => {
                  setClient(v)
                  // A new client usually has one project of the same name: fill it while the project is still empty or followed the client.
                  if (project.trim() === '' || project.trim() === client.trim()) setProject(v)
                }}
                options={clients.data?.data ?? []}
                loading={clients.isLoading}
                placeholder={t('pickClient')}
                addLabel={t('addClient')}
                newBadge={t('newClient')}
                searchPlaceholder={t('searchClient')}
                emptyLabel={t('noMatch')}
                backLabel={t('backToList')}
              />
            </div>
            <div className="min-w-0">
              {label(t('project'), 'budget-project', true)}
              <NamePicker
                key={clientId ?? 'new-client'}
                id="budget-project"
                testid="budget-project"
                value={project}
                onChange={setProject}
                options={projectOptions.map((p) => ({ id: p.id, name: p.name }))}
                loading={projects.isLoading}
                placeholder={t('pickProject')}
                addLabel={t('addProject')}
                newBadge={t('newProject')}
                searchPlaceholder={t('searchProject')}
                emptyLabel={t('noMatch')}
                backLabel={t('backToList')}
              />
            </div>
            {projectHome && (
              <button
                type="button"
                data-testid="budget-project-home"
                onClick={() => { setClient(projectHome.client); setProject(projectHome.project) }}
                className="flex min-w-0 items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-start text-sm font-semibold text-text-primary hover:border-warning sm:col-span-2"
              >
                <span className="min-w-0 truncate">
                  {ar
                    ? <>«<bdi>{projectHome.project}</bdi>» مشروع تابع للعميل «<bdi>{projectHome.client}</bdi>» — اختره</>
                    : <>«<bdi>{projectHome.project}</bdi>» is a project of «<bdi>{projectHome.client}</bdi>» — choose it</>}
                </span>
              </button>
            )}
            {(newClient || newProject) && <p className="-mt-1 text-[11px] font-semibold text-text-muted sm:col-span-2">{t('newHint')}</p>}
          </>
        )}
        {!fixed && (
          <div className="sm:col-span-2">
            <ModeChips mode={mode} planned={planned} onMode={setMode} onPlanned={setPlanned} ar={ar} />
          </div>
        )}
        {performance ? null : credit && !ceilingOpen ? (
          <div className="flex items-end">
            <button type="button" onClick={() => setCeilingOpen(true)} data-testid="ceiling-chip" className="rounded-[var(--radius-pill)] border border-border px-3 py-1.5 text-xs font-bold text-brand-700 hover:border-border-strong">
              {t('plusCeiling')}
            </button>
          </div>
        ) : (
          <div className="min-w-0">
            {label(credit ? t('ceiling') : t('amount'), 'budget-amount', !credit)}
            <Input id="budget-amount" inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} className="min-h-11! py-2!" />
            {!credit && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {QUICK.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setAmount(String(q))}
                    aria-pressed={value === q}
                    className={`rounded-[8px] border px-1.5 py-0.5 text-[11px] font-semibold touch-exempt ${value === q ? 'border-brand-600 text-brand-600' : 'border-border text-text-secondary'}`}
                  >
                    {sar(q)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="min-w-0">
          {label(t('date'), 'budget-date', true)}
          <DateField id="budget-date" value={date} onChange={changeDate} />
        </div>
        {!fixed && planned && !performance && (
          <div className="sm:col-span-2"><PlanEditor rows={planRows} onRows={setPlanRows} ar={ar} total={value > 0 ? value : undefined} /></div>
        )}
        {carry !== null && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[10px] bg-surface-secondary px-3 py-2 text-sm sm:col-span-2" data-testid="budget-carry-preview">
            <span className="text-text-secondary">{t(carry < 0 ? 'overCarried' : 'carried')}</span>
            <b className="tnum" dir="ltr">{sar(carry)}</b>
            <span aria-hidden>+</span>
            <span className="text-text-secondary">{t('newAmount')}</span>
            <b className="tnum" dir="ltr">{sar(value > 0 ? value : 0)}</b>
            <span aria-hidden>=</span>
            <span className="text-text-secondary">{t('newMonthBudget')}</span>
            <b className={`tnum ${carry + (value > 0 ? value : 0) < 0 ? 'text-danger' : 'text-success'}`} dir="ltr" data-testid="budget-carry-total">{sar(carry + (value > 0 ? value : 0))}</b>
            {carry < 0 && (
              <span className="basis-full text-xs font-bold text-danger" data-testid="budget-overspend-deducted">
                {t('overspendDeducted')} <bdi dir="ltr" className="tnum">{sar(-carry)}</bdi> {t('fromThisAddition')}
              </span>
            )}
          </div>
        )}
        <div className="min-w-0">
          {label(t('reference'), 'budget-reference', true)}
          <Input id="budget-reference" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} required placeholder={t('referenceHint')} className="min-h-11! py-2!" />
        </div>
        {!fixed && (
          <div className="flex min-w-0 items-end">
            <PeriodChoice
              preset={preset}
              start={periodStart}
              end={periodEnd}
              onPreset={(p, r) => { setPreset(p); if (r) { setPeriodStart(r.start); setPeriodEnd(r.end) } }}
              onStart={setPeriodStart}
              onEnd={setPeriodEnd}
              ar={ar}
              idPrefix="budget-period"
              anchor={date}
            />
          </div>
        )}
        {error && <p role="alert" className="text-sm font-semibold text-danger sm:col-span-2">{error}</p>}
      </div>
    </Modal>
  )
}
