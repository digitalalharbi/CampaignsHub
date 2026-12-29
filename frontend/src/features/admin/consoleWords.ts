import { fmtDateTime } from '@/lib/datetime'
import { providerLabel } from '@/features/campaigns/labels'
import type { AuditEntry } from './api'

/**
 * ADMIN-OVERVIEW-002 — what the console did, in words.
 *
 * The overview printed the audit code itself — «support.request» ten times in a row, in English, in an Arabic-first page.
 * A known code reads as a short action; an unknown one falls back to its family (a visit, a platform change), and the code
 * stays available to the reader in the row's tooltip, never as the row's text.
 */

type Words = { ar: string; en: string }

const EXACT: Record<string, Words> = {
  'support.request': { ar: 'طلب دخول لمساحة', en: 'Workspace visit requested' },
  // ADMIN-AUDIT-WORDS-002 — an agent's change request and what became of it, never the family word «الوكلاء» alone.
  // ADMIN-AUDIT-WORDS-003 — a change sent to an ad platform reads as that, not as the family word «حملة».
  'campaign.provider_write': { ar: 'تغيير على منصة الإعلانات', en: 'Change sent to the ad platform' },
  'agents.proposal.created': { ar: 'طلب تغيير من وكيل', en: 'Agent change requested' },
  'agents.proposal.blocked': { ar: 'طلب تغيير أوقفته قاعدة', en: 'Agent change blocked by a rule' },
  'agents.proposal.amended': { ar: 'تعديل طلب تغيير', en: 'Change request amended' },
  'agents.proposal.rejected': { ar: 'رفض طلب تغيير', en: 'Change request rejected' },
  'agents.proposal.executed': { ar: 'تنفيذ طلب تغيير', en: 'Change request executed' },
  'agents.proposal.mismatch': { ar: 'المنصة لم تُظهر التغيير كما طُلب', en: 'The platform did not show the change as asked' },
  'agents.proposal.decided_on_whatsapp': { ar: 'قرار طلب تغيير عبر واتساب', en: 'Change request decided on WhatsApp' },
  'support.session.started': { ar: 'بدء دخول لمساحة', en: 'Workspace visit started' },
  'support.session.ended': { ar: 'إنهاء دخول لمساحة', en: 'Workspace visit ended' },
  'support.refused': { ar: 'رُفض دخول لمساحة', en: 'Workspace visit refused' },
  'support.write': { ar: 'تعديل أثناء الدخول', en: 'Change during a visit' },
  'platform.tenant.status_changed': { ar: 'تغيير حالة مساحة', en: 'Workspace status changed' },
  'platform.tenant.owner_invitation_reissued': { ar: 'إعادة إصدار دعوة المالك', en: 'Owner invitation reissued' },
  'platform.tenant.limit_set': { ar: 'تعديل حدّ مساحة', en: 'Workspace limit set' },
  'platform.tenant.capability_set': { ar: 'تعديل خاصية مساحة', en: 'Workspace feature set' },
  'platform.tenant.sections_set': { ar: 'فتح أو إغلاق أقسام مساحة', en: 'Workspace sections opened or closed' },
  'platform.tenant.addon_granted': { ar: 'منح إضافة لمساحة', en: 'Add-on granted' },
  'platform.member.added': { ar: 'إضافة عضو', en: 'Member added' },
  'platform.member.invitation_reissued': { ar: 'إعادة إصدار دعوة عضو', en: 'Member invitation reissued' },
  'platform.plan.updated': { ar: 'تعديل خطة', en: 'Plan updated' },
  'platform.plan.capability_set': { ar: 'تعديل خصائص خطة', en: 'Plan features set' },
  'platform.plan_migration.scheduled': { ar: 'جدولة نقل باقة', en: 'Plan migration scheduled' },
  'platform.plan_migration.withdrawn': { ar: 'سحب نقل باقة', en: 'Plan migration withdrawn' },
  'platform.settings.updated': { ar: 'تعديل إعدادات النظام', en: 'System settings updated' },
  'platform.portal_conflict.resolved': { ar: 'حل تعارض بوابة', en: 'Portal conflict resolved' },
  'platform.ai_key.updated': { ar: 'تعديل مفتاح الذكاء الاصطناعي', en: 'AI key updated' },
  'platform.ai_key.generated': { ar: 'إنشاء مفتاح خادم الذكاء الاصطناعي', en: 'AI server key generated' },
  'platform.ai_allowance.updated': { ar: 'تعديل حصة الذكاء الاصطناعي', en: 'AI allowance updated' },
  'platform.credits.adjusted': { ar: 'تعديل رصيد استخدام', en: 'Usage credit adjusted' },
  'platform.addon.updated': { ar: 'تعديل إضافة', en: 'Add-on updated' },
  'platform.usage_meter.updated': { ar: 'تعديل عدّاد استخدام', en: 'Usage meter updated' },
  'platform.tax.edition_updated': { ar: 'تعديل ضريبة القيمة المضافة', en: 'VAT updated' },
  // ADMIN-AUDIT-002 — the codes the platform trail is mostly made of.
  'user.login': { ar: 'تسجيل دخول', en: 'Signed in' },
  'user.logout': { ar: 'تسجيل خروج', en: 'Signed out' },
  'mcp.tool.called': { ar: 'استدعاء أداة من المحادثة', en: 'Connector tool called' },
  'mcp.token.created': { ar: 'إنشاء ربط محادثة', en: 'Connector created' },
  'mcp.token.revoked': { ar: 'إلغاء ربط محادثة', en: 'Connector revoked' },
  'mcp.token.access_changed': { ar: 'تعديل صلاحيات ربط محادثة', en: 'Connector access changed' },
  'mcp.oauth.approved': { ar: 'اعتماد ربط محادثة', en: 'Connector approved' },
  'mcp.platform.workspaces_listed': { ar: 'عرض المساحات من المحادثة', en: 'Workspaces listed from the connector' },
  'mcp.proposal.decided': { ar: 'قرار على اقتراح من المحادثة', en: 'Proposal decided from the connector' },
  'mcp.plan.approved': { ar: 'اعتماد خطة تغييرات من المحادثة', en: 'Change plan approved from the connector' },
  'mcp.budget.changed': { ar: 'تعديل ميزانية من المحادثة', en: 'Budget changed from the connector' },
  'mcp.launch.published': { ar: 'نشر حملة من المحادثة', en: 'Campaign published from the connector' },
  'security.password_changed': { ar: 'تغيير كلمة المرور', en: 'Password changed' },
  'security.two_factor.challenge_passed': { ar: 'نجح التحقق بخطوتين', en: 'Two-step check passed' },
  'security.two_factor.challenge_failed': { ar: 'فشل التحقق بخطوتين', en: 'Two-step check failed' },
  'security.two_factor.disabled': { ar: 'إيقاف التحقق بخطوتين', en: 'Two-step verification turned off' },
  'registration.started': { ar: 'بدء تسجيل', en: 'Registration started' },
  'registration.approved': { ar: 'اعتماد تسجيل', en: 'Registration approved' },
  'registration.rejected': { ar: 'رفض تسجيل', en: 'Registration rejected' },
  'registration.info_requested': { ar: 'طلب معلومات من مسجّل', en: 'More information requested' },
  'registration.decision.made': { ar: 'قرار على تسجيل', en: 'Registration decided' },
  'subscription.created': { ar: 'إنشاء اشتراك', en: 'Subscription created' },
  'subscription.started': { ar: 'بدء اشتراك', en: 'Subscription started' },
  'subscription.renewed': { ar: 'تجديد اشتراك', en: 'Subscription renewed' },
  'subscription.plan_changed': { ar: 'تغيير خطة اشتراك', en: 'Subscription plan changed' },
  'subscription.invoice.issued': { ar: 'إصدار فاتورة اشتراك', en: 'Subscription invoice issued' },
  'subscription.invoice.paid': { ar: 'سداد فاتورة اشتراك', en: 'Subscription invoice paid' },
  'payment.attempted': { ar: 'محاولة دفع', en: 'Payment attempted' },
  'payment.status_changed': { ar: 'تغيّر حالة دفع', en: 'Payment status changed' },
}

