import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BadgeCheck, Clock, CreditCard, Loader2, MailCheck, RefreshCw, ShieldAlert, ShieldCheck, Smartphone,
} from 'lucide-react'
import {
  fetchPaymentProviders, fetchQuote, fetchRegistration, forgetRegistration, recallRegistration,
  rememberRegistration, resendRegistrationChallenge, startCheckout, verifyRegistrationEmail,
  verifyRegistrationMobile,
  type CheckoutResult, type RegistrationEnvelope, type RegistrationState, type RegistrationStatus,
  type VerificationIssued,
} from './api'
import { CommitmentDisclosure } from './CommitmentDisclosure'
import { AuthShell } from '@/features/auth/AuthShell'
import { Button } from '@/components/ui/Button'
import { OtpField } from '@/features/auth/OtpField'
import { toApiError } from '@/lib/api/client'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { formatPeriodRange } from '@/lib/period/formatPeriodLabel'
import { Num } from '@/components/ui/Num'

/**
 * Where an applicant stands, at every point before they have an account (SIGNUP-002).
 *
 * The failure this page exists to prevent is "I signed up and nothing happened". Registration can
 * now stop at verification, at a review queue or at a payment, and each of those is a real place to
 * be — so each has a screen that says what it is and, crucially, whether the applicant is expected
 * to do anything. When the answer is no, this page says so plainly instead of inventing a button.
 *
 * It is reachable without a session, because an applicant has none. The registration id in the URL
 * is what identifies the application; it is also kept locally so closing the tab is recoverable.
 */

