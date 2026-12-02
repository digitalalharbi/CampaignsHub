import { useMemo, useState } from 'react'
import { Crosshair, MapPin, Users } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { platformColor } from '@/features/analytics/platformColor'
import type { DeliveryGroup, TargetingItem } from './types'
import { audienceValueLabel, objectiveMeta, targetRegionLabel } from './labels'

/**
 * REPORT-AUDIENCE-INTERACTIVE-001 — Owner 2026-12-03: «الجمهور … تفاصيل نصية ما احتاجها وجداول غير ابداعية، ممكن تكون بنفس فكرة
 * مقارنة أنواع المحتوى، دائما حاول تدمج ويكون الشكل تفاعلي وابداعي».
 *
 * One card for the whole audience, read like «مقارنة أنواع المحتوى»: the dimension, the platform and the campaign objective are
 * switches, the values are bars with their share set large, and what the campaigns were SET to reach sits above the bars as a strip
 * of marks (regions, radius, age) for the same platform and objective. Each platform keeps its own denominator — platforms are a
 * switch, never added — and a value the platform did not report is not drawn.
 */

type L = 'ar' | 'en'
const t = (l: L, ar: string, en: string) => (l === 'ar' ? ar : en)
const ROWS = 8

const DIMS: Record<string, { ar: string; en: string }> = {
  region: { ar: 'المناطق', en: 'Regions' },
  city: { ar: 'المدن', en: 'Cities' },
  country: { ar: 'الدول', en: 'Countries' },
  age: { ar: 'العمر', en: 'Age' },
  gender: { ar: 'الجنس', en: 'Gender' },
  device: { ar: 'الأجهزة', en: 'Devices' },
  placement: { ar: 'المواضع', en: 'Placements' },
  interests: { ar: 'الاهتمامات', en: 'Interests' },
  professional: { ar: 'مهني', en: 'Professional' },
}

const pct = (r: number) => `${(r * 100).toFixed(r > 0 && r < 0.1 ? 1 : 0)}%`

interface Bar { value: string; impressions: number; parts: { objective: string; impressions: number }[] }

/** Rows merged by the client's word («Asir» and «Asir Region» are one), within ONE platform's group. */
function mergedBars(group: DeliveryGroup, locale: L): Bar[] {
  const by = new Map<string, Bar>()
  for (const r of group.rows) {
    if (r.impressions === null) continue
    const name = audienceValueLabel(group.dimension, r.value, locale)
    const b = by.get(name) ?? { value: name, impressions: 0, parts: [] }
    b.impressions += r.impressions
    for (const p of r.by_objective ?? []) {
      const at = b.parts.find((x) => x.objective === p.objective)
      if (at) at.impressions += p.impressions
      else b.parts.push({ ...p })
    }
    by.set(name, b)
  }

  return [...by.values()]
}

/** What the campaigns of this platform and objective were set to reach, as marks: regions, radius, age. */
function targetingMarks(items: TargetingItem[], locale: L) {
  const regions = new Set<string>()
  const radii = new Set<number>()
  const ages = new Set<string>()
  let branches = 0
  for (const i of items) {
    const s = i.settings ?? {}
    for (const k of ['regions', 'cities', 'locations'] as const) {
      const v = s[k]
      for (const x of Array.isArray(v) ? v : v ? [v] : []) regions.add(targetRegionLabel(x, locale))
    }
    const r = s.radius_m
    const list = (Array.isArray(r) ? r : r !== undefined && r !== null ? [r] : []).map(Number).filter((n) => Number.isFinite(n) && n > 0)
    list.forEach((n) => radii.add(Math.round(n / 1000)))
    branches += list.length
    if (s.age_min !== undefined || s.age_max !== undefined) ages.add(`${s.age_min ?? 13}–${s.age_max ?? '65+'}`)
  }

  return { regions: [...regions], radii: [...radii], ages: [...ages], branches }
}

