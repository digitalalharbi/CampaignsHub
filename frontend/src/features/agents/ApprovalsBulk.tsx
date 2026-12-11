import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { decideProposal, type Proposal } from './api'

/**
 * APPROVALS-BULK-001 (Owner 2026-12-11) — decide a pile of waiting requests in a few presses, not one card at a time.
 *
 * With twenty-seven waiting, the page asked for twenty-seven decisions. Choose the ones you mean (every one, or every pause, or
 * every budget change), then approve or reject them as a step with a plain confirmation. Nothing about the gate changes: each
 * request still goes through the same single decision the card's own button makes — the server re-checks every rule at that
 * moment — one after another, so one refusal never stops the rest and each carries its own outcome. A bulk press can never do
 * what the card's press could not.
 */
export const ACTION_WORDS: Record<string, { ar: string; en: string }> = {
  pause: { ar: 'إيقاف', en: 'Pause' },
  resume: { ar: 'تشغيل', en: 'Resume' },
  set_daily_budget: { ar: 'تعديل الميزانية', en: 'Budget change' },
  set_lifetime_budget: { ar: 'سقف الصرف', en: 'Spend cap' },
  rename: { ar: 'إعادة تسمية', en: 'Rename' },
}
const word = (a: string, ar: boolean) => (ACTION_WORDS[a] ? (ar ? ACTION_WORDS[a].ar : ACTION_WORDS[a].en) : a)

/** How many of each kind of change — «إيقاف 9، تعديل الميزانية 3». */
export function summarise(rows: readonly Proposal[], ar: boolean): string {
  const by = new Map<string, number>()
  for (const r of rows) by.set(r.action, (by.get(r.action) ?? 0) + 1)

  return [...by.entries()].map(([a, n]) => `${word(a, ar)} ${n}`).join(ar ? '، ' : ', ')
}

export interface BulkOutcome { done: number; refused: number; failed: Array<{ id: string; message: string }> }

/** Sequential, through the single decision. Exported for the test. */
export async function decideInOrder(
  projectId: string,
  ids: readonly string[],
  decision: 'approve' | 'reject',
  onProgress?: (finished: number) => void,
  decideOne: typeof decideProposal = decideProposal,
): Promise<BulkOutcome> {
  const out: BulkOutcome = { done: 0, refused: 0, failed: [] }
  let finished = 0
  for (const id of ids) {
    try {
      const result = await decideOne(projectId, id, decision)
      // An approval the server did not carry out (blocked, failed on the platform) is not counted as done.
      if (decision === 'approve' && ['blocked', 'failed'].includes(result.status)) out.refused += 1
      else out.done += 1
    } catch (e) {
      out.failed.push({ id, message: e instanceof Error ? e.message : String(e) })
    }
    finished += 1
    onProgress?.(finished)
  }

  return out
}

export function SelectionChips({ waiting, selected, onSelect, ar }: {
  waiting: readonly Proposal[]
  selected: ReadonlySet<string>
  onSelect: (ids: string[]) => void
  ar: boolean
}) {
  const kinds = [...new Set(waiting.map((r) => r.action))]
  const chip = (on: boolean) =>
    `min-h-[36px] rounded-full border px-3 text-xs font-bold ${on ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border bg-surface text-text-secondary hover:border-border-strong'}`
  const allOn = waiting.length > 0 && waiting.every((r) => selected.has(r.id))

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="approvals-select" role="group" aria-label={ar ? 'تحديد الطلبات' : 'Select requests'}>
      <button type="button" aria-pressed={allOn} className={chip(allOn)} data-testid="select-all" onClick={() => onSelect(allOn ? [] : waiting.map((r) => r.id))}>
        {ar ? `تحديد الكل (${waiting.length})` : `Select all (${waiting.length})`}
      </button>
      {kinds.length > 1 && kinds.map((k) => {
        const ids = waiting.filter((r) => r.action === k).map((r) => r.id)
        const on = ids.every((id) => selected.has(id))

        return (
          <button key={k} type="button" aria-pressed={on} className={chip(on)} data-testid={`select-${k}`} onClick={() => onSelect(on ? [] : ids)}>
            {word(k, ar)} ({ids.length})
          </button>
        )
      })}
    </div>
  )
}

type Step = { kind: 'idle' } | { kind: 'confirm'; decision: 'approve' | 'reject' } | { kind: 'running'; decision: 'approve' | 'reject'; total: number; finished: number } | { kind: 'done'; decision: 'approve' | 'reject'; outcome: BulkOutcome }

