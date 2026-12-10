import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import { getMandate, grantMandate, revokeMandate, type MandateGrant, type MandateState } from './api'
import { days as countDays } from '@/lib/counted'
import { PLATFORM_ORDER } from '@/lib/platforms'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { ProviderMark } from '@/components/ProviderMark'
import { toApiError } from '@/lib/api/client'
import { useAuth } from '@/stores/auth'

/** Every choice is a chip — no list to pick from. The words are the closed `ProposalAction` vocabulary, shortened. */
const ACTION_WORDS: Record<string, { ar: string; en: string; perm: string }> = {
  pause: { ar: 'إيقاف', en: 'Pause', perm: 'campaigns.pause' },
  resume: { ar: 'استئناف', en: 'Resume', perm: 'campaigns.pause' },
  set_daily_budget: { ar: 'ميزانية يومية', en: 'Daily budget', perm: 'campaigns.budget.change' },
  set_lifetime_budget: { ar: 'ميزانية إجمالية', en: 'Lifetime budget', perm: 'campaigns.budget.change' },
  rename: { ar: 'إعادة تسمية', en: 'Rename', perm: 'campaigns.update' },
  set_bid_strategy: { ar: 'المزايدة', en: 'Bidding', perm: 'campaigns.update' },
  set_schedule: { ar: 'الجدولة', en: 'Schedule', perm: 'campaigns.update' },
  set_targeting: { ar: 'الاستهداف', en: 'Targeting', perm: 'campaigns.update' },
  set_placements: { ar: 'المواضع', en: 'Placements', perm: 'campaigns.update' },
  set_creative: { ar: 'المحتوى', en: 'Creative', perm: 'campaigns.update' },
  create_ad_set: { ar: 'مجموعة جديدة', en: 'New ad set', perm: 'campaigns.update' },
  create_ad: { ar: 'إعلان جديد', en: 'New ad', perm: 'campaigns.create' },
}

const DAYS = [7, 30, 90]
const OPS = [10, 50, 200]
const RAISES = [10, 20, 30]
const EVERY = [1, 3, 7]
const PLATFORMS: readonly string[] = PLATFORM_ORDER

const STATE_WORDS: Record<string, { ar: string; en: string; tone: 'success' | 'warning' | 'neutral' }> = {
  enabled: { ar: 'يُنفَّذ', en: 'Runs', tone: 'success' },
  not_enabled: { ar: 'غير مفعّل', en: 'Off', tone: 'warning' },
  no_write_adapter: { ar: 'بلا ربط كتابة', en: 'No write link', tone: 'neutral' },
}

function Chip({ on, onClick, children, testId, disabled }: { on: boolean; onClick: () => void; children: React.ReactNode; testId?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-secondary hover:border-brand-600'} disabled:opacity-40`}
    >
      {children}
    </button>
  )
}

const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

/**
 * MANDATE-UI-016 — the owner's standing authorisation, drawn.
 *
 * What it is: inside it, a pending change the owner already approved in advance runs without a click each time; every limit
 * and rule still applies. Grant, read and revoke use MANDATE-009's routes — this card adds no server rule. A platform that
 * does not execute today shows so beside its mark: a mandate never makes a platform executable.
 */
