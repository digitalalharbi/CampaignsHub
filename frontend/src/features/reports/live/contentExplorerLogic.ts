import { useMemo, useState } from 'react'
import { canonicalPlatform, platformLabel } from '@/lib/platforms'
import type { ReportAd } from '../ReportAdsSection'
import type { LivePayload } from '../api'
import { carries } from '../chosenFigures'

/**
 * CONTENT-EXPLORER-001 — search, order, filters and the reading of «كل المحتوى» on a live link.
 *
 * Pure and generic: nothing here names a client, a product or a platform. The product is read from the agency's own naming
 * style (date ــ product ــ creator ــ format), so a workspace that names its ads differently simply has no product chips.
 * Every figure is read from the row the link already carries; a figure the row lacks is absent, never zero.
 */

export type MetricKey = 'spend' | 'conversions' | 'roas' | 'cpa' | 'impressions' | 'clicks' | 'ctr' | 'results'

/** What the order list offers (Owner 2026-12-15): spend, orders, return, impressions, clicks — always from the highest. */
export const METRIC_KEYS: readonly MetricKey[] = ['spend', 'conversions', 'roas', 'impressions', 'clicks']

/** CONTENT-SORT-OBJECTIVE-001 — what the order list offers where every campaign in the report is lead generation. */
export const LEAD_METRIC_KEYS: readonly MetricKey[] = ['spend', 'results', 'impressions', 'clicks']

/**
 * CONTENT-SORT-OBJECTIVE-001 (Owner 2026-12-15) — the order list follows the report's objective. A lead-generation report has no
 * orders and no return, so «العائد» is not offered there, and the form completions the landing page records as a purchase are not called orders: its one
 * figure is «النتائج», exactly as the content card prints it (native form leads plus landing-page completions). The server states the objective only where every campaign in scope agrees (`result_kind`), so a mixed or sales
 * report keeps the list it had.
 */
export function sortKeysFor(payload: LivePayload, rows: ReportAd[]): MetricKey[] {
  const has = (k: MetricKey) => rows.some((r) => metricOf(r, k) !== null)
  if (payload.result_kind?.kind === 'leads') {
    return LEAD_METRIC_KEYS.filter((k) => (k === 'results' ? has(k) : carries(payload.totals, k) && has(k)))
  }

  return METRIC_KEYS.filter((k) => carries(payload.totals, k) && has(k))
}

/** For a cost, the lower figure is the better one, so its first press orders from the cheapest. */
export const firstDirection = (key: MetricKey): 'asc' | 'desc' => (key === 'cpa' ? 'asc' : 'desc')

export type SortState = { key: MetricKey; dir: 'asc' | 'desc' }

export type PresetKey = 'best_return' | 'most_orders' | 'scale' | 'waste'

