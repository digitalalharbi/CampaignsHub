import { useEffect, useState } from 'react'
import { Layers } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { PeriodText } from '@/components/ui/PeriodText'
import { numberFormatter } from '@/lib/numerals'
import { withMark } from '@/lib/money/mark'
import { ContentGroupDialog } from '@/features/content/ContentGroupDialog'
import { groupByContent, readGroup } from '@/features/content/contentGroups'
import type { ReportAd } from '../ReportAdsSection'
import { fetchLiveContent } from '../api'
import { asContent } from './LiveContent'

/**
 * CONTENT-GROUP-AGGREGATE-001 — on a live link, the ads that are one content (same creator in the agency's name) shown as one
 * card above «كل المحتوى», opening the content's total across platforms.
 */
export type OpenGroup = (items: ReportAd[], title: string) => void

const int = numberFormatter('en-US', { maximumFractionDigits: 0 })
const dec = numberFormatter('en-US', { maximumFractionDigits: 2 })

export function ContentGroupStrip({ rows, currency, ar, onOpen }: { rows: ReportAd[]; currency: string | null; ar: boolean; onOpen: OpenGroup }) {
  const groups = groupByContent(rows as Record<string, unknown>[] as (ReportAd & Record<string, unknown>)[])
  if (groups.length === 0) return null

  return (
    <section data-testid="live-content-groups">
      {/* CONTENT-GROUPS-HEADING-001 — the space under the title is its wrapper's: `tokens.css` zeroes a heading's own margin, so `mb-3` on the h3 left it touching the first card. */}
      <div className="mb-3">
        <h3 className="text-base font-bold tracking-tight text-text-primary">{ar ? 'المحتوى في كل المنصات' : 'Content across platforms'}</h3>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {groups.slice(0, 8).map((g) => {
          const t = readGroup(g.items).totals
          const figures = [
            t.spend !== null ? { label: ar ? 'الإنفاق' : 'Spend', value: withMark(int.format(t.spend), currency) } : null,
            t.orders !== null ? { label: ar ? 'الطلبات' : 'Orders', value: int.format(t.orders) } : null,
            t.roas !== null ? { label: ar ? 'العائد' : 'ROAS', value: `${dec.format(t.roas)}×` } : null,
          ].filter((f): f is { label: string; value: string } => f !== null)

          return (
            <button
              key={g.key}
              type="button"
              data-testid="live-content-group"
              data-group={g.key}
              onClick={() => onOpen(g.items, g.label)}
              className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-3 text-start transition-colors hover:border-brand-400"
            >
              <div className="flex items-center gap-2">
                <Layers size={16} className="shrink-0 text-brand-600" aria-hidden />
                <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-bold text-text-primary">{g.label}</span>
                <span className="tnum text-xs text-text-muted"><Num>{ar ? `${g.items.length} إعلانات` : `${g.items.length} ads`}</Num></span>
              </div>
              <div className="flex items-center gap-1.5">
                {g.providers.map((p) => <ProviderMark key={p} provider={p} size={18} />)}
              </div>
              {figures.length > 0 && (
                <dl className="mt-auto grid gap-1.5" style={{ gridTemplateColumns: `repeat(${figures.length}, minmax(0, 1fr))` }}>
                  {figures.map((f) => (
                    <div key={f.label} className="rounded-lg bg-surface-secondary px-1 py-1.5 text-center">
                      <dt className="truncate text-xs font-semibold text-text-muted">{f.label}</dt>
                      <dd className="tnum whitespace-nowrap text-xs font-bold text-text-primary"><Num>{f.value}</Num></dd>
                    </div>
                  ))}
                </dl>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}

/**
 * The group's dialog on a live link. The list rows carry only what the link's own columns show, so each member's full figures
 * (views, watch-through, carts) are read through the same drilldown one ad opens with; a member that cannot be read keeps the
 * list's figures.
 */
export function LiveContentGroupDetail({
  token,
  secret,
  title,
  items,
  from,
  to,
  drilldown,
  currency,
  ar,
  onClose,
}: {
  token: string
  secret?: string
  title: string
  items: ReportAd[]
  from: string
  to: string
  drilldown: boolean
  currency: string
  ar: boolean
  onClose: () => void
}) {
  const [full, setFull] = useState<ReportAd[] | null>(drilldown ? null : items)

  useEffect(() => {
    if (!drilldown) return
    let live = true
    setFull(null)
    Promise.all(items.map((item) => (item.content_key
      ? fetchLiveContent(token, item.content_key, { from, to, password: secret })
        .then(({ status, envelope }) => (status === 200 && envelope.data ? { ...item, ...asContent(envelope.data.content) } : item))
        .catch(() => item)
      : Promise.resolve(item))))
      .then((rows) => { if (live) setFull(rows) })

    return () => { live = false }
  }, [token, secret, items, from, to, drilldown])

  return (
    <ContentGroupDialog
      title={title}
      items={(full ?? items) as Record<string, unknown>[]}
      currency={currency || null}
      ar={ar}
      loading={full === null}
      period={<PeriodText from={from} to={to} />}
      onClose={onClose}
    />
  )
}
