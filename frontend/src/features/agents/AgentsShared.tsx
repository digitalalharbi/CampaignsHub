import { useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Check, Send, Sparkles, X } from 'lucide-react'
import { usePortalPath } from '@/app/portalPath'
import { useAuth } from '@/stores/auth'
import { decideProposal, getTeam, listProposals, listRoutines, listThreads, sendToAgent, type Proposal } from './api'
import { decisionText } from './proposalCopy'
import { AgentAvatar } from './AgentAvatar'
import { personaName, personaOf, type Persona } from './personas'

/**
 * OPS-V2-AGENTS-001 — what the three agents pages share: one read of the team, its routines, its requests and its
 * conversations (the same query keys the assistant and the approvals page use, so a decision anywhere refreshes all of them),
 * the composer that hands a job to an agent, and a waiting request with its two decisions.
 */
export function useAgentsData(projectId: string | null) {
  const enabled = Boolean(projectId)
  const team = useQuery({ queryKey: ['agents-team', projectId], queryFn: () => getTeam(projectId!), enabled, retry: false })
  const routines = useQuery({ queryKey: ['agent-routines', projectId], queryFn: () => listRoutines(projectId!), enabled, retry: false })
  const proposals = useQuery({ queryKey: ['agent-proposals', projectId], queryFn: () => listProposals(projectId!), enabled, retry: false })
  const threads = useQuery({ queryKey: ['agent-threads', projectId, 'board'], queryFn: () => listThreads(projectId!), enabled, retry: false })

  return {
    members: team.data?.members ?? [],
    routines: routines.data?.routines ?? [],
    proposals: proposals.data?.proposals ?? [],
    threads: threads.data?.threads ?? [],
    loading: team.isLoading || proposals.isLoading,
    failed: team.isError && proposals.isError,
  }
}

export function useDecide(projectId: string) {
  const qc = useQueryClient()

  return useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) => decideProposal(projectId, id, decision),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['agent-proposals', projectId] })
      qc.invalidateQueries({ queryKey: ['ops-hub', 'approvals', projectId] })
      qc.invalidateQueries({ queryKey: ['agents-team', projectId] })
    },
  })
}

/** «كلّف …»: the job goes to the assistant's conversation, addressed to one agent or routed by «مساعدك»; the chat opens on it. */
export function AgentComposer({ projectId, ar, target, placeholder, chips = [], testid = 'agents-composer' }: {
  projectId: string
  ar: boolean
  target?: Persona | null
  placeholder: string
  chips?: string[]
  testid?: string
}) {
  const canUse = useAuth((s) => s.hasPermission('ai.use'))
  const portal = usePortalPath()
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const send = useMutation({
    mutationFn: (message: string) => sendToAgent(projectId, { agent: target?.key, message }),
    onSuccess: (r) => navigate(portal(`/agents?thread=${encodeURIComponent(r.thread_id)}`)),
  })
  if (!canUse) return null
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const m = text.trim()
    if (m && !send.isPending) send.mutate(m)
  }

  return (
    <form onSubmit={submit} data-testid={testid} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-3 focus-within:border-brand-500">
        <Sparkles size={15} className="shrink-0 text-brand-600" aria-hidden />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder}
          className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted" data-testid={`${testid}-input`} />
      </label>
      {chips.map((c) => (
        <button key={c} type="button" onClick={() => setText(c)} className="hidden h-8 shrink-0 items-center rounded-full border border-border bg-surface px-3 text-xs font-semibold text-text-secondary hover:text-text-primary xl:inline-flex">{c}</button>
      ))}
      <button type="submit" disabled={!text.trim() || send.isPending} data-testid={`${testid}-send`}
        className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">
        <Send size={14} aria-hidden className="rtl:-scale-x-100" />{target ? (ar ? `كلّف ${target.ar}` : `Ask ${target.en}`) : (ar ? 'كلّف' : 'Assign')}
      </button>
      {send.isError && <span className="w-full text-xs text-danger" role="alert">{ar ? 'تعذّر الإرسال. حاول مرة أخرى.' : 'Could not send. Try again.'}</span>}
    </form>
  )
}

/** A request that waits for a person: who filed it, what it changes, and the two decisions. */
export function WaitingRequest({ p, ar, canDecide, onDecide, busy }: {
  p: Proposal
  ar: boolean
  canDecide: boolean
  onDecide: (decision: 'approve' | 'reject') => void
  busy: boolean
}) {
  const who = personaOf(p.agent)
  const target = p.target?.name ?? p.target_external_id

  return (
    <li data-testid="waiting-request" className="flex min-w-0 items-center gap-2 rounded-xl bg-surface-secondary px-2.5 py-2">
      {who && <AgentAvatar persona={who} size={30} label={personaName(who, ar)} />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-semibold text-text-primary" title={decisionText(p, ar)}>{decisionText(p, ar)}</span>
        <span className="truncate text-xs text-text-muted" title={target}>{[who ? personaName(who, ar) : null, p.client, target].filter(Boolean).join(' · ')}</span>
      </span>
      {canDecide && (
        <>
          <button type="button" disabled={busy} onClick={() => onDecide('reject')} aria-label={ar ? 'رفض' : 'Reject'} title={ar ? 'رفض' : 'Reject'}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-danger disabled:opacity-50" data-testid="waiting-reject"><X size={14} /></button>
          <button type="button" disabled={busy} onClick={() => onDecide('approve')}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-brand-600 px-2.5 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50" data-testid="waiting-approve"><Check size={13} aria-hidden />{ar ? 'اعتمد' : 'Approve'}</button>
        </>
      )}
    </li>
  )
}

/** A titled card of the side column; the body stretches so the column has no empty foot. */
export function SideCard({ title, icon, aside, children, testid, grow = false }: { title: string; icon?: ReactNode; aside?: ReactNode; children: ReactNode; testid?: string; grow?: boolean }) {
  return (
    <section data-testid={testid} className={`flex min-h-0 min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-3 ${grow ? 'flex-1' : ''}`}>
      <header className="flex items-center gap-2 text-sm font-bold text-text-primary">{icon}<span className="min-w-0 flex-1 truncate">{title}</span>{aside}</header>
      <div className={`min-h-0 ${grow ? 'flex-1 overflow-y-auto' : ''}`}>{children}</div>
    </section>
  )
}

export const num = (n: number) => n.toLocaleString('en-US')
