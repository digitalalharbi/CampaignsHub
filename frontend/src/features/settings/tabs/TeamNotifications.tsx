import { Bell, Mail, Moon, Wallet } from 'lucide-react'
import { useTeamNotifications, type TeamNotificationPerson, type TeamReach } from '../api'
import { CATEGORY_LABELS, words } from '../messageLabels'
import { Alert } from '@/components/ui/Alert'
import { Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'

/**
 * TEAM-REACH-001 — «من يصله ماذا» (Owner, 2026-12-02: «مدري وش يوصل لكل مستخدم»).
 *
 * One row per member, one column per kind of message: a bell and an envelope that light up when that kind reaches the
 * member on that channel, read from the same rules the senders apply. Budget notices are routed by role, so their column
 * names the role that brings them, and finance's chase is marked apart. Details live in tooltips, not paragraphs.
 */

const PORTALS: Record<string, { ar: string; en: string }> = {
  // The values are the `Portal` enum's: `portal` is the client portal and `app` the advertiser one.
  agency: { ar: 'الوكالة', en: 'Agency' },
  app: { ar: 'المعلن', en: 'Advertiser' },
  portal: { ar: 'بوابة العميل', en: 'Client portal' },
  influencers: { ar: 'المؤثرين', en: 'Influencers' },
}

const STATES: Record<string, { ar: string; en: string; dot: string }> = {
  // EMAIL-DELIVERY-LEDGER-001 — «sent» is the mail server accepting the message, never a claim of delivery.
  sent: { ar: 'قبل خادم البريد آخر رسالة', en: 'Mail server accepted the last message', dot: 'bg-success' },
  sandbox: { ar: 'وضع الاختبار', en: 'Sandbox', dot: 'bg-warning' },
  awaiting_credentials: { ar: 'بانتظار ربط مزوّد البريد', en: 'Awaiting a mail provider', dot: 'bg-warning' },
  failed: { ar: 'تعذّر الإرسال', en: 'Sending failed', dot: 'bg-danger' },
  never_sent: { ar: 'لم يُرسل شيء بعد', en: 'Nothing sent yet', dot: 'bg-border-strong' },
  silent: { ar: 'لا يصله شيء', en: 'Receives nothing', dot: 'bg-warning' },
}

const VIA: Record<TeamReach['budget']['via'][number], { ar: string; en: string }> = {
  admin: { ar: 'الإدارة', en: 'Management' },
  pm: { ar: 'مدير مشروع', en: 'Project manager' },
  manager: { ar: 'مسؤول المشروع', en: 'Account manager' },
  finance: { ar: 'المالية', en: 'Finance' },
}

const GROUPS = ['budget', 'performance', 'content', 'integrations', 'reports', 'operations', 'billing'] as const

export function TeamNotifications() {
  const ar = useUi((u) => u.locale) === 'ar'
  const { data, isLoading } = useTeamNotifications()

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-48" /></div>

  const people = data?.people ?? []
  const groups = GROUPS.filter((g) => people.some((p) => p.reach?.groups[g]))

  return (
    <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5" data-testid="team-reach">
      <h2 className="text-lg font-bold text-text-primary">{ar ? 'من يصله ماذا' : 'Who receives what'}</h2>

      {data?.email_provider_configured === false && (
        <div className="mt-3">
          <Alert severity="warning" title={ar ? 'لا يوجد مزوّد بريد مربوط' : 'No mail provider is wired'} />
        </div>
      )}

      {people.length === 0 ? (
        <p className="mt-4 rounded-xl bg-surface-secondary px-4 py-6 text-center text-sm text-text-secondary">
          {ar ? 'لا يوجد أعضاء تشترك معهم في مشروع.' : 'Nobody here shares a project with you.'}
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-border text-[11px] font-semibold text-text-muted">
                <th className="py-2 text-start">{ar ? 'العضو' : 'Member'}</th>
                <th className="w-40 py-2 text-start"><span className="inline-flex items-center gap-1"><Wallet size={13} aria-hidden /> {ar ? 'تنبيهات الميزانية' : 'Budget notices'}</span></th>
                {groups.filter((g) => g !== 'budget').map((g) => (
                  <th key={g} className="w-16 py-2 text-center">{words(CATEGORY_LABELS, g, ar)}</th>
                ))}
                <th className="w-28 py-2 text-start">{ar ? 'الملخصات' : 'Summaries'}</th>
                <th className="w-28 py-2 text-start">{ar ? 'آخر رسالة' : 'Last message'}</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => <Row key={p.user_id} p={p} ar={ar} groups={groups.filter((g) => g !== 'budget')} />)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Row({ p, ar, groups }: { p: TeamNotificationPerson; ar: boolean; groups: readonly string[] }) {
  const r = p.reach
  const state = STATES[p.state] ?? { ar: p.state, en: p.state, dot: 'bg-border-strong' }
  const portal = PORTALS[p.portal]
  const initials = (p.name || p.email || '?').trim().slice(0, 2)
  const t = (w: { ar: string; en: string }) => (ar ? w.ar : w.en)

  return (
    <tr data-testid={`reach-row-${p.user_id}`} className="h-14 border-b border-border last:border-0">
      <td className="pe-3">
        <div className="flex items-center gap-2.5" title={[p.email, ...p.projects].filter(Boolean).join(' · ')}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600/15 text-xs font-bold text-brand-600" aria-hidden>{initials}</span>
          <span className="min-w-0">
            <span className="block truncate font-medium text-text-primary">{p.name}</span>
            <span className="block truncate text-[11px] text-text-muted">
              {[...p.roles, portal ? t(portal) : null].filter(Boolean).join(' · ')}
              {p.arranged_by_manager && <> · {ar ? 'مضاف من قائمة المستلمين' : 'On a recipient list'}</>}
            </span>
          </span>
        </div>
      </td>

      <td>
        <span className="flex flex-wrap items-center gap-1.5">
        {r?.groups.budget && <Icons reach={r} group="budget" ar={ar} name={ar ? 'الميزانية' : 'Budget'} />}
        {r && r.budget.via.length > 0 ? (
          <span className="flex flex-wrap items-center gap-1">
            {r.budget.via.map((v) => (
              <span key={v} className="inline-flex h-6 items-center rounded-full bg-brand-600/15 px-2 text-[11px] font-semibold text-brand-600">{t(VIA[v])}</span>
            ))}
            {r.budget.chase === 'to' && <span className="inline-flex h-6 items-center rounded-full bg-warning/15 px-2 text-[11px] font-semibold text-warning" title={ar ? 'تصله مطالبة «أضف ميزانية» حتى تُسجَّل' : 'Chased to record a budget until one is recorded'}>{ar ? 'مطالبة' : 'Chase'}</span>}
          </span>
        ) : r?.budget.chase === 'cc' ? (
          <span className="inline-flex h-6 items-center rounded-full bg-surface-secondary px-2 text-[11px] text-text-secondary">{ar ? 'نسخة من المطالبة' : 'Copied on the chase'}</span>
        ) : null}
        </span>
      </td>

      {groups.map((g) => <Cell key={g} reach={r} group={g} ar={ar} name={words(CATEGORY_LABELS, g, ar)} />)}

      <td>
        <span className="flex flex-wrap items-center gap-1">
          {r ? (
            <>
              {([['daily', ar ? 'يومي' : 'Daily'], ['weekly', ar ? 'أسبوعي' : 'Weekly'], ['monthly', ar ? 'شهري' : 'Monthly']] as const)
                .filter(([k]) => r.digests[k])
                .map(([k, w]) => <span key={k} className="inline-flex h-6 items-center rounded-full bg-brand-600/15 px-2 text-[11px] font-semibold text-brand-600">{w}</span>)}
              {!r.digests.daily && !r.digests.weekly && !r.digests.monthly && <span aria-hidden className="inline-block h-px w-3 bg-border-strong align-middle" />}
              {r.quiet_hours && <span className="text-text-muted" title={ar ? 'ساعات الهدوء مفعّلة' : 'Quiet hours on'}><Moon size={13} aria-label={ar ? 'ساعات الهدوء مفعّلة' : 'Quiet hours on'} /></span>}
            </>
          ) : (
            <span className="text-[11px] text-text-muted">{[p.rhythms.daily && (ar ? 'يومي' : 'Daily'), p.rhythms.weekly && (ar ? 'أسبوعي' : 'Weekly')].filter(Boolean).join('، ') || '—'}</span>
          )}
        </span>
      </td>

      <td>
        <span className="inline-flex items-center gap-1.5 text-[11px] text-text-secondary" title={t(state)}>
          <span className={`h-2 w-2 shrink-0 rounded-full ${state.dot}`} aria-hidden />
          <span className="sr-only">{t(state)}</span>
          <span dir="ltr">{p.last_message?.at ? p.last_message.at.slice(5, 16).replace('T', ' ') : '—'}</span>
        </span>
      </td>
    </tr>
  )
}

function Cell({ reach, group, ar, name }: { reach?: TeamReach; group: string; ar: boolean; name: string }) {
  if (!reach?.groups[group]) return <td className="text-center"><span aria-hidden className="inline-block h-px w-3 bg-border-strong align-middle" /></td>

  return <td className="text-center"><Icons reach={reach} group={group} ar={ar} name={name} /></td>
}

/** A bell and an envelope, lit when at least one message of the kind reaches the member on that channel. */
function Icons({ reach, group, ar, name }: { reach: TeamReach; group: string; ar: boolean; name: string }) {
  const g = reach.groups[group]

  const inApp = reach.channels.in_app ? g.in_app : 0
  const email = reach.channels.email ? g.email : 0
  const on = 'text-brand-600'
  const off = 'text-border-strong'
  const label = ar
    ? `${name}: داخل النظام ${inApp} من ${g.total} · البريد ${email} من ${g.total}`
    : `${name}: in-app ${inApp} of ${g.total} · email ${email} of ${g.total}`

  return (
    <span role="img" aria-label={label} title={label} className="inline-flex items-center gap-1.5">
      <Bell size={15} className={inApp > 0 ? on : off} aria-hidden />
      <Mail size={15} className={email > 0 ? on : off} aria-hidden />
    </span>
  )
}

