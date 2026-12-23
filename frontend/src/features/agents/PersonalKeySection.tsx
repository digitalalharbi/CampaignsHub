import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, KeyRound, Loader2, Trash2, XCircle } from 'lucide-react'
import { Switch } from '@/components/ui/Switch'
import { toApiError } from '@/lib/api/client'
import { plainFieldProps, secretFieldProps } from '@/lib/secretField'
import { getMyAiKey, removeMyAiKey, saveMyAiKey, testMyAiKey, type MyAiKeyState } from './api'
import { Num } from '@/components/ui/Num'

/**
 * AI-PERSONAL-KEY-001 — «مفتاحك الخاص» (Owner 2026-12-05 16:01: «لي شخصيا فقط ولكل مستخدم يحط مفتاحه هو»).
 *
 * Every person may bring ONE key of their own (OpenAI first, the provider the Owner named). It answers that person in every
 * workspace and on WhatsApp, before the workspace's key and the platform's agent, and nobody else reads it. Without one the
 * platform's agent answers, free, as before. The key is write-only: only its last four characters come back.
 */
const LABEL: Record<string, string> = {
  openai: 'ChatGPT', anthropic: 'Claude', gemini: 'Gemini', deepseek: 'DeepSeek', kimi: 'Kimi', openrouter: 'OpenRouter',
}
const MODEL_HINT: Record<string, string> = {
  openai: 'gpt-…', anthropic: 'claude-…', gemini: 'gemini-…', deepseek: 'deepseek-flash', kimi: 'kimi-k2.6', openrouter: 'vendor/model',
}

export function PersonalKeySection({ ar }: { ar: boolean }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['my-ai-key'], queryFn: getMyAiKey, retry: false })
  const [editing, setEditing] = useState(false)
  const done = (d: MyAiKeyState) => {
    qc.setQueryData(['my-ai-key'], d)
    void qc.invalidateQueries({ queryKey: ['assistant-settings'] })
  }
  const toggle = useMutation({ meta: { feedback: 'none' }, mutationFn: saveMyAiKey, onSuccess: done })
  const remove = useMutation({ meta: { feedback: 'none' }, mutationFn: removeMyAiKey, onSuccess: (d) => { setEditing(false); done(d) } })
  const test = useMutation({ meta: { feedback: 'none' }, mutationFn: testMyAiKey })
  const d = q.data
  if (!d) return null
  const key = d.key

  if (!key || editing) {
    return <KeyForm ar={ar} state={d} onSaved={(n) => { setEditing(false); test.reset(); done(n) }} onCancel={key ? () => setEditing(false) : undefined} />
  }

  return (
    <div className="space-y-2" data-testid="personal-key">
      <div className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-2">
        <KeyRound size={14} className="shrink-0 text-brand-600" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-text-primary">{LABEL[key.provider] ?? key.provider} <Num className="text-text-muted">{key.key}</Num></p>
          {key.model && <p className="truncate text-xs text-text-muted"><Num>{key.model}</Num></p>}
        </div>
        <span data-testid="personal-key-state" className={`rounded-full px-2 py-0.5 text-xs font-semibold ${key.in_use ? 'bg-success-soft text-success' : 'bg-surface-secondary text-text-muted'}`}>
          {key.in_use ? (ar ? 'يرد عليك' : 'Answers you') : (ar ? 'متوقف' : 'Off')}
        </span>
        <Switch checked={key.enabled} disabled={toggle.isPending} onCheckedChange={(on) => toggle.mutate({ provider: key.provider, enabled: on })}
          ariaLabel={ar ? 'تشغيل مفتاحك' : 'Use your key'} testId="personal-key-switch" />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => test.mutate()} disabled={test.isPending} data-testid="personal-key-test" className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-text-secondary disabled:opacity-50">
          {test.isPending ? <Loader2 size={12} className="animate-spin" /> : (ar ? 'اختبار' : 'Test')}
        </button>
        <button type="button" onClick={() => setEditing(true)} data-testid="personal-key-change" className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-text-secondary">{ar ? 'تغيير' : 'Change'}</button>
        <button type="button" onClick={() => remove.mutate()} disabled={remove.isPending} aria-label={ar ? 'حذف مفتاحك' : 'Remove your key'} data-testid="personal-key-remove" className="rounded-lg border border-border px-2 py-1 text-text-muted hover:text-danger disabled:opacity-50"><Trash2 size={13} /></button>
        {test.data && <TestResult ar={ar} ok={test.data.ok} listed={test.data.model_listed} />}
      </div>
      {(toggle.isError || remove.isError || test.isError) && <p role="alert" className="text-xs text-danger">{toApiError(toggle.error ?? remove.error ?? test.error).message}</p>}
    </div>
  )
}