/** Longest prefix first, so `platform.integration.meta` wins over `platform.integration`. */
const FAMILIES: Array<[string, Words]> = [
  ['platform.integration.meta', { ar: 'تعديل تطبيق ميتا', en: 'Meta app changed' }],
  ['platform.integration.provider', { ar: 'تعديل مزوّد تكامل', en: 'Integration provider changed' }],
  ['platform.integration', { ar: 'تعديل تكامل', en: 'Integration changed' }],
  ['platform.tenant.addon_', { ar: 'تعديل إضافة لمساحة', en: 'Workspace add-on changed' }],
  ['platform.tenant', { ar: 'تعديل مساحة', en: 'Workspace changed' }],
  ['platform.subscription', { ar: 'تعديل اشتراك', en: 'Subscription changed' }],
  ['platform.member', { ar: 'تعديل عضوية', en: 'Membership changed' }],
  ['platform.user', { ar: 'تعديل وصول مستخدم', en: 'User access changed' }],
  ['platform.capability', { ar: 'تعديل خاصية', en: 'Feature changed' }],
  ['platform.plan', { ar: 'تعديل خطة', en: 'Plan changed' }],
  ['support', { ar: 'دخول لمساحة', en: 'Workspace visit' }],
  ['platform', { ar: 'إجراء في المنصة', en: 'Platform change' }],
  ['mcp', { ar: 'إجراء من المحادثة', en: 'Connector action' }],
  ['security', { ar: 'إجراء أمان', en: 'Security event' }],
  ['auth', { ar: 'رمز دخول', en: 'Sign-in code' }],
  ['user', { ar: 'دخول وخروج', en: 'Sign-in' }],
  ['registration', { ar: 'تسجيل جديد', en: 'Registration' }],
  ['subscription.invoice', { ar: 'فاتورة اشتراك', en: 'Subscription invoice' }],
  ['subscription.payment', { ar: 'دفعة اشتراك', en: 'Subscription payment' }],
  ['subscription', { ar: 'اشتراك', en: 'Subscription' }],
  ['payment', { ar: 'دفعة', en: 'Payment' }],
  ['account', { ar: 'حالة حساب', en: 'Account state' }],
  ['access', { ar: 'صلاحيات', en: 'Access' }],
  ['settings', { ar: 'إعدادات مساحة', en: 'Workspace settings' }],
  ['report', { ar: 'تقرير', en: 'Report' }],
  ['campaign', { ar: 'حملة', en: 'Campaign' }],
  ['project', { ar: 'مشروع', en: 'Project' }],
  ['client', { ar: 'عميل', en: 'Client' }],
  ['integration', { ar: 'تكامل', en: 'Integration' }],
  ['agents', { ar: 'الوكلاء', en: 'Agents' }],
  ['agent', { ar: 'الوكلاء', en: 'Agents' }],
  ['automation', { ar: 'الأتمتة', en: 'Automation' }],
  ['notifications', { ar: 'التنبيهات', en: 'Notifications' }],
  ['funding', { ar: 'الميزانيات', en: 'Budgets' }],
  ['lead', { ar: 'العملاء المحتملون', en: 'Leads' }],
  ['influencer', { ar: 'المؤثرون', en: 'Influencers' }],
  ['salla', { ar: 'سلة', en: 'Salla' }],
  ['commerce', { ar: 'المتاجر', en: 'Stores' }],
  ['mail', { ar: 'البريد', en: 'Mail' }],
  ['request', { ar: 'طلب', en: 'Request' }],
]

