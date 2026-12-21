import { dataAge, syncFailureLabel } from './syncFailureLabel'
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, ArrowRight, ChevronDown, CircleDollarSign, Link2, Megaphone, MoreHorizontal, Plug, Plus, RefreshCcw, Search, Unplug } from 'lucide-react'
import { fetchConnectionHub, fetchConnectionHubWithRemoved, unlinkAccount, STATUS_DIMENSIONS, type HubConnection, type IntegrationStatuses, type StatusDimension } from './api'
import { CONNECTION_COPY, SYNC_COPY, needsReauthorising } from './connectionCopy'
import { StatusChips, statusTone } from './StatusChips'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { StatCard, StatGrid } from '@/components/ui/StatCard'
import { KpiMini, KpiStrip } from '@/components/fit/KpiMini'
import { Pager } from '@/components/fit/Pager'
import { IntegrationFigures } from './IntegrationNetwork'
import { useFitRows } from '@/components/fit/useFitRows'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { ProviderMark } from '@/components/ProviderMark'
import { CopyId } from '@/components/ui/CopyId'
import { lastNDays, useAccounts, useSummary, type AccountRow } from '@/features/analytics/api'
import { money, moneyFromTotals } from '@/features/analytics/format'
import { moneyState, rankableMoney, type MoneyTotals } from '@/lib/money/contract'
import { platformLabel } from '@/lib/platforms'
import { accounts as countedAccounts, campaigns as countedCampaigns, connectedAccounts } from '@/lib/counted'
import { fmtDateTime } from '@/lib/datetime'
import { useUi } from '@/stores/ui'
import { sortBySource } from '@/lib/sourceOrder'

/**
 * INTEGRATION-DATASOURCE-WIZARD-001 §17 — the Connection Hub.
 *
 * ## What this replaced, and why a row rather than a card
 *
 * The page was a grid of six provider cards with every discovered account listed underneath it. A
 * grid says «here are the platforms» — a catalogue — and the reader of this page is not shopping:
 * they already connected something and want to know whether it is still working, which account it
 * is reading, and who authorised it. That is a table's question, so it is a table's shape: one dense
 * row per AUTHORISATION, scannable at a glance, with everything else one click away in a drawer.
 *
 * One row per authorisation rather than per provider, because an agency has two Meta logins — its
 * own and a client's — which expire, fail and get reconnected independently. The provider card that
 * merged them could not say which of the two had gone stale.
 *
 * ## «1 of 17 accounts»
 *
 * Chosen over reachable, on the row, as one phrase. It is ACCOUNT-SCOPE-ISOLATION-001 in four words,
 * and it is the sentence that stops a reader believing all seventeen are being read — a belief this
 * product has had to correct twice on live data. Pressing it opens the drawer on the accounts.
 *
 * ## Two chips, always
 *
 * The authorisation and the data are separate facts and get separate chips (§16). A single merged
 * chip has to rank them, and on Production the ranking lost: a stale `running` row buried a refused
 * Meta grant, so the card announced «المزامنة جارية الآن» over an action area with no Reconnect
 * button. Two chips cannot do that to each other.
 */
/** How the «المصادر المرتبطة» list can be ordered. `provider` is the server's own order and the default. */
export type SourceSort = 'provider' | 'attention' | 'last_sync' | 'name'

/** Everything a reader might type to find a source: its platform, its platform ACCOUNT, and the clients it feeds. */
function haystack(connection: HubConnection): string {
  return [
    connection.label, connection.label_ar, connection.connection_name, connection.provider,
    connection.provider_account?.email ?? '', connection.provider_account?.label ?? '',
    ...connection.projects.map((p) => p.name),
  ].join(' ').toLowerCase()
}

/**
 * The first of the server's five statuses that ASKS for something — authorisation first, so a running sync
 * can never stand in front of a refused grant. «wait» is not a request: nobody can act on it.
 */
export function askingDimension(statuses: IntegrationStatuses): StatusDimension | null {
  return STATUS_DIMENSIONS.find((d) => statuses[d].action !== null && statuses[d].action?.code !== 'wait') ?? null
}

/**
 * Does a person have to do something about this source? ONE rule, and it is the row chip's: the «تحتاج
 * إجراء» tile, the «attention» sort and the chip all read it, so the tile can never count a row whose chip
 * asks for nothing, nor miss one whose chip does. A disconnected link asks to be linked again.
 */
export function sourceNeedsAction(connection: HubConnection): boolean {
  if (isDisconnected(connection)) return true
  if (lacksGrantedScopes(connection)) return true
  const statuses = connection.statuses ?? null
  if (statuses !== null) return askingDimension(statuses) !== null
  // No server statuses (an older payload): the chip turns on exactly these two, so the count does too.
  return needsReauthorising(connection.connection_state) || connection.sync_state === 'FAILED'
}

/**
 * INTEG-CENTRE-001 — each platform once (owner 2026-12-12): the authorisations of one platform stand together, in the order
 * the list's own sort put their first.
 */
export function byPlatform(connections: HubConnection[]): [string, HubConnection[]][] {
  const groups = new Map<string, HubConnection[]>()
  for (const c of connections) groups.set(c.provider, [...(groups.get(c.provider) ?? []), c])

  return [...groups]
}

export function sortSources(connections: HubConnection[], sort: SourceSort, ar: boolean): HubConnection[] {
  // The one ordering every source list shares: platform, then the organisation and account the row reads.
  if (sort === 'provider') return sortBySource(connections, (c) => ({ platform: c.provider, organisation: c.accounts?.[0]?.organisation ?? null, account: c.accounts?.[0]?.name ?? null }), ar)
  const rows = [...connections]
  if (sort === 'attention') return rows.sort((a, b) => Number(sourceNeedsAction(b)) - Number(sourceNeedsAction(a)))
  // Never synced sorts last: «newest first» is a question about sources that have a sync to compare.
  if (sort === 'last_sync') return rows.sort((a, b) => (b.last_success_at ?? '').localeCompare(a.last_success_at ?? ''))
  return rows.sort((a, b) => (ar ? a.label_ar : a.label).localeCompare(ar ? b.label_ar : b.label, ar ? 'ar' : 'en'))
}

