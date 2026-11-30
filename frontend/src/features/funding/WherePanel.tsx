import { AlertTriangle, Infinity as InfinityIcon, Lock } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { providerLabel } from '@/features/campaigns/labels'
import type { BudgetWhere, WhereCampaign } from './fundingApi'
import { L } from './labels'
import { Money } from './money'

/**
 * BUDGET-WHERE-001 — where the money is going now, drawn rather than written: each campaign is a bar as long as its spend
 * (yesterday + today), with its platform's mark, a lock when the platform will stop it by itself (a lifetime cap or an end
 * date) and a warning sign when nothing will. Uncapped campaigns come first. Every figure is from the server; the panel adds
 * nothing up except the bar lengths.
 */
export function WherePanel({ where, ar, limit = 8, testid = 'budget-where' }: { where: BudgetWhere | undefined; ar: boolean; limit?: number; testid?: string }) {
  if (!where || where.campaigns.length === 0) return null
  const tx = (v: { ar: string; en: string }) => (ar ? v.ar : v.en)
  const shown = where.campaigns.slice(0, limit)
  const max = Math.max(1, ...shown.map((c) => c.yesterday + c.today))

  return (
    <section className="flex min-w-0 flex-col gap-1.5" data-testid={testid}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-extrabold text-text-secondary">{tx(L.where)}</h3>
        <span className="flex items-center gap-1 text-xs font-bold" data-testid={`${testid}-room`} title={tx(L.maxMore)}>
          <span className="text-text-muted">{tx(L.maxMore)}</span>
          {where.unbounded
            ? <span className="inline-flex items-center gap-0.5 text-danger"><InfinityIcon className="h-4 w-4" aria-hidden />{tx(L.noCeilingMax)}</span>
            : <Money n={where.capped_room_sar} currency="SAR" />}
        </span>
      </div>
      <ul className="flex min-w-0 flex-col gap-1">
        {shown.map((c) => <WhereRow key={c.campaign_id} c={c} max={max} ar={ar} />)}
      </ul>
      {where.campaigns.length > limit && (
        <span className="text-[11px] text-text-muted">+{where.campaigns.length - limit}</span>
      )}
    </section>
  )
}

function WhereRow({ c, max, ar }: { c: WhereCampaign; max: number; ar: boolean }) {
  const tx = (v: { ar: string; en: string }) => (ar ? v.ar : v.en)
  const total = c.yesterday + c.today
  const yPct = (c.yesterday / max) * 100
  const tPct = (c.today / max) * 100
  const path = [providerLabel(c.provider, ar ? 'ar' : 'en'), c.account_name, c.name, c.top_ad_set?.name, c.top_ad?.name].filter(Boolean).join(' ← ')

  return (
    <li className={`flex min-w-0 flex-col gap-0.5 rounded-lg border px-2 py-1 ${c.capped ? 'border-border' : 'border-danger/50 bg-danger/5'}`} data-testid={`where-${c.campaign_id}`} data-capped={c.capped ? 'true' : 'false'} title={path}>
      <span className="flex min-w-0 items-center gap-1.5">
        <ProviderMark provider={c.provider} size={16} />
        <span className="min-w-0 flex-1 truncate text-xs font-bold text-text-primary" dir="auto">{c.name || '—'}</span>
        {c.capped ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-text-secondary" title={c.cap ? tx(L.capLeft) : tx(L.hasEnd)}>
            <Lock className="h-3 w-3" aria-hidden />
            {c.cap && c.cap.left_sar !== null ? <Money n={c.cap.left_sar} currency="SAR" /> : null}
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-bold text-danger" data-testid="where-uncapped" title={tx(L.noCap)}>
            <AlertTriangle className="h-3 w-3" aria-hidden />{tx(L.noCap)}
          </span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-1.5" dir={ar ? 'rtl' : 'ltr'}>
        <span className="flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
          <span className="block h-full bg-brand-600/50" style={{ width: `${yPct}%` }} title={tx(L.yesterday)} />
          <span className={`block h-full ${c.capped ? 'bg-brand-600' : 'bg-danger'}`} style={{ width: `${tPct}%` }} title={tx(L.today)} />
        </span>
        <span className="shrink-0 text-[11px] font-extrabold"><Money n={total} currency="SAR" /></span>
      </span>
      {(c.top_ad_set || c.top_ad) && (
        <span className="truncate text-[11px] text-text-muted" dir="auto">
          {[c.account_name, c.top_ad_set?.name, c.top_ad?.name].filter(Boolean).join(' ← ')}
        </span>
      )}
    </li>
  )
}
