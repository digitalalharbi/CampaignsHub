import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, ChevronLeft, ChevronRight, KeyRound, LaptopMinimal, ShieldCheck, Smartphone, Timer } from 'lucide-react'
import { useSecurityActions, useSecurityActivity, useSecurityPolicy, type SecurityPolicy } from '../api'
import { Button } from '@/components/ui/Button'
import { Switch } from '@/components/ui/Switch'
import { Alert } from '@/components/ui/Alert'
import { Skeleton } from '@/components/ui/States'
import { fmtDateTime } from '@/lib/datetime'
import { usePortalPath } from '@/app/portalPath'
import { useUi } from '@/stores/ui'
import { ChipPicker } from '../access/AreaControls'
import { days as countedDays, hours as countedHours, minutes as countedMinutes } from '@/lib/counted'

/**
 * SETTINGS-SECURITY-002 (Owner 2026-12-25: «الاعدادات … بدائية») — the workspace's security, and only the workspace's.
 *
 * The tab mixed three things: this person's own password, their own two-step and their own sign-ins, beside the
 * workspace's policy. The personal three already have their pages under the account (`/account/password`,
 * `/account/security`, where the sessions can also be ended); here they are one card that says the person's state and
 * takes them there. The policy is chips — how long an idle session lasts — and two switches, saved together.
 */
/*
 * Up to two hours: the server's own session ends after 120 idle minutes (`SESSION_LIFETIME`), so a longer choice would
 * promise what no session keeps. The failed sign-in alert is not offered: nothing sends it today, and the mail it needs
 * is a change to the approved security mail (the Owner's call). Its stored value is sent back unchanged.
 */
const TIMEOUTS = [15, 30, 60, 120] as const

export function timeoutLabel(minutes: number, ar: boolean): string {
  const locale = ar ? 'ar' : 'en'
  if (minutes < 60) return countedMinutes(minutes, locale)
  if (minutes < 1440) return countedHours(minutes / 60, locale)

  return countedDays(minutes / 1440, locale)
}