const COPY = {
  ar: {
    title: 'حالة طلب التسجيل',
    checking: 'جارٍ التحقق…',
    verifying: 'جارٍ تأكيد بريدك…',
    notFound: 'لم نعثر على طلب تسجيل. ابدأ من صفحة إنشاء الحساب.',
    lookupFailed: 'تعذّر قراءة حالة الطلب. لم يتغيّر شيء في طلبك؛ المشكلة في قراءته الآن.',
    startOver: 'إنشاء حساب',
    awaitingProvider: 'لم يُفعَّل مزوّد الإرسال بعد (بانتظار بيانات الاعتماد)، لذلك لم تُرسل الرسالة فعليًا. استخدم زر التطوير أدناه مؤقتًا.',
    codeSent: 'أرسلنا رمز تحقق برسالة نصية إلى رقم جوالك.',
    linkSent: 'أرسلنا رابط التأكيد إلى بريدك الإلكتروني.',
    discounted: (percent: number, from: string, to: string) => `اعتُمد طلبك بخصم ${percent}% على الفترة الأولى: ${from} ← ${to}. يُفعَّل الحساب بعد تأكيد سداد المبلغ المتبقي.`,
    complimentary: 'اعتُمد طلبك بدخول مباشر دون دفع، وحسابك نشط بلا تاريخ انتهاء. لم يُخصم أي مبلغ.',
    waived: (date: string, renewal: string) => `اعتُمد طلبك بإعفاء من رسوم الفترة الأولى، وحسابك نشط. لم يُخصم أي مبلغ. ينتهي الإعفاء في ${date}، ثم يصبح الاشتراك مستحقًا بقيمة ${renewal}.`,
    trial: (date: string, renewal: string) => `حسابك نشط بفترة تجربة تنتهي في ${date}. لا خصم تلقائي، وبعدها يصبح الدفع مستحقًا بقيمة ${renewal}.`,
    sendLimit: 'لم تُرسل الرسالة: بلغ الإرسال حده الحالي. حاول لاحقًا أو تواصل معنا، ولن يتأثر طلبك.',
    deliveryFailed: 'تعذّر إرسال الرمز. تأكد أن رقم الجوال صحيح ومكتوب بالصيغة الدولية (مثل +9665XXXXXXXX)، ثم حاول مرة أخرى بعد انتهاء المهلة. إن استمرت المشكلة تواصل معنا على info@campaignshub.io.',
    devVerify: 'تأكيد الآن (تطوير)',
    devCode: 'رمز التطوير',
    resendEmail: 'إعادة إرسال رابط التأكيد',
    resendCode: 'إرسال رمز جديد',
    codeLabel: 'رمز التحقق المرسل إلى جوالك',
    submitCode: 'تأكيد الرمز',
    waitingOnUs: 'لا يوجد إجراء مطلوب منك الآن. سنبلغك فور اكتمال المراجعة.',
    payNow: 'إتمام الدفع',
    paymentSoon: 'بوابة الدفع غير مهيأة بعد (بانتظار بيانات الاعتماد). لن تُفعَّل مساحة العمل إلا بعد تأكيد الدفع من المزوّد.',
    paymentRule: 'لن تُفعَّل مساحة العمل بمجرد رجوعك من صفحة الدفع، بل بعد تأكيد المزوّد للعملية.',
    sandboxNote: 'وضع تجريبي (Sandbox): لا تتحرك أي أموال حقيقية. المسار كامل — يُوقَّع الحدث ويُتحقق منه ويُفعَّل الحساب — لكن هذه ليست عملية دفع فعلية.',
    payAmount: 'المبلغ المستحق الآن',
    trialRefused: 'لا يمكن بدء تجربة جديدة: سبق استخدام تجربة بهذه البيانات.',
    provider: 'مزوّد الدفع',
    goToWorkspace: 'الانتقال إلى مساحة العمل',
    signIn: 'تسجيل الدخول',
    checkAgain: 'تحديث الحالة',
    steps: 'مراحل التفعيل',
    stepEmail: 'تأكيد البريد',
    stepMobile: 'تأكيد الجوال',
    stepApproval: 'مراجعة الطلب',
    stepPayment: 'الدفع',
    stepActive: 'تفعيل مساحة العمل',
  },
  en: {
    title: 'Registration status',
    checking: 'Checking…',
    verifying: 'Confirming your email…',
    notFound: 'We could not find a registration. Start from the sign-up page.',
    lookupFailed: 'We could not read the status of your application. Nothing about it has changed — reading it just now is what failed.',
    startOver: 'Create an account',
    awaitingProvider: 'No delivery provider is configured yet (awaiting credentials), so the message was not actually sent. Use the dev button below for now.',
    codeSent: 'We sent a verification code by SMS to your mobile number.',
    linkSent: 'We sent the confirmation link to your email address.',
    discounted: (percent: number, from: string, to: string) => `Approved with ${percent}% off the first period: ${formatPeriodRange(from, to, 'en')}. The account activates once the remainder is confirmed.`,
    complimentary: 'Approved with direct entry and no payment. Your account is active with no end date, and nothing was charged.',
    waived: (date: string, renewal: string) => `Approved with the first period's fee waived, and your account is active. Nothing was charged. The waiver ends on ${date}, then the subscription is due at ${renewal}.`,
    trial: (date: string, renewal: string) => `Your account is active on a trial ending ${date}. Nothing is charged automatically, and after it ${renewal} is due.`,
    sendLimit: 'The message was not sent: the sending limit has been reached. Try again later or contact us. Your application is not affected.',
    deliveryFailed: 'We could not send the code. Check that your mobile number is correct and in international format (e.g. +9665XXXXXXXX), then try again after the cooldown. If it keeps failing, contact us at info@campaignshub.io.',
    devVerify: 'Verify now (dev)',
    devCode: 'Dev code',
    resendEmail: 'Resend the confirmation link',
    resendCode: 'Send a new code',
    codeLabel: 'The code we sent to your mobile',
    submitCode: 'Confirm code',
    waitingOnUs: 'There is nothing for you to do right now. We will let you know as soon as the review is complete.',
    payNow: 'Complete payment',
    paymentSoon: 'No payment gateway is configured yet (awaiting credentials). The account is activated only once the provider confirms the payment.',
    paymentRule: 'Returning from the payment page does not activate the account — the provider confirming the charge does.',
    sandboxNote: 'Sandbox mode: no real money moves. The whole path runs — the event is signed, verified and the account activated — but this is not a real payment.',
    payAmount: 'Due now',
    trialRefused: 'A new trial cannot be started: one has already been used with these details.',
    provider: 'Payment provider',
    goToWorkspace: 'Go to your workspace',
    signIn: 'Sign in',
    checkAgain: 'Refresh status',
    steps: 'Activation steps',
    stepEmail: 'Email confirmed',
    stepMobile: 'Mobile confirmed',
    stepApproval: 'Application reviewed',
    stepPayment: 'Payment',
    stepActive: 'Account active',
  },
} as const