function TestResult({ ar, ok, listed }: { ar: boolean; ok: boolean; listed: boolean | null }) {
  const good = ok && listed !== false
  const text = !ok ? (ar ? 'المفتاح مرفوض' : 'Key refused') : listed === false ? (ar ? 'النموذج غير متاح' : 'Model not served') : (ar ? 'يعمل' : 'Works')
  return (
    <span data-testid="personal-key-result" className={`inline-flex items-center gap-1 text-xs font-semibold ${good ? 'text-success' : 'text-danger'}`}>
      {good ? <CheckCircle2 size={13} aria-hidden /> : <XCircle size={13} aria-hidden />}{text}
    </span>
  )
}

function KeyForm({ ar, state, onSaved, onCancel }: { ar: boolean; state: MyAiKeyState; onSaved: (d: MyAiKeyState) => void; onCancel?: () => void }) {
  const [provider, setProvider] = useState(state.key?.provider ?? 'openai')
  const [secret, setSecret] = useState('')
  const [model, setModel] = useState(state.key?.model ?? '')
  const save = useMutation({ meta: { feedback: 'none' }, mutationFn: saveMyAiKey, onSuccess: onSaved })
  const sameProvider = state.key?.provider === provider
  const needsModel = state.needs_model.includes(provider)
  const ready = (secret.trim().length >= 20 || sameProvider) && (!needsModel || model.trim() !== '')

  return (
    <form className="space-y-2" data-testid="personal-key-form" onSubmit={(e) => {
      e.preventDefault()
      if (ready) save.mutate({ provider, ...(secret.trim() !== '' ? { secret: secret.trim() } : {}), model: model.trim() === '' ? null : model.trim(), enabled: true })
    }}>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={ar ? 'المزوّد' : 'Provider'}>
        {state.providers.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={provider === p} onClick={() => setProvider(p)} data-testid={`personal-key-provider-${p}`}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${provider === p ? 'bg-brand-600 text-white' : 'border border-border text-text-secondary'}`}>
            {LABEL[p] ?? p}
          </button>
        ))}
      </div>
      <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} dir="ltr" data-testid="personal-key-secret"
        placeholder={sameProvider ? (state.key?.key ?? '') : (ar ? 'الصق المفتاح' : 'Paste the key')} aria-label={ar ? 'المفتاح' : 'Key'}
        className="h-8 w-full rounded-lg border border-border bg-surface px-2 text-xs" {...secretFieldProps('personal-ai-key')} />
      <input type="text" value={model} onChange={(e) => setModel(e.target.value)} dir="ltr" data-testid="personal-key-model"
        placeholder={`${ar ? 'اسم النموذج' : 'Model'} · ${MODEL_HINT[provider] ?? ''}`} aria-label={ar ? 'اسم النموذج' : 'Model'}
        className="h-8 w-full rounded-lg border border-border bg-surface px-2 text-xs" {...plainFieldProps('personal-ai-model')} />
      <div className="flex items-center gap-1.5">
        <button type="submit" disabled={!ready || save.isPending} data-testid="personal-key-save" className="rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{ar ? 'حفظ' : 'Save'}</button>
        {onCancel && <button type="button" onClick={onCancel} className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-text-secondary">{ar ? 'إلغاء' : 'Cancel'}</button>}
      </div>
      <p className="text-xs text-text-muted">{ar ? 'يرد عليك بمفتاحك في كل مساحة وعلى واتساب، ولا يستخدمه غيرك.' : 'Answers you with your key in every workspace and on WhatsApp; nobody else uses it.'}</p>
      {save.isError && <p role="alert" className="text-xs text-danger">{toApiError(save.error).message}</p>}
    </form>
  )
}
