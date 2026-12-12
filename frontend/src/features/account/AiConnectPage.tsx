import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, KeyRound, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { PageIntro } from '@/components/ui/PageIntro'
import { AiConnectHero } from './AiConnectHero'
import { deleteData, getData, postData, putData } from '@/lib/api/client'
import { useUi } from '@/stores/ui'

interface McpToken { id: string; name: string; created_at: string | null; last_used_at: string | null; read_only?: boolean; decide?: boolean; rules?: boolean; full?: boolean; platform?: boolean; summary?: { tools_offered: number; tools_not_offered: number; restrictions: { key: string; count: number }[]; catalogue_version: string } | null }

type App = 'claude_code' | 'claude_desktop' | 'gemini' | 'openai' | 'codex' | 'cursor' | 'vscode' | 'windsurf' | 'curl'

const APPS: { key: App; label: string }[] = [
  { key: 'claude_code', label: 'Claude Code' },
  { key: 'claude_desktop', label: 'Claude Desktop' },
  { key: 'gemini', label: 'Gemini CLI' },
  { key: 'openai', label: 'ChatGPT / OpenAI API' },
  { key: 'codex', label: 'Codex' },
  { key: 'cursor', label: 'Cursor' },
  { key: 'vscode', label: 'VS Code / Copilot' },
  { key: 'windsurf', label: 'Windsurf' },
  { key: 'curl', label: 'cURL' },
]

