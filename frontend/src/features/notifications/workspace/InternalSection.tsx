import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bell, BellRing, CalendarDays, CalendarOff, Check, Clock, FolderKanban, Globe, Layers, LayoutTemplate, ListChecks, Mail, Moon, ScrollText, Smartphone, Sunrise, Users, Volume2, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Switch } from '@/components/ui/Switch'
import { Skeleton } from '@/components/ui/States'
import { usePortalPath } from '@/app/portalPath'
import { useNarrow } from '@/features/settings/useNarrow'
import { SettingRow } from '@/features/settings/SettingRow'
import { NotificationRecipients } from '@/features/settings/tabs/NotificationRecipients'
import { TeamNotifications } from '@/features/settings/tabs/TeamNotifications'
import { NotificationTemplates } from '@/features/settings/tabs/NotificationTemplates'
import { DeliveryLog } from '@/features/settings/tabs/DeliveryLog'
import type { Channel, Priority } from '@/lib/notifications'
import { useSaveWorkspaceSettings, type WorkspaceEvent, type WorkspaceSettingsData } from './api'
import type { WordKey } from './strings'
import { useTypeWords } from './typeWords'
import { familyOf, FAMILY_ORDER } from './families'
import { LockedNote, PillTabs, TabBody, TextBox, ToggleChip, useGate, fieldCls } from './ui'
import { ChoiceSelect } from '@/components/ui/Select'
import { Num } from '@/components/ui/Num'

type RouteEntry = { roles?: string[]; channels?: Channel[]; enabled?: boolean }
type Patch = Parameters<ReturnType<typeof useSaveWorkspaceSettings>['mutate']>[0]
type SaveState = 'idle' | 'saving' | 'saved' | 'failed'
type Tab = 'routing' | 'delivery' | 'followup' | 'team'
type TeamPart = 'reach' | 'projects' | 'log' | 'templates'

const PRIORITIES: Priority[] = ['info', 'important', 'critical']
const PRIORITY_WORD: Record<Priority, WordKey> = { info: 'pInfo', important: 'pImportant', critical: 'pCritical' }
const PRIORITY_TONE: Record<Priority, string> = {
  info: 'border-border text-text-secondary', important: 'border-warning/40 bg-warning-soft text-warning', critical: 'border-danger/40 bg-danger-soft text-danger',
}
const CHANNEL_WORD: Record<Channel, WordKey> = { in_app: 'chInApp', push: 'chPush', email: 'chEmail' }
const CHANNEL_ICON: Record<Channel, typeof Bell> = { in_app: Bell, push: Smartphone, email: Mail }
const CHANNELS: Channel[] = ['in_app', 'push', 'email']
const DAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const DAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const ZONES = ['Asia/Riyadh', 'Asia/Dubai', 'Asia/Kuwait', 'Africa/Cairo', 'Europe/London', 'UTC']
const SAVE_AFTER_MS = 600

/**
 * SETTINGS-NOTIF-ROUTING-002 — every change saves itself after a short pause (one request for a run of clicks), the way
 * the personal notification centre does: no save button to forget. A failed save keeps what was waiting and offers to
 * try again.
 */
