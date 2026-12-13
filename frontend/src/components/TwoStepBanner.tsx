import { ShieldAlert } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'

/** TWO-STEP-WORKSPACE-REQUIRE-001 — the date while there is still time, and the way out once there is not. */
export function TwoStepBanner() {
  const notice = useAuth((s) => s.user?.account?.two_step)
  const ar = useUi((s) => s.locale) === 'ar'
  const root = useLocation().pathname.split('/')[1]
  if (!notice) return null

  const day = notice.deadline.slice(0, 10)

  return (
    <div role="status" data-testid="two-step-banner" data-held={notice.held} className="flex flex-wrap items-center justify-center gap-2 border-b border-warning/30 bg-warning/10 px-4 py-1.5 text-xs font-semibold text-text-primary">
      <ShieldAlert size={14} aria-hidden className="shrink-0 text-warning" />
      <span>{notice.held ? (ar ? 'فعّل التحقق بخطوتين لتتابع' : 'Turn on two-step verification to continue') : (ar ? `التحقق بخطوتين مطلوب قبل ${day}` : `Two-step verification required before ${day}`)}</span>
      <Link to={`/${root}/account/security`} className="font-bold text-brand-600 hover:underline">{ar ? 'تفعيل' : 'Turn on'}</Link>
    </div>
  )
}
