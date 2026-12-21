import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Plus, RefreshCw, X, Search, Megaphone, ShoppingBag, Globe } from 'lucide-react'
import { getData, postData } from '@/lib/api/client'
import { fetchConnectionHub, type ConnectableProvider } from '@/features/integrations/api'
import { accountHealthBadgeTone, accountHealthLabel } from '@/features/integrations/accountHealth'
import { IntegrationNetwork, IntegrationWorkspace } from '@/features/integrations/IntegrationNetwork'
import { ProviderErrorNote } from '@/features/integrations/ProviderErrorNote'
import { ProviderMark } from '@/components/ProviderMark'
import { Badge } from '@/components/ui/Badge'
import { useColumns } from '@/components/fit/useColumns'
import { BodyPortal } from '@/components/ui/BodyPortal'
import { Button } from '@/components/ui/Button'
import { CopyId } from '@/components/ui/CopyId'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { Skeleton } from '@/components/ui/States'
import { canonicalPlatform, platformLabel } from '@/lib/platforms'
import { fmtDateTime } from '@/lib/datetime'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import type { PlatformRow, PlatformsPayload } from './PlatformIntegrationsPanel'
import { buildIssues, relativeTime, sourceKind, syncableIssues, type Issue, type SourceAccount } from './integrationsControl'

/**
 * INTEG-CONTROL-001 — one place to see and steer every source feeding a project: ad accounts, stores
 * (Salla, Zid) and the website (GA4) alike.
 *
 * It composes what the server already answers (`/projects/{id}/integrations/platforms`: the per-platform
 * rows with their connections and last run, and the flat list of every linked source) — no second
 * service. What it adds is the order a person acts in: what needs them first, then the sources
 * themselves in small cards, then the platforms not linked yet as logos that start the link flow
 * directly.
 *
 * Wording: «تمت جدولة المزامنة» is said only for what is true when the answer comes back — the run was
 * queued. Whether the data arrived is the next health reading, never this sentence.
 */

export const platformsKey = (projectId: string) => ['project', projectId, 'platforms'] as const

export function usePlatformsPayload(projectId: string) {
  return useQuery({
    queryKey: platformsKey(projectId),
    queryFn: () => getData<PlatformsPayload & { accounts?: SourceAccount[] }>(`/projects/${projectId}/integrations/platforms`),
    enabled: Boolean(projectId),
  })
}

type Payload = PlatformsPayload & { accounts?: SourceAccount[] }

/** The platforms whose authorisation is not in a connected state — the real cause under several accounts at once. */
export function brokenConnections(platforms: PlatformRow[]): Set<string> {
  const out = new Set<string>()
  for (const p of platforms) if (p.accounts.length > 0 && p.connections.some((c) => c.status !== 'connected')) out.add(canonicalPlatform(p.key))

  return out
}

