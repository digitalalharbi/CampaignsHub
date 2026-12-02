import { PlatformDonutChart } from '@/features/analytics/charts'
import { Suspense, useState } from 'react'
import { lazyWithReload } from '@/lib/chunkReload'
import { ProviderMark, ProviderName } from '@/components/ProviderMark'
import { platformColor } from '@/features/analytics/platformColor'
import { Num } from '@/components/ui/Num'
import type { AudienceParts, DeliveryGroup, DeliveryRow, ObjectivePart, SiteGroup, TargetingItem } from './types'
import { audienceValueLabel, objectiveMeta, targetRegionLabel } from './labels'
import { AUDIENCE_DELIVERY_PARTS } from './types'
import { withMark } from '@/lib/money/mark'
// Its own chunk: the public report's route has a byte budget, and the audience card is below the fold.
const AudienceInteractive = lazyWithReload(() => import('./AudienceInteractive').then((m) => ({ default: m.AudienceInteractive })))

/**
 * AUDIENCE-001 — the audience as compact, one-screen blocks: a bar list per platform and dimension, the targeting as
 * chips, the site's visitors apart. Every bar states its numerator and denominator; nothing is added across platforms;
 * a dimension the platform did not report is «غير متاح», never 0.
 */

type L = 'ar' | 'en'
const t = (l: L, ar: string, en: string) => (l === 'ar' ? ar : en)
const ROWS = 6

export const DIMENSION_LABEL: Record<string, { ar: string; en: string }> = {
  region: { ar: 'المناطق', en: 'Regions' },
  country: { ar: 'الدول', en: 'Countries' },
  city: { ar: 'المدن', en: 'Cities' },
  gender: { ar: 'الجنس', en: 'Gender' },
  age: { ar: 'العمر', en: 'Age' },
  device: { ar: 'الأجهزة', en: 'Devices' },
  placement: { ar: 'مواضع الظهور', en: 'Placements' },
  interests: { ar: 'الاهتمامات', en: 'Interests' },
  professional: { ar: 'مهني (LinkedIn)', en: 'Professional (LinkedIn)' },
}

export const STATE_LABEL: Record<string, { ar: string; en: string }> = {
  stored: { ar: 'متاح', en: 'Available' },
  no_rows_in_period: { ar: 'لا بيانات بالفترة', en: 'No data in period' },
  api_not_fetched: { ar: 'غير مجلوب بعد', en: 'Not fetched yet' },
  unavailable_provider: { ar: 'غير متاح من المنصة', en: 'Not offered by platform' },
  unknown: { ar: 'غير مؤكد', en: 'Unverified' },
}

const pct = (r: number) => `${(r * 100).toFixed(r < 0.1 ? 1 : 0)}%`

/** REPORT-AUDIENCE-OBJECTIVE-001 — one bar split by the objectives that bought the value's impressions. */
function ObjectiveBar({ row, denominator, fallback, locale }: { row: DeliveryRow; denominator: number; fallback: string; locale: L }) {
  const parts = (row.by_objective ?? []).filter((p) => p.impressions > 0)
  const width = row.share ? Math.max(2, Math.round(row.share.ratio * 100)) : 0
  const total = parts.reduce((a, p) => a + p.impressions, 0)
  const title = parts.map((p) => `${t(locale, objectiveMeta(p.objective).ar, objectiveMeta(p.objective).en)} ${total > 0 ? Math.round((p.impressions / total) * 100) : 0}%`).join(' · ')

  return (
    <span className="mt-1 flex h-2.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden title={title}>
      {parts.length === 0 || denominator <= 0 ? (
        <span className="block h-full rounded-full" style={{ width: `${width}%`, background: fallback }} />
      ) : (
        parts.map((p) => (
          <span key={p.objective} className="block h-full first:rounded-s-full last:rounded-e-full" style={{ width: `${Math.max(0.5, (p.impressions / denominator) * 100)}%`, background: objectiveMeta(p.objective).color }} />
        ))
      )}
    </span>
  )
}

