import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plug, X, Clock3, Layers3, ShieldCheck } from 'lucide-react'
import {
  getAccountLogs, listAccounts, revokeConnection,
  type HubConnection,
} from './api'
import { SelectedAccounts } from './SelectedAccounts'
import { ACCOUNT_SET_COPY, CONNECTION_COPY, SYNC_COPY, needsReauthorising } from './connectionCopy'
import { syncStatusMeaning } from '@/lib/syncStatus'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/States'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { accounts as countedAccounts } from '@/lib/counted'
import { fmtDateTime } from '@/lib/datetime'
import { useUi } from '@/stores/ui'

export type DrawerTab = 'overview' | 'accounts' | 'history' | 'settings'

/**
 * INTEGRATION-DATASOURCE-WIZARD-001 §17 — the connection, in a drawer beside the hub.
 *
 * ## Why a drawer and not a page
 *
 * Everything in here is ABOUT the row that opened it, and a reader comparing two authorisations
 * loses the comparison the moment the list is replaced. A page also has to be navigated back out of,
 * which is how «check whether Meta is still connected» became four screens. The drawer keeps the hub
 * behind it, closes on Escape, and leaves the URL alone.
 *
 * ## The four sections are four questions
 *
 * Overview — «is this working, and who does it feed». Accounts — «which of the seventeen is ours»,
 * asked of the inventory that already paginates and computes per-account health, so there is no
 * second account list to disagree with the first. Sync history — «what has it actually been doing»,
 * from the real run log with the cause of each run named. Settings — the acts that change the
 * authorisation itself, kept away from the ones that change a selection, because «stop syncing this
 * account for this client» and «end this authorisation for every client» are not neighbours.
 */
