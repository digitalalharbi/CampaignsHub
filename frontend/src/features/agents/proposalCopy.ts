import { days } from '@/lib/counted'
import type { Proposal, ProposalStatus } from './api'
import { withMark } from '@/lib/money/mark'
import { formatConversion, formatOriginal, isConverted, pendingRateLabel } from '@/lib/money/fx'

/**
 * The words for the gateway's codes. The server sends codes, never sentences, so the same refusal reads
 * the same in Arabic and English and a test can assert the rule that fired.
 */
const VIOLATIONS: Record<string, { ar: string; en: string }> = {
  action_not_allowed: { ar: 'هذا الإجراء غير مسموح به — يقتصر الوكلاء على الإيقاف والتشغيل وتعديل الميزانية اليومية', en: 'This action is not allowed — agents may only pause, resume or set a daily budget' },
  account_not_in_tenant: { ar: 'الحساب لا يتبع هذه المساحة', en: 'The account does not belong to this workspace' },
  account_not_bound_to_project: { ar: 'الحساب الإعلاني غير مربوط بهذا المشروع', en: 'The ad account is not bound to this project' },
  provider_mismatch: { ar: 'المنصة لا تطابق الحساب', en: 'The platform does not match the account' },
  target_type_unknown: { ar: 'نوع الهدف غير معروف', en: 'Unknown target type' },
  target_not_found: { ar: 'الحملة أو المجموعة غير موجودة في هذا المشروع', en: 'The campaign or ad group is not in this project' },
  budget_invalid: { ar: 'الميزانية غير صالحة — للإيقاف اطلب إيقافًا', en: 'Invalid budget — to stop spending, ask for a pause' },
  budget_target_not_supported: { ar: 'الميزانية تُعدَّل على الحملة أو المجموعة فقط', en: 'A budget is set on a campaign or ad group only' },
  increase_exceeds_cap: { ar: 'الزيادة أكبر من الحد المسموح لمرة واحدة', en: 'The raise is larger than the single-change cap' },
  above_daily_ceiling: { ar: 'الميزانية المقترحة فوق السقف اليومي لهذا المشروع', en: 'The proposed budget is above this project’s daily ceiling' },
  above_spend_cap: { ar: 'الرفع يتجاوز حد الإنفاق الذي وضعه المالك', en: 'The raise would pass the spend cap the owner set' },
  spend_cap_currency_differs: { ar: 'عملة حد الإنفاق تختلف عن عملة الحساب، فلا يمكن الحكم على الرفع', en: 'The spend cap is in another currency than the account, so a raise cannot be judged' },
  current_budget_unknown: { ar: 'الميزانية الحالية غير معروفة، فلا يمكن التحقق من الزيادة', en: 'The current budget is unknown, so a change cannot be checked' },
  execution_not_enabled_for_provider: { ar: 'التنفيذ غير مفعّل لهذه المنصة بعد — سُجّل القرار ولم يُرسل شيء إلى المنصة', en: 'Execution is not enabled for this platform yet — the decision was recorded and nothing was sent to the platform' },
}

export function violationText(code: string, ar: boolean): string {
  const w = VIOLATIONS[code]
  return w ? (ar ? w.ar : w.en) : code
}

export const STATUS_WORDS: Record<ProposalStatus, { ar: string; en: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' }> = {
  pending: { ar: 'بانتظار القرار', en: 'Waiting', tone: 'warning' },
  approved: { ar: 'معتمد', en: 'Approved', tone: 'info' },
  executing: { ar: 'قيد التنفيذ', en: 'Executing', tone: 'info' },
  executed: { ar: 'نُفّذ', en: 'Executed', tone: 'success' },
  failed: { ar: 'تعذّر التنفيذ', en: 'Failed', tone: 'danger' },
  rejected: { ar: 'مرفوض', en: 'Rejected', tone: 'neutral' },
  blocked: { ar: 'موقوف بقاعدة', en: 'Blocked', tone: 'danger' },
  expired: { ar: 'انتهت مهلته', en: 'Expired', tone: 'neutral' },
}