export function IntegrationsControlCenter({
  projectId, projectName, mayLink, onLink, extra, summary,
}: {
  projectId: string
  projectName?: string | null
  summary?: ReactNode
  mayLink: boolean
  /** Starts the one link journey; with a provider it skips the platform step. */
  onLink: (provider: ConnectableProvider | null) => void
  /** INTEG-ONE-LIST-001 — the page's own controls for a linked account, drawn on that account's card: each account once. */
  extra?: (account: SourceAccount) => ReactNode
}) {
  const qc = useQueryClient()
  const ar = useUi((s) => s.locale) === 'ar'
  const canSync = useAuth((s) => s.hasPermission('integrations.connect'))
  const q = usePlatformsPayload(projectId)
  const hub = useQuery({
    queryKey: ['connection-hub', projectId, 'live'],
    queryFn: () => fetchConnectionHub(projectId),
    enabled: mayLink && Boolean(projectId),
    retry: false,
  })
  const [open, setOpen] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const wide = useColumns([[1150, 2]]) === 2 && typeof window.matchMedia === 'function'
  const choose = (id: string) => { setDismissed(false); setOpen(id) }
  const closeDrawer = () => { setOpen(null); setDismissed(true) }
  const [kind, setKind] = useState<'all' | 'ads' | 'store' | 'site'>('all')
  const [search, setSearch] = useState('')
  const [now, setNow] = useState(() => new Date())
  // Relative times drift; a minute is the finest grain they show.
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000)

    return () => window.clearInterval(id)
  }, [])

  const sync = useMutation({
    meta: { feedback: 'none' },
    mutationFn: (accountId: string) => postData<{ queued: boolean; will_fetch: boolean }>(`/projects/${projectId}/sync-runs`, { external_account_id: accountId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: platformsKey(projectId) })
      void qc.invalidateQueries({ queryKey: ['project', projectId, 'sync-runs'] })
    },
  })

  /** INTEG-SYNC-ALL-001 — every account that only needs a sync, one after another through the same call as the single button. */
  const [bulk, setBulk] = useState<{ finished: number; total: number } | null>(null)
  const runAll = async (ids: string[]) => {
    setBulk({ finished: 0, total: ids.length })
    let finished = 0
    for (const id of ids) {
      try { await postData(`/projects/${projectId}/sync-runs`, { external_account_id: id }) } catch { /* one refusal never stops the rest; the next health reading tells */ }
      finished += 1
      setBulk({ finished, total: ids.length })
    }
    void qc.invalidateQueries({ queryKey: platformsKey(projectId) })
    void qc.invalidateQueries({ queryKey: ['project', projectId, 'sync-runs'] })
    window.setTimeout(() => setBulk(null), 2500)
  }

  const data: Payload | undefined = q.data
  const accounts = useMemo<SourceAccount[]>(() => data?.accounts ?? [], [data])
  const platforms = useMemo(() => data?.platforms ?? [], [data])
  const broken = useMemo(() => brokenConnections(platforms), [platforms])
  const issues = useMemo(() => buildIssues(accounts, broken), [accounts, broken])
  const issueOf = useMemo(() => new Map(issues.map((i) => [i.accountId, i])), [issues])
  const linkedKeys = useMemo(() => new Set(accounts.map((a) => canonicalPlatform(a.provider))), [accounts])
  const unlinked = useMemo(
    () => (hub.data?.connectable ?? []).filter((p) => !linkedKeys.has(canonicalPlatform(p.key))),
    [hub.data, linkedKeys],
  )
  const providerFor = (key: string): ConnectableProvider | null =>
    (hub.data?.connectable ?? []).find((p) => canonicalPlatform(p.key) === canonicalPlatform(key)) ?? null

  // Keep one host and one owner of the summary throughout the query lifecycle.
  // Its parent separately gives the control and the sync history distinct, project-scoped keys.
  const ready = !q.isLoading && !q.isError && Boolean(data)

  const shown = accounts.filter((a) => (kind === 'all' || sourceKind(a) === kind) && [a.name, a.external_id, platformLabel(a.provider, ar)].some((value) => value?.toLowerCase().includes(search.trim().toLowerCase())))
  const selected = accounts.find((a) => a.id === open) ?? (wide && !dismissed ? shown[0] ?? null : null)
  const relink = (provider: string) => onLink(providerFor(provider))

  const inspector = selected && (
        <SourceDrawer
          inline={wide}
          account={selected} issue={issueOf.get(selected.id)} platform={platforms.find((p) => canonicalPlatform(p.key) === canonicalPlatform(selected.provider)) ?? null}
          ar={ar} now={now} canSync={canSync} mayLink={mayLink} syncing={sync.isPending && sync.variables === selected.id}
          onSync={() => sync.mutate(selected.id)} onRelink={() => { closeDrawer(); relink(selected.provider) }} onClose={closeDrawer}
        />
  )


  return (
    <div className="min-w-0 space-y-2" data-testid="project-integrations-host">
      {q.isLoading ? <div key="loading" data-testid="project-integrations-loading"><Skeleton className="h-20 w-full" /></div> : !ready ? (
        <QueryFailure key="failure" error={q.error} ar={ar} testId="project-platforms-failure" onRetry={() => void q.refetch()}
          fallbackTitle={ar ? 'تعذّر تحميل المصادر.' : 'The sources could not be loaded.'} />
      ) : (
      <div key="loaded" className="min-w-0 space-y-2" data-testid="integrations-control">
      <IntegrationWorkspace inspector={wide ? inspector : null}>
      <IntegrationNetwork sources={accounts.map((a) => ({ id: a.id, provider: a.provider, name: a.name, needsAction: issueOf.has(a.id) }))} scope={projectName ?? (ar ? 'المشروع المحدد' : 'Selected project')} label={ar ? 'حسابات المشروع' : 'Project accounts'} ar={ar} onOpen={choose} summary={summary} selectedId={selected?.id ?? null} />
      {/* What needs a person, most costly first — ordered by what is lost, never by how many alerts name it. */}
      {issues.length > 0 && (
        <section aria-label={ar ? 'يحتاج تدخلك' : 'Needs you'} data-testid="integrations-issues" className="space-y-1.5 rounded-2xl border border-danger/30 bg-[var(--danger-background)] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-base font-bold text-text-primary">
              <AlertTriangle size={14} className="text-danger" /> {ar ? 'يحتاج تدخلك' : 'Needs you'}
            </h2>
            {canSync && syncableIssues(issues).length > 1 && (
              <Button size="sm" variant="secondary" className="ms-auto" data-testid="integrations-sync-all" disabled={bulk !== null && bulk.finished < bulk.total}
                onClick={() => void runAll(syncableIssues(issues).map((i) => i.accountId))}>
                <RefreshCw size={12} /> {bulk ? (ar ? `${bulk.finished} / ${bulk.total}` : `${bulk.finished} / ${bulk.total}`) : (ar ? `مزامنة الكل (${syncableIssues(issues).length})` : `Sync all (${syncableIssues(issues).length})`)}
              </Button>
            )}
          </div>
          <ul className="space-y-1">
            {issues.map((i) => (
              <IssueRow key={i.accountId} issue={i} ar={ar} canSync={canSync} mayLink={mayLink} syncing={sync.isPending && sync.variables === i.accountId}
                onSync={() => sync.mutate(i.accountId)} onRelink={() => relink(i.provider)} onOpen={() => choose(i.accountId)} />
            ))}
          </ul>
        </section>
      )}

      {accounts.length > 0 ? (
        <section className="min-w-0 rounded-2xl border border-border bg-surface-secondary/40 p-3">
          <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-text-primary">{ar ? 'المصادر المرتبطة' : 'Linked sources'}</h2>
            <label className="flex min-w-0 items-center gap-1.5 rounded-lg border border-border bg-surface px-2 text-text-muted">
              <Search size={14} aria-hidden />
              <input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setOpen(null) }} aria-label={ar ? 'بحث المصادر' : 'Search sources'} placeholder={ar ? 'بحث' : 'Search'} className="min-w-0 max-w-full bg-transparent py-1.5 text-sm text-text-primary outline-none" data-testid="project-source-search" />
            </label>
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label={ar ? 'نوع المصدر' : 'Source type'}>
            {([['all', null, ar ? 'الكل' : 'All'], ['ads', Megaphone, ar ? 'الإعلانات' : 'Ads'], ['store', ShoppingBag, ar ? 'المتاجر' : 'Stores'], ['site', Globe, ar ? 'القياس' : 'Measurement']] as const).map(([key, Icon, title]) => (
              <button key={key} type="button" aria-pressed={kind === key} onClick={() => { setKind(key); setOpen(null); setDismissed(false) }} data-testid={`project-source-filter-${key}`} className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-semibold ${kind === key ? 'border-brand-600 bg-brand-primary-soft text-brand-600' : 'border-border bg-surface text-text-secondary hover:bg-surface-hover'}`}>
                {Icon && <Icon size={16} aria-hidden />}{title}<span className="tnum">{key === 'all' ? accounts.length : accounts.filter((a) => sourceKind(a) === key).length}</span>
              </button>
            ))}
          </div>
          <ul className="grid min-w-0 gap-1.5" data-testid="integrations-sources">
          {shown.map((a) => (
            <SourceCard key={a.id} extra={extra?.(a)} selected={selected?.id === a.id} account={a} issue={issueOf.get(a.id)} ar={ar} now={now} canSync={canSync}
              syncing={sync.isPending && sync.variables === a.id}
              onSync={() => sync.mutate(a.id)} onOpen={() => choose(a.id)} />
          ))}
        </ul>
        {shown.length === 0 && <p className="p-3 text-center text-xs text-text-muted" role="status">{ar ? 'لا نتائج' : 'No results'}</p>}
        </section>
      ) : (
        <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-sm text-text-muted" data-testid="integrations-empty">
          {ar ? 'لا مصادر مرتبطة بهذا المشروع بعد. اختر منصة من الأسفل.' : 'No source is linked to this project yet. Pick a platform below.'}
        </p>
      )}



      {sync.isSuccess && (
        <p className="text-xs text-text-secondary" role="status" data-testid="integrations-sync-note">
          {sync.data?.will_fetch
            ? (ar ? 'تمت جدولة المزامنة. تظهر نتيجتها في حالة المصدر عند اكتمالها.' : 'The sync was queued. Its result shows in the source state when it completes.')
            : (ar ? 'سُجّل الطلب لكن هذه المنصة غير مهيأة بعد، فلن يُجلب شيء.' : 'The request was recorded but this platform is not set up yet, so nothing is fetched.')}
        </p>
      )}
      {sync.isError && (
        <p className="text-xs text-danger" role="alert">{ar ? 'تعذّر طلب المزامنة.' : 'The sync could not be requested.'}</p>
      )}

      {/* Platforms nothing is linked from yet: small logos, one click starts the link with the platform chosen. */}
      {mayLink && unlinked.length > 0 && (
        <section aria-label={ar ? 'ربط منصة جديدة' : 'Link a platform'} data-testid="integrations-add" className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-text-muted">{ar ? 'ربط منصة' : 'Link a platform'}</span>
          {unlinked.map((p) => (
            <button key={p.key} type="button" onClick={() => onLink(p)} data-testid={`integrations-add-${p.key}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-sm font-semibold text-text-secondary transition hover:bg-surface-hover">
              <ProviderMark provider={p.key} size={16} bare />
              {ar ? p.label_ar : p.label}
              <Plus size={11} aria-hidden />
            </button>
          ))}
        </section>
      )}


      </IntegrationWorkspace>
      {!wide && inspector}
      </div>
      )}
    </div>
  )
}

