import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Blocks, ChevronDown, RefreshCw, Trash2 } from 'lucide-react'
import { PageIntro } from '@/components/ui/PageIntro'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { plainFieldProps, secretFieldProps } from '@/lib/secretField'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { confirmDialog } from '@/stores/dialogs'
import { checkServer, connectServer, listServers, removeServer, type ExternalServer } from './api'

/** Why a check did not work, in the reader's words — the server sends a code. */
const PROBLEM: Record<string, { ar: string; en: string }> = {
  unreachable: { ar: 'تعذّر الوصول للأداة', en: 'Could not reach it' },
  unauthorized: { ar: 'المفتاح مرفوض', en: 'The key was refused' },
  not_mcp: { ar: 'الرابط لا يرد كأداة MCP', en: 'The address does not answer as an MCP server' },
  address_blocked: { ar: 'استخدم رابط https عام', en: 'Use a public https address' },
  limit_reached: { ar: 'وصلت للحد: 20 أداة', en: 'The limit is 20 tools' },
}

/**
 * MCP-CLIENT-001 — «الأدوات الخارجية»: connect an MCP server and see what it offers. Read only in this stage: nothing on it
 * is run, and its words are shown to people only.
 */
export function ExternalToolsPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const can = useAuth((s) => s.hasPermission)
  const q = useQuery({ queryKey: ['external-tools'], queryFn: listServers, retry: false })

  return (
    <div className="flex w-full flex-col gap-4">
      <PageIntro
        title={ar ? 'الأدوات الخارجية' : 'External tools'}
        purpose={ar ? 'اربط أداة برابطها واعرض ما تقدّمه. للعرض فقط، ولا يُنفَّذ منها شيء.' : 'Connect a tool by its address and see what it offers. View only; nothing on it is run.'}
      />

      {can('integrations.connect') && <ConnectForm ar={ar} />}

      {q.isError ? (
        <ErrorState title={ar ? 'تعذّر عرض الأدوات' : 'Could not load the tools'} error={q.error} ar={ar} onRetry={() => void q.refetch()} />
      ) : q.data && q.data.length === 0 ? (
        <EmptyState title={ar ? 'لا توجد أدوات مربوطة' : 'No tools connected'} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {(q.data ?? []).map((server) => <ServerCard key={server.id} server={server} ar={ar} />)}
        </div>
      )}
    </div>
  )
}

function ConnectForm({ ar }: { ar: boolean }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const add = useMutation({
    meta: { feedback: 'none' },
    mutationFn: connectServer,
    onSuccess: () => {
      setName(''); setUrl(''); setToken('')
      void qc.invalidateQueries({ queryKey: ['external-tools'] })
    },
  })
  const error = add.isError ? toApiError(add.error).message : null

  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate({ name: name.trim(), url: url.trim(), token: token.trim() || undefined })
  }

  return (
    <form onSubmit={submit} data-testid="external-tool-form" className="grid gap-2 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-[1fr_2fr_1fr_auto]">
      <Input {...plainFieldProps('external-tool-name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required
        aria-label={ar ? 'اسم الأداة' : 'Tool name'} placeholder={ar ? 'اسم الأداة' : 'Tool name'} />
      <Input {...plainFieldProps('external-tool-url')} value={url} onChange={(e) => setUrl(e.target.value)} dir="ltr" type="url" required
        aria-label={ar ? 'رابط الأداة' : 'Tool address'} placeholder="https://…/mcp" />
      <Input {...secretFieldProps('external-tool-token')} value={token} onChange={(e) => setToken(e.target.value)} dir="ltr" type="password"
        aria-label={ar ? 'المفتاح (اختياري)' : 'Key (optional)'} placeholder={ar ? 'المفتاح (اختياري)' : 'Key (optional)'} />
      <Button type="submit" loading={add.isPending}>{ar ? 'اربط' : 'Connect'}</Button>
      {error && <p role="alert" className="text-sm text-danger sm:col-span-4">{PROBLEM[error]?.[ar ? 'ar' : 'en'] ?? error}</p>}
    </form>
  )
}

function ServerCard({ server, ar }: { server: ExternalServer; ar: boolean }) {
  const qc = useQueryClient()
  const can = useAuth((s) => s.hasPermission)
  const [open, setOpen] = useState(false)
  const refresh = () => void qc.invalidateQueries({ queryKey: ['external-tools'] })
  const check = useMutation({ meta: { feedback: 'none' }, mutationFn: checkServer, onSuccess: refresh })
  const remove = useMutation({ mutationFn: removeServer, onSuccess: refresh })
  const problem = server.error ? (PROBLEM[server.error]?.[ar ? 'ar' : 'en'] ?? server.error) : null

  const confirmRemove = async () => {
    if (await confirmDialog({ title: ar ? `إزالة «${server.name}»؟` : `Remove “${server.name}”?`, danger: true })) remove.mutate(server.id)
  }

  return (
    <section data-testid="external-tool" className="rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Blocks size={18} className="text-brand-600" aria-hidden />
        <h2 className="text-base font-bold text-text-primary">{server.name}</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${problem ? 'bg-danger/15 text-danger' : 'bg-success-soft text-success'}`}>
          {problem ?? (ar ? 'متصلة' : 'Connected')}
        </span>
        <div className="ms-auto flex items-center gap-1">
          {can('integrations.connect') && (
            <Button size="sm" variant="secondary" loading={check.isPending} onClick={() => check.mutate(server.id)}>
              <RefreshCw size={12} aria-hidden /> {ar ? 'تحديث البيانات' : 'Refresh'}
            </Button>
          )}
          {can('integrations.disconnect') && (
            <Button size="sm" variant="secondary" onClick={() => void confirmRemove()} aria-label={ar ? 'إزالة' : 'Remove'}>
              <Trash2 size={12} aria-hidden />
            </Button>
          )}
        </div>
      </div>
      <p className="mt-1 truncate text-xs text-text-muted" dir="ltr">{server.url}</p>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} disabled={server.tools.length === 0}
        className="mt-2 inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-text-secondary disabled:opacity-60">
        {ar ? 'الإمكانات' : 'Capabilities'}: <span className="tnum">{server.tools.length}</span>
        <ChevronDown size={14} className={open ? 'rotate-180' : ''} aria-hidden />
      </button>
      {open && (
        <ul className="mt-2 flex max-h-72 flex-col gap-2 overflow-y-auto">
          {server.tools.map((tool) => (
            <li key={tool.name} className="rounded-lg border border-border px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <bdi dir="ltr" className="text-sm font-semibold text-text-primary">{tool.name}</bdi>
                {tool.read_only && <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-muted">{ar ? 'قراءة' : 'Read'}</span>}
              </div>
              {tool.description && <p className="mt-0.5 text-xs text-text-muted" dir="auto">{tool.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
