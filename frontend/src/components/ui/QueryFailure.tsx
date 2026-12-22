import { useEffect, useRef, useState } from 'react'
import { CloudOff, Hourglass, Lock, LogIn, RefreshCw, SearchX, ServerCrash, WifiOff } from 'lucide-react'
import { toApiError } from '@/lib/api/client'
import { signInAgainHref } from '@/stores/sessionEnded'

/**
 * AGENCY-PERMS — a failed load says WHICH failure it was.
 *
 * The defect this replaces: `TasksPage`, `ThreadsPage` and `TabMessages` each rendered one sentence
 * — «تعذّر تحميل المهام» — for a refusal, an expired session, a missing record and a dead server
 * alike. Three of those four are not failures at all, and the one that is is the only one a Retry
 * button helps. Reported as a bug three times over by an operator who was simply signed in as the
 * platform admin, who holds no tenant: the system was behaving correctly and describing itself as
 * broken.
 *
 * `toApiError` already carries the status and the server's own (translated) sentence. All that was
 * missing was a component that acts on them, so every surface answers the same four questions the
 * same way.
 */

/**
 * What kind of failure this was — chosen so each arm implies a DIFFERENT action.
 *
 * `permission` and `session` deliberately do not offer Retry: repeating a request that was refused
 * produces the same refusal, and a button that cannot work is worse than no button.
 */
export type FailureKind = 'permission' | 'session' | 'not_found' | 'retryable'

export function failureKind(error: unknown): FailureKind {
  const status = toApiError(error).status
  if (status === 403) return 'permission'
  if (status === 401 || status === 419) return 'session'
  if (status === 404) return 'not_found'
  return 'retryable'
}

const COPY = {
  ar: {
    permission: 'لا تملك صلاحية الاطلاع على هذا القسم',
    permission_hint: 'الوصول محدود بصلاحيات عضويتك. اطلب توسيعها ممن يدير الصلاحيات في مساحة العمل.',
    session: 'انتهت جلستك لحماية حسابك',
    session_hint: 'سجّل دخولك وترجع لنفس الصفحة. بياناتك المحفوظة كما هي.',
    sign_in: 'سجّل الدخول من جديد',
    not_found: 'العنصر المطلوب غير موجود',
    not_found_hint: 'ربما حُذف أو أنه خارج مساحة العمل الحالية.',
    retry: 'إعادة المحاولة',
    auto: (n: number) => `نعيد المحاولة تلقائيًا خلال ${n} ث`,
    no_context_hint: 'اختر عميلًا أو مشروعًا لعرض بياناته.',
  },
  en: {
    permission: 'You do not have access to this section',
    permission_hint: 'Access follows your membership’s permissions. Ask whoever manages permissions in this workspace to widen them.',
    session: 'Your session ended to protect your account',
    session_hint: 'Sign in and you return to this same page. Everything saved is as it was.',
    sign_in: 'Sign in again',
    not_found: 'That could not be found',
    not_found_hint: 'It may have been removed, or it belongs to a different workspace.',
    retry: 'Try again',
    auto: (n: number) => `Trying again by itself in ${n}s`,
    no_context_hint: 'Pick a client or a project to see its data.',
  },
} as const

/**
 * STATE-PANELS-001 — Owner 2026-12-22: the red «أعد المحاولة» box read as an alarm for a server that needed a moment. One calm
 * card for every state instead, in the product's identity: an icon in a soft disc of its tone, a short title, one sentence,
 * one action. Tones carry meaning — `brand` a way back (sign in), `amber` a passing fault, `neutral` a boundary — and none of
 * them is red: nothing here is the reader's mistake, and nothing of theirs was lost.
 */
export type PanelTone = 'brand' | 'amber' | 'neutral'

const TONE: Record<PanelTone, { disc: string; ring: string }> = {
  brand: { disc: 'bg-brand-500/12 text-brand-600', ring: 'ring-brand-500/25' },
  amber: { disc: 'bg-amber-500/12 text-amber-600 dark:text-amber-400', ring: 'ring-amber-500/25' },
  neutral: { disc: 'bg-surface-secondary text-text-secondary', ring: 'ring-border' },
}

