import { canonicalPlatform } from '@/lib/platforms'
import { ctrBands, FLOORS, PATH_KEYS, reportedFigure, scoreFromRates, scorePath, type ContentScore } from './contentScore'

/**
 * CONTENT-GROUP-AGGREGATE-001 — Owner 2026-12-02 («كيف أداء مقاطع أبو بلال؟» — في كل المنصات).
 *
 * One piece of content runs as several ads: one per platform, sometimes several cuts. This reads them as one thing:
 * the figures added up, and the same scorecard (`scoreFromRates`) graded on rates taken from those sums.
 *
 * ## Which ads are one content
 *
 * Automatically by the ad's name. The agency names every ad «date ــ product ــ creator [ــ placement]», with «ــ» as the
 * separator, and keeps the name the same on every platform. The creator segment (the third) is the content's key; a
 * delivery prefix the platforms make us write («UGC», «Spark», «Paid Partnership») is not part of who made it. A name
 * without that shape has no key and joins no group. A person can still pick any ads by hand.
 *
 * ## Why rates come from paired sums
 *
 * A ratio is never averaged: 13% on 3,800 views and 6% on 42,000 views is not 9.5%. Each rate divides the sum of its
 * numerator by the sum of its denominator over the ads that report BOTH — TikTok sends no half-watched count, so its
 * views stay out of «كمّلوا نصّه» while they still count for «شدّ الانتباه».
 */
type Bag = Record<string, unknown>

const SEP = 'ــ'
const DELIVERY_PREFIX = /^(?:paid\s+partnership|partnership|spark\s+ads?|spark|ugc)\s+/i