/** The only reading of a figure: a finite number, or nothing. */
export function metricOf(c: ReportAd, key: MetricKey): number | null {
  if (key === 'results') return resultOf(c)
  const v = (c as Record<string, unknown>)[key]

  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * The content's result, the one its card prints under «النتائج»: the server's verified result where the link defines one (the form's
 * leads, or the landing page's completions), else the ad's own reported leads. Absent stays null, never zero.
 */
function resultOf(c: ReportAd): number | null {
  const row = c as Record<string, unknown>
  const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  if (row.verified_result !== undefined) return finite((row.verified_result as { value?: unknown } | null)?.value)
  const reported = row.reported as Record<string, boolean> | undefined
  if (reported && reported.leads === false) return null

  return finite(row.leads)
}

/** Arabic and Latin compare alike: no marks, one alef, one yeh, one heh, Latin digits, lower case. */
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The product, from the second part of the agency's name («03Dec 2026ــ Ajwa 2 Maamoul 8 ــ Abu Bilal»). Digits separate the
 * products of a bundle, and a bundle reads as its own product («Ajwa + Maamoul»). A name that does not follow the style has
 * none, and is never guessed.
 */
export function productOf(name: string | null | undefined): string | null {
  if (!name) return null
  const parts = name.split(/\s*ـ+\s*/).map((p) => p.trim()).filter(Boolean)
  if (parts.length < 3) return null
  const items = parts[1]
    .split(/[0-9\u0660-\u0669]+/)
    .map((p) => p.replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  if (items.length === 0 || items.length > 3) return null
  const label = items.join(' + ')

  return label.length <= 40 ? label : null
}

export function searchRows(rows: ReportAd[], query: string): ReportAd[] {
  const tokens = normalizeText(query).split(' ').filter(Boolean)
  if (tokens.length === 0) return rows

  return rows.filter((c) => {
    // Content name and platform only (the platform by its key, its English and its Arabic name). The product is a guess from the naming style, so it is not searched.
    const hay = normalizeText(`${c.name ?? ''} ${c.provider ?? ''} ${platformLabel(c.provider, false)} ${platformLabel(c.provider, true)}`)

    return tokens.every((t) => hay.includes(t))
  })
}

export function sortRows(rows: ReportAd[], sort: SortState): ReportAd[] {
  const sign = sort.dir === 'asc' ? 1 : -1

  return [...rows].sort((a, b) => {
    const va = metricOf(a, sort.key)
    const vb = metricOf(b, sort.key)
    // A row with no figure for this column goes last in either direction, never ranked as a zero.
    if (va === null && vb === null) return 0
    if (va === null) return 1
    if (vb === null) return -1

    return (va - vb) * sign
  })
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)

  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)

  return s[Math.min(s.length - 1, Math.floor(p * s.length))]
}

/** A ready reading: how it orders and which rows it keeps. Thresholds come from the rows themselves, never from a constant. */
export function presetOf(key: PresetKey, rows: ReportAd[]): { sort: SortState; keep: (c: ReportAd) => boolean } {
  const spends = rows.map((c) => metricOf(c, 'spend')).filter((v): v is number => v !== null && v > 0)
  const returns = rows.map((c) => metricOf(c, 'roas')).filter((v): v is number => v !== null && v > 0)
  const midSpend = median(spends)
  const midReturn = median(returns)
  const total = spends.reduce((a, b) => a + b, 0)

  switch (key) {
    case 'best_return':
      // A tiny spend with a lucky return is not the best content: a row needs a fair share of the spend to be ranked.
      return { sort: { key: 'roas', dir: 'desc' }, keep: (c) => (metricOf(c, 'spend') ?? 0) >= total * 0.02 && metricOf(c, 'roas') !== null }
    case 'most_orders':
      return { sort: { key: 'conversions', dir: 'desc' }, keep: (c) => (metricOf(c, 'conversions') ?? 0) > 0 }
    case 'scale':
      return {
        sort: { key: 'roas', dir: 'desc' },
        keep: (c) => midSpend !== null && midReturn !== null && (metricOf(c, 'spend') ?? Infinity) <= midSpend && (metricOf(c, 'roas') ?? -1) >= midReturn,
      }
    case 'waste':
      return {
        sort: { key: 'spend', dir: 'desc' },
        keep: (c) => {
          const spend = metricOf(c, 'spend')
          if (spend === null || midSpend === null || spend < midSpend) return false
          const roas = metricOf(c, 'roas')
          const orders = metricOf(c, 'conversions')

          return (roas !== null && midReturn !== null && roas < midReturn) || orders === 0
        },
      }
  }
}

export type Reading = {
  spend: number | null
  orders: number | null
  roas: number | null
  costPerOrder: number | null
  count: number
  /** The share of the spend that the ten biggest spenders took; null when no spend is carried. */
  topTenShare: number | null
  byPlatform: { provider: string; spend: number | null; orders: number | null; spendShare: number | null; ordersShare: number | null }[]
  top: { name: string; value: number }[]
}

const sum = (values: (number | null)[]): number | null => {
  const real = values.filter((v): v is number => v !== null)

  return real.length === 0 ? null : real.reduce((a, b) => a + b, 0)
}

/** What the rows on screen add up to. A total is built only from rows that carry the figure. */
export function readRows(rows: ReportAd[], by: MetricKey, ar: boolean): Reading {
  const spend = sum(rows.map((c) => metricOf(c, 'spend')))
  const orders = sum(rows.map((c) => metricOf(c, 'conversions')))
  // The return of the whole is revenue over spend, taken only across rows that carry both.
  const both = rows.filter((c) => metricOf(c, 'spend') !== null && metricOf(c, 'roas') !== null)
  const bothSpend = sum(both.map((c) => metricOf(c, 'spend')))
  const revenue = sum(both.map((c) => (metricOf(c, 'spend') as number) * (metricOf(c, 'roas') as number)))
  const roas = bothSpend !== null && bothSpend > 0 && revenue !== null ? revenue / bothSpend : null
  const withBoth = rows.filter((c) => metricOf(c, 'spend') !== null && metricOf(c, 'conversions') !== null)
  const ordersOfBoth = sum(withBoth.map((c) => metricOf(c, 'conversions')))
  const spendOfBoth = sum(withBoth.map((c) => metricOf(c, 'spend')))
  const costPerOrder = ordersOfBoth !== null && ordersOfBoth > 0 && spendOfBoth !== null ? spendOfBoth / ordersOfBoth : null

  const spenders = rows.map((c) => metricOf(c, 'spend')).filter((v): v is number => v !== null && v > 0).sort((a, b) => b - a)
  const spendTotal = spenders.reduce((a, b) => a + b, 0)
  const topTenShare = spendTotal > 0 ? spenders.slice(0, 10).reduce((a, b) => a + b, 0) / spendTotal : null

  const providers = [...new Set(rows.map((c) => c.provider).filter((p): p is string => !!p))]
  const byPlatform = providers
    .map((provider) => {
      const mine = rows.filter((c) => c.provider === provider)
      const s = sum(mine.map((c) => metricOf(c, 'spend')))
      const o = sum(mine.map((c) => metricOf(c, 'conversions')))

      return {
        provider,
        spend: s,
        orders: o,
        spendShare: s !== null && spend !== null && spend > 0 ? s / spend : null,
        ordersShare: o !== null && orders !== null && orders > 0 ? o / orders : null,
      }
    })
    .sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0))

  const top = sortRows(rows, { key: by, dir: firstDirection(by) })
    .map((c) => ({ name: c.name ?? (ar ? 'محتوى' : 'Content'), value: metricOf(c, by) }))
    .filter((r): r is { name: string; value: number } => r.value !== null)
    .slice(0, 5)

  return { spend, orders, roas, costPerOrder, count: rows.length, topTenShare, byPlatform, top }
}