/** The objectives a group's impressions came from, as a legend — drawn only when there is more than one to tell apart. */
function ObjectiveLegend({ parts, locale, testid }: { parts: ObjectivePart[]; locale: L; testid?: string }) {
  const total = parts.reduce((a, p) => a + p.impressions, 0)
  if (parts.length < 2 || total <= 0) return null

  return (
    <ul data-testid={testid} className="mb-2 flex flex-wrap gap-1.5">
      {parts.map((p) => (
        <li key={p.objective} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-text-primary">
          <span className="h-2 w-2 rounded-full" style={{ background: objectiveMeta(p.objective).color }} aria-hidden />
          {t(locale, objectiveMeta(p.objective).ar, objectiveMeta(p.objective).en)}
          <span className="tnum text-text-secondary"><Num>{`${Math.round((p.impressions / total) * 100)}%`}</Num></span>
        </li>
      ))}
    </ul>
  )
}

export function DeliveryGroupCard({ group, locale }: { group: DeliveryGroup; locale: L }) {
  const [open, setOpen] = useState(false)
  const color = platformColor(group.provider)
  const dim = DIMENSION_LABEL[group.dimension] ?? { ar: group.dimension, en: group.dimension }
  // One value per client word: «MALE» and «M», «Asir Region'» and «Asir» are one row once named.
  const merged = (() => {
    const by = new Map<string, DeliveryRow>()
    for (const r of group.rows) {
      const name = audienceValueLabel(group.dimension, r.value, locale)
      const prev = by.get(name)
      if (!prev) { by.set(name, { ...r, value: name }); continue }
      const imp = (prev.impressions ?? 0) + (r.impressions ?? 0)
      const objectives = new Map<string, number>()
      for (const p of [...(prev.by_objective ?? []), ...(r.by_objective ?? [])]) objectives.set(p.objective, (objectives.get(p.objective) ?? 0) + p.impressions)
      by.set(name, {
        ...prev,
        impressions: prev.impressions === null && r.impressions === null ? null : imp,
        share: group.denominator > 0 && (prev.impressions !== null || r.impressions !== null) ? { numerator: imp, denominator: group.denominator, ratio: imp / group.denominator } : null,
        by_objective: [...objectives].map(([objective, impressions]) => ({ objective, impressions })).sort((a, b) => b.impressions - a.impressions),
      })
    }
    return [...by.values()].sort((a, b) => (b.impressions ?? -1) - (a.impressions ?? -1))
  })()
  const rows = open ? merged : merged.slice(0, ROWS)
  const objectives = (group.objectives ?? []).filter((p) => p.impressions > 0)

  return (
    <section data-testid={`audience-delivery-${group.provider}-${group.dimension}`} className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-4">
      <header className="mb-3 flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-text-primary">
          <ProviderName provider={group.provider} locale={locale} size={18} />
          <span className="text-text-muted">·</span>
          <span>{t(locale, dim.ar, dim.en)}</span>
        </span>
        <span className="tnum shrink-0 text-xs font-semibold text-text-muted">{t(locale, 'حسب الظهور', 'By impressions')}</span>
      </header>
      <ObjectiveLegend parts={objectives} locale={locale} testid={`audience-objectives-${group.provider}-${group.dimension}`} />
      {/*
        ANALYTICS-REPORT-LAYOUT-001 — gender and age are a composition, so they are a donut; regions are a ranking, so they are bars with the
        share set large. REPORT-AUDIENCE-OBJECTIVE-001 — a ranking bar is split by the objective that bought it, so «مكة» read in a branches
        report shows that its impressions came from the online-store sales campaign, not the branches' awareness.
      */}
      {(() => {
        const shareRows = merged.filter((r) => r.share !== null)
        if ((group.dimension === 'gender' || group.dimension === 'age') && shareRows.length > 0 && shareRows.length <= 8) {
          return (
            <PlatformDonutChart
              colorBy="series"
              valueKind="num"
              height={220}
              data={shareRows.map((r) => ({ name: r.value, value: Math.round((r.share as NonNullable<typeof r.share>).numerator) }))}
              centerLabel={t(locale, dim.ar, dim.en)}
              centerValue={`${shareRows[0].value} ${pct(shareRows[0].share!.ratio)}`}
            />
          )
        }
        return (
          <ul className="flex flex-col gap-3">
            {rows.map((r) => {
              const single = (r.by_objective ?? []).filter((p) => p.impressions > 0)
              const only = objectives.length > 1 && single.length === 1 ? single[0].objective : null
              return (
                <li key={r.value} className="min-w-0" data-testid="audience-row">
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="min-w-0 truncate text-sm font-bold text-text-primary">{r.value}</span>
                      {only && (
                        <span data-testid="audience-row-objective" className="shrink-0 rounded-full px-1.5 py-px text-xs font-bold text-white" style={{ background: objectiveMeta(only).color }}>
                          {t(locale, objectiveMeta(only).ar, objectiveMeta(only).en)}
                        </span>
                      )}
                    </span>
                    <span className="tnum shrink-0 text-base font-extrabold text-text-primary">
                      {r.share ? <Num>{pct(r.share.ratio)}</Num> : <span className="text-xs font-normal text-text-muted">{t(locale, 'غير متاح', 'Not available')}</span>}
                    </span>
                  </div>
                  <ObjectiveBar row={r} denominator={group.denominator} fallback={color} locale={locale} />
                  {r.spend && r.spend.length > 0 && (
                    <span className="tnum mt-1 inline-block text-xs text-text-secondary">
                      {t(locale, 'الإنفاق ', 'Spend ')}{r.spend.map((x) => withMark(x.amount.toLocaleString('en-US'), x.currency)).join(' · ')}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        )
      })()}
      {merged.length > ROWS && group.dimension !== 'gender' && group.dimension !== 'age' && (
        <button type="button" className="mt-3 self-start text-xs font-bold text-brand-600" onClick={() => setOpen((v) => !v)}>
          {open ? t(locale, 'أقل', 'Less') : t(locale, `الكل (${merged.length})`, `All (${merged.length})`)}
        </button>
      )}
    </section>
  )
}

export function SiteGroupCard({ group, locale }: { group: SiteGroup; locale: L }) {
  const dim = group.dimension === 'device' ? t(locale, 'الأجهزة', 'Devices') : t(locale, 'الدول', 'Countries')

  return (
    <section data-testid={`audience-site-${group.dimension}`} className="min-w-0 rounded-2xl border border-border bg-surface p-3">
      <header className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm font-bold text-text-primary">
        <span>{t(locale, 'زوار الموقع', 'Site visitors')} · {dim}</span>
        <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-secondary">{t(locale, 'أحداث الموقع — ليست تسليم الإعلان', 'Site events — not ad delivery')}</span>
      </header>
      <ul className="flex flex-col gap-1.5">
        {group.rows.slice(0, ROWS).map((r) => (
          <li key={r.value} className="flex min-w-0 items-baseline justify-between gap-2 text-xs">
            <span className="min-w-0 truncate text-text-primary">{r.value}</span>
            <span className="tnum shrink-0 text-text-secondary">{r.share ? <Num>{pct(r.share.ratio)}</Num> : '—'} <span className="opacity-70">(<Num>{Math.round(r.sessions).toLocaleString('en-US')}</Num> {t(locale, 'جلسة', 'sessions')})</span></span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One targeting setting, in the client's words; a value the platform keeps internal never appears. */
function settingChips(s: Record<string, unknown> | null, locale: L): string[] {
  if (!s) return []
  const out: string[] = []
  const list = (v: unknown) => (Array.isArray(v) ? v : [v])
  const regions = (v: unknown) => list(v).map((x) => targetRegionLabel(x, locale)).join('، ')
  const label: Record<string, [string, string]> = {
    countries: ['الدولة', 'Country'], regions: ['المناطق', 'Regions'], cities: ['المدن', 'Cities'], locations: ['المواقع', 'Locations'],
    excluded_countries: ['دول مستبعدة', 'Excluded countries'], excluded_regions: ['مناطق مستبعدة', 'Excluded regions'], radius_m: ['نطاق حول الموقع', 'Radius'],
    postal_codes: ['رموز بريدية', 'Postal codes'], age_groups: ['العمر', 'Age'], genders: ['الجنس', 'Gender'], gender: ['الجنس', 'Gender'],
    languages: ['اللغات', 'Languages'], platforms: ['المنصات', 'Platforms'], placements: ['المواضع', 'Placements'],
  }
  if (s.age_min !== undefined || s.age_max !== undefined) out.push(`${t(locale, 'العمر', 'Age')} ${s.age_min ?? 13}–${s.age_max ?? '65+'}`)
  for (const [k, v] of Object.entries(s)) {
    if (k === 'age_min' || k === 'age_max' || k === 'product_type' || v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue
    const [ar, en] = label[k] ?? [k, k]
    let value: string
    if (k === 'countries' || k === 'excluded_countries') value = list(v).map((x) => audienceValueLabel('country', String(x), locale)).join('، ')
    else if (k === 'regions' || k === 'excluded_regions' || k === 'locations') value = regions(v)
    else if (k === 'genders' || k === 'gender') value = list(v).map((x) => audienceValueLabel('gender', String(x), locale)).join('، ')
    else if (k === 'age_groups') value = list(v).map((x) => audienceValueLabel('age', String(x), locale)).join('، ')
    else if (k === 'placements' || k === 'platforms') value = list(v).map((x) => audienceValueLabel('placement', String(x), locale)).join('، ')
    else if (k === 'postal_codes') value = String(list(v).length)
    else if (k === 'radius_m') {
      // A radius per location arrives as a list ([20000, 20000]): one distance, read once — never «NaN كم».
      const km = [...new Set(list(v).map(Number).filter((n) => Number.isFinite(n) && n > 0).map((n) => Math.round(n / 1000)))]
      if (km.length === 0) continue
      value = km.map((n) => `${n} ${t(locale, 'كم', 'km')}`).join('، ')
    }
    else value = list(v).join('، ')
    out.push(`${t(locale, ar, en)}: ${value}`)
  }

  return out
}

/**
 * REPORT-AUDIENCE-OBJECTIVE-001 — the targeting grouped by the objective of its campaigns: «حملات المبيعات: السعودية، العمر 18–65» beside
 * «حملات الوعي: منطقة نجران، منطقة عسير». A client reads why a region appears, instead of a list of anonymous «مجموعة» rows.
 */
export function TargetingList({ items, locale }: { items: TargetingItem[]; locale: L }) {
  const groups = new Map<string, { providers: Set<string>; chips: Map<string, number>; sets: number }>()
  for (const i of items) {
    const key = i.objective ?? 'unknown'
    const g = groups.get(key) ?? { providers: new Set<string>(), chips: new Map<string, number>(), sets: 0 }
    g.providers.add(i.provider)
    g.sets += 1
    for (const c of settingChips(i.settings, locale)) g.chips.set(c, (g.chips.get(c) ?? 0) + 1)
    groups.set(key, g)
  }
  const ordered = [...groups].sort((a, b) => b[1].sets - a[1].sets)

  return (
    <section data-testid="audience-targeting" className="min-w-0 rounded-2xl border border-border bg-surface p-4 md:col-span-2 xl:col-span-3">
      <header className="mb-3 text-sm font-extrabold text-text-primary">{t(locale, 'الاستهداف حسب هدف الحملة', 'Targeting by campaign objective')}</header>
      <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {ordered.map(([objective, g]) => {
          const meta = objectiveMeta(objective)
          return (
            <div key={objective} data-testid={`audience-targeting-${objective}`} className="min-w-0 rounded-xl border border-border p-3" style={{ borderInlineStartWidth: 4, borderInlineStartColor: meta.color }}>
              <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
                <span className="truncate text-sm font-extrabold text-text-primary">{t(locale, `حملات ${meta.ar}`, `${meta.en} objective`)}</span>
                <span className="flex shrink-0 items-center gap-1">
                  {[...g.providers].map((p) => <ProviderMark key={p} provider={p} size={16} bare />)}
                </span>
              </div>
              <div className="flex min-w-0 flex-wrap gap-1.5">
                {[...g.chips.keys()].map((c) => (
                  <span key={c} className="max-w-full break-words rounded-lg bg-surface-secondary px-2 py-1 text-xs font-semibold text-text-primary">{c}</span>
                ))}
                {g.chips.size === 0 && <span className="text-xs text-text-muted">{t(locale, 'استهداف واسع', 'Broad targeting')}</span>}
              </div>
              <p className="tnum mt-2 text-xs text-text-muted"><Num>{g.sets}</Num> {t(locale, 'مجموعة', 'ad groups')}</p>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** The report's audience parts, as the server resolved them — a part that is absent was hidden or has no data. */
export function AudienceReportBlocks({ payload, locale }: { payload: AudienceParts; locale: L }) {
  const delivery = AUDIENCE_DELIVERY_PARTS.flatMap((k) => payload[k]?.groups ?? [])
  const targeting = payload.audience_targeting?.items ?? []
  const site = payload.audience_site?.groups ?? []
  if (delivery.length === 0 && targeting.length === 0 && site.length === 0) return null

  return (
    <div data-testid="live-audience" className="flex min-w-0 flex-col gap-3">
      <h3 className="text-base font-extrabold text-text-primary">{t(locale, 'الجمهور', 'Audience')}</h3>
      {/* REPORT-AUDIENCE-INTERACTIVE-001 — one interactive card: dimension, platform and objective switches, the targeting as marks above the bars. */}
      {delivery.length > 0 ? <Suspense fallback={null}><AudienceInteractive groups={delivery} targeting={targeting} locale={locale} /></Suspense> : targeting.length > 0 && <TargetingList items={targeting} locale={locale} />}
      {site.length > 0 && (
        <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
          {site.map((g) => <SiteGroupCard key={g.dimension} group={g} locale={locale} />)}
        </div>
      )}
    </div>
  )
}

/** AUDIENCE-001 — one printed page of the audience: a slice of the delivery cards, of the targeting, or the site. */
export function AudienceSlideBody({ type, range, payload, named }: { type: string; range?: [number, number]; payload: AudienceParts; named?: readonly string[] }) {
  const [from, to] = range ?? [0, Number.MAX_SAFE_INTEGER]
  // Only the parts the server NAMED: the page ranges were counted over that list, and nothing else is drawn.
  const shown = (k: string) => named === undefined || named.includes(k)
  if (type === '__audience_delivery') {
    const groups = AUDIENCE_DELIVERY_PARTS.filter(shown).flatMap((k) => payload[k]?.groups ?? []).slice(from, to)
    return (
      <div data-testid="audience-slide-delivery">
        <h2 className="mb-1 text-2xl font-extrabold tracking-tight text-text-primary">الجمهور: التسليم المدفوع</h2>
        <p className="mb-3 text-sm text-text-secondary">كل منصة بمقامها — لا تُجمع المنصات ولا الوصول الفريد. «المنطقة» عند المنصة ليست موقع الاستهداف.</p>
        <div className="grid grid-cols-3 gap-3">{groups.map((g) => <DeliveryGroupCard key={`${g.provider}-${g.dimension}`} group={g} locale="ar" />)}</div>
      </div>
    )
  }
  if (type === '__audience_targeting') {
    return (
      <div data-testid="audience-slide-targeting">
        <h2 className="mb-3 text-2xl font-extrabold tracking-tight text-text-primary">الجمهور المستهدف</h2>
        <TargetingList items={shown('audience_targeting') ? (payload.audience_targeting?.items ?? []).slice(from, to) : []} locale="ar" />
      </div>
    )
  }
  if (type === '__audience_site') {
    return (
      <div data-testid="audience-slide-site">
        <h2 className="mb-3 text-2xl font-extrabold tracking-tight text-text-primary">زوار الموقع حسب الدولة والجهاز</h2>
        <div className="grid grid-cols-2 gap-3">{(shown('audience_site') ? payload.audience_site?.groups ?? [] : []).map((g) => <SiteGroupCard key={g.dimension} group={g} locale="ar" />)}</div>
      </div>
    )
  }

  return null
}
