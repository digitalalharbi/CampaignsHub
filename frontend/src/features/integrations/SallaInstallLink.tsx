import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ExternalLink, MailCheck, RotateCcw } from 'lucide-react'
import { findSallaInstall, verifySallaInstall, type SallaInstallAnswer } from '@/features/commerce/api'
import { LinkSuccess } from './LinkSuccess'
import { LinkSteps } from './ProjectLinkFlow'
import { ProjectSourcePicker } from './ProjectSourcePicker'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { ProviderMark } from '@/components/ProviderMark'
import { toApiError, type ApiError } from '@/lib/api/client'
import { platformLabel } from '@/lib/platforms'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

/**
 * SALLA-EASY-LINK-001 (Owner 2026-12-21) — linking a Salla store when the app runs in Salla's «easy mode».
 *
 *     منصة → متجر (رابطه أو رقمه، ثم الرمز إن لزم) → تم
 *
 * Easy mode has no Salla sign-in page to send the browser to: the store's tokens reached us when the app was installed. So
 * the store is NAMED here, and the server links it at once when the person Salla says installed the app is the reader, or
 * mails a six-digit code to that address. The project never changes, and the end is the same «تم» every link ends on.
 */
export function SallaInstallLink({ projectId, projectName, installUrl, onClose, onReturn }: {
  projectId: string
  projectName: string | null
  /** The app's page in Salla's app store, when it is listed. */
  installUrl: string | null
  onClose: () => void
  onReturn: () => void
}) {
  const ar = useUi((s) => s.locale) === 'ar'
  const qc = useQueryClient()
  const Arrow = ar ? ArrowLeft : ArrowRight

  const [store, setStore] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState<Extract<SallaInstallAnswer, { status: 'code_sent' }> | null>(null)
  const [linked, setLinked] = useState<string | null>(null)
  const [resume, setResume] = useState<string | null>(null)

  const done = (connectionId: string) => {
    void qc.invalidateQueries({ queryKey: ['project-bindings', projectId] })
    void qc.invalidateQueries({ queryKey: ['commerce-stores'] })
    void qc.invalidateQueries({ queryKey: ['project-link', projectId] })
    setLinked(connectionId)
  }
  // An install already taken into this project's connection whose store binding failed: finish it on the source step.
  const resumeFrom = (error: unknown) => {
    const id = toApiError(error).meta?.connection_id
    if (typeof id === 'string' && id !== '') setResume(id)
  }

  const find = useMutation({
    mutationFn: () => findSallaInstall(projectId, store.trim()),
    onSuccess: (answer) => {
      if (answer.status === 'linked') done(answer.connection_id)
      else { setSent(answer); setCode('') }
    },
    onError: resumeFrom,
  })
  const verify = useMutation({
    mutationFn: () => verifySallaInstall(projectId, sent?.verification ?? '', code.trim()),
    onSuccess: (answer) => done(answer.connection_id),
    onError: (error) => {
      resumeFrom(error)
      const status = toApiError(error).meta?.status
      // A spent code cannot be tried again: back to the store, where «التالي» asks for a new one.
      if (status === 'too_many' || status === 'expired') { setSent(null); setCode('') }
    },
  })

  if (resume !== null) {
    return <ProjectSourcePicker projectId={projectId} projectName={projectName} connection={{ id: resume, provider: 'salla', kind: 'commerce' }} onClose={onClose} onReturn={onReturn} />
  }

  const step = linked !== null ? 'done' : 'store'
  const refusal = sent === null ? (find.isError ? toApiError(find.error) : null) : (verify.isError ? toApiError(verify.error) : (find.isError ? toApiError(find.error) : null))
  const pending = find.isPending || verify.isPending
  const canFind = store.trim().length >= 2 && !pending
  const canVerify = /^\d{6}$/.test(code.trim()) && !pending

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" role="dialog" aria-modal="true" aria-labelledby="salla-install-title">
      <form
        className="flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-border bg-surface p-5"
        data-testid="salla-install-link"
        onSubmit={(e) => {
          e.preventDefault()
          if (sent === null && canFind) find.mutate()
          if (sent !== null && canVerify) verify.mutate()
        }}
      >
        <header className="flex items-center gap-3">
          <ProviderMark provider="salla" size={26} />
          <div className="min-w-0 flex-1">
            <h2 id="salla-install-title" className="truncate text-base font-bold text-text-primary">{platformLabel('salla', ar)}</h2>
            <p className="truncate text-xs text-text-secondary" data-testid="link-project">{projectName ?? '…'}</p>
          </div>
          {step !== 'done' && (
            <Button type="button" variant="ghost" onClick={onClose} data-testid="salla-install-cancel">{ar ? 'إلغاء' : 'Cancel'}</Button>
          )}
        </header>

        <LinkSteps steps={['platform', 'store', 'done']} current={step} ar={ar} />

        {step === 'done' && linked !== null ? (
          <LinkSuccess projectId={projectId} connectionId={linked} onReturn={onReturn} />
        ) : sent === null ? (
          <div className="flex flex-col gap-2" data-testid="salla-install-store">
            <label htmlFor="salla-install-store-input" className="text-sm font-bold text-text-primary">{ar ? 'رابط المتجر أو رقمه' : 'Store link or number'}</label>
            <Input
              id="salla-install-store-input"
              dir="ltr"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={store}
              onChange={(e) => setStore(e.target.value)}
              placeholder="salla.sa/your-store"
              data-testid="salla-install-store-input"
            />
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-secondary" data-testid="salla-install-hint">
              <span>{ar ? 'التطبيق مثبّت على المتجر من سلة' : 'The app is installed on the store from Salla'}</span>
              {installUrl !== null && installUrl !== '' && (
                <a href={installUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline" data-testid="salla-install-app">
                  {ar ? 'ثبّت التطبيق' : 'Install the app'} <ExternalLink size={12} aria-hidden />
                </a>
              )}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2" data-testid="salla-install-code">
            <p className="flex items-center gap-2 text-sm text-text-primary">
              <MailCheck size={16} className="shrink-0 text-brand-600" aria-hidden />
              <span>
                {ar ? 'أرسلنا رمزًا من 6 أرقام إلى ' : 'We sent a 6-digit code to '}
                <Num className="font-semibold" data-testid="salla-install-email">{sent.email}</Num>
              </span>
            </p>
            <p className="truncate text-xs text-text-secondary" data-testid="salla-install-store-name">{sent.store_name}</p>
            <Input
              dir="ltr"
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              aria-label={ar ? 'الرمز' : 'Code'}
              className="tnum text-center text-lg font-bold tracking-[0.5em]"
              data-testid="salla-install-code-input"
            />
            <Button type="button" variant="ghost" size="sm" className="self-start" disabled={pending} onClick={() => find.mutate()} data-testid="salla-install-resend">
              <RotateCcw size={14} aria-hidden /> {ar ? 'إرسال رمز جديد' : 'Send a new code'}
            </Button>
          </div>
        )}

        {refusal !== null && step !== 'done' && (
          <p role="alert" className="text-xs font-semibold text-danger" data-testid="salla-install-refused">{refusalText(refusal, ar)}</p>
        )}

        {step !== 'done' && (
          <footer className="flex items-center justify-between gap-2">
            <span />
            <Button type="submit" disabled={sent === null ? !canFind : !canVerify} loading={pending} data-testid="link-next">
              {sent === null ? (ar ? 'التالي' : 'Next') : (ar ? 'تحقق' : 'Verify')} <Arrow size={15} />
            </Button>
          </footer>
        )}
      </form>
    </div>
  )
}

