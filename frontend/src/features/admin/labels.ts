import { SYSTEM_ROLE_LABELS } from '@/features/settings/roleLabels'

/**
 * Human names for the codes the platform stores (ADMIN-100).
 *
 * The console was printing raw enum keys at a reader — `self_serve_company`, `in_house_team`,
 * `past_due`, `trialing`. Those are column values, not words: they tell somebody who already knows
 * the schema what they already knew, and tell everybody else nothing. Worse, they are English
 * identifiers sitting in an Arabic-first interface, so half the page silently stopped being Arabic.
 *
 * Unknown codes are TITLE-CASED rather than hidden or replaced with a guess. A plan code the owner
 * invented five minutes ago in `/admin/billing` must still read as something, and inventing a
 * translation for it would be worse than showing a tidied version of what it actually is.
 */

type Label = { ar: string; en: string }

const ACCOUNT_TYPES: Record<string, Label> = {
  agency: { ar: 'وكالة', en: 'Agency' },
  freelancer: { ar: 'مستقل', en: 'Freelancer' },
  brand: { ar: 'علامة تجارية', en: 'Brand' },
  in_house_team: { ar: 'فريق تسويق داخلي', en: 'In-house team' },
  self_serve_company: { ar: 'شركة تدير حملاتها', en: 'Self-serve company' },
  unset: { ar: 'غير محدّد', en: 'Not set' },
}