/** AGENTS-VERIFY-001 — what the platform showed when the executed change was read back. */
export const VERIFICATION_WORDS: Record<NonNullable<Proposal['verification']>, { ar: string; en: string; tone: 'success' | 'danger' | 'neutral' }> = {
  verified: { ar: 'مؤكَّد من المنصة', en: 'Confirmed on the platform', tone: 'success' },
  mismatch: { ar: 'المنصة لا تعرض التغيير', en: 'Platform does not show the change', tone: 'danger' },
  unverifiable: { ar: 'تعذّر التأكد', en: 'Could not confirm', tone: 'neutral' },
}

export function actionText(p: Pick<Proposal, 'action' | 'payload' | 'currency'> & { display?: Proposal['display'] }, ar: boolean): string {
  if (p.action === 'pause') return ar ? 'إيقاف' : 'Pause'
  if (p.action === 'resume') return ar ? 'تشغيل' : 'Resume'
  if (p.action === 'set_daily_budget') return `${ar ? 'ميزانية يومية' : 'Daily budget'}${budgetFigure(p, p.payload?.daily_budget, p.display?.daily_budget, ar)}`
  const str = (k: string): string => (typeof p.payload?.[k] === 'string' ? (p.payload[k] as string) : '')
  const WORDS: Record<string, { ar: string; en: string }> = {
    rename: { ar: 'إعادة تسمية', en: 'Rename' },
    set_bid_strategy: { ar: 'استراتيجية المزايدة', en: 'Bid strategy' },
    set_schedule: { ar: 'تعديل الجدولة', en: 'Change schedule' },
    set_targeting: { ar: 'تعديل الاستهداف', en: 'Change targeting' },
    set_placements: { ar: 'تعديل مواضع الظهور', en: 'Change placements' },
    set_creative: { ar: 'ربط محتوى', en: 'Attach creative' },
    create_ad_set: { ar: 'إنشاء مجموعة', en: 'Create ad group' },
    create_ad: { ar: 'إنشاء إعلان', en: 'Create ad' },
  }
  const w = WORDS[p.action]
  if (w) {
    const tail = p.action === 'rename' ? str('name') : p.action === 'set_bid_strategy' ? str('strategy') : ''
    return `${ar ? w.ar : w.en}${tail ? ` «${tail}»` : ''}`
  }

  return p.action
}

/**
 * CONS-I-APPROVAL — a budget figure in the currency the reader reads: «36 € → 39.5 $» was shown raw as «36 €». The converted
 * figure leads and the platform's own follows in brackets; with no rate the platform figure is shown alone and says why.
 */
export function budgetFigure(p: Pick<Proposal, 'currency'> & { display?: Proposal['display'] }, raw: number | null | undefined, converted: number | null | undefined, ar: boolean): string {
  if (raw === undefined || raw === null) return ''
  const d = p.display
  /*
   * FX-APPLY-001 — through the ONE renderer. A withheld budget (no rate) was shown raw: «ميزانية يومية 36 €» on a USD workspace.
   * Now: the converted figure and the platform's own in brackets, or «— ⚠ بانتظار سعر صرف (EUR)» — never the raw number alone.
   */
  const c = d?.conversion ?? null
  if (c) {
    const f = formatConversion(c, ar)
    if (f.withheld) return ` — ⚠ ${f.text}`
    return isConverted(c) ? ` ${f.text} (${formatOriginal(c)})` : ` ${f.text}`
  }
  const own = withMark(String(raw), p.currency)
  if (d && converted !== null && converted !== undefined) {
    const shown = withMark(String(converted), d.currency)
    return d.converted ? ` ${shown} (${own})` : ` ${shown}`
  }
  if (d && d.reason) return ` — ⚠ ${pendingRateLabel(p.currency, ar)}`

  return ` ${own}`
}

/**
 * APPROVALS-PLAIN-DECISION-001 — a request a rule filed carries its measurements («cpa_change_pct@7d = -38.54; …») after the rule's
 * name. The person deciding needs the rule and the choice, not the metric codes: the name leads and the measurements wait in a closed
 * «details» for whoever wants them. A reason somebody wrote in words is returned untouched.
 */
