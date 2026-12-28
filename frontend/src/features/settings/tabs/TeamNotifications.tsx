import { useState } from 'react'
import { Bell, Mail, Moon, Wallet } from 'lucide-react'
import { useTeamNotifications, useUpdateMemberReach, type MemberReachChange, type TeamNotificationPerson, type TeamReach } from '../api'
import { CATEGORY_LABELS, words } from '../messageLabels'
import { useNarrow } from '../useNarrow'
import { Alert } from '@/components/ui/Alert'
import { Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { fmtDateTime } from '@/lib/datetime'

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

/** Below this card width the table becomes one card per member: seven columns of switches do not fit a phone. */
const TABLE_MIN_PX = 820

export function TeamNotifications() {
  const ar = useUi((u) => u.locale) === 'ar'
  const { data, isLoading } = useTeamNotifications()
  const update = useUpdateMemberReach()
  const [card, setCard] = useState<HTMLElement | null>(null)
  const narrow = useNarrow(card, TABLE_MIN_PX)

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-48" /></div>

  const people = data?.people ?? []
  const groups = GROUPS.filter((g) => people.some((p) => p.reach?.groups[g]))
  const kinds = groups.filter((g) => g !== 'budget')
  const editOf = (p: TeamNotificationPerson): Edit => (change) => update.mutate({ userId: p.user_id, change })
  const busyOf = (p: TeamNotificationPerson): boolean => update.isPending && update.variables?.userId === p.user_id

  return (
    <section ref={setCard} className="rounded-2xl border border-border bg-surface p-4 sm:p-5" data-testid="team-reach">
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
      ) : narrow ? (
        <ul data-testid="reach-cards" className="mt-3 grid gap-2">
          {people.map((p) => <MemberCard key={p.user_id} p={p} ar={ar} kinds={kinds} edit={editOf(p)} busy={busyOf(p)} />)}
        </ul>
      ) : (
        <table className="mt-3 w-full table-fixed text-sm">
          <colgroup>
            <col />
            <col className="w-64" />
            {kinds.map((g) => <col key={g} className="w-[4.5rem]" />)}
            <col className="w-28" />
          </colgroup>
          <thead>
            <tr className="border-b border-border text-xs font-semibold text-text-muted">
              <th className="py-2 text-start">{ar ? 'العضو' : 'Member'}</th>
              <th className="py-2 text-start"><span className="inline-flex items-center gap-1"><Wallet size={13} aria-hidden /> {ar ? 'الميزانية' : 'Budget'}</span></th>
              {kinds.map((g) => (
                <th key={g} className="truncate py-2 text-center">{words(CATEGORY_LABELS, g, ar)}</th>
              ))}
              <th className="py-2 text-center">{ar ? 'الملخصات' : 'Summaries'}</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.user_id} data-testid={`reach-row-${p.user_id}`} className={`h-14 border-b border-border last:border-0 ${busyOf(p) ? 'opacity-60' : ''}`}>
                <td className="pe-3"><Member p={p} ar={ar} /></td>
                <td><Budget p={p} ar={ar} edit={editOf(p)} /></td>
                {kinds.map((g) => <td key={g} className="text-center"><Kind reach={p.reach} group={g} ar={ar} edit={editOf(p)} who={p.name} /></td>)}
                <td className="text-center"><Summaries p={p} ar={ar} edit={editOf(p)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

type Edit = (change: MemberReachChange) => void
type Words = { ar: string; en: string }

/** The phone layout: the member, the budget line, then every kind as a tile with its two switches. Same switches as the table. */
function MemberCard({ p, ar, kinds, edit, busy }: { p: TeamNotificationPerson; ar: boolean; kinds: readonly string[]; edit: Edit; busy: boolean }) {
  return (
    <li data-testid={`reach-row-${p.user_id}`} className={`rounded-xl border border-border p-3 ${busy ? 'opacity-60' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <Member p={p} ar={ar} />
        <Summaries p={p} ar={ar} edit={edit} />
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        <div className="col-span-2 flex min-h-9 items-center gap-2 rounded-lg bg-surface-secondary px-2.5 sm:col-span-3">
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-text-secondary"><Wallet size={13} aria-hidden />{ar ? 'الميزانية' : 'Budget'}</span>
          <span className="ms-auto"><Budget p={p} ar={ar} edit={edit} /></span>
        </div>
        {kinds.map((g) => (
          <div key={g} className="flex h-9 items-center justify-between gap-1 rounded-lg bg-surface-secondary ps-2.5 pe-1">
            <span className="truncate text-xs font-medium text-text-secondary">{words(CATEGORY_LABELS, g, ar)}</span>
            <Kind reach={p.reach} group={g} ar={ar} edit={edit} who={p.name} />
          </div>
        ))}
      </div>
    </li>
  )
}

function Member({ p, ar }: { p: TeamNotificationPerson; ar: boolean }) {
  const t = (w: Words) => (ar ? w.ar : w.en)
  const state = STATES[p.state] ?? { ar: p.state, en: p.state, dot: 'bg-border-strong' }
  const portal = PORTALS[p.portal]
  const initials = (p.name || p.email || '?').trim().slice(0, 2)

  return (
    <div className="flex min-w-0 items-center gap-2.5" title={[p.email, ...p.projects].filter(Boolean).join(' · ')}>
      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600/15 text-xs font-bold text-brand-600" title={`${t(state)}${p.last_message?.at ? ` · ${fmtDateTime(p.last_message.at)}` : ''}`}>
        <span aria-hidden>{initials}</span>
        <span className={`absolute -bottom-0.5 -end-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface ${state.dot}`} aria-hidden />
        <span className="sr-only">{t(state)}</span>
      </span>
      <span className="min-w-0">
        {/* `dir="auto"`: a Latin name in an Arabic page is cut at its own end, never at its start. */}
        <span dir="auto" className="block w-fit max-w-full truncate font-medium text-text-primary" title={p.name}>{p.name}</span>
        <span className="block truncate text-xs text-text-muted">
          {[...p.roles, portal ? t(portal) : null].filter(Boolean).join(' · ')}
          {p.arranged_by_manager && <> · {ar ? 'مضاف من قائمة المستلمين' : 'On a recipient list'}</>}
        </span>
      </span>
    </div>
  )
}

/**
 * The budget switches, then one chip naming the role that brings the notices (never one chip per role: they stacked
 * three rows high), then the chase: «مطالبة» when finance is chased, «نسخة» when the administrator is copied on it.
 */
function Budget({ p, ar, edit }: { p: TeamNotificationPerson; ar: boolean; edit: Edit }) {
  const r = p.reach
  if (!r) return null
  const t = (w: Words) => (ar ? w.ar : w.en)
  const chip = 'inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-xs font-semibold'
  const roles = r.budget.via.map((v) => t(VIA[v])).join(' · ')

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {r.groups.budget && <Kind reach={r} group="budget" ar={ar} edit={edit} who={p.name} />}
      {roles !== '' && <span className={`${chip} min-w-0 truncate bg-brand-600/15 text-brand-600`} title={roles}>{roles}</span>}
      {r.budget.chase === 'to' && <span className={`${chip} bg-warning/15 text-warning`} title={ar ? 'تصله مطالبة «أضف ميزانية» حتى تُسجَّل' : 'Chased to record a budget until one is recorded'}>{ar ? 'مطالبة' : 'Chase'}</span>}
      {r.budget.chase === 'cc' && <span className={`${chip} bg-surface-secondary font-medium text-text-secondary`} title={ar ? 'نسخة من مطالبة المالية' : 'Copied on the finance chase'}>{ar ? 'نسخة' : 'CC'}</span>}
    </span>
  )
}

/** Daily, weekly and monthly summaries as three round switches, and a moon when quiet hours hold mail back. */
function Summaries({ p, ar, edit }: { p: TeamNotificationPerson; ar: boolean; edit: Edit }) {
  const r = p.reach

  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      {([['daily', ar ? 'ي' : 'D', ar ? 'يومي' : 'Daily'], ['weekly', ar ? 'أ' : 'W', ar ? 'أسبوعي' : 'Weekly'], ['monthly', ar ? 'ش' : 'M', ar ? 'شهري' : 'Monthly']] as const).map(([k, letter, word]) => {
        const on = r ? r.digests[k] : k === 'daily' ? p.rhythms.daily : k === 'weekly' ? p.rhythms.weekly : false
        const label = on ? word : `${word} — ${ar ? 'لا يصله' : 'not received'}`
        const look = `inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold transition-colors ${on ? 'bg-brand-600 text-white' : 'bg-surface-secondary text-text-muted'}`
        return r ? (
          <button key={k} type="button" aria-pressed={on} aria-label={`${p.name} — ${label}`} title={label} onClick={() => edit({ digest: k, on: !on })} className={`${look} touch-exempt hover:ring-2 hover:ring-brand-500/40`}>
            {letter}
          </button>
        ) : (
          <span key={k} role="img" aria-label={label} title={label} className={look}>{letter}</span>
        )
      })}
      {r?.quiet_hours && <span className="ms-1 text-text-muted" title={ar ? 'ساعات الهدوء مفعّلة' : 'Quiet hours on'}><Moon size={12} aria-label={ar ? 'ساعات الهدوء مفعّلة' : 'Quiet hours on'} /></span>}
    </span>
  )
}

/** One kind for one member: its two switches, or a dash when the member is sent nothing of that kind. */
function Kind({ reach, group, ar, edit, who }: { reach?: TeamReach; group: string; ar: boolean; edit: Edit; who: string }) {
  if (!reach?.groups[group]) return <span aria-hidden className="inline-block h-px w-3 bg-border-strong align-middle" />

  return <Icons reach={reach} group={group} ar={ar} name={group === 'budget' ? (ar ? 'الميزانية' : 'Budget') : words(CATEGORY_LABELS, group, ar)} edit={edit} who={who} />
}

/**
 * A bell and an envelope, lit when at least one message of the kind reaches the member on that channel. Each is a switch
 * (TEAM-REACH-EDIT-001): pressing a lit one turns that kind off on that channel, pressing a dim one turns it all on.
 */
function Icons({ reach, group, ar, name, edit, who }: { reach: TeamReach; group: string; ar: boolean; name: string; edit: Edit; who: string }) {
  const g = reach.groups[group]

  const inApp = reach.channels.in_app ? g.in_app : 0
  const email = reach.channels.email ? g.email : 0
  const on = 'text-brand-600'
  const off = 'text-border-strong'
  const label = ar
    ? `${name}: داخل النظام ${inApp} من ${g.total} · البريد ${email} من ${g.total}`
    : `${name}: in-app ${inApp} of ${g.total} · email ${email} of ${g.total}`

  const btn = 'touch-exempt inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-surface-hover'
  const channel = (c: 'in_app' | 'email', n: number, Icon: typeof Bell, word: string) => (
    <button
      type="button"
      aria-pressed={n > 0}
      aria-label={`${who} — ${name} — ${word}`}
      title={label}
      onClick={() => edit({ category: group, channel: c, on: n === 0 })}
      className={btn}
    >
      <Icon size={15} className={n > 0 ? on : off} aria-hidden />
    </button>
  )

  return (
    <span role="group" aria-label={label} className="inline-flex items-center">
      {channel('in_app', inApp, Bell, ar ? 'داخل النظام' : 'in-app')}
      {channel('email', email, Mail, ar ? 'البريد' : 'email')}
    </span>
  )
}