export function consoleActionLabel(code: string, ar: boolean): string {
  const exact = EXACT[code]
  if (exact) return ar ? exact.ar : exact.en
  const family = FAMILIES.find(([prefix]) => code.startsWith(prefix))
  if (family) return ar ? family[1].ar : family[1].en

  return code
}

/** The kinds a row's mark is drawn from. */
export type ConsoleKind = 'visit' | 'connector' | 'signin' | 'money' | 'access' | 'change'

export function consoleKind(code: string): ConsoleKind {
  if (code.startsWith('support.')) return 'visit'
  if (code.startsWith('mcp.')) return 'connector'
  if (code.startsWith('user.') || code.startsWith('security.') || code.startsWith('auth.')) return 'signin'
  if (code.startsWith('subscription') || code.startsWith('payment') || code.startsWith('plan.')) return 'money'
  if (code.startsWith('access.') || code.startsWith('platform.member') || code.startsWith('platform.user') || code.startsWith('settings.team')) return 'access'

  return 'change'
}

const KEYS: Record<string, Words> = {
  tool: { ar: 'الأداة', en: 'Tool' },
  status: { ar: 'الحالة', en: 'Status' },
  plan: { ar: 'الخطة', en: 'Plan' },
  module: { ar: 'الخاصية', en: 'Feature' },
  disabled: { ar: 'موقوفة', en: 'Off' },
  enabled: { ar: 'مفعّلة', en: 'On' },
  carried: { ar: 'مشمولة', en: 'Included' },
  workspaces: { ar: 'المساحات', en: 'Workspaces' },
  read_only: { ar: 'قراءة فقط', en: 'Read only' },
  platform_owner: { ar: 'مالك المنصة', en: 'Platform owner' },
  role: { ar: 'الدور', en: 'Role' },
  limit: { ar: 'الحد', en: 'Limit' },
  metric: { ar: 'المقياس', en: 'Metric' },
  mode: { ar: 'النوع', en: 'Mode' },
  amount: { ar: 'المبلغ', en: 'Amount' },
  currency: { ar: 'العملة', en: 'Currency' },
  account_state: { ar: 'حالة الحساب', en: 'Account state' },
  reason: { ar: 'السبب', en: 'Reason' },
  portal: { ar: 'البوابة', en: 'Portal' },
  locale: { ar: 'اللغة', en: 'Language' },
  email: { ar: 'البريد', en: 'Email' },
  via: { ar: 'عن طريق', en: 'Via' },
  digests: { ar: 'الملخصات', en: 'Digests' },
  name: { ar: 'الاسم', en: 'Name' },
  slug: { ar: 'المعرّف', en: 'Handle' },
  provider: { ar: 'المنصة', en: 'Platform' },
  channel: { ar: 'القناة', en: 'Channel' },
  method: { ar: 'الطريقة', en: 'Method' },
  interval: { ar: 'الدورة', en: 'Interval' },
  expires_at: { ar: 'ينتهي', en: 'Expires' },
  // ADMIN-AUDIT-WORDS-001 — a visit's request rows and its end, in words.
  path: { ar: 'الصفحات', en: 'Pages' },
  ip: { ar: 'عنوان الجهاز', en: 'Device address' },
  ended_reason: { ar: 'سبب الإنهاء', en: 'Why it ended' },
  // ADMIN-AUDIT-WORDS-002 — the rest of the keys the console's own rows carry.
  count: { ar: 'العدد', en: 'Count' },
  agent: { ar: 'الوكيل', en: 'Agent' },
  action: { ar: 'الإجراء', en: 'Action' },
  decision: { ar: 'القرار', en: 'Decision' },
  daily_budget: { ar: 'الميزانية اليومية', en: 'Daily budget' },
  expected: { ar: 'المطلوب', en: 'Expected' },
  observed: { ar: 'ما ظهر على المنصة', en: 'Seen on the platform' },
  level: { ar: 'المستوى', en: 'Level' },
  account: { ar: 'الحساب الإعلاني', en: 'Ad account' },
  input: { ar: 'المدخلات', en: 'Input' },
}

