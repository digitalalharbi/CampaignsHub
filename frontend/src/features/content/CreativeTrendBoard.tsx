import { useState } from 'react'
import { MetricLineChart } from '@/features/analytics/charts'
import type { CreativeDetail } from './api'
import { metricLabel } from './metrics'

const SERIES = [
  { key: 'spend', kind: 'money' },
  { key: 'conversions', kind: 'num' },
  { key: 'revenue', kind: 'money' },
  { key: 'clicks', kind: 'compact' },
  { key: 'impressions', kind: 'compact' },
  { key: 'video_views', kind: 'compact' },
  { key: 'video_p100', kind: 'compact' },
] as const

/** One measured series at a time: money, counts and views never compete for a shared scale. */
export function CreativeTrendBoard({ data, locale, currency }: { data: CreativeDetail; locale: 'ar' | 'en'; currency: string }) {
  const ar = locale === 'ar'
  const [grain, setGrain] = useState<'daily' | 'weekly'>('daily')
  const [selected, setSelected] = useState('spend')
  const weekly = data.weekly ?? []
  const rows = grain === 'daily' ? data.trend : weekly.map((w) => ({ ...w, date: `${ar ? 'الأسبوع' : 'Week'} ${w.week}` }))
  const points = rows as Array<Record<string, unknown>>
  const available = SERIES.filter((s) => points.some((r) => { const v = r[s.key]; return typeof v === 'number' && Number.isFinite(v) }))
  const active = available.find((s) => s.key === selected) ?? available[0]
  if (data.trend.length === 0 && weekly.length === 0) return null
  const title = ar ? 'الاتجاه الزمني' : 'Trend over time'
  const pill = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? 'border-brand-500 bg-brand-500/10 text-brand-600' : 'border-border text-text-secondary hover:bg-surface-hover'}`

  return (
    <section className="min-w-0 rounded-xl border border-border bg-surface p-3" data-testid="creative-trend">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-text-primary">{title}</h2>
        <div className="flex gap-1" role="group" aria-label={title}>
          {(['daily', 'weekly'] as const).map((option) => (
            <button key={option} type="button" aria-pressed={grain === option} disabled={option === 'weekly' && weekly.length === 0} onClick={() => setGrain(option)}
              className={`${pill(grain === option)} disabled:opacity-40`}>{option === 'daily' ? (ar ? 'يومي' : 'Daily') : (ar ? 'أسبوعي' : 'Weekly')}</button>
          ))}
        </div>
      </div>
      <div className="mb-1.5 flex flex-wrap gap-1.5" role="group" aria-label={ar ? 'المؤشرات' : 'Metrics'}>
        {available.map((s) => <button key={s.key} type="button" data-testid={`creative-trend-${s.key}`} aria-pressed={active?.key === s.key} className={pill(active?.key === s.key)} onClick={() => setSelected(s.key)}>{metricLabel(s.key, locale)}</button>)}
      </div>
      {active ? <MetricLineChart data={points} currency={currency} height={176} series={[{ ...active, name: metricLabel(active.key, locale) }]} /> :
        <p className="text-xs text-text-muted">{ar ? 'لا تتوفر بيانات لهذه الفترة.' : 'No data for this period.'}</p>}
    </section>
  )
}
