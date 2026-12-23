import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Building2, Check, Eye, KeyRound, ShieldCheck, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { api } from '@/lib/api/client'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

/**
 * MCP-OAUTH-001 — «سماح»: the one screen between «Add custom connector» in Claude or ChatGPT and a working connection.
 *
 * The app sent the person here (through mcp.campaignshub.io/authorize) already signed in, or through the sign-in page
 * and back. It says who is asking, what it will be able to do — read, as this person, and propose changes that wait
 * for approval — and what it will never do. «سماح» returns a single-use code to the app; «إلغاء» tells the app no.
 *
 * MCP-PLATFORM-SCOPE-001 — the platform owner sees what his connection reaches (every workspace, one at a time, decisions
 * in the chat) and approves with his authenticator code. Without an authenticator app the page sends him to turn it on.
 */
export function McpConsentPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const tx = (a: string, e: string) => (ar ? a : e)
  const user = useAuth((s) => s.user)
  const [params] = useSearchParams()
  const clientId = params.get('client_id') ?? ''
  const redirectUri = params.get('redirect_uri') ?? ''
  const state = params.get('state')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const platform = user?.is_platform_admin === true
  const [code, setCode] = useState('')
  const [codeWrong, setCodeWrong] = useState(false)
  const [needsAuthenticator, setNeedsAuthenticator] = useState(false)
  // MCP-FULL-001 — the person chooses what the app may do; every change is still approved in the conversation.
  const [access, setAccess] = useState<'full' | 'read'>('full')

  const client = useQuery({
    queryKey: ['mcp-oauth-client', clientId],
    queryFn: async () =>
      (await api.get<{ name: string; redirect_ok?: boolean; redirect_host?: string | null }>(
        `/mcp/oauth/clients/${encodeURIComponent(clientId)}`,
        { params: { redirect_uri: redirectUri } },
      )).data,
    enabled: clientId !== '' && redirectUri !== '',
    retry: false,
  })

  // MCP-CONSENT-REDIRECT-001 — the return address must be one the server confirms this client registered, and http(s).
  const safeScheme = /^https:\/\//i.test(redirectUri) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(redirectUri)
  const valid = clientId !== '' && redirectUri !== '' && safeScheme && params.get('code_challenge_method') === 'S256'
    && Boolean(params.get('code_challenge')) && client.data?.redirect_ok === true

  const allow = async () => {
    setBusy(true)
    setFailed(false)
    setCodeWrong(false)
    try {
      const { data } = await api.post<{ redirect: string }>('/mcp/oauth/approve', {
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: params.get('code_challenge'),
        code_challenge_method: 'S256',
        state,
        ...(platform ? { two_step_code: code.trim() } : { access }),
      })
      window.location.assign(data.redirect)
    } catch (e) {
      const errors = (e as { response?: { data?: { errors?: Record<string, unknown> } } })?.response?.data?.errors ?? {}
      if ('two_step' in errors) setNeedsAuthenticator(true)
      else if ('two_step_code' in errors) setCodeWrong(true)
      else setFailed(true)
      setBusy(false)
    }
  }

  const deny = () => {
    if (!valid) return
    const sep = redirectUri.includes('?') ? '&' : '?'
    const q = new URLSearchParams({ error: 'access_denied', ...(state ? { state } : {}) })
    window.location.assign(`${redirectUri}${sep}${q.toString()}`)
  }

  const name = client.data?.name ?? tx('تطبيق', 'An app')

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-secondary px-4 py-10" data-testid="mcp-consent">
      <section className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-surface p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600"><ShieldCheck size={22} aria-hidden /></span>
          <div className="min-w-0">
            <h1 className="font-heading text-lg font-bold text-text-primary">{tx('ربط كامبينز هب', 'Connect CampaignsHub')}</h1>
            <p className="truncate text-sm text-text-secondary" data-testid="mcp-consent-client">
              {client.isLoading ? tx('جارٍ التحقق…', 'Checking…') : tx(`«${name}» يطلب الوصول إلى حسابك`, `${name} is asking for access to your account`)}
            </p>
          </div>
        </div>

        {client.isLoading ? null : !valid || client.isError ? (
          <p className="rounded-xl border border-danger/40 bg-danger/5 p-3 text-sm text-text-primary" data-testid="mcp-consent-invalid">
            {tx('رابط الربط غير صالح أو انتهت صلاحيته. ارجع للتطبيق وأضف الرابط mcp.campaignshub.io من جديد.', 'This connection link is not valid or has expired. Go back to the app and add mcp.campaignshub.io again.')}
          </p>
        ) : (
          <>
            {client.data?.redirect_host ? (
              <p className="text-sm text-text-secondary" data-testid="mcp-consent-host">
                {tx('سيرجعك إلى', 'It will send you back to')} <Num className="font-semibold text-text-primary">{client.data.redirect_host}</Num>
              </p>
            ) : null}
            {user && (
              <p className="text-sm text-text-secondary">
                {tx('سيعمل باسم', 'It will act as')} <span className="font-semibold text-text-primary">{user.name}</span>
                {user.email ? <Num className="text-text-muted"> ({user.email})</Num> : null}
              </p>
            )}
            {platform ? (
              <ul className="space-y-2 text-sm" data-testid="mcp-consent-platform">
                <li className="flex gap-2"><Building2 size={16} aria-hidden className="mt-0.5 shrink-0 text-brand-600" />{tx('يصل لكل المساحات والمشاريع والعملاء، مساحة واحدة في كل طلب.', 'Reaches every workspace, project and client, one workspace per request.')}</li>
                <li className="flex gap-2"><Check size={16} aria-hidden className="mt-0.5 shrink-0 text-brand-600" />{tx('يقترح التعديلات وتوافق عليها في المحادثة، وكل خطوة تُسجّل في سجل المساحة.', 'Proposes changes you approve in the chat; every step is written to that workspace\'s log.')}</li>
                <li className="flex gap-2"><X size={16} aria-hidden className="mt-0.5 shrink-0 text-danger" />{tx('لا مفاتيح ولا مدفوعات ولا حذف نهائي.', 'No keys, no payments, no permanent deletion.')}</li>
              </ul>
            ) : (
              <>
                <div role="radiogroup" aria-label={tx('الصلاحية', 'Access')} className="grid grid-cols-2 gap-2" data-testid="mcp-consent-access">
                  {([['full', tx('تحكم كامل', 'Full control')], ['read', tx('قراءة فقط', 'Read only')]] as const).map(([value, label]) => (
                    <button key={value} type="button" role="radio" aria-checked={access === value} onClick={() => setAccess(value)}
                      className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${access === value ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-secondary'}`}>
                      {label}
                    </button>
                  ))}
                </div>
                <ul className="space-y-2 text-sm">
                  <li className="flex gap-2"><Eye size={16} aria-hidden className="mt-0.5 shrink-0 text-brand-600" />{tx('يقرأ مشاريعك وحملاتك ومحتواك وقواعدك، بصلاحياتك أنت فقط.', 'Read your projects, campaigns, content and rules — only what you can see.')}</li>
                  <li className="flex gap-2"><Check size={16} aria-hidden className="mt-0.5 shrink-0 text-brand-600" />{access === 'full'
                    ? tx('ينشئ ويعدّل وينفّذ بصلاحياتك، وكل تغيير ينتظر موافقتك.', 'Create, edit and run with your permissions; every change waits for your approval.')
                    : tx('قراءة فقط، بدون أي تغيير.', 'Reading only; nothing changes.')}</li>
                  <li className="flex gap-2"><X size={16} aria-hidden className="mt-0.5 shrink-0 text-danger" />{tx('لا يغيّر أي حملة أو ميزانية بنفسه. لا مفاتيح ولا مدفوعات ولا حذف نهائي.', 'Never changes a campaign or a budget by itself. No keys, no payments, no permanent deletion.')}</li>
                </ul>
              </>
            )}
            {platform && needsAuthenticator ? (
              <p className="rounded-xl border border-danger/40 bg-danger/5 p-3 text-sm text-text-primary" data-testid="mcp-consent-needs-authenticator">
                {tx('فعّل تطبيق المصادقة أولاً، ثم ارجع لهذه الصفحة.', 'Turn on an authenticator app first, then come back to this page.')}{' '}
                <Link to="/admin/account/security" className="font-semibold text-brand-700 hover:underline">{tx('الأمان والجلسات', 'Security & sessions')}</Link>
              </p>
            ) : platform ? (
              <label className="block space-y-1.5">
                <span className="flex items-center gap-1.5 text-sm font-medium text-text-primary"><KeyRound size={15} aria-hidden />{tx('رمز تطبيق المصادقة', 'Authenticator code')}</span>
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  dir="ltr"
                  className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-center font-mono text-lg tracking-[0.4em] text-text-primary focus:border-brand-500 focus:outline-none"
                  data-testid="mcp-consent-code"
                  aria-invalid={codeWrong}
                />
                {codeWrong && <span className="text-sm text-danger" data-testid="mcp-consent-code-wrong">{tx('الرمز غير صحيح أو انتهى. اكتب الرمز الحالي.', 'The code is wrong or expired. Type the current one.')}</span>}
              </label>
            ) : (
              <p className="text-xs text-text-muted">
                {tx('تقدر تلغي الربط متى ما بغيت من «ربط MCP» في إعدادات حسابك.', 'You can disconnect any time from «MCP» in your account settings.')}{' '}
                <Link to="/account/ai" className="font-semibold text-brand-700 hover:underline">{tx('ربط MCP', 'MCP')}</Link>
              </p>
            )}
            {failed && <p className="text-sm text-danger" data-testid="mcp-consent-failed">{tx('تعذّر إكمال الربط. حاول مرة ثانية.', 'Could not complete the connection. Try again.')}</p>}
            <div className="flex gap-2">
              <Button className="flex-1" onClick={allow} disabled={busy || (platform && (needsAuthenticator || code.length !== 6))} data-testid="mcp-consent-allow">{busy ? tx('جارٍ الربط…', 'Connecting…') : tx('سماح', 'Allow')}</Button>
              <Button variant="secondary" onClick={deny} disabled={busy} data-testid="mcp-consent-deny">{tx('إلغاء', 'Cancel')}</Button>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
