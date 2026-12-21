import type { AlertEvent, AlertSaid, AlertType } from './api'
import { alertNextAction } from './alertTaxonomy'
import { fmtDateTime } from '@/lib/datetime'
import { days, hours, minutes } from '@/lib/counted'

/* «كل 12 ساعة» · «كل ساعتين» · «كل يوم» — the time between alerts said as people say it (one, two, then the counted noun). */
function everyAr(m: number): string {
  const unit = m % 1440 === 0 ? { n: m / 1440, one: 'يوم', two: 'يومين', many: (n: number) => days(n, 'ar') }
    : m % 60 === 0 ? { n: m / 60, one: 'ساعة', two: 'ساعتين', many: (n: number) => hours(n, 'ar') }
      : { n: m, one: 'دقيقة', two: 'دقيقتين', many: (n: number) => minutes(n, 'ar') }

  return `كل ${unit.n === 1 ? unit.one : unit.n === 2 ? unit.two : unit.many(unit.n)}`
}
function everyEn(m: number): string {
  if (m % 1440 === 0) return m === 1440 ? 'Every day' : `Every ${days(m / 1440, 'en')}`
  if (m % 60 === 0) return m === 60 ? 'Every hour' : `Every ${hours(m / 60, 'en')}`

  return `Every ${minutes(m, 'en')}`
}

/**
 * ALERTS-ONE-PAGE-001 — the alerts page's words, in one place for the page, its table, its rules and its two pop-ups.
 * Arabic first; Saudi white professional voice (VOICE-STANDARD-002).
 */
