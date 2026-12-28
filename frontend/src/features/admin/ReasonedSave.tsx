import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { ReasonPicker } from './ReasonPicker'

/**
 * ADMIN-SAVE-NEVER-SILENT-001 — one way to save a console change, used by every panel that records a reason.
 *
 * Owner 2026-12-28: «لا يعمل الحفظ» on the workspace limits, then «تحقق 100% من ان جميع الاعدادات تعمل». Read the same morning:
 * fifteen console panels kept their button grey until a reason of three or five letters was typed into a bare box, and said
 * nothing. Here the button is always pressable (except while sending); a press with nothing changed, no reason, or another
 * condition unmet says which, in words, and sends nothing. The reason itself stays required — it is what the audit trail is for.
 */
export interface SaveBlocker {
  /** True while the condition stops the save. */
  when: boolean
  message: string
}

export function ReasonedSave({
  ar, reason, onReason, onSave, pending, error, reasonTestid, reasonInputTestid, saveTestid,
  changed = true, blockers = [], label, ready, min = 5, variant, showReason, children,
}: {
  ar: boolean
  reason: string
  onReason: (next: string) => void
  onSave: () => void
  pending: boolean
  error?: string | null
  reasonTestid: string
  /** A page whose earlier tests name the reason box keeps that name. */
  reasonInputTestid?: string
  saveTestid: string
  /** False while nothing differs from what is saved: a press says so instead of writing an empty change to the trail. */
  changed?: boolean
  blockers?: SaveBlocker[]
  label?: ReactNode
  ready?: Array<{ ar: string; en: string }>
  min?: number
  variant?: 'primary' | 'secondary' | 'danger'
  /** A compact row shows the reason step only once something changed or save was pressed. Default: always. */
  showReason?: 'always' | 'when-changed'
  children?: ReactNode
}) {
  const [tried, setTried] = useState(false)
  const was = useRef(pending)
  // A finished save starts the next one clean: the reason is cleared by the page, and no «missing» is left on screen.
  useEffect(() => {
    if (was.current && !pending && !error) setTried(false)
    was.current = pending
  }, [pending, error])

  const reasonOk = reason.trim().length >= min
  // Every unmet condition at once, so one press tells the whole of what is left rather than one item per press.
  const open = blockers.some((b) => b.when) ? { message: blockers.filter((b) => b.when).map((b) => b.message).join(' ') } : undefined
  const press = () => {
    setTried(true)
    if (!changed || !reasonOk || open) return
    onSave()
  }
  const reasonShown = (showReason ?? 'always') === 'always' || changed || tried

  return (
    <div className="flex w-full flex-col gap-2">
      {reasonShown && (
        <ReasonPicker value={reason} onChange={onReason} ar={ar} missing={tried && changed && !reasonOk} testid={reasonTestid}
          inputTestid={reasonInputTestid} ready={ready} min={min} />
      )}
      {tried && !changed && (
        <p data-testid={`${saveTestid}-nochange`} className="text-xs font-semibold text-warning">{ar ? 'لا تغيير لحفظه بعد.' : 'Nothing has changed yet.'}</p>
      )}
      {tried && changed && reasonOk && open && (
        <p data-testid={`${saveTestid}-blocked`} role="status" className="text-xs font-semibold text-warning">{open.message}</p>
      )}
      {error && <p data-testid={`${saveTestid}-error`} role="alert" className="text-xs font-semibold text-danger">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {children}
        <Button data-testid={saveTestid} size="sm" variant={variant} disabled={pending} loading={pending} onClick={press}>{label ?? (ar ? 'حفظ' : 'Save')}</Button>
      </div>
    </div>
  )
}

/**
 * The same rule for a panel whose one reason serves several buttons (approve, decline, cancel, grant…): every button stays
 * pressable, and a press without the reason — or with another condition unmet — names what is missing and sends nothing.
 */
export function useReasonGate(reason: string, min = 5) {
  const [tried, setTried] = useState(false)
  const [blocked, setBlocked] = useState<string | null>(null)
  const short = reason.trim().length < min

  return {
    /** True once a button was pressed without a long enough reason; give it to the ReasonPicker as `missing`. */
    missing: tried && short,
    /** What else stopped the last press, in words. */
    blocked: tried && !short ? blocked : null,
    run(action: () => void, blockers: SaveBlocker[] = []) {
      setTried(true)
      if (short) { setBlocked(null); return }
      const open = blockers.filter((b) => b.when)
      if (open.length > 0) { setBlocked(open.map((b) => b.message).join(' ')); return }
      setBlocked(null)
      setTried(false)
      action()
    },
  }
}
