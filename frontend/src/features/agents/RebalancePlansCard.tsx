import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Scale } from 'lucide-react'
import { getRebalancePlans, type RebalanceLine, type RebalancePlanRow } from './api'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { ProviderMark } from '@/components/ProviderMark'
import { withMark } from '@/lib/money/mark'
import { Num } from '@/components/ui/Num'

const STATUS: Record<RebalancePlanRow['status'], { ar: string; en: string; tone: 'success' | 'warning' | 'info' | 'danger' | 'neutral' }> = {
  planned: { ar: 'جاهزة للبدء', en: 'Ready', tone: 'info' },
  empty: { ar: 'ما فيها تغيير', en: 'Nothing to move', tone: 'neutral' },
  decreasing: { ar: 'يخفّض الآن', en: 'Cutting', tone: 'warning' },
  raising: { ar: 'يرفع الآن', en: 'Raising', tone: 'warning' },
  done: { ar: 'تمت', en: 'Done', tone: 'success' },
  done_partial: { ar: 'تمت جزئيًا', en: 'Partly done', tone: 'warning' },
  aborted: { ar: 'أُوقفت', en: 'Stopped', tone: 'danger' },
}

const num = (v: number | string | null | undefined) => (v == null || v === '' ? null : Number(v))

function Move({ line, up, currency }: { line: RebalanceLine; up: boolean; currency: string | null }) {
  const from = num(line.from)
  const to = num(line.to)
  const fmt = (n: number | null) => (n == null ? '—' : withMark(n.toLocaleString('en'), currency))
  return (
    <li className="flex items-center justify-between gap-2 text-xs" data-testid={`rebalance-${up ? 'raise' : 'cut'}-${line.provider}`}>
      <span className="flex min-w-0 items-center gap-1.5">
        <ProviderMark provider={line.provider} size={16} />
        {up ? <ArrowUp size={12} aria-hidden className="text-success" /> : <ArrowDown size={12} aria-hidden className="text-danger" />}
        <span className="truncate text-text-secondary">{line.campaign_name ?? ''}</span>
      </span>
      <Num className="shrink-0 text-text-primary">{fmt(from)} → {fmt(to)}</Num>
    </li>
  )
}

/**
 * REBALANCE-UI-018 — the project's cross-platform budget moves, drawn. Read only: a plan is made and started from the
 * conversation, and this shows what it cuts, what it raises and where it stands. Nothing here starts or changes a budget.
 */
export function RebalancePlansCard({ projectId, ar }: { projectId: string; ar: boolean }) {
  const q = useQuery({ queryKey: ['agent-rebalance-plans', projectId], queryFn: () => getRebalancePlans(projectId), retry: false })
  const plans = q.data?.plans ?? []
  // No plan yet is an answer, not a card: nothing is drawn for a project that never moved budget.
  if (plans.length === 0) return null

  return (
    <Card className="space-y-3" data-testid="agent-rebalance-plans">
      <p className="flex items-center gap-1 text-sm font-bold text-text-primary"><Scale size={14} aria-hidden />{ar ? 'توزيع الميزانية بين المنصات' : 'Budget moves between platforms'}</p>
      <ul className="space-y-2">
        {plans.map((p) => {
          const s = STATUS[p.status] ?? STATUS.planned
          return (
            <li key={p.id} className="space-y-1.5 rounded-lg border border-border p-2" data-testid={`rebalance-plan-${p.id}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone={s.tone}>{ar ? s.ar : s.en}</Badge>
                <Num className="text-xs text-text-secondary">
                  {p.created_at ? p.created_at.slice(0, 10) : ''}
                  {num(p.freed) != null && ` · ${withMark((num(p.freed) ?? 0).toLocaleString('en'), p.currency)}`}
                </Num>
              </div>
              <ul className="space-y-1">
                {p.cuts.map((l, i) => <Move key={`c${i}`} line={l} up={false} currency={p.currency} />)}
                {p.raises.map((l, i) => <Move key={`r${i}`} line={l} up currency={p.currency} />)}
              </ul>
              {p.note && <p className="text-xs text-text-muted">{p.note}</p>}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