/** ADMIN-AUDIT-WORDS-001 — a stored value said in words where the key has a known set; anything else as stored. */
const VALUES: Record<string, Record<string, Words>> = {
  method: {
    GET: { ar: 'قراءة', en: 'Read' },
    HEAD: { ar: 'قراءة', en: 'Read' },
    POST: { ar: 'إرسال', en: 'Send' },
    PUT: { ar: 'تعديل', en: 'Change' },
    PATCH: { ar: 'تعديل', en: 'Change' },
    DELETE: { ar: 'حذف', en: 'Delete' },
    // The second step of a sign-in shares the key.
    totp: { ar: 'تطبيق المصادقة', en: 'Authenticator app' },
    email: { ar: 'رمز بالبريد', en: 'Email code' },
    sms: { ar: 'رسالة نصية', en: 'Text message' },
    whatsapp: { ar: 'واتساب', en: 'WhatsApp' },
    recovery: { ar: 'رمز احتياطي', en: 'Recovery code' },
  },
  agent: {
    budget_guard: { ar: 'حارس الميزانية', en: 'Budget guard' },
    rules: { ar: 'قواعد الأتمتة', en: 'Automation rules' },
    assistant: { ar: 'المساعد', en: 'Assistant' },
    rebalance: { ar: 'إعادة التوزيع', en: 'Rebalance' },
    restore: { ar: 'الاسترجاع', en: 'Restore' },
  },
  action: {
    pause: { ar: 'إيقاف', en: 'Pause' },
    resume: { ar: 'تشغيل', en: 'Resume' },
    set_daily_budget: { ar: 'تعديل الميزانية اليومية', en: 'Change daily budget' },
    set_lifetime_budget: { ar: 'تعديل الميزانية الإجمالية', en: 'Change lifetime budget' },
    set_spend_limit: { ar: 'تعديل حد الإنفاق', en: 'Change spend limit' },
    rename: { ar: 'إعادة تسمية', en: 'Rename' },
    set_bid_strategy: { ar: 'تعديل استراتيجية المزايدة', en: 'Change bid strategy' },
    set_schedule: { ar: 'تعديل الجدولة', en: 'Change schedule' },
    set_targeting: { ar: 'تعديل الاستهداف', en: 'Change targeting' },
    set_placements: { ar: 'تعديل مواضع الظهور', en: 'Change placements' },
    set_creative: { ar: 'ربط محتوى', en: 'Attach creative' },
    create_ad_set: { ar: 'إنشاء مجموعة', en: 'Create ad group' },
    create_ad: { ar: 'إنشاء إعلان', en: 'Create ad' },
    // A platform write names the kind of change.
    budget: { ar: 'الميزانية', en: 'Budget' },
    status: { ar: 'الحالة', en: 'Status' },
  },
  level: {
    campaign: { ar: 'حملة', en: 'Campaign' },
    ad_set: { ar: 'مجموعة', en: 'Ad group' },
    ad: { ar: 'إعلان', en: 'Ad' },
    account: { ar: 'حساب', en: 'Account' },
  },
  decision: {
    approve: { ar: 'اعتماد', en: 'Approve' },
    reject: { ar: 'رفض', en: 'Reject' },
  },
  mode: {
    full: { ar: 'دخول كامل', en: 'Full access' },
    read: { ar: 'قراءة فقط', en: 'Read only' },
    cap: { ar: 'حد محدد', en: 'A set limit' },
    unlimited: { ar: 'بلا حد', en: 'No limit' },
    inherit: { ar: 'حسب الخطة', en: 'From the plan' },
  },
  ended_reason: {
    replaced: { ar: 'بدأ دخول آخر', en: 'Another visit started' },
    expired: { ar: 'انتهت المدة', en: 'Time ran out' },
    ended: { ar: 'أنهاه المالك', en: 'Ended by the owner' },
  },
  status: {
    active: { ar: 'نشطة', en: 'Active' },
    suspended: { ar: 'موقوفة', en: 'Suspended' },
    trialing: { ar: 'تجريبية', en: 'Trial' },
    past_due: { ar: 'متأخرة الدفع', en: 'Past due' },
    cancelled: { ar: 'ملغاة', en: 'Cancelled' },
    canceled: { ar: 'ملغاة', en: 'Cancelled' },
    expired: { ar: 'منتهية', en: 'Expired' },
    // An agent's change request.
    pending: { ar: 'بانتظار القرار', en: 'Waiting' },
    approved: { ar: 'معتمد', en: 'Approved' },
    executing: { ar: 'قيد التنفيذ', en: 'Executing' },
    executed: { ar: 'نُفّذ', en: 'Executed' },
    failed: { ar: 'تعذّر التنفيذ', en: 'Failed' },
    rejected: { ar: 'مرفوض', en: 'Rejected' },
    blocked: { ar: 'أوقفته قاعدة', en: 'Blocked' },
    superseded: { ar: 'حلّ محله طلب أحدث', en: 'Superseded' },
  },
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

/** Ids the reader cannot act on are left out of the row; the full record stays in the database. */
const HIDDEN = /(^id$|_id$|token|secret|password|hash)/i

function value(v: unknown, ar: boolean, key = ''): string {
  if (v === true) return ar ? 'نعم' : 'yes'
  if (v === false) return ar ? 'لا' : 'no'
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'object') return Array.isArray(v) ? v.map((x) => value(x, ar, key)).join(ar ? '، ' : ', ') : '…'
  const said = VALUES[key]?.[String(v)]
  if (said) return ar ? said.ar : said.en
  // A platform by the name the product gives it everywhere else.
  if (key === 'provider' && typeof v === 'string') return providerLabel(v, ar ? 'ar' : 'en')
  // A stored instant reads in the reader's clock, never as «2026-12-28T20:44:36+00:00».
  if (typeof v === 'string' && ISO_INSTANT.test(v)) return fmtDateTime(v)

  return String(v)
}