/** The icon and tone for each state — a rejected application must not look like a pending one. */
const TONE: Record<RegistrationState, { Icon: typeof MailCheck; tone: 'wait' | 'act' | 'good' | 'bad' }> = {
  draft: { Icon: Clock, tone: 'wait' },
  email_verification_required: { Icon: MailCheck, tone: 'act' },
  mobile_verification_required: { Icon: Smartphone, tone: 'act' },
  pending_approval: { Icon: Clock, tone: 'wait' },
  approved_awaiting_payment: { Icon: CreditCard, tone: 'act' },
  payment_pending: { Icon: Clock, tone: 'wait' },
  active: { Icon: BadgeCheck, tone: 'good' },
  past_due: { Icon: CreditCard, tone: 'act' },
  suspended: { Icon: ShieldAlert, tone: 'bad' },
  rejected: { Icon: ShieldAlert, tone: 'bad' },
  cancelled: { Icon: ShieldAlert, tone: 'bad' },
  expired: { Icon: ShieldAlert, tone: 'bad' },
}

const TONE_CLASS = {
  wait: 'bg-surface-secondary text-text-secondary',
  act: 'bg-brand-primary-soft text-brand-600',
  good: 'bg-[var(--positive-background)] text-[var(--positive-foreground)]',
  bad: 'bg-[var(--negative-background)] text-danger',
} as const

