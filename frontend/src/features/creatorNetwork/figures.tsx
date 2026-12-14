/*
 * CREATOR-ANALYSIS-001 — the creator's figures drawn with the same shapes the product draws an advertisement with
 * (Owner 2026-12-14: «use these same ones»): the dialog's figure tiles, the content score card, the funnel rows and the
 * product's charts. Nothing here is a second visual language.
 */
import type { ReactNode } from 'react'
import { Eye, Heart, MessageCircle, Repeat2, Timer, type LucideIcon } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { MetricLineChart, PlatformDonutChart, RankingBarChart } from '@/features/analytics/charts'
import { compact } from '@/features/influencers/compact'
import type { Audience, Shares } from './api'
import type { Piece, StatKey } from './ContentPopup'
import { judge, type Measure, type MeasureKey, type Tone } from './score'

export const MEASURES: Record<MeasureKey, { ar: string; en: string; Icon: LucideIcon }> = {
  views: { ar: 'المشاهدات', en: 'Views', Icon: Eye },
  watch: { ar: 'مدة المشاهدة', en: 'Watch time', Icon: Timer },
  likes: { ar: 'الإعجاب', en: 'Likes', Icon: Heart },
  comments: { ar: 'التعليق', en: 'Comments', Icon: MessageCircle },
  shares: { ar: 'المشاركة', en: 'Shares', Icon: Repeat2 },
}

/** A small rate keeps two decimals: 3 comments in 16,000 views is 0.02%, never «0.0%». */
export const percent = (value: number): string => `${value >= 1 ? value.toFixed(1) : value.toFixed(2)}%`

export const figure = (m: Pick<Measure, 'key'>, value: number): string => (m.key === 'views' ? compact(value) : m.key === 'watch' ? `${value.toFixed(1)}s` : percent(value))

/** The reason behind a colour, in the measured numbers themselves. */
export function because(m: Measure, ar: boolean): string {
  const name = ar ? MEASURES[m.key].ar : MEASURES[m.key].en
  const basis = m.count !== null && m.views !== null ? (ar ? `${m.count.toLocaleString('en-US')} من ${m.views.toLocaleString('en-US')} مشاهدة = ` : `${m.count.toLocaleString('en-US')} of ${m.views.toLocaleString('en-US')} views = `) : ''

  return `${name}: ${basis}${figure(m, m.value)}${ar ? `، والمعتاد ${figure(m, m.usual)}` : `, usual ${figure(m, m.usual)}`}`
}

export function headline(measures: Measure[], ar: boolean): string {
  const sorted = [...measures].sort((a, b) => b.ratio - a.ratio)
  const best = sorted[0]
  const worst = sorted[sorted.length - 1]
  const name = (m: Measure) => (ar ? MEASURES[m.key].ar : MEASURES[m.key].en)
  if (worst.tone === 'low') return ar ? `${name(worst)} أقل من المعتاد` : `${name(worst)} below usual`
  if (best.tone === 'good') return ar ? `${name(best)} أعلى من المعتاد` : `${name(best)} above usual`

  return ar ? 'مثل المعتاد' : 'As usual'
}

const TONE: Record<Tone, string> = { good: 'border-success/40 text-success', fair: 'border-warning/40 text-warning', low: 'border-danger/40 text-danger' }
const RING: Record<Tone, string> = { good: 'var(--color-success, #1D9E75)', fair: 'var(--color-warning, #EF9F27)', low: 'var(--color-danger, #E24B4A)' }

