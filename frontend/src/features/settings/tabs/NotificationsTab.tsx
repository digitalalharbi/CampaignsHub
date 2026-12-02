import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Bell, BellRing, CalendarClock, Check, ChevronDown, Clock, FolderKanban, Globe, Languages, Lock, Mail, MessageCircle, Moon, Newspaper, RadioTower, Send, Sparkles, Sunrise, Zap, type LucideIcon } from 'lucide-react'
import { useNotifPrefs, useSaveNotifPrefs, useSendDigestNow, useSendSampleAlert, type DigestKind, type CatalogueType, type Importance, type NotifPrefs, type Rhythm } from '../api'
import { CATEGORY_LABELS, CATEGORY_NOTES, TYPE_LABELS, TYPE_NOTES, words } from '../messageLabels'
import { Switch } from '@/components/ui/Switch'
import { Skeleton } from '@/components/ui/States'
import { ChannelsPanel } from '../ChannelsPanel'
import { SettingRow } from '../SettingRow'
import { SendNowChip } from '../SendNowChip'
import { sendNowFailure, sendNowWord } from '../sendNowWords'
import { MobileAndSoundCard } from '@/features/notifications/MobileAndSoundCard'
import { MutedTypes } from '@/features/notifications/MutedTypes'
import { getBriefSettings, isUpgradeRequired, saveBriefSettings, type BriefSettings } from '@/features/notifications/followupApi'
import { useUi } from '@/stores/ui'

/**
 * NOTIF-ONE-PAGE-001 — the personal notification centre (Owner, 2026-12-02: «معقدة جدا… بسّطها مثل الأنظمة العالمية»,
 * then «حتى التفاصيل وطريقة العرض»).
 *
 * It replaces three cards stacked over eleven screens (7,467 px measured on Production): the preferences centre, «الصوت
 * وإشعارات الجوال» and «المتابعة وموجز الصباح», two of which edited the same quiet hours and the same project list with
 * their own save buttons. Now it is drawn the way mature products draw it:
 *
 * - four underlined tabs, each fitting one screen;
 * - every change saves itself, with one quiet «تم الحفظ» at the end of the tab bar — no save button to forget;
 * - the alerts are a matrix with a channel icon per column and real checkboxes, the categories in a side list;
 * - everything else is a settings row: a name at the start, its control at the end.
 *
 * The rules of MAIL-011 are unchanged: the server sends EFFECTIVE values and this screen renders them; account messages
 * have no switch; a rhythm is offered only where one exists; a rhythm into a summary the person does not receive says so.
 */

type Tab = 'alerts' | 'summaries' | 'channels' | 'scope'
type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

const WEEKDAYS: Record<number, { ar: string; en: string }> = {
  7: { ar: 'الأحد', en: 'Sunday' }, 1: { ar: 'الاثنين', en: 'Monday' }, 2: { ar: 'الثلاثاء', en: 'Tuesday' },
  3: { ar: 'الأربعاء', en: 'Wednesday' }, 4: { ar: 'الخميس', en: 'Thursday' }, 5: { ar: 'الجمعة', en: 'Friday' }, 6: { ar: 'السبت', en: 'Saturday' },
}

const FREQ = [
  { value: 'realtime', ar: 'فوري', en: 'Immediately' },
  { value: 'hourly', ar: 'كل ساعة', en: 'Hourly' },
  { value: 'daily', ar: 'يومي', en: 'Daily' },
]

/** Short, because the column says «التوقيت»: «يومي» is «with the daily summary». */
const RHYTHM: Record<Rhythm, { ar: string; en: string }> = {
  immediate: { ar: 'فوري', en: 'Instant' },
  daily: { ar: 'يومي', en: 'Daily' },
  weekly: { ar: 'أسبوعي', en: 'Weekly' },
  monthly: { ar: 'شهري', en: 'Monthly' },
}

const KIND: Record<DigestKind, { ar: string; en: string }> = {
  daily: { ar: 'يومي', en: 'Daily' },
  weekly: { ar: 'أسبوعي', en: 'Weekly' },
  monthly: { ar: 'شهري', en: 'Monthly' },
}

/**
 * Below this card width the two grids become lists: on a phone a five-column matrix would scroll sideways.
 * Measured on the card, not the window, so the same rule holds beside the account menu and on a tablet.
 */
const NARROW_PX = 600

function useNarrow(el: HTMLElement | null): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < NARROW_PX))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return narrow
}

/** How long a burst of changes waits before it is written: one request for a run of clicks. */
const SAVE_AFTER_MS = 600

/**
 * A select that reads as text until it is pointed at — the inline dropdown of Linear, Notion and GitHub.
 * The small type applies under a mouse only; a touch screen keeps the global 16px, or iOS zooms on focus.
 */