/** The snippet for one app, with the server address and the person's token (or a placeholder) filled in. */
function snippet(app: App, url: string, token: string): string {
  switch (app) {
    case 'claude_code':
      return `claude mcp add --transport http campaignshub ${url} --header "Authorization: Bearer ${token}"`
    case 'claude_desktop':
      return JSON.stringify({ mcpServers: { campaignshub: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', `Authorization: Bearer ${token}`] } } }, null, 2)
    case 'gemini':
      return JSON.stringify({ mcpServers: { campaignshub: { httpUrl: url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)
    case 'openai':
      return JSON.stringify({ tools: [{ type: 'mcp', server_label: 'campaignshub', server_url: url, headers: { Authorization: `Bearer ${token}` }, require_approval: 'always' }] }, null, 2)
    case 'codex':
      return `export CAMPAIGNSHUB_TOKEN="${token}"\n\n# ~/.codex/config.toml\n[mcp_servers.campaignshub]\nurl = "${url}"\nbearer_token_env_var = "CAMPAIGNSHUB_TOKEN"`
    case 'cursor':
      return JSON.stringify({ mcpServers: { campaignshub: { url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)
    case 'vscode':
      return JSON.stringify({ servers: { campaignshub: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)
    case 'windsurf':
      return JSON.stringify({ mcpServers: { campaignshub: { serverUrl: url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)
    case 'curl':
      return `curl -X POST ${url} \\\n  -H "Authorization: Bearer ${token}" \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
  }
}

const WHERE: Record<App, { ar: string; en: string }> = {
  claude_code: { ar: 'نفّذ الأمر في الطرفية (Terminal).', en: 'Run the command in your terminal.' },
  claude_desktop: { ar: 'أضفه في ملف claude_desktop_config.json من الإعدادات ← Developer ← Edit Config، ثم أعد تشغيل Claude. يحتاج Node.js.', en: 'Add it to claude_desktop_config.json (Settings → Developer → Edit Config), then restart Claude. Needs Node.js.' },
  gemini: { ar: 'أضفه في الملف ‎~/.gemini/settings.json ثم أعد تشغيل Gemini CLI.', en: 'Add it to ~/.gemini/settings.json, then restart Gemini CLI.' },
  openai: { ar: 'استخدمه ضمن أدوات طلب Responses في منصة OpenAI للمطورين. ولإضافته داخل تطبيق ChatGPT نفسه استخدم «اربط ChatGPT» أعلى الصفحة: رابط وتسجيل دخول بدون رمز.', en: 'Use it in the tools of a Responses request on the OpenAI platform. To add it inside the ChatGPT app itself, use «Connect ChatGPT» at the top of this page: one link and a sign-in, no token.' },
  codex: { ar: 'ضع الرمز في متغير بيئة، ثم أضف الخادم في ملف ‎~/.codex/config.toml وأعد تشغيل Codex.', en: 'Put the token in an environment variable, add the server to ~/.codex/config.toml and restart Codex.' },
  cursor: { ar: 'أضفه في ‎~/.cursor/mcp.json (لكل المشاريع) أو ‎.cursor/mcp.json داخل المشروع، ثم فعّله من Settings ← MCP.', en: 'Add it to ~/.cursor/mcp.json (all projects) or .cursor/mcp.json in a project, then enable it under Settings → MCP.' },
  vscode: { ar: 'أضفه في ‎.vscode/mcp.json داخل المشروع، ثم شغّله من وضع Agent في Copilot Chat.', en: 'Add it to .vscode/mcp.json in the project, then start it from Agent mode in Copilot Chat.' },
  windsurf: { ar: 'أضفه في ‎~/.codeium/windsurf/mcp_config.json ثم حدّث قائمة الخوادم في Cascade.', en: 'Add it to ~/.codeium/windsurf/mcp_config.json, then refresh the server list in Cascade.' },
  curl: { ar: 'اختبار سريع من الطرفية: يجب أن يرجع قائمة الأدوات. مناسب للخوادم والأنظمة الخاصة.', en: 'A quick test from the terminal: it should return the tool list. Fits servers and custom runtimes.' },
}

const FIRST_READ_AR = 'استخدم أدوات كامبينز هب: اعرض مشاريعي، ثم لخّص أداء حملات المشروع الأول آخر 7 أيام: الإنفاق، النتائج، تكلفة النتيجة، وأفضل وأضعف حملة. لا تغيّر أي شيء.'
const FIRST_READ_EN = 'Use CampaignsHub: list my projects, then summarise the first project’s campaigns over the last 7 days: spend, results, cost per result, and the best and weakest campaign. Do not change anything.'

/** TROUBLE — the five ways a connection fails, in the system's words: the sign, then what to do. */
const TROUBLE: { ar: [string, string]; en: [string, string] }[] = [
  { ar: ['رفض الدخول (401)', 'الرمز خاطئ أو أُلغي. أنشئ رمزًا جديدًا وضعه في الإعداد.'], en: ['Refused (401)', 'The token is wrong or revoked. Create a new one and put it in the setup.'] },
  { ar: ['الخادم مربوط ولا تظهر أدوات', 'أعد تشغيل التطبيق بعد حفظ الإعداد، وتأكد أن العنوان مطابق لعنوان الخادم في الخطوة 2.'], en: ['Connected, but no tools', 'Restart the app after saving the setup, and check the URL matches the server address in step 2.'] },
  { ar: ['مشروع لا يظهر أو يُرفض', 'الرمز يعمل بصلاحياتك أنت؛ اطلب من مدير الوكالة إضافتك للعميل أو المشروع.'], en: ['A project is missing or refused', 'The token works with your permissions; ask the workspace manager to add you to that client or project.'] },
  { ar: ['مساحة عمل غير المقصودة', 'الرمز يتبع مساحة العمل الافتراضية لحسابك؛ أنشئه وأنت داخل المساحة المطلوبة.'], en: ['The wrong workspace', 'A token follows your default workspace; create it while you are in the workspace you want.'] },
  { ar: ['Claude Desktop لا يشغّل الخادم', 'ثبّت Node.js أولًا، ثم أعد تشغيل Claude.'], en: ['Claude Desktop does not start the server', 'Install Node.js first, then restart Claude.'] },
]

/** The whole guide as Markdown — every app with its snippet — for «انسخ الدليل». */
function guideMarkdown(url: string, token: string, ar: boolean): string {
  const lines = [
    ar ? '# ربط كامبينز هب عبر MCP' : '# Connect CampaignsHub over MCP',
    '',
    `${ar ? 'عنوان الخادم' : 'Server URL'}: ${url}`,
    '',
  ]
  for (const a of APPS) {
    lines.push(`## ${a.label}`, '', ar ? WHERE[a.key].ar : WHERE[a.key].en, '', '```', snippet(a.key, url, token), '```', '')
  }
  lines.push(ar ? '## تحقق الربط' : '## Check it works', '', ar ? FIRST_READ_AR : FIRST_READ_EN, '', ar ? '## إذا لم يعمل' : '## If it does not work', '')
  for (const t of TROUBLE) {
    const [sign, fix] = ar ? t.ar : t.en
    lines.push(`- **${sign}:** ${fix}`)
  }

  return lines.join('\n')
}

/**
 * MCP-SERVER-001 — «ربط MCP»: connect Claude, Gemini or ChatGPT to CampaignsHub over MCP.
 *
 * The person creates a named token (shown ONCE), picks their app and copies a ready snippet. The connected assistant acts as
 * this person — their workspace, clients and permissions — reads freely, and PROPOSES a change for approval here; a token made
 * to decide (MCP-DECIDE-001, its own tick) may also approve or reject one from the conversation, through the same gateway.
 */

// MCP-SUMMARY-001 — why a connection does not list some tools, in words; the keys come from the server.
const RESTRICTION: Record<string, [string, string]> = {
  read_only: ['اتصال للقراءة فقط', 'Read-only connection'],
  no_decide: ['بلا تفويض الاعتماد والتنفيذ', 'No decide / execute opt-in'],
  no_rules: ['بلا تفويض القواعد', 'No rules opt-in'],
  no_permission: ['صلاحيتك أو قسمك لا يسمح', 'Your permission or section does not allow it'],
  other: ['قيد آخر', 'Another limit'],
}
export function AiConnectPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const tx = (a: string, e: string) => (ar ? a : e)
  const qc = useQueryClient()
  // MCP-DOMAIN-001 — production has its own address (mcp.campaignshub.io → /api/v1/mcp at the edge); any other host keeps the API path.
  const url = window.location.hostname.endsWith('campaignshub.io') ? 'https://mcp.campaignshub.io' : `${window.location.origin}/api/v1/mcp`
  const [app, setApp] = useState<App>('claude_code')
  const [name, setName] = useState('')
  const [fresh, setFresh] = useState<string | null>(null)
  // MCP-ANALYTICS-001 — least privilege: a token reads only, unless the person ticks proposals on purpose.
  const [proposals, setProposals] = useState(false)
  // MCP-DECIDE-001 — approving and rejecting from the conversation is a second, separate opt-in, only on a token that proposes.
  const [decide, setDecide] = useState(false)
  // MCP-RULES-001 — creating, changing and switching automation rules from the conversation is its own opt-in too.
  const [rules, setRules] = useState(false)

  const q = useQuery({ queryKey: ['me', 'mcp-tokens'], queryFn: () => getData<{ tokens: McpToken[] }>('/me/mcp-tokens') })
  const create = useMutation({
    mutationFn: () => postData<{ token: string; tokens: McpToken[] }>('/me/mcp-tokens', { name: name.trim(), read_only: !proposals, ...(proposals && decide ? { decide: true } : {}), ...(proposals && rules ? { rules: true } : {}) }),
    onSuccess: (d) => { setFresh(d.token); setName(''); qc.setQueryData(['me', 'mcp-tokens'], { tokens: d.tokens }) },
  })
  const revoke = useMutation({
    mutationFn: (id: string) => deleteData<{ tokens: McpToken[] }>(`/me/mcp-tokens/${id}`),
    onSuccess: (d) => qc.setQueryData(['me', 'mcp-tokens'], { tokens: d.tokens }),
  })
  // MCP-TIER-001 — raise or lower a connection's tier here, on the same connection: nothing is removed or re-added.
  const setAccess = useMutation({
    mutationFn: (v: { id: string; access: 'full' | 'read' }) => putData<{ tokens: McpToken[] }>(`/me/mcp-tokens/${v.id}/access`, { access: v.access }),
    onSuccess: (d) => qc.setQueryData(['me', 'mcp-tokens'], { tokens: d.tokens }),
  })
  const tokens = q.data?.tokens ?? []
  const placeholder = tx('ضع_الرمز_هنا', 'YOUR_TOKEN')

  return (
    <div className="space-y-4" data-testid="ai-connect">
      <PageIntro
        title={tx('ربط MCP', 'MCP')}
        purpose={tx('اربط Claude أو ChatGPT بكامبينز هب، واسأله عن التحليلات مباشرة: الملخص، المنصات، المحتوى، الموقع، المتجر، المؤثرين، الإسناد. للقراءة فقط وبصلاحياتك أنت، ولا يغيّر أي شيء.',
            'Connect Claude or ChatGPT to CampaignsHub and ask about your analytics directly: summary, platforms, content, site, store, influencers, attribution. Read only, with your permissions, and it changes nothing.')}
      />

      {/* AI-CONNECT-EASY-001 — everyone starts here: one link, «سماح», done. The token route below is for developers. */}
      <AiConnectHero />
      <p className="pt-2 text-xs font-bold text-text-muted">{tx('للمطورين: الربط برمز (Claude Code وCursor وغيرها)', 'For developers: connect with a token (Claude Code, Cursor and more)')}</p>

      <Step n={1} title={tx('رمز الوصول', 'Access token')}>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={tx('اسم الجهاز أو التطبيق، مثل: Claude المكتب', 'Device or app name, e.g. Office Claude')}
            className="min-w-0 flex-1 rounded-lg border border-border bg-surface-secondary px-2.5 py-1.5 text-sm"
            data-testid="mcp-token-name"
          />
          <Button size="sm" disabled={name.trim().length < 2 || create.isPending} onClick={() => create.mutate()} data-testid="mcp-token-create">
            <KeyRound className="h-4 w-4" aria-hidden /> {tx('إنشاء', 'Create')}
          </Button>
        </div>
        <label className="mt-2 flex items-center gap-2 text-xs text-text-secondary">
          <input type="checkbox" checked={proposals} onChange={(e) => { setProposals(e.target.checked); if (!e.target.checked) { setDecide(false); setRules(false) } }} data-testid="mcp-token-proposals" />
          {tx('السماح بالاقتراحات (تنتظر اعتمادك)', 'Allow proposals (wait for your approval)')}
        </label>
        <label className={`mt-1.5 flex items-center gap-2 text-xs ${proposals ? 'text-text-secondary' : 'text-text-muted opacity-60'}`}>
          <input type="checkbox" checked={decide} disabled={!proposals} onChange={(e) => setDecide(e.target.checked)} data-testid="mcp-token-decide" />
          {tx('السماح بالاعتماد والرفض من المحادثة (ينفّذ التغيير على المنصة)', 'Allow approving and rejecting from the conversation (carries the change out on the platform)')}
        </label>
        <label className={`mt-1.5 flex items-center gap-2 text-xs ${proposals ? 'text-text-secondary' : 'text-text-muted opacity-60'}`}>
          <input type="checkbox" checked={rules} disabled={!proposals} onChange={(e) => setRules(e.target.checked)} data-testid="mcp-token-rules" />
          {tx('السماح بإنشاء قواعد الأتمتة وتعديلها وتشغيلها من المحادثة', 'Allow creating, changing and switching automation rules from the conversation')}
        </label>
        {create.isError && <p role="alert" className="mt-2 text-xs text-danger">{tx('تعذّر الإنشاء. الحد 10 رموز لكل مستخدم.', 'Could not create. The limit is 10 tokens per person.')}</p>}
        {fresh && (
          <div className="mt-3 rounded-lg border border-warning/50 bg-warning/5 p-2.5" data-testid="mcp-token-fresh">
            <p className="mb-1.5 text-xs font-semibold text-text-primary">{tx('انسخ الرمز الآن، لن يظهر مرة أخرى.', 'Copy the token now — it will not be shown again.')}</p>
            <CopyLine value={fresh} ar={ar} />
          </div>
        )}
        {tokens.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1.5" data-testid="mcp-tokens">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-xs">
                <span className="min-w-0 flex-1 truncate font-semibold text-text-primary">{t.name}</span>
                <span className="rounded-md bg-surface-secondary px-1.5 py-0.5 text-text-muted" data-testid={`mcp-token-mode-${t.id}`}>{t.full ? tx('تحكم كامل', 'Full control') : t.decide ? tx('قراءة + اقتراح + اعتماد', 'Read + propose + decide') : t.rules ? tx('قراءة + اقتراح + قواعد', 'Read + propose + rules') : t.read_only === false ? tx('قراءة + اقتراح', 'Read + propose') : tx('قراءة فقط', 'Read only')}</span>
                {!t.platform && (
                  <button type="button" onClick={() => setAccess.mutate({ id: t.id, access: t.full ? 'read' : 'full' })} disabled={setAccess.isPending} className="rounded-[var(--radius-pill)] border border-border px-2.5 py-0.5 font-semibold text-text-secondary hover:bg-surface-hover" data-testid={`mcp-token-access-${t.id}`}>
                    {t.full ? tx('قراءة فقط', 'Read only') : tx('تحكم كامل', 'Full control')}
                  </button>
                )}
                {t.summary && (
                  <span className="text-text-muted" data-testid={`mcp-token-summary-${t.id}`}>
                    {tx(`${t.summary.tools_offered} أداة`, `${t.summary.tools_offered} tools`)}
                    {t.summary.restrictions.length > 0 && ` · ${t.summary.restrictions.map((r) => `${ar ? (RESTRICTION[r.key] ?? RESTRICTION.other)[0] : (RESTRICTION[r.key] ?? RESTRICTION.other)[1]} (${r.count})`).join(' · ')}`}
                  </span>
                )}
                <span className="text-text-muted">{t.last_used_at ? `${tx('آخر استخدام', 'Last used')} ${t.last_used_at.slice(0, 10)}` : tx('لم يُستخدم بعد', 'Not used yet')}</span>
                <button type="button" onClick={() => revoke.mutate(t.id)} disabled={revoke.isPending} aria-label={tx('إلغاء الرمز', 'Revoke token')} title={tx('إلغاء الرمز', 'Revoke token')} className="rounded-md p-1 text-text-muted hover:bg-danger/10 hover:text-danger" data-testid={`mcp-token-revoke-${t.id}`}>
                  <Trash2 size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Step>

      <Step n={2} title={tx('إعداد التطبيق', 'App setup')}>
        <p className="mb-2 text-xs text-text-secondary">{tx('عنوان الخادم', 'Server URL')}</p>
        <CopyLine value={url} ar={ar} />
        <div className="mt-3 flex flex-wrap gap-1.5" role="tablist">
          {APPS.map((a) => (
            <button
              key={a.key}
              type="button"
              role="tab"
              aria-selected={app === a.key}
              onClick={() => setApp(a.key)}
              className={`rounded-[var(--radius-pill)] border px-3 py-1 text-xs font-semibold ${app === a.key ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-text-secondary hover:bg-surface-hover'}`}
              data-testid={`mcp-app-${a.key}`}
            >
              {a.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-text-secondary">{ar ? WHERE[app].ar : WHERE[app].en}</p>
        <CopyBlock value={snippet(app, url, fresh ?? placeholder)} ar={ar} testid="mcp-snippet" />
        <div className="mt-2 flex justify-end">
          <CopyText value={guideMarkdown(url, fresh ?? placeholder, ar)} label={tx('انسخ الدليل كاملًا (Markdown)', 'Copy the full guide (Markdown)')} testid="mcp-guide-copy" />
        </div>
      </Step>

      <Step n={3} title={tx('تحقق الربط', 'Check it works')}>
        <p className="mb-2 text-xs text-text-secondary">{tx('الصق هذا في التطبيق بعد الربط. النجاح: يذكر مشروعك وأرقامه وتاريخ الفترة.', 'Paste this into the app once connected. Success: it names your project, its figures and the dates.')}</p>
        <CopyBlock value={ar ? FIRST_READ_AR : FIRST_READ_EN} ar={ar} testid="mcp-first-read" />
        <p className="mt-2 text-xs text-text-muted">
          {tx('الربط لا يغيّر أي حملة ولا يصرف شيئًا. القراءة مجانية ضمن حد المساعد، وأي تغيير يحتاج اعتمادك هنا.', 'Connecting changes no campaign and spends nothing. Any change needs your approval here.')}
        </p>
      </Step>

      <Step n={4} title={tx('حل المشاكل', 'Troubleshooting')}>
        <ul className="flex flex-col gap-1.5" data-testid="mcp-trouble">
          {TROUBLE.map((t) => {
            const [sign, fix] = ar ? t.ar : t.en
            return (
              <li key={sign} className="rounded-lg border border-border px-2.5 py-1.5 text-xs">
                <span className="font-semibold text-text-primary">{sign}: </span>
                <span className="text-text-secondary">{fix}</span>
              </li>
            )
          })}
        </ul>
      </Step>
    </div>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-3">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-text-primary">
        <span className="tnum flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-xs text-white">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

function useCopy() {
  const [done, setDone] = useState(false)
  const copy = (v: string) => {
    void navigator.clipboard?.writeText(v).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1500) }).catch(() => undefined)
  }
  return { done, copy }
}

function CopyText({ value, label, testid }: { value: string; label: string; testid: string }) {
  const { done, copy } = useCopy()
  return (
    <button type="button" onClick={() => copy(value)} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-text-secondary hover:bg-surface-hover" data-testid={testid}>
      {done ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {label}
    </button>
  )
}

function CopyLine({ value, ar }: { value: string; ar: boolean }) {
  const { done, copy } = useCopy()
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-secondary px-2.5 py-1.5">
      <code dir="ltr" className="min-w-0 flex-1 truncate text-xs text-text-primary">{value}</code>
      <button type="button" onClick={() => copy(value)} aria-label={ar ? 'نسخ' : 'Copy'} className="shrink-0 rounded-md p-1 text-text-muted hover:text-text-primary">
        {done ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      </button>
    </div>
  )
}

function CopyBlock({ value, ar, testid }: { value: string; ar: boolean; testid: string }) {
  const { done, copy } = useCopy()
  return (
    <div className="relative mt-2">
      <pre dir="ltr" className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border bg-surface-secondary p-2.5 pe-9 text-xs text-text-primary" data-testid={testid}>{value}</pre>
      <button type="button" onClick={() => copy(value)} aria-label={ar ? 'نسخ' : 'Copy'} className="absolute end-1.5 top-1.5 rounded-md p-1 text-text-muted hover:text-text-primary">
        {done ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      </button>
    </div>
  )
}