const isPhone = (agent: string | null) => /iphone|android|mobile/i.test(agent ?? '')
const browserOf = (agent: string | null): string => {
  const a = agent ?? ''
  if (/edg\//i.test(a)) return 'Edge'
  if (/chrome\//i.test(a)) return 'Chrome'
  if (/firefox\//i.test(a)) return 'Firefox'
  if (/safari\//i.test(a)) return 'Safari'
  return a === '' ? '—' : a.split(/[ /]/)[0]
}

export function SecurityTab() {
  const ar = useUi((u) => u.locale) === 'ar'
  const go = usePortalPath()
  const activity = useSecurityActivity()
  const policyQ = useSecurityPolicy()
  const a = useSecurityActions()
  const [policy, setPolicy] = useState<SecurityPolicy | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => { if (policyQ.data) setPolicy(policyQ.data.policy) }, [policyQ.data])

  const dirty = policy !== null && policyQ.data !== undefined && JSON.stringify(policy) !== JSON.stringify(policyQ.data.policy)
  const timeouts: number[] = policy && !(TIMEOUTS as readonly number[]).includes(policy.session_timeout_minutes) ? [...TIMEOUTS, policy.session_timeout_minutes].sort((x, y) => x - y) : [...TIMEOUTS]
  const last = activity.data?.history.find((h) => h.action === 'user.login') ?? null
  const twoStep = activity.data?.two_factor_enabled ?? false
  const Arrow = ar ? ChevronLeft : ChevronRight
  const edit = (next: SecurityPolicy) => { setSaved(false); setPolicy(next) }

  return (
    <div className="grid gap-3" data-testid="security-settings">
      <section className="rounded-2xl border border-border bg-surface p-4" data-testid="security-policy">
        <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-text-primary">
          <span className="flex size-7 items-center justify-center rounded-lg bg-brand-primary-soft text-brand-600"><ShieldCheck size={15} aria-hidden /></span>
          {ar ? 'سياسة الأمان لمساحة العمل' : 'Workspace security policy'}
        </h2>
        {policyQ.isLoading || policy === null ? <Skeleton className="h-28" /> : (
          <div className="grid gap-3">
            <div className="grid min-w-0 gap-1.5 md:grid-cols-[12rem_minmax(0,1fr)] md:items-center">
              <span className="flex items-center gap-1.5 text-sm font-medium text-text-primary"><Timer size={14} className="text-text-muted" aria-hidden />{ar ? 'تنتهي الجلسة الخاملة بعد' : 'An idle session ends after'}</span>
              <ChipPicker testId="security-timeout" label={ar ? 'مهلة الجلسة' : 'Session timeout'} value={String(policy.session_timeout_minutes)}
                onChange={(v) => edit({ ...policy, session_timeout_minutes: Number(v) })}
                options={timeouts.map((m) => ({ value: String(m), label: timeoutLabel(m, ar) }))} />
            </div>
            <div className="grid gap-2">
              <Toggle icon={BellRing} testid="security-alert-device" title={ar ? 'تنبيه عند الدخول من جهاز جديد' : 'Alert on a sign-in from a new device'}
                checked={policy.alert_new_device} onChange={(v) => edit({ ...policy, alert_new_device: v })} />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {saved && !dirty && <span role="status" className="text-xs text-success" data-testid="security-saved">{ar ? 'حُفظت السياسة' : 'Policy saved'}</span>}
              {a.savePolicy.isError && <Alert severity="danger" title={ar ? 'تعذّر الحفظ' : 'Could not save'} />}
              <Button onClick={() => a.savePolicy.mutateAsync(policy).then(() => setSaved(true))} disabled={!dirty || a.savePolicy.isPending} data-testid="security-save">{ar ? 'حفظ السياسة' : 'Save the policy'}</Button>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-surface p-4" data-testid="security-mine">
        <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-text-primary">
          <span className="flex size-7 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary"><KeyRound size={15} aria-hidden /></span>
          {ar ? 'حسابك' : 'Your account'}
        </h2>
        <div className="grid gap-2 lg:grid-cols-3">
          <div className={`flex items-center gap-2 rounded-xl px-3 py-2 ${twoStep ? 'bg-success-soft' : 'bg-[var(--warning-background)]'}`} data-testid="security-two-step" data-on={twoStep ? 'true' : 'false'}>
            <ShieldCheck size={16} className={twoStep ? 'text-success' : 'text-warning'} aria-hidden />
            <span className="text-sm font-semibold text-text-primary">{twoStep ? (ar ? 'التحقق بخطوتين مفعّل' : 'Two-step is on') : (ar ? 'التحقق بخطوتين غير مفعّل' : 'Two-step is off')}</span>
          </div>
          <div className="flex min-w-0 items-center gap-2 rounded-xl bg-surface-secondary/50 px-3 py-2" data-testid="security-last-sign-in">
            {last && isPhone(last.user_agent) ? <Smartphone size={16} className="shrink-0 text-text-muted" aria-hidden /> : <LaptopMinimal size={16} className="shrink-0 text-text-muted" aria-hidden />}
            <span className="min-w-0 truncate text-sm text-text-secondary">
              {activity.isLoading ? '…' : last ? `${ar ? 'آخر دخول' : 'Last sign-in'}: ${browserOf(last.user_agent)} · ${last.at ? fmtDateTime(last.at) : '—'}` : (ar ? 'لا دخول مسجّل' : 'No sign-in recorded')}
            </span>
          </div>
          <div className="flex gap-2">
            <Link to={go('/account/security')} data-testid="security-go-account" className="flex flex-1 items-center justify-between gap-1 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-text-primary hover:bg-surface-hover">
              {ar ? 'التحقق والجلسات' : 'Two-step and sessions'}<Arrow size={15} className="text-text-muted" aria-hidden />
            </Link>
            <Link to={go('/account/password')} data-testid="security-go-password" className="flex flex-1 items-center justify-between gap-1 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-text-primary hover:bg-surface-hover">
              {ar ? 'كلمة المرور' : 'Password'}<Arrow size={15} className="text-text-muted" aria-hidden />
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}

function Toggle({ icon: Icon, title, checked, onChange, testid }: { icon: typeof BellRing; title: string; checked: boolean; onChange: (v: boolean) => void; testid: string }) {
  return (
    <div className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${checked ? 'border-brand-500/40 bg-brand-primary-soft/30' : 'border-border'}`} data-testid={testid} data-on={checked ? 'true' : 'false'}>
      <Icon size={16} className={checked ? 'text-brand-600' : 'text-text-muted'} aria-hidden />
      <span className="min-w-0 flex-1 text-sm font-semibold text-text-primary">{title}</span>
      <Switch checked={checked} onCheckedChange={onChange} ariaLabel={title} testId={`${testid}-switch`} />
    </div>
  )
}