export const COPY = {
  ar: {
    title: 'التنبيهات', subtitle: 'راقب الميزانية والنتائج والربط ومتابعة المهتمين، وتصرّف بسرعة.',
    settings: 'الإعدادات', deliveries: 'سجل الإرسال',
    all: 'الكل', active: 'نشِطة', snoozed: 'مؤجّلة', resolved: 'مُغلقة', none: 'لا يوجد شيء هنا.',
    queue_open: 'المفتوحة', queue_critical: 'الحرجة', queue_snoozed: 'المؤجّلة', queue_resolved: 'المُغلقة',
    no_rules: 'لا توجد قاعدة مراقبة في مساحة العمل هذه — لن يصل أي تنبيه حتى تُضاف واحدة.',
    suggest_anomaly: 'ابدأ بـ«يوم غير معتاد»',
    suggest_anomaly_why: 'يقارن كل رقم بسلوكه في الأيام السابقة، فلا يحتاج منك حدًّا رقميًّا — ويشمل الحملات التي لم تكتب لها قاعدة.',
    suggest_anomaly_name: 'يوم غير معتاد',
    no_match: 'لا نتائج تطابق البحث أو الفلاتر.', focus_missing: 'التنبيه المرتبط بالمهمة لم يعد ضمن السجل المعروض.', search_ph: 'ابحث في التنبيهات…',
    category: 'النوع', clear: 'مسح الكل',
    none_clear: 'لا توجد تنبيهات مفتوحة — لم تُطلق أي قاعدة نشطة في هذا المشروع.',
    none_clear_all: 'لا تنبيهات مفتوحة — لم تُطلق أي قاعدة مفعّلة في مساحة العمل هذه.',
    resolve: 'إغلاق', snooze: 'تأجيل', create_task: 'مهمة', task_created: 'أُنشئت المهمة', decide: 'قرار', details: 'التفاصيل',
    col_priority: 'الأولوية', col_alert: 'التنبيه', col_where: 'أين', col_numbers: 'الأرقام', col_required: 'المطلوب', col_decision: 'القرار',
    severity: 'الخطورة', value: 'القيمة', threshold: 'الحد', triggered: 'أُطلق', reason: 'السبب',
    sev_info: 'معلومة', sev_warning: 'تحذير', sev_critical: 'حرِج',
    minutes_60: 'ساعة', minutes_240: '4 ساعات', minutes_1440: 'يوم',
    account_wide: 'على مستوى مساحة العمل',
    project: 'المشروع', all_projects: 'كل المشاريع',
    // Rules
    rules_title: 'قواعد التنبيه', ready_rules: 'قواعد جاهزة',
    new_rule: 'قاعدة جديدة', edit_rule: 'عدّل القاعدة', rule_name: 'اسم القاعدة', rule_type: 'النوع', cooldown: 'المدة بين التنبيهات',
    channels: 'القنوات', create_task_toggle: 'إنشاء مهمة تلقائيًا', save: 'احفظ', err_title: 'صحّح هذه الأخطاء',
    threshold_hint: 'الحد اختياري (نسبة أو أيام حسب النوع). المدة بالدقائق.',
    col_on: 'تشغيل', col_rule: 'القاعدة', col_when: 'متى ينبّه', col_every: 'كل كم', col_to: 'يوصل إلى', col_project: 'المشروع',
    when_default: 'بالحد الافتراضي', every: (m: number) => everyAr(m),
    edit: 'عدّل', cancel: 'إلغاء', pause: 'أوقف', resume: 'شغّل', running: 'شغّالة', paused: 'موقوفة', remove: 'احذف',
    remove_title: 'تحذف القاعدة؟', remove_body: 'التنبيهات اللي رفعتها تبقى في السجل، والمفتوحة منها تنقفل بدون رسالة.',
    recipients: 'المستلمون', rcpt_default: 'كل من اختار تنبيهات البريد', rcpt_manager: 'مدير المشروع', rcpt_people: 'أشخاص من الفريق',
    rcpt_manager_hint: 'اختر مشروع أول', rule_project: 'المشروع', type_locked: 'النوع ما يتغيّر — للنوع الثاني أضف قاعدة جديدة.',
    // Settings
    prefs_title: 'قنوات الإشعار وساعات الهدوء', ch_in_app: 'داخل التطبيق', ch_email: 'البريد', ch_whatsapp: 'واتساب',
    quiet: 'ساعات الهدوء', quiet_enabled: 'تفعيل ساعات الهدوء', from: 'من', to: 'إلى', saved: 'تم الحفظ', done: 'تم',
    delivery_note: 'التسليم صادق: لا تُسجَّل أي رسالة كـ«مُرسلة» قبل ربط مزوّد حقيقي.',
    dl_channel: 'القناة', dl_status: 'الحالة', dl_type: 'النوع', dl_when: 'التاريخ',
    st_awaiting: 'بانتظار اعتماد المزوّد', st_sent: 'مُرسلة', st_suppressed: 'أُوقف إرسالها', st_failed: 'فشلت',
    st_quiet: 'مؤجّلة (ساعات الهدوء)', st_pref: 'لم تُرسل — حسب التفضيلات',
    st_queued: 'بانتظار الإرسال', st_sending: 'جارٍ الإرسال', st_retrying: 'يعيد المحاولة', st_deferred: 'مؤجّلة',
    st_skipped: 'لم تُرسل', st_held: 'بانتظار المراجعة', st_plan: 'خارج الباقة', st_reach: 'خارج صلاحية المستلم',
    st_cancelled: 'أُلغيت', st_other: 'غير معروفة',
  },
  en: {
    title: 'Alerts', subtitle: 'Watch and act on operational risk — budget, results, sync, tokens, and lead follow-up.',
    settings: 'Settings', deliveries: 'Delivery log',
    all: 'All', active: 'Active', snoozed: 'Snoozed', resolved: 'Resolved', none: 'Nothing here.',
    queue_open: 'Open', queue_critical: 'Critical', queue_snoozed: 'Snoozed', queue_resolved: 'Resolved',
    no_rules: 'No rule is watching this workspace — no alert can arrive until one exists.',
    suggest_anomaly: 'Start with “Unusual day”',
    suggest_anomaly_why: 'It compares each figure against its own recent behaviour, so there is no threshold to choose — and it covers the campaigns nobody wrote a rule for.',
    suggest_anomaly_name: 'Unusual day',
    no_match: 'No alerts match your search or filters.', focus_missing: 'The alert linked from the task is no longer in the loaded ledger.', search_ph: 'Search alerts…',
    category: 'Kind', clear: 'Clear all',
    none_clear: 'No open alerts — no active rule has fired for this project.',
    none_clear_all: 'No open alerts — no active rule has fired in this workspace.',
    resolve: 'Resolve', snooze: 'Snooze', create_task: 'Task', task_created: 'Task created', decide: 'Decide', details: 'Details',
    col_priority: 'Priority', col_alert: 'Alert', col_where: 'Where', col_numbers: 'Figures', col_required: 'Required', col_decision: 'Decision',
    severity: 'Severity', value: 'Value', threshold: 'Threshold', triggered: 'Triggered', reason: 'Why',
    sev_info: 'Info', sev_warning: 'Warning', sev_critical: 'Critical',
    minutes_60: '1 hour', minutes_240: '4 hours', minutes_1440: '1 day',
    account_wide: 'Workspace-wide',
    project: 'Project', all_projects: 'All projects',
    rules_title: 'Alert rules', ready_rules: 'Ready-made rules',
    new_rule: 'New rule', edit_rule: 'Edit rule', rule_name: 'Rule name', rule_type: 'Type', cooldown: 'Time between alerts',
    channels: 'Channels', create_task_toggle: 'Auto-create a task', save: 'Save', err_title: 'Please fix the following errors',
    threshold_hint: 'Threshold is optional (percent or days by type). Time is in minutes.',
    col_on: 'On', col_rule: 'Rule', col_when: 'Fires when', col_every: 'How often', col_to: 'Goes to', col_project: 'Project',
    when_default: 'At the default level', every: (m: number) => everyEn(m),
    edit: 'Edit', cancel: 'Cancel', pause: 'Pause', resume: 'Resume', running: 'Running', paused: 'Paused', remove: 'Delete',
    remove_title: 'Delete this rule?', remove_body: 'The alerts it raised stay in the log; the open ones close without a message.',
    recipients: 'Recipients', rcpt_default: 'Everyone who chose alert email', rcpt_manager: 'Project manager', rcpt_people: 'Team members',
    rcpt_manager_hint: 'Pick a project first', rule_project: 'Project', type_locked: 'The type cannot change — add a new rule for another type.',
    prefs_title: 'Notification channels & quiet hours', ch_in_app: 'In-app', ch_email: 'Email', ch_whatsapp: 'WhatsApp',
    quiet: 'Quiet hours', quiet_enabled: 'Enable quiet hours', from: 'From', to: 'To', saved: 'Saved', done: 'Done',
    delivery_note: 'Honest delivery: nothing is logged as "sent" before a real provider is wired.',
    dl_channel: 'Channel', dl_status: 'Status', dl_type: 'Type', dl_when: 'When',
    st_awaiting: 'Awaiting provider credentials', st_sent: 'Sent', st_suppressed: 'Suppressed', st_failed: 'Failed',
    st_quiet: 'Held (quiet hours)', st_pref: 'Not sent — per preferences',
    st_queued: 'Waiting to send', st_sending: 'Sending', st_retrying: 'Retrying', st_deferred: 'Deferred',
    st_skipped: 'Not sent', st_held: 'Held for review', st_plan: 'Outside the plan', st_reach: 'Outside the recipient\'s reach',
    st_cancelled: 'Cancelled', st_other: 'Unknown',
  },
}

