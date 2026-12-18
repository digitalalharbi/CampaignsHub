import { Info } from 'lucide-react'
import { useUi } from '@/stores/ui'
import { useFinancialDisclaimer } from './fundingApi'

/**
 * BUDGET-DISCLAIMER-001 — the one financial disclaimer, ONE line, never a modal.
 *
 * The words are NOT in this file: they come from the server (`GET /funding/disclaimer`, the same text the PDF, the sheets,
 * the notices and the spend-summary mail carry), so no surface can restate or soften them. Shown on every screen that
 * puts ad spend, budgets, balances or converted money in front of a team member; never on a client's shared report.
 * While the text is not loaded nothing is drawn: a placeholder would be a second wording.
 */
export function FinancialDisclaimer({ className = '', variant = 'line' }: { className?: string; variant?: 'line' | 'icon' }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const { data } = useFinancialDisclaimer()
  const text = data ? (ar ? data.ar : data.en) : null
  if (!text) return null

  /* A page that is read for its picture keeps the Owner's exact sentence one hover away instead of as a line of text (design constitution: no explanatory text). */
  if (variant === 'icon') {
    return (
      <span data-testid="financial-disclaimer" title={text} className={`inline-flex size-7 cursor-help items-center justify-center rounded-full border border-border bg-surface-secondary text-text-muted ${className}`}>
        <Info className="h-3.5 w-3.5" aria-hidden />
        <span className="sr-only">{text}</span>
      </span>
    )
  }

  return (
    <p data-testid="financial-disclaimer" className={`flex min-w-0 items-start gap-1.5 text-xs leading-relaxed text-text-muted ${className}`}>
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">{text}</span>
    </p>
  )
}
