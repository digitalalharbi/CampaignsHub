import { Switch } from '@/components/ui/Switch'
import { Num } from '@/components/ui/Num'
import { useEffect, useMemo, useState } from 'react'
import { useDebouncedValue } from '@/components/forms/useTypeahead'
import { StatusMixBar } from '@/features/analytics/charts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAgencyListScope } from '@/features/agency/scopeAddress'
import { AlertTriangle, ArrowLeft, ArrowLeftRight, ArrowRight, BellRing, CheckCircle2, ListChecks, PenLine, Play, Plus, RotateCcw, Rows3, Target, Truck, Undo2, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePortalPath } from '@/app/portalPath'
import { FilterBar, FilterChips, FilterSearch } from '@/components/ui/FilterBar'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { PRIORITY_META, STATUS_META, priorityLabel, statusLabel } from './labels'
import { FitPage } from '@/components/fit/FitPage'
import { TasksSide } from './TasksSide'
import { useColumns } from '@/components/fit/useColumns'
import { BoardTile } from '@/components/board/Board'
import { TILE_ROW } from '@/components/board/boardTone'
import { daysLabel, daysLate } from '@/features/notifications/briefDates'
import { Pager } from '@/components/fit/Pager'
import { useFitRows } from '@/components/fit/useFitRows'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'
import { DateField } from '@/components/ui/DateField'
import { fmtDate } from '@/lib/datetime'
import {
  TASK_PRIORITIES, createTask, listAssignees, listTasks, updateTask,
  type NewTask, type Task,
} from './api'

const COPY = {
  ar: {
    title: 'المهام', subtitle: 'نظّم عمل الفريق وتابع التنفيذ — حسب الحالة والأولوية وتاريخ الاستحقاق.',
    new_task: 'مهمة جديدة', search_ph: 'ابحث في المهام…', mine: 'مهامي', all: 'الكل',
    sum_total: 'إجمالي المهام', sum_open: 'مفتوحة', sum_overdue: 'متأخرة', sum_done: 'مكتملة',
    none: 'لا توجد مهام بعد.', no_match: 'لا مهام تطابق البحث أو الفلاتر.',
    loading: 'جارٍ التحميل…', error: 'تعذّر تحميل المهام.',
    priority: 'الأولوية', status: 'الحالة', due: 'الاستحقاق', overdue: 'متأخرة', complete: 'إكمال',
    start: 'بدء التنفيذ', approve: 'اعتماد', reject: 'رفض', cancel: 'إلغاء', reopen: 'إعادة فتح', transfer: 'تحويل', transfer_to: 'تحويل إلى', assignee: 'المسندة',
    title_l: 'العنوان', desc_l: 'الوصف', create: 'إنشاء المهمة', creating: 'جارٍ الإنشاء…', close: 'إغلاق', optional: 'اختياري',
    required: 'المطلوب', required_ph: 'مثال: حد 7,750 ر.س', required_set: 'حدّد المطلوب', save: 'حفظ', col_task: 'المهمة', col_when: 'الموعد والحالة', col_action: 'الإجراء', today: 'اليوم', progress: 'الإنجاز',
  },
  en: {
    title: 'Tasks', subtitle: 'Organize the team’s work and track delivery — by status, priority and due date.',
    new_task: 'New task', search_ph: 'Search tasks…', mine: 'My tasks', all: 'All',
    sum_total: 'Total tasks', sum_open: 'Open', sum_overdue: 'Overdue', sum_done: 'Completed',
    none: 'No tasks yet.', no_match: 'No tasks match your search or filters.',
    loading: 'Loading…', error: 'Could not load tasks.',
    priority: 'Priority', status: 'Status', due: 'Due', overdue: 'Overdue', complete: 'Complete',
    start: 'Start', approve: 'Approve', reject: 'Send back', cancel: 'Cancel', reopen: 'Reopen', transfer: 'Transfer', transfer_to: 'Transfer to', assignee: 'Assigned to',
    title_l: 'Title', desc_l: 'Description', create: 'Create task', creating: 'Creating…', close: 'Close', optional: 'optional',
    required: 'Required', required_ph: 'e.g. a 7,750 SAR cap', required_set: 'Set what is required', save: 'Save', col_task: 'Task', col_when: 'Due & status', col_action: 'Action', today: 'Today', progress: 'Progress',
  },
}
type Copy = (typeof COPY)['ar']

/*
 * TASKS-CLICK-STEPS-001 — Owner 2026-12-09 09:12–09:13: no dropdowns on this page, «لا اختار ابدا». Every filter is a row of
 * chips, every change a named step (start, complete, approve, send back, cancel, reopen, transfer). The filters use the
 * canonical vocabulary (legacy 'open'/'medium' were normalized in the DB migration); the rare backlog and waiting-on-client
 * states stay reachable from a task's own steps, not from the chip row, which would otherwise outgrow a phone.
 */
const FILTER_STATUSES: string[] = ['todo', 'in_progress', 'review', 'blocked', 'completed', 'cancelled']
const FILTER_PRIORITIES: string[] = ['urgent', 'high', 'normal', 'low']

