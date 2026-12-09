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
 *  - VIEW-TRANSITION-SAME-PAGE-001 — a navigation that stays on the same page (only its query or hash changes). A
 *    filter, a tab, the period written back into the address, a drawer's `?project=` are not page changes. While a
 *    transition runs the browser sends every click to the document root, so cross-fading the whole page for each of
 *    them dropped the next click for 0.2s — the bell drawer, the content «pick» button and the rail toggle in the e2e
 *    gate, right after the dashboard wrote its period into the address.
 */
export function canAnimateNavigation(doc: Document = document, win: Window = window): boolean {
  if (typeof (doc as Document & { startViewTransition?: unknown }).startViewTransition !== 'function') return false
  if (typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches) return false

  return true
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
    if (options?.viewTransition !== undefined || !canAnimateNavigation()) return original(to, options)
    const from = (router as Located).state?.location?.pathname
    if (from !== undefined && staysOnPage(to, from)) return original(to, options)

    return original(to, { ...options, viewTransition: true })
  }
  ;(router as { navigate: unknown }).navigate = wrapped

  return router
}
