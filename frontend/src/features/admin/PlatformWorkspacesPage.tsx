import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Bot, Building2, Copy, KeyRound, Search, ShieldCheck, Unplug, Users } from 'lucide-react'
import { enterWorkspaceAsOwner, fetchTenants, type PlatformTenant } from './api'
import { accountTypeLabel } from './labels'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { deleteData, getData, toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

/**
 * PLATFORM-OWNER-ACCESS-001 — «اختر المساحة»: the step after the platform owner signs in.
 *
 * The admin panel first, then every workspace on the platform. Choosing one enters it as its owner for 8 hours (the server's full
 * visit): no reason asked, the password only when this browser has not confirmed one in the last 8 hours, and an authenticator app
 * required on the account. A full page load follows, so the workspace opens through the same session checks a member's does.
 */
export function PlatformWorkspacesPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [asking, setAsking] = useState<PlatformTenant | null>(null)
  const [needsTwoStep, setNeedsTwoStep] = useState(false)
  const list = useQuery({ queryKey: ['admin', 'workspaces', term], queryFn: () => fetchTenants({ q: term || undefined }) })

  const enter = useMutation({
    meta: { feedback: 'none' },
    mutationFn: ({ tenant, password }: { tenant: PlatformTenant; password?: string }) => enterWorkspaceAsOwner(tenant.id, password),
    onSuccess: (r) => window.location.assign(r.landing_path),
    onError: (error, { tenant, password }) => {
      const e = toApiError(error)
      if (e.errors?.two_step) {
        setAsking(null)
        setNeedsTwoStep(true)
        return
      }
      // The browser has no confirmation for this window yet: ask once, then every switch for 8 hours goes straight in.
      if (e.errors?.current_password && !password) setAsking(tenant)
    },
  })

  const Arrow = ar ? ArrowLeft : ArrowRight
  const tile = 'group flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 text-start transition-colors hover:border-brand-600 hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60'
  const tenants = list.data?.tenants ?? []

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4" data-testid="owner-workspaces">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-bold text-text-primary">{ar ? 'اختر المساحة' : 'Choose a workspace'}</h1>
        <form
          role="search"
          className="flex h-9 w-full max-w-xs items-center gap-2 rounded-full border border-border bg-surface px-3 sm:w-72"
          onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()) }}
        >
          <Search size={15} className="shrink-0 text-text-muted" aria-hidden />
          <input
            data-testid="owner-workspaces-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={ar ? 'ابحث عن مساحة' : 'Search workspaces'}
            placeholder={ar ? 'ابحث' : 'Search'}
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none"
          />
        </form>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button type="button" data-testid="owner-workspaces-admin" onClick={() => navigate('/admin')} className={`${tile} border-brand-600/40 bg-brand-primary-soft`}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface text-brand-700"><ShieldCheck size={18} /></span>
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-text-primary">{ar ? 'لوحة الإدارة' : 'Admin panel'}</span>
          <Arrow size={16} className="shrink-0 text-text-muted transition-transform group-hover:-translate-x-0.5 rtl:group-hover:translate-x-0.5" />
        </button>
        <ConnectorTile ar={ar} />
      </div>

      {list.isPending && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}
        </div>
      )}
      {list.isError && <ErrorState title={ar ? 'تعذّر تحميل المساحات' : 'Could not load the workspaces'} onRetry={() => void list.refetch()} />}
      {list.isSuccess && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="owner-workspaces-list">
          {tenants.map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`owner-enter-${t.slug}`}
              disabled={enter.isPending}
              onClick={() => enter.mutate({ tenant: t })}
              className={tile}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary"><Building2 size={18} /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-text-primary" dir="auto">{t.name}</span>
                <span className="mt-0.5 flex items-center gap-2 text-[11px] text-text-muted">
                  {t.account_type && <span className="truncate">{accountTypeLabel(t.account_type, ar)}</span>}
                  <span className="inline-flex items-center gap-1" aria-label={ar ? 'الأعضاء' : 'Members'}><Users size={11} />{t.people}</span>
                  {t.status !== 'active' && <span className="rounded-full bg-warning/15 px-1.5 font-semibold text-warning">{t.status}</span>}
                </span>
              </span>
              <Arrow size={16} className="shrink-0 text-text-muted" />
            </button>
          ))}
        </div>
      )}

      {asking && <PasswordStep tenant={asking} ar={ar} pending={enter.isPending} error={enter.isError && enter.variables?.password ? toApiError(enter.error).message : null} onClose={() => setAsking(null)} onSubmit={(password) => enter.mutate({ tenant: asking, password })} />}

      {needsTwoStep && (
        <Modal open onClose={() => setNeedsTwoStep(false)} title={ar ? 'فعّل تطبيق المصادقة' : 'Turn on an authenticator app'}>
          <div className="flex flex-col gap-3" data-testid="owner-two-step-required">
            <p className="text-sm text-text-secondary">
              {ar ? 'الدخول الكامل للمساحات يتطلب التحقق بخطوتين عبر تطبيق مصادقة.' : 'Full access to workspaces needs two-step sign-in with an authenticator app.'}
            </p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="secondary" onClick={() => setNeedsTwoStep(false)}>{ar ? 'إغلاق' : 'Close'}</Button>
              <Button size="sm" onClick={() => navigate('/admin/account/security')}>{ar ? 'الأمان والجلسات' : 'Security & sessions'}</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

type OwnerConnection = { id: string; name: string; platform?: boolean; last_used_at: string | null }

const MCP_ADDRESS = 'mcp.campaignshub.io'

/**
 * MCP-PLATFORM-SCOPE-001 — the platform owner's chat connection, beside the admin panel: connected (with the app's name and a
 * way to end it, which also ends its refresh grant) or the one address to add in Claude. Approval happens on «سماح» with the
 * authenticator code; nothing is created here.
 */
function ConnectorTile({ ar }: { ar: boolean }) {
  const qc = useQueryClient()
  const [copied, setCopied] = useState(false)
  const tokens = useQuery({ queryKey: ['me', 'mcp-tokens'], queryFn: () => getData<{ tokens: OwnerConnection[] }>('/me/mcp-tokens') })
  const revoke = useMutation({
    mutationFn: (id: string) => deleteData<{ tokens: OwnerConnection[] }>(`/me/mcp-tokens/${id}`),
    onSuccess: (d) => qc.setQueryData(['me', 'mcp-tokens'], { tokens: d.tokens }),
  })
  const connected = (tokens.data?.tokens ?? []).filter((t) => t.platform)

  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5" data-testid="owner-connector">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary"><Bot size={18} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-text-primary">{ar ? 'المساعد في المحادثة' : 'Assistant in chat'}</span>
        {connected.length > 0 ? (
          <span className="mt-0.5 block truncate text-[11px] text-success" data-testid="owner-connector-on">
            {ar ? 'متصل' : 'Connected'} · {connected.map((c) => c.name).join('، ')}
          </span>
        ) : (
          <Num className="mt-0.5 block truncate text-[11px] text-text-muted" data-testid="owner-connector-address">{MCP_ADDRESS}</Num>
        )}
      </span>
      {connected.length > 0 ? (
        <Button size="sm" variant="secondary" data-testid="owner-connector-revoke" disabled={revoke.isPending} onClick={() => connected.forEach((c) => revoke.mutate(c.id))}>
          <Unplug size={14} />{ar ? 'إلغاء الربط' : 'Disconnect'}
        </Button>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          data-testid="owner-connector-copy"
          onClick={() => { void navigator.clipboard?.writeText(`https://${MCP_ADDRESS}`).then(() => setCopied(true), () => undefined) }}
        >
          <Copy size={14} />{copied ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ الرابط' : 'Copy link')}
        </Button>
      )}
    </div>
  )
}

function PasswordStep({ tenant, ar, pending, error, onClose, onSubmit }: {
  tenant: PlatformTenant
  ar: boolean
  pending: boolean
  error: string | null
  onClose: () => void
  onSubmit: (password: string) => void
}) {
  const [password, setPassword] = useState('')

  return (
    <Modal open onClose={onClose} title={tenant.name}>
      <form data-testid="owner-password-form" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (password) onSubmit(password) }}>
        <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
          <span className="inline-flex items-center gap-1.5"><KeyRound size={13} />{ar ? 'كلمة مرورك للتأكيد' : 'Your password, to confirm'}</span>
          <input
            data-testid="owner-password"
            type="password"
            required
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10 min-w-0 rounded-lg border border-border bg-surface px-3 text-sm font-normal text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          />
        </label>
        {error && <p data-testid="owner-password-error" className="text-xs font-semibold text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</Button>
          <Button data-testid="owner-enter-confirm" type="submit" size="sm" disabled={pending || !password}>{ar ? 'دخول' : 'Enter'}</Button>
        </div>
      </form>
    </Modal>
  )
}