export function splitReason(reason: string): { rule: string | null; details: string | null; text: string } {
  const m = /^Rule «([^»]+)»(?: \(campaign «[^»]*»\))?: ([\s\S]*)$/.exec(reason)
  if (!m) return { rule: null, details: null, text: reason }

  return { rule: m[1], details: m[2], text: reason }
}

/**
 * APPROVALS-PLAIN-REASON-001 — one short sentence saying WHY a rule asked, built from the measurements it carries
 * («spend@7d = 41; result_count@7d = 0» → «صرف بدون نتائج آخر 7 أيام»). Null when the measurements do not say it plainly:
 * the page then shows the rule's own name, which a person wrote in words.
 */
export function plainReason(details: string | null, ar: boolean): string | null {
  if (!details) return null
  const pairs = details.split(';').map((x) => /^\s*([a-z_]+)(?:@(\d+)d)?\s*=\s*(-?[\d.]+)/i.exec(x)).filter((m): m is RegExpExecArray => m !== null)
  const get = (names: string[]) => pairs.find((m) => names.includes(m[1].toLowerCase()))
  const spend = get(['spend', 'cost'])
  const result = get(['result_count', 'orders', 'purchases', 'leads', 'conversions'])
  const d = spend?.[2] ?? result?.[2]
  if (spend && Number(spend[3]) > 0 && result && Number(result[3]) === 0) {
    return ar ? `صرف بدون نتائج${d ? ` آخر ${days(Number(d), 'ar')}` : ''}` : `Spent with no results${d ? ` in the last ${days(Number(d), 'en')}` : ''}`
  }
  const change = get(['cpa_change_pct'])
  if (change && Number(change[3]) !== 0) {
    const pct = Math.round(Math.abs(Number(change[3])))
    const w = change[2]
    const tail = w ? (ar ? ` آخر ${days(Number(w), 'ar')}` : ` over the last ${days(Number(w), 'en')}`) : ''
    return Number(change[3]) < 0
      ? (ar ? `تحسّنت تكلفة النتيجة ${pct}%${tail}` : `Cost per result improved ${pct}%${tail}`)
      : (ar ? `ارتفعت تكلفة النتيجة ${pct}%${tail}` : `Cost per result rose ${pct}%${tail}`)
  }
  const cpa = get(['cpa', 'cost_per_result', 'cost_per_order'])
  if (cpa) return ar ? `تكلفة النتيجة مرتفعة${d ? ` آخر ${days(Number(d), 'ar')}` : ''}` : `Cost per result is high${d ? ` over the last ${days(Number(d), 'en')}` : ''}`
  const roas = get(['roas'])
  if (roas) return ar ? `عائد الإعلان أقل من المطلوب${d ? ` آخر ${days(Number(d), 'ar')}` : ''}` : `Return is below target${d ? ` over the last ${days(Number(d), 'en')}` : ''}`

  return null
}

const METRIC_WORDS: Record<string, { ar: string; en: string; pct?: boolean }> = {
  spend: { ar: 'الصرف', en: 'Spend' },
  cost: { ar: 'الصرف', en: 'Spend' },
  result_count: { ar: 'عدد النتائج', en: 'Results' },
  cost_per_result: { ar: 'تكلفة النتيجة', en: 'Cost per result' },
  cpa: { ar: 'تكلفة النتيجة', en: 'Cost per result' },
  cpa_change_pct: { ar: 'تغيّر تكلفة النتيجة', en: 'Change in cost per result', pct: true },
  roas: { ar: 'عائد الإعلان', en: 'Return on spend' },
  orders: { ar: 'الطلبات', en: 'Orders' },
  purchases: { ar: 'عمليات الشراء', en: 'Purchases' },
  leads: { ar: 'العملاء المحتملون', en: 'Leads' },
  conversions: { ar: 'التحويلات', en: 'Conversions' },
  clicks: { ar: 'النقرات', en: 'Clicks' },
  impressions: { ar: 'مرات الظهور', en: 'Impressions' },
  ctr: { ar: 'معدل النقر', en: 'Click rate', pct: true },
  cpc: { ar: 'تكلفة النقرة', en: 'Cost per click' },
  frequency: { ar: 'التكرار', en: 'Frequency' },
  reach: { ar: 'الوصول', en: 'Reach' },
  budget_utilization: { ar: 'نسبة الصرف من الميزانية اليومية', en: 'Daily budget used', pct: true },
  total_budget_utilization: { ar: 'نسبة الصرف من الميزانية الكلية', en: 'Total budget used', pct: true },
  days_to_end: { ar: 'الأيام المتبقية', en: 'Days left' },
  active_days: { ar: 'أيام الصرف', en: 'Days with spend' },
  age_days: { ar: 'عمر الإعلان', en: 'Age' },
}

