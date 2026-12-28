import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Check, Copy, KeyRound, MessagesSquare, Server } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { Switch } from '@/components/ui/Switch'
import { getData, postData, putData, toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { plainFieldProps, secretFieldProps } from '@/lib/secretField'
import { Num } from '@/components/ui/Num'
import { InfoTip } from '@/components/fit/InfoTip'
import { KpiMini, KpiStrip } from '@/components/fit/KpiMini'
import { initialOf, toneOf } from '@/features/settings/access/people'

type ProviderKey = 'self_hosted' | 'anthropic' | 'openai' | 'gemini' | 'deepseek' | 'kimi' | 'openrouter'
interface ProviderRow {
  provider: ProviderKey; configured: boolean; key: string | null; model?: string | null; needs_model?: boolean; enabled: boolean; updated_at: string | null
  base_url?: string | null; needs_address?: boolean
}
interface Probe { ok: boolean; status: number | null; model_listed: boolean | null; models: number; sample: string[] }
interface PlanRow { code: string; name: string; name_ar: string; messages: number | null }
interface AiSettings {
  providers: ProviderRow[]
  active_provider: string | null
  allowance: { unit: 'message'; per: 'person_month'; plans: PlanRow[] }
  this_month: { messages: number; tokens: number }
}

const API = '/admin/settings/ai'
const NAMES: Record<Exclude<ProviderKey, 'self_hosted'>, string> = {
  anthropic: 'Claude (Anthropic)', openai: 'ChatGPT (OpenAI)', gemini: 'Gemini (Google)', deepseek: 'DeepSeek', kimi: 'Kimi (Moonshot)', openrouter: 'OpenRouter',
}
const providerName = (p: string, ar: boolean) => (p === 'self_hosted' ? (ar ? 'سيرفر خاص' : 'Own server') : NAMES[p as keyof typeof NAMES] ?? p)
// AI-PLATFORM-AGENT-001 — an example of the provider's own model name, shown only as the field's placeholder.
const EXAMPLE: Partial<Record<ProviderKey, string>> = {
  self_hosted: 'gpt-oss-20b', openai: 'gpt-…', gemini: 'gemini-…', deepseek: 'deepseek-flash', kimi: 'kimi-k2.6', openrouter: 'vendor/model:free',
}
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/

/**
 * AI-PLATFORM-KEY-001 — «مفتاح AI» in the admin console: the platform's own key and each plan's monthly allowance per
 * person. The key is write-only: once saved only its last four characters come back, and the field never shows it again.
 * AI-PLATFORM-AGENT-001 — DeepSeek, Kimi and OpenRouter beside the three, each with the model the operator names; this one key
 * is the assistant every workspace and its WhatsApp number answer with, no setting asked of anyone else.
 * AI-SELF-HOSTED-001 — the operator's own model server first (address, model, a key the system generates), «اختبار» on every
 * key, and when a key fails the next one answers the same turn (AI-FALLBACK-ANY-001).
 */
export function AiKeyPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const tx = (a: string, e: string) => (ar ? a : e)
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['admin', 'ai'], queryFn: () => getData<AiSettings>(API) })
  const done = (data: AiSettings) => qc.setQueryData(['admin', 'ai'], data)

  if (q.isLoading) return <Skeleton className="h-64" />
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} ar={ar} title={tx('مفتاح AI', 'AI key')} />

  const d = q.data

  return (
    <div className="space-y-4" data-testid="admin-ai">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="me-auto flex items-center gap-2 font-heading text-3xl font-extrabold tracking-tight text-text-primary">
          {tx('مفتاح AI', 'AI key')}
          <InfoTip label={tx('عن الصفحة', 'About this page')} text={tx('يُستخدم لأي مساحة عمل ليس لها مفتاح خاص. يُحفظ مشفّرًا، ولا يظهر بعد الحفظ إلا آخر 4 أحرف.', 'Used by any workspace without its own key. Stored encrypted; only the last 4 characters show after saving.')} />
        </h1>
      </header>

      {/* ADMIN-AI-KEYS-002 — the state first, as tiles; each provider a card with its key, model and switch. */}
      <KpiStrip cols={3} testid="ai-strip">
        <KpiMini icon={Bot} tone={d.active_provider ? 'success' : 'warning'} testid="ai-active"
          label={tx('المفعّل', 'Active')} value={d.active_provider ? providerName(d.active_provider, ar) : tx('لا يوجد', 'None')} />
        <KpiMini icon={KeyRound} tone="brand" label={tx('مفاتيح محفوظة', 'Keys stored')}
          value={<Num className="tnum">{d.providers.filter((p) => p.configured).length} / {d.providers.length}</Num>} />
        <KpiMini icon={MessagesSquare} tone="info" testid="ai-month" label={tx('رسائل هذا الشهر', 'Messages this month')}
          value={<Num className="tnum">{d.this_month.messages.toLocaleString('en-US')}</Num>} />
      </KpiStrip>

      <section data-testid="ai-keys">
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2">
          {d.providers.map((p) => <KeyRow key={p.provider} row={p} ar={ar} onDone={done} />)}
        </ul>
      </section>

      <Allowance plans={d.allowance.plans} ar={ar} onDone={done} />
    </div>
  )
}

