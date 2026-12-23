import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Building2, ClipboardList, Megaphone, ShieldCheck, Sparkles } from 'lucide-react'
import { CampaignsHubLogo } from '@/components/brand/CampaignsHubLogo'
import { AccessRecovery } from './AccessRecovery'
import type { Membership } from './memberships'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

export type DeniedPortal = 'app' | 'agency' | 'influencers' | 'portal'

/**
 * PORTAL-DENIED-001 — Owner 2026-12-22: «بوابة الوكالة غير متاحة لحسابك» read as a wall with two lines of
 * text. One card for every portal gate now, in the product's own identity:
 *
 *  - the logo on top, so the page says whose it is before it says no;
 *  - the portal's own mark and a title that names what the portal is for, not only that it is closed;
 *  - the account the person is signed in with, because the usual cause is simply the wrong account,
 *    and seeing it is what makes «sign in with another account» the obvious next step;
 *  - one line on how access is guarded: the membership, checked server-side, and the new-device alert.
 *
 * The exits stay `AccessRecovery` (ACCESS-EXIT-001): no gate may refuse without a way out.
 */
export function PortalDeniedCard({
  portal,
  testId,
  memberships,
}: {
  portal: DeniedPortal
  testId: string
  memberships: Membership[]
}) {
  const ar = useUi((s) => s.locale) === 'ar'
  const user = useAuth((s) => s.user)
  const isAdmin = user?.is_platform_admin === true
  const c = (ar ? COPY.ar : COPY.en)[portal]

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-5 py-10">
      <div className="w-full max-w-md">
        <div className="mb-5 flex justify-center">
          <CampaignsHubLogo locale={ar ? 'ar' : 'en'} variant="compact" size="md" href="/" />
        </div>
        <div data-testid={testId} className="rounded-2xl border border-border bg-surface p-7 text-center">
          <span
            className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-500/12 text-brand-600 ring-1 ring-brand-500/25"
            aria-hidden
          >
            {ICON[portal]}
          </span>
          <h1 className="mt-4 font-heading text-xl font-extrabold text-text-primary">{c.title}</h1>
          <p className="mt-2 text-sm leading-7 text-text-secondary">{c.body}</p>

          {user?.email ? (
            <div
              data-testid="denied-signed-in-as"
              className="mx-auto mt-4 flex max-w-full items-center justify-center gap-2 rounded-full border border-border bg-surface-secondary px-3 py-1.5 text-xs"
            >
              <span className="shrink-0 whitespace-nowrap text-text-muted">{ar ? 'مسجّل الدخول بحساب' : 'Signed in as'}</span>
              <Num className="min-w-0 truncate font-semibold text-text-primary">{user.email}</Num>
            </div>
          ) : null}

          <AccessRecovery memberships={memberships} onboarding={memberships.length === 0} />

          {/* CONS-ADMIN-SWITCH — the admin panel is this account's own; say where it is instead of leaving a wall. */}
          {isAdmin && (
            <Link to="/admin" data-testid="denied-back-to-admin" className="mt-3 inline-block text-sm font-semibold text-brand-600 hover:underline">
              {ar ? 'العودة إلى لوحة الإدارة' : 'Back to the admin panel'}
            </Link>
          )}

          <p className="mt-5 flex items-center justify-center gap-1.5 border-t border-border pt-4 text-[11px] text-text-muted">
            <ShieldCheck size={13} className="text-brand-600" aria-hidden />
            {ar
              ? 'الوصول يتبع عضوية حسابك وتتحقق منه خوادمنا في كل طلب، ويصلك تنبيه عند أي دخول من جهاز جديد.'
              : 'Access follows your account’s membership and is checked on our servers on every request; you are told of any sign-in from a new device.'}
          </p>
        </div>
      </div>
    </div>
  )
}

const ICON: Record<DeniedPortal, ReactNode> = {
  app: <Megaphone size={24} />,
  agency: <Building2 size={24} />,
  influencers: <Sparkles size={24} />,
  portal: <ClipboardList size={24} />,
}

/** What each portal is FOR, said plainly — a refusal that does not explain is just a wall. */
const COPY: Record<'ar' | 'en', Record<DeniedPortal, { title: string; body: string }>> = {
  ar: {
    app: {
      title: 'بوابة إدارة الحملات غير متاحة لحسابك',
      body: 'هذه البوابة للمعلنين والمتاجر التي تدير حملاتها الإعلانية بنفسها، وحسابك غير مضاف لأي مساحة فيها بعد.',
    },
    agency: {
      title: 'بوابة الوكالة غير متاحة لحسابك',
      body: 'هذه البوابة لفرق الوكالات التي تدير حملات عملائها من مكان واحد، وحسابك غير مضاف لأي فريق وكالة بعد.',
    },
    influencers: {
      title: 'بوابة المؤثرين غير متاحة لحسابك',
      body: 'هذه البوابة لفرق التسويق عبر المؤثرين والمحتوى الذي ينتجه المستخدمون، وحسابك غير مضاف لأي فريق فيها بعد.',
    },
    portal: {
      title: 'بوابة متابعة الطلبات غير متاحة لحسابك',
      body: 'هذه البوابة لعملاء الخدمات لمتابعة طلباتهم وعروضهم وفواتيرهم، وحسابك غير مرتبط بأي طلب فيها بعد.',
    },
  },
  en: {
    app: {
      title: 'The campaign management portal is not open to your account',
      body: 'This portal is for advertisers and stores running their own paid campaigns, and your account has not been added to a workspace in it yet.',
    },
    agency: {
      title: 'The agency portal is not open to your account',
      body: 'This portal is for agency teams running their clients’ campaigns from one place, and your account has not been added to an agency team yet.',
    },
    influencers: {
      title: 'The influencers portal is not open to your account',
      body: 'This portal is for teams running influencer and user-generated content work, and your account has not been added to one yet.',
    },
    portal: {
      title: 'The request tracking portal is not open to your account',
      body: 'This portal is for service clients following their requests, quotes and invoices, and your account is not linked to a request in it yet.',
    },
  },
}
