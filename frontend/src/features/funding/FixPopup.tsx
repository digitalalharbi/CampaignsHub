import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { CheckCircle2, ExternalLink, Plus } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { ProviderMark } from '@/components/ProviderMark'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { useBudgetAttention, type AttentionItem } from './fundingApi'
import { L } from './labels'
import { Money } from './money'
import { WherePanel } from './WherePanel'

/** Where each platform's ads manager opens; the campaign itself is found there by its name shown in the window. */
const ADS_MANAGER: Record<string, string> = {
  meta: 'https://adsmanager.facebook.com/adsmanager/manage/campaigns',
  snapchat: 'https://ads.snapchat.com/',
  tiktok: 'https://ads.tiktok.com/i18n/perf/campaign',
  google_ads: 'https://ads.google.com/aw/campaigns',
  google: 'https://ads.google.com/aw/campaigns',
  x: 'https://ads.x.com/',
  linkedin: 'https://www.linkedin.com/campaignmanager/',
  openai_ads: 'https://ads.openai.com/',
}

const SNOOZE_MS = 4 * 60 * 60_000
const KEY = 'ch.budget-fix.snooze'

/** A finding's fingerprint: a new budget, or the overspend growing by a 500 SAR step, opens the window again. */
const sig = (i: AttentionItem) => `${i.project_id}:${i.over_running ? 'o' : 'm'}:${Math.floor(Math.abs(Math.min(0, i.remaining)) / 500)}`

function snoozed(): Record<string, number> {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, number> } catch { return {} }
}
function snooze(sigs: string[]) {
  try {
    const now = Date.now()
    const map = snoozed()
    for (const s of sigs) map[s] = now
    sessionStorage.setItem(KEY, JSON.stringify(map))
  } catch { /* storage unavailable: the window simply opens again later */ }
}

/**
 * BUDGET-FIX-POPUP-001 — Owner 2026-12-01: «بوب أب داخل النظام لتوجه إلى الخلل». Opens by itself on any staff page when a budget
 * is past its tolerance while its campaigns still spend (or used up inside it while spending): where the money goes, why the
 * figure is negative (exchange rate or real overspend), and the fix — read and pointed to, never done for the person. «تم»
 * closes it for this session for 4 hours; it opens again sooner when the overspend grows. When the finding is gone it says so
 * once and closes.
 */
export function FixPopup() {
  const canRead = useAuth((s) => s.hasPermission('funding.view') || s.hasPermission('funding.manage'))
  const ar = useUi((s) => s.locale) === 'ar'
  const tx = (v: { ar: string; en: string }) => (ar ? v.ar : v.en)
  const { data } = useBudgetAttention(canRead)
  const navigate = useNavigate()
  const location = useLocation()
  const forced = new URLSearchParams(location.search).get('fix') === '1'
  const items = useMemo(() => data?.items ?? [], [data])
  const [open, setOpen] = useState(false)
  const [solved, setSolved] = useState(false)
  const [had, setHad] = useState(false)

  useEffect(() => {
    if (items.length === 0) {
      if (had && open) { setSolved(true); const t = setTimeout(() => { setOpen(false); setSolved(false) }, 2500); return () => clearTimeout(t) }
      return
    }
    setHad(true)
    setSolved(false)
    const map = snoozed()
    const fresh = items.some((i) => (map[sig(i)] ?? 0) < Date.now() - SNOOZE_MS)
    if (fresh || forced) setOpen(true)
  }, [items, forced]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!canRead || (!open && !solved)) return null
  const close = () => { snooze(items.map(sig)); setOpen(false) }
  const base = location.pathname.startsWith('/agency') ? '/agency' : '/app'

  return (
    <Modal open onClose={close} title={solved ? tx(L.solved) : tx(L.fixTitle)} size="lg"
      footer={<Button onClick={close} data-testid="fix-popup-done">{tx(L.later)}</Button>}>
      {solved ? (
        <div className="flex items-center gap-2 text-success" data-testid="fix-popup-solved"><CheckCircle2 className="h-6 w-6" aria-hidden /><b>{tx(L.solved)}</b></div>
      ) : (
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto" data-testid="fix-popup">
          {items.map((i) => (
            <FixItem key={i.project_id} i={i} ar={ar} canManage={data?.canManage === true}
              onAdd={() => { close(); navigate(`${base}/budgets?project=${i.project_id}`) }} />
          ))}
        </div>
      )}
    </Modal>
  )
}