export function StatePanel({
  icon, title, body, tone, action, note, testId, status,
}: {
  icon: React.ReactNode
  title: string
  body?: string
  tone: PanelTone
  action?: React.ReactNode
  /** A short line under the action — the countdown of an automatic retry. */
  note?: React.ReactNode
  testId: string
  /** The answer that led here, for anyone inspecting the page; a status number is no sentence for a reader. */
  status?: number
}) {
  const t = TONE[tone]
  return (
    <div
      role="status"
      data-testid={testId}
      data-tone={tone}
      data-http-status={status}
      className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-surface px-6 py-8 text-center"
    >
      <span className={`flex h-12 w-12 items-center justify-center rounded-full ring-1 ${t.disc} ${t.ring}`} aria-hidden>{icon}</span>
      <p className="mt-1 text-sm font-bold text-text-primary">{title}</p>
      {body ? <p className="max-w-sm text-xs leading-6 text-text-secondary">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
      {note ? <div className="text-[11px] text-text-muted">{note}</div> : null}
    </div>
  )
}

/** The icon of a passing fault, by what the client knows of it: no network, a slow answer, a server that failed. */
function faultIcon(kind: string | undefined, status: number | undefined): React.ReactNode {
  if (kind === 'offline') return <WifiOff size={22} />
  if (status === 408 || status === 504) return <Hourglass size={22} />
  if (status === 502 || status === 503) return <CloudOff size={22} />
  return <ServerCrash size={22} />
}

const AUTO_RETRY_SECONDS = 12

/**
 * A passing fault retries by itself once, after a visible countdown, and can be retried at once. A server that needs a
 * moment usually has it by then, so the reader does not have to know there was a fault at all.
 */
function RetryAction({ onRetry, ar }: { onRetry: () => void; ar: boolean }) {
  const c = ar ? COPY.ar : COPY.en
  // `null` once the one automatic try has run (or the reader pressed first): the countdown is said once, never looped.
  const [left, setLeft] = useState<number | null>(AUTO_RETRY_SECONDS)
  const retryRef = useRef(onRetry)
  retryRef.current = onRetry

  useEffect(() => {
    if (left === null) return
    if (left <= 0) {
      setLeft(null)
      retryRef.current()
      return
    }
    const id = window.setTimeout(() => setLeft((n) => (n === null ? null : n - 1)), 1000)
    return () => window.clearTimeout(id)
  }, [left])

  return (
    <>
      <button
        type="button"
        onClick={() => { setLeft(null); onRetry() }}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white hover:bg-brand-700"
      >
        <RefreshCw size={13} aria-hidden /> {c.retry}
      </button>
      {left !== null ? (
        <div className="mt-2 text-[11px] text-text-muted" data-testid="auto-retry" aria-live="polite">{c.auto(left)}</div>
      ) : null}
    </>
  )
}

/**
 * Render a load failure honestly.
 *
 * `fallbackTitle` is the surface's own sentence («تعذّر تحميل المهام») and is used ONLY on the
 * retryable arm — the one case where the surface really did fail to load. The refusal arms use the
 * server's own message when it sent one, because it knows which permission and which portal.
 */
export function QueryFailure({
  error, ar, onRetry, fallbackTitle, testId = 'query-failure',
}: {
  error: unknown
  ar: boolean
  onRetry?: () => void
  fallbackTitle: string
  testId?: string
}) {
  const c = ar ? COPY.ar : COPY.en
  const api = toApiError(error)
  const kind = failureKind(error)

  if (kind === 'permission') {
    return (
      <StatePanel
        testId={`${testId}-permission`}
        tone="neutral"
        status={api.status}
        icon={<Lock size={22} />}
        title={c.permission}
        // The server's sentence names the actual boundary (a portal that is off, a client outside
        // scope). Our own line is the fallback for a bare `abort(403)`.
        body={api.message || c.permission_hint}
      />
    )
  }

  if (kind === 'session') {
    return (
      <StatePanel
        testId={`${testId}-session`}
        tone="brand"
        status={api.status}
        icon={<LogIn size={22} />}
        title={c.session}
        body={c.session_hint}
        action={
          // SESSION-ENDED-001 — back to this same page after signing in (`safeRedirect` refuses anything outside the app).
          <a href={signInAgainHref()} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white hover:bg-brand-700">
            <LogIn size={13} aria-hidden /> {c.sign_in}
          </a>
        }
      />
    )
  }

  if (kind === 'not_found') {
    return (
      <StatePanel
        testId={`${testId}-not-found`}
        tone="neutral"
        status={api.status}
        icon={<SearchX size={22} />}
        title={c.not_found}
        body={c.not_found_hint}
      />
    )
  }

  return (
    <StatePanel
      testId={`${testId}-retryable`}
      tone="amber"
      status={api.status}
      icon={faultIcon(api.kind, api.status)}
      title={fallbackTitle}
      body={api.message}
      action={onRetry ? <RetryAction onRetry={onRetry} ar={ar} /> : undefined}
    />
  )
}

/**
 * Nothing is selected yet — guidance, not an error (AGENCY-PERMS acceptance case 7).
 *
 * A page that needs a client or a project and has neither has not failed; it has not been told what
 * to show. Rendering it as a red error box sends somebody to support over a dropdown they have not
 * touched.
 */
export function NoContextGuidance({ ar, title, testId = 'no-context' }: { ar: boolean; title: string; testId?: string }) {
  const c = ar ? COPY.ar : COPY.en
  return (
    <StatePanel
      testId={testId}
      tone="neutral"
      icon={<SearchX size={22} />}
      title={title}
      body={c.no_context_hint}
    />
  )
}