function KeyRow({ row, ar, onDone }: { row: ProviderRow; ar: boolean; onDone: (d: AiSettings) => void }) {
  const tx = (a: string, e: string) => (ar ? a : e)
  const name = providerName(row.provider, ar)
  const [secret, setSecret] = useState('')
  const [model, setModel] = useState(row.model ?? '')
  const [address, setAddress] = useState(row.base_url ?? '')
  const [generated, setGenerated] = useState<string | null>(null)
  useEffect(() => { setModel(row.model ?? '') }, [row.model])
  useEffect(() => { setAddress(row.base_url ?? '') }, [row.base_url])
  const save = useMutation({
    mutationFn: (body: { secret?: string; model?: string | null; base_url?: string | null; enabled?: boolean }) => putData<AiSettings>(`${API}/${row.provider}`, body),
    onSuccess: (d) => { setSecret(''); onDone(d) },
  })
  // AI-SELF-HOSTED-001 — the system makes the server's key and shows it ONCE; the page keeps it only until it is left.
  const generate = useMutation({
    mutationFn: () => postData<AiSettings & { generated_key: string }>(`${API}/${row.provider}/key`),
    onSuccess: ({ generated_key, ...d }) => { setGenerated(generated_key); onDone(d) },
  })
  // AI-KEY-PROBE-001 — one read of the provider's model list: does it take the key, does it serve the model.
  const test = useMutation({ mutationFn: () => postData<Probe>(`${API}/${row.provider}/test`) })
  const error = save.error ? toApiError(save.error) : null
  const named = model.trim()
  const modelChanged = row.needs_model === true && named !== (row.model ?? '') && (named === '' || MODEL_NAME.test(named))
  const addressChanged = row.needs_address === true && address.trim() !== (row.base_url ?? '')
  const secretReady = secret.trim().length >= 20
  const body = {
    ...(secretReady ? { secret: secret.trim() } : {}),
    ...(modelChanged ? { model: named === '' ? null : named } : {}),
    ...(addressChanged ? { base_url: address.trim() === '' ? null : address.trim() } : {}),
  }
  const canSwitchOn = row.configured && (row.needs_model !== true || (row.model ?? '') !== '')
  // ADMIN-SAVE-NEVER-SILENT-001 — a key one letter short used to leave «حفظ» grey with no word; now a press names what is wrong.
  const [note, setNote] = useState<string | null>(null)
  const pressSave = () => {
    if (secret.trim() !== '' && !secretReady) return setNote(tx('المفتاح قصير: ألصقه كاملًا (20 حرفًا على الأقل).', 'The key is too short: paste all of it (at least 20 characters).'))
    if (row.needs_model === true && named !== '' && !MODEL_NAME.test(named)) return setNote(tx('اسم النموذج غير صالح.', 'The model name is not valid.'))
    if (Object.keys(body).length === 0) return setNote(tx('لا تغيير لحفظه بعد.', 'Nothing has changed yet.'))
    setNote(null)
    save.mutate(body)
  }
  const pressTest = () => {
    if (!row.configured) return setNote(tx('احفظ المفتاح أولًا ثم اختبره.', 'Save the key first, then test it.'))
    setNote(null)
    test.mutate()
  }
  const pressSwitch = (on: boolean) => {
    if (on && !canSwitchOn) return setNote(row.configured ? tx('اكتب اسم النموذج واحفظه أولًا.', 'Type the model name and save it first.') : tx('احفظ المفتاح أولًا.', 'Save the key first.'))
    setNote(null)
    save.mutate({ enabled: on })
  }
  const field = 'min-w-0 rounded-lg border border-border bg-surface-secondary px-2.5 py-1.5 text-sm'

  return (
    <li className={`flex flex-col gap-3 rounded-2xl border bg-surface p-4 ${row.enabled ? 'border-[var(--positive-foreground)]/40' : 'border-border'}`} data-testid={`ai-key-${row.provider}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${toneOf(row.provider)}`}>
          {row.needs_address ? <Server size={17} /> : initialOf(name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-text-primary" title={name}>{name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${row.enabled ? 'bg-[var(--positive-background)] text-[var(--positive-foreground)]' : row.configured ? 'bg-brand-gold/15 text-brand-gold' : 'bg-surface-secondary text-text-muted'}`}>
              {row.enabled ? tx('مفعّل', 'Enabled') : row.configured ? tx('محفوظ · غير مفعّل', 'Stored · off') : tx('غير محفوظ', 'Not stored')}
            </span>
            {row.key && <Num className="text-xs text-text-muted">{row.key}</Num>}
            {row.model && <Num className="truncate text-xs text-text-muted" title={row.model}>{row.model}</Num>}
          </p>
        </div>
        <Switch
          checked={row.enabled}
          disabled={save.isPending}
          onCheckedChange={pressSwitch}
          label={tx('مفعّل', 'Enabled')}
          testId={`ai-key-enabled-${row.provider}`}
        />
      </div>
      <div className="flex flex-col gap-2">
      {row.needs_address && (
        <input
          type="url"
          {...plainFieldProps(`ai_${row.provider}_address_ref`)}
          spellCheck={false}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="https://…/v1"
          aria-label={`${name} — ${tx('العنوان', 'address')}`}
          dir="ltr"
          maxLength={300}
          className={`w-full ${field}`}
          data-testid={`ai-key-address-${row.provider}`}
        />
      )}
      <div className="flex gap-2">
      <input
        type="password"
        {...secretFieldProps(`ai_${row.provider}_key_ref`)}
        spellCheck={false}
        value={secret}
        onChange={(e) => setSecret(e.target.value)}
        placeholder={row.key ? tx('استبدال المفتاح', 'Replace key') : tx('ألصق المفتاح', 'Paste the key')}
        aria-label={`${name} — ${tx('المفتاح', 'key')}`}
        dir="ltr"
        className={`flex-1 ${field}`}
        data-testid={`ai-key-input-${row.provider}`}
      />
      {row.needs_address && (
        <Button size="sm" variant="secondary" disabled={generate.isPending} onClick={() => generate.mutate()} data-testid={`ai-key-generate-${row.provider}`}>
          {tx('توليد مفتاح', 'Generate key')}
        </Button>
      )}
      </div>
      {row.needs_model && (
        <input
          type="text"
          {...plainFieldProps(`ai_${row.provider}_model_ref`)}
          spellCheck={false}
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder={`${tx('اسم النموذج', 'Model name')}${EXAMPLE[row.provider] ? ` · ${EXAMPLE[row.provider]}` : ''}`}
          aria-label={`${name} — ${tx('اسم النموذج', 'model name')}`}
          dir="ltr"
          maxLength={120}
          className={`w-full ${field}`}
          data-testid={`ai-key-model-${row.provider}`}
        />
      )}
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
      <Button size="sm" disabled={save.isPending} onClick={pressSave} data-testid={`ai-key-save-${row.provider}`}>
        {tx('حفظ', 'Save')}
      </Button>
      <Button size="sm" variant="secondary" disabled={test.isPending} onClick={pressTest} data-testid={`ai-key-test-${row.provider}`}>
        {tx('اختبار', 'Test')}
      </Button>
      </div>
      {note && <span data-testid={`ai-key-note-${row.provider}`} role="status" className="w-full text-xs font-semibold text-warning">{note}</span>}
      {generated && <Generated value={generated} ar={ar} testId={`ai-key-generated-${row.provider}`} />}
      {test.data && <ProbeResult probe={test.data} ar={ar} onPick={setModel} testId={`ai-key-probe-${row.provider}`} />}
      {test.isError && <span role="alert" className="w-full text-xs text-danger">{tx('تعذّر الاختبار.', 'Could not test.')}</span>}
      {error && <span role="alert" className="w-full text-xs text-danger">{error.status === 422 ? tx('تحقّق من المفتاح واسم النموذج والعنوان ثم حاول مرة أخرى.', 'Check the key, the model name and the address, then try again.') : tx('تعذّر الحفظ.', 'Could not save.')}</span>}
    </li>
  )
}

/** The generated key, once: a read-only field and a copy button. */
function Generated({ value, ar, testId }: { value: string; ar: boolean; testId: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(value).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500) }).catch(() => undefined)
  }

  return (
    <div className="flex w-full items-center gap-2 rounded-lg border border-border bg-[var(--warning-background)] px-2.5 py-1.5" data-testid={testId}>
      <span className="shrink-0 text-xs font-semibold text-text-primary">{ar ? 'يظهر مرة وحدة' : 'Shown once'}</span>
      <input readOnly value={value} dir="ltr" className="min-w-0 flex-1 bg-transparent font-mono text-xs text-text-primary" aria-label={ar ? 'المفتاح الجديد' : 'New key'} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" onClick={copy} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text-primary" aria-label={copied ? (ar ? 'تم النسخ' : 'Copied') : (ar ? 'نسخ' : 'Copy')}>
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      </button>
    </div>
  )
}