/** A collapsed source row is about this tall, with the rule between rows — read with `useFitRows` so the count and the CSS agree. */
const SOURCE_ROW_HEIGHT = 64

export function ConnectionHub({ projectId = null, fit: fitted = false, onConnect, onOpen, onAction, onRemove, onReauthorise, onRelink, selectedId, pageSize }: {
  /** AGENCY-FIT-001 — a page of whole rows that fit the screen, with a pager, instead of a list that grows. */
  fit?: boolean
  /** Highlights the source that is being inspected, without duplicating its row. */
  selectedId?: string | null
  pageSize?: number
  /** INTEG-PROJECT-SPACE-001 — the project whose space this is. Part of every query key, so nothing of another project is ever shown from cache. */
  projectId?: string | null
  onConnect: () => void
  onOpen: (connection: HubConnection, tab?: 'overview' | 'accounts') => void
  onAction: (connection: HubConnection) => void
  /** INTEG-SOURCE-REMOVAL-001 — asks the page to confirm and remove a source. */
  onRemove?: (connection: HubConnection) => void
  /** INTEG-UNIFIED-002 — re-authorise ON the row: the same flow the drawer opens, one press nearer. */
  onReauthorise?: (connection: HubConnection) => void
  /**
   * «إعادة الربط» on a LEGACY row — a source that was authorised workspace-wide, before a connection
   * belonged to one project. It walks the project's own journey (sign-in → organisation → account), which
   * leaves this project reading the account through a connection of its own.
   */
  onRelink?: (connection: HubConnection) => void
}) {
  const locale = useUi((s) => s.locale)
  const ar = locale === 'ar'
  /* INTEG-SOURCE-REMOVAL-001 — removed and revoked sources are hidden unless asked for; the default key is the page's own. */
  const [showRemoved, setShowRemoved] = useState(false)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SourceSort>('provider')
  const hub = useQuery({
    queryKey: projectId === null
      ? (showRemoved ? ['connection-hub', 'with-removed'] : ['connection-hub'])
      : ['connection-hub', projectId, showRemoved ? 'with-removed' : 'live'],
    queryFn: () => (showRemoved ? fetchConnectionHubWithRemoved(projectId) : fetchConnectionHub(projectId)),
  })

  const spend = useProjectSpend(projectId)
  const listed = useMemo(() => hub.data?.connections ?? [], [hub.data])
  const fit = useFitRows({ rowHeight: SOURCE_ROW_HEIGHT, reserve: 2, min: 2, max: 40, fallback: 1000 })
  const [page, setPage] = useState(1)
  useEffect(() => { setPage(1) }, [search, sort, showRemoved])
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const matched = needle === '' ? listed : listed.filter((c) => haystack(c).includes(needle))
    return sortSources(matched, sort, ar)
  }, [listed, search, sort, ar])

  const perPage = pageSize ?? (fitted && fit.locked ? fit.rows : Number.MAX_SAFE_INTEGER)
  const pages = Math.max(1, Math.ceil(shown.length / perPage))
  const current = Math.min(page, pages)
  const pageRows = shown.slice((current - 1) * perPage, current * perPage)

  if (hub.isLoading) {
    return (
      <section className="flex flex-col gap-3" data-testid="connection-hub-loading">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </section>
    )
  }

  if (hub.isError) {
    return (
      <ErrorState
        title={ar ? 'تعذّر تحميل المصادر المربوطة' : 'Could not load your connected sources'}
        onRetry={() => void hub.refetch()}
      />
    )
  }

  return (
    <section className={fitted ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-2' : 'flex min-w-0 flex-col gap-4'} data-testid="hub-section-sources" id="hub-sources" aria-labelledby="hub-sources-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="hub-sources-title" className="text-base font-bold text-text-primary">{ar ? 'المصادر' : 'Sources'}</h2>

        {listed.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <label className="relative min-w-0">
              <span className="sr-only">{ar ? 'ابحث في المصادر' : 'Search sources'}</span>
              <Search size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={ar ? 'بحث' : 'Search'}
                data-testid="hub-search"
                className="w-full min-w-0 rounded-lg border border-border bg-background py-1.5 pe-3 ps-8 text-sm text-text-primary focus:border-brand-500 focus:outline-none sm:w-72"
              />
            </label>
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-text-secondary" role="group" aria-label={ar ? 'الترتيب' : 'Sort'}>
              {([
                ['provider', ar ? 'المنصة' : 'Platform'],
                ['attention', ar ? 'ما يحتاج إجراءً أولًا' : 'Needs action first'],
                ['last_sync', ar ? 'آخر مزامنة' : 'Last sync'],
                ['name', ar ? 'الاسم' : 'Name'],
              ] as [SourceSort, string][]).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={sort === key}
                  onClick={() => setSort(key)}
                  data-testid={`hub-sort-${key}`}
                  className={`rounded-full border px-2.5 py-1 font-semibold transition ${sort === key ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-secondary hover:border-brand-600'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {listed.length === 0 ? (
        <div
          className="rounded-xl border border-dashed border-border px-3 py-3 text-center"
          data-testid="connection-hub-empty"
        >
          <p className="text-sm font-semibold text-text-primary">
            {ar ? 'لا مصدر بعد' : 'No source yet'}
          </p>
          <Button className="mt-2" onClick={onConnect} data-testid="hub-connect-empty">
            <Plus size={15} /> {ar ? 'ربط' : 'Link'}
          </Button>
        </div>
      ) : (
        /*
          A list of rows, not a `<table>`: the same row has to become a stacked block on a phone, and
          a table that reflows into blocks stops being a table for assistive technology halfway down.
        */
        <div ref={fitted ? (fit.ref as never) : undefined} className={`@container ${fitted ? 'min-h-0 flex-1' : ''}`}>
        {/* INTEG-SOURCE-CARDS-001 — two cards a row once the list is 48rem wide; an odd last one spans it. */}
        <ul className="grid min-w-0 grid-cols-1 gap-3 @3xl:grid-cols-2 @3xl:[&>*:last-child:nth-child(odd)]:col-span-2" data-testid="hub-source-cards">
          {byPlatform(pageRows).map(([provider, rows]) => {
            const items = rows.map((connection) => (
              <ConnectionRow
                key={connection.id}
                connection={connection}
                ar={ar}
                onOpen={onOpen}
                onAction={onAction}
                onRemove={onRemove}
                onReauthorise={onReauthorise}
                onRelink={projectId === null ? undefined : onRelink}
                projectId={projectId}
                spend={spend}
                selected={selectedId === connection.id}
              />
            ))
            if (rows.length === 1) return items
            const accounts = new Set(rows.flatMap((c) => (c.accounts ?? []).map((account) => account.id))).size

            return (
              <li key={provider} data-testid={`hub-platform-${provider}`} className="flex min-w-0 flex-col gap-2 @3xl:col-span-2">
                <p className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-secondary/60 px-3 py-2 text-sm font-bold text-text-primary">
                  <ProviderMark provider={provider} size={20} />
                  {platformLabel(provider, ar)}
                  <span className="text-sm font-semibold text-text-secondary">
                    {ar ? 'تفويضات' : 'Authorisations'} <span className="tnum">{rows.length}</span>
                    {accounts > 0 && <> · {ar ? 'حسابات' : 'Accounts'} <span className="tnum">{accounts}</span></>}
                  </span>
                </p>
                <ul className="grid min-w-0 grid-cols-1 gap-3 @3xl:grid-cols-2">{items}</ul>
              </li>
            )
          })}
          {shown.length === 0 && (
            <li className="px-6 py-8 text-center text-xs text-text-secondary" data-testid="hub-no-match">
              {ar ? 'لا مصدر يطابق البحث.' : 'No source matches the search.'}
            </li>
          )}
        </ul>
        </div>
      )}
      {(pageSize !== undefined || (fitted && fit.locked)) && listed.length > 0 && <Pager testid="hub-pager" page={current} pages={pages} onPage={setPage} total={shown.length} ar={ar} hideWhenSingle />}

      {/* The way back to a removed source's record — off by default, so the list stays the live estate. */}
      <label className="flex w-fit items-center gap-2 text-xs text-text-secondary">
        <input
          type="checkbox"
          checked={showRemoved}
          onChange={(e) => setShowRemoved(e.target.checked)}
          data-testid="hub-show-removed"
          className="h-4 w-4 accent-brand-600"
        />
        {ar ? 'إظهار المصادر المُزالة والملغاة' : 'Show removed and revoked sources'}
      </label>
    </section>
  )
}

/** A link that still exists through a connection somebody disconnected: listed in the project's space, to be linked again. */
function isDisconnected(connection: HubConnection): boolean {
  return connection.status === 'disconnected' && (connection.removed_at ?? null) === null
}

/** A source that was removed, or whose authorisation was revoked: history only, nothing to operate. */
export function isGone(connection: HubConnection): boolean {
  return (connection.removed_at ?? null) !== null || (connection.connection_state === 'REVOKED' && !isDisconnected(connection))
}

const SPEND_DAYS = 30

/**
 * One spend figure as the centre states it (MONEY-USD-001).
 *
 * `text` is in the canonical comparison currency — the one the metrics payload names, USD — whenever the
 * money converted. `withheld` means it did not: the amount is stated in the account's OWN currency and is
 * marked, never shown as 0. `excluded` counts the accounts a total had to leave out because they have no
 * rate — the total is then the converted accounts only, and says so beside the figure.
 */
export type SpendReading = { text: string; withheld: boolean; excluded: number; note: string | null; exact: string | null }

/**
 * A total over several account rows — the money contract's own «drop and disclose» (`rankableMoney`), not a
 * rule of this page: converted rows are summed in the reporting currency, a row with no rate is left OUT of
 * that sum and COUNTED, and rows that are all withheld in one currency are summed in that currency and
 * marked withheld. Nothing is converted here; the conversion happened once, at ingest.
 */
export function spendOver(rows: MoneyTotals[], currency: string | null, ar: boolean): SpendReading | null {
  if (rows.length === 0) return null
  if (rows.length === 1) return { ...moneyFromTotals(rows[0], 'spend', ar, currency), excluded: 0 }

  const ranked = rankableMoney(rows, 'spend', currency)
  const note = ar ? 'حسابات بلا سعر صرف خارج الإجمالي' : 'Accounts with no FX rate are left out of the total'
  if (ranked === null) return { text: '\u2014', withheld: true, excluded: rows.length, note, exact: null }

  const states = rows.map((row) => moneyState(row, 'spend').state)
  const withheld = !states.includes('complete_converted') && states.includes('complete_withheld')
  const sum = ranked.values.reduce<number>((n, v) => n + (v ?? 0), 0)
  return { text: money(sum, ranked.currency ?? ''), withheld, excluded: ranked.dropped, note: withheld || ranked.dropped > 0 ? note : null, exact: null }
}

/**
 * The project's last 30 days of spend, per linked account and in total — read from the metrics endpoints
 * the dashboard and the analytics pages read (`metrics/summary`, `metrics/accounts`), whose `value` is the
 * USD-normalised figure and whose `currency` names it. So the centre states the USD figure they state, and
 * cannot state one they would not. A withheld amount stays in its own currency and out of the USD total.
 */
export function useProjectSpend(projectId: string | null) {
  const range = useMemo(() => lastNDays(SPEND_DAYS), [])
  const summary = useSummary(projectId, range)
  const accounts = useAccounts(projectId, range)
  const currency = summary.data?.currency ?? null
  const rows: AccountRow[] = Array.isArray(accounts.data) ? accounts.data : []

  return {
    currency,
    rows,
    total: summary.data?.current === undefined ? null : summary.data.current as MoneyTotals,
    of: (accountIds: string[], ar: boolean): SpendReading | null =>
      spendOver(rows.filter((r) => r.account_id !== null && accountIds.includes(r.account_id)) as MoneyTotals[], currency, ar),
  }
}

/** A spend figure with its marks: «محجوب» on money that did not convert, «+N» on accounts a total left out. */
function SpendFigure({ reading, ar, testid, className }: { reading: SpendReading; ar: boolean; testid: string; className: string }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1 ${className}`} data-testid={testid} data-withheld={reading.withheld ? 'true' : 'false'} title={reading.note ?? reading.exact ?? undefined}>
      <span className="tnum" dir="ltr">{reading.text}</span>
      {reading.withheld && (
        <span className="rounded-full bg-[var(--warning-background)] px-1.5 text-xs font-bold text-warning" data-testid={`${testid}-withheld`}>{ar ? 'محجوب' : 'Withheld'}</span>
      )}
      {!reading.withheld && reading.excluded > 0 && (
        <span className="tnum rounded-full bg-[var(--warning-background)] px-1.5 text-xs font-bold text-warning" data-testid={`${testid}-excluded`}>
          {ar ? `+${reading.excluded} محجوب` : `+${reading.excluded} withheld`}
        </span>
      )}
    </span>
  )
}

type ProjectSpend = ReturnType<typeof useProjectSpend>

/**
 * The ONE chip a collapsed row carries. Not a sixth status: it is the first of the server's five that asks
 * for something, in that status's own words — authorisation first, so a running sync can never stand in
 * front of a refused grant — and the authorisation itself when nothing asks. All five are one press away.
 */
function RowState({ connection, ar }: { connection: HubConnection; ar: boolean }) {
  const statuses = connection.statuses ?? null
  const id = `hub-state-${connection.id}`
  // Whether this chip ASKS for something — the same answer the «تحتاج إجراء» tile counts.
  const asks = sourceNeedsAction(connection) ? 'true' : 'false'
  const chip = `hub-chip-${connection.id}`

  if (isDisconnected(connection)) {
    return <span className="contents" data-testid={chip} data-asks={asks}><Badge tone="danger" data-testid={id}>{ar ? 'مفصول' : 'Disconnected'}</Badge></span>
  }

  if (statuses !== null) {
    const dimension = askingDimension(statuses) ?? 'authorisation'
    const status = statuses[dimension]
    return (
      <span className="contents" data-testid={chip} data-asks={asks} data-dimension={dimension}>
        <Badge tone={statusTone(dimension, status.state)} data-testid={id}>{ar ? status.label_ar : status.label_en}</Badge>
      </span>
    )
  }

  const copy = !needsReauthorising(connection.connection_state) && connection.sync_state === 'FAILED'
    ? SYNC_COPY[connection.sync_state]
    : CONNECTION_COPY[connection.connection_state]
  return <span className="contents" data-testid={chip} data-asks={asks}><Badge tone={copy.tone} data-testid={id}>{ar ? copy.ar : copy.en}</Badge></span>
}

/** LINKEDIN-SCOPES-001 — the recorded grant is proven short of what the product asks for: only a reconnect adds it. */
export function lacksGrantedScopes(connection: HubConnection): boolean {
  return (connection.missing_scopes ?? []).length > 0
}

/** The reconnect prompt for a grant short of a scope — plain and short, named per platform. */
export function missingScopesCopy(connection: HubConnection, ar: boolean): string {
  if (connection.provider === 'linkedin') return ar ? 'أعد ربط لينكدإن لمنح صلاحية قراءة المنشورات' : 'Reconnect LinkedIn to allow reading posts'
  return ar ? 'أعد الربط لمنح الصلاحيات الناقصة' : 'Reconnect to grant the missing permissions'
}

type SourceNeed = { key: 'relink' | 'reauth' | 'remove' | 'choose' | 'gone' | 'review' | 'none'; tone: string; ar: string; en: string; subAr: string; subEn: string }

/**
 * INTEG-SOURCE-CARDS-001 — what a source needs from the reader now, in the row's own words: the one remedy the row offers
 * (re-link, re-authorise, cancel, choose accounts), else the status that asks for something, else nothing.
 */
export function sourceNeed(connection: HubConnection, primary: 'relink' | 'reauth' | 'remove' | 'choose' | null, gone: boolean, disconnected: boolean, scopesShort: boolean): SourceNeed {
  if (gone) return { key: 'gone', tone: 'bg-text-muted', ar: 'لا شيء', en: 'Nothing', subAr: 'مصدر مُزال', subEn: 'A removed source' }
  if (primary === 'relink') return disconnected
    ? { key: 'relink', tone: 'bg-danger', ar: 'أعد الربط', en: 'Re-link', subAr: 'انقطع الربط', subEn: 'The link is broken' }
    : { key: 'relink', tone: 'bg-info', ar: 'اربطه بالمشروع', en: 'Link it to the project', subAr: 'ربط على مستوى المساحة', subEn: 'Linked workspace-wide' }
  if (primary === 'reauth') return { key: 'reauth', tone: 'bg-warning', ar: 'جدّد التفويض', en: 'Re-authorise', subAr: scopesShort ? 'صلاحيات ناقصة' : 'انتهى التفويض', subEn: scopesShort ? 'Permissions missing' : 'The authorisation ended' }
  if (primary === 'remove') return { key: 'remove', tone: 'bg-text-muted', ar: 'ألغِ الربط', en: 'Cancel the link', subAr: 'لم يكتمل', subEn: 'Never finished' }
  if (primary === 'choose') return { key: 'choose', tone: 'bg-warning', ar: 'اختر الحسابات', en: 'Choose accounts', subAr: 'لا شيء يُزامَن بعد', subEn: 'Nothing syncs yet' }
  const statuses = connection.statuses ?? null
  const asking = statuses === null ? null : askingDimension(statuses)
  if (asking !== null && statuses !== null) {
    const status = statuses[asking]
    return { key: 'review', tone: 'bg-warning', ar: status.action?.label_ar ?? 'راجع المصدر', en: status.action?.label_en ?? 'Review the source', subAr: status.label_ar, subEn: status.label_en }
  }
  if (sourceNeedsAction(connection)) {
    const failed = connection.sync_state === 'FAILED'
    return { key: 'review', tone: 'bg-warning', ar: 'راجع المصدر', en: 'Review the source',
      subAr: failed ? syncFailureLabel(connection.last_error_category, true) : CONNECTION_COPY[connection.connection_state].ar,
      subEn: failed ? syncFailureLabel(connection.last_error_category, false) : CONNECTION_COPY[connection.connection_state].en }
  }
  if (connection.statuses?.sync.action?.code === 'wait') return { key: 'none', tone: 'bg-info', ar: 'لا شيء الآن', en: 'Nothing now', subAr: connection.statuses.sync.label_ar, subEn: connection.statuses.sync.label_en }

  return { key: 'none', tone: 'bg-success', ar: 'لا شيء الآن', en: 'Nothing now', subAr: connection.last_success_at ? `آخر مزامنة ${dataAge(connection.last_success_at, true)}` : SYNC_COPY.NEVER_SYNCED.ar, subEn: connection.last_success_at ? `Last sync ${dataAge(connection.last_success_at, false)}` : SYNC_COPY.NEVER_SYNCED.en }
}

function ConnectionRow({ connection, ar, onOpen, onAction, onRemove, onReauthorise, onRelink, projectId, spend, selected }: {
  connection: HubConnection
  ar: boolean
  onOpen: (connection: HubConnection, tab?: 'overview' | 'accounts') => void
  onAction: (connection: HubConnection) => void
  onRemove?: (connection: HubConnection) => void
  onReauthorise?: (connection: HubConnection) => void
  onRelink?: (connection: HubConnection) => void
  projectId: string | null
  spend: ProjectSpend
  selected?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [unlinking, setUnlinking] = useState<{ id: string; name: string } | null>(null)
  const disconnected = isDisconnected(connection)
  // A workspace-wide source seen from a project's space, or one that was disconnected: the row offers the project's own journey.
  const relinkable = onRelink !== undefined && ((connection.project_id ?? null) === null || disconnected)
  const auth = CONNECTION_COPY[connection.connection_state]
  const data = SYNC_COPY[connection.sync_state]
  const gone = isGone(connection)
  const statuses = connection.statuses ?? null
  /*
   * Re-authorising is offered only where it is the consent screen that answers it. An API-key source has
   * no consent screen — its remedy is a new key — and a disconnected one is linked again, not renewed.
   */
  const reauthorisable = !gone && !disconnected && onReauthorise !== undefined && connection.status_profile?.auth !== 'api_key'
  const scopesShort = lacksGrantedScopes(connection)
  const reauthDue = scopesShort || (statuses === null
    ? needsReauthorising(connection.connection_state)
    : (statuses.authorisation.action?.code ?? '').startsWith('reauthorize'))
  const account = connection.provider_account ?? null
  const platformAccount = account === null ? null : (account.email ?? account.label)
  const accounts = connection.accounts ?? []
  const removable = !gone && onRemove !== undefined
  const abandoned = removable && connection.abandoned === true
  const unfinished = !gone && connection.selected_accounts === 0

  /*
   * ONE primary action on the row — the remedy, when there is one. Every other act this source admits is
   * in the panel under it or behind «…», so a row is a name, its numbers, a state and at most one button.
   */
  const primary: 'relink' | 'reauth' | 'remove' | 'choose' | null = gone ? null
    : relinkable ? 'relink'
      : reauthorisable && reauthDue ? 'reauth'
        : abandoned ? 'remove'
          : unfinished ? 'choose'
            : null

  const relink = relinkable && (
    <Button size="sm" variant={disconnected ? 'primary' : 'ghost'} onClick={() => onRelink!(connection)} data-testid={`hub-relink-${connection.id}`}>
      <Link2 size={13} /> {ar ? 'إعادة الربط' : 'Re-link'}
    </Button>
  )
  const reauth = reauthorisable && (
    <Button
      size="sm"
      variant={reauthDue ? 'primary' : 'ghost'}
      onClick={() => onReauthorise!(connection)}
      data-testid={`hub-reauth-${connection.id}`}
      data-due={reauthDue ? 'true' : 'false'}
    >
      <RefreshCcw size={13} /> {ar ? 'إعادة المصادقة' : 'Re-authorise'}
    </Button>
  )
  // INTEG-SOURCE-REMOVAL-001 — started and never finished: the way out is ON the row, not behind a menu.
  const cancel = abandoned && (
    <button
      type="button"
      onClick={() => onRemove!(connection)}
      data-testid={`hub-remove-${connection.id}`}
      className="rounded-[var(--radius-pill)] bg-[var(--negative-background)] px-2.5 py-0.5 text-xs font-bold text-danger hover:underline"
    >
      {ar ? 'إلغاء/إزالة' : 'Cancel / remove'}
    </button>
  )
  // Consent completed and not one account chosen: nothing syncs until somebody chooses here.
  const choose = unfinished && (
    <button
      type="button"
      onClick={() => onOpen(connection, 'accounts')}
      data-testid={`hub-unfinished-${connection.id}`}
      className="rounded-[var(--radius-pill)] bg-[var(--warning-background)] px-2.5 py-0.5 text-xs font-bold text-warning hover:underline"
    >
      {ar ? 'اختر الحسابات' : 'Choose accounts'}
    </button>
  )

  const rowSpend = projectId === null || accounts.length === 0 ? null : spend.of(accounts.map((a) => a.id), ar)
  const panelId = `hub-detail-${connection.id}`
  const need = sourceNeed(connection, primary, gone, disconnected, scopesShort)
  const Arrow = ar ? ArrowLeft : ArrowRight

  return (
    <li className={`group flex min-w-0 flex-col rounded-xl border ${selected ? 'border-brand-600 bg-brand-primary-soft' : sourceNeedsAction(connection) ? 'border-warning/40 bg-surface' : 'border-border bg-surface'}`} data-selected={selected ? 'true' : 'false'} data-testid={`hub-row-${connection.id}`} data-provider={connection.provider}>
      <div className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-t-[inherit] px-2 py-1.5 transition-colors hover:bg-surface-hover ${expanded ? '' : 'rounded-b-[inherit]'}`} data-testid={`hub-row-header-${connection.id}`}>
        <div className="flex min-w-0 flex-1 basis-40 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-label={ar ? 'الحسابات' : 'Accounts'}
            data-testid={`hub-expand-${connection.id}`}
            className="shrink-0 rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-surface-secondary hover:text-text-primary"
          >
            <ChevronDown size={16} className={`transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {/* The platform by its short name and its own mark: «سناب شات», never the API's title. */}
          <button type="button" onClick={() => onOpen(connection)} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600" data-testid={`hub-open-${connection.id}`}>
            <ProviderMark provider={connection.provider} size={26} />
            <span className="min-w-0 flex-1"><span className="block truncate text-base font-bold text-text-primary" title={platformLabel(connection.provider, ar)}>{platformLabel(connection.provider, ar)}</span>{connection.accounts?.[0]?.name && <span className="block truncate text-xs text-text-muted" title={connection.accounts[0].name}>{connection.accounts[0].name}</span>}</span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {gone ? (
            <Badge tone="neutral" data-testid={`hub-removed-${connection.id}`}>
              {(connection.removed_at ?? null) !== null ? (ar ? 'مُزال' : 'Removed') : (ar ? CONNECTION_COPY.REVOKED.ar : CONNECTION_COPY.REVOKED.en)}
            </Badge>
          ) : <RowState connection={connection} ar={ar} />}
          {!gone && (
            <button
              type="button"
              onClick={() => onAction(connection)}
              aria-label={ar ? 'إجراءات المصدر' : 'Source actions'}
              data-testid={`hub-actions-${connection.id}`}
              className="shrink-0 rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-surface-secondary hover:text-text-primary"
            >
              <MoreHorizontal size={18} />
            </button>
          )}
        </div>
      </div>

      {/*
        INTEG-SOURCE-CARDS-001 — the automation board's card logic: what the source holds drawn in a box → an arrow → what it needs
        from the reader in that state's colour, and the one remedy at the foot.
      */}
      <div className="flex items-stretch gap-1.5 px-2 pb-2" data-testid={`hub-sentence-${connection.id}`}>
        <div className="flex min-h-16 min-w-0 flex-[5] flex-col justify-center gap-1.5 rounded-xl bg-surface-secondary px-2.5 py-2">
          <span className="text-xs font-bold text-text-muted">{rowSpend !== null ? (ar ? 'آخر 30 يومًا' : 'Last 30 days') : (ar ? 'الربط' : 'Link')}</span>
          {rowSpend !== null && (
            <SpendFigure reading={rowSpend} ar={ar} testid={`hub-spend-${connection.id}`} className="text-lg font-bold leading-tight text-text-primary" />
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-semibold text-text-secondary">
            {/*
              INTEG-PROJECT-LINK-001 — LINKED accounts only: what a sign-in could see but nobody chose is not
              counted. The count opens what it counts — the list under the row where the row carries one.
            */}
            <button
              type="button"
              onClick={() => (accounts.length > 0 ? setExpanded((v) => !v) : onOpen(connection, 'accounts'))}
              data-testid={`hub-accounts-${connection.id}`}
              className="tnum rounded-full bg-surface px-2 py-0.5 text-text-primary hover:underline"
            >
              {connectedAccounts(connection.selected_accounts, ar ? 'ar' : 'en')}
            </button>
            {connection.campaigns !== undefined && (
              <span className="tnum rounded-full bg-surface px-2 py-0.5" data-testid={`hub-campaigns-${connection.id}`}>
                {countedCampaigns(connection.campaigns, ar ? 'ar' : 'en')}
              </span>
            )}
          </div>
        </div>
        <span className="flex shrink-0 items-center text-text-muted" aria-hidden><Arrow size={16} strokeWidth={2.6} /></span>
        <div data-testid={`hub-required-${connection.id}`} data-need={need.key}
          className={`flex min-h-16 min-w-0 flex-[4] flex-col justify-center gap-0.5 rounded-xl px-2.5 py-2 text-white dark:text-slate-950 ${need.tone}`}>
          <span className="text-xs font-bold opacity-90">{ar ? 'المطلوب' : 'Required'}</span>
          <span className="line-clamp-2 text-sm font-bold leading-snug">{ar ? need.ar : need.en}</span>
          {need.subAr !== '' && <span className="truncate text-xs opacity-90" title={ar ? need.subAr : need.subEn}>{ar ? need.subAr : need.subEn}</span>}
        </div>
      </div>

      {primary !== null && (
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 px-2 pb-2" data-testid={`hub-foot-${connection.id}`}>
          {primary === 'relink' && relink}
          {primary === 'reauth' && reauth}
          {primary === 'remove' && cancel}
          {primary === 'choose' && choose}
        </div>
      )}

      {/* LINKEDIN-SCOPES-001 — a proven-short grant says what reconnecting adds; the row's primary button is the reconnect. */}
      {!gone && scopesShort && (
        <p className="mx-3 mb-2 rounded-lg bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning" data-testid={`hub-missing-scopes-${connection.id}`}>
          {missingScopesCopy(connection, ar)}
        </p>
      )}

      {/* Under the row: its linked accounts, one per line — then the five statuses and who authorised it. */}
      <div id={panelId} hidden={!expanded} className="min-w-0 flex-col gap-2 rounded-b-[inherit] border-t border-border bg-surface-secondary/40 px-3 py-2 [&:not([hidden])]:flex" data-testid={panelId}>
        {accounts.length > 0 && (
          <ul className="flex min-w-0 flex-col divide-y divide-border rounded-xl border border-border bg-surface" data-testid={`hub-account-list-${connection.id}`}>
            {sortBySource(accounts, (a) => ({ organisation: a.organisation, account: a.name }), ar).map((a) => {
              const accountSpend = projectId === null ? null : spend.of([a.id], ar)
              return (
                <li key={a.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2" data-testid={`hub-account-${a.id}`}>
                  <ProviderMark provider={connection.provider} size={16} />
                  <span className="min-w-0 flex-1 basis-32 truncate text-sm font-semibold text-text-primary">
                    {a.organisation === null ? a.name : `${a.organisation} · ${a.name}`}
                  </span>
                  <span className="flex shrink-0 items-center gap-0.5 text-sm text-text-muted">
                    <span className="tnum" dir="ltr">{shortId(a.external_id)}</span>
                    <CopyId value={a.external_id} testId={`hub-account-id-${a.id}`} />
                  </span>
                  {a.campaigns !== undefined && (
                    <span className="tnum shrink-0 rounded-full bg-surface-secondary px-2 py-0.5 text-sm font-semibold text-text-secondary">{countedCampaigns(a.campaigns, ar ? 'ar' : 'en')}</span>
                  )}
                  {accountSpend !== null && <SpendFigure reading={accountSpend} ar={ar} testid={`hub-account-spend-${a.id}`} className="shrink-0 text-sm font-semibold text-text-primary" />}
                  {projectId !== null && !gone && (
                    <button
                      type="button"
                      onClick={() => setUnlinking({ id: a.id, name: a.name })}
                      data-testid={`hub-unlink-${a.id}`}
                      className="shrink-0 rounded-lg px-2 py-1 text-sm font-bold text-danger hover:bg-[var(--negative-background)]"
                    >
                      {ar ? 'فصل' : 'Unlink'}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {/*
          INTEG-UNIFIED-002 (§1.13) — FIVE chips, the server's own five statuses, none implying another.
          The two-chip pair is what an older response without `statuses` still gets.
        */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {statuses !== null ? (
            <StatusChips
              statuses={statuses}
              ar={ar}
              id={connection.id}
              legacyIds={{ authorisation: `hub-auth-${connection.id}`, sync: `hub-sync-${connection.id}` }}
            />
          ) : (
            <>
              <Badge tone={auth.tone} data-testid={`hub-auth-${connection.id}`}>{ar ? auth.ar : auth.en}</Badge>
              <Badge tone={data.tone} data-testid={`hub-sync-${connection.id}`}>{ar ? data.ar : data.en}</Badge>
            </>
          )}
        </div>

        <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-1 text-sm text-text-secondary">
          {/* INTEG-PROVIDER-IDENTITY-001 — the PROVIDER login the grant was made with; never the workspace email. */}
          <span className="min-w-0 truncate" data-testid={`hub-platform-account-${connection.id}`}>
            {platformAccount === null
              ? (ar ? 'لم يُسجَّل حساب المنصة' : 'Platform account not recorded')
              : `${ar ? 'حساب المنصة' : 'Platform account'}: ${platformAccount}`}
          </span>
          <span className="min-w-0 truncate" data-testid={`hub-added-by-${connection.id}`}>
            {connection.authorised_by === null
              ? (ar ? 'لم يُسجَّل من أضافه' : 'Added by: not recorded')
              : `${ar ? 'أضافه' : 'Added by'}: ${connection.authorised_by.name}`}
          </span>
          {/* SOURCE-FACTS-001 — authorisation, last SUCCESSFUL sync, data age and the failure reason, each by name. */}
          <span className="flex gap-1" data-testid={`hub-authorisation-${connection.id}`}>
            <span>{ar ? 'التفويض' : 'Authorisation'}</span>
            <span className="font-semibold text-text-primary">{statuses !== null ? (ar ? statuses.authorisation.label_ar : statuses.authorisation.label_en) : (ar ? auth.ar : auth.en)}</span>
          </span>
          <span className="flex gap-1" data-testid={`hub-data-age-${connection.id}`}>
            <span>{ar ? 'عمر البيانات' : 'Data age'}</span>
            <span className="tnum font-semibold text-text-primary">{dataAge(connection.last_success_at, ar)}</span>
          </span>
          {(connection.needs_attention || connection.sync_state === 'FAILED') && (
            <span className="flex gap-1 font-semibold text-warning" data-testid={`hub-failure-${connection.id}`}>
              <span>{ar ? 'سبب الفشل' : 'Failure reason'}</span>
              <span>{syncFailureLabel(connection.last_error_category, ar)}</span>
            </span>
          )}
          <span className="flex gap-1">
            <span>{ar ? 'آخر مزامنة ناجحة' : 'Last successful sync'}</span>
            <span className="tnum font-semibold text-text-primary">{connection.last_success_at === null ? (ar ? 'لم تتم' : 'None') : fmtDateTime(connection.last_success_at)}</span>
          </span>
          <span className="flex gap-1">
            <span>{ar ? 'التالية' : 'Next'}</span>
            {/* Null is «it is not going to», never «unknown» — the server only states a real one. */}
            <span className="tnum font-semibold text-text-primary">{connection.next_sync_at === null ? (ar ? 'متوقفة' : 'Paused') : fmtDateTime(connection.next_sync_at)}</span>
          </span>
        </div>

        {!gone && (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {primary !== 'relink' && relink}
            {primary !== 'reauth' && reauth}
            {primary !== 'remove' && cancel}
            {primary !== 'choose' && choose}
            {removable && !abandoned && (
              <Button size="sm" variant="ghost" onClick={() => onRemove!(connection)} data-testid={`hub-detach-${connection.id}`}>
                <Unplug size={13} /> {ar ? 'إزالة المصدر' : 'Remove source'}
              </Button>
            )}
          </div>
        )}
      </div>

      {unlinking !== null && projectId !== null && (
        <UnlinkDialog projectId={projectId} account={unlinking} ar={ar} onClose={() => setUnlinking(null)} />
      )}
    </li>
  )
}

/** A long platform number is shown by its end — the part people read out — with the whole of it behind the copy icon. */
function shortId(id: string): string {
  return id.length > 10 ? `…${id.slice(-8)}` : id
}

/**
 * «فصل» — one account off THIS project, through the unlink endpoint the inventory already uses. Two
 * buttons and one line: what the reader fears losing stays, and the act can be undone by linking again.
 */
function UnlinkDialog({ projectId, account, ar, onClose }: {
  projectId: string
  account: { id: string; name: string }
  ar: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const unlink = useMutation({
    mutationFn: () => unlinkAccount(projectId, account.id),
    onSuccess: async () => {
      onClose()
      await Promise.all(['connection-hub', 'projects', 'metrics', 'integration-accounts', 'integration-estate', 'connection-hierarchy']
        .map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    },
  })

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-5 shadow-2xl" data-testid="unlink-account-dialog">
        <h2 className="truncate text-base font-bold text-text-primary">{ar ? `فصل ${account.name}؟` : `Unlink ${account.name}?`}</h2>
        <p className="mt-2 text-xs text-text-secondary">{ar ? 'يبقى السجل، ويمكن ربطه من جديد.' : 'Its history stays, and it can be linked again.'}</p>
        {unlink.isError && <p className="mt-2 text-xs text-danger" role="alert" data-testid="unlink-account-error">{ar ? 'تعذّر الفصل' : 'Could not unlink'}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} data-testid="unlink-account-keep">{ar ? 'إبقاء' : 'Keep'}</Button>
          <Button loading={unlink.isPending} onClick={() => unlink.mutate()} data-testid="unlink-account-confirm">{ar ? 'فصل' : 'Unlink'}</Button>
        </div>
      </div>
    </div>
  )
}

/**
 * INTEG-PROJECT-SPACE-001 — the project's four figures, on top of its space: linked accounts, campaigns,
 * the last 30 days of spend, and how many sources need an action. Figures only — a word and a number.
 */
export function HubSummary({ connections, campaigns = null, projectId = null, compact = false, storesNeedingAction = 0, integrated = false, networkAttention }: { connections: HubConnection[]; campaigns?: number | null; projectId?: string | null; /** AGENCY-FIT-001 — the compact card (`KpiMini`), for the fitted page. */ compact?: boolean; /** STORE-RELINK-WORDING-001 — the project's stores whose platform withdrew their authorisation; each card asks «إعادة الربط». */ storesNeedingAction?: number; integrated?: boolean; networkAttention?: number }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const spend = useProjectSpend(projectId)
  const live = connections.filter((c) => !isGone(c))
  if (live.length === 0 && !integrated) return null

  const attention = networkAttention ?? (live.filter(sourceNeedsAction).length + storesNeedingAction)
  const accounts = live.reduce((n, c) => n + c.selected_accounts, 0)
  /*
   * MONEY-USD-001 — the project's own total, in the currency the payload names (USD). Withheld money is
   * stated in its own currency and marked. Where part converted and part has no rate there is no single
   * figure for the scope, so the tile states the converted accounts' USD total and counts the ones left out
   * — never a zero, and never the two units added together.
   */
  const whole: SpendReading | null = spend.total === null ? null : { ...moneyFromTotals(spend.total, 'spend', ar, spend.currency), excluded: 0 }
  const composition = spend.total === null ? null : moneyState(spend.total, 'spend').state
  const reading = (composition === 'partial' || composition === 'mixed_currency') && spend.rows.length > 1
    ? spendOver(spend.rows as MoneyTotals[], spend.currency, ar)
    : whole
  const spendMark = reading === null ? undefined
    : reading.withheld ? (ar ? 'محجوب — بلا سعر صرف' : 'Withheld — no FX rate')
      : reading.excluded > 0 ? (ar ? `خارج الإجمالي (محجوب): ${countedAccounts(reading.excluded, 'ar')}` : `Left out (withheld): ${countedAccounts(reading.excluded, 'en')}`)
        : undefined

  if (integrated) {
    return <IntegrationFigures testid="hub-summary" label={ar ? 'ملخص' : 'Summary'} figures={[
      { id: 'hub-kpi-accounts', label: ar ? 'الحسابات' : 'Accounts', value: accounts.toLocaleString('en-US') },
      { id: 'hub-kpi-campaigns', label: ar ? 'الحملات' : 'Campaigns', value: campaigns === null ? '—' : campaigns.toLocaleString('en-US') },
      { id: 'hub-kpi-spend', label: ar ? 'إنفاق 30 يومًا' : '30-day spend', hint: spendMark, warning: Boolean(spendMark), value: <span dir="ltr" data-testid="hub-kpi-spend-figure" data-withheld={reading?.withheld ? 'true' : 'false'} data-excluded={reading?.excluded ?? 0} title={reading?.exact ?? undefined}>{reading === null ? '—' : reading.text}</span> },
      { id: 'hub-kpi-attention', label: ar ? 'تحتاج إجراء' : 'Need action', value: attention.toLocaleString('en-US'), warning: attention > 0 },
    ]} />
  }

  if (compact) {
    const spendValue = <span dir="ltr" data-testid="hub-kpi-spend-figure" data-withheld={reading?.withheld ? 'true' : 'false'} data-excluded={reading?.excluded ?? 0} title={reading?.exact ?? undefined}>{reading === null ? '—' : reading.text}</span>

    return (
      <section className="min-w-0" data-testid="hub-summary" aria-label={ar ? 'ملخص' : 'Summary'}>
        <KpiStrip>
          <KpiMini testid="hub-kpi-accounts" icon={Plug} tone="brand" label={ar ? 'الحسابات' : 'Accounts'} value={accounts.toLocaleString('en-US')} />
          <KpiMini testid="hub-kpi-campaigns" icon={Megaphone} tone="neutral" label={ar ? 'الحملات' : 'Campaigns'} value={campaigns === null ? '—' : campaigns.toLocaleString('en-US')} />
          <KpiMini testid="hub-kpi-spend" icon={CircleDollarSign} tone="info" label={ar ? 'إنفاق 30 يومًا' : '30-day spend'} value={spendValue} hint={spendMark} />
          <KpiMini testid="hub-kpi-attention" icon={AlertTriangle} tone={attention > 0 ? 'danger' : 'success'} label={ar ? 'تحتاج إجراء' : 'Need action'} value={attention.toLocaleString('en-US')} />
        </KpiStrip>
      </section>
    )
  }

  return (
    <section className="min-w-0" data-testid="hub-summary" aria-label={ar ? 'ملخص' : 'Summary'}>
      <StatGrid columns="grid-cols-2 sm:grid-cols-4">
        <StatCard label={ar ? 'الحسابات' : 'Accounts'} value={accounts.toLocaleString('en-US')} tone="brand" dot testid="hub-kpi-accounts" />
        <StatCard label={ar ? 'الحملات' : 'Campaigns'} value={campaigns === null ? '—' : campaigns.toLocaleString('en-US')} tone="neutral" dot testid="hub-kpi-campaigns" />
        <StatCard label={ar ? 'إنفاق 30 يومًا' : '30-day spend'} value={<span dir="ltr" data-testid="hub-kpi-spend-figure" data-withheld={reading?.withheld ? 'true' : 'false'} data-excluded={reading?.excluded ?? 0}>{reading === null ? '—' : reading.text}</span>} exact={reading?.exact ?? undefined} hint={spendMark} tone="neutral" dot testid="hub-kpi-spend" />
        <StatCard label={ar ? 'تحتاج إجراء' : 'Need action'} value={attention.toLocaleString('en-US')} tone={attention > 0 ? 'danger' : 'success'} dot testid="hub-kpi-attention" />
      </StatGrid>
    </section>
  )
}
