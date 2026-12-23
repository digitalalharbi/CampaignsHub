import { useMemo, useState } from 'react'
import { LayoutGrid, Rows3, Search } from 'lucide-react'
import { AdPoster } from '@/features/content/AdPoster'
import type { CreativeCard } from '@/features/content/api'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'

/** One content item as the gallery draws it: the library's own card plus the figures the table already formats. */
export interface GalleryItem {
  card: CreativeCard
  spend: { value: number | null; text: string }
  impressions: { value: number | null; text: string }
  clicks: { value: number | null; text: string }
  ctr: { value: number | null; text: string }
}

type SortKey = 'spend' | 'clicks' | 'impressions' | 'ctr'

/**
 * Content gallery — every content item SHOWN (cover, platform mark, its figures) and ordered, searched and
 * opened from one place. Presentation only: it reads the figures the table beside it formats, so the two
 * views can never disagree. Names stay a one-line tooltip-bearing caption, never the way to tell items apart.
 */
export function ContentGallery({ items, ar, onOpen, view, onView }: {
  items: GalleryItem[]
  ar: boolean
  onOpen: (card: CreativeCard) => void
  view: 'gallery' | 'table'
  onView: (v: 'gallery' | 'table') => void
}) {
  const [sort, setSort] = useState<SortKey>('spend')
  const [q, setQ] = useState('')

  const sorts: Array<{ key: SortKey; label: string }> = [
    { key: 'spend', label: ar ? 'الإنفاق' : 'Spend' },
    { key: 'clicks', label: ar ? 'النقرات' : 'Clicks' },
    { key: 'impressions', label: ar ? 'الظهور' : 'Impressions' },
    { key: 'ctr', label: 'CTR' },
  ]

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return items
      .filter((i) => needle === '' || `${i.card.name ?? ''} ${i.card.campaign_name ?? ''}`.toLowerCase().includes(needle))
      .sort((a, b) => (b[sort].value ?? -1) - (a[sort].value ?? -1))
  }, [items, q, sort])

  const pill = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${on ? 'border-brand-500 bg-brand-500/10 text-brand-600' : 'border-border text-text-secondary hover:bg-surface-hover'}`

  return (
    <div data-testid="content-gallery-bar" className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={ar ? 'العرض' : 'View'} className="inline-flex gap-1">
          <button type="button" aria-pressed={view === 'gallery'} onClick={() => onView('gallery')} className={pill(view === 'gallery')}>
            <LayoutGrid size={14} aria-hidden />{ar ? 'معرض' : 'Gallery'}
          </button>
          <button type="button" aria-pressed={view === 'table'} onClick={() => onView('table')} className={pill(view === 'table')}>
            <Rows3 size={14} aria-hidden />{ar ? 'جدول' : 'Table'}
          </button>
        </div>
        {view === 'gallery' && (
          <>
            <label className="relative min-w-0 flex-1 basis-40">
              <Search size={14} aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={ar ? 'بحث' : 'Search'}
                aria-label={ar ? 'بحث في المحتوى' : 'Search content'}
                className="h-9 w-full rounded-full border border-border bg-surface ps-9 pe-3 text-sm outline-none focus:border-brand-500"
              />
            </label>
            <div role="group" aria-label={ar ? 'ترتيب' : 'Sort'} className="inline-flex flex-wrap gap-1">
              {sorts.map((s) => (
                <button key={s.key} type="button" aria-pressed={sort === s.key} onClick={() => setSort(s.key)} className={pill(sort === s.key)}>{s.label}</button>
              ))}
            </div>
          </>
        )}
      </div>

      {view === 'gallery' && (
        <ul data-testid="content-gallery" className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {shown.map(({ card, spend, clicks, ctr }) => (
            <li key={card.id} className="min-w-0">
              <button
                type="button"
                onClick={() => onOpen(card)}
                title={card.name ?? ''}
                data-testid={`gallery-card-${card.id}`}
                className="group flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface text-start transition-colors hover:border-brand-400"
              >
                <span className="relative block aspect-[4/5] w-full bg-surface-secondary">
                  <AdPoster preview={card.preview} name={card.name ?? ''} className="size-full" fit="cover" testid={`gallery-poster-${card.id}`} />
                  <span className="absolute start-2 top-2 inline-flex rounded-full bg-surface/90 p-1"><ProviderMark provider={card.provider} size={16} bare /></span>
                </span>
                <span className="flex flex-col gap-1.5 p-2.5">
                  <Num className="tnum text-base font-bold text-text-primary">{spend.text}</Num>
                  <span className="flex flex-wrap gap-1 text-[11px] font-semibold text-text-secondary">
                    <Num className="tnum rounded-full bg-surface-secondary px-2 py-0.5" title={ar ? 'النقرات' : 'Clicks'}>{clicks.text}</Num>
                    <Num className="tnum rounded-full bg-surface-secondary px-2 py-0.5" title="CTR">{ctr.text}</Num>
                  </span>
                  <span className="truncate text-[11px] text-text-muted">{card.name}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
