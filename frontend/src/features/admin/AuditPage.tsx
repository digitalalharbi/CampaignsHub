import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bot, CreditCard, DoorOpen, LogIn, Settings2, ShieldCheck, type LucideIcon } from 'lucide-react'
import { fetchAudit, type AuditCategory } from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'
import { InfoTip } from '@/components/fit/InfoTip'
import { Pager } from '@/components/fit/Pager'
import { fmtDateTime } from '@/lib/datetime'
import { relativeTime } from '@/features/projects/integrationsControl'
import { changePairs, consoleActionLabel, consoleKind, fold, type ConsoleKind, type Run } from './consoleWords'

/**
 * `/admin/audit` — the platform's own trail (ADMIN-001, OPS-002, ADMIN-AUDIT-002).
 *
 * Spans workspaces on purpose: a per-workspace view cannot show the thing most worth auditing, an action the platform owner took
 * ACROSS workspaces. Entries are immutable and newest first, with the reason as first-class text.
 *
 * ADMIN-AUDIT-002: the page printed each entry's code in English («mcp.tool.called» forty times in a row) with its change as
 * «tool: — → analytics_platforms · token_id: — → 88». Each row now says what happened in words, the change as short label–value
 * pairs without ids, and a run of the same action by the same person in the same workspace folds into one row with its count.
 * Sign-ins, connector calls and visits — most of the trail — are filters of their own, and the trail pages past its first fifty.
 */
const CATEGORIES: { key: AuditCategory | ''; ar: string; en: string }[] = [
  { key: '', ar: 'الكل', en: 'All' },
  { key: 'subscriptions', ar: 'الاشتراكات', en: 'Subscriptions' },
  { key: 'payments', ar: 'المدفوعات', en: 'Payments' },
  { key: 'approvals', ar: 'الموافقات', en: 'Approvals' },
  { key: 'permissions', ar: 'الصلاحيات', en: 'Permissions' },
  { key: 'sign_in', ar: 'الدخول والأمان', en: 'Sign-ins' },
  { key: 'connector', ar: 'المحادثة', en: 'Connector' },
  { key: 'visits', ar: 'دخول المساحات', en: 'Visits' },
]

const KIND: Record<ConsoleKind, { icon: LucideIcon; tone: string }> = {
  visit: { icon: DoorOpen, tone: 'bg-brand-gold/15 text-brand-gold' },
  connector: { icon: Bot, tone: 'bg-brand-primary-soft text-brand-700' },
  signin: { icon: LogIn, tone: 'bg-surface-secondary text-text-secondary' },
  money: { icon: CreditCard, tone: 'bg-[var(--positive-background)] text-[var(--positive-foreground)]' },
  access: { icon: ShieldCheck, tone: 'bg-warning/10 text-warning' },
  change: { icon: Settings2, tone: 'bg-surface-secondary text-text-secondary' },
}

