import { useState } from 'react'
import { History, Undo } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { toApiError } from '@/lib/api/client'
import { useLedgerEntry } from './fundingApi'
import { L } from './labels'

/**
 * BUDGET-OPENING-001 / BUDGET-REFUND-001 — «رصيد سابق» (once, may be negative) and «استرداد للعميل» (up to what is left), each
 * with a required reference. Written as ledger entries, so «تراجع» undoes them like any other.
 */
export function LedgerEntryButton({ kind, projectId, ar, max }: { kind: 'opening' | 'refund'; projectId: string; ar: boolean; max?: number }) {
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [error, setError] = useState<string | null>(null)
  const save = useLedgerEntry(kind)
  const tx = (v: { ar: string; en: string }) => (ar ? v.ar : v.en)
  const value = Number(amount)
  const valid = amount.trim() !== '' && Number.isFinite(value) && reference.trim().length >= 2
    && (kind === 'opening' || (value > 0 && (max === undefined || value <= max)))

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} data-testid={`budget-${kind}`}>
        {kind === 'opening' ? <History className="h-4 w-4" aria-hidden /> : <Undo className="h-4 w-4" aria-hidden />} {tx(kind === 'opening' ? L.opening : L.refund)}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={tx(kind === 'opening' ? L.opening : L.refund)} size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>{tx(L.cancel)}</Button>
            <Button disabled={!valid || save.isPending} data-testid={`budget-${kind}-save`} onClick={() => {
              setError(null)
              save.mutate({ projectId, amount: value, reference: reference.trim() }, {
                onSuccess: () => { setOpen(false); setAmount(''); setReference('') },
                onError: (e) => setError(toApiError(e).message),
              })
            }}>{tx(L.save)}</Button>
          </>
        }>
        <div className="flex flex-col gap-3">
          {kind === 'opening' && <p className="text-xs text-text-muted">{tx(L.openingHint)}</p>}
          <label className="flex flex-col gap-1 text-xs font-bold text-text-secondary">
            {tx(L.amount)} ({ar ? 'ر.س' : 'SAR'})
            <Input inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid={`budget-${kind}-amount`} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-bold text-text-secondary">
            {tx(L.referenceRequired)}
            <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} data-testid={`budget-${kind}-reference`} />
          </label>
          {error && <p role="alert" className="text-xs font-semibold text-danger">{error}</p>}
        </div>
      </Modal>
    </>
  )
}