export function BulkBar({ projectId, selected, rows, ar, onClear, onSettled }: {
  projectId: string
  selected: ReadonlySet<string>
  rows: readonly Proposal[]
  ar: boolean
  onClear: () => void
  onSettled: () => void
}) {
  const [step, setStep] = useState<Step>({ kind: 'idle' })
  const chosen = rows.filter((r) => selected.has(r.id))
  if (chosen.length === 0 && step.kind !== 'done') return null

  const run = async (decision: 'approve' | 'reject') => {
    const ids = chosen.map((r) => r.id)
    setStep({ kind: 'running', decision, total: ids.length, finished: 0 })
    const outcome = await decideInOrder(projectId, ids, decision, (finished) => setStep({ kind: 'running', decision, total: ids.length, finished }))
    setStep({ kind: 'done', decision, outcome })
    onClear()
    onSettled()
  }

  const button = 'flex h-11 min-w-[7rem] items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-bold sm:h-10'

  return (
    <div role="region" aria-live="polite" data-testid="bulk-bar" className="sticky bottom-20 z-30 rounded-2xl border border-border bg-surface p-3 md:bottom-4">
      {step.kind === 'idle' && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="me-auto text-sm font-bold text-text-primary" data-testid="bulk-count">{ar ? `المحدد: ${chosen.length}` : `Selected: ${chosen.length}`} <span className="font-normal text-text-secondary">— {summarise(chosen, ar)}</span></p>
          <button type="button" className={`${button} bg-success text-white`} data-testid="bulk-approve" onClick={() => setStep({ kind: 'confirm', decision: 'approve' })}><Check size={15} aria-hidden /> {ar ? 'اعتماد المحدد' : 'Approve selected'}</button>
          <button type="button" className={`${button} border-[1.5px] border-danger text-danger`} data-testid="bulk-reject" onClick={() => setStep({ kind: 'confirm', decision: 'reject' })}><X size={15} aria-hidden /> {ar ? 'رفض المحدد' : 'Reject selected'}</button>
          <button type="button" className={`${button} text-text-secondary`} data-testid="bulk-clear" onClick={onClear}>{ar ? 'إلغاء التحديد' : 'Clear'}</button>
        </div>
      )}
      {step.kind === 'confirm' && (
        <div className="flex flex-wrap items-center gap-2" data-testid="bulk-confirm">
          <p className="me-auto text-sm font-bold text-text-primary">
            {step.decision === 'approve'
              ? (ar ? `تأكيد اعتماد ${chosen.length} تغييرًا؟` : `Approve ${chosen.length} changes?`)
              : (ar ? `تأكيد رفض ${chosen.length} طلبًا؟` : `Reject ${chosen.length} requests?`)}
            <span className="block text-xs font-normal text-text-secondary">{summarise(chosen, ar)}{step.decision === 'approve' ? (ar ? ' — تُنفَّذ على المنصات الآن، وتُفحص القواعد لكل واحد.' : ' — carried out on the platforms now; each is checked against the rules.') : ''}</span>
          </p>
          <button type="button" className={`${button} ${step.decision === 'approve' ? 'bg-success text-white' : 'bg-danger text-white'}`} data-testid="bulk-yes" onClick={() => void run(step.decision)}>{ar ? 'نعم، نفّذ' : 'Yes, do it'}</button>
          <button type="button" className={`${button} text-text-secondary`} data-testid="bulk-back" onClick={() => setStep({ kind: 'idle' })}>{ar ? 'تراجع' : 'Back'}</button>
        </div>
      )}
      {step.kind === 'running' && (
        <p className="text-sm font-bold text-text-primary" data-testid="bulk-running">
          {ar ? `جارٍ التنفيذ ${step.finished} / ${step.total}…` : `Working ${step.finished} / ${step.total}…`}
          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-border"><span className="block h-full bg-brand-500" style={{ width: `${(step.finished / Math.max(1, step.total)) * 100}%` }} /></span>
        </p>
      )}
      {step.kind === 'done' && (
        <div className="flex flex-wrap items-center gap-2" data-testid="bulk-done">
          <p className="me-auto text-sm font-bold text-text-primary">
            {step.decision === 'approve' ? (ar ? `نُفِّذ ${step.outcome.done}` : `Done ${step.outcome.done}`) : (ar ? `رُفض ${step.outcome.done}` : `Rejected ${step.outcome.done}`)}
            {step.outcome.refused > 0 && <span className="text-warning">{ar ? ` · لم تنفَّذ ${step.outcome.refused} (قاعدة أو منصة)` : ` · ${step.outcome.refused} not carried out (rule or platform)`}</span>}
            {step.outcome.failed.length > 0 && <span className="text-danger">{ar ? ` · تعذّر ${step.outcome.failed.length}` : ` · ${step.outcome.failed.length} failed`}</span>}
          </p>
          <button type="button" className={`${button} text-text-secondary`} data-testid="bulk-ok" onClick={() => setStep({ kind: 'idle' })}>{ar ? 'تم' : 'OK'}</button>
        </div>
      )}
    </div>
  )
}
