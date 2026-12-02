import { useState, type ReactNode } from 'react'
import { ChevronDown, Layers } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { numberFormatter } from '@/lib/numerals'
import { withMark } from '@/lib/money/mark'
import { ContentScoreCard } from './ContentScoreCard'
import { flat, readGroup, type GroupReading } from './contentGroups'
import { reportedFigure } from './contentScore'

/**
 * CONTENT-GROUP-AGGREGATE-001 — one content across platforms, drawn: the totals, the same scorecard (figures and creative
 * sides) graded on the totals, each platform's share of the money against its share of the return, and the ads it is
 * made of. The report and the content library open the same dialog.
 */
type Bag = Record<string, unknown>

const int = numberFormatter('en-US', { maximumFractionDigits: 0 })
const dec = numberFormatter('en-US', { maximumFractionDigits: 2 })

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-xl bg-surface-secondary px-2 py-2">
      <span className="truncate text-xs font-semibold text-text-muted">{label}</span>
      {/* A figure is never cut: three across on a phone, six on a wide dialog, each wide enough for «123,456 USD». */}
      <span className="tnum whitespace-nowrap text-sm font-bold text-text-primary"><Num>{value}</Num></span>
    </div>
  )
}

const RING_TONE = (s: number | null) => (s === null ? 'text-border' : s >= 75 ? 'text-success' : s >= 50 ? 'text-warning' : 'text-danger')

function MiniRing({ score }: { score: number | null }) {
  const c = 2 * Math.PI * 11

  return (
    <svg width="30" height="30" viewBox="0 0 30 30" aria-label={score === null ? '—' : `${score}/100`} className="shrink-0">
      <circle cx="15" cy="15" r="11" fill="none" stroke="currentColor" className="text-border" strokeWidth="3" />
      {score !== null && <circle cx="15" cy="15" r="11" fill="none" stroke="currentColor" className={RING_TONE(score)} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 15 15)" />}
      <text x="15" y="19" textAnchor="middle" fontSize="10" fontWeight="700" fill="currentColor" className="tnum text-text-primary">{score ?? '—'}</text>
    </svg>
  )
}