/** The content score card, fed by a comparison with the creator's usual. Nothing comparable, nothing drawn. */
export function ScoreCard({ piece, all, ar }: { piece: Piece; all: Piece[]; ar: boolean }) {
  const judged = judge(piece, all)
  if (!judged) return null
  const tone: Tone = judged.score >= 55 ? 'good' : judged.score >= 45 ? 'fair' : 'low'
  const around = 2 * Math.PI * 22

  return (
    <section data-testid="content-score" data-score={judged.score} className="flex items-center gap-3 rounded-xl border border-border p-3">
      <svg width="56" height="56" viewBox="0 0 56 56" role="img" aria-label={`${judged.score}/100`} className="shrink-0">
        <circle cx="28" cy="28" r="22" fill="none" stroke="currentColor" className="text-border" strokeWidth="6" />
        <circle cx="28" cy="28" r="22" fill="none" stroke={RING[tone]} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(Math.min(100, judged.score) / 100) * around} ${around}`} transform="rotate(-90 28 28)" />
        <text x="28" y="33" textAnchor="middle" fontSize="15" fontWeight="700" fill="currentColor" className="tnum text-text-primary">{judged.score}</text>
      </svg>
      <div className="grid min-w-0 flex-1 gap-1.5">
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(84px,1fr))] gap-1.5">
          {judged.measures.map((m) => {
            const { Icon } = MEASURES[m.key]

            return (
              <li key={m.key} data-grade={m.tone} title={because(m, ar)} className={`flex flex-col items-center rounded-lg border px-1 py-1 ${TONE[m.tone]}`}>
                <Icon size={15} aria-hidden />
                <span className="text-xs font-semibold leading-tight text-text-secondary">{ar ? MEASURES[m.key].ar : MEASURES[m.key].en}</span>
                <span className="tnum text-xs font-bold"><Num>{figure(m, m.value)}</Num></span>
                <span className="tnum text-xs leading-tight text-text-muted">{ar ? 'المعتاد' : 'Usual'} <Num>{figure(m, m.usual)}</Num></span>
              </li>
            )
          })}
        </ul>
        <span data-testid="content-score-line" className="min-w-0 text-xs font-bold leading-snug text-text-primary">{headline(judged.measures, ar)}</span>
      </div>
    </section>
  )
}

/** The dialog's figure tiles. */
export function Tiles({ items }: { items: Array<{ key: string; label: string; value: string; note?: ReactNode }> }) {
  if (items.length === 0) return null

  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(104px,1fr))] gap-1.5">
      {items.map((f) => (
        <div key={f.key} className="rounded-lg bg-surface-secondary p-2 text-center">
          <dt className="text-xs font-semibold leading-tight text-text-muted">{f.label}</dt>
          <dd className="tnum text-sm font-bold text-text-primary"><Num>{f.value}</Num></dd>
          {f.note}
        </div>
      ))}
    </dl>
  )
}

/** Funnel rows, as the advertisement's own. */
export function Funnel({ title, rows, testid = 'funnel' }: { title: string; testid?: string; rows: Array<{ key: string; label: string; value: number; share: string | null; width: number }> }) {
  if (rows.length < 2) return null

  return (
    <section data-testid={testid} className="rounded-xl border border-border p-3">
      <h4 className="mb-2 text-sm font-bold text-text-primary">{title}</h4>
      <ol className="grid gap-1.5">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-xs">
            <span className="truncate font-semibold text-text-secondary">{r.label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-surface-secondary"><span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.max(4, r.width)}%` }} /></span>
            <span className="tnum font-bold text-text-primary"><Num>{compact(r.value)}</Num>{r.share && <span className="ms-1 font-semibold text-text-muted"><Num>{r.share}</Num></span>}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** From views to each answer: every share is of the VIEWS, not of the row above — liking is not a step toward sharing. */
export function fromViews(posts: Piece[], ar: boolean) {
  const views = posts.reduce((s, p) => s + (p.stats.views ?? 0), 0)
  if (!views) return []
  const rows = ([['likes', 'الإعجاب', 'Likes'], ['comments', 'التعليق', 'Comments'], ['shares', 'المشاركة', 'Shares'], ['saves', 'الحفظ', 'Saves']] as Array<[StatKey, string, string]>)
    .flatMap(([key, nameAr, en]) => {
      const both = posts.filter((p) => p.stats.views && p.stats[key] != null)
      if (both.length === 0) return []
      const of = both.reduce((s, p) => s + (p.stats.views as number), 0)
      const count = both.reduce((s, p) => s + (p.stats[key] as number), 0)

      // Square root, so a small answer is still a visible bar beside every view.
      return [{ key: key as string, label: ar ? nameAr : en, value: count, share: percent((count / of) * 100), width: Math.round(Math.sqrt(count / of) * 100) }]
    })

  return [{ key: 'views', label: ar ? 'المشاهدات' : 'Views', value: views, share: null, width: 100 }, ...rows]
}

