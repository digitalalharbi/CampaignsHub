import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Switch } from '@/components/ui/Switch'
import { toApiError } from '@/lib/api/client'
import { plainFieldProps } from '@/lib/secretField'
import { useAuth } from '@/stores/auth'
import { confirmDialog } from '@/stores/dialogs'
import { allowTool, runTool, type ExternalServer, type ExternalTool } from './api'

const REFUSED: Record<string, { ar: string; en: string }> = {
  not_read_only: { ar: 'الأداة لم تعد للقراءة فقط', en: 'The tool is no longer read-only' },
  not_allowed: { ar: 'الأداة غير مسموح بتشغيلها', en: 'The tool is not allowed' },
  unreachable: { ar: 'تعذّر الوصول للأداة', en: 'Could not reach it' },
  unauthorized: { ar: 'المفتاح مرفوض', en: 'The key was refused' },
  tool_failed: { ar: 'تعذّر تنفيذ الأداة', en: 'The tool failed' },
}

/**
 * MCP-CLIENT-002 — one tool of a connected server. A read-only one can be allowed, then run; every run is confirmed and says
 * where the values go. A tool that changes things is listed and never runnable from here.
 */
export function ToolRow({ server, tool, ar }: { server: ExternalServer; tool: ExternalTool; ar: boolean }) {
  const qc = useQueryClient()
  const can = useAuth((s) => s.hasPermission)
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const allowed = server.allowed?.includes(tool.name) === true
  const runnable = tool.read_only && server.runnable_host !== false
  const allow = useMutation({ mutationFn: allowTool, onSuccess: () => void qc.invalidateQueries({ queryKey: ['external-tools'] }) })
  const run = useMutation({ meta: { feedback: 'none' }, mutationFn: runTool })
  const error = run.isError ? toApiError(run.error).message : null

  const confirmRun = async () => {
    const host = new URL(server.url).host
    const ok = await confirmDialog({
      title: ar ? `تشغيل «${tool.name}»؟` : `Run “${tool.name}”?`,
      body: ar ? `تُرسل القيم اللي كتبتها إلى ${host}.` : `The values you typed are sent to ${host}.`,
    })
    if (ok) run.mutate({ id: server.id, tool: tool.name, arguments: Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '')) })
  }

  return (
    <li className="rounded-lg border border-border px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <bdi dir="ltr" className="text-sm font-semibold text-text-primary">{tool.name}</bdi>
        <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-muted">
          {tool.read_only ? (ar ? 'قراءة' : 'Read') : (ar ? 'تعديل — غير متاح' : 'Changes — not available')}
        </span>
        <span className="ms-auto flex items-center gap-2">
          {runnable && allowed && can('integrations.connect') && (
            <Button size="sm" variant="secondary" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
              <Play size={12} aria-hidden /> {ar ? 'تشغيل' : 'Run'}
            </Button>
          )}
          {runnable && can('integrations.connect') && (
            <Switch checked={allowed} disabled={allow.isPending} onCheckedChange={(on) => allow.mutate({ id: server.id, tool: tool.name, allowed: on })}
              ariaLabel={ar ? `السماح بتشغيل ${tool.name}` : `Allow ${tool.name}`} />
          )}
        </span>
      </div>
      {tool.description && <p className="mt-0.5 text-xs text-text-muted" dir="auto">{tool.description}</p>}
      {open && allowed && (
        <div className="mt-2 flex flex-col gap-2">
          {(tool.arguments ?? []).map((name) => (
            <Input key={name} {...plainFieldProps(`external-arg-${name}`)} value={values[name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
              aria-label={name} placeholder={name} dir="auto" />
          ))}
          <Button size="sm" loading={run.isPending} onClick={() => void confirmRun()} className="self-start">{ar ? 'نفّذ' : 'Send'}</Button>
          {error && <p role="alert" className="text-xs text-danger">{REFUSED[error]?.[ar ? 'ar' : 'en'] ?? error}</p>}
          {run.data && (
            <pre data-testid="external-tool-answer" className={`max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-surface-secondary p-2 text-xs ${run.data.failed ? 'text-danger' : 'text-text-primary'}`} dir="auto">{run.data.text}</pre>
          )}
        </div>
      )}
    </li>
  )
}
