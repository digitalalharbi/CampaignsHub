import { canonicalPlatform } from '@/lib/platforms'
import { days as countedDays, hours as countedHours, minutes as countedMinutes } from '@/lib/counted'
import { parseDate } from '@/lib/datetime'

/**
 * INTEG-CONTROL-001 — the integrations control centre's decisions, with no screen in them.
 *
 * Everything the page says about a source comes from the fields the server already returns for it
 * (`health`, `last_synced_at`, `next_sync_at`); this file only orders and phrases them. Nothing here
 * invents a state: an account whose health the server did not name is simply not an issue.
 */

export interface SourceAccount {
  id: string
  provider: string
  account_type: string | null
  name: string
  external_id: string
  parent_name?: string | null
  currency?: string | null
  health?: string
  last_synced_at: string | null
  last_sync_attempt_at?: string | null
  next_sync_at?: string | null
  access_lost_at?: string | null
  is_demo?: boolean
}

export type SourceKind = 'ads' | 'store' | 'site'

/** What family a linked source belongs to — a store and a measurement property are sources too. */
export function sourceKind(a: Pick<SourceAccount, 'provider' | 'account_type'>): SourceKind {
  if (a.account_type === 'store' || a.provider === 'salla' || a.provider === 'zid') return 'store'
  if (a.provider === 'ga4' || a.account_type === 'property' || a.account_type === 'measurement') return 'site'
  return 'ads'
}

export type IssueAction = 'relink' | 'sync' | 'details'

export interface Issue {
  accountId: string
  provider: string
  name: string
  health: string
  /** Higher is more urgent. Ordering is by what is lost, not by how many alerts name it. */
  weight: number
  action: IssueAction
  ar: string
  en: string
}

/** Health → how urgent, what to do next, and the sentence. A healthy or still-starting source has no entry. */
const ISSUES: Record<string, { weight: number; action: IssueAction; ar: string; en: string }> = {
  revoked: { weight: 100, action: 'relink', ar: 'أُلغي الإذن، لن تصل بيانات جديدة', en: 'Access was revoked, no new data will arrive' },
  access_lost: { weight: 90, action: 'relink', ar: 'فُقد الوصول للحساب، يحتاج إعادة ربط', en: 'Access to the account was lost, it needs relinking' },
  insights_not_authorised: { weight: 80, action: 'relink', ar: 'صلاحية قراءة الأداء ناقصة على هذا الحساب', en: 'The permission to read performance is missing on this account' },
  currency_unknown: { weight: 70, action: 'details', ar: 'العملة غير معروفة، المبالغ محجوبة', en: 'Currency unknown, money is withheld' },
  failed: { weight: 60, action: 'sync', ar: 'فشلت آخر مزامنة', en: 'The last sync failed' },
  delayed: { weight: 40, action: 'sync', ar: 'البيانات متأخرة عن موعدها', en: 'Data is late' },
}

/** The sources that need a person, most costly first; ties by name so the list does not shuffle between loads. */
export function buildIssues(accounts: SourceAccount[], connectionNotConnected: ReadonlySet<string> = new Set()): Issue[] {
  const out: Issue[] = []
  for (const a of accounts) {
    const rule = a.health ? ISSUES[a.health] : undefined
    if (rule) {
      out.push({ accountId: a.id, provider: a.provider, name: a.name, health: a.health as string, ...rule })
    } else if (connectionNotConnected.has(canonicalPlatform(a.provider))) {
      // The authorisation under a platform is broken though this account's own health has not caught up yet.
      out.push({ accountId: a.id, provider: a.provider, name: a.name, health: 'connection', weight: 85, action: 'relink', ar: 'الاتصال بالمنصة يحتاج إعادة ربط', en: 'The platform connection needs relinking' })
    }
  }

  return out.sort((x, y) => y.weight - x.weight || x.name.localeCompare(y.name))
}

/**
 * How long ago, in plain words and Latin digits. `null` for an empty or unreadable value, so the
 * caller shows «—» rather than a guess. The exact moment stays available beside it (title).
 */
export function relativeTime(iso: string | null | undefined, now: Date, ar: boolean): string | null {
  if (!iso) return null
  const then = parseDate(iso)
  if (Number.isNaN(then.getTime())) return null

  const sec = Math.round((now.getTime() - then.getTime()) / 1000)
  if (sec < 0) return ar ? 'بعد قليل' : 'shortly'
  if (sec < 60) return ar ? 'الآن' : 'just now'

  const min = Math.floor(sec / 60)
  if (min < 60) return ar ? `قبل ${since(min, 'دقيقة', 'دقيقتين', countedMinutes)}` : `${min}m ago`

  const hour = Math.floor(min / 60)
  if (hour < 24) return ar ? `قبل ${since(hour, 'ساعة', 'ساعتين', countedHours)}` : `${hour}h ago`

  const day = Math.floor(hour / 24)
  return ar ? `قبل ${since(day, 'يوم', 'يومين', countedDays)}` : `${day}d ago`
}

/**
 * TIME-COUNTED-001 — the same words looking forward: «بعد دقيقتين», «بعد ساعة», «بعد يومين», never «بعد 2 دقيقتان» or
 * «بعد 1 ساعة». A time already passed is due now.
 */
export function relativeUntil(iso: string | null | undefined, now: Date, ar: boolean): string | null {
  if (!iso) return null
  const then = parseDate(iso)
  if (Number.isNaN(then.getTime())) return null

  const sec = Math.round((then.getTime() - now.getTime()) / 1000)
  if (sec <= 0) return ar ? 'الآن' : 'due now'
  if (sec < 60) return ar ? 'خلال أقل من دقيقة' : 'in under a minute'

  const min = Math.round(sec / 60)
  if (min < 60) return ar ? `بعد ${since(min, 'دقيقة', 'دقيقتين', countedMinutes)}` : `in ${min}m`

  const hour = Math.round(min / 60)
  if (hour < 48) return ar ? `بعد ${since(hour, 'ساعة', 'ساعتين', countedHours)}` : `in ${hour}h`

  const day = Math.round(hour / 24)
  return ar ? `بعد ${since(day, 'يوم', 'يومين', countedDays)}` : `in ${day}d`
}

/**
 * After «قبل» one and two are said as words, the dual in its genitive form: «قبل ساعة», «قبل ساعتين», never
 * «قبل 1 ساعة» or «قبل 2 ساعتان». From three on the counted form reads right: «قبل 3 ساعات», «قبل 11 ساعة».
 */
function since(n: number, one: string, two: string, counted: (n: number, locale: 'ar') => string): string {
  if (n === 1) return one
  if (n === 2) return two

  return counted(n, 'ar')
}

/** The newest successful sync across the linked sources, or null when none has ever succeeded. */
export function latestSuccess(accounts: Pick<SourceAccount, 'last_synced_at'>[]): string | null {
  let best: string | null = null
  let bestTime = -Infinity
  for (const a of accounts) {
    if (!a.last_synced_at) continue
    const t = new Date(a.last_synced_at).getTime()
    if (!Number.isNaN(t) && t > bestTime) {
      best = a.last_synced_at
      bestTime = t
    }
  }

  return best
}

/**
 * INTEG-SYNC-ALL-001 — the accounts whose only next step is a sync, so one press can run them all.
 * A relink needs a person's consent screen and is never part of it.
 */
export const syncableIssues = (issues: readonly Issue[]): Issue[] => issues.filter((i) => i.action === 'sync')