/**
 * What changed, as short label–value pairs: «الحالة: active → suspended» where both sides are known, «الأداة: analytics_store»
 * where only the new side exists. Never «— →», which reads as a value that was erased.
 */
export function changePairs(before: Record<string, unknown> | null, after: Record<string, unknown> | null, ar: boolean): Array<{ key: string; label: string; text: string }> {
  const b = before ?? {}
  const a = after ?? {}
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !HIDDEN.test(k))

  return keys.flatMap((k) => {
    const had = k in b && b[k] !== null && b[k] !== undefined
    const has = k in a
    if (had && has && value(b[k], ar, k) === value(a[k], ar, k)) return []
    const label = KEYS[k] ? (ar ? KEYS[k].ar : KEYS[k].en) : k
    const text = had && has ? `${value(b[k], ar, k)} → ${value(a[k], ar, k)}` : value(has ? a[k] : b[k], ar, k)

    return [{ key: k, label, text }]
  })
}

/** Visits are a family of their own on the board: they carry a different mark from a change to the platform. */
export const isVisit = (code: string) => code.startsWith('support.')

/** A run of one action by one person in one workspace, newest first. A row with a reason is never folded into another. */
export interface Run { first: AuditEntry; count: number; entries: AuditEntry[] }

export function fold(entries: AuditEntry[]): Run[] {
  const runs: Run[] = []
  for (const e of entries) {
    const last = runs[runs.length - 1]
    if (last && !e.reason && !last.first.reason && last.first.action === e.action && last.first.user_id === e.user_id && last.first.tenant_id === e.tenant_id && (last.first.via ?? null) === (e.via ?? null)) {
      last.count += 1
      last.entries.push(e)
    } else {
      runs.push({ first: e, count: 1, entries: [e] })
    }
  }

  return runs
}
