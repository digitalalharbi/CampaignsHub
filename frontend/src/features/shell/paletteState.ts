import { create } from 'zustand'

/** Open state of the global command palette (NAV-PALETTE-001). */
interface PaletteState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
}

export const useCommandPalette = create<PaletteState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}))

export interface PaletteItem {
  id: string
  group: 'recent' | 'pages' | 'actions' | 'clients' | 'projects' | 'campaigns'
  label: string
  /** A second line: the client, the section, the status. */
  hint?: string
  /** Extra words the query may match without being shown. */
  keywords?: string
  run: () => void
}

/** Latin and Arabic text compared without case, tashkeel or the alef / ya / ta-marbuta variants people type loosely. */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim()
}

/** Every query word must appear; label hits outrank hint / keyword hits; an empty query keeps the given order. */
export function rank(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const words = normalise(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...items]
  const scored: Array<{ item: PaletteItem; score: number }> = []
  for (const item of items) {
    const label = normalise(item.label)
    const rest = normalise(`${item.hint ?? ''} ${item.keywords ?? ''}`)
    let score = 0
    let ok = true
    for (const w of words) {
      if (label.startsWith(w)) score += 4
      else if (label.includes(` ${w}`)) score += 3
      else if (label.includes(w)) score += 2
      else if (rest.includes(w)) score += 1
      else { ok = false; break }
    }
    if (ok) scored.push({ item, score })
  }

  return scored.sort((a, b) => b.score - a.score).map((s) => s.item)
}

/**
 * NAV-PALETTE-RECENT-001 — the last few things this person jumped to, shown first while the box is empty.
 *
 * Kept in this browser only (a light per-viewer convenience: it may come back empty and never blocks the box). Only ids are
 * stored; the entry is drawn from what the palette lists now, so a page or project the person can no longer open never appears.
 */
export const RECENT_KEY = 'ch-palette-recent'
export const RECENT_MAX = 5

export function readRecent(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY)
    const list: unknown = raw ? JSON.parse(raw) : []

    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

export function pushRecent(id: string): void {
  try {
    const next = [id, ...readRecent().filter((x) => x !== id)].slice(0, RECENT_MAX)
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    /* storage blocked: the box works, it just does not remember */
  }
}

/** The recent ids that are still offered, in the order they were used, as their own group. */
export function recentItems(items: readonly PaletteItem[], ids: readonly string[]): PaletteItem[] {
  const out: PaletteItem[] = []
  for (const id of ids) {
    const item = items.find((i) => i.id === id && i.group !== 'actions')
    if (item) out.push({ ...item, id: `r-${item.id}`, group: 'recent' })
  }

  return out
}
