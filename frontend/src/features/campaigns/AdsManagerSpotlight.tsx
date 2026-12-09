import { useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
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

/**
 * The content behind a set of platform ad ids, keyed by every ad id the library names under it — an ad's cover, never guessed.
 *
 * ENTITY-COVERS-001 (Owner 2026-12-09: «اعتمد دائماً المحتويات يجب إظهار كفر للمحتوى في كل مكان وليس الاسم فقط») — asked BY
 * the ads on screen, not as «the period's top 100 by spend»: the library answers at most 60 creatives a page, so an ad
 * outside the top 60 was drawn by its name alone. Each page of up to 60 ids is one request; a creative carries every ad
 * id it ran under, so one answer covers all of them.
 */
const IDS_PER_PAGE = 60

export function useCoversByAdIds(projectId: string | null, adIds: Array<string | null | undefined>, enabled = true) {
  const key = useMemo(() => [...new Set(adIds.filter((x): x is string => typeof x === 'string' && x !== ''))].sort().join('|'), [adIds])
  const chunks = useMemo(() => {
    const ids = key === '' ? [] : key.split('|')
    const out: string[][] = []
    for (let i = 0; i < ids.length; i += IDS_PER_PAGE) out.push(ids.slice(i, i + IDS_PER_PAGE))
    return out
  }, [key])
  const pages = useQueries({
    queries: chunks.map((chunk) => ({
      queryKey: ['ad-covers', projectId, chunk],
      queryFn: () => listCreatives({ ad_ids: chunk, per_page: IDS_PER_PAGE }, projectId),
      enabled: enabled && !!projectId,
      staleTime: 5 * 60_000,
    })),
  })
  const stamp = pages.map((p) => p.dataUpdatedAt).join(',')
  const map = useMemo(() => {
    const out = new Map<string, CreativeCard>()
    for (const p of pages) {
      for (const c of p.data?.creatives ?? []) {
        for (const a of c.ads ?? []) if (a.external_id && !out.has(a.external_id)) out.set(a.external_id, c)
      }
    }
    return out
    // `stamp` changes exactly when a page's answer does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp])
  return { map, pending: enabled && !!projectId && pages.some((p) => p.isPending) }
}

/** The ads table's covers: the ads on screen, by their own platform ids. */
export function useAdCovers(projectId: string | null, adIds: Array<string | null | undefined>, enabled: boolean) {
  return useCoversByAdIds(projectId, enabled ? adIds : [], enabled).map
}

/**
 * ENTITY-COVERS-001 — the content a campaign or an ad set ran, its covers by spend over the page's own period: the popup of
 * a campaign or an ad set shows what it is made of, not only its name.
 */
export function useEntityCovers(projectId: string | null, range: { from: string; to: string }, by: { campaign_ids?: string[]; ad_set_ids?: string[] } | null) {
  const q = useQuery({
    queryKey: ['entity-covers', projectId, range.from, range.to, by],
    queryFn: () => listCreatives({ from: range.from, to: range.to, sort: 'spend', per_page: 8, ...by }, projectId),
    enabled: !!projectId && by !== null,
    staleTime: 5 * 60_000,
  })
  return { covers: q.data?.creatives ?? [], total: q.data?.total ?? q.data?.creatives?.length ?? 0, pending: by !== null && q.isPending }
}

const THUMB_BOX = { sm: 'h-10 w-[23px]', md: 'h-[72px] w-[41px]', lg: 'h-24 w-[54px]', xl: 'h-40 w-[90px]' } as const

/**
 * `placeholder` — ENTITY-COVERS-001: where an ad's cover is not (yet) known its place is still held by an empty frame, so a
 * list of ads stays one column of covers instead of names that jump left and right.
 */
export function AdThumb({ creative, size = 'sm', placeholder = false }: { creative: CreativeCard | undefined; size?: keyof typeof THUMB_BOX; placeholder?: boolean }) {
  const box = THUMB_BOX[size]
  if (!creative) {
    return placeholder ? (
      <span className={`flex shrink-0 items-center justify-center rounded-md border border-dashed border-border bg-surface-secondary text-text-muted ${box}`} data-testid="ads-manager-ad-thumb-empty" aria-hidden>
        <ImageIcon size={size === 'sm' ? 11 : 16} />
      </span>
    ) : null
  }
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