function IssueRow({ issue, ar, canSync, mayLink, syncing, onSync, onRelink, onOpen }: {
  issue: Issue; ar: boolean; canSync: boolean; mayLink: boolean; syncing: boolean; onSync: () => void; onRelink: () => void; onOpen: () => void
}) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl bg-surface px-2.5 py-1.5 text-sm" data-testid="integrations-issue">
      <ProviderMark provider={issue.provider} size={18} bare />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-text-primary">{issue.name}</span>
        <span className="block text-xs text-text-secondary">{ar ? issue.ar : issue.en}</span>
      </span>
      {issue.action === 'relink' && mayLink && <Button size="sm" onClick={onRelink}>{ar ? 'إعادة الربط' : 'Relink'}</Button>}
      {issue.action === 'sync' && canSync && (
        <Button size="sm" variant="secondary" onClick={onSync} disabled={syncing}><RefreshCw size={12} /> {ar ? 'مزامنة الآن' : 'Sync now'}</Button>
      )}
      <Button size="sm" variant="ghost" onClick={onOpen}>{ar ? 'عرض التفاصيل' : 'Details'}</Button>
    </li>
  )
}

function SourceCard({ account: a, issue, ar, now, canSync, syncing, onSync, onOpen, extra, selected }: {
  selected?: boolean
  extra?: ReactNode
  account: SourceAccount; issue?: Issue; ar: boolean; now: Date; canSync: boolean; syncing: boolean; onSync: () => void; onOpen: () => void
}) {
  const ago = relativeTime(a.last_synced_at, now, ar)

  return (
    <li className={`min-w-0 rounded-xl border p-2 ${selected ? 'border-brand-600 bg-brand-primary-soft' : issue ? 'border-warning/40 bg-surface' : 'border-border bg-surface'}`} data-testid={`integrations-source-${a.id}`} data-kind={sourceKind(a)}>
      <div className="flex min-w-0 items-center gap-2">
      <button type="button" onClick={onOpen} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-2 text-start" aria-label={`${a.name} — ${ar ? 'التفاصيل' : 'details'}`}>
        <ProviderMark provider={a.provider} size={22} />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 truncate text-base font-bold text-text-primary" title={a.name}>{a.name}</span>
            {a.is_demo && <Badge tone="warning">{ar ? 'تجريبي' : 'Demo'}</Badge>}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 text-sm text-text-muted">
            <span className={issue ? 'font-semibold text-danger' : ''}>{accountHealthLabel(a.health, ar)}</span>
            <span className="tnum" title={a.last_synced_at ? fmtDateTime(a.last_synced_at) : undefined}>
              {ago ? (ar ? `آخر نجاح ${ago}` : `Last success ${ago}`) : (ar ? 'لم تنجح مزامنة بعد' : 'No successful sync yet')}
            </span>
          </span>
        </span>
      </button>
      {canSync && (
        <button type="button" onClick={onSync} disabled={syncing} aria-label={ar ? 'مزامنة الآن' : 'Sync now'} title={ar ? 'مزامنة الآن' : 'Sync now'}
          data-testid="platform-sync"
          className="rounded-lg border border-border p-1.5 text-text-secondary hover:bg-surface-hover disabled:opacity-50">
          <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
        </button>
      )}
      </div>
      {extra && <div className="mt-1 min-w-0 border-t border-border/60 pt-1">{extra}</div>}
    </li>
  )
}

