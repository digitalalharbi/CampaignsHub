import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Brain, CalendarClock, Gauge, KeyRound, Loader2, Play, Sparkles, Timer, X } from 'lucide-react'
import { Switch } from '@/components/ui/Switch'
import { toApiError } from '@/lib/api/client'
import { getAssistantSettings, listRoutines, runRoutineNow, saveAssistantSettings, setRoutine, type AssistantSettingsState } from './api'
import { ChatRetentionCard } from './ChatRetentionCard'
import { MemoryManager } from './MemoryManager'
import { PersonalKeySection } from './PersonalKeySection'
import { MODEL_LABEL, reasonText } from './agentCopy'
import { Num } from '@/components/ui/Num'

/**
 * AGENTS-ASSISTANT-001 — ONE «الإعدادات» drawer instead of the side cards: the AI key (masked, with a connection test), the model,
 * how long conversations are kept, the daily limit, my memory, and the scheduled tasks as named switches with their next run and
 * «تشغيل الآن». What only a manager may change is shown read-only to everyone else.
 *
 * AI-PLATFORM-AGENT-001 (Owner 2026-12-05, «لا احتاج كل مستخدم يضيف مفتاحه»): no workspace manages a key. The platform's
 * agent answers everyone; the Claude models are offered only while Claude is what answers, and the scheduled tasks only where
 * the workspace still answers with a key of its own (a scheduled run on the platform's agent is refused: no person to count).
 *
 * AI-PERSONAL-KEY-001 (Owner 2026-12-05 16:01) supersedes the «no key for anyone» part only: every person MAY bring their own
 * key («مفتاحك الخاص»); without one the platform's agent still answers, free.
 */
const claudeAnswers = (d: AssistantSettingsState) => (d.engine?.provider ?? 'anthropic') === 'anthropic'
const riyadh = (iso: string | null | undefined) => {
  if (!iso) return '—'
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

const OUTCOME: Record<string, { ar: string; en: string }> = {
  queued: { ar: 'بدأ التشغيل', en: 'Started' },
  skipped_busy: { ar: 'التشغيل السابق لم ينتهِ', en: 'Previous run still answering' },
  no_ai_credential: { ar: 'غير متاح الآن', en: 'Unavailable now' },
  model_unavailable: { ar: 'النموذج غير متاح', en: 'Model unavailable' },
  unavailable: { ar: 'غير متاح لهذا المشروع', en: 'Not available here' },
}

export function SettingsDrawer({ open, onClose, ar, projectId, canManage, onOpenThread }: {
  open: boolean
  onClose: () => void
  ar: boolean
  projectId: string
  canManage: boolean
  onOpenThread: (id: string) => void
}) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    panel.current?.focus()
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex justify-end" data-testid="settings-drawer">
      <button type="button" aria-label={ar ? 'إغلاق' : 'Close'} className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={ar ? 'الإعدادات' : 'Settings'} className="relative flex h-full w-full max-w-md flex-col bg-surface shadow-[var(--shadow-large)] outline-none">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-base font-bold text-text-primary">{ar ? 'الإعدادات' : 'Settings'}</p>
          <button type="button" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'} data-testid="settings-close" className="text-text-muted hover:text-text-primary"><X size={18} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
          <Unavailable ar={ar} />
          <Section icon={<KeyRound size={14} />} title={ar ? 'مفتاحك الخاص' : 'Your own key'}><PersonalKeySection ar={ar} /></Section>
          <Section icon={<Gauge size={14} />} title={ar ? 'النموذج والحد اليومي' : 'Model & daily limit'}><ModelSection ar={ar} canManage={canManage} /></Section>
          <Section icon={<Sparkles size={14} />} title={ar ? 'مساعدك على واتساب' : 'Your assistant on WhatsApp'}><WhatsAppSection ar={ar} canManage={canManage} /></Section>
          <Section icon={<Timer size={14} />} title={ar ? 'حفظ المحادثات' : 'Keep conversations'}>{canManage ? <ChatRetentionCard ar={ar} bare /> : <p className="text-xs text-text-muted">{ar ? 'يحددها مدير الوكلاء.' : 'Set by whoever manages the agents.'}</p>}</Section>
          <Section icon={<Brain size={14} />} title={ar ? 'ذاكرتي' : 'My memory'}><MemoryManager ar={ar} /></Section>
          <OwnKeyOnly><Section icon={<CalendarClock size={14} />} title={ar ? 'المهام المجدولة' : 'Scheduled tasks'}><RoutinesSection ar={ar} projectId={projectId} canManage={canManage} onOpenThread={onOpenThread} /></Section></OwnKeyOnly>
        </div>
      </div>
    </div>
  )
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-sm font-bold text-text-primary"><span className="text-brand-600" aria-hidden>{icon}</span>{title}</h3>
      {children}
    </section>
  )
}