export function AuditPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const [category, setCategory] = useState<AuditCategory | ''>('')
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['admin', 'audit', category, page],
    queryFn: () => fetchAudit(category, page),
    placeholderData: keepPreviousData,
  })
  const total = query.data?.meta.total
  const perPage = query.data?.meta.per_page ?? 50
  const pages = total ? Math.ceil(total / perPage) : 1
  const runs = query.data ? fold(query.data.entries) : []
  const now = new Date()

  const choose = (key: AuditCategory | '') => {
    setCategory(key)
    setPage(1)
  }

  return (
    <div className="w-full">
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight text-text-primary sm:text-3xl">
          {ar ? 'السجلات والتدقيق' : 'Logs & audit'}
        </h1>
        {total !== undefined && (
          <Num data-testid="audit-total" className="tnum rounded-full bg-surface-secondary px-2.5 py-0.5 text-xs font-bold text-text-secondary">{total}</Num>
        )}
        <InfoTip
          label={ar ? 'عن السجل' : 'About the trail'}
          text={ar
            ? 'ما جرى على مستوى المنصة في كل المساحات، الأحدث أولًا. الإجراء المتكرر من الشخص نفسه في المساحة نفسها يُجمع في صف واحد.'
            : 'What happened at platform level in every workspace, newest first. One action repeated by the same person in the same workspace folds into one row.'}
        />
      </header>

      <div data-testid="audit-categories" className="mb-4 flex w-fit max-w-full flex-wrap items-center gap-1 rounded-2xl border border-border bg-surface-secondary p-1">
        {CATEGORIES.map((c) => {
          const on = category === c.key
          return (
            <button
              key={c.key || 'all'}
              type="button"
              data-testid={`audit-category-${c.key || 'all'}`}
              aria-pressed={on}
              onClick={() => choose(c.key)}
              className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-semibold transition-colors active:scale-95 ${
                on ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
              }`}
            >
              {ar ? c.ar : c.en}
            </button>
          )
        })}
      </div>

      {query.isPending && <div className="grid gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div>}

      {query.isError && (
        <ErrorState error={query.error} ar={ar} title={ar ? 'تعذّر تحميل السجل.' : 'The audit trail could not be loaded.'} onRetry={() => void query.refetch()} />
      )}

      {query.data && query.data.entries.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">
          {category === ''
            ? (ar ? 'لا إدخالات بعد.' : 'No entries yet.')
            : (ar ? 'لا إدخالات في هذا التصنيف. لم يحدث شيء منه بعد — وليس أن التصنيف معطّل.'
                  : 'No entries in this category. Nothing of this kind has happened yet — the filter is not broken.')}
        </p>
      )}

      {runs.length > 0 && (
        <>
          <ul data-testid="audit-entries" className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
            {runs.map((r) => <Row key={r.first.id} run={r} ar={ar} now={now} />)}
          </ul>
          <div className="mt-2">
            <Pager testid="audit-pager" page={page} pages={pages} onPage={setPage} total={total} ar={ar} hideWhenSingle />
          </div>
        </>
      )}
    </div>
  )
}

function Row({ run, ar, now }: { run: Run; ar: boolean; now: Date }) {
  const e = run.first
  const kind = KIND[consoleKind(e.action)]
  const Icon = kind.icon
  const pairs = merge(run, ar)
  const when = relativeTime(e.created_at, now, ar)

  return (
    <li data-testid={`audit-row-${e.id}`} className="flex items-start gap-3 px-3 py-2.5 sm:px-4">
      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${kind.tone}`} aria-hidden>
        <Icon size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-text-primary">
            <span className="truncate" title={e.action}>{consoleActionLabel(e.action, ar)}</span>
            {run.count > 1 && (
              <Num data-testid={`audit-count-${e.id}`} className="tnum shrink-0 rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-bold text-text-secondary">×{run.count}</Num>
            )}
          </p>
          {/*
            ADMIN-AUDIT-003 — the clock time beside «قبل …», and the first and last time of a folded run: Owner 2026-12-28 read a
            run of calls as yesterday's when «قبل ساعتين» was all the row said.
          */}
          <span data-testid={`audit-time-${e.id}`} className="shrink-0 text-xs text-text-muted">
            {when ?? '—'}
            {/* A separator, not a margin: the figure's own left to right isolate puts a start margin on the wrong side in Arabic. */}
            {e.created_at && <span aria-hidden className="mx-1">·</span>}
            {e.created_at && (
              <Num className="tnum text-text-secondary">
                {span(run, e.created_at)}
              </Num>
            )}
          </span>
        </div>
        {/*
          Who, and in whose workspace. A name where there is one; the workspace is simply omitted where it has since been deleted,
          rather than filled with «Unknown», which reads as a name and is not one. Unattended work has no actor: «النظام» says so.
        */}
        <p className="mt-0.5 truncate text-xs text-text-muted">
          <span className="font-semibold text-text-secondary">{e.user_name ?? (ar ? 'النظام' : 'The system')}</span>
          {e.tenant_name && <span> · {e.tenant_name}</span>}
          {e.via && (
            <span data-testid={`audit-via-${e.id}`} className="ms-1.5 rounded-full bg-brand-gold/15 px-2 py-0.5 text-[11px] font-semibold text-brand-gold">
              {ar ? `عبر ${e.via}` : `via ${e.via}`}
            </span>
          )}
        </p>
        {pairs.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {pairs.map((p) => (
              <span key={p.key} className="inline-flex max-w-full items-center gap-1 rounded-md bg-surface-secondary px-1.5 py-0.5 text-[11px] text-text-secondary">
                <span className="shrink-0 text-text-muted">{p.label}</span>
                <bdi className="truncate font-semibold">{p.text}</bdi>
              </span>
            ))}
          </div>
        )}
        {e.reason && (
          <p className="mt-1.5 rounded-lg bg-surface-secondary px-3 py-1.5 text-xs text-text-primary">
            {ar ? 'السبب: ' : 'Reason: '}{e.reason}
          </p>
        )}
      </div>
    </li>
  )
}

/** The clock time a row happened at, in the reader's own clock; the date too when it is not today. */
const clock = (iso: string | null) => {
  if (!iso) return ''
  const full = fmtDateTime(iso)
  const today = new Date().toLocaleDateString('en-CA')

  return full.startsWith(today) ? full.slice(today.length + 1) : full
}

/** A folded run's first and last time; once when both fall in the same minute. */
const span = (run: Run, newest: string | null) => {
  const last = clock(newest)
  const first = run.count > 1 ? clock(run.entries[run.count - 1].created_at) : ''

  return first !== '' && first !== last ? `${first} – ${last}` : last
}

/** A folded run shows each key once, with its distinct values — «الأداة: analytics_store، analytics_site، …». */
function merge(run: Run, ar: boolean) {
  const byKey = new Map<string, { key: string; label: string; texts: string[] }>()
  for (const e of run.entries) {
    for (const p of changePairs(e.before, e.after, ar)) {
      const slot = byKey.get(p.key) ?? { key: p.key, label: p.label, texts: [] }
      if (!slot.texts.includes(p.text)) slot.texts.push(p.text)
      byKey.set(p.key, slot)
    }
  }

  return [...byKey.values()].slice(0, 6).map((s) => ({
    key: s.key,
    label: s.label,
    text: s.texts.length > 3 ? `${s.texts.slice(0, 3).join(ar ? '، ' : ', ')} +${s.texts.length - 3}` : s.texts.join(ar ? '، ' : ', '),
  }))
}