export function TasksPage() {
  const locale = useUi((s) => s.locale)
  const ar = locale === 'ar'
  const c = COPY[locale]
  const qc = useQueryClient()
  const canCreate = useAuth((s) => s.hasPermission('tasks.create'))
  const canUpdate = useAuth((s) => s.hasPermission('tasks.update'))

  const [term, setTerm] = useState('')
  const [status, setStatus] = useState<'all' | string>('all')
  const [priority, setPriority] = useState<'all' | string>('all')
  const [mine, setMine] = useState(false)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<Task | null>(null)

  /*
   * TASKS-LEDGER-001 — the filters and the counts are the server's now.
   *
   * The endpoint handed over every task — its own comment cites 2,105 in one tenant — and this page
   * fetched all of them, sifted them in the browser, and computed «open», «overdue» and «done» from
   * whatever it had. Both halves had to move: paginating alone would leave those three counts
   * describing the page, which is the defect the alerts queue was fixed for, one screen along.
   *
   * The search is debounced into the query key rather than filtering a local array, because the
   * array is now one page and a match behind it would simply not exist as far as the reader is told.
   */
  const needle = useDebouncedValue(term.trim(), 250)

  const [page, setPage] = useState(1)
  /*
   * NOV-FIT-001 — the server is asked for as many tasks as the screen holds. A list row is `TASK_ROW` px and the
   * mix strip and pager below it are reserved.
   */
  const fit = useFitRows({ rowHeight: TASK_ROW + 6, reserve: 44 + 76, min: 3, max: 25, fallback: 10 })
  const perPage = fit.rows
  const canTransfer = useAuth((s) => s.hasPermission('users.view'))
  /*
   * OPS-V2-TASKS-SIDE-001 — beside the cards from 1280px, as the design draws it. Below that the board comes after the cards, inside
   * their scroll box: the work first and its reading after it (VIZ-OPS-001), and the cards keep the height the page fits them in.
   */
  const wide = useColumns([[1280, 2]], 1) === 2

  // SCOPE-DRIVES-PAGE-001 — the client on the bar narrows the queue and its counts.
  const scope = useAgencyListScope()
  const filters = useMemo(
    () => ({
      status: status === 'all' ? undefined : status,
      priority: priority === 'all' ? undefined : priority,
      q: needle || undefined,
      mine: mine || undefined,
      client_workspace_id: scope.projectId === null ? scope.clientId ?? undefined : undefined,
      project_id: scope.projectId ?? undefined,
    }),
    [status, priority, needle, mine, scope.clientId, scope.projectId],
  )

  /*
   * «Nothing here» and «nothing matched» are different sentences, and the page can no longer tell
   * them apart by measuring an array it holds — it holds one page of a filtered query. The filters
   * themselves answer it: with none applied, an empty result IS an empty workspace.
   */
  const unfiltered = Object.values(filters).every((v) => v === undefined)

  /* Any change of filter puts the reader back on page one — page 3 of a narrower list is nowhere. */
  useEffect(() => setPage(1), [status, priority, needle, mine, scope.clientId, scope.projectId])

  const q = useQuery({
    queryKey: ['tasks', 'page', filters, page, perPage],
    queryFn: () => listTasks({ ...filters, page, perPage }),
    placeholderData: (prev) => prev,
  })
  const invalidate = () => qc.invalidateQueries({ queryKey: ['tasks'] })

  const tasks = q.data?.tasks ?? []

  const summary = {
    total: q.data?.total ?? 0,
    open: q.data?.counts.open ?? 0,
    overdue: q.data?.counts.overdue ?? 0,
    done: q.data?.counts.done ?? 0,
  }

  return (
    <FitPage
      testid="tasks-page"
      introTestid="tasks-intro"
      title={c.title}
      info={c.subtitle}
      actions={canCreate ? (
        <button onClick={() => setCreating(true)}
          className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-sm font-bold text-white hover:bg-brand-700">
          <Plus size={15} /> {c.new_task}
        </button>
      ) : undefined}
      kpis={
        /*
          UX-PAGE-HERO-001 · PRODUCT-VISUAL-001 §20 — the queue's state, in the head.

          The cards keep their «unknown» handling, which is what makes a failed request read as «we do not
          know» instead of as four zeros. `tasks-intro-kpis` is the handle the first-viewport sweep reads.
        */
        /* TASKS-BOARD-VISUAL-001 — the queue's counts as the brief's tiles: a big figure and a pip per task. */
        <div data-testid="tasks-intro-kpis" className={TILE_ROW}>
          <BoardTile testId="tasks-tile-total" label={c.sum_total} n={summary.total} display={q.isError ? '—' : undefined} tone="info" icon={<ListChecks size={18} />} />
          <BoardTile testId="tasks-tile-open" label={c.sum_open} n={summary.open} display={q.isError ? '—' : undefined} tone="info" icon={<Rows3 size={18} />} />
          <BoardTile testId="tasks-tile-overdue" label={c.sum_overdue} n={summary.overdue} display={q.isError ? '—' : undefined} tone={summary.overdue > 0 ? 'danger' : 'success'} icon={<AlertTriangle size={18} />} />
          <BoardTile testId="tasks-tile-done" label={c.sum_done} n={summary.done} display={q.isError ? '—' : undefined} tone="success" icon={<CheckCircle2 size={18} />} />
        </div>
      }
      toolbar={
        <>
          {/*
            The filters, on the page — UX-SWEEP-001.

            Status, assignee and priority are the three questions somebody opens a task list to ask, so they
            are inline, with the applied ones as chips that each undo their own value. Dense (NOV-FIT-001):
            one row on a desktop.
          */}
          <FilterBar
            id="tasks"
            ar={ar}
            density="dense"
            applied={[
              ...(status === 'all' ? [] : [{
                key: `status:${status}`,
                axis: ar ? 'الحالة' : 'Status',
                label: statusLabel(status, ar),
                onRemove: () => setStatus('all'),
              }]),
              ...(priority === 'all' ? [] : [{
                key: `priority:${priority}`,
                axis: c.priority,
                label: priorityLabel(priority, ar),
                onRemove: () => setPriority('all'),
              }]),
              ...(mine ? [{
                key: 'mine',
                axis: ar ? 'المُسنَدة' : 'Assigned to',
                label: c.mine,
                onRemove: () => setMine(false),
              }] : []),
            ]}
            onReset={() => { setStatus('all'); setPriority('all'); setMine(false) }}
          >
            <FilterSearch value={term} placeholder={c.search_ph} testid="tasks-search" onChange={setTerm} />

            <FilterChips
              label={ar ? 'الحالة' : 'Status'}
              value={status}
              testid="tasks-status"
              options={[{ value: 'all', label: c.all }, ...FILTER_STATUSES.map((v) => ({ value: v, label: statusLabel(v, ar) }))]}
              onChange={setStatus}
            />

            <FilterChips
              label={c.priority}
              value={priority}
              testid="tasks-priority"
              options={[{ value: 'all', label: c.all }, ...FILTER_PRIORITIES.map((v) => ({ value: v, label: priorityLabel(v, ar) }))]}
              onChange={setPriority}
            />

            <FilterChips
              label={c.assignee}
              value={mine ? 'mine' : 'all'}
              testid="tasks-assignee"
              options={[{ value: 'all', label: c.all }, { value: 'mine', label: c.mine }]}
              onChange={(v) => setMine(v === 'mine')}
            />
          </FilterBar>
        </>
      }
    >
      {/* OPS-V2-TASKS-SIDE-001 — the cards, and the side board beside them on a wide screen (under them below xl). */}
      <div className={`flex min-h-0 flex-1 gap-3 ${wide ? 'flex-row' : 'flex-col'}`}>
      <div ref={fit.ref} className={`flex min-h-0 flex-1 flex-col gap-2 ${wide ? 'basis-3/4' : ''}`}>
        {/* TASKS-CLICK-STEPS-001 — the list may grow while a «تحويل» panel is open; at rest it fits (`data-fit-scroll`). */}
        <div className="min-h-0 flex-1 overflow-y-auto" data-fit-scroll data-testid="tasks-list-box">
          {q.isLoading ? (
            <StateBox>{c.loading}</StateBox>
          ) : q.isError ? (
            // AGENCY-PERMS: a refusal, an expired session and a dead server used to print the same
            // sentence here, and only the last of the three is something a Retry button can fix.
            <QueryFailure error={q.error} ar={ar} fallbackTitle={c.error} testId="tasks-failure" onRetry={() => q.refetch()} />
          ) : tasks.length === 0 ? (
            <StateBox>{unfiltered ? c.none : c.no_match}</StateBox>
          ) : (
            /*
              TASKS-THIN-QUEUE-001 — the approvals queue's shape (Owner 2026-12-09 09:12 «بنفس الفكرة»): one column as wide as the
              page (09:26: never centred) on a track, each task's lateness ring as its node, a compact card, and its steps under it
              at the card's full width.
            */
            <ul className="grid w-full grid-cols-1 gap-3 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2" data-testid="tasks-list">
              {tasks.map((t) => (
                <TaskRow key={t.id} task={t} c={c} ar={ar} canUpdate={canUpdate} canTransfer={canTransfer}
                  onStatus={(s) => updateStatus(t.id, s)} onAssign={(u) => assign(t.id, u)} onOpen={() => setSelected(t)} />
              ))}
            </ul>
          )}
          {!wide && q.data?.board && <div className="mt-3"><TasksSide board={q.data.board} ar={ar} /></div>}
        </div>

        {/*
          VIZ-OPS-001 — how much of the ledger is still open, AFTER the ledger itself, as one slim strip.

          The owner's rule: «the feature and the service come first on the page, clearly, without
          needing to scroll — and the analytical results after them.» A task board is a place to DO the
          work; the reading of it comes once the work is in view.

          ## `overdue` is NOT a band here, and drawing it as one would be wrong arithmetic

          The server counts it as «a due date in the past that nobody has finished» — a SUBSET of open,
          not a sibling. Putting the three in one bar would count every overdue task twice and push the
          bands past the total, which `StatusMixBar` refuses outright rather than normalising. So the
          bar divides open · done · everything else, and lateness is stated where it lives: inside open.

          «Everything else» is a real band, not padding: `cancelled` is neither open nor done, so the
          two do not cover the ledger, and calling their sum the total would make both shares too large.
        */}
        {summary.total > 0 && (
          <div className="shrink-0 rounded-xl border border-border bg-surface px-3 py-2">
            <StatusMixBar
              testId="task-mix"
              ar={ar}
              label={ar ? 'حالة المهام' : 'How the board stands'}
              total={summary.total}
              residualLabel={ar ? 'أخرى' : 'Neither'}
              bands={[
                { key: 'open', label: ar ? 'مفتوحة' : 'Open', count: summary.open, tone: 'info' },
                { key: 'done', label: ar ? 'منجزة' : 'Done', count: summary.done, tone: 'success' },
              ]}
            />
            {summary.overdue > 0 && (
              <p data-testid="task-overdue-note" className="mt-1 text-xs text-warning">
                {ar
                  ? `${summary.overdue.toLocaleString('en-US')} من المهام المفتوحة تجاوزت موعدها.`
                  : `${summary.overdue.toLocaleString('en-US')} of the open tasks are past their due date.`}
              </p>
            )}
          </div>
        )}

        <Pager
          testid="tasks-pager"
          hideWhenSingle
          ar={ar}
          page={q.data?.page ?? 1}
          pages={q.data?.lastPage ?? 1}
          total={summary.total}
          onPage={setPage}
        />
      </div>
      {wide && q.data?.board && (
        <div className="min-h-0 basis-1/4 overflow-y-auto">
          <TasksSide board={q.data.board} ar={ar} />
        </div>
      )}
      </div>

      {selected && (
        <TaskDrawer task={selected} c={c} ar={ar} canUpdate={canUpdate} canTransfer={canTransfer}
          onClose={() => setSelected(null)}
          onStatus={(s) => { updateStatus(selected.id, s); setSelected({ ...selected, status: s }) }}
          onAssign={(u) => { assign(selected.id, u); setSelected({ ...selected, assignee_id: u.id, assignee_name: u.name }) }}
          onClientVisible={(shown) => { updateTask(selected.id, { client_visible: shown }).then(invalidate); setSelected({ ...selected, client_visible: shown }) }}
          onRequired={(v) => { updateTask(selected.id, { required_outcome: v }).then(invalidate); setSelected({ ...selected, required_outcome: v }) }} />
      )}

      {creating ? (
        <CreateTaskDrawer c={c} ar={ar} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); invalidate() }} />
      ) : null}
    </FitPage>
  )

  function updateStatus(id: string, s: string) {
    updateTask(id, { status: s }).then(invalidate)
  }

  function assign(id: string, user: { id: number; name: string }) {
    updateTask(id, { assignee_id: user.id }).then(invalidate)
  }
}