export function Panel({ title, children, testid }: { title: string; children: ReactNode; testid?: string }) {
  return (
    <section data-testid={testid} className="min-w-0 rounded-xl border border-border p-3">
      <h4 className="mb-2 text-sm font-bold text-text-primary">{title}</h4>
      {children}
    </section>
  )
}

/** Views, post by post in the order they went out, on the product's line chart. */
export function ViewsChart({ posts, ar, height = 180 }: { posts: Piece[]; ar: boolean; height?: number }) {
  const data = posts.filter((p) => p.stats.views != null && p.published_at).sort((a, b) => (a.published_at as string).localeCompare(b.published_at as string)).slice(-30)
    .map((p) => ({ date: (p.published_at as string).slice(0, 10), views: p.stats.views, answers: (p.stats.likes ?? 0) + (p.stats.comments ?? 0) + (p.stats.shares ?? 0) }))
  if (data.length < 3) return null

  return (
    <Panel title={ar ? 'المشاهدات والتفاعل' : 'Views and engagement'} testid="views-chart">
      <MetricLineChart data={data} height={height} series={[{ key: 'views', name: ar ? 'المشاهدات' : 'Views', color: 'var(--brand-600)', kind: 'num' }, { key: 'answers', name: ar ? 'التفاعل' : 'Engagement', color: 'var(--info)', kind: 'num' }]} />
    </Panel>
  )
}

const sorted = (shares: Shares | undefined) => Object.entries(shares ?? {}).sort((a, b) => b[1] - a[1])

const GENDER: Record<string, { ar: string; en: string }> = { female: { ar: 'نساء', en: 'Women' }, male: { ar: 'رجال', en: 'Men' }, other: { ar: 'غير محدد', en: 'Other' } }

function country(code: string, ar: boolean): string {
  return /^[A-Z]{2}$/.test(code) ? new Intl.DisplayNames([ar ? 'ar' : 'en'], { type: 'region' }).of(code) ?? code : code
}

function Shares({ title, rows }: { title: string; rows: Array<[string, number]> }) {
  if (rows.length === 0) return null

  return (
    <Panel title={title}>
      <ol className="grid gap-1.5">
        {rows.slice(0, 6).map(([label, value]) => (
          <li key={label} className="grid grid-cols-[6rem_1fr_auto] items-center gap-2 text-xs">
            <span className="truncate font-semibold text-text-secondary" title={label}>{label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-surface-secondary"><span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, value)}%` }} /></span>
            <span className="tnum font-bold text-text-primary"><Num>{`${value}%`}</Num></span>
          </li>
        ))}
      </ol>
    </Panel>
  )
}

export function AudienceSection({ audience, ar }: { audience: Audience; ar: boolean }) {
  const gender = sorted(audience.gender).map(([k, v]) => ({ name: GENDER[k] ? (ar ? GENDER[k].ar : GENDER[k].en) : k, value: v }))
  const countries = sorted(audience.countries).map(([k, v]): [string, number] => [country(k, ar), v])
  const ages = sorted(audience.ages)
  const interests = sorted(audience.interests)
  const byAge = Object.entries(audience.age_gender ?? {}).sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10)).map(([age, s]) => ({ label: age, ...s }))
  if (gender.length + ages.length + countries.length + interests.length === 0) return null

  return (
    <section className="flex flex-wrap gap-3 [&>*]:flex-[1_1_260px]" data-testid="cn-audience">
      {gender.length > 0 && (
        <Panel title={ar ? 'الجنس' : 'Gender'}>
          <PlatformDonutChart data={gender} colorBy="series" height={180} valueKind="num" />
        </Panel>
      )}
      {byAge.length > 0 && (
        <Panel title={ar ? 'العمر والجنس' : 'Age and gender'}>
          <RankingBarChart data={byAge} height={200} bars={(['female', 'male'] as const).map((k) => ({ key: k, name: ar ? GENDER[k].ar : GENDER[k].en, kind: 'num' as const }))} />
        </Panel>
      )}
      <Shares title={ar ? 'الأعمار' : 'Ages'} rows={ages} />
      <Shares title={ar ? 'الدول' : 'Countries'} rows={countries} />
      <Shares title={ar ? 'الاهتمامات' : 'Interests'} rows={interests} />
    </section>
  )
}
