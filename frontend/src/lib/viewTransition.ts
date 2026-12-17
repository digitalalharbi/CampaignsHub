import { resolvePath, type NavigateOptions, type To } from 'react-router-dom'

/**
 * UX-VIEW-TRANSITIONS-001 — Owner 2026-12-09: moving between pages is a short cross-fade, not a hard swap.
 *
 * React Router v7 runs a navigation inside `document.startViewTransition` when it is given `viewTransition: true`.
 * Passing that on every `<Link>` would mean touching hundreds of call sites, and the next link written by hand would
 * forget it, so the router's one `navigate` is wrapped instead: every link, redirect and `useNavigate` call goes
 * through it.
 *
 * Skipped, and the navigation is then exactly what it was before:
 *  - a browser without the API (Firefox before 144, older Safari);
 *  - `prefers-reduced-motion: reduce`;
 *  - a back/forward step (`navigate(-1)`), which the browser already animates itself on touch devices;
 *  - a caller that set `viewTransition` itself;
 *  - VIEW-TRANSITION-WEBKIT-001 — WebKit (Safari, and Playwright's WebKit). Nine of nine full-gate runs failed the same webkit shard on
 *    navigations that must complete after a click or a sign-in (a restore returning to the projects list, an operator carried to
 *    /agency/dashboard): the address stayed on the old page. A cross-fade that can hold a navigation is worse than no cross-fade, so
 *    WebKit navigates directly until its transitions are shown to be reliable here.
 *  - VIEW-TRANSITION-SAME-PAGE-001 — a navigation that stays on the same page (only its query or hash changes). A
 *    filter, a tab, the period written back into the address, a drawer's `?project=` are not page changes. While a
 *    transition runs the browser sends every click to the document root, so cross-fading the whole page for each of
 *    them dropped the next click for 0.2s — the bell drawer, the content «pick» button and the rail toggle in the e2e
 *    gate, right after the dashboard wrote its period into the address.
 *  - VIEW-TRANSITION-REDIRECT-001 — a `replace` navigation. A redirect (`<Navigate replace>`, the old /ad-groups and /ads
 *    addresses landing on the campaigns page) runs inside the transition the click started; a second transition skipped
 *    the first and Chromium reported it as an uncaught «AbortError: Transition was skipped» on every switch.
 */
export function canAnimateNavigation(doc: Document = document, win: Window = window): boolean {
  if (typeof (doc as Document & { startViewTransition?: unknown }).startViewTransition !== 'function') return false
  if (typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  if (isWebKit(win)) return false

  return true
}

/** Safari and every browser built on WebKit's engine alone — not Chromium-based ones, whose user agent also says «Safari». */
export function isWebKit(win: Window = window): boolean {
  const ua = win.navigator?.userAgent ?? ''

  return /AppleWebKit/i.test(ua) && /Safari\//i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Android/i.test(ua)
}

type Navigate = (to: To | number | null, options?: NavigateOptions) => Promise<void>
type Located = { state?: { location?: { pathname?: string } } }

const trimmed = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, '') : path)

/** True when `to`, read from `from`, lands on the same pathname — only the query or the hash moves. */
export function staysOnPage(to: To, from: string): boolean {
  if (typeof to !== 'string' && (to.pathname === undefined || to.pathname === '')) return true

  return trimmed(resolvePath(to, from).pathname) === trimmed(from)
}

export function withViewTransition<T extends { navigate: unknown }>(router: T): T {
  const original = (router.navigate as Navigate).bind(router)
  const wrapped: Navigate = (to, options) => {
    if (typeof to === 'number' || to === null) return original(to, options)
    if (options?.viewTransition !== undefined || options?.replace === true || !canAnimateNavigation()) return original(to, options)
    const from = (router as Located).state?.location?.pathname
    if (from !== undefined && staysOnPage(to, from)) return original(to, options)

    return original(to, { ...options, viewTransition: true })
  }
  ;(router as { navigate: unknown }).navigate = wrapped
  ignoreSkippedTransitions()

  return router
}

/**
 * A transition the browser skipped (a second navigation, a hidden tab) rejects its promises with an AbortError that nothing
 * awaits. It is not a failure — the navigation itself completed — so it is not reported as one.
 */
export function isSkippedTransition(reason: unknown): boolean {
  if (typeof reason !== 'object' || reason === null) return false
  const { name, message } = reason as { name?: unknown; message?: unknown }

  return name === 'AbortError' && typeof message === 'string' && /transition was skipped/i.test(message)
}

let listening = false
function ignoreSkippedTransitions(win: Window | undefined = typeof window === 'undefined' ? undefined : window): void {
  if (listening || win === undefined) return
  listening = true
  win.addEventListener('unhandledrejection', (e) => { if (isSkippedTransition(e.reason)) e.preventDefault() })
}