const DELIVERY: Record<string, [string, string]> = { active: ['شغّالة', 'Running'], paused: ['موقوفة', 'Paused'], ended: ['منتهية', 'Ended'] }

/** The rule's measurements as short readable lines («الصرف 41 · آخر 7 أيام»), never metric codes. */
export function readableDetails(details: string | null, ar: boolean): string[] {
  if (!details) return []

  return details.split(';').flatMap((part) => {
    const st = /^\s*delivery_status(?:@\d+d)?\s*=\s*([a-z_]+)/i.exec(part)
    if (st) return [`${ar ? 'حالة التشغيل' : 'Delivery'}: ${DELIVERY[st[1].toLowerCase()]?.[ar ? 0 : 1] ?? st[1]}`]
    const m = /^\s*([a-z_]+)(?:@(\d+)d)?\s*=\s*(-?[\d.]+)/i.exec(part)
    if (!m) return []
    const w = METRIC_WORDS[m[1].toLowerCase()]
    if (!w) return []
    const n = Number(m[3])
    const key = m[1].toLowerCase()
    if (key === 'age_days' || key === 'days_to_end' || key === 'active_days') return [`${ar ? w.ar : w.en}: ${days(Math.round(n), ar ? 'ar' : 'en')}`]
    const value = `${Number.isInteger(n) ? n : Number(n.toFixed(2))}${w.pct ? '%' : ''}`
    const window = m[2] ? (ar ? ` · آخر ${days(Number(m[2]), 'ar')}` : ` · last ${days(Number(m[2]), 'en')}`) : ''

    return [`${ar ? w.ar : w.en}: ${value}${window}`]
  })
}

const LEVEL_NOUN: Record<string, { ar: string; en: string }> = {
  campaign: { ar: 'الحملة', en: 'the campaign' },
  ad_set: { ar: 'المجموعة', en: 'the ad group' },
  ad: { ar: 'الإعلان', en: 'the ad' },
}

/**
 * APPROVALS-DECISION-WORDS-001 — what approving will do, as one sentence: «رفع الميزانية اليومية 20%: من 225 ر.س إلى 270 ر.س»,
 * «إيقاف الإعلان». A budget whose earlier figure is unknown says «تعديل الميزانية اليومية إلى …», never a guessed percent.
 */
export function decisionText(p: Proposal, ar: boolean): string {
  const noun = LEVEL_NOUN[p.target_type] ?? LEVEL_NOUN.campaign
  if (p.action === 'pause') return ar ? `إيقاف ${noun.ar}` : `Pause ${noun.en}`
  if (p.action === 'resume') return ar ? `تشغيل ${noun.ar}` : `Turn on ${noun.en}`
  if (p.action !== 'set_daily_budget') return actionText(p, ar)

  const after = p.payload?.daily_budget
  const before = p.current_daily_budget
  const to = budgetFigure(p, after, p.display?.daily_budget, ar).trim()
  if (typeof before !== 'number' || before <= 0 || typeof after !== 'number') {
    return ar ? `تعديل الميزانية اليومية إلى ${to}` : `Set the daily budget to ${to}`
  }
  const from = budgetFigure({ currency: p.currency, display: p.display ? { ...p.display, conversion: p.display.current_conversion ?? null } : p.display }, before, p.display?.current_daily_budget, ar).trim()
  const pct = Math.round((Math.abs(after - before) / before) * 100)
  const up = after > before

  return ar
    ? `${up ? 'رفع' : 'خفض'} الميزانية اليومية ${pct}%: من ${from} إلى ${to}`
    : `${up ? 'Raise' : 'Lower'} the daily budget ${pct}%: from ${from} to ${to}`
}
