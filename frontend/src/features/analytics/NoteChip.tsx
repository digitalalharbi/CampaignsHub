import type { ReactNode } from 'react'
import { AlertTriangle, Info } from 'lucide-react'
import { Num } from '@/components/ui/Num'

/**
 * STORE-NO-TEXT-BLOCKS-001 (Owner 2026-12-14, «لا اريد اي كتل نصية») — a note about the store's figures read as one short chip with an
 * icon, never a paragraph. The full sentence stays in the chip's tooltip and for screen readers, so nothing the store tab said is lost.
 */
export function NoteChip({ testId, tone = 'warning', short, full, icon }: { testId?: string; tone?: 'warning' | 'info'; short: ReactNode; full: string; icon?: ReactNode }) {
  const toneClass = tone === 'warning' ? 'bg-warning/10 text-warning' : 'bg-surface-secondary text-text-secondary'

  return (
    <span data-testid={testId} title={full} className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${toneClass}`}>
      <span aria-hidden className="shrink-0">{icon ?? (tone === 'warning' ? <AlertTriangle size={13} /> : <Info size={13} />)}</span>
      <span className="truncate"><Num>{short}</Num></span>
      <span className="sr-only">{full}</span>
    </span>
  )
}