function FixItem({ i, ar, canManage, onAdd }: { i: AttentionItem; ar: boolean; canManage: boolean; onAdd: () => void }) {
  const tx = (v: { ar: string; en: string }) => (ar ? v.ar : v.en)
  const over = Math.abs(Math.min(0, i.remaining))
  const fx = Math.max(0, Math.min(over, i.fx_part))
  const real = Math.max(0, over - fx)
  const uncapped = i.where.campaigns.filter((c) => !c.capped)
  const capped = i.where.campaigns.filter((c) => c.capped && c.cap?.left_sar !== null && c.cap?.left_sar !== undefined)
  const platforms = [...new Set(i.where.campaigns.map((c) => c.provider))]
  const step = (n: number, label: { ar: string; en: string }) => (
    <span className="flex items-center gap-1.5 text-xs font-extrabold text-text-secondary"><span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-[11px] text-white">{n}</span>{tx(label)}</span>
  )

  return (
    <article className={`flex flex-col gap-3 rounded-xl border p-3 ${i.over_running ? 'border-danger bg-danger/5' : 'border-warning bg-warning/5'}`} data-testid={`fix-item-${i.project_id}`}>
      <header className="flex flex-wrap items-end justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <b className="truncate text-sm text-text-primary">{i.client_name}</b>
          <span className="truncate text-xs text-text-muted">{i.project_name}</span>
        </span>
        <span className={`text-3xl font-extrabold leading-none ${i.over_running ? 'text-danger' : 'text-warning'}`} data-testid="fix-remaining"><Money n={i.remaining} currency="SAR" /></span>
      </header>

      {step(1, L.fixStep1)}
      <WherePanel where={i.where} ar={ar} limit={5} testid={`fix-where-${i.project_id}`} />

      {over > 0 && (
        <>
          {step(2, L.fixStep2)}
          <div className="flex flex-col gap-1" data-testid="fix-why">
            <span className="flex h-3 w-full overflow-hidden rounded-full bg-surface-secondary" dir={ar ? 'rtl' : 'ltr'}>
              {fx > 0 && <span className="block h-full bg-info" style={{ width: `${(fx / over) * 100}%` }} title={tx(L.fxPart)} />}
              {real > 0 && <span className="block h-full bg-danger" style={{ width: `${(real / over) * 100}%` }} title={tx(L.realOver)} />}
            </span>
            <span className="flex flex-wrap gap-3 text-[11px] font-semibold">
              {fx > 0 && <span className="text-info">{tx(L.fxPart)} <Money n={fx} currency="SAR" /></span>}
              <span className="text-danger">{tx(L.realOver)} <Money n={real} currency="SAR" /></span>
              <span className="text-text-muted">{tx(L.tolerance)} <Money n={i.tolerance} currency="SAR" /></span>
            </span>
          </div>
        </>
      )}

      {step(over > 0 ? 3 : 2, L.fixStep3)}
      <ul className="flex flex-col gap-1.5 text-xs font-semibold text-text-primary">
        {uncapped.length > 0 && <li className="flex items-center gap-1.5" data-testid="fix-cap">⚠ {tx(L.fixCap)}: {uncapped.slice(0, 3).map((c) => c.name).join('، ')}</li>}
        {capped.length > 0 && i.remaining <= 0 && <li className="flex items-center gap-1.5" data-testid="fix-lower">🔒 {tx(L.fixLower)}</li>}
        {canManage && <li><Button size="sm" variant="ghost" onClick={onAdd} data-testid="fix-add"><Plus className="h-4 w-4" aria-hidden /> {tx(L.fixAdd)}</Button></li>}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        {platforms.map((p) => ADS_MANAGER[p] && (
          <a key={p} href={ADS_MANAGER[p]} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-bold hover:bg-surface-hover" data-testid={`fix-open-${p}`}>
            <ProviderMark provider={p} size={14} /> {tx(L.openInPlatform)} <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        ))}
      </div>
    </article>
  )
}