export type Copy = (typeof COPY)['ar']

/*
 * ALERT-CRITERIA-001 — notices the «صرف بدون نتائج» sweep raises about a campaign. They are event types, not rule types: nobody
 * creates a rule of them, so they are not in `AlertType` (the rule picker's list) — but the list, the filter and the search
 * must still name them in words, never as a slug.
 */
const NOTICE_LABEL: Record<string, { ar: string; en: string }> = {
  campaign_stopped: { ar: 'توقفت أمس', en: 'Stopped yesterday' },
  not_spending: { ar: 'ما تصرف', en: 'Not spending' },
}

const TYPE_LABEL: Record<AlertType, { ar: string; en: string }> = {
  budget_risk: { ar: 'خطر الميزانية', en: 'Budget risk' },
  cpa_increase: { ar: 'ارتفاع CPA', en: 'CPA increase' },
  cpl_increase: { ar: 'ارتفاع CPL', en: 'CPL increase' },
  roas_drop: { ar: 'انخفاض ROAS', en: 'ROAS drop' },
  no_results: { ar: 'صرف بدون نتائج', en: 'Spend with no results' },
  sync_failure: { ar: 'فشل المزامنة', en: 'Sync failure' },
  token_expiry: { ar: 'صلاحية الربط تنتهي', en: 'Connection access expiring' },
  report_failed: { ar: 'فشل التقرير', en: 'Report failed' },
  sla_warning: { ar: 'تحذير SLA', en: 'SLA warning' },
  lead_unassigned: { ar: 'مهتم بدون مسؤول', en: 'Lead with no owner' },
  lead_no_contact: { ar: 'ما أحد تواصل مع المهتم', en: 'Lead not contacted' },
  lead_follow_up_overdue: { ar: 'متابعة متأخرة', en: 'Follow-up overdue' },
  /* Same wording as the taxonomy option the picker reads — one name for one type. */
  metric_anomaly: { ar: 'يوم غير معتاد', en: 'Unusual day' },
  sync_outage: { ar: 'انقطاع المزامنة', en: 'Sync outage' },
  measurement_outage: { ar: 'توقف قياس الموقع', en: 'Website measurement stopped' },
  tracking_health: { ar: 'حالة التتبع', en: 'Tracking status' },
  launch_advance: { ar: 'الحساب جاهز لمرحلة أقوى', en: 'Account ready for a stronger stage' },
}