/** The same words as `AccountState::label()` on the server: a chip in the queue reads like the row it counts. */
const ACCOUNT_STATES: Record<string, Label> = {
  draft: { ar: 'غير مكتمل', en: 'Incomplete' },
  email_verification_required: { ar: 'بانتظار تأكيد البريد', en: 'Awaiting email verification' },
  mobile_verification_required: { ar: 'بانتظار تأكيد الجوال', en: 'Awaiting mobile verification' },
  pending_approval: { ar: 'قيد المراجعة', en: 'Under review' },
  approved_awaiting_payment: { ar: 'معتمد — بانتظار الدفع', en: 'Approved — awaiting payment' },
  payment_pending: { ar: 'بانتظار تأكيد الدفع', en: 'Awaiting payment confirmation' },
  active: { ar: 'نشط', en: 'Active' },
  past_due: { ar: 'متأخر السداد', en: 'Past due' },
  suspended: { ar: 'موقوف', en: 'Suspended' },
  rejected: { ar: 'مرفوض', en: 'Rejected' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
  expired: { ar: 'منتهٍ', en: 'Expired' },
}

const SUBSCRIPTION_STATES: Record<string, Label> = {
  active: { ar: 'نشط', en: 'Active' },
  trialing: { ar: 'تجربة', en: 'Trial' },
  past_due: { ar: 'متأخر السداد', en: 'Past due' },
  unpaid: { ar: 'غير مسدّد', en: 'Unpaid' },
  paused: { ar: 'موقوف مؤقتًا', en: 'Paused' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
  expired: { ar: 'منتهٍ', en: 'Expired' },
}

/** `some_code` → `Some code`. The honest fallback for anything not named above. */
function titleCase(code: string): string {
  const words = code.replace(/[_-]+/g, ' ').trim()

  return words.charAt(0).toUpperCase() + words.slice(1)
}

function look(table: Record<string, Label>, code: string, ar: boolean): string {
  const hit = table[code]

  return hit ? (ar ? hit.ar : hit.en) : titleCase(code)
}

/** ADMIN-CODES-ON-SCREEN-001 — a membership's own state; «suspended» was printed as the column value. */
const MEMBERSHIP_STATES: Record<string, Label> = {
  active: { ar: 'نشطة', en: 'Active' },
  pending: { ar: 'بانتظار القبول', en: 'Awaiting acceptance' },
  invited: { ar: 'مدعو', en: 'Invited' },
  suspended: { ar: 'العضوية موقوفة', en: 'Membership suspended' },
  inactive: { ar: 'غير نشطة', en: 'Inactive' },
  removed: { ar: 'أُزيلت', en: 'Removed' },
}

export const accountTypeLabel = (code: string, ar: boolean) => look(ACCOUNT_TYPES, code, ar)
export const accountStateLabel = (code: string, ar: boolean) => look(ACCOUNT_STATES, code, ar)
export const subscriptionStateLabel = (code: string, ar: boolean) => look(SUBSCRIPTION_STATES, code, ar)
export const membershipStateLabel = (code: string, ar: boolean) => look(MEMBERSHIP_STATES, code, ar)

export type RoleName = { slug: string; name: string; label?: { ar: string; en: string } }

/** The workspace's own name for a role (its label, or the product's name for a ready-made one); the slug only when nothing else is known. */
export function roleWord(slug: string, roles: RoleName[], ar: boolean): string {
  const role = roles.find((r) => r.slug === slug)
  if (role?.label) return ar ? role.label.ar : role.label.en
  const preset = SYSTEM_ROLE_LABELS[slug]
  if (preset) return ar ? preset.ar : preset.en

  return role?.name ?? slug
}

/**
 * Plan names come from the database, so there is no table to look them up in.
 *
 * `none` is the one code with a meaning worth stating: a tenant on no plan is a real state, and
 * «None» reads as missing data where «بلا خطة» reads as the fact it is.
 */
export function planLabel(code: string, ar: boolean): string {
  if (code === 'none') return ar ? 'بلا خطة' : 'No plan'
  // ADMIN-PLAN-WORDS-001 — the codes a workspace is registered under, which are not catalogue plans: «Salla subscribed» read as a plan.
  const stored = STORED_PLAN_CODES[code]
  if (stored) return ar ? stored.ar : stored.en
  if (code.startsWith('zid-')) return ar ? 'عبر زد' : 'Through Zid'

  return titleCase(code)
}

const STORED_PLAN_CODES: Record<string, Label> = {
  trial: { ar: 'تجربة', en: 'Trial' },
  'salla-trial': { ar: 'تجربة عبر سلة', en: 'Trial through Salla' },
  'salla-subscribed': { ar: 'اشتراك عبر سلة', en: 'Subscribed through Salla' },
  'zid-subscribed': { ar: 'اشتراك عبر زد', en: 'Subscribed through Zid' },
}

/**
 * ADMIN-PLAN-WORDS-001 — a workspace's plan as the reader names it: the subscription's own plan in the reader's language, else the
 * code it registered under in words. A complimentary subscription says so, because nothing is ever charged for it.
 */
export function workspacePlanLabel(t: { subscription_plan: string | null; plan?: { code: string | null; name: string | null; name_ar: string | null; complimentary: boolean } | null }, ar: boolean): string {
  const p = t.plan
  const name = p ? ((ar ? p.name_ar : null) || p.name || (p.code ? planLabel(p.code, ar) : null)) : null
  const base = name ?? planLabel(t.subscription_plan ?? 'none', ar)

  return p?.complimentary ? `${base} · ${ar ? 'مجاني' : 'Complimentary'}` : base
}

/** The attention rows the overview returns, in the reader's language. */
export const ATTENTION_LABELS: Record<string, Label> = {
  registrations_pending: { ar: 'طلبات تسجيل بانتظار المراجعة', en: 'Registrations awaiting review' },
  // PLATFORM-INBOX-ATTENTION-001
  registrations_unverified: { ar: 'تسجيلات متوقفة عند التحقق', en: 'Registrations stuck at verification' },
  platform_inbox_unread: { ar: 'رسائل غير مقروءة في الوارد', en: 'Unread in the inbox' },
  service_requests_new: { ar: 'طلبات خدمات بدون مسؤول', en: 'Service requests with no owner' },
  subscriptions_past_due: { ar: 'اشتراكات متأخرة السداد', en: 'Subscriptions past due' },
  tenants_suspended: { ar: 'مساحات موقوفة', en: 'Suspended workspaces' },
  users_without_membership: { ar: 'مستخدمون بلا مساحة عمل', en: 'People with no workspace' },
  connections_need_reconnect: { ar: 'حسابات إعلانية تحتاج إعادة ربط', en: 'Ad accounts needing reconnection' },
}

/** TIME-COUNTED-001 — the same rows when there is exactly one: «1 رسائل غير مقروءة» reads as a mistake beside its badge. */
const ATTENTION_ONE: Record<string, Label> = {
  registrations_pending: { ar: 'طلب تسجيل بانتظار المراجعة', en: 'Registration awaiting review' },
  registrations_unverified: { ar: 'تسجيل متوقف عند التحقق', en: 'Registration stuck at verification' },
  platform_inbox_unread: { ar: 'رسالة غير مقروءة في الوارد', en: 'Unread in the inbox' },
  service_requests_new: { ar: 'طلب خدمة بدون مسؤول', en: 'Service request with no owner' },
  subscriptions_past_due: { ar: 'اشتراك متأخر السداد', en: 'Subscription past due' },
  tenants_suspended: { ar: 'مساحة موقوفة', en: 'Suspended workspace' },
  users_without_membership: { ar: 'مستخدم بلا مساحة عمل', en: 'Person with no workspace' },
  connections_need_reconnect: { ar: 'حساب إعلاني يحتاج إعادة ربط', en: 'Ad account needing reconnection' },
}

export function attentionLabel(key: string, count: number, ar: boolean): string {
  const w = (count === 1 ? ATTENTION_ONE[key] : undefined) ?? ATTENTION_LABELS[key]

  return w ? (ar ? w.ar : w.en) : key
}

/**
 * ADMIN-CONTROL-SAVE-001 — what a grant gives, in words. The grants form listed portal section keys («collaborations», «roster») and
 * module codes («paid_media») as its choices; an unknown key still shows as itself rather than disappearing.
 */
const GRANTABLE: Record<string, Label> = {
  alerts: { ar: 'التنبيهات', en: 'Alerts' }, analytics: { ar: 'التحليلات', en: 'Analytics' }, approvals: { ar: 'الموافقات', en: 'Approvals' },
  audit: { ar: 'السجل', en: 'Audit trail' }, billing: { ar: 'الفوترة', en: 'Billing' }, campaigns: { ar: 'الحملات', en: 'Campaigns' },
  clients: { ar: 'العملاء', en: 'Clients' }, collaborations: { ar: 'التعاونات', en: 'Collaborations' }, connections: { ar: 'الاتصالات', en: 'Connections' },
  content: { ar: 'المحتويات', en: 'Content' }, dashboard: { ar: 'الرئيسية', en: 'Home' }, deliverables: { ar: 'التسليمات', en: 'Deliverables' },
  files: { ar: 'الملفات', en: 'Files' }, integrations: { ar: 'التكاملات', en: 'Integrations' }, invoices: { ar: 'الفواتير', en: 'Invoices' },
  messages: { ar: 'الرسائل', en: 'Messages' }, messaging: { ar: 'المحادثات', en: 'Conversations' }, payments: { ar: 'المدفوعات', en: 'Payments' },
  plans: { ar: 'الخطط', en: 'Plans' }, profile: { ar: 'الملف الشخصي', en: 'Profile' }, projects: { ar: 'المشاريع', en: 'Projects' },
  quotes: { ar: 'عروض الأسعار', en: 'Quotes' }, reports: { ar: 'التقارير', en: 'Reports' }, requests: { ar: 'الطلبات', en: 'Requests' },
  roster: { ar: 'قائمة المؤثرين', en: 'Roster' }, settings: { ar: 'الإعدادات', en: 'Settings' }, status: { ar: 'الحالة', en: 'Status' },
  subscriptions: { ar: 'الاشتراكات', en: 'Subscriptions' }, tasks: { ar: 'المهام', en: 'Tasks' }, taxonomies: { ar: 'التصنيفات', en: 'Taxonomies' },
  team: { ar: 'الفريق', en: 'Team' }, tenants: { ar: 'المساحات', en: 'Workspaces' },
  paid_media: { ar: 'الإعلانات الممولة', en: 'Paid media' }, influencer_marketing: { ar: 'تسويق المؤثرين', en: 'Influencer marketing' },
}

export function grantableLabel(key: string, ar: boolean): string {
  const l = GRANTABLE[key]
  return l ? (ar ? l.ar : l.en) : key
}