const normalise = (s: string) =>
  s
    .replace(/[ً-ْـ]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/** The content an ad belongs to, from its name; null when the name does not follow «date ــ product ــ creator». */
export function contentKeyOf(name: string | null | undefined): { key: string; label: string } | null {
  if (!name) return null
  const parts = name.split(SEP).map((p) => p.trim())
  if (parts.length < 3) return null
  const label = parts[2]!.replace(DELIVERY_PREFIX, '').trim()
  if (label.length < 2) return null

  return { key: normalise(label), label }
}

export interface ContentGroup<T> {
  key: string
  label: string
  items: T[]
  providers: string[]
}

const spendOf = (bag: Bag): number => {
  const v = reportedFigure(flat(bag), 'spend')

  return v ?? 0
}

/** A report row nests its figures under `metrics`; the library's card does too. Either reads flat here. */
export function flat(input: Bag): Bag {
  return typeof input.metrics === 'object' && input.metrics !== null ? { ...input, ...(input.metrics as Bag) } : input
}

/** Ads sharing a content key, two or more to a group, the group that spent most first. */
export function groupByContent<T extends Bag>(items: T[]): ContentGroup<T>[] {
  const map = new Map<string, ContentGroup<T>>()
  for (const item of items) {
    const id = contentKeyOf(typeof item.name === 'string' ? item.name : null)
    if (!id) continue
    const g = map.get(id.key) ?? { key: id.key, label: id.label, items: [], providers: [] }
    g.items.push(item)
    const p = typeof item.provider === 'string' ? canonicalPlatform(item.provider) : null
    if (p && !g.providers.includes(p)) g.providers.push(p)
    map.set(id.key, g)
  }
  const total = (g: ContentGroup<T>) => g.items.reduce((a, i) => a + spendOf(i), 0)

  return [...map.values()].filter((g) => g.items.length >= 2).sort((a, b) => total(b) - total(a))
}

export interface GroupTotals {
  spend: number | null
  revenue: number | null
  orders: number | null
  impressions: number | null
  clicks: number | null
  leads: number | null
  roas: number | null
  cpa: number | null
  ctr: number | null
}

export interface GroupPlatform {
  provider: string
  ads: number
  spend: number | null
  revenue: number | null
  orders: number | null
  score: number | null
}

export interface GroupReading {
  score: ContentScore
  totals: GroupTotals
  platforms: GroupPlatform[]
  /** The ads whose spend or revenue could not be added (withheld for want of a rate) — the money then reads as partial. */
  partialMoney: boolean
}

/** One sum over the ads that report every key named, so a rate's numerator and denominator come from the same ads. */
function paired(bags: Bag[], keys: string[], valid?: (v: number[]) => boolean): number[] | null {
  const sums = keys.map(() => 0)
  let any = false
  for (const b of bags) {
    const vals = keys.map((k) => reportedFigure(b, k))
    if (vals.some((v) => v === null)) continue
    if (valid && !valid(vals as number[])) continue
    vals.forEach((v, i) => { sums[i]! += v as number })
    any = true
  }

  return any ? sums : null
}

const ordersOf = (b: Bag): number | null => reportedFigure(b, 'purchases') ?? reportedFigure(b, 'orders')

function sumOf(bags: Bag[], read: (b: Bag) => number | null): number | null {
  let total: number | null = null
  for (const b of bags) {
    const v = read(b)
    if (v !== null) total = (total ?? 0) + v
  }

  return total
}

/** The scorecard for a set of ads read as one content: the same criteria, bands, floors and points as one ad. */
export function scoreGroup(input: Bag[]): ContentScore {
  const bags = input.map(flat)
  const objectives = [...new Set(bags.map((b) => (typeof b.objective === 'string' ? b.objective : '')))]
  const pathBag: Bag = {
    objective: objectives.length === 1 ? objectives[0] : '',
    leads: sumOf(bags, (b) => reportedFigure(b, 'leads')),
    purchases: sumOf(bags, (b) => reportedFigure(b, 'purchases')),
    orders: sumOf(bags, (b) => reportedFigure(b, 'orders')),
    add_to_cart: sumOf(bags, (b) => reportedFigure(b, 'add_to_cart')),
  }
  const keys = PATH_KEYS[scorePath(pathBag)]

  const impressions = sumOf(bags, (b) => reportedFigure(b, 'impressions'))
  const clicksSeen = sumOf(bags, (b) => reportedFigure(b, 'clicks'))
  const sufficient = impressions !== null ? impressions >= FLOORS.impressions : clicksSeen !== null && clicksSeen >= FLOORS.clicks

  const hook = paired(bags, ['video_views', 'impressions'], ([v, i]) => v! > 0 && v! <= i!)
  const hold = paired(bags, ['video_p50', 'video_views'], ([p, v]) => v! > 0 && p! <= v!)
  const completion = paired(bags, ['video_p100', 'video_views'], ([p, v]) => v! > 0 && p! <= v!)
  const ctr = paired(bags, ['clicks', 'impressions'], ([c, i]) => c! <= i!)
  const leadsPair = paired(bags, ['leads', 'clicks'], ([l, c]) => l! <= c!)
  const engagement = paired(bags, ['engagements', 'impressions'], ([e, i]) => e! > 0 && e! <= i!)

  let carts = 0
  let cartOrders = 0
  let cartSeen = false
  for (const b of bags) {
    const c = reportedFigure(b, 'add_to_cart')
    const o = ordersOf(b)
    if (c === null || o === null || o > c) continue
    carts += c
    cartOrders += o
    cartSeen = true
  }

  // Money only from ads whose spend AND revenue are whole: a withheld amount is never added as a zero.
  const whole = (b: Bag) => !(typeof b.spend_withheld_rows === 'number' && b.spend_withheld_rows > 0) && !(typeof b.revenue_withheld_rows === 'number' && b.revenue_withheld_rows > 0)
  const money = paired(bags.filter(whole), ['spend', 'revenue'])
  const orders = sumOf(bags, ordersOf)

  // Click-through is judged on each platform's own band, weighted by the impressions each one carries.
  let bandImp = 0
  let good = 0
  let ok = 0
  for (const b of bags) {
    const i = reportedFigure(b, 'impressions')
    if (i === null || i <= 0) continue
    const [g, o] = ctrBands(typeof b.provider === 'string' ? b.provider : null)
    good += g * i
    ok += o * i
    bandImp += i
  }
  const band: [number, number] = bandImp > 0 ? [good / bandImp, ok / bandImp] : ctrBands(typeof bags[0]?.provider === 'string' ? (bags[0].provider as string) : null)

  return scoreFromRates({
    hook: hook ? hook[0]! / hook[1]! : null,
    hold: hold ? hold[0]! / hold[1]! : null,
    completion: completion ? completion[0]! / completion[1]! : null,
    ctr: ctr && ctr[0]! >= FLOORS.clicks ? ctr[0]! / ctr[1]! : null,
    cart_order: cartSeen && carts >= FLOORS.carts ? cartOrders / carts : null,
    roas: money && money[0]! > 0 && orders !== null && orders >= FLOORS.orders ? money[1]! / money[0]! : null,
    click_lead: leadsPair && leadsPair[1]! >= FLOORS.clicks ? leadsPair[0]! / leadsPair[1]! : null,
    engagement: engagement ? engagement[0]! / engagement[1]! : null,
  }, keys, band, sufficient)
}

/** The group's figures, its scorecard and each platform's share. */
export function readGroup(input: Bag[]): GroupReading {
  const bags = input.map(flat)
  const whole = (b: Bag) => !(typeof b.spend_withheld_rows === 'number' && b.spend_withheld_rows > 0) && !(typeof b.revenue_withheld_rows === 'number' && b.revenue_withheld_rows > 0)
  const spend = sumOf(bags, (b) => reportedFigure(b, 'spend'))
  const revenue = sumOf(bags, (b) => reportedFigure(b, 'revenue'))
  const orders = sumOf(bags, ordersOf)
  const impressions = sumOf(bags, (b) => reportedFigure(b, 'impressions'))
  const clicks = sumOf(bags, (b) => reportedFigure(b, 'clicks'))
  const leads = sumOf(bags, (b) => reportedFigure(b, 'leads'))
  const money = paired(bags.filter(whole), ['spend', 'revenue'])
  const ctrPair = paired(bags, ['clicks', 'impressions'])

  const byProvider = new Map<string, Bag[]>()
  for (const b of bags) {
    const p = typeof b.provider === 'string' ? canonicalPlatform(b.provider) ?? b.provider : 'other'
    byProvider.set(p, [...(byProvider.get(p) ?? []), b])
  }
  const platforms = [...byProvider.entries()].map(([provider, list]) => ({
    provider,
    ads: list.length,
    spend: sumOf(list, (b) => reportedFigure(b, 'spend')),
    revenue: sumOf(list, (b) => reportedFigure(b, 'revenue')),
    orders: sumOf(list, ordersOf),
    score: scoreGroup(list).score,
  })).sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0))

  return {
    score: scoreGroup(bags),
    totals: {
      spend,
      revenue,
      orders,
      impressions,
      clicks,
      leads,
      roas: money && money[0]! > 0 ? money[1]! / money[0]! : null,
      cpa: spend !== null && orders !== null && orders > 0 ? spend / orders : null,
      ctr: ctrPair && ctrPair[1]! > 0 ? ctrPair[0]! / ctrPair[1]! : null,
    },
    platforms,
    partialMoney: bags.some((b) => !whole(b)),
  }
}
