import { CheckCircle2, LogIn, ShieldCheck } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useUi } from '@/stores/ui'
import { signInAgainHref, useSessionEnded } from '@/stores/sessionEnded'

/**
 * SESSION-ENDED-001 — Owner 2026-12-22: a lapsed session showed red boxes asking to retry, one per panel, none of which could
 * work. One calm dialog instead, above every page: what happened, that nothing saved was touched, and one way back that lands
 * on the same page after signing in. It cannot be dismissed: every request behind it would be refused the same way.
 */
export function SessionEndedDialog() {
  const ended = useSessionEnded((s) => s.ended)
  const ar = useUi((s) => s.locale) === 'ar'
  if (!ended) return null

  const facts = ar
    ? ['أُنهيت الجلسة بأمان على هذا الجهاز', 'بياناتك المحفوظة في حسابك كما هي']
    : ['The session ended safely on this device', 'Everything saved in your account is as it was']

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]" role="presentation">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="session-ended-title"
        aria-describedby="session-ended-body"
        data-testid="session-ended"
        className="w-full max-w-[420px] rounded-3xl border border-border bg-surface p-6 text-center sm:p-7"
      >
        <span className="relative mx-auto flex h-16 w-16 items-center justify-center">
          <span className="absolute inset-0 animate-ping rounded-full bg-brand-500/15 motion-reduce:animate-none" aria-hidden />
          <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-brand-500/12 text-brand-600 ring-1 ring-brand-500/25">
            <ShieldCheck size={30} strokeWidth={1.8} aria-hidden />
          </span>
        </span>
        <h2 id="session-ended-title" className="mt-4 font-heading text-lg font-extrabold text-text-primary">
          {ar ? 'انتهت جلستك لحماية حسابك' : 'Your session ended to protect your account'}
        </h2>
        <p id="session-ended-body" className="mt-2 text-sm leading-7 text-text-secondary">
          {ar
            ? 'تنتهي الجلسة تلقائيًا بعد فترة دون استخدام أو عند تغيير بيانات الدخول. سجّل دخولك وترجع لنفس الصفحة.'
            : 'A session ends by itself after a while without use, or when sign-in details change. Sign in and you return to this same page.'}
        </p>
        <ul className="mt-4 space-y-1.5 rounded-2xl bg-surface-secondary px-4 py-3 text-start">
          {facts.map((f) => (
            <li key={f} className="flex items-center gap-2 text-xs font-semibold text-text-primary">
              <CheckCircle2 size={15} className="shrink-0 text-brand-600" aria-hidden /> {f}
            </li>
          ))}
        </ul>
        <a
          href={signInAgainHref()}
          data-testid="session-ended-sign-in"
          className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-sm font-bold text-white hover:bg-brand-700"
        >
          <LogIn size={17} aria-hidden /> {ar ? 'سجّل الدخول من جديد' : 'Sign in again'}
        </a>
      </div>
    </div>,
    document.body,
  )
}
