import { create } from 'zustand'

/**
 * SESSION-ENDED-001 — Owner 2026-12-22: when a session lapsed the page showed red boxes one by one, each asking to retry.
 *
 * The first answer that says «you are no longer signed in» to a tab that WAS signed in raises one dialog above everything,
 * with one way back: sign in and return to the same page. A guest's 401 (the sign-in page probing who it is) raises
 * nothing, which is why the client only marks this when the tab believed itself signed in.
 */
interface SessionEndedState {
  ended: boolean
  mark: () => void
  clear: () => void
}

export const useSessionEnded = create<SessionEndedState>()((set) => ({
  ended: false,
  mark: () => set({ ended: true }),
  clear: () => set({ ended: false }),
}))

/** Answers that are about signing in, where a 401 is the expected «not yet» and never a lapsed session. */
export function isAuthProbe(url: string | undefined): boolean {
  if (!url) return false
  const path = url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/api\/v1/, '')
  return /^\/?(auth|login|logout|register|sanctum|password|two-factor\/challenge|me\/memberships)(\/|\?|$)/.test(path)
}

/**
 * A 401 that still means «signed in, one more step»: a second-step challenge (`two_factor_required`) or a shared report's
 * own password (`password_required`). Neither is a lapsed session, and a shared link may be opened while signed in.
 */
export function isStepUp(url: string | undefined, body: unknown): boolean {
  const path = (url ?? '').replace(/^https?:\/\/[^/]+/, '').replace(/^\/api\/v1/, '')
  if (/^\/?reports\/shared\//.test(path)) return true
  if (body === null || typeof body !== 'object') return false
  const b = body as { meta?: Record<string, unknown>; errors?: Record<string, unknown>; data?: Record<string, unknown> }
  return Boolean(b.meta?.two_factor_required ?? b.data?.two_factor_required ?? b.errors?.two_factor_required ?? b.errors?.password_required)
}

/** Where to come back after signing in: the page the person was on, never an auth page (`safeRedirect` checks it again). */
export function signInAgainHref(location: { pathname: string; search: string } = window.location): string {
  const back = `${location.pathname}${location.search}`
  return `/login?redirect=${encodeURIComponent(back)}`
}