function StateBox({ children, tone }: { children: React.ReactNode; tone?: 'danger' }) {
  return (
    <p className={`rounded-xl border border-dashed p-10 text-center text-sm ${
      tone === 'danger' ? 'border-danger/30 bg-danger/5 text-danger' : 'border-border text-text-secondary'
    }`}>{children}</p>
  )
}


function StatusBadge({ status, ar }: { status: string; ar: boolean }) {
  const m = STATUS_META[status]
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${m?.tone ?? 'bg-surface-hover text-text-secondary'}`}>{statusLabel(status, ar)}</span>
}

/**
 * OPS-LINK-001 — where a task came from and who holds it, in one compact line.
 *
 * An alert-opened task links back to its alert, so the person doing the work can see the measurement that raised it;
 * every other task says what created it. Nothing here is inferred from a title.
 */
const SOURCE_LABEL: Record<string, { ar: string; en: string }> = {
  manual: { ar: 'يدوية', en: 'Manual' },
  alert: { ar: 'من تنبيه', en: 'From an alert' },
  delivery: { ar: 'من التسليم', en: 'From delivery' },
  rule: { ar: 'من قاعدة', en: 'From a rule' },
  request: { ar: 'من طلب', en: 'From a request' },
}

function TaskOrigin({ task, ar }: { task: Task; ar: boolean }) {
  const portal = usePortalPath()
  const src = task.source
  if (!src && !task.assignee_name && !task.created_by_name) return null
  const label = src ? (SOURCE_LABEL[src.kind]?.[ar ? 'ar' : 'en'] ?? src.kind) : null

  return (
    <div className="flex min-w-0 items-center gap-x-2 overflow-hidden whitespace-nowrap text-xs text-text-muted" data-testid={`task-origin-${task.id}`}>
      {src && src.kind === 'alert' && 'id' in src
        ? (
          <Link to={portal(`/alerts?event=${src.id}`)} className="inline-flex min-w-0 items-center gap-1 truncate font-semibold text-brand-600 hover:underline" data-testid={`task-source-alert-${task.id}`}>
            <BellRing size={12} aria-hidden className="shrink-0" /> <span className="shrink-0">{label}:</span> <span className="min-w-0 truncate text-text-secondary" dir="auto">{src.title}</span>
          </Link>
        )
        : src && src.kind === 'delivery' && 'client_workspace_id' in src
          ? (
            <Link to={portal(`/clients/${src.client_workspace_id}?tab=delivery`)} className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline" data-testid={`task-source-delivery-${task.id}`}>
              <Truck size={12} aria-hidden /> {label}: <Num className="text-text-secondary">{src.period}</Num>
            </Link>
          )
          : label && <span data-testid={`task-source-${task.id}`}>{label}</span>}
      {task.assignee_name && <span>{ar ? 'المسؤول: ' : 'Owner: '}<b className="text-text-secondary">{task.assignee_name}</b></span>}
      {task.created_by_name && <span>{ar ? 'أنشأها: ' : 'Raised by: '}<b className="text-text-secondary">{task.created_by_name}</b></span>}
    </div>
  )
}

/** Whole days past the due date (0 when not late or no date). */
function lateDays(task: Task): number {
  return task.is_overdue ? daysLate(task.due_date, new Date().toLocaleDateString('en-CA')) : 0
}

/**
 * TASKS-BOARD-VISUAL-001 — the task's state as a small ring, as on «المتابعة»: green when done, red and filling with the days
 * late (a month fills it), the priority's own colour otherwise.
 */
function LateRing({ task, className = 'size-7' }: { task: Task; className?: string }) {
  const late = lateDays(task)
  const done = task.status === 'completed'
  const ink = done ? 'text-success' : late > 14 ? 'text-danger' : late > 0 ? 'text-warning' : 'text-brand-500'
  const fill = done ? 100 : late > 0 ? Math.max(6, Math.min(100, Math.round((100 * late) / 30))) : 12

  return (
    <svg viewBox="0 0 36 36" className={`${className} shrink-0 -rotate-90`} aria-hidden="true">
      <circle cx="18" cy="18" r="14" fill="none" strokeWidth="5" stroke="currentColor" className="text-border" />
      <circle cx="18" cy="18" r="14" fill="none" strokeWidth="5" stroke="currentColor" className={ink} pathLength={100} strokeDasharray={`${fill} 100`} strokeLinecap="round" />
    </svg>
  )
}

/** A task card in the two-column grid is about this tall (px) per task (OPS-V2-TASKS-CARDS-001: a 190 px card, two a row). */
const TASK_ROW = 98

/** Where a task goes next, said as the step a person takes — never a list of states to choose from (TASKS-CLICK-STEPS-001). */
type Step = { to: string; label: keyof Copy; tone: 'go' | 'stop' | 'plain'; Icon: typeof Play }
const OPENING: Step = { to: 'in_progress', label: 'start', tone: 'go', Icon: Play }
const CANCEL: Step = { to: 'cancelled', label: 'cancel', tone: 'stop', Icon: X }
const STEPS: Record<string, Step[]> = {
  open: [OPENING, CANCEL],
  backlog: [OPENING, CANCEL],
  todo: [OPENING, CANCEL],
  waiting_client: [OPENING, CANCEL],
  blocked: [OPENING, CANCEL],
  in_progress: [{ to: 'completed', label: 'complete', tone: 'go', Icon: CheckCircle2 }, CANCEL],
  review: [{ to: 'completed', label: 'approve', tone: 'go', Icon: CheckCircle2 }, { to: 'in_progress', label: 'reject', tone: 'stop', Icon: Undo2 }],
}
const REOPEN: Step = { to: 'todo', label: 'reopen', tone: 'plain', Icon: RotateCcw }
const stepsFor = (status: string): Step[] => STEPS[status] ?? [REOPEN]

const STEP_TONE: Record<Step['tone'], string> = {
  go: 'bg-success text-white hover:opacity-90',
  stop: 'border-[1.5px] border-danger bg-surface text-danger hover:bg-danger-soft',
  plain: 'border border-border bg-surface text-text-primary hover:bg-surface-hover',
}

/** The task's steps under its card, at the card's full width; «تحويل» opens the team as names to press. */
function TaskSteps({ task, c, canTransfer, onStatus, onAssign }: {
  task: Task
  c: Copy
  canTransfer: boolean
  onStatus: (s: string) => void
  onAssign: (u: { id: number; name: string }) => void
}) {
  const [transferring, setTransferring] = useState(false)
  const steps = stepsFor(task.status)
  const closed = steps[0] === REOPEN
  const transfer = canTransfer && !closed
  const users = useQuery({ queryKey: ['task-assignees'], queryFn: listAssignees, enabled: transferring, staleTime: 60_000 })
  const button = 'flex h-10 items-center justify-center gap-1 rounded-lg text-xs font-bold disabled:opacity-50 sm:h-9'

  return (
    <div className="min-w-0 space-y-1.5">
      {/* OPS-V2-TASKS-001 — the next step leads as the filled verb; the second step and «تحويل» sit beside it, smaller. */}
      <div className="flex min-w-0 items-center gap-1.5">
        <button type="button" onClick={() => onStatus(steps[0].to)} data-testid={`task-step-${steps[0].to}-${task.id}`} className={`${button} min-w-0 flex-1 px-3 ${STEP_TONE[steps[0].tone]}`}>
          {(() => { const I = steps[0].Icon; return <I size={14} aria-hidden /> })()} <span className="truncate">{c[steps[0].label]}</span>
        </button>
        {steps[1] && (
          <button type="button" onClick={() => onStatus(steps[1].to)} data-testid={`task-step-${steps[1].to}-${task.id}`} className={`${button} shrink-0 px-2.5 ${STEP_TONE[steps[1].tone]}`}>
            {(() => { const I = steps[1].Icon; return <I size={14} aria-hidden /> })()} {c[steps[1].label]}
          </button>
        )}
        {transfer && (
          <button type="button" onClick={() => setTransferring((v) => !v)} aria-expanded={transferring} aria-label={c.transfer} title={c.transfer} data-testid={`task-transfer-${task.id}`} className={`${button} w-10 shrink-0 sm:w-9 ${STEP_TONE.plain}`}>
            <ArrowLeftRight size={14} aria-hidden />
          </button>
        )}
      </div>
      {transferring && (
        <div className="rounded-md border border-border p-1.5" data-testid={`task-transfer-list-${task.id}`}>
          <p className="mb-1 font-semibold text-text-secondary">{c.transfer_to}</p>
          {users.isLoading ? <p className="text-text-muted">…</p> : (
            <div className="flex flex-wrap gap-1">
              {(users.data ?? []).map((u) => (
                <button key={u.id} type="button" aria-pressed={task.assignee_id === u.id}
                  onClick={() => { onAssign({ id: u.id, name: u.name }); setTransferring(false) }}
                  data-testid={`task-transfer-to-${u.id}`}
                  className={`rounded-full border px-2.5 py-1 font-semibold ${task.assignee_id === u.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-text-secondary hover:border-brand-600 hover:text-brand-700'}`}>
                  {u.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** OPS-V2-TASKS-CARDS-001 — «المطلوب» in the task's colour: by its urgency while it is open, green once done, grey once cancelled. */
const REQUIRED_TONE: Record<string, string> = { urgent: 'bg-danger', high: 'bg-warning', medium: 'bg-info', normal: 'bg-info', low: 'bg-text-muted' }
const PRIORITY_CHIP: Record<string, string> = {
  urgent: 'bg-danger-soft text-danger', high: 'bg-warning-soft text-warning', medium: 'bg-info/10 text-info', normal: 'bg-surface-secondary text-text-secondary', low: 'bg-surface-secondary text-text-muted',
}

function TaskRow({ task, c, ar, canUpdate, canTransfer, onStatus, onAssign, onOpen }: {
  task: Task
  c: Copy
  ar: boolean
  canUpdate: boolean
  canTransfer: boolean
  onStatus: (s: string) => void
  onAssign: (u: { id: number; name: string }) => void
  onOpen: () => void
}) {
  const done = task.status === 'completed'
  const cancelled = task.status === 'cancelled'
  const progress = checklistProgress(task)
  const required = task.required_outcome?.trim() || null
  const late = lateDays(task)
  const Arrow = ar ? ArrowLeft : ArrowRight
  const tone = done ? 'bg-success' : cancelled ? 'bg-text-muted' : REQUIRED_TONE[task.priority] ?? 'bg-info'

  /*
   * OPS-V2-TASKS-CARDS-001 (Owner, 2026-12-21: «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح») — a task is a card in the
   * automation board's logic, as the alerts are: where it came from and what it is, «الموعد» drawn (the lateness ring, the date or
   * the days late, the state, the checklist) → «المطلوب» in the task's colour, and the step that moves it at the foot.
   * Supersedes OPS-V2-TASKS-001's one-line row; every id the row carried stays.
   */
  return (
    <li data-testid="task-row" className="min-w-0">
      <article className={`@container flex h-full min-w-0 flex-col justify-between gap-3 rounded-2xl border border-border bg-surface p-4 ${done || cancelled ? 'opacity-80' : ''}`}>
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <OriginMark task={task} ar={ar} />
            <button type="button" onClick={onOpen} title={task.description ?? task.title}
              className={`min-w-0 flex-1 truncate text-start text-base font-bold hover:text-brand-600 ${done ? 'text-text-muted line-through' : 'text-text-primary'}`}>
              {task.title}
            </button>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${PRIORITY_CHIP[task.priority] ?? 'bg-surface-secondary text-text-secondary'}`}>{priorityLabel(task.priority, ar)}</span>
          </div>
          <TaskOrigin task={task} ar={ar} />
        </div>

        {/* «الموعد → المطلوب», side by side at every width, as the alert card's «ماذا حدث → المطلوب». */}
        <div className="flex items-stretch gap-1.5 @lg:gap-2" data-testid={`task-sentence-${task.id}`}>
          <div className="flex min-h-16 min-w-0 flex-[4] items-center gap-2.5 rounded-xl bg-surface-secondary px-2.5 py-2 @lg:px-3">
            <LateRing task={task} className="size-9" />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-xs font-bold text-text-muted">{c.due}</span>
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                {task.is_overdue ? (
                  <span title={c.overdue} data-testid={`task-late-${task.id}`} className="tnum inline-flex shrink-0 items-center rounded-full bg-danger-soft px-1.5 text-sm font-bold text-danger">
                    {late > 0 ? `+${daysLabel(late, ar)}` : c.overdue}
                  </span>
                ) : task.due_date
                  ? <Num className="shrink-0 text-sm font-bold text-text-primary">{fmtDate(task.due_date)}</Num>
                  : <span className="text-sm font-bold text-text-muted">—</span>}
                <StatusBadge status={task.status} ar={ar} />
              </span>
              {progress !== null && (
                <span className="h-1.5 w-full overflow-hidden rounded-full bg-border" role="img" aria-label={`${c.progress} ${progress}%`} data-testid={`task-progress-${task.id}`}>
                  <span className="block h-full rounded-full bg-brand-500" style={{ width: `${progress}%` }} />
                </span>
              )}
            </span>
          </div>
          <span className="flex shrink-0 items-center justify-center text-text-muted" aria-hidden><Arrow size={18} strokeWidth={2.6} /></span>
          {required ? (
            <div data-testid={`task-required-${task.id}`} className={`flex min-h-16 min-w-0 flex-[5] items-center gap-2.5 rounded-xl px-2.5 py-2 text-white dark:text-slate-950 @lg:px-3 ${tone}`}>
              <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-white/20 @lg:flex"><Target size={16} aria-hidden /></span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs font-bold leading-snug">{c.required}</span>
                <span className="line-clamp-2 text-sm font-bold leading-tight" title={required} dir="auto">{required}</span>
              </span>
            </div>
          ) : (
            <div data-testid={`task-required-${task.id}`} className="flex min-h-16 min-w-0 flex-[5] items-center gap-2.5 rounded-xl border border-dashed border-border px-2.5 py-2 @lg:px-3">
              <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-surface-secondary text-text-muted @lg:flex"><Target size={16} aria-hidden /></span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs font-bold text-text-muted">{c.required}</span>
                {canUpdate
                  ? <button type="button" onClick={onOpen} className="min-w-0 truncate text-start text-sm font-bold text-brand-700 hover:underline" data-testid={`task-required-set-${task.id}`}>{c.required_set}</button>
                  : <span className="text-sm text-text-muted">—</span>}
              </span>
            </div>
          )}
        </div>

        {canUpdate && <TaskSteps task={task} c={c} canTransfer={canTransfer} onStatus={onStatus} onAssign={onAssign} />}
      </article>
    </li>
  )
}

/** The share of a task's checklist that is ticked; null when it has no checklist of items with a `done` flag. */
function checklistProgress(task: Task): number | null {
  const items = (task.checklist ?? []).filter((i): i is { done?: unknown } => typeof i === 'object' && i !== null)
  if (items.length === 0) return null

  return Math.round((100 * items.filter((i) => i.done === true).length) / items.length)
}

/** Where a task came from, as one square mark: an alert (its severity), the delivery, or a person. */
function OriginMark({ task, ar }: { task: Task; ar: boolean }) {
  const src = task.source
  const kind = src?.kind ?? 'manual'
  const severity = src && 'severity' in src ? src.severity : null
  const tone = kind === 'alert' ? (severity === 'critical' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning') : kind === 'delivery' ? 'bg-info/10 text-info' : 'bg-surface-secondary text-text-secondary'
  const Icon = kind === 'alert' ? BellRing : kind === 'delivery' ? Truck : PenLine

  return (
    <span className={`row-span-1 inline-flex size-9 items-center justify-center rounded-lg ${tone}`} title={SOURCE_LABEL[kind]?.[ar ? 'ar' : 'en'] ?? kind} data-testid={`task-origin-mark-${task.id}`}>
      <Icon size={16} aria-hidden />
    </span>
  )
}

/** Task detail — the full record plus its real status action, in a slide-over. */
function TaskDrawer({ task, c, ar, canUpdate, canTransfer, onClose, onStatus, onAssign, onClientVisible, onRequired }: {
  task: Task
  c: Copy
  ar: boolean
  canUpdate: boolean
  canTransfer: boolean
  onClose: () => void
  onStatus: (s: string) => void
  onAssign: (u: { id: number; name: string }) => void
  onClientVisible: (shown: boolean) => void
  onRequired: (v: string | null) => void
}) {
  const [required, setRequired] = useState(task.required_outcome ?? '')
  const changed = required.trim() !== (task.required_outcome ?? '')
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <div className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto bg-surface p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-extrabold text-text-primary">{task.title}</h2>
          <button onClick={onClose} aria-label={c.close} className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-hover"><X size={18} /></button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={task.status} ar={ar} />
          <span className={`text-[11px] font-bold ${PRIORITY_META[task.priority]?.tone ?? 'text-text-secondary'}`}>● {priorityLabel(task.priority, ar)}</span>
          {task.is_overdue && (
            <span className="inline-flex items-center gap-1 rounded-md bg-danger/10 px-1.5 py-0.5 text-[11px] font-semibold text-danger">
              <AlertTriangle size={12} /> {c.overdue}
            </span>
          )}
        </div>

        {/* OPS-V2-TASKS-001 — «المطلوب»: what the task must deliver, in a few words, edited where it is read. */}
        {canUpdate ? (
          <form className="flex flex-col gap-1 text-xs font-semibold text-text-secondary" data-testid="task-drawer-required"
            onSubmit={(e) => { e.preventDefault(); if (changed) onRequired(required.trim() || null) }}>
            <span className="flex items-center gap-1.5"><Target size={13} aria-hidden className="text-brand-600" />{c.required}</span>
            <span className="flex gap-1.5">
              <input value={required} maxLength={120} onChange={(e) => setRequired(e.target.value)} placeholder={c.required_ph} aria-label={c.required}
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-text-primary" dir="auto" />
              <button type="submit" disabled={!changed} className="shrink-0 rounded-lg bg-brand-600 px-3 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">{c.save}</button>
            </span>
          </form>
        ) : task.required_outcome ? (
          <p className="flex items-center gap-1.5 rounded-xl bg-surface-secondary px-3 py-2 text-sm font-bold text-text-primary"><Target size={14} aria-hidden className="text-brand-600" />{task.required_outcome}</p>
        ) : null}

        {task.description && <p className="whitespace-pre-wrap rounded-xl bg-surface-hover px-3 py-2 text-sm text-text-secondary">{task.description}</p>}

        <dl className="flex flex-col gap-2 rounded-2xl border border-border p-4 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-text-secondary">{c.due}</dt>
            <dd className={`tnum font-semibold ${task.is_overdue ? 'text-danger' : 'text-text-primary'}`}><Num>{task.due_date ? fmtDate(task.due_date) : '—'}</Num></dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-text-secondary">{c.status}</dt>
            <dd className="font-semibold text-text-primary">{statusLabel(task.status, ar)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-text-secondary">{c.priority}</dt>
            <dd className="font-semibold text-text-primary">{priorityLabel(task.priority, ar)}</dd>
          </div>
        </dl>

        {canUpdate && task.project_id && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border px-4 py-3 text-sm">
            <span className="text-text-secondary">{ar ? 'يظهر للعميل' : 'Visible to the client'}</span>
            <Switch checked={task.client_visible === true} onCheckedChange={onClientVisible}
              ariaLabel={ar ? 'يظهر للعميل' : 'Visible to the client'} testId="task-client-visible" />
          </div>
        )}

        {canUpdate && (
          <div className="text-xs" data-testid="task-drawer-steps">
            <TaskSteps task={task} c={c} canTransfer={canTransfer} onStatus={onStatus} onAssign={onAssign} />
          </div>
        )}
      </div>
    </div>
  )
}

function CreateTaskDrawer({ c, ar, onClose, onCreated }: { c: Copy; ar: boolean; onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState<NewTask>({ title: '', priority: 'normal', status: 'todo' })
  const createM = useMutation({
    mutationFn: () => createTask({ ...form, title: form.title.trim(), description: (form.description ?? '').trim() || null, required_outcome: (form.required_outcome ?? '').trim() || null }),
    onSuccess: onCreated,
  })
  const set = (patch: Partial<NewTask>) => setForm((f) => ({ ...f, ...patch }))

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (form.title.trim()) createM.mutate() }}
        className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto bg-surface p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-text-primary"><ListChecks size={18} /> {c.new_task}</h2>
          <button type="button" onClick={onClose} aria-label={c.close} className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-hover"><X size={18} /></button>
        </div>

        <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
          {c.title_l}
          <input required maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} data-autofocus
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-text-primary" />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
          {c.required}
          <input maxLength={120} value={form.required_outcome ?? ''} onChange={(e) => set({ required_outcome: e.target.value })} placeholder={c.required_ph}
            data-testid="task-new-required" dir="auto" className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-text-primary" />
        </label>

        <ChoiceRow label={c.priority} testid="task-new-priority" value={form.priority ?? 'normal'}
          options={TASK_PRIORITIES.map((p) => ({ value: p, label: priorityLabel(p, ar) }))} onChange={(v) => set({ priority: v })} />
        <ChoiceRow label={c.status} testid="task-new-status" value={form.status ?? 'todo'}
          options={['todo', 'in_progress', 'review'].map((v) => ({ value: v, label: statusLabel(v, ar) }))} onChange={(v) => set({ status: v })} />

        <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
          {`${c.due} (${c.optional})`}
          <DateField value={form.due_date ?? ''} onChange={(v) => set({ due_date: v || null })} />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
          {`${c.desc_l} (${c.optional})`}
          <textarea rows={3} maxLength={4000} value={form.description ?? ''} onChange={(e) => set({ description: e.target.value })}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-text-primary" />
        </label>

        <button type="submit" disabled={createM.isPending || !form.title.trim()}
          className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">
          {createM.isPending ? c.creating : c.create}
        </button>
      </form>
    </div>
  )
}

/** A short closed set as buttons to press (TASKS-CLICK-STEPS-001): what a select used to hide is on screen. */
function ChoiceRow({ label, value, options, onChange, testid }: {
  label: string
  value: string
  options: Array<{ value: string; label: string }>
  onChange: (v: string) => void
  testid: string
}) {
  return (
    <div className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
      {label}
      <div role="group" aria-label={label} data-testid={testid} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} data-testid={`${testid}-${o.value}`}
            className={`h-9 rounded-lg border text-sm font-semibold ${value === o.value ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-secondary hover:bg-surface-hover'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}