export function typeLabel(type: string, locale: 'ar' | 'en'): string {
  return TYPE_LABEL[type as AlertType]?.[locale] ?? NOTICE_LABEL[type]?.[locale] ?? type
}

/**
 * Why a budget cannot be compared to its spend, in words. The evaluator states the reason as a code
 * (`MetricsAggregator::budgetPacing` → `pacing_basis`); a code never reaches the screen.
 */
const BASIS_WORDS: Record<string, { ar: string; en: string }> = {
  currency_mismatch: { ar: 'عملة الإنفاق غير عملة الميزانية', en: 'Spend is in another currency than the budget' },
  mixed_currency: { ar: 'الإنفاق بأكثر من عملة', en: 'Spend is in more than one currency' },
  complete_withheld: { ar: 'سعر التحويل غير متوفر', en: 'No exchange rate yet' },
  partial: { ar: 'جزء من الإنفاق ما وصل', en: 'Part of the spend has not arrived' },
  nothing_measured_in_window: { ar: 'ما فيه إنفاق مقاس في الفترة', en: 'No measured spend in the period' },
  absent: { ar: 'ما فيه إنفاق مقاس في الفترة', en: 'No measured spend in the period' },
  zero: { ar: 'ما فيه إنفاق مقاس في الفترة', en: 'No measured spend in the period' },
}

export function basisWords(basis: string, ar: boolean): string {
  const w = BASIS_WORDS[basis]
  if (w) return ar ? w.ar : w.en
  return ar ? 'ما نقدر نقارن الإنفاق بالميزانية' : 'Spend cannot be compared to the budget'
}

export function sevLabel(s: AlertEvent['severity'], c: Copy): string {
  return s === 'info' ? c.sev_info : s === 'warning' ? c.sev_warning : c.sev_critical
}

/** The row as the server said it in the reader's language (ALERTS-ONE-PAGE-001); null on an older server or an unknown type. */
export function saidOf(e: AlertEvent, locale: 'ar' | 'en'): AlertSaid | null {
  return e.said?.[locale] ?? null
}

/*
 * The headline: the server's words first, then the stored anatomy (always Arabic and English), then a title the event carries in
 * the reader's language, then the English the engine has always written, then the type's own name.
 */
export function labelFor(e: AlertEvent, locale: 'ar' | 'en'): string {
  const said = saidOf(e, locale)?.title
  if (said) return said
  const anatomy = e.anatomy?.problem?.[locale]
  if (anatomy) return anatomy
  const localised = locale === 'ar' && e.context && typeof e.context.title_ar === 'string' ? e.context.title_ar : null
  const title = (e.context && typeof e.context.title === 'string') ? e.context.title : null

  return localised ?? title ?? typeLabel(e.type, locale)
}

/** The sentence, for search and for a task's description. */
export function messageFor(e: AlertEvent, locale: 'ar' | 'en'): string {
  const said = saidOf(e, locale)?.detail
  if (said) return said
  const anatomy = e.anatomy?.impact?.[locale]
  if (anatomy) return anatomy
  if (locale === 'ar' && e.context && typeof e.context.message_ar === 'string') return e.context.message_ar
  if (e.context && typeof e.context.message === 'string') return e.context.message

  return typeLabel(e.type, locale)
}

/** The figures, said; empty when the server sent none (the page then draws the context chips). */
export function numbersFor(e: AlertEvent, locale: 'ar' | 'en'): string {
  return saidOf(e, locale)?.numbers || e.anatomy?.numbers?.[locale] || ''
}

/** ONE thing to do: the server's words for this event, else the type's own next step. Null when there is none. */
export function requiredFor(e: AlertEvent, locale: 'ar' | 'en'): string | null {
  return saidOf(e, locale)?.action || e.anatomy?.action?.[locale] || alertNextAction(e.type, locale)
}

export const fmt = (iso: string | null): string => fmtDateTime(iso)
