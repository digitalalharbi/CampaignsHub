import { useState } from 'react'
import { InfoTip } from '@/components/fit/InfoTip'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Circle } from 'lucide-react'
import { closeMetaSaasTestWorkspace, createMetaSaasTestWorkspace, handOverMetaSaasTestWorkspace, reopenMetaSaasTestWorkspace, type MetaCandidateState, type MetaSaasJourneyStep, type MetaSaasTestWorkspaceState } from './api'
import { Button } from '@/components/ui/Button'
import { toApiError } from '@/lib/api/client'
import { Num } from '@/components/ui/Num'

/**
 * META-SAAS-APP-001 — the isolated workspace where the new Meta app is tried end to end before Meta approves it.
 *
 * Created here with a NEW login address the Owner owns; its password is set from the reset email, so nothing secret passes through
 * this page. The journey below is the server's reading of real rows in that workspace (a SaaS connection, discovered accounts, a
 * project binding, a sync, metrics, a report, a disconnect); a simulated test never ticks it.
 */
const COPY = {
  ar: {
    title: 'مساحة اختبار التطبيق الجديد',
    note: 'مساحة عمل جديدة ومعزولة عن كل العملاء، تربط عبر تطبيق المنصة الجديد فقط. لا يُنسخ إليها أي اتصال أو رمز أو حساب، ولا يُستخدم التطبيق الجديد في أي مساحة أخرى قبل اعتماد ميتا.',
    email: 'بريد دخول جديد لمساحة الاختبار (يصلك عليه رابط تعيين كلمة المرور)',
    create: 'إنشاء مساحة الاختبار', close: 'إغلاق مساحة الاختبار أمام التطبيق', reopen: 'إعادة فتح مساحة الاختبار للتطبيق',
    active: 'مفعّلة', inactive: 'مغلقة', login: 'الدخول', signIn: 'تسجيل الدخول إلى مساحة الاختبار',
    journey: 'رحلة الاختبار الفعلية',
    steps: {
      oauth: 'ربط عبر التطبيق الجديد (OAuth)', discovery: 'اكتشاف الحسابات الإعلانية', binding: 'ربط حساب بمشروع الاختبار',
      sync: 'مزامنة فعلية', metrics: 'وصول المقاييس', reports: 'إنشاء تقرير', disconnect: 'فصل الاتصال (بعد إعادة الربط)',
    } as Record<MetaSaasJourneyStep, string>,
    manual: 'إعادة الربط تُنفَّذ يدويًا: اربط مرة أخرى من صفحة التكاملات قبل الفصل، ويبقى الاتصال نفسه.',
    link: 'رابط تعيين كلمة المرور (يُعرض مرة واحدة، صالح لساعة ولاستخدام واحد). افتحه في نافذة خاصة وعيّن كلمة المرور، ثم سجّل الدخول ببريد مساحة الاختبار:',
    handOver: 'تغيير بريد الدخول لمساحة الاختبار', handOverNote: 'يُنشأ دخول جديد بهذا البريد ويُوقف دخول البريد الحالي على هذه المساحة فقط، وتبقى بياناتها وروابطها كما هي.', handOverDo: 'تغيير الدخول',
    errors: { test_workspace_exists: 'مساحة الاختبار موجودة بالفعل.', email_already_registered: 'هذا البريد مسجّل لحساب قائم؛ استخدم بريدًا جديدًا.', no_test_workspace: 'لا توجد مساحة اختبار.' } as Record<string, string>,
  },
  en: {
    title: 'New app test workspace',
    note: 'A new workspace, isolated from every customer, that connects through the new platform app only. No connection, token or account is copied into it, and the new app is used nowhere else before Meta approves it.',
    email: 'New login address for the test workspace (a password link is emailed to it)',
    create: 'Create the test workspace', close: 'Close the test workspace to the app', reopen: 'Reopen the test workspace to the app',
    active: 'Active', inactive: 'Closed', login: 'Login', signIn: 'Sign in to the test workspace',
    journey: 'Real test journey',
    steps: {
      oauth: 'Connect through the new app (OAuth)', discovery: 'Ad accounts discovered', binding: 'An account bound to the test project',
      sync: 'A real sync', metrics: 'Metrics arrived', reports: 'A report created', disconnect: 'Disconnected (after a reconnect)',
    } as Record<MetaSaasJourneyStep, string>,
    manual: 'Reconnect is done by hand: connect again from Integrations before disconnecting; it stays the same connection.',
    link: 'Set-password link (shown once, valid for one hour and one use). Open it in a private window, set the password, then sign in with the test workspace address:',
    handOver: 'Change the test workspace login', handOverNote: 'A new login is created with this address and the current one loses access to this workspace only; its data and connections stay as they are.', handOverDo: 'Change the login',
    errors: { test_workspace_exists: 'The test workspace already exists.', email_already_registered: 'That address already has an account; use a new one.', no_test_workspace: 'There is no test workspace.' } as Record<string, string>,
  },
}

const STEPS: MetaSaasJourneyStep[] = ['oauth', 'discovery', 'binding', 'sync', 'metrics', 'reports', 'disconnect']