/** A side drawer, no shadow (NO-SHADOW-001): depth is the border. Esc and the backdrop close it. */
function SourceDrawer({ account: a, issue, platform, ar, now, canSync, mayLink, syncing, onSync, onRelink, onClose, inline }: {
  inline: boolean
  account: SourceAccount; issue?: Issue; platform: PlatformRow | null; ar: boolean; now: Date; canSync: boolean; mayLink: boolean
  syncing: boolean; onSync: () => void; onRelink: () => void; onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)

    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const row = (label: string, value: string | null | undefined, title?: string) => (
    <div className="flex min-w-0 items-baseline justify-between gap-2 border-b border-border/60 py-1.5 text-sm">
      <dt className="text-text-muted">{label}</dt>
      <dd className="tnum min-w-0 break-words text-end font-semibold text-text-primary" title={title}>{value && value !== '' ? value : '—'}</dd>
    </div>
  )
  const rel = (iso: string | null | undefined) => {
    const r = relativeTime(iso, now, ar)

    return r === null ? null : `${r}`
  }
  const campaigns = platform ? (ar ? `${platform.linked_campaigns} مرتبطة من ${platform.discovered_campaigns} مكتشفة` : `${platform.linked_campaigns} linked of ${platform.discovered_campaigns} discovered`) : null
  const connectionErrors = (platform?.connections ?? []).filter((c) => c.last_error)

  const details = (
        <aside role={inline ? 'region' : 'dialog'} aria-modal={inline ? undefined : true} aria-label={a.name} data-testid="integrations-drawer" data-inline={inline ? 'true' : 'false'}
          className={`flex min-w-0 flex-col overflow-y-auto bg-surface p-2.5 ${inline ? 'w-full rounded-2xl border border-border' : 'ms-auto h-full w-full max-w-[400px] border-s border-border'}`}>
          <header className="mb-2 flex items-start justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <ProviderMark provider={a.provider} size={26} />
              <span className="min-w-0">
                <span className="block truncate text-lg font-bold text-text-primary">{a.name}</span>
                <span className="block text-sm text-text-secondary">{platformLabel(a.provider, ar)}</span>
              </span>
            </span>
            <button type="button" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'} className="rounded-lg p-1.5 text-text-muted hover:bg-surface-hover"><X size={16} /></button>
          </header>

          <Badge tone={accountHealthBadgeTone(a.health)}>
            {issue ? <AlertTriangle size={11} /> : <Check size={11} />} {accountHealthLabel(a.health, ar)}
          </Badge>
          {issue && <p className="mt-2 text-sm text-text-secondary">{ar ? issue.ar : issue.en}</p>}

          <dl className="mt-2">
            <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 text-sm">
              <dt className="text-text-muted">{ar ? 'المعرّف' : 'ID'}</dt>
              <dd><CopyId value={a.external_id} testId={`integrations-copy-id-${a.external_id}`} /></dd>
            </div>
            {row(ar ? 'تابع لـ' : 'Under', a.parent_name)}
            {row(ar ? 'العملة' : 'Currency', a.currency)}
            {row(ar ? 'آخر مزامنة ناجحة' : 'Last successful sync', rel(a.last_synced_at), a.last_synced_at ? fmtDateTime(a.last_synced_at) : undefined)}
            {row(ar ? 'آخر محاولة' : 'Last attempt', rel(a.last_sync_attempt_at), a.last_sync_attempt_at ? fmtDateTime(a.last_sync_attempt_at) : undefined)}
            {row(ar ? 'المزامنة القادمة' : 'Next sync', a.next_sync_at ? fmtDateTime(a.next_sync_at) : null)}
            {campaigns && row(ar ? 'الحملات' : 'Campaigns', campaigns)}
          </dl>

          {platform?.last_sync?.error && (
            <div className="mt-3 rounded-lg bg-danger/10 p-2">
              <ProviderErrorNote error={platform.last_sync.error} locale={ar ? 'ar' : 'en'} provider={platform.key} testId="integrations-drawer-sync-error" />
            </div>
          )}
          {connectionErrors.map((c) => (
            <div key={c.id} className="mt-2 rounded-lg bg-warning/10 p-2">
              <ProviderErrorNote error={c.last_error as string} locale={ar ? 'ar' : 'en'} provider={platform?.key ?? a.provider} testId={`integrations-drawer-conn-error-${c.id}`} />
            </div>
          ))}

          <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
            {canSync && <Button variant="secondary" size="sm" onClick={onSync} disabled={syncing}><RefreshCw size={12} /> {ar ? 'مزامنة الآن' : 'Sync now'}</Button>}
            {mayLink && issue?.action === 'relink' && <Button size="sm" onClick={onRelink}>{ar ? 'إعادة الربط' : 'Relink'}</Button>}
          </div>
        </aside>
  )

  return inline ? details : (
    <BodyPortal>
      <div className="fixed inset-0 z-[60] flex bg-black/40" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>{details}</div>
    </BodyPortal>
  )
}
