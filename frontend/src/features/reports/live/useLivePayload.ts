import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchLiveShared, type LivePayload } from '../api'

/**
 * One live request, and the states a reader must never see collapsed into one.
 *
 * - `pending`  no answer yet and nothing to show — a skeleton.
 * - `failed`   refused or broken, and nothing was ever shown — a truthful refusal.
 * - `ready`    figures on screen. A refresh keeps them there, dimmed, rather than blanking them; and a
 *              refresh that FAILS keeps them too and says so, because figures already shown are still
 *              true of the moment they were computed.
 *
 * Found three times in this repository in one day: a pending request and a failed one rendered the
 * same thing. Here they are different values of one field, so a view cannot confuse them without
 * writing the confusion down.
 *
 * A request counter keeps a slow answer from overwriting a fast one: «7 days» then «90 days» must never
 * leave the 7-day figures under a 90-day label.
 */
export type LiveLoad =
  | { state: 'pending' }
  | { state: 'failed'; message: string; status: number }
  | { state: 'ready'; payload: LivePayload; refreshing: boolean; refreshError: string | null; computedAt: Date }

export const isoDaysAgo = (days: number, now = new Date()) => {
  const d = new Date(now)
  d.setDate(d.getDate() - days + 1)
  return d.toISOString().slice(0, 10)
}

/**
 * REPORT-ROLLING-FROM-START-001 — Owner 2026-12-01 («اضبط هذا التقرير تلقائي من 25 اكتوبر يتحدث تلقائي»), following
 * SHARE-CARD-START-DATE-001: a ROLLING link that states its own start opens on that start through today, on every view,
 * the way its share card reads («25 أكتوبر 2026 – يتحدث عند كل فتح»). The last-30-days opening cut the Nasel Riwaq link
 * to 2 November on the platforms, content and tables views while the summary a client had widened read 25 October.
 * No stated start, a start in the future, or a fixed link → null, and the caller keeps its own default.
 */
export const rollingOpening = (start: string | null | undefined, today = new Date().toISOString().slice(0, 10)): { from: string; to: string } | null => (
  typeof start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(start) && start <= today ? { from: start, to: today } : null
)

export function useLivePayload({
  token,
  secret,
  days,
  range = null,
  providers,
  enabled = true,
  failedMessage,
  refreshEveryMs,
}: {
  token: string
  secret?: string
  /** Null on a FIXED report: no rolling window is asked for, and the server answers with the saved dates. */
  days: number | null
  /** REPORT-DATE-PICKER-001 — a range chosen in the system's period picker; it wins over `days`. */
  range?: { from: string; to: string } | null
  providers: string[]
  enabled?: boolean
  failedMessage: string
  /**
   * Recompute on a clock while the page is VISIBLE — «live» for a client who leaves the link open.
   * A hidden tab asks nothing (a rationed public endpoint, and nobody is looking), and becoming
   * visible again after a long absence recomputes at once rather than showing hours-old figures.
   */
  refreshEveryMs?: number
}): { load: LiveLoad; reload: () => void } {
  const [load, setLoad] = useState<LiveLoad>({ state: 'pending' })
  const latest = useRef(0)
  /** LIVE-LOAD-RETRY-001 — whether figures were ever shown; only a first load retries. */
  const shown = useRef(false)
  const key = providers.join(',')
  const rangeFrom = range?.from ?? null
  const rangeTo = range?.to ?? null

  const run = useCallback(async () => {
    const ticket = ++latest.current
    setLoad((prev) => (prev.state === 'ready' ? { ...prev, refreshing: true, refreshError: null } : { state: 'pending' }))

    let status = 0
    let body: { data?: unknown; message?: string } = {}
    /*
     * LIVE-LOAD-RETRY-001 — Owner 2026-11-17: «عند فتح الرابط كرم النخيل لا يفتح». A client's FIRST open met a transient
     * failure (a deploy restarting the server, a gateway timing out on a cold computation) and was shown «تعذّر تحميل التقرير»
     * at once. A first load now tries three times, waiting 2s then 4s, before it says so — only on no answer or a server
     * error; a refusal (403/404/429) is said at once, and a refresh over figures already shown is never retried.
     */
    const attempts = shown.current ? 1 : 3
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
        if (ticket !== latest.current) return
      }
      try {
        const res = await fetchLiveShared(token, {
          ...(rangeFrom !== null && rangeTo !== null ? { from: rangeFrom, to: rangeTo } : days === null ? {} : { from: isoDaysAgo(days), to: new Date().toISOString().slice(0, 10) }),
          providers: key === '' ? [] : key.split(','),
          campaigns: [],
          password: secret,
        })
        status = res.status
        body = (res.envelope ?? {}) as typeof body
      } catch {
        status = 0
        body = {}
      }
      if (status !== 0 && status < 500) break
    }
    if (ticket !== latest.current) return

    if (status === 200 && body.data) {
      shown.current = true
      setLoad({ state: 'ready', payload: body.data as LivePayload, refreshing: false, refreshError: null, computedAt: new Date() })
      return
    }

    const message = body.message ?? failedMessage
    setLoad((prev) => (prev.state === 'ready'
      ? { ...prev, refreshing: false, refreshError: message }
      : { state: 'failed', message, status }))
  }, [token, secret, days, rangeFrom, rangeTo, key, failedMessage])

  useEffect(() => {
    if (enabled) void run()
  }, [run, enabled])

  const lastRun = useRef(0)
  useEffect(() => {
    lastRun.current = Date.now()
  }, [load])

  useEffect(() => {
    if (!enabled || !refreshEveryMs) return undefined

    const due = () => document.visibilityState === 'visible' && Date.now() - lastRun.current >= refreshEveryMs
    const tick = window.setInterval(() => { if (due()) void run() }, Math.min(refreshEveryMs, 60_000))
    const onVisible = () => { if (due()) void run() }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      window.clearInterval(tick)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled, refreshEveryMs, run])

  return { load, reload: () => void run() }
}