export function MetaSaasTestWorkspace({ state, ar }: { state: MetaSaasTestWorkspaceState; ar: boolean }) {
  const c = COPY[ar ? 'ar' : 'en']
  const qc = useQueryClient()
  const onSuccess = (data: MetaCandidateState) => qc.setQueryData(['admin', 'meta-saas'], data)
  const [email, setEmail] = useState('')
  // Shown once, from the creation response only; a reload loses it on purpose (a new link needs «forgot password»).
  const [link, setLink] = useState<string | null>(null)
  const create = useMutation({ meta: { feedback: 'none' },
    mutationFn: () => createMetaSaasTestWorkspace(email.trim()),
    onSuccess: (data) => { setLink(data.set_password_link ?? null); onSuccess(data) },
  })
  const close = useMutation({ meta: { feedback: 'none' }, mutationFn: closeMetaSaasTestWorkspace, onSuccess })
  // META-SAAS-REOPEN-001 — a closed workspace can be opened again; closing never deleted its data.
  const reopen = useMutation({ meta: { feedback: 'none' }, mutationFn: reopenMetaSaasTestWorkspace, onSuccess })
  // META-SAAS-LOGIN-HANDOVER-001 — the Owner takes the login over from whoever created it; the new link is shown once, as at creation.
  const [newLogin, setNewLogin] = useState('')
  const handOver = useMutation({ meta: { feedback: 'none' },
    mutationFn: () => handOverMetaSaasTestWorkspace(newLogin.trim()),
    onSuccess: (data) => { setLink(data.set_password_link ?? null); setNewLogin(''); onSuccess(data) },
  })
  const error = create.error ?? close.error ?? reopen.error ?? handOver.error
  const code = error ? (toApiError(error).errors?.email?.[0] ?? null) : null

  return (
    <section data-testid="meta-saas-test-workspace" className="rounded-2xl border border-border bg-surface p-5">
      <h2 className="flex items-center gap-1 font-heading text-sm font-bold text-text-primary">{c.title}<InfoTip label={c.title} text={c.note} /></h2>

      {!state.exists ? (
        <form className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            <span className="font-semibold text-text-primary">{c.email}</span>
            <input
              data-testid="meta-saas-test-workspace-email"
              type="email"
              required
              dir="ltr"
              autoComplete="off"
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <Button data-testid="meta-saas-test-workspace-create" type="submit" loading={create.isPending} disabled={email.trim() === ''}>{c.create}</Button>
        </form>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-sm text-text-primary" data-testid="meta-saas-test-workspace-status">
            <b>{state.active ? c.active : c.inactive}</b>
            {state.login_email && <span className="ms-2 text-xs text-text-secondary">{c.login}: <Num>{state.login_email}</Num></span>}
          </p>
          {link && (
            <div data-testid="meta-saas-test-workspace-link" role="status" className="rounded-xl bg-[var(--warning-background)] px-4 py-3 text-xs text-text-primary">
              <p>{c.link}</p>
              <p className="mt-1 break-all font-mono" dir="ltr">{link}</p>
            </div>
          )}
          <ol className="grid gap-1.5" data-testid="meta-saas-test-journey" aria-label={c.journey}>
            {STEPS.map((step) => {
              const done = state.steps[step] === true
              return (
                <li key={step} data-testid={`meta-saas-journey-${step}`} data-done={done} className="flex items-center gap-2 text-sm">
                  {done ? <CheckCircle2 size={16} className="text-success" aria-hidden /> : <Circle size={16} className="text-text-muted" aria-hidden />}
                  <span className={done ? 'text-text-primary' : 'text-text-secondary'}>{c.steps[step]}</span>
                </li>
              )
            })}
          </ol>
          <p className="text-xs text-text-muted">{c.manual}</p>
          <form className="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-end" data-testid="meta-saas-test-workspace-handover" onSubmit={(e) => { e.preventDefault(); handOver.mutate() }}>
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
              <span className="font-semibold text-text-primary">{c.handOver}</span>
              <span className="text-xs text-text-secondary">{c.handOverNote}</span>
              <input data-testid="meta-saas-test-workspace-handover-email" type="email" required dir="ltr" autoComplete="off" className="rounded-lg border border-border bg-surface px-3 py-2 text-sm" value={newLogin} onChange={(e) => setNewLogin(e.target.value)} />
            </label>
            <Button data-testid="meta-saas-test-workspace-handover-submit" type="submit" variant="secondary" loading={handOver.isPending} disabled={newLogin.trim() === ''}>{c.handOverDo}</Button>
          </form>
          <div className="flex flex-wrap gap-2">
            <a href="/login" target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg border border-border px-3 py-2 text-sm font-semibold text-brand-700">{c.signIn}</a>
            {state.active && <Button data-testid="meta-saas-test-workspace-close" variant="secondary" loading={close.isPending} onClick={() => close.mutate()}>{c.close}</Button>}
            {!state.active && <Button data-testid="meta-saas-test-workspace-reopen" loading={reopen.isPending} onClick={() => reopen.mutate()}>{c.reopen}</Button>}
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-danger">{code && c.errors[code] ? c.errors[code] : toApiError(error).message}</p>}
    </section>
  )
}