export function ContentGroupDialog({
  title,
  items,
  currency,
  ar,
  loading = false,
  period,
  onClose,
}: {
  title: string
  items: Bag[]
  currency: string | null
  ar: boolean
  /** The members' full figures are still being read: the dialog keeps its shape and waits. */
  loading?: boolean
  period?: ReactNode
  onClose: () => void
}) {
  const [membersOpen, setMembersOpen] = useState(false)
  const g: GroupReading = readGroup(items)
  const amount = (v: number | null) => (v === null ? null : withMark(int.format(v), currency))
  const t = g.totals
  const tiles = [
    { label: ar ? 'الإنفاق' : 'Spend', value: amount(t.spend) },
    { label: ar ? 'الإيرادات' : 'Revenue', value: amount(t.revenue) },
    { label: ar ? 'الطلبات' : 'Orders', value: t.orders === null ? null : int.format(t.orders) },
    { label: ar ? 'معدل العائد' : 'ROAS', value: t.roas === null ? null : `${dec.format(t.roas)}×` },
    { label: ar ? 'تكلفة الطلب' : 'Cost per order', value: t.cpa === null ? null : withMark(dec.format(t.cpa), currency) },
    { label: ar ? 'الظهور' : 'Impressions', value: t.impressions === null ? null : int.format(t.impressions) },
  ].filter((x): x is { label: string; value: string } => x.value !== null)
  const totalSpend = t.spend ?? 0
  const totalRevenue = t.revenue ?? 0

  return (
    <Modal open onClose={onClose} size="lg" title={title}>
      <div data-testid="content-group" data-score={g.score.score ?? ''} className="flex flex-col gap-3" aria-busy={loading}>
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1 rounded-lg bg-surface-secondary px-2 py-1 font-semibold"><Layers size={13} aria-hidden /><Num>{ar ? `${items.length} إعلانات` : `${items.length} ads`}</Num></span>
          {g.platforms.map((p) => <ProviderMark key={p.provider} provider={p.provider} size={20} />)}
          {period && <span className="ms-auto tnum">{period}</span>}
        </div>

        {/* The list's own figures (spend, orders, return) are drawn at once; only the grade waits for each ad's full read. */}
        <div className="grid grid-cols-3 gap-2 md:grid-cols-6" data-testid="content-group-totals">
          {tiles.map((x) => <Tile key={x.label} label={x.label} value={x.value} />)}
        </div>

        {loading ? (
          <div className="grid gap-3" data-testid="content-group-loading">
            <div className="h-24 animate-pulse rounded-xl bg-surface-secondary" />
            <div className="h-16 animate-pulse rounded-xl bg-surface-secondary" />
          </div>
        ) : (
          <>
            <ContentScoreCard ad={{}} ar={ar} score={g.score} />
            {g.platforms.length > 1 && (
              <ul className="grid gap-1.5" data-testid="content-group-platforms">
                {g.platforms.map((p) => {
                  const spendShare = totalSpend > 0 && p.spend !== null ? p.spend / totalSpend : 0
                  const revenueShare = totalRevenue > 0 && p.revenue !== null ? p.revenue / totalRevenue : 0
                  const roas = p.spend && p.revenue !== null && p.spend > 0 ? p.revenue / p.spend : null

                  return (
                    <li key={p.provider} data-testid={`content-group-platform-${p.provider}`} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2">
                      <ProviderMark provider={p.provider} size={22} />
                      <div className="grid min-w-0 flex-1 gap-1">
                        <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary" title={ar ? 'حصة الإنفاق' : 'Share of spend'}>
                          <div className="h-full rounded-full bg-text-muted" style={{ width: `${Math.round(spendShare * 100)}%` }} />
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary" title={ar ? 'حصة الإيرادات' : 'Share of revenue'}>
                          <div className="h-full rounded-full bg-success" style={{ width: `${Math.round(revenueShare * 100)}%` }} />
                        </div>
                      </div>
                      <span className="tnum w-14 text-end text-xs font-bold text-text-primary"><Num>{roas === null ? '—' : `${dec.format(roas)}×`}</Num></span>
                      <span className="tnum w-12 text-end text-xs text-text-secondary"><Num>{p.orders === null ? '—' : int.format(p.orders)}</Num></span>
                      <MiniRing score={p.score} />
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}

        <div className="rounded-xl border border-border">
          <button type="button" onClick={() => setMembersOpen((o) => !o)} aria-expanded={membersOpen} data-testid="content-group-members-toggle" className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold text-text-primary">
            <Num>{ar ? `الإعلانات (${items.length})` : `Ads (${items.length})`}</Num>
            <ChevronDown size={14} aria-hidden className={`ms-auto transition-transform ${membersOpen ? 'rotate-180' : ''}`} />
          </button>
          {membersOpen && (
            <ul className="grid gap-1 border-t border-border p-2" data-testid="content-group-members">
              {items.map((raw, i) => {
                const b = flat(raw)
                const spend = reportedFigure(b, 'spend')
                const revenue = reportedFigure(b, 'revenue')
                const roas = spend !== null && spend > 0 && revenue !== null ? revenue / spend : null

                return (
                  <li key={`${String(b.content_key ?? b.id ?? i)}`} className="flex items-center gap-2 text-xs">
                    {typeof b.provider === 'string' && <ProviderMark provider={b.provider} size={16} />}
                    <span dir="auto" className="min-w-0 flex-1 truncate text-text-primary" title={String(b.name ?? '')}>{String(b.name ?? '—')}</span>
                    <span className="tnum text-text-secondary"><Num>{amount(spend) ?? '—'}</Num></span>
                    <span className="tnum w-12 text-end font-bold text-text-primary"><Num>{roas === null ? '—' : `${dec.format(roas)}×`}</Num></span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}
