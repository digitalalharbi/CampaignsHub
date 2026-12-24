/**
 * REPORT-LINK-PREFETCH-001 — the shared link's description and identity, asked by `index.html` while the bundle downloads.
 *
 * Each answer is taken ONCE, and only for the token it was asked for: a password, a reload of the report or a second reader of
 * the same answer asks the server again, exactly as before. An answer that never came (no network, a refusal on branding) is
 * `null`, and the caller asks for itself.
 */
export type PrefetchedMeta = { status: number; envelope: unknown }

type Prefetched = {
  token: string
  meta?: Promise<PrefetchedMeta | null>
  branding?: Promise<unknown | null>
}

declare global {
  interface Window {
    __chShared?: Prefetched
  }
}

export function takePrefetched(token: string, part: 'meta'): Promise<PrefetchedMeta | null> | null
export function takePrefetched(token: string, part: 'branding'): Promise<unknown | null> | null
export function takePrefetched(token: string, part: 'meta' | 'branding'): Promise<unknown> | null {
  const pre = typeof window === 'undefined' ? undefined : window.__chShared
  if (!pre || pre.token !== token) return null
  const asked = pre[part]
  if (!asked) return null
  pre[part] = undefined

  return asked
}