export function AudienceInteractive({ groups, targeting, locale }: { groups: DeliveryGroup[]; targeting: TargetingItem[]; locale: L }) {
  const dims = useMemo(() => Object.keys(DIMS).filter((d) => groups.some((g) => g.dimension === d && g.rows.some((r) => (r.impressions ?? 0) > 0))), [groups])
  const [dim, setDim] = useState<string>('')
  const activeDim = dims.includes(dim) ? dim : dims[0] ?? ''

  const platforms = useMemo(() => groups.filter((g) => g.dimension === activeDim && g.denominator > 0).sort((a, b) => b.denominator - a.denominator), [groups, activeDim])
  const [provider, setProvider] = useState<string>('')
  const group = platforms.find((g) => g.provider === provider) ?? platforms[0]

  const objectives = useMemo(() => (group?.objectives ?? []).filter((o) => o.impressions > 0).sort((a, b) => b.impressions - a.impressions), [group])
  const [objective, setObjective] = useState<string>('all')
  const activeObjective = objective === 'all' || objectives.some((o) => o.objective === objective) ? objective : 'all'
  const [open, setOpen] = useState(false)

  if (!group) return null

  const merged = mergedBars(group, locale)
  const bars = merged
    .map((b) => ({ ...b, value: b.value, amount: activeObjective === 'all' ? b.impressions : b.parts.find((p) => p.objective === activeObjective)?.impressions ?? 0 }))
    .filter((b) => b.amount > 0)
    .sort((a, b) => b.amount - a.amount)
  const total = bars.reduce((s, b) => s + b.amount, 0)
  const top = bars[0]?.amount ?? 0
  const shown = open ? bars : bars.slice(0, ROWS)
  const color = activeObjective === 'all' ? platformColor(group.provider) : objectiveMeta(activeObjective).color

  const marks = targetingMarks(
    targeting.filter((i) => i.provider === group.provider && (activeObjective === 'all' || (i.objective ?? 'unknown') === activeObjective)),
    locale,
  )
  const hasMarks = marks.regions.length + marks.radii.length + marks.ages.length > 0

  return (
    <section data-testid="audience-interactive" className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label={t(locale, 'البُعد', 'Dimension')} className="inline-flex flex-wrap rounded-lg border border-border p-0.5 text-xs">
          {dims.map((d) => (
            <button key={d} type="button" role="tab" aria-selected={activeDim === d} data-testid={`audience-dim-${d}`} onClick={() => { setDim(d); setOpen(false) }}
              className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${activeDim === d ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface-hover'}`}>
              {t(locale, DIMS[d].ar, DIMS[d].en)}
            </button>
          ))}
        </div>
        {platforms.length > 1 && (
          <div role="tablist" aria-label={t(locale, 'المنصة', 'Platform')} className="inline-flex gap-1">
            {platforms.map((g) => (
              <button key={g.provider} type="button" role="tab" aria-selected={group.provider === g.provider} data-testid={`audience-platform-${g.provider}`}
                onClick={() => { setProvider(g.provider); setObjective('all'); setOpen(false) }}
                className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${group.provider === g.provider ? 'border-brand-500 bg-brand-500/10' : 'border-border opacity-60 hover:opacity-100'}`}>
                <ProviderMark provider={g.provider} size={18} bare />
              </button>
            ))}
          </div>
        )}
      </div>

      {objectives.length > 1 && (
        <div role="tablist" aria-label={t(locale, 'هدف الحملة', 'Campaign objective')} className="flex flex-wrap gap-1.5">
          {[{ objective: 'all', impressions: group.denominator }, ...objectives].map((o) => {
            const meta = o.objective === 'all' ? null : objectiveMeta(o.objective)
            const share = o.objective === 'all' ? null : o.impressions / Math.max(1, objectives.reduce((s, x) => s + x.impressions, 0))
            return (
              <button key={o.objective} type="button" role="tab" aria-selected={activeObjective === o.objective} data-testid={`audience-objective-${o.objective}`}
                onClick={() => { setObjective(o.objective); setOpen(false) }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${activeObjective === o.objective ? 'border-brand-500 bg-brand-500/10 text-brand-600' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                {meta && <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} aria-hidden />}
                {meta ? t(locale, meta.ar, meta.en) : t(locale, 'كل الأهداف', 'All objectives')}
                {share !== null && <span className="tnum opacity-70"><Num>{pct(share)}</Num></span>}
              </button>
            )
          })}
        </div>
      )}

      {hasMarks && (
        <div data-testid="audience-targeting-marks" className="flex flex-wrap gap-1.5">
          {marks.regions.map((r) => (
            <span key={r} className="inline-flex items-center gap-1 rounded-lg bg-surface-secondary px-2 py-1 text-xs font-semibold text-text-primary"><MapPin size={12} aria-hidden />{r}</span>
          ))}
          {marks.radii.map((km) => (
            <span key={km} className="inline-flex items-center gap-1 rounded-lg bg-surface-secondary px-2 py-1 text-xs font-semibold text-text-primary">
              <Crosshair size={12} aria-hidden /><Num>{`${km} ${t(locale, 'كم', 'km')}`}</Num>
              {marks.branches > 1 && <span className="tnum text-text-muted">× <Num>{marks.branches}</Num></span>}
            </span>
          ))}
          {marks.ages.map((a) => (
            <span key={a} className="inline-flex items-center gap-1 rounded-lg bg-surface-secondary px-2 py-1 text-xs font-semibold text-text-primary"><Users size={12} aria-hidden /><Num>{a}</Num></span>
          ))}
        </div>
      )}

      <ul data-testid="audience-bars" className="flex flex-col gap-2.5">
        {shown.map((b, i) => {
          const width = top > 0 ? Math.max(3, Math.round((b.amount / top) * 100)) : 0
          const parts = activeObjective === 'all' ? b.parts.filter((p) => p.impressions > 0).sort((x, y) => y.impressions - x.impressions) : []
          return (
            <li key={b.value} data-testid="audience-row" className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-1.5 font-bold text-text-primary">
                  <span className="truncate">{b.value}</span>
                  {i === 0 && bars.length > 1 && <span className="rounded bg-success/15 px-1.5 py-0.5 text-xs font-bold text-success">{t(locale, 'الأعلى', 'Top')}</span>}
                </span>
                <span className="tnum shrink-0 text-base font-extrabold text-text-primary"><Num>{pct(total > 0 ? b.amount / total : 0)}</Num></span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                {parts.length > 1 ? (
                  <div className="flex h-full" style={{ width: `${width}%` }}>
                    {parts.map((p) => <span key={p.objective} className="block h-full first:rounded-s-full last:rounded-e-full" style={{ width: `${(p.impressions / b.amount) * 100}%`, background: objectiveMeta(p.objective).color }} />)}
                  </div>
                ) : (
                  <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${width}%`, background: parts.length === 1 ? objectiveMeta(parts[0].objective).color : color }} />
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {bars.length > ROWS && (
        <button type="button" className="self-start text-xs font-bold text-brand-600" onClick={() => setOpen((v) => !v)}>
          {open ? t(locale, 'أقل', 'Less') : t(locale, `الكل (${bars.length})`, `All (${bars.length})`)}
        </button>
      )}
    </section>
  )
}