function useAssistantSettings() {
  return useQuery({ queryKey: ['assistant-settings'], queryFn: getAssistantSettings, retry: false })
}

/** Nothing answers yet (no platform agent switched on): one line, never a request for a key. */
function Unavailable({ ar }: { ar: boolean }) {
  const d = useAssistantSettings().data
  if (d?.engine?.source !== 'none') return null
  return <p className="rounded-lg bg-[var(--warning-background)] px-2.5 py-1.5 text-xs text-warning" data-testid="settings-unavailable">{reasonText('no_ai_credential', ar)}</p>
}

function OwnKeyOnly({ children }: { children: ReactNode }) {
  const d = useAssistantSettings().data
  return d?.engine?.source === 'own' ? <>{children}</> : null
}

function ModelSection({ ar, canManage }: { ar: boolean; canManage: boolean }) {
  const qc = useQueryClient()
  const s = useAssistantSettings()
  const [cap, setCap] = useState<string | null>(null)
  const save = useMutation({ meta: { feedback: 'none' }, mutationFn: saveAssistantSettings, onSuccess: (d) => { setCap(null); qc.setQueryData(['assistant-settings'], d) } })
  const d = s.data
  if (!d) return null
  const capValue = cap ?? String(d.daily_token_cap)
  const n = Number(capValue)
  const valid = Number.isInteger(n) && n >= d.cap_min && n <= d.cap_max
  const pct = Math.min(100, Math.round((d.used_today / Math.max(1, d.daily_token_cap)) * 100))

  return (
    <div className="space-y-3" data-testid="settings-model">
      {claudeAnswers(d) && <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={ar ? 'النموذج' : 'Model'}>
        {d.models.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={d.model === m} disabled={!canManage || save.isPending} onClick={() => save.mutate({ assistant_model: m })} data-testid={`settings-model-${m}`}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${d.model === m ? 'bg-brand-600 text-white' : 'border border-border text-text-secondary'} disabled:cursor-default`}>
            {MODEL_LABEL[m] ?? m}{m === d.default_model ? (ar ? ' · الافتراضي' : ' · default') : ''}
          </button>
        ))}
      </div>}
      <div>
        <div className="flex items-center justify-between text-xs text-text-secondary">
          <span>{ar ? 'استخدامك اليوم' : 'Your use today'}</span>
          <Num className="tnum">{d.used_today.toLocaleString('en-US')} / {d.daily_token_cap.toLocaleString('en-US')}</Num>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden><div className={`h-full ${pct >= 90 ? 'bg-danger' : 'bg-brand-600'}`} style={{ width: `${pct}%` }} /></div>
      </div>
      {canManage && (
        <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate({ daily_token_cap: n }) }}>
          <label className="text-xs text-text-secondary" htmlFor="daily-cap">{ar ? 'الحد اليومي لكل شخص' : 'Daily limit per person'}</label>
          <input id="daily-cap" type="number" min={d.cap_min} max={d.cap_max} step={10000} value={capValue} onChange={(e) => setCap(e.target.value)} dir="ltr" data-testid="settings-cap" className="h-8 w-28 rounded-lg border border-border bg-surface px-2 text-xs" />
          <button type="submit" disabled={!valid || n === d.daily_token_cap || save.isPending} data-testid="settings-cap-save" className="rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{ar ? 'حفظ' : 'Save'}</button>
        </form>
      )}
      <p className="text-xs text-text-muted">{ar ? `أقصى ${d.max_tool_rounds} خطوات قراءة في الرد الواحد.` : `At most ${d.max_tool_rounds} reading steps per reply.`}</p>
      {save.isError && <p role="alert" className="text-xs text-danger">{toApiError(save.error).message}</p>}
    </div>
  )
}

/**
 * WHATSAPP-AGENT-001 — «مساعدك» on WhatsApp: whether the number is connected, the model it answers with (the analyst and the
 * campaign specialist use the stronger model when the default is kept), and «الاعتماد من واتساب», off until a manager turns it
 * on. Read-only for everyone else.
 */
function WhatsAppSection({ ar, canManage }: { ar: boolean; canManage: boolean }) {
  const qc = useQueryClient()
  const s = useAssistantSettings()
  const save = useMutation({ meta: { feedback: 'none' }, mutationFn: saveAssistantSettings, onSuccess: (d) => qc.setQueryData(['assistant-settings'], d) })
  const d = s.data
  const wa = d?.whatsapp
  if (!d || !wa) return null

  return (
    <div className="space-y-3" data-testid="settings-whatsapp">
      <span
        data-testid="settings-whatsapp-state"
        className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold ${wa.available ? 'bg-success-soft text-success' : 'bg-surface-secondary text-text-muted'}`}
      >
        {wa.available ? (ar ? 'متصل' : 'Connected') : (ar ? 'قريبًا' : 'Soon')}
      </span>
      {claudeAnswers(d) && <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={ar ? 'نموذج واتساب' : 'WhatsApp model'}>
        {d.models.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={wa.model === m} disabled={!canManage || save.isPending} onClick={() => save.mutate({ whatsapp_model: m })} data-testid={`settings-whatsapp-model-${m}`}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${wa.model === m ? 'bg-brand-600 text-white' : 'border border-border text-text-secondary'} disabled:cursor-default`}>
            {MODEL_LABEL[m] ?? m}{m === wa.default_model ? (ar ? ' · الافتراضي' : ' · default') : ''}
          </button>
        ))}
      </div>}
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-2">
        <span className="text-xs font-semibold text-text-primary">{ar ? 'الاعتماد من واتساب' : 'Approve from WhatsApp'}</span>
        <Switch
          checked={wa.approvals} disabled={!canManage || save.isPending} testId="settings-whatsapp-approvals"
          ariaLabel={ar ? 'الاعتماد من واتساب' : 'Approve from WhatsApp'} onCheckedChange={(on) => save.mutate({ whatsapp_approvals: on })}
        />
      </div>
      {save.isError && <p role="alert" className="text-xs text-danger">{toApiError(save.error).message}</p>}
    </div>
  )
}

function RoutinesSection({ ar, projectId, canManage, onOpenThread }: { ar: boolean; projectId: string; canManage: boolean; onOpenThread: (id: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['agent-routines', projectId], queryFn: () => listRoutines(projectId), retry: false })
  const toggle = useMutation({ meta: { feedback: 'none' }, mutationFn: (v: { key: string; on: boolean }) => setRoutine(projectId, v.key, v.on), onSuccess: (d) => qc.setQueryData(['agent-routines', projectId], d) })
  const run = useMutation({
    meta: { feedback: 'none' },
    mutationFn: (key: string) => runRoutineNow(projectId, key),
    onSuccess: (d) => { qc.setQueryData(['agent-routines', projectId], { routines: d.routines }); void qc.invalidateQueries({ queryKey: ['agent-threads', projectId] }); if (d.thread_id) onOpenThread(d.thread_id) },
  })
  const rows = q.data?.routines ?? []

  return (
    <div className="space-y-1.5" data-testid="settings-routines">
      {rows.map((r) => (
        <div key={r.key} className="rounded-lg border border-border px-2.5 py-2" data-testid={`routine-${r.key}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-text-primary">{ar ? r.ar : r.en} <span className="font-normal text-text-muted">— {ar ? r.when_ar : r.when_en}</span></p>
              <p className="text-xs text-text-muted">
                {r.enabled ? <>{ar ? 'التالي:' : 'Next:'} <Num className="tnum">{riyadh(r.next_run_at)}</Num></> : (ar ? 'متوقف' : 'Off')}
                {r.last_outcome && <> · {ar ? (OUTCOME[r.last_outcome]?.ar ?? r.last_outcome) : (OUTCOME[r.last_outcome]?.en ?? r.last_outcome)}</>}
              </p>
            </div>
            <Switch checked={r.enabled} disabled={!canManage || toggle.isPending} onCheckedChange={(on) => toggle.mutate({ key: r.key, on })} testId={`routine-toggle-${r.key}`} />
          </div>
          {canManage && (
            <button type="button" onClick={() => run.mutate(r.key)} disabled={run.isPending} data-testid={`routine-run-${r.key}`} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 disabled:opacity-50">
              {run.isPending && run.variables === r.key ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />}{ar ? 'تشغيل الآن' : 'Run now'}
            </button>
          )}
        </div>
      ))}
      {(toggle.error ?? run.error) && <p role="alert" className="text-xs text-danger">{toApiError(toggle.error ?? run.error).message}</p>}
    </div>
  )
}