const ghost = 'h-8 whitespace-nowrap rounded-md border-0 bg-transparent px-1.5 text-text-secondary hover:bg-surface-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-40 [@media(pointer:fine)]:!text-xs'
const field = 'h-8 rounded-lg border border-border bg-surface px-2 text-text-primary disabled:opacity-40 [@media(pointer:fine)]:!text-xs'
const hairline = <span aria-hidden className="inline-block h-px w-3 bg-border-strong align-middle" />

export function NotificationsTab() {
  const ar = useUi((u) => u.locale) === 'ar'
  const qc = useQueryClient()
  const { data, isLoading } = useNotifPrefs()
  const save = useSaveNotifPrefs()
  const digestNow = useSendDigestNow()
  const sampleAlert = useSendSampleAlert()
  const briefQuery = useQuery({ queryKey: ['followup', 'settings'], queryFn: getBriefSettings, retry: false })

  const [p, setPrefs] = useState<NotifPrefs | null>(null)
  const [brief, setBriefState] = useState<BriefSettings | null>(null)
  const [tab, setTab] = useState<Tab>('alerts')
  const [group, setGroup] = useState<string | null>(null)
  const [state, setState] = useState<SaveState>('idle')
  const [card, setCard] = useState<HTMLDivElement | null>(null)
  const narrow = useNarrow(card)

  const latest = useRef<NotifPrefs | null>(null)
  const latestBrief = useRef<BriefSettings | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<{ prefs: boolean; brief: boolean }>({ prefs: false, brief: false })

  useEffect(() => { if (data && !pending.current.prefs) { setPrefs(data); latest.current = data } }, [data])
  useEffect(() => { if (briefQuery.data && !pending.current.brief) { setBriefState(briefQuery.data); latestBrief.current = briefQuery.data } }, [briefQuery.data])

  /** Only what this screen controls; `categories` is the older map a stored row already holds and is never rewritten. */
  const bodyOf = (x: NotifPrefs) => {
    const types: NotifPrefs['types'] = {}
    for (const g of x.catalogue) {
      for (const t of g.types) {
        if (t.mandatory || t.digest_switch !== null) continue
        types[t.key] = x.types[t.key]
      }
    }
    return {
      channels: x.channels, types, quiet_hours: x.quiet_hours, frequency: x.frequency, project_ids: x.project_ids,
      digests: x.digests, timezone: x.timezone, locale: x.locale, digest_hour: x.digest_hour,
      digest_weekday: x.digest_weekday, digest_monthday: x.digest_monthday,
    }
  }

  const flush = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const want = { ...pending.current }
    pending.current = { prefs: false, brief: false }
    if (!want.prefs && !want.brief) return
    setState('saving')
    try {
      if (want.prefs && latest.current) await save.mutateAsync(bodyOf(latest.current))
      const b = latestBrief.current
      if (want.brief && b) {
        await saveBriefSettings({ brief_enabled: b.brief_enabled, brief_time: b.brief_time, brief_channels: b.brief_channels })
        void qc.invalidateQueries({ queryKey: ['followup'] })
      }
      void qc.invalidateQueries({ queryKey: ['notifications', 'alert-settings'] })
      setState('saved')
    } catch {
      pending.current = { prefs: pending.current.prefs || want.prefs, brief: pending.current.brief || want.brief }
      setState('failed')
    }
  }
  const schedule = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void flush() }, SAVE_AFTER_MS)
  }
  // Leaving the page never drops a change that was waiting for its turn.
  useEffect(() => () => { if (timer.current) void flush() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const setP = (next: NotifPrefs) => { latest.current = next; setPrefs(next); pending.current.prefs = true; schedule() }
  const setBrief = (next: BriefSettings) => { latestBrief.current = next; setBriefState(next); pending.current.brief = true; schedule() }

  /** The rows that are alerts. Digest rows are summaries, and live on their own tab. */
  const groups = useMemo(
    () => (p?.catalogue ?? [])
      .map((g) => ({ key: g.key, types: g.types.filter((t) => t.digest_switch === null) }))
      .filter((g) => g.types.length > 0),
    [p?.catalogue],
  )

  if (isLoading || !p) return <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-96" /></div>

  const label = (map: Record<string, { ar: string; en: string }>, key: string) => words(map, key, ar)
  const t2 = (w: { ar: string; en: string }) => (ar ? w.ar : w.en)
  const activeGroup = groups.find((g) => g.key === group) ?? groups[0]
  const wa = p.whatsapp ?? { provider_configured: false, opted_in: false, opted_out: false, number_hint: null }
  const chName = (c: 'in_app' | 'email' | 'whatsapp') => (c === 'in_app' ? (ar ? 'داخل النظام' : 'in-app') : c === 'email' ? (ar ? 'بريد' : 'email') : (ar ? 'واتساب' : 'WhatsApp'))

  const sendDigest = async (kind: DigestKind): Promise<string> => {
    try {
      const r = await digestNow.mutateAsync(kind)
      return sendNowWord(ar, r.state, r.reason)
    } catch (e) {
      return sendNowWord(ar, sendNowFailure(e))
    }
  }
  const sendSample = async (): Promise<string> => {
    try {
      return sendNowWord(ar, (await sampleAlert.mutateAsync()).state)
    } catch (e) {
      return sendNowWord(ar, sendNowFailure(e))
    }
  }

  const setType = (key: string, patch: Partial<NotifPrefs['types'][string]>) =>
    setP({ ...p, types: { ...p.types, [key]: { ...p.types[key], ...patch } } })

  /** A real checkbox, named for the row and the channel. */
  const box = (name: string, channel: 'in_app' | 'email' | 'whatsapp', checked: boolean, onChange: (v: boolean) => void, disabled = false, testId?: string) => (
    <input type="checkbox" className="h-4 w-4 cursor-pointer disabled:cursor-not-allowed disabled:opacity-35" aria-label={`${name} — ${chName(channel)}`} data-testid={testId} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
  )
  /** A fact rather than a choice: always sent (a lock), planned (a dashed box), or a channel this message never uses. */
  const fact = (name: string, channel: 'in_app' | 'email' | 'whatsapp', kind: 'locked' | 'na' | 'soon', testId?: string) =>
    kind === 'locked'
      ? <span role="img" aria-label={`${name} — ${chName(channel)}: ${ar ? 'دائم' : 'Always'}`} className="inline-flex text-text-muted"><Lock size={14} aria-hidden /></span>
      : kind === 'soon'
        ? <span role="img" data-testid={testId} aria-label={`${name} — ${chName(channel)}: ${ar ? 'قريبًا' : 'Soon'}`} className="inline-block h-4 w-4 rounded border border-dashed border-border-strong align-middle" />
        : hairline

  /** A rhythm pointing at a summary this person does not receive. */
  const strandedBy = (t: CatalogueType): DigestKind | null => {
    const r = p.types[t.key]?.rhythm
    if (r === 'daily' && !p.digests.daily) return 'daily'
    if (r === 'weekly' && !p.digests.weekly) return 'weekly'
    if (r === 'monthly' && !p.digests.monthly) return 'monthly'
    return null
  }

  type Value = NotifPrefs['types'][string]
  const inAppCell = (t: CatalogueType, value: Value, name: string) => t.channels?.in_app === false
    ? fact(name, 'in_app', 'na')
    : t.mandatory ? fact(name, 'in_app', 'locked') : box(name, 'in_app', value.in_app, (v) => setType(t.key, { in_app: v }), !p.channels.in_app)
  const emailCell = (t: CatalogueType, value: Value, name: string) =>
    t.mandatory ? fact(name, 'email', 'locked') : box(name, 'email', value.email, (v) => setType(t.key, { email: v }), !p.channels.email)
  const waCellOf = (t: CatalogueType, value: Value, name: string) => t.channels?.whatsapp === 'never'
    ? fact(name, 'whatsapp', 'na')
    : !wa.provider_configured
      ? fact(name, 'whatsapp', 'soon', `whatsapp-soon-${t.key}`)
      : box(name, 'whatsapp', wa.opted_in && value.whatsapp === true, (v) => setType(t.key, { whatsapp: v }), !wa.opted_in, `whatsapp-${t.key}`)
  const timingCell = (t: CatalogueType, value: Value, name: string) => {
    if (t.mandatory) return <span className="px-1.5 text-xs text-text-muted">{ar ? 'دائمًا' : 'Always'}</span>
    if (t.rhythms.length <= 1) return <span className="px-1.5 text-xs text-text-muted">{t2(RHYTHM.immediate)}</span>
    const stranded = strandedBy(t)
    const warn = stranded && (ar ? `لن تصلك هذه الرسالة لأن الملخص ${t2(KIND[stranded])} غير مفعّل لديك.` : `This will not reach you: your ${stranded} summary is off.`)
    return (
      <span className="flex items-center gap-0.5">
        <select className={ghost} aria-label={`${name} — ${ar ? 'التوقيت' : 'when'}`} value={value.rhythm} onChange={(e) => setType(t.key, { rhythm: e.target.value as Rhythm })}>
          {t.rhythms.map((r) => <option key={r} value={r}>{t2(RHYTHM[r])}</option>)}
        </select>
        <select className={ghost} aria-label={`${name} — ${ar ? 'الأهمية' : 'importance'}`} value={value.min_severity ?? ''} onChange={(e) => setType(t.key, { min_severity: (e.target.value || null) as Importance | null })}>
          <option value="">{ar ? 'كل المستويات' : 'Every level'}</option>
          <option value="warning">{ar ? 'تحذير فأعلى' : 'Warnings up'}</option>
          <option value="critical">{ar ? 'حرج فقط' : 'Critical only'}</option>
        </select>
        {warn && <span role="img" className="text-warning" title={warn} aria-label={warn}><AlertTriangle size={14} aria-hidden /></span>}
      </span>
    )
  }

  const head = (icon: ReactNode, text: string, extra?: ReactNode) => (
    <th className="w-16 pb-2 text-center align-bottom">
      <span className="inline-flex flex-col items-center gap-1 text-[11px] font-semibold text-text-muted">
        <span className="text-text-secondary" aria-hidden>{icon}</span>
        <span>{text}</span>
        {extra}
      </span>
    </th>
  )

  // ── التنبيهات ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const alertsPanel = (
    <div className="@container" data-testid="alerts-panel">
    <div className="flex flex-col gap-3 @4xl:flex-row @4xl:gap-5">
      <nav aria-label={ar ? 'الفئات' : 'Categories'} className="flex shrink-0 flex-wrap gap-1 @4xl:w-40 @4xl:flex-col @4xl:flex-nowrap @4xl:border-e @4xl:border-border @4xl:pe-3">
        {groups.map((g) => {
          const on = g.key === activeGroup?.key
          return (
            <button
              key={g.key}
              type="button"
              aria-pressed={on}
              data-testid={`alert-group-${g.key}`}
              title={label(CATEGORY_NOTES, g.key)}
              onClick={() => setGroup(g.key)}
              className={`flex h-8 shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold transition-colors @4xl:h-9 @4xl:gap-3 @4xl:px-3 ${on ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}
            >
              {label(CATEGORY_LABELS, g.key)}
              <span className={`tnum text-xs ${on ? 'text-white/80' : 'text-text-muted'}`}>{g.types.length}</span>
            </button>
          )
        })}
      </nav>

      {activeGroup && narrow && (
        <ul className="min-w-0 flex-1" data-testid="alerts-list">
          {activeGroup.types.map((t) => {
            const value = p.types[t.key] ?? { email: false, in_app: true, rhythm: 'immediate' as Rhythm }
            const name = label(TYPE_LABELS, t.key)
            return (
              <li key={t.key} data-testid={`alert-row-${t.key}`} className="border-b border-border py-2.5 last:border-0">
                <div className="text-sm text-text-primary">{name}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-text-muted">
                  <span className="inline-flex items-center gap-1.5"><Bell size={14} aria-hidden />{inAppCell(t, value, name)}</span>
                  <span className="inline-flex items-center gap-1.5"><Mail size={14} aria-hidden />{emailCell(t, value, name)}</span>
                  <span className="inline-flex items-center gap-1.5"><MessageCircle size={14} aria-hidden />{waCellOf(t, value, name)}</span>
                  {timingCell(t, value, name)}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {activeGroup && !narrow && (
        <div className="min-w-0 flex-1 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="pb-2 text-start align-bottom text-[11px] font-semibold text-text-muted">{label(CATEGORY_LABELS, activeGroup.key)}</th>
                {head(<Bell size={15} />, ar ? 'داخل النظام' : 'In-app')}
                {head(<Mail size={15} />, ar ? 'البريد' : 'Email')}
                {head(<MessageCircle size={15} />, ar ? 'واتساب' : 'WhatsApp', !wa.provider_configured ? <span className="-mt-1 text-[10px] font-normal">{ar ? 'قريبًا' : 'Soon'}</span> : undefined)}
                <th className="w-[180px] pb-2 text-start align-bottom text-[11px] font-semibold text-text-muted">{ar ? 'التوقيت' : 'When'}</th>
              </tr>
            </thead>
            <tbody>
              {activeGroup.types.map((t) => {
                const value = p.types[t.key] ?? { email: false, in_app: true, rhythm: 'immediate' as Rhythm }
                const name = label(TYPE_LABELS, t.key)

                return (
                  <tr key={t.key} data-testid={`alert-row-${t.key}`} className="h-10 border-b border-border last:border-0">
                    <td className="whitespace-nowrap pe-3 text-text-primary">
                      <span title={TYPE_NOTES[t.key] ? label(TYPE_NOTES, t.key) : undefined}>{name}</span>
                    </td>
                    <td className="text-center">{inAppCell(t, value, name)}</td>
                    <td className="text-center">{emailCell(t, value, name)}</td>
                    <td className="text-center">{waCellOf(t, value, name)}</td>
                    <td>{timingCell(t, value, name)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
    </div>
  )

  // ── الملخصات ───────────────────────────────────────────────────────────────────────────────────────────────────────
  /** The project-summary row keeps the catalogue's own names, so «ملخص المشاريع اليومي» reads the same here as in the mail. */
  const digestTypeLabel = (kind: DigestKind) => {
    const type = p.catalogue.flatMap((g) => g.types).find((t) => t.digest_switch === kind)
    return type ? label(TYPE_LABELS, type.key) : `${ar ? 'ملخص المشاريع' : 'Projects summary'} — ${t2(KIND[kind])}`
  }
  const digestBox = (key: keyof NotifPrefs['digests'], aria: string) => (
    <input
      type="checkbox"
      className="h-4 w-4 cursor-pointer"
      aria-label={aria}
      data-testid={`digest-${key}`}
      checked={p.digests[key] === true}
      onChange={(e) => setP({ ...p, digests: { ...p.digests, [key]: e.target.checked } })}
    />
  )
  const perProject = { daily: 'per_project', weekly: 'per_project_weekly', monthly: 'per_project_monthly' } as const
  const kinds: DigestKind[] = ['daily', 'weekly', 'monthly']
  const cell = 'w-[22%] px-2 text-center'
  const rowHead = 'pe-3 text-start text-sm font-normal text-text-primary'
  const locked = isUpgradeRequired(briefQuery.error)

  const kindBox = (key: keyof NotifPrefs['digests'], aria: string, k: DigestKind) => (
    <label key={key} className="inline-flex items-center gap-1.5 text-xs text-text-secondary">{digestBox(key, aria)}{t2(KIND[k])}</label>
  )
  const summariesList = (
    <div data-testid="summaries-list">
      <SettingRow title={ar ? 'ملخص المشاريع' : 'Projects summary'}>{kinds.map((k) => kindBox(k, digestTypeLabel(k), k))}</SettingRow>
      <SettingRow testId="per-project-reports" title={ar ? 'تقرير كل مشروع' : 'A report per project'}>
        {kinds.map((k) => kindBox(perProject[k], `${ar ? 'تقرير كل مشروع' : 'A report per project'} — ${t2(KIND[k])}`, k))}
      </SettingRow>
      <SettingRow testId="spend-summary" title={ar ? 'ملخص الإنفاق' : 'Spend summary'}>{kindBox('spend_summary', ar ? 'ملخص الإنفاق — أسبوعي' : 'Spend summary — weekly', 'weekly')}</SettingRow>
      <SettingRow icon={<Clock size={16} />} title={ar ? 'يصل' : 'Arrives'}>
        <select id="digest-hour" aria-label={ar ? 'ساعة وصول الملخص' : 'Summary arrives at'} className={field} value={String(p.digest_hour)} onChange={(e) => setP({ ...p, digest_hour: Number(e.target.value) })}>
          {Array.from({ length: 24 }, (_, h) => <option key={h} value={String(h)}>{`${h}:00`}</option>)}
        </select>
        <select id="digest-weekday" aria-label={ar ? 'يوم الملخص الأسبوعي' : 'Weekly summary on'} className={field} value={String(p.digest_weekday)} onChange={(e) => setP({ ...p, digest_weekday: Number(e.target.value) })}>
          {[7, 1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={String(d)}>{t2(WEEKDAYS[d])}</option>)}
        </select>
        <select id="digest-monthday" aria-label={ar ? 'يوم الملخص الشهري' : 'Monthly summary on day'} className={field} value={String(p.digest_monthday)} onChange={(e) => setP({ ...p, digest_monthday: Number(e.target.value) })}>
          {Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={String(i + 1)}>{ar ? `يوم ${i + 1}` : `Day ${i + 1}`}</option>)}
        </select>
      </SettingRow>
      <SettingRow icon={<Send size={16} />} title={ar ? 'أرسل لي الآن' : 'Send me now'}>
        {kinds.map((k) => <SendNowChip key={k} testId={`send-now-${k}`} label={t2(KIND[k])} run={() => sendDigest(k)} />)}
      </SettingRow>
    </div>
  )

  const summariesPanel = (
    <div className="flex flex-col gap-1" data-testid="summaries-panel">
      {narrow ? summariesList : (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className="pb-2" />
              {kinds.map((k) => <th key={k} className="pb-2 text-center text-[11px] font-semibold text-text-muted">{t2(KIND[k])}</th>)}
            </tr>
          </thead>
          <tbody className="[&>tr]:h-11 [&>tr]:border-b [&>tr]:border-border">
            <tr>
              <th scope="row" className={rowHead}>{ar ? 'ملخص المشاريع' : 'Projects summary'}</th>
              {kinds.map((k) => <td key={k} className={cell}>{digestBox(k, digestTypeLabel(k))}</td>)}
            </tr>
            <tr data-testid="per-project-reports">
              <th scope="row" className={rowHead}>{ar ? 'تقرير كل مشروع' : 'A report per project'}</th>
              {kinds.map((k) => <td key={k} className={cell}>{digestBox(perProject[k], `${ar ? 'تقرير كل مشروع' : 'A report per project'} — ${t2(KIND[k])}`)}</td>)}
            </tr>
            <tr data-testid="spend-summary">
              <th scope="row" className={rowHead}>{ar ? 'ملخص الإنفاق' : 'Spend summary'}</th>
              <td className={cell}>{hairline}</td>
              <td className={cell}>{digestBox('spend_summary', ar ? 'ملخص الإنفاق — أسبوعي' : 'Spend summary — weekly')}</td>
              <td className={cell}>{hairline}</td>
            </tr>
            <tr>
              <th scope="row" className={`${rowHead} !text-text-secondary`}><span className="inline-flex items-center gap-1.5"><Clock size={13} aria-hidden /> {ar ? 'يصل' : 'Arrives'}</span></th>
              <td className={cell}>
                <select id="digest-hour" aria-label={ar ? 'ساعة وصول الملخص' : 'Summary arrives at'} className={ghost} value={String(p.digest_hour)} onChange={(e) => setP({ ...p, digest_hour: Number(e.target.value) })}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={String(h)}>{`${h}:00`}</option>)}
                </select>
              </td>
              <td className={cell}>
                <select id="digest-weekday" aria-label={ar ? 'يوم الملخص الأسبوعي' : 'Weekly summary on'} className={ghost} value={String(p.digest_weekday)} onChange={(e) => setP({ ...p, digest_weekday: Number(e.target.value) })}>
                  {[7, 1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={String(d)}>{t2(WEEKDAYS[d])}</option>)}
                </select>
              </td>
              <td className={cell}>
                <select id="digest-monthday" aria-label={ar ? 'يوم الملخص الشهري' : 'Monthly summary on day'} className={ghost} value={String(p.digest_monthday)} onChange={(e) => setP({ ...p, digest_monthday: Number(e.target.value) })}>
                  {Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={String(i + 1)}>{ar ? `يوم ${i + 1}` : `Day ${i + 1}`}</option>)}
                </select>
              </td>
            </tr>
            <tr className="!border-0">
              <th scope="row" className={`${rowHead} !text-text-secondary`}><span className="inline-flex items-center gap-1.5"><Send size={13} aria-hidden /> {ar ? 'تجربة' : 'Try it'}</span></th>
              {kinds.map((k) => (
                <td key={k} className={cell}>
                  <SendNowChip testId={`send-now-${k}`} label={ar ? 'أرسل لي الآن' : 'Send me now'} run={() => sendDigest(k)} />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      )}

      <div className="border-t border-border">
        <SettingRow testId="followup-prefs" icon={<Sunrise size={16} />} title={ar ? 'موجز الصباح' : 'Morning brief'}>
          {locked ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-text-muted" data-testid="upgrade-lock"><Lock size={13} aria-hidden /> {ar ? 'غير متاح في باقتك' : 'Not in your plan'}</span>
          ) : brief && (
            <>
              {(['in_app', 'email'] as const).map((ch) => (
                <label key={ch} className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    data-testid={`brief-channel-${ch}`}
                    className="h-4 w-4"
                    disabled={!brief.brief_enabled}
                    checked={brief.brief_channels.includes(ch)}
                    onChange={() => setBrief({ ...brief, brief_channels: brief.brief_channels.includes(ch) ? brief.brief_channels.filter((x) => x !== ch) : [...brief.brief_channels, ch] })}
                  />
                  {ch === 'in_app' ? (ar ? 'داخل النظام' : 'In-app') : (ar ? 'البريد' : 'Email')}
                </label>
              ))}
              <input type="time" dir="ltr" data-testid="brief-time" aria-label={ar ? 'وقت موجز الصباح' : 'Morning brief time'} className={field} disabled={!brief.brief_enabled} value={brief.brief_time} onChange={(e) => setBrief({ ...brief, brief_time: e.target.value })} />
              <Switch testId="brief-enabled" ariaLabel={ar ? 'موجز الصباح' : 'Morning brief'} checked={brief.brief_enabled} onCheckedChange={(v) => setBrief({ ...brief, brief_enabled: v })} />
            </>
          )}
        </SettingRow>
        <SettingRow icon={<Sparkles size={16} />} title={ar ? 'التوصيات المعتمدة في الملخص' : 'Approved recommendations in the summary'}>
          <Switch ariaLabel={ar ? 'أدرج التوصيات المعتمدة في الملخص' : 'Include approved recommendations in the summary'} checked={p.digests.recommendations} onCheckedChange={(v) => setP({ ...p, digests: { ...p.digests, recommendations: v } })} />
        </SettingRow>
      </div>
    </div>
  )

  // ── القنوات والصوت ─────────────────────────────────────────────────────────────────────────────────────────────────
  const channelsPanel = (
    <div data-testid="channels-tab">
      <ChannelsPanel p={p} setP={setP} ar={ar} />
      <MobileAndSoundCard />
      <SettingRow icon={<Zap size={16} />} title={ar ? 'تنبيه تجريبي' : 'Sample alert'}>
        <SendNowChip testId="send-sample-alert" label={ar ? 'أرسل تنبيهًا تجريبيًا' : 'Send a sample alert'} run={sendSample} />
      </SettingRow>
    </div>
  )

  // ── الجدولة والمشاريع ──────────────────────────────────────────────────────────────────────────────────────────────
  const scopePanel = (
    <div data-testid="scope-panel">
      <SettingRow testId="projects-scope" icon={<FolderKanban size={16} />} title={ar ? 'المشاريع' : 'Projects'}>
        <ProjectsPicker p={p} setP={setP} ar={ar} />
      </SettingRow>
      <SettingRow testId="quiet-hours" icon={<Moon size={16} />} title={ar ? 'ساعات الهدوء' : 'Quiet hours'} hint={ar ? 'رسائل الحساب والأمان تصلك فورًا دائمًا.' : 'Account and security messages always arrive at once.'}>
        <input id="qs" type="time" dir="ltr" aria-label={ar ? 'ساعات الهدوء — من' : 'Quiet hours — from'} className={field} disabled={!p.quiet_hours.enabled} value={p.quiet_hours.start} onChange={(e) => setP({ ...p, quiet_hours: { ...p.quiet_hours, start: e.target.value } })} />
        <span className="text-xs text-text-muted" aria-hidden>{ar ? '←' : '→'}</span>
        <input id="qe" type="time" dir="ltr" aria-label={ar ? 'ساعات الهدوء — إلى' : 'Quiet hours — to'} className={field} disabled={!p.quiet_hours.enabled} value={p.quiet_hours.end} onChange={(e) => setP({ ...p, quiet_hours: { ...p.quiet_hours, end: e.target.value } })} />
        <Switch ariaLabel={ar ? 'ساعات الهدوء' : 'Quiet hours'} checked={p.quiet_hours.enabled} onCheckedChange={(v) => setP({ ...p, quiet_hours: { ...p.quiet_hours, enabled: v } })} />
      </SettingRow>
      <SettingRow icon={<Mail size={16} />} title={ar ? 'تنبيهات البريد الفورية' : 'Instant alert emails'}>
        <Switch ariaLabel={ar ? 'تنبيهات البريد الفورية' : 'Instant alert emails'} checked={p.digests.alerts} onCheckedChange={(v) => setP({ ...p, digests: { ...p.digests, alerts: v } })} />
      </SettingRow>
      <SettingRow icon={<Bell size={16} />} title={ar ? 'إشعارات داخل النظام' : 'In-app notifications'}>
        <select id="freq" aria-label={ar ? 'تكرار الإشعارات داخل النظام' : 'In-app frequency'} className={field} value={p.frequency} onChange={(e) => setP({ ...p, frequency: e.target.value as NotifPrefs['frequency'] })}>
          {FREQ.map((f) => <option key={f.value} value={f.value}>{ar ? f.ar : f.en}</option>)}
        </select>
      </SettingRow>
      <SettingRow icon={<Globe size={16} />} title={ar ? 'المنطقة الزمنية' : 'Timezone'}>
        <select id="tz" aria-label={ar ? 'المنطقة الزمنية' : 'Timezone'} className={field} value={p.timezone} onChange={(e) => setP({ ...p, timezone: e.target.value })}>
          {p.available_timezones.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </SettingRow>
      <SettingRow icon={<Languages size={16} />} title={ar ? 'لغة الرسائل' : 'Message language'}>
        <select id="mail-locale" aria-label={ar ? 'لغة الرسائل' : 'Message language'} className={field} value={p.locale} onChange={(e) => setP({ ...p, locale: e.target.value as 'ar' | 'en' })}>
          <option value="ar">العربية</option>
          <option value="en">English</option>
        </select>
      </SettingRow>
      <MutedTypes />
    </div>
  )

  const tabs: { key: Tab; label: string; icon: LucideIcon }[] = [
    { key: 'alerts', label: ar ? 'التنبيهات' : 'Alerts', icon: BellRing },
    { key: 'summaries', label: ar ? 'الملخصات' : 'Summaries', icon: Newspaper },
    { key: 'channels', label: ar ? 'القنوات' : 'Channels', icon: RadioTower },
    { key: 'scope', label: ar ? 'الجدولة' : 'Schedule', icon: CalendarClock },
  ]

  return (
    // `min-w-0` so the tables can scroll themselves inside a flex column (SETTINGS-MOBILE-OVERFLOW-001).
    <div ref={setCard} className="min-w-0 rounded-2xl border border-border bg-surface p-3 sm:p-4" data-testid="notif-center">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {/* The product's pill bar (analytics, the live report): an icon, a word, the chosen one filled. */}
        <div role="tablist" aria-label={ar ? 'إعدادات الإشعارات' : 'Notification settings'} className="flex items-center gap-1 rounded-2xl border border-border bg-surface-secondary p-1">
          {tabs.map((x) => {
            const on = tab === x.key
            const Icon = x.icon
            return (
              <button
                key={x.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(x.key)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold transition-colors active:scale-95 sm:px-4 ${on ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}
              >
                <Icon size={15} className="hidden shrink-0 sm:inline" aria-hidden />
                {x.label}
              </button>
            )
          })}
        </div>
        <span data-testid="notif-save-state" aria-live="polite" className={`inline-flex shrink-0 items-center gap-1 text-xs ${state === 'failed' ? 'text-danger' : 'text-text-muted'}`}>
          {state === 'saving' && (ar ? 'جارٍ الحفظ…' : 'Saving…')}
          {state === 'saved' && <><Check size={13} className="text-success" aria-hidden /> {ar ? 'تم الحفظ' : 'Saved'}</>}
          {state === 'failed' && (
            <button type="button" onClick={() => { pending.current.prefs = true; void flush() }} className="underline">
              {ar ? 'تعذّر الحفظ — أعد المحاولة' : 'Not saved — retry'}
            </button>
          )}
        </span>
      </div>

      {!p.channels.email && (
        <p className="mt-3 text-xs text-warning">{ar ? 'البريد مغلق كليًا: لا يصلك بريد إلا رسائل الحساب والأمان.' : 'Email is off entirely: only account and security messages reach your inbox.'}</p>
      )}

      <div role="tabpanel" className="pt-4">
        {tab === 'alerts' && alertsPanel}
        {tab === 'summaries' && summariesPanel}
        {tab === 'channels' && channelsPanel}
        {tab === 'scope' && scopePanel}
      </div>
    </div>
  )
}

/**
 * The projects this person hears about, as a picker rather than eleven pills: «كل المشاريع» or «3 من 11», the list on hover.
 * It opens under the pointer and closes when the pointer leaves (the Owner's rule for menus), and on a click for touch.
 * Every project is ticked under «كل المشاريع»; the last one cannot be unticked, because an empty list means every project.
 */
function ProjectsPicker({ p, setP, ar }: { p: NotifPrefs; setP: (x: NotifPrefs) => void; ar: boolean }) {
  const [open, setOpen] = useState(false)
  const close = useRef<ReturnType<typeof setTimeout> | null>(null)
  const all = p.project_ids === null
  const chosen = p.project_ids ?? []
  const isOn = (id: string) => all || chosen.includes(id)
  const count = all ? p.projects.length : chosen.length

  const toggle = (id: string) => {
    const current = all ? p.projects.map((x) => x.id) : chosen
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    if (next.length === 0) return
    setP({ ...p, project_ids: next.length === p.projects.length ? null : next })
  }
  const box = useRef<HTMLDivElement | null>(null)
  const enter = () => { if (close.current) clearTimeout(close.current); setOpen(true) }
  const leave = () => { close.current = setTimeout(() => setOpen(false), 150) }
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  useEffect(() => () => { if (close.current) clearTimeout(close.current) }, [])

  if (p.projects.length === 0) return <span className="text-xs text-text-muted">{ar ? 'لا توجد مشاريع' : 'No projects'}</span>

  return (
    <div ref={box} className="relative" onMouseEnter={enter} onMouseLeave={leave}>
      <button
        type="button"
        data-testid="projects-picker"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-text-primary hover:bg-surface-hover"
      >
        {all ? (ar ? 'كل المشاريع' : 'Every project') : (ar ? `${count} من ${p.projects.length}` : `${count} of ${p.projects.length}`)}
        <ChevronDown size={13} className={`text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className="absolute end-0 top-full z-30 mt-1 w-72 rounded-xl border border-border bg-surface p-1.5" role="group" aria-label={ar ? 'المشاريع' : 'Projects'}>
          <label className="flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm font-semibold text-text-primary hover:bg-surface-hover">
            <input type="checkbox" data-testid="projects-all" className="h-4 w-4" checked={all} onChange={() => setP({ ...p, project_ids: null })} />
            {ar ? 'كل المشاريع' : 'Every project'}
          </label>
          <div className="my-1 h-px bg-border" />
          <div className="max-h-64 overflow-y-auto">
            {p.projects.map((x) => {
              // Client-qualified: project names are only unique inside a client (MAIL-010).
              const full = x.client_name ? `${x.client_name} · ${x.name}` : x.name
              const shown = x.client_name && x.client_name !== x.name ? full : x.name
              return (
                <label key={x.id} className="flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm text-text-primary hover:bg-surface-hover">
                  <input type="checkbox" className="h-4 w-4" aria-label={full} checked={isOn(x.id)} onChange={() => toggle(x.id)} />
                  <span className="truncate">{shown}</span>
                </label>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
