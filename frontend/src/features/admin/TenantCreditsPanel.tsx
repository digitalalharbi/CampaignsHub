import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { adjustWorkspaceCredits, fetchWorkspaceCredits } from './api'
import { Num } from '@/components/ui/Num'
import { toApiError } from '@/lib/api/client'
import { ReasonedSave } from './ReasonedSave'
import { fmtDateTime } from '@/lib/datetime'

const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`)

/**
 * PRICING-USAGE-CREDITS-001 — one workspace's usage balance in its tenant drawer: this month's metered usage, the ledger, and a
 * hand adjustment (add, or take back without going below zero). Each adjustment carries a reason, is audited, and is sent with a
 * key minted once per form so a double click adds once. Nothing here collects money.
 */
const CREDIT_REASONS = [
  { ar: 'رصيد تعويضي', en: 'Goodwill credit' },
  { ar: 'شحن مدفوع', en: 'Paid top-up' },
  { ar: 'تصحيح خصم', en: 'Correcting a charge' },
]

export function TenantCreditsPanel({ tenantId, ar }: { tenantId: string; ar: boolean }) {
  const qc = useQueryClient()
  const key = ['admin', 'tenant-credits', tenantId]
  const credits = useQuery({ queryKey: key, queryFn: () => fetchWorkspaceCredits(tenantId) })
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [idem, setIdem] = useState(newKey)
  /*
   * ADMIN-SAVE-RACE-001 — one key per adjustment as typed: a double click on the same form replays, and any change is a new
   * adjustment with a new key. The key used to change only when the last answer came back, so a second adjustment typed
   * before that answer went out under the first one's key and the server replayed the first (WebKit on CI: +12 stayed).
   * The answer clears only what it sent, so it never wipes an amount or reason typed after the press.
   */
  useEffect(() => { setIdem(newKey()) }, [amount, reason])
  const adjust = useMutation({
    mutationFn: (sent: { amount: string; reason: string; idem: string }) => adjustWorkspaceCredits(tenantId, Number(sent.amount), sent.reason, sent.idem),
    onSuccess: (_d, sent) => {
      setAmount((a) => (a === sent.amount ? '' : a))
      setReason((r) => (r.trim() === sent.reason ? '' : r))
      void qc.invalidateQueries({ queryKey: key })
    },
  })
  const amountOk = amount !== '' && amount !== '-' && Number(amount) !== 0 && !Number.isNaN(Number(amount))

  return (
    <section data-testid="tenant-credits" className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{ar ? 'رصيد الاستخدام' : 'Usage balance'}</h3>
      {credits.data && (
        <>
          <p className="mt-2 text-sm text-text-primary">
            <span data-testid="tenant-credits-balance" className="font-semibold"><Num>{credits.data.balance}</Num> {credits.data.currency}</span>
          </p>
          {credits.data.seats && (
            <p data-testid="tenant-credits-seats" className="mt-1 text-xs text-text-secondary">
              {ar ? 'مقاعد الحسابات الإعلانية:' : 'Ad-account seats:'} <Num>{credits.data.seats.active}</Num>
              {credits.data.seats.cap !== null && <> / <Num>{credits.data.seats.cap}</Num></>}
              {credits.data.seats.replacements_allowed !== null && (
                <span className="ms-2 text-xs text-text-muted">
                  {ar ? 'استبدالات 30 يومًا' : 'replacements (30d)'} <Num>{credits.data.seats.replacements_used}</Num>/<Num>{credits.data.seats.replacements_allowed}</Num>
                </span>
              )}
            </p>
          )}
          <ul className="mt-2 grid gap-1 text-xs">
            {credits.data.meters.map((m) => (
              <li key={m.code} data-testid={`tenant-credits-meter-${m.code}`} className="flex flex-wrap gap-2 rounded-lg bg-surface-secondary px-3 py-1.5">
                <span className="text-text-primary">{ar ? m.name_ar : m.name}</span>
                <span className="ms-auto text-text-secondary">
                  <Num>{m.used.toLocaleString('en-US')}</Num>{m.included !== null && <> / <Num>{m.included.toLocaleString('en-US')}</Num></>}
                  {m.funded_by === 'customer' && <span className="ms-2 text-xs text-text-muted">{ar ? 'على مفتاح العميل' : "on the customer's key"}</span>}
                </span>
              </li>
            ))}
          </ul>
          {credits.data.transactions.length > 0 && (
            <ul className="mt-2 grid gap-1 text-xs text-text-secondary">
              {credits.data.transactions.slice(0, 8).map((t) => (
                <li key={t.id} data-testid={`tenant-credits-tx-${t.id}`} className="flex flex-wrap gap-2">
                  <span className="text-text-primary"><Num>{t.amount}</Num></span>
                  <span>→ <Num>{t.balance_after}</Num></span>
                  <span className="min-w-0 flex-1 truncate">{t.reason}</span>
                  <span className="text-text-muted">{t.at ? fmtDateTime(t.at) : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="mt-2 flex flex-col gap-2">
        <input data-testid="tenant-credits-amount" inputMode="decimal" dir="ltr" value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d.-]/g, ''))}
          aria-label={ar ? 'المبلغ (سالب للاسترجاع)' : 'Amount (negative to take back)'} placeholder={ar ? 'مثال 50 أو -10' : 'e.g. 50 or -10'}
          className="h-9 w-32 rounded-lg border border-border bg-surface px-2 text-sm" />
        <ReasonedSave ar={ar} reason={reason} onReason={setReason} pending={adjust.isPending} variant="secondary"
          error={adjust.isError ? toApiError(adjust.error).message : null} onSave={() => adjust.mutate({ amount, reason: reason.trim(), idem })} ready={CREDIT_REASONS}
          label={ar ? 'تعديل الرصيد' : 'Adjust balance'} reasonTestid="tenant-credits-reason-pick" reasonInputTestid="tenant-credits-reason"
          saveTestid="tenant-credits-submit"
          blockers={[{ when: !amountOk, message: ar ? 'اكتب مبلغًا غير الصفر (سالب للاسترجاع).' : 'Type an amount other than zero (negative to take back).' }]} />
      </div>
    </section>
  )
}