export function AccountStatusPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const c = COPY[ar ? 'ar' : 'en']
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const setUser = useAuth((s) => s.setUser)
  const [params] = useSearchParams()

  const token = params.get('token')
  const id = params.get('request') ?? recallRegistration()

  /*
   * What the sign-up form was handed a moment ago, carried through the navigation rather than
   * re-fetched — the status endpoint answers with the application, not with the challenge that was
   * issued alongside it, and asking again would not bring the challenge back.
   */
  const handedOver = (useLocation().state as { envelope?: RegistrationEnvelope } | null)?.envelope

  // The freshest challenge we hold, so the dev link/code survives a resend without a reload.
  const [issued, setIssued] = useState<VerificationIssued | null>(handedOver?.verification ?? null)
  const [code, setCode] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (id) rememberRegistration(id) }, [id])

  const status = useQuery({
    queryKey: ['registration', id],
    queryFn: () => fetchRegistration(id as string),
    enabled: Boolean(id) && !token,
    initialData: handedOver?.registration.id === id ? handedOver : undefined,
  })

  /**
   * Adopt whatever a mutation just told us, rather than re-fetching to find out.
   *
   * Every one of these endpoints answers with the application's new state, so a follow-up request
   * would only be a second chance to disagree with it.
   */
  const adopt = (envelope: RegistrationEnvelope) => {
    queryClient.setQueryData(['registration', envelope.registration.id], envelope)
    if (envelope.verification) {
      setIssued(envelope.verification)
      setCooldown(envelope.verification.resend_after ?? 0)
    }
    setError(null)

    if (envelope.registration.provisioned) {
      forgetRegistration()
      if (envelope.user) {
        // The application became a workspace and the server opened a session with it. Straight in.
        setUser(envelope.user)
        navigate('/onboarding', { replace: true })
      }
    }
  }

  const failed = (e: unknown) => setError(toApiError(e).message)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((seconds) => Math.max(0, seconds - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  const verify = useMutation({ meta: { feedback: 'none' }, mutationFn: verifyRegistrationEmail, onSuccess: adopt, onError: failed })
  const resend = useMutation({ meta: { feedback: 'none' },
    mutationFn: (channel: 'email' | 'mobile') => resendRegistrationChallenge(id as string, channel),
    onSuccess: adopt,
    onError: failed,
  })
  const confirmCode = useMutation({ meta: { feedback: 'none' },
    mutationFn: (value: string) => verifyRegistrationMobile(id as string, value),
    onSuccess: adopt,
    onError: failed,
  })

  // Auto-verify when the page is opened from a confirmation link. Guarded against a second run:
  // the token is single-use, so firing it twice turns a success into "already used".
  const consumed = useRef(false)
  useEffect(() => {
    if (token && !consumed.current) { consumed.current = true; verify.mutate(token) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const envelope = (queryClient.getQueryData(['registration', id]) as RegistrationEnvelope | undefined) ?? status.data
  const reg = envelope?.registration
  const policy = envelope?.policy

  useEffect(() => {
    if (reg?.state === 'mobile_verification_required') {
      setCooldown((current) => Math.max(current, reg.mobile_resend_after ?? 0))
    }
  }, [reg?.state, reg?.mobile_resend_after])

  if (!id && !token) {
    return (
      <AuthShell>
        <div data-testid="registration-missing" className="flex flex-col items-center gap-4 text-center">
          <p className="text-sm text-text-secondary">{c.notFound}</p>
          <Link to="/register" className="font-semibold text-brand-600 hover:underline">{c.startOver}</Link>
        </div>
      </AuthShell>
    )
  }

  /*
   * A LOOKUP that failed is not a lookup still running.
   *
   * `error` above is set by the mutations only, so until this branch existed a failed QUERY left the
   * spinner turning with nothing beside it — for as long as the tab stayed open. That is the worst
   * available answer for this particular page, whose entire reason to exist is that «I signed up and
   * nothing happened» must never be what somebody is left with. An applicant sent here by a payment
   * gateway with a registration id we cannot read gets told so, and is offered the two doors that
   * actually lead somewhere: ask again, or start over.
   *
   * Deliberately NOT an automatic retry. The failure this branch first exposed was an address
   * pointing at the wrong installation entirely (see `e2e/env.ts`) — retrying would have re-asked
   * the wrong server, more often, and reported nothing.
   */
  if (!reg && status.isError) {
    return (
      <AuthShell>
        <div data-testid="registration-unavailable" className="flex flex-col items-center gap-4 py-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--negative-background)] text-danger">
            <ShieldAlert size={26} />
          </span>
          <p data-testid="registration-error" className="text-sm text-danger">
            {toApiError(status.error).message}
          </p>
          <p className="text-sm text-text-secondary">{c.lookupFailed}</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button data-testid="registration-refresh" onClick={() => void status.refetch()} variant="secondary">
              <RefreshCw size={15} /> {c.checkAgain}
            </Button>
            <Link to="/register" className="text-sm font-semibold text-brand-600 hover:underline">{c.startOver}</Link>
          </div>
        </div>
      </AuthShell>
    )
  }

  if (!reg) {
    return (
      <AuthShell>
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <Loader2 className="animate-spin text-brand-600" />
          <p className="text-sm text-text-secondary">{token ? c.verifying : c.checking}</p>
          {error && <p data-testid="registration-error" className="text-sm text-danger">{error}</p>}
        </div>
      </AuthShell>
    )
  }

  const { Icon, tone } = TONE[reg.state]
  const devLink = issued?.dev_link ?? null
  const devCode = issued?.dev_code ?? null
  const mobileDelivery = issued?.channel === 'mobile' ? issued.delivery_status : reg.mobile_delivery_status
  const emailDelivery = issued?.channel === 'email' ? issued.delivery_status : reg.email_delivery_status

  return (
    <AuthShell portal={reg.requested_portal === 'agency' ? 'agency' : 'default'}>
      <div data-testid="registration-status" data-state={reg.state} className="flex flex-col gap-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className={`flex h-14 w-14 items-center justify-center rounded-2xl ${TONE_CLASS[tone]}`}>
            <Icon size={26} />
          </span>
          <div>
            <h1 className="font-heading text-xl font-extrabold text-text-primary">{c.title}</h1>
            {/* The state in words, translated by the server — the browser does not own this vocabulary. */}
            <p data-testid="registration-label" className="mt-1 text-sm font-semibold text-text-primary">{reg.label}</p>
            <p className="mt-0.5 text-sm text-text-secondary" dir="ltr">{reg.email}</p>
          </div>
        </div>

        {/* The single thing to do next — rendered only when there IS one. */}
        {reg.next_step && (
          <p data-testid="registration-next-step" className="rounded-xl border border-border bg-surface-secondary px-4 py-3 text-center text-sm text-text-primary">
            {reg.next_step}
          </p>
        )}

        {/* …and its opposite, said out loud rather than left as an empty screen. */}
        {!reg.next_step && !reg.provisioned && (reg.state === 'pending_approval' || reg.state === 'payment_pending') && (
          <p data-testid="registration-waiting" className="rounded-xl border border-border bg-surface-secondary px-4 py-3 text-center text-sm text-text-secondary">
            {c.waitingOnUs}
          </p>
        )}

        {reg.reason && (
          <p data-testid="registration-reason" className="rounded-xl bg-[var(--negative-background)] px-4 py-3 text-sm text-danger">{reg.reason}</p>
        )}

        <CommercialNote reg={reg} copy={c} />

        <ActivationSteps reg={reg} policy={policy} copy={c} />

        {reg.state === 'email_verification_required' && (
          <div className="flex flex-col items-center gap-3">
            <p data-testid="registration-email-delivery" className="text-xs text-text-muted">
              {emailDelivery === 'sent' || emailDelivery === 'queued' || emailDelivery === 'pending'
                ? c.linkSent
                : emailDelivery === 'blocked_by_send_limit' ? c.sendLimit
                : emailDelivery === 'failed' ? c.deliveryFailed : c.awaitingProvider}
            </p>
            {devLink && (
              <a data-testid="registration-dev-verify" href={devLink} className="flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
                <ShieldCheck size={16} /> {c.devVerify}
              </a>
            )}
            <button
              data-testid="registration-resend-email"
              onClick={() => resend.mutate('email')}
              disabled={resend.isPending}
              className="flex items-center gap-1.5 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-text-secondary hover:text-text-primary disabled:opacity-60"
            >
              {resend.isPending ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} {c.resendEmail}
            </button>
          </div>
        )}

        {reg.state === 'mobile_verification_required' && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => { e.preventDefault(); confirmCode.mutate(code) }}
          >
            <p className="text-xs text-text-muted">
              {mobileDelivery === 'sent' || mobileDelivery === 'pending' || mobileDelivery === 'queued'
                ? c.codeSent
                : mobileDelivery === 'blocked_by_send_limit' ? c.sendLimit
                : mobileDelivery === 'failed' ? c.deliveryFailed : c.awaitingProvider}
            </p>
            {devCode && (
              <p data-testid="registration-dev-code" className="text-center text-sm text-text-secondary">
                {c.devCode}: <Num className="font-mono font-bold text-text-primary">{devCode}</Num>
              </p>
            )}
            <OtpField
              testId="registration-otp"
              label={c.codeLabel}
              value={code}
              onChange={setCode}
              onComplete={(value) => confirmCode.mutate(value)}
              disabled={confirmCode.isPending}
            />
            <Button type="submit" loading={confirmCode.isPending} size="lg">{c.submitCode}</Button>
            <button
              type="button"
              data-testid="registration-resend-code"
              onClick={() => resend.mutate('mobile')}
              disabled={resend.isPending || cooldown > 0}
              className="text-sm font-semibold text-brand-600 hover:underline disabled:opacity-60"
            >
              {cooldown > 0 ? `${c.resendCode} (${cooldown}s)` : c.resendCode}
            </button>
          </form>
        )}

        {reg.state === 'approved_awaiting_payment' && (
          <PaymentStep reg={reg} copy={c} ar={ar} onOpened={(r) => { if (r.checkout_url) window.location.href = r.checkout_url }} />
        )}

        {reg.provisioned && (
          <Link to="/login" className="text-center text-sm font-semibold text-brand-600 hover:underline">{c.signIn}</Link>
        )}

        {error && <p data-testid="registration-error" className="text-center text-sm text-danger">{error}</p>}

        {!reg.provisioned && (
          <button
            data-testid="registration-refresh"
            onClick={() => void status.refetch()}
            className="text-center text-xs font-semibold text-text-muted hover:text-text-secondary"
          >
            {c.checkAgain}
          </button>
        )}
      </div>
    </AuthShell>
  )
}

/**
 * Paying the fee this application owes (PAY-002).
 *
 * The button appears only when a gateway can actually take money. With none configured it says so and
 * offers nothing, because a pay button that cannot pay is the definition of a dead control — and the
 * rule that matters is stated either way: returning from a payment page is not what activates an
 * account.
 */
function PaymentStep({
  reg, copy, ar, onOpened,
}: {
  reg: RegistrationStatus
  copy: typeof COPY['en'] | typeof COPY['ar']
  ar: boolean
  onOpened: (result: CheckoutResult) => void
}) {
  const [result, setResult] = useState<CheckoutResult | null>(null)
  const [agreed, setAgreed] = useState(reg.commitment_agreed)
  const providers = useQuery({ queryKey: ['payment-providers'], queryFn: fetchPaymentProviders })

  /*
   * The terms are quoted by the SERVER, for the applicant's own plan and term — SUB-CONSENT-001.
   *
   * Not recomputed here from the plan list: the amount shown and the amount charged have to be one
   * statement, and the quote endpoint is the one that decides it.
   */
  const quote = useQuery({
    queryKey: ['plan-quote', reg.plan_code, reg.billing_interval],
    queryFn: () => fetchQuote(reg.plan_code!, reg.billing_interval ?? 'monthly'),
    enabled: reg.plan_code !== null,
  })

  // A discount in force is quoted by the server too, so the figure shown is the figure charged.
  const terms = reg.commercial?.quote ?? quote.data?.quote ?? null
  // A commitment nobody has agreed to blocks the charge — the server refuses it, so the button does.
  const blocked = terms !== null && terms.commitment_months > 0 && !agreed

  const checkout = useMutation({ meta: { feedback: 'none' },
    mutationFn: () => startCheckout(reg.id, agreed),
    onSuccess: (r) => { setResult(r); onOpened(r) },
  })

  // The PRIMARY gateway first (PAY-GATEWAY-CONSOLE-001): the first available one in the list is not where the charge opens.
  const live = providers.data?.providers.find((p) => p.available && p.is_default) ?? providers.data?.providers.find((p) => p.available)
  /*
   * Sandbox is said out loud, on the page where somebody is about to press Pay.
   *
   * The provider endpoint reports three states rather than two for exactly this moment: the button
   * below genuinely works and genuinely activates the account, and letting it sit under the same
   * wording a live gateway gets would be the clearest possible version of claiming a payment that
   * did not happen.
   */
  const sandbox = live?.status === 'sandbox'

  return (
    <div data-testid="registration-payment" className="flex flex-col items-center gap-3">
      {/* Said whether or not a gateway exists: it is the rule, not a consolation for a missing one. */}
      <p data-testid="registration-payment-rule" className="text-center text-xs text-text-muted">{copy.paymentRule}</p>

      {/* Shown BEFORE the button, because it is what the button agrees to. */}
      {terms && <CommitmentDisclosure quote={terms} ar={ar} agreed={agreed} onAgreedChange={setAgreed} />}

      {live ? (
        <>
          <Button
            data-testid="registration-pay"
            onClick={() => checkout.mutate()}
            loading={checkout.isPending}
            disabled={blocked}
            size="lg"
          >
            <CreditCard size={16} /> {copy.payNow}
          </Button>
          <p className="text-xs text-text-muted">{copy.provider}: {live.provider}</p>
          {sandbox && (
            <p data-testid="registration-payment-sandbox" className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-center text-sm text-text-primary">
              {copy.sandboxNote}
            </p>
          )}
        </>
      ) : (
        <p data-testid="registration-payment-note" className="rounded-xl border border-border bg-surface-secondary px-4 py-3 text-center text-sm text-text-secondary">
          {copy.paymentSoon}
        </p>
      )}

      {result?.status === 'refused' && (
        <p data-testid="registration-trial-refused" className="rounded-xl bg-[var(--negative-background)] px-4 py-3 text-center text-sm text-danger">
          {copy.trialRefused}
        </p>
      )}

      {result && result.status !== 'refused' && (
        <p data-testid="registration-payment-amount" className="text-sm text-text-secondary" dir="ltr">
          {copy.payAmount}: {result.payment.amount} {result.payment.currency}
        </p>
      )}
    </div>
  )
}

/** What was decided, in words, so an active account is never read as a paid one (SIGNUP-DECISION-001). */
function CommercialNote({ reg, copy }: { reg: RegistrationStatus; copy: typeof COPY['en'] | typeof COPY['ar'] }) {
  const t = reg.commercial
  if (!t) return null

  const withCurrency = (amount?: string) => `${amount ?? ''} ${t.currency ?? ''}`.trim()
  const text = t.outcome === 'approve_discount' && reg.state !== 'active'
    ? copy.discounted(t.discount_percent ?? 0, withCurrency(t.list_amount), withCurrency(t.amount_due))
    : t.outcome === 'approve_waiver' && reg.provisioned
      ? copy.waived(t.renewal_on ?? '', withCurrency(t.renewal_amount))
      : t.outcome === 'approve_trial' && reg.provisioned
        ? copy.trial(t.renewal_on ?? '', withCurrency(t.renewal_amount))
        : t.outcome === 'approve_complimentary' && reg.provisioned
          ? copy.complimentary
          : null

  return text === null ? null : (
    <p data-testid="registration-commercial" data-outcome={t.outcome} className="rounded-xl border border-border bg-surface-secondary px-4 py-3 text-center text-sm text-text-primary">{text}</p>
  )
}

/**
 * The whole journey, with the steps this particular plan actually requires.
 *
 * Showing a payment step to someone on a free plan would be as misleading as hiding one from someone
 * who owes money, so the list is built from the policy rather than being the same for everyone.
 */
function ActivationSteps({
  reg, policy, copy,
}: {
  reg: { email_verified: boolean; mobile_verified: boolean; state: RegistrationState; provisioned: boolean; commercial?: RegistrationStatus['commercial'] }
  policy?: { requires_email?: boolean; requires_mobile: boolean; requires_approval: boolean; requires_payment: boolean }
  copy: typeof COPY['en'] | typeof COPY['ar']
}) {
  const reached = (done: boolean) => (done ? 'text-[var(--positive-foreground)]' : 'text-text-muted')

  // A gate this application does not owe is no step at all. Never shown as done: nobody proved anything.
  const steps: Array<{ key: string; label: string; done: boolean }> = []
  if (policy?.requires_email !== false) steps.push({ key: 'email', label: copy.stepEmail, done: reg.email_verified })
  if (policy?.requires_mobile) steps.push({ key: 'mobile', label: copy.stepMobile, done: reg.mobile_verified })
  if (policy?.requires_approval) {
    steps.push({
      key: 'approval',
      label: copy.stepApproval,
      done: reg.provisioned || reg.state === 'approved_awaiting_payment' || reg.state === 'payment_pending',
    })
  }
  // A payment step ticked on a waived account would claim a payment. It is simply not on this journey.
  const noPayment = reg.commercial?.outcome === 'approve_waiver' || reg.commercial?.outcome === 'approve_trial' || reg.commercial?.outcome === 'approve_join_existing' || reg.commercial?.outcome === 'approve_complimentary'
  if (policy?.requires_payment && !noPayment) steps.push({ key: 'payment', label: copy.stepPayment, done: reg.provisioned })
  steps.push({ key: 'active', label: copy.stepActive, done: reg.provisioned })

  return (
    <ol data-testid="registration-steps" aria-label={copy.steps} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
      {steps.map((s) => (
        <li key={s.key} data-testid={`registration-step-${s.key}`} data-done={s.done} className="flex items-center gap-2 text-sm">
          <BadgeCheck size={16} className={`shrink-0 ${reached(s.done)}`} />
          <span className={s.done ? 'font-semibold text-text-primary' : 'text-text-secondary'}>{s.label}</span>
        </li>
      ))}
    </ol>
  )
}
