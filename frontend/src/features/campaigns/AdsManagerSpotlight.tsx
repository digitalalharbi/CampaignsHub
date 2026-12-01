import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Image as ImageIcon, PlayCircle, Trophy } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { compact, num } from '@/features/analytics/format'
import { listCreatives, type CreativeCard } from '@/features/content/api'
import { PosterImage } from '@/features/content/PosterImage'
import { mediaFitClass, readPreview } from '@/features/content/adPreview'
import { withMark } from '@/lib/money/mark'
import { campaignResult, resultLabel } from './campaignResult'

/**
 * ADS-SETS-VISUAL-001 (Owner 2026-12-01, «هذي البيانات محدودة جدا وغير ابداعية» — the ad sets and ads levels as a project
 * manager reads them). Above the table, the level's leaders as cards: the ad's own cover (ads level), the platform's mark,
 * the name on two lines, its share of the level's spend as a bar, and three figures — spend, the objective's own result and
 * its return or cost. A card opens the same details the table row opens.
 *
 * Every figure is the row's own (the same metric endpoints the table reads); nothing is computed that the table does not
 * already show, so the cards and the table can never disagree. Leaders are ranked by the objective's result, then spend.
 */

export interface SpotlightRow {
  id: string
  name: string
  provider: string | null
  objective: string | null
  totals: Record<string, unknown>
  externalId: string | null
}

/** The period's content, keyed by every platform ad id the library names under it — an ad's cover, never guessed. */
export function useAdCovers(projectId: string | null, range: { from: string; to: string }, enabled: boolean) {
  const library = useQuery({
    queryKey: ['ads-manager', 'ad-covers', projectId, range.from, range.to],
    queryFn: () => listCreatives({ from: range.from, to: range.to, sort: 'spend', per_page: 100 }, projectId),
    enabled: enabled && !!projectId,
    staleTime: 5 * 60_000,
  })
  return useMemo(() => {
    const map = new Map<string, CreativeCard>()
    for (const c of library.data?.creatives ?? []) {
      for (const a of c.ads ?? []) if (a.external_id && !map.has(a.external_id)) map.set(a.external_id, c)
    }
    return map
  }, [library.data])
}

export function AdThumb({ creative, size = 'sm' }: { creative: CreativeCard | undefined; size?: 'sm' | 'lg' }) {
  const box = size === 'lg' ? 'h-24 w-[54px]' : 'h-10 w-[23px]'
  if (!creative) return null
  const read = readPreview(creative.preview, true)
  const src = read.kind === 'image' ? read.src : read.kind === 'video' ? read.poster : read.kind === 'collection' ? read.src : null
  const fallback = (
    <span className="flex size-full items-center justify-center bg-surface-secondary text-text-muted">
      {read.kind === 'video' ? <PlayCircle size={12} aria-hidden /> : <ImageIcon size={12} aria-hidden />}
    </span>
  )
  return (
    <span className={`relative block shrink-0 overflow-hidden rounded-md border border-border bg-surface-secondary ${box}`} data-testid="ads-manager-ad-thumb">
      {src ? <PosterImage src={src} alt={creative.name} loading="lazy" className={`size-full ${mediaFitClass(null, 'vertical', 'thumb')}`} fallback={fallback} /> : fallback}
      {read.kind === 'video' && <PlayCircle size={14} className="absolute bottom-1 end-1 text-white" aria-hidden />}
    </span>
  )
}

export function AdsManagerSpotlight({ rows, covers, currency, ar, onOpen, testId }: {
  rows: SpotlightRow[]
  covers: Map<string, CreativeCard> | null
  currency: string | null
  ar: boolean
  onOpen: (id: string) => void
  testId: string
}) {
  const ranked = useMemo(() => {
    const spendOf = (r: SpotlightRow) => Number(r.totals.spend) || 0
    return rows
      .filter((r) => spendOf(r) > 0)
      .map((r) => ({ r, result: campaignResult(r.objective, r.totals), spend: spendOf(r) }))
      .sort((a, b) => (Number(b.result.value) || 0) - (Number(a.result.value) || 0) || b.spend - a.spend)
      .slice(0, 4)
  }, [rows])
  const total = rows.reduce((t, r) => t + (Number(r.totals.spend) || 0), 0)
  if (ranked.length < 2) return null

  return (
    <div className="grid grid-cols-2 gap-2 border-b border-border p-3 lg:grid-cols-4" data-testid={testId}>
      {ranked.map(({ r, result, spend }, i) => {
        const roas = Number(r.totals.roas)
        const cost = result.value ? spend / Number(result.value) : null
        const share = total > 0 ? spend / total : 0
        const cover = covers && r.externalId ? covers.get(r.externalId) : undefined
        return (
          <button key={r.id} type="button" onClick={() => onOpen(r.id)} data-testid={`${testId}-card`}
            className="group flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-3 text-start transition-colors hover:border-border-strong">
            <span className="flex min-w-0 items-start gap-2.5">
              {cover ? <AdThumb creative={cover} size="lg" /> : null}
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-center gap-1.5">
                  {r.provider && <ProviderMark provider={r.provider} size={18} bare />}
                  {i === 0 && <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-bold text-warning"><Trophy size={10} aria-hidden />{ar ? 'الأفضل' : 'Top'}</span>}
                </span>
                <span dir="auto" title={r.name} className="line-clamp-2 break-words text-xs font-bold leading-snug text-text-primary group-hover:underline">{r.name}</span>
              </span>
            </span>
            <span className="flex items-center gap-2" title={ar ? 'حصته من الإنفاق' : 'Share of spend'}>
              <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                <span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.max(4, Math.round(share * 100))}%` }} />
              </span>
              <span className="tnum text-[11px] font-semibold text-text-muted"><Num>{`${Math.round(share * 100)}%`}</Num></span>
            </span>
            <span className="grid grid-cols-3 gap-1 text-center">
              <Fig label={ar ? 'الإنفاق' : 'Spend'} value={withMark(compact(spend), currency)} />
              <Fig label={resultLabel(result, ar)} value={result.value === null ? '—' : num(Number(result.value))} />
              {Number.isFinite(roas) && roas > 0
                ? <Fig label={ar ? 'العائد' : 'ROAS'} value={`${roas.toFixed(2)}×`} />
                : <Fig label={ar ? 'التكلفة' : 'Cost'} value={cost === null ? '—' : withMark(cost.toFixed(2), currency)} />}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function Fig({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex min-w-0 flex-col rounded-lg bg-surface-secondary px-1 py-1">
      <span className="truncate text-[10px] font-semibold text-text-muted">{label}</span>
      <span className="tnum truncate text-xs font-extrabold text-text-primary"><Num>{value}</Num></span>
    </span>
  )
}
