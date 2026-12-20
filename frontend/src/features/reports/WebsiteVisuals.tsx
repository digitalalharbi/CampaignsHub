import { useState, type ReactNode } from 'react'
import { AttributionBoard, boardInput, type DailyPoint } from '@/features/analytics/AttributionBoard'
import type { ThreeSourcesPayload } from '@/features/analytics/storeAnalyticsApi'
import { FunnelBoard } from '@/features/analytics/FunnelBoard'
import { ArrowDownRight, ArrowUpRight, CalendarDays, Check, Clock, EyeOff, Fingerprint, Keyboard, Megaphone, RefreshCw, Route, Search, Share2, ShoppingBag, Smartphone, Store, Tag, HelpCircle, Users, Layers, Scale, type LucideIcon } from 'lucide-react'
import { ShareTiles } from './ShareTiles'
import { ShareBoard } from './ShareBoard'
import { ShareRing, ShareStrip } from './CompactShares'
import { Num } from '@/components/ui/Num'
import { FixedPageTable } from '@/components/ui/FixedPageTable'
import { ProviderMark } from '@/components/ProviderMark'
import { providerLabel } from '@/features/campaigns/labels'
import { canonicalPlatform } from '@/lib/platforms'
import { hasFunnel, KpiSparkline } from '@/features/analytics/charts'
import { money, num, percent } from '@/features/analytics/format'

import { CHANNEL, DEVICE, donutRows, FUNNEL, KPI_LABEL, kpiText, productColumns, sessionColumns, UNPAID } from '@/features/analytics/ga4/Ga4StoreView'
import { ConfidenceChip, platformRows, type MatchRow } from '@/features/analytics/ga4/Ga4MatchBlock'
export { AttributionMatchBlock } from '@/features/analytics/ga4/Ga4MatchBlock'
import { ContributionBoard, type ContribMetric, type ContribRow } from '@/features/analytics/ContributionBoard'
import { platformColor } from '@/features/analytics/components'
import type { ClassificationRow, GapReasonsPayload, MatchPayload } from '@/features/analytics/ga4/matchTypes'
import type { StoreBreakdownMeta, StoreFunnelStep, StoreKpi, StoreProductRow, StoreSlice, StoreSessionRow, StoreTableKey, StoreTables } from '@/features/analytics/ga4/storeTypes'

/**
 * WEBSITE-VISUAL-001 (Owner 2026-11-22) — the report's «الموقع» reading, drawn instead of written.
 *
 * «تحويل البطاقات وتقليل الأبعاد إلى شكل إبداعي … بدون جانب نصي أبداً». Every part here is a picture of the server's own figures:
 * compact tiles, the gap as two aligned bars (what both sides agree on, then what each side adds), the platform-vs-website
 * comparison as paired bars per platform (the Thunder reading: the platform's count beside the measured one, with a neutral
 * direction mark, never a verdict), and every table as chips + bars with the table one click away.
 *
 * Nothing here adds a website figure to a platform's, and nothing names a cause the server did not measure.
 */
type L = { ar: string; en: string }
const tx = (l: L, ar: boolean) => (ar ? l.ar : l.en)

/* ───────────────────────────── compact tiles ───────────────────────────── */

/**
 * WEBSITE-VISUAL-002 (Owner 2026-11-22) — «الأرقام كثيرة … بطاقات رئيسية للزيارات ومعدل الارتداد وبطاقات ثانوية للتسويق والمبيعات»:
 * four large cards for the visit (with their trend), then two compact groups — sales, and the steps before it — each behind its icon.
 */
const PRIMARY = ['sessions', 'users_daily_sum', 'bounce_rate', 'engagement_rate']
const SALES = ['revenue', 'transactions', 'aov', 'conversion_rate']
const MARKETING = ['add_to_carts', 'checkouts', 'new_users', 'avg_session_seconds']
const LOWER_IS_BETTER = new Set(['bounce_rate'])
const TILE_COLOR: Record<string, string> = { bounce_rate: 'var(--warning)', engagement_rate: 'var(--info)' }

