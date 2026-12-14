import type { Piece, StatKey } from './ContentPopup'

/**
 * CREATOR-ANALYSIS-001 — a post judged only against figures that are truly comparable with it.
 *
 * The rules, so nothing on screen says more than was measured:
 * - compared with the same creator's posts on the SAME platform, never across platforms;
 * - «usual» is the middle value of at least three posts carrying that figure; fewer, and nothing is judged;
 * - a post younger than a week is not judged on views, which are still arriving;
 * - a figure the platform did not give is absent, never zero.
 * 50 on the ring is exactly usual.
 */
export type Tone = 'good' | 'fair' | 'low'
export type MeasureKey = 'views' | 'watch' | 'likes' | 'comments' | 'shares'
export interface Measure { key: MeasureKey; value: number; usual: number; ratio: number; tone: Tone; count: number | null; views: number | null; posts: number }

export const SETTLED_DAYS = 7

const num = (p: Piece, k: StatKey): number | null => p.stats[k] ?? null

const COUNT: Partial<Record<MeasureKey, StatKey>> = { likes: 'likes', comments: 'comments', shares: 'shares' }

export function read(p: Piece, key: MeasureKey): number | null {
  if (key === 'views') return num(p, 'views')
  if (key === 'watch') return num(p, 'watch')
  const views = num(p, 'views')
  const part = num(p, COUNT[key] as StatKey)

  return views && part !== null ? (part / views) * 100 : null
}

export const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)

  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export const toneOf = (ratio: number): Tone => (ratio >= 1.1 ? 'good' : ratio >= 0.9 ? 'fair' : 'low')

export const isNew = (p: Piece, now = Date.now()): boolean => p.published_at !== null && now - new Date(p.published_at).getTime() < SETTLED_DAYS * 86_400_000

export function judge(piece: Piece, all: Piece[]): { score: number; measures: Measure[] } | null {
  const same = all.filter((p) => p.provider === piece.provider)
  const measures = (['views', 'watch', 'likes', 'comments', 'shares'] as const).flatMap((key): Measure[] => {
    if (key === 'views' && isNew(piece)) return []
    const value = read(piece, key)
    // Views of posts still filling up would drag «usual» down, so only settled ones make it.
    const known = same.filter((p) => key !== 'views' || !isNew(p)).map((p) => read(p, key)).filter((v): v is number => v !== null)
    if (value === null || known.length < 3) return []
    const usual = median(known)
    if (usual <= 0) return []
    const counted = COUNT[key]

    return [{ key, value, usual, ratio: value / usual, tone: toneOf(value / usual), count: counted ? num(piece, counted) : null, views: num(piece, 'views'), posts: known.length }]
  })
  if (measures.length === 0) return null
  const mean = measures.reduce((sum, m) => sum + Math.min(2, m.ratio), 0) / measures.length

  return { score: Math.round(mean * 50), measures }
}