export function ConnectionDrawer({ connection, projectId = null, tab, onTab, onClose, onManageAccounts, onReauthorise, inline = false }: {
  /** A desktop inspector beside the scoped list; the original modal stays on narrow screens. */
  inline?: boolean
  connection: HubConnection
  /** INTEG-PROJECT-SPACE-001 — the project whose space this is: the drawer lists and reads only its accounts. */
  projectId?: string | null
  tab: DrawerTab
  onTab: (tab: DrawerTab) => void
  onClose: () => void
  /** Opens the wizard in manage mode — the only place accounts are searched, paged and chosen. */
  onManageAccounts: (connection: HubConnection, projectId?: string | null) => void
  /** Hands the renewal to `ConnectionFlow`, which starts OAuth with this connection's workspace and project. */
  onReauthorise: (connection: HubConnection) => void
}) {
  const ar = useUi((s) => s.locale) === 'ar'
  const queryClient = useQueryClient()
  const auth = CONNECTION_COPY[connection.connection_state]
  const data = SYNC_COPY[connection.sync_state]

  // Escape closes it. A panel that can only be dismissed with the mouse is a trap for anybody
  // driving this from the keyboard, and this one opens on top of the list they were reading.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['connection-hub'] })
    void queryClient.invalidateQueries({ queryKey: ['integration-accounts'] })
  }

  const revoke = useMutation({ mutationFn: () => revokeConnection(connection.id), onSettled: () => { invalidate(); onClose() } })

  return (
    <div className={inline ? 'flex min-h-0 min-w-0 w-full flex-col rounded-2xl border border-border bg-surface' : 'fixed inset-0 z-50 flex'} role={inline ? 'region' : 'dialog'} aria-modal={inline ? undefined : true} aria-label={ar ? connection.label_ar : connection.label} data-testid="connection-drawer" data-inline={inline ? 'true' : 'false'}>
      {/* The hub stays visible behind it — this is a detail of the list, not a departure from it. */}
      {!inline && <button
        type="button"
        aria-label={ar ? 'إغلاق' : 'Close'}
        onClick={onClose}
        className="flex-1 bg-black/30 backdrop-blur-[1px]"
        data-testid="drawer-scrim"
      />}

      <aside className={`flex h-full min-h-0 min-w-0 w-full max-w-[28rem] flex-col overflow-y-auto rounded-2xl bg-surface ${inline ? '' : 'border-s border-border'}`}>
        <header className="flex flex-col gap-2 border-b border-border p-3">
          <div className="flex items-start gap-3">
            <ProviderMark provider={connection.provider} size={32} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-bold text-text-primary" title={ar ? connection.label_ar : connection.label}>
                {ar ? connection.label_ar : connection.label}
              </h2>
              {/*
                INTEG-UNIFIED-002 — the same identity the hub row states: the PLATFORM account the grant
                was made with. The workspace user is named by name; a CampaignsHub email is never shown
                as, or beside, the identity of a source.
              */}
              <p className="truncate text-xs text-text-secondary" data-testid="drawer-platform-account">
                {(connection.provider_account?.email ?? connection.provider_account?.label ?? null) === null
                  ? (ar ? 'لم يُسجَّل حساب المنصة' : 'Platform account not recorded')
                  : `${ar ? 'حساب المنصة' : 'Platform account'}: ${connection.provider_account?.email ?? connection.provider_account?.label}`}
              </p>
              <p className="truncate text-[11px] text-text-muted" data-testid="drawer-added-by">
                {connection.authorised_by === null
                  ? (ar ? 'لم يُسجَّل من أضافه' : 'Added by: not recorded')
                  : `${ar ? 'أضافه' : 'Added by'}: ${connection.authorised_by.name}`}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={ar ? 'إغلاق' : 'Close'}
              className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-secondary hover:text-text-primary"
              data-testid="drawer-close"
            >
              <X size={18} />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={auth.tone} data-testid="drawer-auth">{ar ? auth.ar : auth.en}</Badge>
            <Badge tone={data.tone} data-testid="drawer-sync">{ar ? data.ar : data.en}</Badge>
          </div>

          <nav className="flex flex-wrap gap-1" aria-label={ar ? 'أقسام المصدر' : 'Source sections'}>
            {(['overview', 'accounts', 'history', 'settings'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => onTab(key)}
                aria-current={tab === key ? 'page' : undefined}
                data-testid={`drawer-tab-${key}`}
                className={`whitespace-nowrap rounded-full border border-border px-2 py-1 text-[11px] font-semibold transition-colors ${
                  tab === key
                    ? 'border-brand-600 bg-brand-primary-soft text-brand-600'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {ar ? TABS[key].ar : TABS[key].en}
              </button>
            ))}
          </nav>
        </header>

        <div className="min-w-0 flex-1 p-3">
          {tab === 'overview' && <>
            <Overview connection={connection} ar={ar} />
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-3">
              <Button size="sm" variant="secondary" onClick={() => onManageAccounts(connection, projectId)}>{ar ? 'إدارة الحسابات' : 'Manage accounts'}</Button>
              {connection.status_profile?.auth !== 'api_key' && <Button size="sm" variant="secondary" onClick={() => onReauthorise(connection)}>{ar ? 'إعادة المصادقة' : 'Re-authorise'}</Button>}
            </div>
          </>}

          {tab === 'accounts' && (
            <Accounts
              connection={connection}
              projectId={projectId}
              ar={ar}
              onManageAccounts={(projectId) => onManageAccounts(connection, projectId)}
            />
          )}

          {tab === 'history' && <History connection={connection} projectId={projectId} ar={ar} />}

          {tab === 'settings' && (
            <Settings
              ar={ar}
              connection={connection}
              busy={{ revoke: revoke.isPending }}
              onRevoke={() => revoke.mutate()}
              onReauthorise={() => onReauthorise(connection)}
            />
          )}
        </div>
      </aside>
    </div>
  )
}

function Overview({ connection, ar }: { connection: HubConnection; ar: boolean }) {
  return (
    <dl className="grid grid-cols-1 gap-2 text-sm" data-testid="drawer-overview">
      <Fact icon={<Layers3 size={14} aria-hidden />} label={ar ? ACCOUNT_SET_COPY.selected.ar : ACCOUNT_SET_COPY.selected.en}>
        {/* Linked accounts only: the unchosen part of what a sign-in can see is not counted (INTEG-PROJECT-LINK-001). */}
        <Num>{connection.selected_accounts}</Num>
      </Fact>

      <Fact label={ar ? 'يغذّي العملاء' : 'Feeds'}>
        {/*
          Named, not counted. «Who breaks if this authorisation lapses» is the question somebody asks
          before they reconnect something at four in the afternoon, and a number cannot answer it.
        */}
        {connection.projects.length === 0
          ? (ar ? 'لا عميل بعد' : 'No client yet')
          : connection.projects.map((p) => p.name).join(' · ')}
      </Fact>

      <Fact icon={<Clock3 size={14} aria-hidden />} label={ar ? 'آخر مزامنة ناجحة' : 'Last successful sync'}>
        {connection.last_success_at === null
          ? (ar ? 'لم تتم بعد' : 'Not yet')
          : fmtDateTime(connection.last_success_at)}
      </Fact>

      <Fact icon={<Clock3 size={14} aria-hidden />} label={ar ? 'المزامنة القادمة' : 'Next sync'}>
        {connection.next_sync_at === null
          ? (ar ? 'متوقفة حتى تُعالج الحالة' : 'Paused until this is resolved')
          : fmtDateTime(connection.next_sync_at)}
      </Fact>

      <Fact icon={<ShieldCheck size={14} aria-hidden />} label={ar ? 'تاريخ الربط' : 'Authorised'}>
        {connection.authorised_at === null ? '—' : fmtDateTime(connection.authorised_at)}
      </Fact>

      {connection.discovery_blocked_reason !== null && (
        <p className="rounded-lg bg-warning-soft p-3 text-xs text-warning" data-testid="drawer-discovery-blocked">
          {ar
            ? 'تعذّر تحديث قائمة الحسابات من المزود في آخر محاولة. الحسابات المعروضة هي آخر قائمة نجحت.'
            : 'The last attempt to re-read this catalogue was refused. What you see is the last list that succeeded.'}
        </p>
      )}
    </dl>
  )
}

function Accounts({ connection, projectId, ar, onManageAccounts }: {
  connection: HubConnection
  projectId: string | null
  ar: boolean
  onManageAccounts: (projectId?: string | null) => void
}) {
  /*
   * The SELECTED accounts of this connection, and no way to widen the list.
   *
   * Seventeen rows under a heading about one client is how the old page taught people that
   * everything discovered was being read. Finding, searching and choosing among the rest happens in
   * the wizard — «تعديل الاختيار» — which searches and pages on the server; this list is its result.
   */
  return (
    <div className="flex flex-col gap-3" data-testid="drawer-accounts">
      <SelectedAccounts
        connection={connection.id}
        {...(projectId === null ? {} : { project: projectId })}
        onManage={(account) => onManageAccounts(account.assigned_project_id)}
      />

      <Button variant="secondary" onClick={() => onManageAccounts()} data-testid="drawer-edit-selection">
        <Pencil size={14} /> {ar ? 'تعديل الاختيار' : 'Edit the selection'}
      </Button>
    </div>
  )
}

function History({ connection, projectId, ar }: { connection: HubConnection; projectId: string | null; ar: boolean }) {
  /*
   * The runs of the accounts this connection actually feeds — read one account at a time, because
   * the run log is per account and a connection-wide log would be a new endpoint answering a
   * question the inventory's own log already answers correctly.
   */
  const accounts = useQuery({
    queryKey: ['integration-accounts', { project: projectId, connection: connection.id, link: 'linked' }],
    queryFn: () => listAccounts({ connection: connection.id, ...(projectId === null ? {} : { project: projectId }), link: 'linked', per_page: 10 }),
  })

  const first = accounts.data?.accounts[0] ?? null

  const logs = useQuery({
    queryKey: ['account-logs', first?.id],
    queryFn: () => getAccountLogs(first!.id),
    enabled: first !== null,
  })

  if (accounts.isLoading) return <Skeleton className="h-24 w-full" />

  if (first === null) {
    return (
      <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-text-secondary" data-testid="drawer-history-empty">
        {ar
          ? 'لا يوجد سجل بعد — لم يُختر أي حساب من هذا المصدر.'
          : 'No history yet — no account from this source has been chosen.'}
      </p>
    )
  }

  const runs = logs.data?.runs ?? []

  return (
    <div className="flex flex-col gap-2" data-testid="drawer-history">
      <p className="text-[11px] text-text-secondary">
        {ar ? `سجل ${first.name}` : `Runs for ${first.name}`}
      </p>

      {logs.isLoading ? (
        <Skeleton className="h-20 w-full" />
      ) : runs.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-text-secondary">
          {ar ? 'لم تُسجَّل أي عملية بعد.' : 'No run has been recorded yet.'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {runs.slice(0, 10).map((run) => {
            const meaning = syncStatusMeaning(run.status)
            return (
              <li key={run.id} className="rounded-lg border border-border p-2.5 text-[11px]" data-testid="drawer-run-row">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={meaning.tone}>{ar ? meaning.ar : meaning.en}</Badge>
                  {/* What ASKED for it — the difference between «this never worked» and «this stopped». */}
                  <span className="rounded bg-surface-hover px-1.5 py-0.5 text-text-secondary">
                    {ar ? RUN_SOURCE[run.source ?? 'scheduled'].ar : RUN_SOURCE[run.source ?? 'scheduled'].en}
                  </span>
                  <span className="text-text-secondary">
                    {run.started_at === null ? '—' : fmtDateTime(run.started_at)}
                  </span>
                </div>
                {run.error !== null && (
                  <p className="mt-1 break-all rounded bg-surface-hover px-2 py-1 font-mono text-2xs text-text-secondary" dir="ltr">
                    {run.error}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function Settings({ ar, connection, busy, onRevoke, onReauthorise }: {
  ar: boolean
  connection: HubConnection
  busy: { revoke: boolean }
  onRevoke: () => void
  onReauthorise: () => void
}) {
  const [armed, setArmed] = useState(false)
  const reauth = needsReauthorising(connection.connection_state)

  return (
    <div className="flex flex-col gap-4" data-testid="drawer-settings">
      {reauth && (
        <p className="rounded-lg bg-danger-soft p-3 text-xs text-danger" data-testid="drawer-reauth-note">
          {ar
            ? 'المصادقة لم تعد كافية. لن تنجح أي مزامنة قبل إعادة المصادقة.'
            : 'This authorisation is no longer sufficient. No sync can succeed until it is renewed.'}
        </p>
      )}

      <div className="flex flex-col gap-2">
        {/*
          INTEGRATIONS-CENTRE-001 §4 — one control per action. «Sync now» lives on each SELECTED
          account (`SelectedAccounts`), where the server can say which binding it is for and refuse a
          second press inside two minutes. The connection-wide button that sat here called the legacy
          `/integrations/{key}/sync` — a second way to start the same work, answering to a different
          gate — so it is gone rather than hidden.
        */}
        <Button
          variant={reauth ? 'secondary' : 'ghost'}
          onClick={onReauthorise}
          data-testid="drawer-reauthorise"
        >
          <Plug size={14} /> {ar ? 'إعادة المصادقة' : 'Reconnect'}
        </Button>
        <p className="-mt-1 ps-1 text-[11px] text-text-muted">
          {ar
            ? 'تُجدّد المصادقة فقط. لا تتغيّر الحسابات المختارة ولا ارتباطها بالعملاء.'
            : 'Renews the authorisation only. Your selected accounts and their clients are untouched.'}
        </p>
      </div>

      <div className="border-t border-border pt-4">
        {/*
          Two presses, and the second is labelled with the consequence. «هل أنت متأكد؟» teaches
          nothing; the count of accounts that stop syncing is the fact somebody needs before they
          answer. It disarms on blur so a stray click cannot leave this panel loaded.
        */}
        <Button
          variant="ghost"
          loading={busy.revoke}
          onBlur={() => setArmed(false)}
          onClick={() => (armed ? onRevoke() : setArmed(true))}
          data-testid="drawer-disconnect"
          className="text-danger"
        >
          {armed
            ? (ar
                ? `تأكيد — سيتوقف ${countedAccounts(connection.selected_accounts, 'ar')} عن المزامنة`
                : `Confirm — ${countedAccounts(connection.selected_accounts, 'en')} stop syncing`)
            : (ar ? 'قطع الاتصال' : 'Disconnect')}
        </Button>
        <p className="mt-1 ps-1 text-[11px] text-text-muted">
          {ar
            ? 'ينهي المصادقة لكل العملاء الذين يعتمدون عليها. لإيقاف حساب واحد عن عميل، افصله من تبويب «الحسابات المختارة».'
            : 'Ends the authorisation for every client that depends on it. To stop one account for one client, remove it from the Selected accounts tab.'}
        </p>
      </div>
    </div>
  )
}

function Fact({ label, children, icon }: { label: string; children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2 rounded-xl border border-border bg-surface-secondary/40 px-3 py-2">
      <dt className="flex min-w-0 items-center gap-1.5 text-xs text-text-secondary">{icon}{label}</dt>
      <dd className="min-w-0 break-words text-sm font-semibold text-text-primary">{children}</dd>
    </div>
  )
}

const TABS = {
  overview: { ar: 'نظرة عامة', en: 'Overview' },
  accounts: ACCOUNT_SET_COPY.selected,
  history: { ar: 'سجل المزامنة', en: 'Sync history' },
  settings: { ar: 'الإعدادات', en: 'Settings' },
} as const

const RUN_SOURCE = {
  first_sync: { ar: 'أول مزامنة', en: 'First sync' },
  reconnect: { ar: 'بعد إعادة المصادقة', en: 'After reconnecting' },
  scheduled: { ar: 'مجدولة', en: 'Scheduled' },
  manual: { ar: 'يدوية', en: 'Manual' },
  backfill: { ar: 'سحب تاريخي', en: 'Backfill' },
} as const