/** One sentence per refusal, said in the reader's language from the server's one word; anything else keeps the server's text. */
export function refusalText(error: ApiError, ar: boolean): string {
  const status = typeof error.meta?.status === 'string' ? error.meta.status : ''
  const left = typeof error.meta?.attempts_left === 'number' ? error.meta.attempts_left : null
  switch (status) {
    case 'not_installed':
      return ar
        ? 'ما وصلنا تثبيت لهذا المتجر. ثبّت التطبيق أو أعد إرسال بيانات الربط من صفحة التطبيق في سلة، ثم حاول مرة ثانية.'
        : 'No install reached us for this store. Install the app, or resend the link data from the app page in Salla, then try again.'
    case 'identity_unknown':
      return ar
        ? 'سلة ما أوضحت من ثبّت التطبيق. أعد إرسال بيانات الربط من صفحة التطبيق في سلة، ثم حاول مرة ثانية.'
        : 'Salla did not say who installed the app. Resend the link data from the app page in Salla, then try again.'
    case 'elsewhere':
      return ar ? 'المتجر مربوط بمساحة عمل أخرى.' : 'This store is connected to another workspace.'
    case 'already_here':
      return ar ? 'المتجر مربوط في مساحة العمل هذي. اربطه بالمشروع من بطاقة المتجر.' : 'This store is already in this workspace. Link it to the project from its store card.'
    case 'project_elsewhere':
      return ar ? 'المتجر مرتبط بمشروع آخر.' : 'This store feeds another project.'
    case 'wrong_code':
      return ar
        ? `الرمز غير صحيح${left !== null ? `، باقي ${left.toLocaleString('en-US')} محاولات` : ''}.`
        : `This code is not right${left !== null ? `; ${left.toLocaleString('en-US')} tries left` : ''}.`
    case 'too_many':
    case 'expired':
      return ar ? 'انتهى الرمز. اضغط «التالي» لرمز جديد.' : 'The code has expired. Press «Next» for a new one.'
    case 'wait':
      return ar ? 'أرسلنا رمزًا قبل قليل. انتظر دقيقة ثم اطلب رمزًا جديدًا.' : 'A code was just sent. Wait a minute, then ask for a new one.'
    case 'mail_failed':
      return ar ? 'تعذّر إرسال الرمز. حاول بعد قليل.' : 'The code could not be sent. Try again shortly.'
    case 'unlisted':
      return ar ? 'سلة ما ردّت على هذا المتجر. حاول بعد قليل.' : 'Salla did not answer for this store. Try again shortly.'
    default:
      return error.message
  }
}
