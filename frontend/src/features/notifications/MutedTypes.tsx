import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellOff, X } from 'lucide-react'
import { listMutes, removeMutes } from './api'
import { useCopy } from './centerCopy'

/** NOTIF-V2-FOLLOWUP-001 — the types this person muted for a project, each one press from coming back. Nothing when there are none. */
export function MutedTypes() {
  const c = useCopy()
  const qc = useQueryClient()
  const mutes = useQuery({ queryKey: ['notifications', 'mutes'], queryFn: listMutes })
  const unmute = useMutation({ meta: { feedback: 'none' }, mutationFn: (ids: string[]) => removeMutes(ids), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) })

  if ((mutes.data ?? []).length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-4" data-testid="muted-types">
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-text-secondary"><BellOff size={13} aria-hidden /> {c('muted_title')}</span>
      {(mutes.data ?? []).map((m) => (
        <span key={m.ids.join('-')} className="inline-flex h-8 items-center gap-1 rounded-full border border-border ps-3 pe-1 text-xs text-text-secondary">
          {m.project_name} · {m.label}
          <button type="button" aria-label={c('unmute')} title={c('unmute')} onClick={() => unmute.mutate(m.ids)} className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-surface-hover">
            <X size={12} aria-hidden />
          </button>
        </span>
      ))}
    </div>
  )
}