export type ExplorerState = {
  query: string
  sort: SortState
  providers: string[]
  formats: string[]
  products: string[]
  preset: PresetKey | null
}

export const initial = (first: MetricKey): ExplorerState => ({ query: '', sort: { key: first, dir: 'desc' }, providers: [], formats: [], products: [], preset: null })

export const formatOf = (c: ReportAd): string | null => c.preview?.kind ?? null

/** Applies the state to the rows. Exported so the page and the tests read one definition of «what is on screen». */
export function applyExplorer(rows: ReportAd[], s: ExplorerState): ReportAd[] {
  let out = searchRows(rows, s.query)
  if (s.providers.length) out = out.filter((c) => c.provider !== null && c.provider !== undefined && s.providers.includes(canonicalPlatform(c.provider)))
  if (s.formats.length) out = out.filter((c) => { const f = formatOf(c); return f !== null && s.formats.includes(f) })
  if (s.products.length) out = out.filter((c) => { const p = productOf(c.name); return p !== null && s.products.includes(p) })
  if (s.preset) out = out.filter(presetOf(s.preset, rows).keep)

  return sortRows(out, s.sort)
}


export function useContentExplorer(rows: ReportAd[], available: MetricKey[]) {
  const first = available[0] ?? 'spend'
  const [state, setState] = useState<ExplorerState>(() => initial(first))
  const visible = useMemo(() => applyExplorer(rows, state), [rows, state])

  return { state, setState, visible }
}

