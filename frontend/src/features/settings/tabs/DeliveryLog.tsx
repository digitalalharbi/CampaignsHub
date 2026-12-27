import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { Search, X } from 'lucide-react'
import { useDeliveryLog } from '../api'
import { summariseDeliveries, type DeliveryRow } from '../deliveryLog'
import { FAILURE_WORDS, deliveryName, stageWords } from '../deliveryWords'
import { Alert } from '@/components/ui/Alert'
import { Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'
import { Pager } from '@/components/fit/Pager'

/** SETTINGS-NOTIF-TEAM-001 — the log is read a page at a time: the full list ran past 6,000px. */
const PER_PAGE = 10
/** DELIVERY-LOG-FIT-001 — one line of the log and the pager under it, so a desktop page holds as many rows as fit the screen. */
const ROW_PX = 41
const MIN_ROWS = 4


/**
 * EMAIL-SETTINGS-DEPTH-001 — what actually left the building.
 *
 * The ledgers have recorded every attempt since they shipped, `useDeliveryLog` and
 * `summariseDeliveries` were written and tested, and nothing rendered them. A log nobody can open
 * answers no question at all — and the question it exists for is the one somebody asks with a client
 * on the phone saying they never see the report.
 *
 * It sits beside «Team notifications» rather than inside it because they answer different questions:
 * that one says who is SUBSCRIBED to what, this one says what was SENT. A team board showing
 * everyone correctly subscribed while nothing has left in a week is precisely the state this
 * distinguishes.
 *
 * Three counts, not one. «12 sent» cannot tell anyone the last four failed, and «0 failures» over an
 * empty log hides the strongest signal on the page behind a reassuring number — which is why
 * `everSent` is rendered as its own state rather than folded into zero.
 */
/** TEAM-MAIL-LOG-001 — nothing left because there was nothing to say, or it was already sent: not an attempt worth a row by default. */
const QUIET = new Set(['skipped', 'already_sent'])

const STATUS: Record<string, { ar: string; en: string; tone: string }> = {
  // EMAIL-DELIVERY-LEDGER-001 — the transport took it; nobody yet knows it arrived.
  sent: { ar: 'قبلها خادم البريد', en: 'Accepted by the mail server', tone: 'text-success' },
  failed: { ar: 'فشلت', en: 'Failed', tone: 'text-danger' },
  awaiting_provider_credentials: { ar: 'بانتظار مزوّد البريد', en: 'Awaiting mail provider', tone: 'text-warning' },
  awaiting_credentials: { ar: 'بانتظار مزوّد البريد', en: 'Awaiting mail provider', tone: 'text-warning' },
  suppressed: { ar: 'أُوقف إرسالها', en: 'Suppressed', tone: 'text-warning' },
  sandbox: { ar: 'وضع التجربة', en: 'Sandbox', tone: 'text-warning' },
  skipped: { ar: 'لم تُرسل — ما فيه ما يُرسل', en: 'Not sent — nothing to report', tone: 'text-text-muted' },
  held_for_review: { ar: 'بانتظار المراجعة', en: 'Held for review', tone: 'text-warning' },
}

/**
 * Why an attempt did not arrive, in words.
 *
 * The ledger stores a machine reason — `no_recipients`, `provider_refused`. Printed raw it tells a
 * reader which bucket it is in and nothing about what to do; where the product knows the sentence,
 * it says the sentence and keeps the code beside it for a support conversation.
 */
const REASONS: Record<string, { ar: string; en: string }> = {
  no_recipients: { ar: 'لا يوجد مستلمون مشتركون في هذا النوع.', en: 'Nobody is subscribed to this type.' },
  provider_refused: { ar: 'رفض مزوّد البريد الرسالة.', en: 'The mail provider refused the message.' },
  no_provider: { ar: 'لا يوجد مزوّد بريد مربوط.', en: 'No mail provider is wired.' },
  nothing_to_send: { ar: 'لا يوجد ما يُرسل في هذه الفترة.', en: 'There was nothing to send for that period.' },
}

export function DeliveryLog() {
  const ar = useUi((u) => u.locale) === 'ar'
  const { data, isLoading, isError, refetch } = useDeliveryLog()
  /*
   * TEAM-MAIL-LOG-001 — Owner 2026-11-28: «وش الإيميلات التي تصل للفريق، وهل هم داخلي أو خارجي». Who received what, filtered by
   * internal / external; by default the rows where nothing was sent because there was nothing to say (a quiet day, a period
   * already sent) are folded away — every real attempt, failures included, stays in view.
   */
  const [audience, setAudience] = useState<'all' | 'internal' | 'external'>('all')
  const [hideQuiet, setHideQuiet] = useState(true)
  // DELIVERY-LOG-SEARCH-001 — Owner 2026-12-02: «سجل الإرسال اضيف مربع بحث». One box over the recipient, the message and the project.
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  /*
   * DELIVERY-LOG-FIT-001 — on a desktop the page shows as many rows as fit under the list's top, so the log needs no
   * scroll; a phone keeps ten (it scrolls by nature). The list's top does not depend on how many rows it holds, so
   * measuring it cannot feed back on itself.
   */
  const [perPage, setPerPage] = useState(PER_PAGE)
  const [list, setList] = useState<HTMLUListElement | null>(null)
  const fit = useCallback(() => {
    if (!list || typeof window === 'undefined' || window.innerWidth < 768) { setPerPage(PER_PAGE); return }
    // How far the page runs past the screen (or falls short of it), in whole rows: every line under the list counts.
    const over = document.documentElement.scrollHeight - window.innerHeight
    setPerPage((n) => {
      const shown = list.children.length
      if (over > 0) return Math.max(MIN_ROWS, n - Math.ceil(over / ROW_PX))
      if (shown < n) return n
      return Math.min(PER_PAGE, n + Math.floor(-over / ROW_PX))
    })
  }, [list])
  useLayoutEffect(() => { fit() }, [fit, perPage])
  useEffect(() => { window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit) }, [fit])
  useEffect(() => { setPage(1) }, [audience, hideQuiet, query, perPage])

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-40" /></div>

  const all: DeliveryRow[] = data ?? []
  const summary = summariseDeliveries(all)
  const needle = query.trim().toLowerCase()
  const matches = (r: DeliveryRow): boolean => needle === ''
    || [r.recipient, r.label, r.kind, r.project, r.reason].some((v) => (v ?? '').toLowerCase().includes(needle))
  const rows = all.filter((r) => (audience === 'all' || (r.audience ?? 'internal') === audience) && (!hideQuiet || !QUIET.has(r.status)) && matches(r))

  const when = (iso: string): string => {
    const parsed = Date.parse(iso)
    if (Number.isNaN(parsed)) return iso

    /*
     * `ar-SA-u-nu-latn`, not `ar` — NUMBER-PRESENTATION-001.
     *
     * Bare `ar` renders Latin digits today, but by a CLDR default for the language-only tag rather
     * than by anything this code states: `ar-SA` and `ar-EG` both resolve to `arab` and would print
     * «١٥‏/٩‏/٢٠٢٦». Someone correcting this to the market's own regional tag — the obvious edit in a
     * Saudi product — would flip every timestamp in the delivery log to Arabic-Indic digits and
     * never touch a number. The other six call sites in this tree already pin the extension; this
     * one was the exception.
     */
    return new Date(parsed).toLocaleString(ar ? 'ar-SA-u-nu-latn' : 'en-GB', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
    })
  }

  return (
    /* The handle an acceptance test needs to ask whether this surface reaches a reader at all. */
    <div data-testid="delivery-log" role="region" aria-label={ar ? 'سجل الإرسال' : 'Delivery log'} className="rounded-2xl border border-border bg-surface p-3">

      {isError && (
        <div>
          <Alert severity="danger" title={ar ? 'تعذّر تحميل سجل الإرسال' : 'The delivery log could not be loaded'}>
            <button type="button" className="font-semibold underline" onClick={() => void refetch()}>
              {ar ? 'أعد المحاولة' : 'Try again'}
            </button>
          </Alert>
        </div>
      )}

      {/*
        Nothing sent is the strongest signal here, and it is not «no failures».

        A workspace expecting a daily digest whose log is empty has a problem that no count can
        express — every number on the page would be zero, and zero failures reads as health.
      */}
      {!isError && !summary.everSent && (
        <div>
          <Alert severity="warning" title={ar ? 'لم يُسجَّل أي إرسال بعد' : 'Nothing has been sent yet'}>
            {ar
              ? 'لا يعني هذا أن كل شيء يعمل — يعني أنه لم تُسجَّل أي محاولة. إن كنت تتوقع ملخصًا يوميًا، فهذه هي الإشارة.'
              : 'That is not "everything is working" — it is "no attempt has been recorded". If you expect a daily digest, this is the signal.'}
          </Alert>
        </div>
      )}

      {!isError && summary.everSent && (
        <>
          <div data-testid="delivery-filters" className="flex flex-wrap items-center gap-2">
            <label className="relative flex basis-full items-center sm:basis-auto sm:min-w-[10rem] sm:max-w-[16rem] sm:flex-1">
              <Search size={14} className="pointer-events-none absolute start-2.5 text-text-muted" aria-hidden />
              <input
                type="search"
                data-testid="delivery-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={ar ? 'ابحث بالمستلم أو الرسالة أو المشروع' : 'Search recipient, message or project'}
                aria-label={ar ? 'بحث في سجل الإرسال' : 'Search the delivery log'}
                className="h-9 w-full rounded-lg border border-border bg-surface ps-8 pe-8 text-text-primary placeholder:text-text-muted [@media(pointer:fine)]:!text-sm [&::-webkit-search-cancel-button]:appearance-none"
              />
              {query !== '' && (
                <button type="button" data-testid="delivery-search-clear" onClick={() => setQuery('')} aria-label={ar ? 'مسح البحث' : 'Clear search'} className="touch-exempt absolute end-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text-primary">
                  <X size={14} aria-hidden />
                </button>
              )}
            </label>
            {([
              ['all', ar ? 'الكل' : 'All'],
              ['internal', ar ? 'داخل المنصة' : 'Inside the platform'],
              ['external', ar ? 'خارج المنصة' : 'Outside the platform'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                data-testid={`delivery-audience-${key}`}
                aria-pressed={audience === key}
                onClick={() => setAudience(key)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${audience === key ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-border text-text-secondary'}`}
              >
                {label}
              </button>
            ))}
            <button type="button" data-testid="delivery-hide-quiet" aria-pressed={hideQuiet} onClick={() => setHideQuiet((v) => !v)}
              title={ar ? 'إخفاء ما لم يُرسل لعدم وجود بيانات' : 'Hide what was not sent for lack of data'}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${hideQuiet ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-border text-text-secondary'}`}>
              {ar ? 'إخفاء غير المُرسَل' : 'Hide unsent'}
            </button>
          </div>

          <ul ref={setList} className="mt-3 divide-y divide-border rounded-xl border border-border">
            {rows.slice((page - 1) * perPage, page * perPage).map((r, i) => {
              const status = r.state === 'delivered' || r.state === 'queued' || r.state === 'attempted'
                ? stageWords(r.state)
                : STATUS[r.status] ?? { ar: r.status, en: r.status, tone: 'text-text-muted' }
              const reason = r.failure_code ? (FAILURE_WORDS[r.failure_code] ?? FAILURE_WORDS.unknown) : (r.reason === null ? null : REASONS[r.reason] ?? null)

              return (
                <li
                  key={`${r.at}-${r.kind}-${r.recipient ?? ''}-${i}`}
                  data-testid={`delivery-row-${i}`}
                  className="px-3 py-2"
                >
                  {/* One line: what, for which project, to whom, when — then how it ended. */}
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:flex-nowrap">
                    <span className="flex min-w-0 flex-1 basis-full items-center gap-1 sm:basis-auto">
                      <span className="truncate font-semibold text-text-primary" title={r.kind}>{deliveryName(r, ar)}</span>
                      {r.project ? <span dir="auto" className="truncate text-text-secondary" title={r.project}>— {r.project}</span> : null}
                    </span>
                    {/* A digest row has no single recipient: it is one send per person, summarised. */}
                    <Num className="max-w-[14rem] truncate text-text-secondary">{r.recipient ?? (ar ? 'ملخّص' : 'digest')}</Num>
                    <Num className="shrink-0 text-text-muted">{when(r.at)}</Num>
                    {r.attempts > 1 && (
                      <span data-testid={`delivery-attempts-${i}`} className="shrink-0 text-text-muted">
                        {ar ? `${r.attempts} محاولات` : `${r.attempts} attempts`}
                      </span>
                    )}
                    {r.audience !== undefined && (
                      <span
                        data-testid={`delivery-audience-chip-${i}`}
                        className={`shrink-0 rounded-full px-2 py-0.5 font-semibold ${r.audience === 'external' ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}
                      >
                        {r.audience === 'external' ? (ar ? 'خارجي' : 'External') : (ar ? 'داخلي' : 'Internal')}
                      </span>
                    )}
                    <span className={`shrink-0 font-semibold ${status.tone}`}>{ar ? status.ar : status.en}</span>
                  </div>

                  {r.reason !== null && (
                    <p data-testid={`delivery-reason-${i}`} className="mt-1 text-xs text-text-secondary">
                      {reason === null ? null : <span>{ar ? reason.ar : reason.en} </span>}
                      <Num className="font-mono text-text-muted">{r.reason}</Num>
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* The three counts on the pager's line — the same figures, with no line of their own. */}
            <ul data-testid="delivery-summary" className="flex flex-wrap items-center gap-1.5">
              {([
                // «Accepted», not «sent»: the mail server took these, and that is all anybody knows yet.
                ['sent', ar ? 'قبلها خادم البريد' : 'Accepted by the mail server', summary.sent, 'text-text-primary'],
                ['failed', ar ? 'فشلت' : 'Failed', summary.failed, summary.failed > 0 ? 'text-danger' : 'text-text-muted'],
                ['blocked', ar ? 'بانتظار المزوّد' : 'Awaiting provider', summary.blocked, summary.blocked > 0 ? 'text-warning' : 'text-text-muted'],
              ] as const).map(([key, label, value, tone]) => (
                <li key={key} data-testid={`delivery-count-${key}`} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-secondary px-2.5 py-1 text-xs text-text-secondary">
                  {label}
                  <span className={`tnum font-extrabold ${tone}`}><Num>{value}</Num></span>
                </li>
              ))}
            </ul>
            {rows.length > perPage && (
              <div className="min-w-[12rem] flex-1">
                <Pager testid="delivery-pager" ar={ar} page={page} pages={Math.ceil(rows.length / perPage)} onPage={setPage} total={rows.length} compact />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