function Delta({ k, lower }: { k: StoreKpi; lower?: string[] }) {
  const c = k.change_pct
  if (c === null || c === undefined || Math.abs(c) < 0.0005) return null
  const good = (lower ? lower.includes(k.key) : LOWER_IS_BETTER.has(k.key)) ? c < 0 : c > 0
  const Icon = c > 0 ? ArrowUpRight : ArrowDownRight

  return (
    <span data-testid={`ga4-delta-${k.key}`} className={`tnum inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 text-xs font-bold ${good ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
      <Icon size={10} aria-hidden /><Num>{percent(Math.abs(c), 0)}</Num>
    </span>
  )
}

const value = (k: StoreKpi) => kpiText(k, k.current, k.kind === 'money' ? k.current_usd : undefined)

/**
 * STORE-MIRROR-001 — the same tiles for another source. The store tab passes its own keys, groups and labels and gets the
 * website's exact drawing; with no layout the tiles are the website's, unchanged.
 */
export interface TileLayout {
  primary: string[]
  groups: Array<{ key: string; icon: typeof ShoppingBag; color: string; label: L; keys: string[] }>
  labels: Record<string, L>
  lowerIsBetter?: string[]
  testId?: string
  ariaLabel?: L
}

export function CompactTiles({ kpis, ar, layout }: { kpis: StoreKpi[]; ar: boolean; layout?: TileLayout }) {
  const by = new Map(kpis.map((k) => [k.key, k]))
  const pick = (keys: string[]) => keys.map((k) => by.get(k)).filter((k): k is StoreKpi => k !== undefined)
  const labels = layout?.labels ?? KPI_LABEL
  const known = new Set(layout ? [...layout.primary, ...layout.groups.flatMap((g) => g.keys)] : [...PRIMARY, ...SALES, ...MARKETING])
  const primary = pick(layout?.primary ?? PRIMARY)
  const groups = (layout
    ? layout.groups.map((g) => ({ key: g.key, icon: g.icon, color: g.color, label: g.label, items: pick(g.keys) }))
    : [
      { key: 'sales', icon: ShoppingBag, color: 'var(--success)', label: { ar: 'المبيعات', en: 'Sales' }, items: pick(SALES) },
      { key: 'marketing', icon: Megaphone, color: 'var(--brand-600)', label: { ar: 'التسويق', en: 'Marketing' }, items: [...pick(MARKETING), ...kpis.filter((k) => !known.has(k.key))] },
    ]).filter((g) => g.items.length > 0)
  const lower = layout?.lowerIsBetter

  return (
    <section data-testid={layout?.testId ?? 'ga4-tiles'} data-layout="compact" aria-label={layout?.ariaLabel ? tx(layout.ariaLabel, ar) : (ar ? 'مؤشرات الموقع' : 'Website KPIs')} className="flex min-w-0 flex-col gap-2.5">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {primary.map((k) => (
          <div key={k.key} data-testid={`ga4-tile-${k.key}`} data-tier="primary" className="flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-2xl border border-border bg-surface px-4 pb-1 pt-3">
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-xs font-semibold text-text-muted">{tx(labels[k.key] ?? { ar: k.key, en: k.key }, ar)}</span>
              <Delta k={k} lower={lower} />
            </div>
            <span className="tnum truncate text-2xl font-extrabold leading-tight text-text-primary"><Num>{value(k)}</Num></span>
            {(k.trend?.length ?? 0) >= 2 ? <div className="-mx-4"><KpiSparkline points={(k.trend ?? []).map((p) => p.value)} height={36} color={TILE_COLOR[k.key]} /></div> : <div className="h-[36px]" />}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
        {groups.map((g) => (
          <div key={g.key} data-testid={`ga4-tiles-${g.key}`} className="flex min-w-0 items-stretch gap-2 rounded-2xl border border-border bg-surface p-2">
            <span title={tx(g.label, ar)} className="grid w-9 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in srgb, ${g.color} 14%, transparent)`, color: g.color }}><g.icon size={16} aria-hidden /></span>
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5 sm:grid-cols-4">
              {g.items.map((k) => (
                <div key={k.key} data-testid={`ga4-tile-${k.key}`} data-tier="secondary" className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-surface-secondary/60 px-2.5 py-2">
                  <span className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-semibold text-text-muted">{tx(labels[k.key] ?? { ar: k.key, en: k.key }, ar)}</span>
                    <Delta k={k} lower={lower} />
                  </span>
                  <span className="tnum truncate text-sm font-extrabold text-text-primary"><Num>{value(k)}</Num></span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/* ───────────────────────────── channels, devices, funnel ───────────────────────────── */

/**
 * WEBSITE-VISUAL-002 — «القنوات والأجهزة النصوص شكلها مزعج»: the two donuts and their word legends become aligned tiles — a channel
 * per tile with its icon, figure and share; a device per large icon with its share. Every figure is the server's; nothing is scaled.
 * A breakdown that runs over the visits says so in one chip (the sentence on hover), as the donut did.
 */
function Coverage({ testId, meta, ar }: { testId: string; meta?: StoreBreakdownMeta | null; ar: boolean }) {
  const over = meta?.over ?? 0
  if (!meta || (meta.unclassified <= 0 && over <= 0 && !(meta.days_total > 0 && meta.days_covered < meta.days_total))) return null

  return (
    <div data-testid={`${testId}-coverage`} className="flex flex-wrap gap-1.5">
      {meta.unclassified > 0 && <span className="tnum inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-bold text-warning"><HelpCircle size={10} aria-hidden />{ar ? 'غير مصنّف' : 'Unclassified'} <Num>{`${num(meta.unclassified)} · ${percent(meta.unclassified / (meta.total || 1), 0)}`}</Num></span>}
      {meta.days_total > 0 && meta.days_covered < meta.days_total && <span className="tnum inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-bold text-text-secondary"><CalendarDays size={10} aria-hidden /><Num>{`${meta.days_covered}/${meta.days_total}`}</Num></span>}
      {over > 0 && (
        <span data-testid={`${testId}-over`} title={ar ? 'التقارير تُحدَّث في أوقات مختلفة' : 'Reports refresh at different times'} className="tnum inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-bold text-text-secondary">
          <RefreshCw size={10} aria-hidden /><Num>{`+${num(over)}`}</Num>
        </span>
      )}
    </div>
  )
}

function Panel({ testId, title, icon, total, children, className = '', unit: Unit = Users }: { testId: string; title: string; icon: ReactNode; total?: number; children: ReactNode; className?: string; unit?: typeof Users }) {
  return (
    <section className={`flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-text-primary">{icon}{title}</h3>
        {total !== undefined && <span data-testid={`${testId}-total`} className="tnum inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-primary"><Unit size={12} aria-hidden /><Num>{num(total)}</Num></span>}
      </div>
      {children}
    </section>
  )
}

/** STORE-MIRROR-001 — the same panels for the store: its own titles, label maps and icons, the website's drawing. */
export interface AcquisitionLabels {
  channels: { title: L; icon: typeof Route; labels: Record<string, L> }
  devices: { title: L; icon: typeof Route; labels: Record<string, L> }
  funnel: { title: L; labels: Record<string, L> }
  unit?: typeof Users
}

/**
 * `part` draws one half on its own printed page (PDF-WEBSITE-FUNNEL-PAGE-001): `parts` the channels and devices, `funnel` the
 * website funnel alone, under the page's own heading. Without it the three sit together, as on the screen.
 */
export function AcquisitionVisual({ channels, devices, funnel, channelsMeta, devicesMeta, ar, labels, part, slide = false }: { channels: StoreSlice[] | null | undefined; devices: StoreSlice[] | null | undefined; funnel: StoreFunnelStep[]; channelsMeta?: StoreBreakdownMeta | null; devicesMeta?: StoreBreakdownMeta | null; ar: boolean; labels?: AcquisitionLabels; part?: 'parts' | 'funnel'; /** One deck page holds channels, devices and funnel together: paper shapes, held to the readable floor. */ slide?: boolean }) {
  const ch = channels ? donutRows(channels, labels?.channels.labels ?? CHANNEL, ar) : []
  const dv = devices ? donutRows(devices, labels?.devices.labels ?? DEVICE, ar) : []
  const ChIcon = labels?.channels.icon ?? Route
  const DvIcon = labels?.devices.icon ?? Smartphone
  const chTotal = ch.reduce((a, r) => a + r.value, 0)
  const dvTotal = dv.reduce((a, r) => a + r.value, 0)
  const funnelStages = funnel.map((s) => ({ stage: s.stage, label: tx((labels?.funnel.labels ?? FUNNEL)[s.stage] ?? { ar: s.stage, en: s.stage }, ar), count: s.count, step_rate: s.step_rate, cost_per: null, exceeds_previous: s.exceeds_previous }))
  const funnelChart = <FunnelBoard compact={slide && !part} title={labels ? tx(labels.funnel.title, ar) : (ar ? 'قمع الموقع' : 'Website funnel')} ar={ar} differLabel={ar ? 'تعريفات مختلفة' : 'Definitions differ'} stages={funnelStages} />

  if (part === 'funnel') {
    return hasFunnel(funnel) ? <section data-testid="ga4-funnel" className="min-w-0">{funnelChart}</section> : null
  }

  const paper = Boolean(part || slide)
  const Unit = labels?.unit ?? Users

  return (
    <div data-testid="ga4-acquisition" className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-5">
      {paper ? (
        <>
          <Panel testId="ga4-channels" title={labels ? tx(labels.channels.title, ar) : (ar ? 'القنوات' : 'Channels')} icon={<ChIcon size={15} aria-hidden />} unit={labels?.unit} total={ch.length ? chTotal : undefined} className="lg:col-span-3">
            {ch.length === 0 ? <span data-testid="ga4-channels-absent" className="text-xs text-text-muted">{ar ? 'غير متاح' : 'Unavailable'}</span> : (
              <div data-testid="ga4-channels" data-slices={ch.length} className="flex flex-col gap-2">
                <span className="sr-only"><Num>{num(chTotal)}</Num></span>
                {/* Paper (the deck page, `part`) keeps the compact strip: its page is held to a readable floor. */}
                <ShareStrip ar={ar} top={99} parts={ch.map((r) => ({ key: r.key, label: r.name, value: r.value }))} tileTestId={(k) => `ga4-channel-${k}`} />
                <Coverage testId="ga4-channels" meta={channelsMeta} ar={ar} />
              </div>
            )}
          </Panel>
          <Panel testId="ga4-devices" title={labels ? tx(labels.devices.title, ar) : (ar ? 'الأجهزة' : 'Devices')} icon={<DvIcon size={15} aria-hidden />} unit={labels?.unit} total={dv.length ? dvTotal : undefined} className="lg:col-span-2">
            {dv.length === 0 ? <span data-testid="ga4-devices-absent" className="text-xs text-text-muted">{ar ? 'غير متاح' : 'Unavailable'}</span> : (
              <div data-testid="ga4-devices" data-slices={dv.length} className="flex flex-col gap-3">
                <span className="sr-only"><Num>{num(dvTotal)}</Num></span>
                <ShareRing parts={dv.map((r) => ({ key: r.key, label: r.name, value: r.value }))} tileTestId={(k) => `ga4-device-${k}`} />
                <Coverage testId="ga4-devices" meta={devicesMeta} ar={ar} />
              </div>
            )}
          </Panel>
        </>
      ) : (
        /* SHARE-BARS-001 — channels and devices are ONE card: two ranked-bar columns side by side, never a ring and a table each. */
        <section data-testid="ga4-acquisition-split" className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4 lg:col-span-5">
          <div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-4 @container xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="flex min-w-0 flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-text-primary"><ChIcon size={15} aria-hidden />{labels ? tx(labels.channels.title, ar) : (ar ? 'القنوات' : 'Channels')}</h3>
                {ch.length > 0 && <span data-testid="ga4-channels-total" className="tnum inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-primary"><Unit size={12} aria-hidden /><Num>{num(chTotal)}</Num></span>}
              </div>
              {ch.length === 0 ? <span data-testid="ga4-channels-absent" className="text-xs text-text-muted">{ar ? 'غير متاح' : 'Unavailable'}</span> : (
                <div data-testid="ga4-channels" data-slices={ch.length} className="flex flex-col gap-2">
                  <span className="sr-only"><Num>{num(chTotal)}</Num></span>
                  <ShareBoard ar={ar} testId="ga4-channels-board" nameLabel={labels ? tx(labels.channels.title, ar) : (ar ? 'القناة' : 'Channel')} unitLabel={ar ? 'الزيارات' : 'Sessions'} parts={ch.map((r) => ({ key: r.key, label: r.name, value: r.value }))} rowTestId={(k) => `ga4-channel-${k}`} />
                  <Coverage testId="ga4-channels" meta={channelsMeta} ar={ar} />
                </div>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-2.5 xl:border-s xl:border-border xl:ps-6">
              <div className="flex items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-text-primary"><DvIcon size={15} aria-hidden />{labels ? tx(labels.devices.title, ar) : (ar ? 'الأجهزة' : 'Devices')}</h3>
                {dv.length > 0 && <span data-testid="ga4-devices-total" className="tnum inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-primary"><Unit size={12} aria-hidden /><Num>{num(dvTotal)}</Num></span>}
              </div>
              {dv.length === 0 ? <span data-testid="ga4-devices-absent" className="text-xs text-text-muted">{ar ? 'غير متاح' : 'Unavailable'}</span> : (
                <div data-testid="ga4-devices" data-slices={dv.length} className="flex flex-col gap-2">
                  <span className="sr-only"><Num>{num(dvTotal)}</Num></span>
                  <ShareBoard ar={ar} testId="ga4-devices-board" nameLabel={labels ? tx(labels.devices.title, ar) : (ar ? 'الجهاز' : 'Device')} unitLabel={ar ? 'الزيارات' : 'Sessions'} parts={dv.map((r) => ({ key: r.key, label: r.name, value: r.value }))} rowTestId={(k) => `ga4-device-${k}`} />
                  <Coverage testId="ga4-devices" meta={devicesMeta} ar={ar} />
                </div>
              )}
            </div>
          </div>
        </section>
      )}
      {part !== 'parts' && hasFunnel(funnel) && (
        <div className="lg:col-span-5" data-testid="ga4-funnel">{funnelChart}</div>
      )}
    </div>
  )
}

/* ───────────────────────────── the gap, as a picture ───────────────────────────── */

/** The parts of the gap, in neutral words and icons: how each side counts, never who is right. */
const PART: Record<string, { label: L; icon: typeof Clock; color: string }> = {
  attribution_rule: { label: { ar: 'نافذة المنصة', en: 'Platform window' }, icon: Clock, color: 'var(--brand-600)' },
  no_trace: { label: { ar: 'خارج قياس الموقع', en: 'Outside site tracking' }, icon: EyeOff, color: 'var(--purple)' },
  untagged_channel: { label: { ar: 'زيارة بلا وسم', en: 'Untagged visit' }, icon: Tag, color: 'var(--info)' },
  no_platform_trace: { label: { ar: 'مسار آخر', en: 'Another path' }, icon: Route, color: 'var(--warning)' },
  unexplained: { label: { ar: 'غير مفسَّر', en: 'Unexplained' }, icon: HelpCircle, color: 'var(--text-muted)' },
}
const SHARED_COLOR = 'var(--teal)'

interface Seg { key: string; value: number }

/**
 * The two bars: the platforms' count and the website's, each split into what both agree on (the same width, aligned) and what
 * that side adds. A reason with a positive sign is an addition on the platforms' side; a negative one on the website's.
 */
export function gapSegments(data: GapReasonsPayload): { claimed: number; measured: number; shared: number; platform: Seg[]; site: Seg[] } | null {
  const h = data.headline
  if (!h || h.claimed == null || h.measured == null) return null
  const parts: Seg[] = [...(data.reasons ?? []).map((r) => ({ key: r.key as string, value: r.value ?? 0 })),
    ...(data.unexplained?.value ? [{ key: 'unexplained', value: data.unexplained.value }] : [])].filter((p) => p.value !== 0)
  const platform = parts.filter((p) => p.value > 0)
  const site = parts.filter((p) => p.value < 0).map((p) => ({ key: p.key, value: -p.value }))
  const plus = platform.reduce((a, p) => a + p.value, 0)
  const minus = site.reduce((a, p) => a + p.value, 0)
  const shared = Math.max(0, Math.min(h.claimed - plus, h.measured - minus))
  // Whatever the shown parts leave unaccounted on either side is drawn, never dropped, as «unexplained».
  const restP = Math.round((h.claimed - shared - plus) * 100) / 100
  const restS = Math.round((h.measured - shared - minus) * 100) / 100
  if (restP > 0) platform.push({ key: 'unexplained', value: restP })
  if (restS > 0) site.push({ key: 'unexplained', value: restS })

  return { claimed: h.claimed, measured: h.measured, shared, platform, site }
}

function Bar({ testId, icon, label, total, shared, segs, max, ar }: { testId: string; icon: ReactNode; label: string; total: number; shared: number; segs: Seg[]; max: number; ar: boolean }) {
  const w = (v: number) => `${max > 0 ? (v / max) * 100 : 0}%`

  return (
    // GAP-STORY-002 (Owner 2026-12-19) — a balanced card: the source on one end, its total on the other, the bar under both. The old fixed label column leaned the whole row to one side.
    <div data-testid={testId} className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-surface-secondary/40 p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-text-primary">{icon}</span>
          <span className="truncate text-sm font-bold text-text-secondary">{label}</span>
        </span>
        <span className="tnum text-2xl font-extrabold leading-none text-text-primary"><Num>{num(total)}</Num></span>
      </div>
      <div className="flex h-9 w-full overflow-hidden rounded-xl bg-surface">
        {shared > 0 && (
          <span data-testid={`${testId}-shared`} title={`${ar ? 'مشترك' : 'Shared'} ${num(shared)}`} className="tnum grid place-items-center text-xs font-bold text-white" style={{ width: w(shared), background: SHARED_COLOR }}>
            <span className="inline-flex items-center gap-1 truncate px-1"><Check size={12} aria-hidden /><Num>{num(shared)}</Num></span>
          </span>
        )}
        {segs.map((s) => {
          const p = PART[s.key] ?? PART.unexplained
          const Icon = p.icon

          return (
            <span key={s.key} data-testid={`${testId}-seg-${s.key}`} title={`${tx(p.label, ar)} ${num(s.value)}`}
              className="tnum grid place-items-center border-s-2 border-surface text-xs font-bold text-white" style={{ width: w(s.value), background: p.color }}>
              <span className="inline-flex items-center gap-1 truncate px-1"><Icon size={12} aria-hidden /><Num>{num(s.value)}</Num></span>
            </span>
          )
        })}
      </div>
    </div>
  )
}

/**
 * «لماذا يختلف الرقم؟» — Thunder's own picture of the problem («عميل واحد، منصات كثيرة … فينحسب نفس الطلب أكثر من مرة») drawn from
 * the platforms this report carries, then the two counts as aligned bars and a legend of icons. No sentence, no verdict.
 */
export function GapStory({ data, ar, platforms = [] }: { data: GapReasonsPayload; ar: boolean; platforms?: string[] }) {
  const g = gapSegments(data)
  if (!g) return null
  const max = Math.max(g.claimed, g.measured)
  const legend = [{ key: 'shared', value: g.shared }, ...g.platform.map((s) => ({ ...s, side: 'p' })), ...g.site.map((s) => ({ ...s, side: 's' }))]
  const logos = platforms.slice(0, 5)

  return (
    <section data-testid="gap-reasons" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-xl bg-brand-600/15 text-brand-600"><Scale size={16} aria-hidden /></span>
          <h3 className="text-sm font-extrabold text-text-primary">{ar ? 'لماذا يختلف الرقم؟' : 'Why the numbers differ'}</h3>
        </span>
        <span data-testid="gap-headline-gap" className="tnum inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-secondary">
          <Num>{`${num(g.claimed)}`}</Num><span aria-hidden>→</span><Num>{num(g.measured)}</Num>
        </span>
      </div>

      {/* One customer, several platforms, one order: the reason every platform's count is larger than the store's. */}
      {logos.length >= 2 && (
        <div data-testid="gap-one-order" className="flex items-center justify-center gap-3 rounded-xl bg-surface-secondary px-3 py-3" aria-label={ar ? 'طلب واحد تحسبه أكثر من منصة' : 'One order, counted by several platforms'}>
          <div className="flex -space-x-1.5 rtl:space-x-reverse">
            {logos.map((p) => <span key={p} className="grid h-8 w-8 place-items-center rounded-full border-2 border-surface-secondary bg-surface"><ProviderMark provider={p} size={16} bare /></span>)}
          </div>
          <span className="flex items-center gap-1 text-text-muted" aria-hidden>
            {logos.map((p) => <span key={p} className="h-0.5 w-3 rounded-full bg-text-muted/50" />)}
          </span>
          <span className="relative grid h-11 w-11 place-items-center rounded-full bg-success/15 text-success">
            <ShoppingBag size={20} aria-hidden />
            <span className="tnum absolute -top-1 -end-1 grid h-5 min-w-5 place-items-center rounded-full bg-success px-1 text-xs font-extrabold text-white"><Num>1</Num></span>
          </span>
          <span className="tnum rounded-full bg-brand-600/15 px-2 py-0.5 text-xs font-extrabold text-brand-600"><Num>{`×${logos.length}`}</Num></span>
        </div>
      )}

      <div className="grid min-w-0 gap-2.5 md:grid-cols-2">
        <Bar testId="gap-bar-platforms" icon={<Megaphone size={16} aria-hidden />} label={ar ? 'المنصات' : 'Platforms'} total={g.claimed} shared={g.shared} segs={g.platform} max={max} ar={ar} />
        <Bar testId="gap-bar-site" icon={<Store size={16} aria-hidden />} label={ar ? 'الموقع' : 'Website'} total={g.measured} shared={g.shared} segs={g.site} max={max} ar={ar} />
      </div>

      <ul data-testid="gap-legend" className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
        {legend.filter((l) => l.value > 0).map((l) => {
          const p = l.key === 'shared' ? { label: { ar: 'مشترك', en: 'Shared' }, icon: Check, color: SHARED_COLOR } : (PART[l.key] ?? PART.unexplained)
          const Icon = p.icon

          return (
            <li key={`${l.key}-${'side' in l ? l.side : ''}`} data-testid={l.key === 'shared' ? 'gap-legend-shared' : `gap-reason-${l.key}`} className="flex min-w-0 items-center gap-1.5 rounded-xl border border-border bg-surface-secondary/30 px-2.5 py-1.5 text-xs font-semibold text-text-secondary">
              <span className="grid h-4 w-4 place-items-center rounded-full text-white" style={{ background: p.color }}><Icon size={10} aria-hidden /></span>
              <span className="min-w-0 truncate" title={tx(p.label, ar)}>{tx(p.label, ar)}</span>
              <span className="tnum ms-auto font-extrabold text-text-primary"><Num>{num(l.value)}</Num></span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/* ───────────────────────────── platform vs website (Thunder) ───────────────────────────── */

type Direction = 'higher' | 'lower' | 'close'
/** The platform's count against the measured one: within 15% reads as «close»; otherwise which side is larger. No verdict. */
export function direction(claimed: number | null, measured: number | null): Direction | null {
  if (claimed === null || measured === null) return null
  if (Math.max(claimed, measured) === 0) return 'close'
  const ratio = Math.abs(claimed - measured) / Math.max(claimed, measured)
  if (ratio <= 0.15) return 'close'

  return claimed > measured ? 'higher' : 'lower'
}

/**
 * WEBSITE-VISUAL-004 (Owner 2026-11-22) — the attribution reading the owner wrote, drawn from the report's own figures:
 *
 *   «211 عدد إسنادات، مو عدد طلبات» — the platforms' sum against the orders (the store's when the store is connected, else the
 *   website's), as a ratio; one order, counted by every platform that touched it; the real effect as a range between the orders the
 *   website credits to the ads' last click (the confirmed floor) and every order (the ceiling), the platforms' sum outside it; why the
 *   platforms count more (duplication, view-through, click window, modelled iOS conversions) and why the website credits fewer (last
 *   click, no views, in-app browser, devices, typed-in returns, cookies); how to judge (spend ÷ orders, revenue ÷ spend, against the
 *   platforms' own per-attribution figures); and the one case that IS a tracking fault — a platform claiming ten times what the
 *   website measured for it, worth checking for a duplicated Purchase event.
 *
 * Every number is the server's. The default windows are the platforms' published defaults, marked as such («الافتراضي تقريباً»).
 */
export interface AttributionBasis { orders: number | null; ordersSource: 'store' | 'site'; spendUsd: number | null; revenueUsd: number | null; currency?: string }

/** Each platform's default attribution window in days; the order comes from the canonical platform list. */
/**
 * WEBSITE-VISUAL-003 (Owner 2026-11-22) — «مطابقة الإسناد … غير مقنعة، بحاجة لإقناع»: the proof, from the website's own records.
 *
 * 1. «بصمة الإعلان»: the visits the website labelled as each platform's ads, beside the visits that ARRIVED carrying that platform's
 *    click id in their landing URL (GA4's landing query, parsed server-side: `evidence.click_id_sessions`). A visit with the ad's
 *    click id came from the ad; when the website files it under «referral» or «direct», the label is the website's, not the visitor's.
 * 2. «من أين جاءت الطلبات»: every order the website recorded, one dot each, coloured by the path the website credited — the ads'
 *    last click, direct, referral, free, other. Every count is the server's; the dots add up to the website's own orders.
 */

export function fingerprintRows(data: MatchPayload): Array<{ platform: string; labelled: number; fingerprint: number }> {
  const by = new Map((data.platforms ?? []).map((p) => [p.platform, p.ga4?.sessions ?? 0]))
  return (data.evidence?.click_id_sessions ?? [])
    .map((c) => ({ platform: canonicalPlatform(c.family), labelled: by.get(canonicalPlatform(c.family)) ?? 0, fingerprint: Math.round(c.sessions) }))
    .filter((r) => r.fingerprint > 0)
    .sort((a, b) => b.fingerprint - a.fingerprint)
}

const PATH_COLOR: Record<string, string> = { ads: 'var(--warning)', direct: 'var(--teal)', referral: 'var(--info)', organic: 'var(--success)', other: 'var(--text-muted)', other_paid: 'var(--purple)', unassigned: 'var(--text-muted)' }
const PATH_LABEL: Record<string, L> = { ads: { ar: 'إعلان · آخر نقرة', en: 'Ad · last click' }, ...UNPAID }
const PATH_ICON: Record<string, typeof Megaphone> = { ads: Megaphone, direct: Keyboard, referral: Share2, organic: Search, other: HelpCircle, other_paid: Megaphone, unassigned: HelpCircle }

export function orderPaths(data: MatchPayload): Array<{ key: string; orders: number }> {
  const ads = (data.platforms ?? []).reduce((a, p) => a + (p.ga4?.purchases ?? 0), 0)
  const rest = [...(data.other_paid ? [{ key: 'other_paid', orders: data.other_paid.ga4.purchases ?? 0 }] : []), ...(data.unattributed?.classes ?? []).map((c) => ({ key: c.class, orders: c.purchases ?? 0 }))]
  return [{ key: 'ads', orders: ads }, ...rest].map((p) => ({ ...p, orders: Math.round(p.orders) })).filter((p) => p.orders > 0)
}

export function SiteEvidence({ data, ar }: { data: MatchPayload; ar: boolean }) {
  const prints = fingerprintRows(data)
  const paths = orderPaths(data)
  const orders = paths.reduce((a, p) => a + p.orders, 0)
  if (prints.length === 0 && orders === 0) return null
  const peak = prints.reduce((m, r) => Math.max(m, r.fingerprint, r.labelled), 0)
  const per = orders > 240 ? Math.ceil(orders / 240) : 1
  const dots = paths.flatMap((p) => Array.from({ length: Math.round(p.orders / per) }, () => p.key))

  return (
    <div data-testid="site-evidence" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {prints.length > 0 && (
        <div data-testid="evidence-fingerprint" className="flex flex-col gap-3 rounded-xl border border-border bg-surface-secondary/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-text-primary"><Fingerprint size={14} aria-hidden />{ar ? 'بصمة الإعلان · من سجلّ الموقع' : 'The ad’s fingerprint · from the website’s log'}</span>
          </div>
          <span className="flex flex-wrap gap-3 text-xs font-semibold text-text-muted">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: 'var(--teal)' }} />{ar ? 'صنّفها الموقع إعلاناً' : 'Labelled ad by the site'}</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: 'var(--brand-600)' }} />{ar ? 'وصلت بمعرّف نقرة الإعلان' : 'Arrived with the ad’s click id'}</span>
          </span>
          <ul className="flex flex-col gap-2.5">
            {prints.map((r) => {
              const times = r.labelled > 0 ? r.fingerprint / r.labelled : null
              const w = (v: number) => `${peak > 0 ? Math.max(2, (v / peak) * 100) : 0}%`

              return (
                <li key={r.platform} data-testid={`evidence-fingerprint-${r.platform}`} className="grid grid-cols-[2rem_1fr_auto] items-center gap-2">
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-surface"><ProviderMark provider={r.platform} size={15} bare /></span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="flex items-center gap-2"><span className="h-2.5 rounded-full" style={{ width: w(r.labelled), background: 'var(--teal)' }} /><span className="tnum text-xs font-bold text-text-primary"><Num>{num(r.labelled)}</Num></span></span>
                    <span className="flex items-center gap-2"><span className="h-2.5 rounded-full" style={{ width: w(r.fingerprint), background: 'var(--brand-600)' }} /><span className="tnum text-xs font-bold text-text-primary"><Num>{num(r.fingerprint)}</Num></span></span>
                  </span>
                  {times !== null && times >= 1.2 ? <span data-testid={`evidence-times-${r.platform}`} className="tnum rounded-full bg-brand-600/15 px-2 py-0.5 text-xs font-extrabold text-brand-600"><Num>{`×${times >= 10 ? Math.round(times) : times.toFixed(1)}`}</Num></span> : <span className="inline-flex items-center rounded-full bg-success/15 px-1.5 py-0.5 text-success"><Check size={11} aria-hidden /></span>}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {orders > 0 && (
        <div data-testid="evidence-orders" className="flex flex-col gap-3 rounded-xl border border-border bg-surface-secondary/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-text-primary"><ShoppingBag size={14} aria-hidden />{ar ? 'من أين جاءت طلبات الموقع' : 'Where the website’s orders came from'}</span>
            <span data-testid="evidence-orders-total" className="tnum rounded-full bg-surface px-2.5 py-0.5 text-xs font-extrabold text-text-primary"><Num>{num(orders)}</Num></span>
          </div>
          <div data-testid="evidence-waffle" data-dots={dots.length} className="flex flex-wrap gap-[3px]" aria-hidden>
            {dots.map((k, i) => <span key={i} className="h-3 w-3 rounded-[3px]" style={{ background: PATH_COLOR[k] ?? 'var(--text-muted)' }} />)}
          </div>
          {per > 1 && <span className="tnum text-xs text-text-muted"><Num>{`■ = ${per}`}</Num></span>}
          <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {paths.map((p) => {
              const Icon = PATH_ICON[p.key] ?? HelpCircle
              const color = PATH_COLOR[p.key] ?? 'var(--text-muted)'

              return (
                <li key={p.key} data-testid={`evidence-path-${p.key}`} className="flex min-w-0 items-center gap-2 rounded-lg bg-surface px-2 py-1.5">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${color} 18%, transparent)`, color }}><Icon size={12} aria-hidden /></span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-xs font-semibold text-text-secondary">{tx(PATH_LABEL[p.key] ?? { ar: p.key, en: p.key }, ar)}</span>
                    <span className="tnum text-sm font-extrabold leading-none text-text-primary"><Num>{num(p.orders)}</Num><span className="ms-1 text-xs font-bold text-text-muted"><Num>{percent(p.orders / orders, 0)}</Num></span></span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

/** A part's own heading: a mark, the name and a rule that fills the row — the part is visible and has a place, it is not a fold. */
function PartHeading({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand-600/15 text-brand-600"><Icon size={16} aria-hidden /></span>
      <h3 className="text-sm font-extrabold text-text-primary">{label}</h3>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  )
}

/**
 * The match table as the system's own ring + ranked table (`ContributionBoard`): each platform's visits, platform-reported and website
 * orders, basket and return, with a performance bar under the chosen column. A figure nobody reported is «—», never zero.
 */
function MatchBoard({ rows, internal, ar }: { rows: MatchRow[]; internal: boolean; ar: boolean }) {
  const usdText = (usd: number): string => money(usd, 'USD')
  const metrics: ContribMetric[] = [
    { key: 'sessions', label: ar ? 'الزيارات' : 'Sessions', format: num, additive: true },
    { key: 'claimed', label: ar ? 'المنصة' : 'Platform', format: num, additive: true },
    { key: 'purchases', label: ar ? 'الموقع' : 'Website', format: num, additive: true },
    { key: 'aov', label: ar ? 'السلة' : 'AOV', format: usdText, directional: false },
    ...(internal ? [{ key: 'roas', label: ar ? 'العائد' : 'Return', format: (v: number) => `${v.toFixed(2)}×` }] : []),
  ]
  const board: ContribRow[] = rows.map((r) => ({
    key: r.key,
    label: r.name ?? providerLabel(r.platform, ar ? 'ar' : 'en'),
    color: platformColor(r.platform),
    mark: r.kind === 'platform' ? <ProviderMark provider={r.platform} size={16} bare /> : undefined,
    values: { sessions: r.ga4?.sessions ?? null, claimed: r.claimed, purchases: r.ga4?.purchases ?? null, aov: r.ga4?.aov_usd ?? null, roas: r.roas ?? null },
  }))
  const byKey = new Map(rows.map((r) => [r.key, r]))

  return (
    <ContributionBoard
      testId="match-board"
      ar={ar}
      rows={board}
      metrics={metrics}
      defaultMetric="sessions"
      nameLabel={ar ? 'المنصة' : 'Platform'}
      title={ar ? 'مطابقة المنصات' : 'Platform match'}
      ringTitle={ar ? 'حصة كل منصة' : 'Share by platform'}
      rowBadges={(k) => { const r = byKey.get(k); return r?.confidence ? <ConfidenceChip value={r.confidence} ar={ar} /> : null }}
    />
  )
}

/**
 * «مطابقة الإسناد» as Thunder reads it: one row per platform, the platform's count and the website's on one scale, the measured
 * basket beside it, and a neutral direction chip. The indirect path is one stacked bar. The table stays one click away.
 */
export function AttributionVisual({ data, ar, board = true, three, daily }: { data: MatchPayload; ar: boolean; pageSize?: number; basis?: AttributionBasis; /** false: only the evidence and the table (the «why the difference» view draws the gap's reasons beside them). */ board?: boolean; three?: ThreeSourcesPayload | null; daily?: DailyPoint[] }) {
  const rows = platformRows(data.platforms ?? [])
  const internal = (data.platforms ?? []).some((p) => p.campaigns !== undefined)
  const un = data.unattributed
  const indirect = [...(un?.classes ?? []).map((c) => ({ key: c.class, sessions: c.sessions ?? 0 })), ...(data.other_paid ? [{ key: 'other_paid', sessions: data.other_paid.ga4.sessions ?? 0 }] : [])].filter((i) => i.sessions > 0)
  const indirectTotal = indirect.reduce((a, b) => a + b.sessions, 0)
  // REPORT-ATTRIBUTION-PARTS-001 — each part draws only while its data is in the payload: a part switched off in the report's settings is absent, so no empty heading is left behind.
  const hasTechnical = Boolean(data.evidence) || Boolean(data.unattributed) || Boolean(data.other_paid)
  const showTable = !data.table_hidden && rows.length > 0

  return (
    <section data-testid="report-ga4-attribution-block" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      {/* ATTRIBUTION-BOARD-001 (Owner 2026-12-19) — the match is ONE board (cards, paired bars, ring, daily line, five measures), drawn from the same input everywhere. */}
      {board && <AttributionBoard input={boardInput(data, three)} daily={daily} ar={ar} />}

      {/* TECH-DETAILS-VISIBLE-001 (Owner 2026-12-19) — the technical details and the match table are PARTS of the board, never a fold. */}
      {(hasTechnical || showTable) && <div data-testid="attribution-technical" className="flex min-w-0 flex-col gap-3">
        {hasTechnical && <PartHeading icon={Layers} label={ar ? 'التفاصيل الفنية' : 'Technical details'} />}
        {hasTechnical && <div className="flex flex-col gap-3">
          <SiteEvidence data={data} ar={ar} />

      {indirectTotal > 0 && (
        <div data-testid="indirect-path" className="flex flex-col gap-2 rounded-xl bg-surface-secondary/50 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-text-primary"><Route size={13} aria-hidden />{ar ? 'مسار غير مباشر' : 'Indirect path'}</span>
            <span className="tnum inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-0.5 text-xs font-extrabold text-text-primary" data-testid="indirect-path-total"><Users size={12} aria-hidden /><Num>{num(indirectTotal)}</Num></span>
          </div>
          <ShareTiles parts={indirect.map((i) => ({ key: i.key, label: tx(UNPAID[i.key] ?? { ar: i.key, en: i.key }, ar), value: i.sessions }))} cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" tileTestId={(k) => `indirect-${k}`} />
        </div>
      )}
        </div>}
        {showTable && <MatchBoard rows={rows} internal={internal} ar={ar} />}
      </div>}
    </section>
  )
}

/* ───────────────────────────── tables, as «مقارنة أنواع المحتوى» ───────────────────────────── */

const TABLE_LABEL: Record<StoreTableKey, L> = {
  sources: { ar: 'المصادر', en: 'Sources' }, campaigns: { ar: 'الحملات', en: 'Campaigns' }, landing_pages: { ar: 'الصفحات', en: 'Pages' }, products: { ar: 'المنتجات', en: 'Products' }, countries: { ar: 'الدول', en: 'Countries' },
}
const ORDER: StoreTableKey[] = ['sources', 'campaigns', 'landing_pages', 'products', 'countries']
const FIRST: Record<string, L> = { sources: { ar: 'المصدر', en: 'Source' }, campaigns: { ar: 'الحملة', en: 'Campaign' }, landing_pages: { ar: 'الصفحة', en: 'Page' }, countries: { ar: 'الدولة', en: 'Country' } }

type Kind = 'count' | 'rate' | 'money'
type Metric<R> = { key: string; label: L; kind: Kind; get: (r: R) => number | null }
type AnyRow = StoreSessionRow | StoreProductRow
const SESSION_METRICS: Metric<AnyRow>[] = [
  { key: 'sessions', label: { ar: 'الزيارات', en: 'Sessions' }, kind: 'count', get: (r) => (r as StoreSessionRow).sessions },
  { key: 'purchases', label: { ar: 'الشراء', en: 'Orders' }, kind: 'count', get: (r) => (r as StoreSessionRow).purchases },
  { key: 'revenue', label: { ar: 'المبيعات', en: 'Sales' }, kind: 'money', get: (r) => (r as StoreSessionRow).revenue_usd ?? (r as StoreSessionRow).revenue },
  { key: 'conversion_rate', label: { ar: 'التحويل', en: 'CVR' }, kind: 'rate', get: (r) => (r as StoreSessionRow).conversion_rate },
]
const PRODUCT_METRICS: Metric<AnyRow>[] = [
  { key: 'revenue', label: { ar: 'المبيعات', en: 'Sales' }, kind: 'money', get: (r) => (r as StoreProductRow).revenue_usd ?? (r as StoreProductRow).revenue },
  { key: 'purchased', label: { ar: 'المباع', en: 'Sold' }, kind: 'count', get: (r) => (r as StoreProductRow).purchased },
  { key: 'carts', label: { ar: 'السلة', en: 'Carts' }, kind: 'count', get: (r) => (r as StoreProductRow).carts },
  { key: 'views', label: { ar: 'المشاهدة', en: 'Views' }, kind: 'count', get: (r) => (r as StoreProductRow).views },
]
const CLASS_METRICS: Metric<ClassificationRow>[] = [
  { key: 'sessions', label: { ar: 'الزيارات', en: 'Sessions' }, kind: 'count', get: (r) => r.sessions ?? null },
  { key: 'purchases', label: { ar: 'الشراء', en: 'Orders' }, kind: 'count', get: (r) => r.purchases ?? null },
  { key: 'revenue', label: { ar: 'المبيعات', en: 'Sales' }, kind: 'money', get: (r) => r.revenue_usd ?? null },
  { key: 'conversion_rate', label: { ar: 'التحويل', en: 'CVR' }, kind: 'rate', get: (r) => r.conversion_rate ?? null },
]

/**
 * The bars every website table is drawn as (WEBSITE-VISUAL-001, Owner: «الجداول ممتازة … اعتمده في التقرير المحفوظ كذلك»): a chip per
 * figure, the top rows as bars with their share, the best one marked. One component for the tables, the classification and the products.
 */
function RankBars<R>({ rows, metrics, name, sub, fmt, ar, top = 8, testId = 'ga4-table-bars', metricTestId = (k: string) => `ga4-table-metric-${k}` }: {
  rows: R[]; metrics: Metric<R>[]; name: (r: R) => string; sub?: (r: R) => string | null | undefined; fmt: (v: number, kind: Kind) => string; ar: boolean; top?: number; testId?: string; metricTestId?: (k: string) => string
}) {
  const usable = metrics.filter((m) => rows.some((r) => m.get(r) !== null))
  const [metricKey, setMetricKey] = useState<string | null>(null)
  const metric = usable.find((m) => m.key === metricKey) ?? usable[0]
  const bars = metric ? rows.map((r) => ({ r, v: metric.get(r) })).filter((b): b is { r: R; v: number } => b.v !== null && b.v > 0).sort((a, b) => b.v - a.v).slice(0, top) : []
  const peak = bars[0]?.v ?? 0
  const sum = rows.reduce((a, r) => a + (metric?.get(r) ?? 0), 0)

  return (
    <>
      <div role="tablist" aria-label={ar ? 'المؤشر' : 'Figure'} className="flex flex-wrap gap-1.5">
        {usable.map((m) => (
          <button key={m.key} type="button" role="tab" aria-selected={metric?.key === m.key} data-testid={metricTestId(m.key)} onClick={() => setMetricKey(m.key)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${metric?.key === m.key ? 'border-brand-500 bg-brand-500/10 text-brand-600' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
            {tx(m.label, ar)}
          </button>
        ))}
      </div>

      <ul data-testid={testId} className="flex flex-col gap-2">
        {bars.map((b, i) => {
          const n = name(b.r)
          const s2 = sub?.(b.r)
          const share = metric?.kind !== 'rate' && sum > 0 ? b.v / sum : null

          return (
            <li key={`${n}\u001f${s2 ?? ''}`} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="flex min-w-0 items-center gap-1.5 font-bold text-text-primary">
                  <span className="tnum w-4 shrink-0 text-text-muted"><Num>{String(i + 1)}</Num></span>
                  <span dir="auto" className="truncate" title={n}>{n}</span>
                  {s2 && <span dir="ltr" className="shrink-0 font-normal text-text-muted">{s2}</span>}
                  {i === 0 && <span className="shrink-0 rounded bg-success/15 px-1.5 py-0.5 text-xs font-bold text-success">{ar ? 'الأعلى' : 'Top'}</span>}
                </span>
                <span className="tnum whitespace-nowrap font-bold text-text-primary">
                  <Num>{fmt(b.v, metric!.kind)}</Num>
                  {share !== null && <span className="ms-1.5 font-normal text-text-muted"><Num>{`(${percent(share, 0)})`}</Num></span>}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                <div className={`h-full rounded-full ${i === 0 ? 'bg-success' : 'bg-brand-500/70'}`} style={{ width: `${peak > 0 ? Math.max(3, (b.v / peak) * 100) : 0}%` }} />
              </div>
            </li>
          )
        })}
        {/*
          FIXED-BOX-001 — a tab whose list is shorter than another's keeps the same height: the empty rows are reserved, so switching
          «المصادر» → «المنتجات» never moves the table and the page below it (the box rule the Owner set for every analytics table).
        */}
        {bars.length > 0 && Array.from({ length: Math.max(0, top - bars.length) }, (_, i) => (
          <li key={`reserved-${i}`} aria-hidden className="invisible flex flex-col gap-1" data-reserved="true">
            <div className="flex items-baseline justify-between gap-2 text-xs"><span className="font-bold">&nbsp;</span></div>
            <div className="h-2 w-full" />
          </li>
        ))}
      </ul>
    </>
  )
}

function Tabs<K extends string>({ keys, active, label, onPick, testId, min = 2 }: { keys: K[]; active: K; label: (k: K) => string; onPick: (k: K) => void; testId: (k: K) => string; min?: number }) {
  if (keys.length < min) return null

  return (
    <div role="tablist" className="inline-flex flex-wrap rounded-lg border border-border p-0.5 text-xs">
      {keys.map((k) => (
        <button key={k} type="button" role="tab" aria-selected={k === active} data-testid={testId(k)} onClick={() => onPick(k)}
          className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${k === active ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface-hover'}`}>
          {label(k)}
        </button>
      ))}
    </div>
  )
}

function Details({ testId, ar, children }: { testId: string; ar: boolean; children: ReactNode }) {
  return (
    <details data-testid={testId}>
      <summary className="cursor-pointer select-none text-xs font-semibold text-brand-600">{ar ? 'التفاصيل' : 'Details'}</summary>
      <div className="mt-2">{children}</div>
    </details>
  )
}

/**
 * The website's tables the way «مقارنة أنواع المحتوى» reads: a tab per table, a chip per figure, the top rows as bars with their
 * share, the best one marked — and the full sortable table behind «عرض الجدول التفصيلي».
 */
export function TablesVisual({ tables, currency, ar, pageSize = 8, top = 8, title, untitled = false, testId = 'ga4-tables-visual' }: { tables: StoreTables; currency: string | null | undefined; ar: boolean; pageSize?: number; top?: number; title?: string; untitled?: boolean; testId?: string }) {
  const available = ORDER.filter((k) => (tables[k]?.rows.length ?? 0) > 0)
  const [chosen, setChosen] = useState<StoreTableKey | null>(null)
  const active = chosen !== null && available.includes(chosen) ? chosen : available[0]
  if (active === undefined) return null
  const rows = (tables[active]?.rows ?? []) as AnyRow[]
  const usd = rows.some((r) => r.revenue_usd != null)
  const fmt = (v: number, kind: Kind) => (kind === 'money' ? money(v, usd ? 'USD' : currency ?? '') : kind === 'rate' ? percent(v, 2) : num(v))

  return (
    <section data-testid={testId} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* A saved-report page already carries its own title: a second «الجداول» under it repeated the same word (Owner review 2026-12-20). */}
        {!untitled && <h3 className="text-sm font-extrabold text-text-primary">{title ?? (ar ? 'الجداول' : 'Tables')}</h3>}
        <span data-testid="ga4-table-tabs"><Tabs keys={available} active={active} label={(k) => tx(TABLE_LABEL[k], ar)} onPick={setChosen} testId={(k) => `ga4-table-tab-${k}`} min={title ? 2 : 1} /></span>
      </div>
      <RankBars key={active} rows={rows} metrics={active === 'products' ? PRODUCT_METRICS : SESSION_METRICS} name={(r) => r.name} sub={(r) => (r as StoreSessionRow).sub} fmt={fmt} ar={ar} top={top} />
      <Details testId="ga4-table-toggle" ar={ar}>
        {active === 'products' ? (
          <FixedPageTable key="products" testId="ga4-table" ar={ar} pageSize={pageSize} rows={tables.products?.rows ?? []} rowKey={(r) => r.name} columns={productColumns(ar, currency)} initialSort={{ key: 'revenue', dir: 'desc' }} />
        ) : (
          <FixedPageTable key={active} testId="ga4-table" ar={ar} pageSize={pageSize} rows={tables[active]?.rows ?? []} rowKey={(r) => `${r.name}\u001f${r.sub ?? ''}`} columns={sessionColumns(ar, currency, tx(FIRST[active], ar))} initialSort={{ key: 'sessions', dir: 'desc' }} />
        )}
      </Details>
    </section>
  )
}

const GROUP_TITLE: Record<string, L> = { channel: { ar: 'القنوات', en: 'Channels' }, platform: { ar: 'المنصات', en: 'Platforms' }, landing_page: { ar: 'الصفحات', en: 'Pages' } }

/** «تصنيف» drawn like the tables: a tab per grouping, chips and bars; the grouping's own table one click away (`table`). */
export function ClassificationVisual({ groups, ar, table }: { groups: Record<string, { rows: ClassificationRow[] }>; ar: boolean; table: (group: string) => ReactNode }) {
  const keys = Object.keys(groups).filter((k) => (groups[k]?.rows?.length ?? 0) > 0)
  const [chosen, setChosen] = useState<string | null>(null)
  const active = chosen !== null && keys.includes(chosen) ? chosen : keys[0]
  if (active === undefined) return null
  // Classification money is `revenue_usd` only (see its metrics): the figure is in dollars by its own name.
  const fmt = (v_usd: number, kind: Kind) => (kind === 'money' ? money(v_usd, 'USD') : kind === 'rate' ? percent(v_usd, 2) : num(v_usd))

  return (
    <section data-testid="ga4-classification-visual" className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold text-text-primary">{ar ? 'تصنيف' : 'Classify'}</h3>
        <Tabs keys={keys} active={active} label={(k) => tx(GROUP_TITLE[k] ?? { ar: k, en: k }, ar)} onPick={setChosen} testId={(k) => `ga4-classification-tab-${k}`} />
      </div>
      <RankBars key={active} rows={groups[active].rows} metrics={CLASS_METRICS} name={(r) => r.label} fmt={fmt} ar={ar} testId="ga4-classification-bars" metricTestId={(k) => `ga4-classification-metric-${k}`} />
      <Details testId="ga4-classification-toggle" ar={ar}>{table(active)}</Details>
    </section>
  )
}