/** What the provider answered: a badge, and for a server that does not serve the named model, the names it does serve. */
function ProbeResult({ probe, ar, onPick, testId }: { probe: Probe; ar: boolean; onPick: (m: string) => void; testId: string }) {
  const tx = (a: string, e: string) => (ar ? a : e)
  const [tone, label] = !probe.ok
    ? ['danger', probe.status === null ? tx('تعذّر الوصول', 'Unreachable') : probe.status === 401 || probe.status === 403 ? tx('المفتاح مرفوض', 'Key refused') : `${tx('خطأ', 'Error')} ${probe.status}`] as const
    : probe.model_listed === false ? ['warning', tx('النموذج غير موجود', 'Model not served')] as const : ['success', tx('يعمل', 'Works')] as const

  return (
    <div className="flex w-full flex-wrap items-center gap-1.5" data-testid={testId}>
      <Badge tone={tone}>{label}</Badge>
      {probe.ok && probe.model_listed === false && probe.sample.map((m) => (
        <button key={m} type="button" dir="ltr" onClick={() => onPick(m)} className="rounded-md border border-border px-2 py-0.5 font-mono text-xs text-text-secondary hover:bg-surface-hover">{m}</button>
      ))}
    </div>
  )
}

function Allowance({ plans, ar, onDone }: { plans: PlanRow[]; ar: boolean; onDone: (d: AiSettings) => void }) {
  const tx = (a: string, e: string) => (ar ? a : e)
  const [draft, setDraft] = useState<Record<string, string>>({})
  /*
   * ADMIN-SAVE-RACE-001 — a fresh read replaces only the plans the person has not typed in since: a number typed while the last
   * save was still coming back is theirs, not overwritten by the answer to the save before it. «Typed in» is tracked, not guessed
   * by comparing with the last read: typing the old number back (123 saved, then 30 typed again) equals the last read and was
   * still overwritten with 123 (WebKit, `admin-settings-save.spec.ts:307`).
   */
  const touched = useRef(new Set<string>())
  const latest = useRef(draft)
  latest.current = draft
  useEffect(() => {
    const fresh = Object.fromEntries(plans.map((p) => [p.code, p.messages === null ? '' : String(p.messages)]))
    setDraft((d) => Object.fromEntries(Object.entries(fresh).map(([k, v]) => [k, touched.current.has(k) && k in d ? d[k] : v])))
  }, [plans])
  const save = useMutation({
    mutationFn: (sent: Record<string, string>) => putData<AiSettings>(`${API}/allowance`, {
      plans: Object.fromEntries(Object.entries(sent).map(([k, v]) => [k, v.trim() === '' ? null : Number(v)])),
    }),
    onSuccess: (data, sent) => {
      // A plan still showing what was sent is settled; one typed in since stays the person's.
      for (const [k, v] of Object.entries(sent)) if (latest.current[k] === v) touched.current.delete(k)
      onDone(data)
    },
  })

  return (
    <section className="rounded-2xl border border-border bg-surface p-4" data-testid="ai-allowance">
      <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-text-primary">
        <Bot size={16} aria-hidden /> {tx('حد الاستخدام', 'Usage limit')}
        <InfoTip label={tx('عن حد الاستخدام', 'About the usage limit')} text={tx('عدد ردود المساعد الشهرية لكل مستخدم على مفتاح المنصة، حسب الباقة. اتركه فارغًا بدون حد.', 'Monthly assistant replies per person on the platform key, by plan. Leave empty for no limit.')} />
      </h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {plans.map((p) => (
          <label key={p.code} className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
            {ar ? p.name_ar : p.name}
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={draft[p.code] ?? ''}
              onChange={(e) => { touched.current.add(p.code); setDraft((s) => ({ ...s, [p.code]: e.target.value })) }}
              dir="ltr"
              className="tnum rounded-lg border border-border bg-surface-secondary px-2.5 py-1.5 text-sm text-text-primary"
              data-testid={`ai-allowance-${p.code}`}
            />
          </label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" onClick={() => save.mutate(draft)} disabled={save.isPending} data-testid="ai-allowance-save">{tx('حفظ الحدود', 'Save limits')}</Button>
        {save.isSuccess && <span className="text-xs text-success">{tx('تم الحفظ', 'Saved')}</span>}
        {save.isError && <span role="alert" className="text-xs text-danger">{tx('تعذّر الحفظ.', 'Could not save.')}</span>}
      </div>
    </section>
  )
}