export function MandateCard({ projectId, ar }: { projectId: string; ar: boolean }) {
  const qc = useQueryClient()
  const has = useAuth((s) => s.hasPermission)
  const canManage = has('ai.manage')
  const state = useQuery({ queryKey: ['agent-mandate', projectId], queryFn: () => getMandate(projectId), retry: false })
  const [draft, setDraft] = useState<MandateGrant>({ actions: [], providers: [], days: 30, max_ops_per_day: 50, max_increase_percent: 20, continuous: false, continuous_every_days: 3 })
  const done = (data: MandateState) => qc.setQueryData(['agent-mandate', projectId], data)
  const grant = useMutation({ mutationFn: () => grantMandate(projectId, draft), onSuccess: done })
  const revoke = useMutation({ mutationFn: () => revokeMandate(projectId), onSuccess: done })

  if (!state.data) return null
  const { active, execution } = state.data
  const days = Math.min(draft.days, state.data.max_days)
  // The server refuses an action the person could not approve by hand, so only those are offered.
  const offered = state.data.actions.filter((a) => ACTION_WORDS[a] && has(ACTION_WORDS[a].perm))
  const continuousNeedsBudget = draft.continuous && !draft.actions.includes('set_daily_budget')
  const ready = draft.actions.length > 0 && !continuousNeedsBudget
  const words = (a: string) => (ACTION_WORDS[a] ? (ar ? ACTION_WORDS[a].ar : ACTION_WORDS[a].en) : a)

  return (
    <Card className="space-y-3" data-testid="agent-mandate">
      <p className="flex items-center gap-1 text-sm font-bold text-text-primary"><ShieldCheck size={14} aria-hidden />{ar ? 'التفويض الدائم' : 'Standing mandate'}</p>

      <ul className="flex flex-wrap gap-2" data-testid="mandate-platforms">
        {PLATFORMS.filter((p) => execution[p]).map((p) => {
          const s = STATE_WORDS[execution[p].state] ?? STATE_WORDS.no_write_adapter
          return (
            <li key={p} className="flex items-center gap-1 rounded-full border border-border px-2 py-0.5" data-testid={`mandate-platform-${p}`}>
              <ProviderMark provider={p} size={16} />
              <Badge tone={s.tone}>{ar ? s.ar : s.en}</Badge>
            </li>
          )
        })}
      </ul>

      {active && (
        <div className="space-y-2 rounded-lg border border-brand-600 p-2" data-testid="mandate-active">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone="success">{ar ? 'مفعّل' : 'Active'}</Badge>
            <span className="text-xs text-text-secondary" data-testid="mandate-usage">
              {ar ? `اليوم ${active.used_today} من ${active.max_ops_per_day}` : `Today ${active.used_today} of ${active.max_ops_per_day}`}
              {active.max_increase_percent != null && ` · +${active.max_increase_percent}%`}
              {active.expires_at && ` · ${ar ? 'حتى' : 'until'} ${active.expires_at.slice(0, 10)}`}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {active.actions.map((a) => <Badge key={a} tone="info">{words(a)}</Badge>)}
            {active.continuous && <Badge tone="info">{ar ? `موازنة ذاتية كل ${countDays(active.continuous_every_days, 'ar')}` : `Self-balancing every ${countDays(active.continuous_every_days, 'en')}`}</Badge>}
          </div>
          {canManage && (
            <button type="button" disabled={revoke.isPending} onClick={() => revoke.mutate()} data-testid="mandate-revoke" className="text-xs font-semibold text-danger hover:underline">
              {ar ? 'سحب التفويض الآن' : 'Revoke now'}
            </button>
          )}
        </div>
      )}

      {canManage && (
        <div className="space-y-2" data-testid="mandate-form">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={ar ? 'الإجراءات' : 'Actions'}>
            {offered.map((a) => (
              <Chip key={a} on={draft.actions.includes(a)} onClick={() => setDraft((d) => ({ ...d, actions: toggle(d.actions, a) }))} testId={`mandate-action-${a}`}>{words(a)}</Chip>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={ar ? 'المنصات' : 'Platforms'}>
            {PLATFORMS.filter((p) => execution[p]).map((p) => (
              <Chip key={p} on={draft.providers.includes(p)} onClick={() => setDraft((d) => ({ ...d, providers: toggle(d.providers, p) }))} testId={`mandate-provider-${p}`}><ProviderMark provider={p} size={14} bare /></Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ar ? 'المدة' : 'Duration'}>
            {DAYS.filter((d) => d <= state.data.max_days).map((d) => (
              <Chip key={d} on={days === d} onClick={() => setDraft((x) => ({ ...x, days: d }))} testId={`mandate-days-${d}`}>{countDays(d, ar ? 'ar' : 'en')}</Chip>
            ))}
            {OPS.map((n) => (
              <Chip key={n} on={draft.max_ops_per_day === n} onClick={() => setDraft((x) => ({ ...x, max_ops_per_day: n }))} testId={`mandate-ops-${n}`}>{ar ? `${n} يوميًا` : `${n}/day`}</Chip>
            ))}
            {RAISES.map((n) => (
              <Chip key={n} on={draft.max_increase_percent === n} onClick={() => setDraft((x) => ({ ...x, max_increase_percent: n }))} testId={`mandate-raise-${n}`}>{`+${n}%`}</Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ar ? 'الموازنة الذاتية' : 'Self-balancing'}>
            <Chip on={draft.continuous} onClick={() => setDraft((x) => ({ ...x, continuous: !x.continuous }))} testId="mandate-continuous">{ar ? 'موازنة ذاتية' : 'Self-balancing'}</Chip>
            {draft.continuous && EVERY.map((n) => (
              <Chip key={n} on={draft.continuous_every_days === n} onClick={() => setDraft((x) => ({ ...x, continuous_every_days: n }))} testId={`mandate-every-${n}`}>{ar ? `كل ${n}` : `every ${n}d`}</Chip>
            ))}
          </div>
          <button
            type="button"
            disabled={!ready || grant.isPending}
            onClick={() => grant.mutate()}
            data-testid="mandate-grant"
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
          >
            {active ? (ar ? 'استبدال التفويض' : 'Replace mandate') : (ar ? 'منح التفويض' : 'Grant mandate')}
          </button>
        </div>
      )}
      {(grant.isError || revoke.isError) && <p role="alert" className="text-xs text-danger">{toApiError(grant.error ?? revoke.error).message}</p>}
    </Card>
  )
}