function useAutoSave() {
  const save = useSaveWorkspaceSettings()
  const [state, setState] = useState<SaveState>('idle')
  const waiting = useRef<Patch | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const merge = (a: Patch | null, b: Patch): Patch => ({ ...(a ?? {}), ...b, settings: { ...(a?.settings ?? {}), ...(b.settings ?? {}) } })

  const flush = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const body = waiting.current
    if (!body) return
    waiting.current = null
    setState('saving')
    save.mutate(body, {
      onSuccess: () => setState('saved'),
      onError: () => { waiting.current = merge(body, waiting.current ?? {}); setState('failed') },
    })
  }
  const queue = (patch: Patch) => {
    waiting.current = merge(waiting.current, patch)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_AFTER_MS)
  }
  // Leaving the tab never drops a change that was waiting for its turn.
  useEffect(() => () => { if (timer.current) flush() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return { state, queue, retry: flush }
}

export function InternalSection({ data }: { data: WorkspaceSettingsData }) {
  const type = data.workspace.type
  const { t } = useTypeWords(type)
  const [params, setParams] = useSearchParams()
  const tab: Tab = (['routing', 'delivery', 'followup', 'team'] as const).find((k) => k === params.get('tab2')) ?? 'routing'
  const setTab = (k: Tab) => { const p = new URLSearchParams(params); p.set('tab2', k); setParams(p, { replace: true }) }
  const auto = useAutoSave()

  const tabs: { key: Tab; label: string; icon: typeof Bell }[] = [
    { key: 'routing', label: t('tRouting'), icon: BellRing },
    { key: 'delivery', label: t('tDelivery'), icon: Clock },
    { key: 'followup', label: t('tFollowup'), icon: ListChecks },
    { key: 'team', label: t('tTeam'), icon: Users },
  ]

  return (
    <div data-testid="internal-section" className="flex min-h-0 flex-1 flex-col gap-3 rounded-2xl border border-border bg-surface p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <PillTabs label={t('internal')} testid="internal-tabs" items={tabs} active={tab} onChange={setTab} />
        {tab === 'team' ? <TeamParts data={data} /> : (
          <span data-testid="notif-routing-save-state" aria-live="polite" className={`inline-flex shrink-0 items-center gap-1 text-xs ${auto.state === 'failed' ? 'text-danger' : 'text-text-muted'}`}>
            {auto.state === 'saving' && t('saving')}
            {auto.state === 'saved' && <><Check size={13} className="text-success" aria-hidden /> {t('saved')}</>}
            {auto.state === 'failed' && <button type="button" onClick={auto.retry} className="underline">{t('notSaved')}</button>}
          </span>
        )}
      </div>

      <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
        {tab === 'routing' && <RoutingMatrix data={data} queue={auto.queue} />}
        {tab === 'delivery' && <DeliveryPanel data={data} queue={auto.queue} />}
        {tab === 'followup' && <FollowupPanel data={data} queue={auto.queue} />}
        {tab === 'team' && <TeamPanels />}
      </div>
    </div>
  )
}

/**
 * The routing matrix (SETTINGS-NOTIF-ROUTING-002), drawn as the personal notification centre draws its alerts: the event
 * families in a side list with their counts, and for the chosen family one table — a row per event, a real checkbox per
 * role that receives it and per channel it goes by, its priority as a chip that steps, and whether it is on.
 */
function RoutingMatrix({ data, queue }: { data: WorkspaceSettingsData; queue: (p: Patch) => void }) {
  const type = data.workspace.type
  const { t, lang } = useTypeWords(type)
  const gate = useGate('notifications.internal')
  const events = useMemo(() => data.events.filter((e) => e.scope !== 'external'), [data.events])
  const [routing, setRouting] = useState<Record<string, RouteEntry>>(data.settings.routing)
  const [priorities, setPriorities] = useState<Record<string, Priority>>((data.settings.settings.priorities ?? {}) as Record<string, Priority>)
  const [family, setFamily] = useState<WordKey | null>(null)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  // A row needs room for its name beside every role and channel; below that the matrix reads as a list.
  const narrow = useNarrow(box, 720)

  const families = useMemo(() => FAMILY_ORDER
    .map((f) => ({ key: f, events: events.filter((e) => familyOf(e.key) === f) }))
    .filter((g) => g.events.length > 0), [events])
  const active = families.find((g) => g.key === family) ?? families[0]

  const prio = (e: WorkspaceEvent): Priority => priorities[e.key] ?? e.priority
  const entry = (e: WorkspaceEvent): Required<RouteEntry> => ({
    roles: routing[e.key]?.roles ?? e.route.roles,
    channels: routing[e.key]?.channels ?? e.route.channels,
    enabled: routing[e.key]?.enabled ?? e.route.enabled,
  })
  const patch = (e: WorkspaceEvent, next: Partial<RouteEntry>) => {
    const r = { ...routing, [e.key]: { ...entry(e), ...next } }
    setRouting(r)
    queue({ routing: r })
  }
  const stepPriority = (e: WorkspaceEvent) => {
    const p = { ...priorities, [e.key]: PRIORITIES[(PRIORITIES.indexOf(prio(e)) + 1) % PRIORITIES.length] }
    setPriorities(p)
    queue({ settings: { priorities: p } })
  }
  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const title = (e: WorkspaceEvent) => (e.title.internal ?? e.title.external)?.[lang] ?? e.key
  const roleName = (r: string) => type.role_labels[r]?.[lang] ?? r

  const roleBox = (e: WorkspaceEvent, r: string) => (
    <input type="checkbox" className="h-4 w-4 cursor-pointer disabled:cursor-not-allowed disabled:opacity-35" data-testid={`role-${e.key}-${r}`}
      aria-label={`${title(e)} — ${roleName(r)}`} checked={entry(e).roles.includes(r)} disabled={!gate.editable || !entry(e).enabled}
      onChange={() => patch(e, { roles: toggle(entry(e).roles, r) })} />
  )
  const channelBox = (e: WorkspaceEvent, c: Channel) => e.channels.includes(c)
    ? <input type="checkbox" className="h-4 w-4 cursor-pointer disabled:cursor-not-allowed disabled:opacity-35" data-testid={`ch-${e.key}-${c}`}
        aria-label={`${title(e)} — ${t(CHANNEL_WORD[c])}`} checked={entry(e).channels.includes(c)} disabled={!gate.editable || !entry(e).enabled}
        onChange={() => patch(e, { channels: toggle(entry(e).channels, c) })} />
    : <span aria-hidden className="inline-block h-px w-3 bg-border-strong align-middle" />
  const prioChip = (e: WorkspaceEvent) => (
    <button type="button" disabled={!gate.editable} data-testid={`prio-${e.key}`} onClick={() => stepPriority(e)}
      title={t('colPriority')} className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold disabled:opacity-60 ${PRIORITY_TONE[prio(e)]}`}>
      {t(PRIORITY_WORD[prio(e)])}
    </button>
  )
  const onSwitch = (e: WorkspaceEvent) => (
    <Switch testId={`on-${e.key}`} ariaLabel={`${title(e)} — ${t('colOn')}`} checked={entry(e).enabled} disabled={!gate.editable} onCheckedChange={(v) => patch(e, { enabled: v })} />
  )
  const nameCell = (e: WorkspaceEvent) => (
    <span className={`flex min-w-0 items-center gap-1.5 ${entry(e).enabled ? 'text-text-primary' : 'text-text-muted line-through decoration-text-muted/40'}`}>
      <span className="truncate" title={title(e)}>{title(e)}</span>
      {routing[e.key] ? <span role="img" className="size-1.5 shrink-0 rounded-full bg-brand-500" title={t('customised')} aria-label={t('customised')} /> : null}
    </span>
  )
  const head = (icon: ReactNode, text: string) => (
    <th className="w-14 pb-2 text-center align-bottom">
      <span className="inline-flex flex-col items-center gap-1 text-xs font-semibold text-text-muted">
        <span className="text-text-secondary" aria-hidden>{icon}</span>
        <span className="whitespace-nowrap">{text}</span>
      </span>
    </th>
  )

  return (
    <div data-testid="routing-matrix" ref={setBox} className="@container flex min-h-0 flex-1 flex-col gap-2">
      <LockedNote entitlement="notifications.internal" />
      <div className="flex min-h-0 flex-1 flex-col gap-3 @6xl:flex-row @6xl:gap-5">
        <nav aria-label={t('tRouting')} data-testid="routing-families"
          className="flex shrink-0 flex-wrap gap-1 @6xl:w-44 @6xl:flex-col @6xl:flex-nowrap @6xl:border-e @6xl:border-border @6xl:pe-3">
          {families.map((g) => {
            const on = g.key === active?.key
            return (
              <button key={g.key} type="button" aria-pressed={on} data-testid={`routing-group-${g.key}`} onClick={() => setFamily(g.key)}
                className={`flex h-8 shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold transition-colors @6xl:h-9 @6xl:gap-3 @6xl:px-3 ${on ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}>
                {t(g.key)}
                <span className={`tnum text-xs ${on ? 'text-white/80' : 'text-text-muted'}`}>{g.events.length}</span>
              </button>
            )
          })}
        </nav>

        {active && narrow && (
          <ul className="min-h-0 min-w-0 flex-1 overflow-y-auto" data-testid="routing-list">
            {active.events.map((e) => (
              <li key={e.key} data-testid={`routing-row-${e.key}`} className="border-b border-border py-2.5 last:border-0">
                <div className="flex items-center justify-between gap-2 text-sm">{nameCell(e)}<span className="flex shrink-0 items-center gap-2">{prioChip(e)}{onSwitch(e)}</span></div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-text-muted">
                  {type.roles.map((r) => <label key={r.key} className="inline-flex items-center gap-1.5">{roleBox(e, r.key)}{roleName(r.key)}</label>)}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-text-muted">
                  {CHANNELS.filter((c) => e.channels.includes(c)).map((c) => {
                    const Icon = CHANNEL_ICON[c]
                    return <label key={c} className="inline-flex items-center gap-1.5 text-xs">{channelBox(e, c)}<Icon size={13} aria-hidden />{t(CHANNEL_WORD[c])}</label>
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}

        {active && !narrow && (
          // The rows scroll under their fixed header inside the card, so the page itself stays on one screen.
          <div className="min-h-0 min-w-0 flex-1 overflow-auto lg:max-h-[max(16rem,calc(100dvh-32rem))]" data-testid="routing-scroll">
            <table className="w-full text-sm" data-testid="routing-table">
              <thead className="sticky top-0 z-10 bg-surface">
                <tr className="border-b border-border">
                  <th className="min-w-[11rem] pb-2 text-start align-bottom text-xs font-semibold text-text-muted">{t(active.key)}</th>
                  {type.roles.map((r) => <th key={r.key} className="w-[4.75rem] px-1 pb-2 text-center align-bottom text-xs font-semibold text-text-muted"><span className="block truncate" title={roleName(r.key)}>{roleName(r.key)}</span></th>)}
                  <th aria-hidden className="w-3 pb-2"><span className="mx-auto block h-6 w-px bg-border" /></th>
                  {CHANNELS.map((c) => { const Icon = CHANNEL_ICON[c]; return <Fragment key={c}>{head(<Icon size={15} />, t(CHANNEL_WORD[c]))}</Fragment> })}
                  <th className="w-20 pb-2 text-center align-bottom text-xs font-semibold text-text-muted">{t('colPriority')}</th>
                  <th className="w-14 pb-2 text-center align-bottom text-xs font-semibold text-text-muted">{t('colOn')}</th>
                </tr>
              </thead>
              <tbody>
                {active.events.map((e) => (
                  <tr key={e.key} data-testid={`routing-row-${e.key}`} className="h-11 border-b border-border last:border-0">
                    <td className="max-w-0 pe-3">{nameCell(e)}</td>
                    {type.roles.map((r) => <td key={r.key} className="text-center">{roleBox(e, r.key)}</td>)}
                    <td aria-hidden />
                    {CHANNELS.map((c) => <td key={c} className="text-center">{channelBox(e, c)}</td>)}
                    <td className="text-center">{prioChip(e)}</td>
                    <td className="text-center"><span className="inline-flex justify-center">{onSwitch(e)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

/** Quiet hours, work days, holidays, sound and grouping — one settings row each, saved as they change. */
function DeliveryPanel({ data, queue }: { data: WorkspaceSettingsData; queue: (p: Patch) => void }) {
  const type = data.workspace.type
  const { t, ar } = useTypeWords(type)
  const gate = useGate('notifications.internal')
  const s = data.settings
  const [quiet, setQuiet] = useState(s.quiet_hours)
  const [days, setDays] = useState(s.work_days)
  const [zone, setZone] = useState(s.timezone)
  const [holidays, setHolidays] = useState(s.holidays)
  const [newHoliday, setNewHoliday] = useState('')
  const [sound, setSound] = useState(s.settings.default_sound !== false)
  const [grouping, setGrouping] = useState(Number(s.settings.grouping_window_minutes ?? 10))
  const names = ar ? DAY_AR : DAY_EN
  const zones = ZONES.includes(zone) ? ZONES : [zone, ...ZONES]
  const off = !gate.editable
  const setQ = (q: typeof quiet) => { setQuiet(q); queue({ quiet_hours: q }) }

  return (
    <TabBody testid="delivery-panel">
      <LockedNote entitlement="notifications.internal" />
      <SettingRow testId="quiet-hours" icon={<Moon size={16} />} title={t('quietHours')} hint={t('quietHint')}>
        <TextBox type="time" dir="ltr" aria-label={`${t('quietHours')} — ${t('from')}`} className="!w-28" value={quiet.start} disabled={off || !quiet.enabled} onChange={(e) => setQ({ ...quiet, start: e.target.value })} />
        <span className="text-xs text-text-muted" aria-hidden>{ar ? '←' : '→'}</span>
        <TextBox type="time" dir="ltr" aria-label={`${t('quietHours')} — ${t('to')}`} className="!w-28" value={quiet.end} disabled={off || !quiet.enabled} onChange={(e) => setQ({ ...quiet, end: e.target.value })} />
        <Switch testId="quiet-enabled" ariaLabel={t('quietHours')} checked={quiet.enabled} disabled={off} onCheckedChange={(v) => setQ({ ...quiet, enabled: v })} />
      </SettingRow>
      <SettingRow icon={<CalendarDays size={16} />} title={t('workDays')}>
        <div className="flex flex-wrap gap-1">
          {names.map((n, i) => (
            <ToggleChip key={i} on={days.includes(i)} disabled={off} testid={`day-${i}`}
              onClick={() => { const d = days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort(); setDays(d); queue({ work_days: d }) }}>{n}</ToggleChip>
          ))}
        </div>
      </SettingRow>
      <SettingRow icon={<Globe size={16} />} title={t('timezone')}>
        <ChoiceSelect className={fieldCls} aria-label={t('timezone')} value={zone} disabled={off} onChange={(e) => { setZone(e.target.value); queue({ timezone: e.target.value }) }}>
          {zones.map((z) => <option key={z} value={z}>{z}</option>)}
        </ChoiceSelect>
      </SettingRow>
      <SettingRow icon={<CalendarOff size={16} />} title={t('holidays')}>
        {holidays.map((h) => (
          <ToggleChip key={h} on disabled={off} onClick={() => { const list = holidays.filter((x) => x !== h); setHolidays(list); queue({ holidays: list }) }}><Num>{h}</Num></ToggleChip>
        ))}
        <TextBox type="date" dir="ltr" aria-label={t('addHoliday')} className="!w-40" value={newHoliday} disabled={off} onChange={(e) => setNewHoliday(e.target.value)} />
        <Button size="sm" variant="secondary" disabled={!newHoliday || off}
          onClick={() => { const list = holidays.includes(newHoliday) ? holidays : [...holidays, newHoliday].sort(); setHolidays(list); queue({ holidays: list }); setNewHoliday('') }}>{t('addHoliday')}</Button>
      </SettingRow>
      <SettingRow icon={<Volume2 size={16} />} title={t('defaultSound')}>
        <Switch testId="default-sound" ariaLabel={t('defaultSound')} checked={sound} disabled={off} onCheckedChange={(v) => { setSound(v); queue({ settings: { default_sound: v } }) }} />
      </SettingRow>
      <SettingRow icon={<Layers size={16} />} title={t('grouping')}>
        <TextBox type="number" min={1} max={120} dir="ltr" aria-label={t('grouping')} className="!w-24" value={grouping} disabled={off}
          onChange={(e) => { const n = Number(e.target.value); setGrouping(n); queue({ settings: { grouping_window_minutes: Math.max(1, Math.min(120, n || 10)) } }) }} />
      </SettingRow>
    </TabBody>
  )
}

/** The morning brief and the automatic follow-up list — settings rows, saved as they change. */
function FollowupPanel({ data, queue }: { data: WorkspaceSettingsData; queue: (p: Patch) => void }) {
  const type = data.workspace.type
  const { t } = useTypeWords(type)
  const to = usePortalPath()
  const brief = useGate('followup.morning_brief')
  const tasks = useGate('followup.tasks')
  const f = (data.settings.settings.followup ?? {}) as { morning_brief?: boolean; morning_time?: string; tasks?: boolean }
  const [morning, setMorning] = useState(f.morning_brief !== false)
  const [time, setTime] = useState(f.morning_time ?? '08:00')
  const [auto, setAuto] = useState(f.tasks !== false)
  if (!data) return <Skeleton className="h-24" />
  const send = (next: { morning_brief: boolean; morning_time: string; tasks: boolean }) => queue({ settings: { followup: next } })

  return (
    <TabBody testid="followup-panel">
      <LockedNote entitlement="followup.morning_brief" />
      <LockedNote entitlement="followup.tasks" />
      <SettingRow icon={<Sunrise size={16} />} title={t('followupBrief')}>
        <TextBox type="time" dir="ltr" aria-label={t('followupBriefTime')} className="!w-28" value={time} disabled={!brief.editable || !morning}
          onChange={(e) => { setTime(e.target.value); send({ morning_brief: morning, morning_time: e.target.value, tasks: auto }) }} />
        <Switch testId="followup-brief" ariaLabel={t('followupBrief')} checked={morning} disabled={!brief.editable} onCheckedChange={(v) => { setMorning(v); send({ morning_brief: v, morning_time: time, tasks: auto }) }} />
      </SettingRow>
      <SettingRow icon={<ListChecks size={16} />} title={t('followupTasks')} hint={t('followupNote')}>
        <Switch testId="followup-tasks" ariaLabel={t('followupTasks')} checked={auto} disabled={!tasks.editable} onCheckedChange={(v) => { setAuto(v); send({ morning_brief: morning, morning_time: time, tasks: v }) }} />
      </SettingRow>
      <SettingRow icon={<Workflow size={16} />} title={<Link to={to('/alerts')} data-testid="alert-rules-link" className="text-brand-600 hover:underline">{t('alertRules')}</Link>} />
    </TabBody>
  )
}

/**
 * SETTINGS-NOTIF-TEAM-001 — the team tab held four panels one under another (over 8,000px with a full send log).
 * Each is now a part of its own, one press away and an address of its own (`team=`): who receives what, who is told
 * per project, what was sent, and how each message looks.
 */
/** The team tab's part, read from and written to the address (`team=`), so a link opens the part it names. */
function useTeamPart(): [TeamPart, (k: TeamPart) => void] {
  const [params, setParams] = useSearchParams()
  const part: TeamPart = (['reach', 'projects', 'log', 'templates'] as const).find((k) => k === params.get('team')) ?? 'reach'
  const setPart = (k: TeamPart) => { const p = new URLSearchParams(params); p.set('team', k); setParams(p, { replace: true }) }
  return [part, setPart]
}

/**
 * DELIVERY-LOG-FIT-001 — the team tab's parts sit on the tab bar's own line, at its end, instead of a line of their
 * own: one line less above the send log.
 */
function TeamParts({ data }: { data: WorkspaceSettingsData }) {
  const { t } = useTypeWords(data.workspace.type)
  const [part, setPart] = useTeamPart()
  return (
    <PillTabs size="sm" label={t('tTeam')} testid="team-parts" active={part} onChange={setPart} items={[
      { key: 'reach', label: t('teamReach'), icon: Users },
      { key: 'projects', label: t('teamProjects'), icon: FolderKanban },
      { key: 'log', label: t('teamLog'), icon: ScrollText },
      { key: 'templates', label: t('teamTemplates'), icon: LayoutTemplate },
    ]} />
  )
}

function TeamPanels() {
  const [part] = useTeamPart()
  return (
    <TabBody testid="internal-team">
      {part === 'reach' && <TeamNotifications />}
      {part === 'projects' && <NotificationRecipients />}
      {part === 'log' && <DeliveryLog />}
      {part === 'templates' && <NotificationTemplates />}
    </TabBody>
  )
}
