import type { BudgetStatus, PaymentMode } from './fundingApi'
import { moneyNumber } from './money'
import { withMark } from '@/lib/money/mark'

/**
 * FIN-LOOP-001 — every word on the budgets surfaces, from the style guide (Owner 2026-11-13):
 * الميزانية · الإنفاق · المتبقي, short verbs, no explanatory text.
 */
export const L = {
  title: { ar: 'الميزانيات', en: 'Budgets' },
  add: { ar: 'أضف ميزانية', en: 'Add budget' },
  renew: { ar: 'إضافة مبلغ', en: 'Add amount' },
  renewTitle: { ar: 'إضافة مبلغ للميزانية', en: 'Add to the budget' },
  autoCarry: { ar: 'المتبقي يُرحّل تلقائيًا للشهر الجديد', en: 'What is left carries into the new month automatically' },
  approved: { ar: 'الميزانية', en: 'Budget' },
  spent: { ar: 'الإنفاق', en: 'Spent' },
  remaining: { ar: 'المتبقي', en: 'Remaining' },
  alerts: { ar: 'تنبيهات', en: 'Alerts' },
  pace: { ar: 'سرعة الصرف', en: 'Pace' },
  perDay: { ar: '/يوم', en: '/day' },
  daysLeft: { ar: 'يكفي تقريبًا', en: 'About' },
  days: { ar: 'يوم', en: 'days' },
  client: { ar: 'العميل', en: 'Client' },
  project: { ar: 'المشروع', en: 'Project' },
  amount: { ar: 'المبلغ', en: 'Amount' },
  date: { ar: 'التاريخ', en: 'Date' },
  reference: { ar: 'المرجع', en: 'Reference' },
  // FX-APPLY-001 — a budget amount is entered in SAR (the ledger's currency); the mark comes from the one mark module.
  addAmount: { ar: (amount_sar: string) => `أضف ${withMark(amount_sar, 'SAR')}`, en: (amount_sar: string) => `Add ${withMark(amount_sar, 'SAR')}` },
  history: { ar: 'سجل الحركات', en: 'Activity' },
  platforms: { ar: 'المنصات', en: 'Platforms' },
  month: { ar: 'ملخص الشهر', en: 'Month summary' },
  fixed: { ar: 'ثابت', en: 'Fixed' },
  live: { ar: 'مباشر', en: 'Live' },
  added: { ar: 'المضاف', en: 'Added' },
  start: { ar: 'أول الشهر', en: 'Start' },
  end: { ar: 'آخر الشهر', en: 'End' },
  export: { ar: 'تصدير', en: 'Export' },
  exportFailed: { ar: 'تعذّر التصدير', en: 'Export failed' },
  empty: { ar: 'ما فيه ميزانيات بعد', en: 'No budgets yet' },
  spendUpTo: { ar: 'الإنفاق حتى', en: 'Spend up to' },
  sar: { ar: 'ر.س', en: 'SAR' },
  edit: { ar: 'تصحيح', en: 'Correct' },
  editHint: { ar: 'للتصحيح فقط. لإضافة فلوس جديدة استخدم «إضافة مبلغ».', en: 'For corrections only. To add new money use «Add amount».' },
  del: { ar: 'إيقاف وأرشفة', en: 'Stop and archive' },
  undo: { ar: 'تراجع', en: 'Undo' },
  // BUDGET-CARRY-001 — «ترحيل للشهر الجديد»: the preview the person confirms before the renewal is written.
  carried: { ar: 'المتبقي الآن', en: 'Left now' },
  overCarried: { ar: 'تجاوز مرحّل', en: 'Overspend carried' },
  newAmount: { ar: 'مبلغ جديد', en: 'New amount' },
  newMonthBudget: { ar: 'المتبقي بعد الإضافة', en: 'Left after adding' },
  periodTo: { ar: 'الفترة حتى', en: 'Period until' },
  save: { ar: 'احفظ', en: 'Save' },
  cancel: { ar: 'إلغاء', en: 'Cancel' },
  reason: { ar: 'الملاحظة', en: 'Note' },
  note: { ar: 'ملاحظة', en: 'Note' },
  period: { ar: 'الفترة', en: 'Period' },
  from: { ar: 'من', en: 'From' },
  to: { ar: 'إلى', en: 'To' },
  open: { ar: 'مفتوحة', en: 'Open' },
  total: { ar: 'المجموع', en: 'Total' },
  deleted: { ar: 'المؤرشفة', en: 'Archived' },
  back: { ar: 'الميزانيات', en: 'Budgets' },
  close: { ar: 'إغلاق', en: 'Close' },
  done: { ar: 'تم', en: 'Done' },
  undone: { ar: 'تم التراجع', en: 'Undone' },
  undoFailed: { ar: 'تعذّر التراجع', en: 'Undo failed' },
  delTitle: { ar: 'إيقاف الميزانية وأرشفتها', en: 'Stop and archive the budget' },
  delExplain: { ar: 'تتوقف الميزانية ولا يُحسب عليها إنفاق بعد اليوم. المتبقي يبقى رصيدًا للعميل، وتقدر تستعيدها بـ«تراجع».', en: 'The budget stops and no further spend counts. What is left stays as the client\'s balance, and «Undo» brings it back.' },
  delLeft: { ar: 'رصيد العميل المتبقي', en: "Client's remaining balance" },
  delReasons: { ar: 'توقف العميل — المتبقي للاسترداد|انتهت الحملة|أُضيفت بالخطأ', en: 'Client stopped — balance to refund|Campaign ended|Added by mistake' },
  delDone: { ar: 'أُوقفت الميزانية وأُرشفت', en: 'Budget stopped and archived' },
  editDone: { ar: 'تم التصحيح', en: 'Budget corrected' },
  addDone: { ar: 'أُضيفت الميزانية', en: 'Budget added' },
  noRate: { ar: 'بدون سعر صرف', en: 'No FX rate' },
  pdfOff: { ar: 'PDF غير مفعّل', en: 'PDF is off' },
  withHistory: { ar: 'مع السجل', en: 'With history' },
  spentToDate: { ar: 'الإنفاق حتى الآن', en: 'Spent so far' },
  thisMonth: { ar: 'هذا الشهر (للفوترة)', en: 'This month (to invoice)' },
  periodChip: { ar: 'الفترة', en: 'Period' },
  plusCeiling: { ar: '+ حد', en: '+ Limit' },
  ceiling: { ar: 'الحد', en: 'Limit' },
  ceilingOptional: { ar: 'الحد (اختياري)', en: 'Limit (optional)' },
  noCeiling: { ar: 'بلا حد', en: 'No limit' },
  invoiceMonths: { ar: 'المستحق بالشهر', en: 'To invoice by month' },
  monthClosed: { ar: 'مكتمل', en: 'Closed' },
  monthRunning: { ar: 'جارٍ', en: 'Running' },
  plan: { ar: 'الخطة', en: 'Plan' },
  planVsActual: { ar: 'الخطة والفعلي', en: 'Plan vs actual' },
  planDiff: { ar: 'فرق عن الخطة', en: 'Off plan' },
  planned: { ar: 'المخطط', en: 'Planned' },
  projected: { ar: 'المتوقع', en: 'Projected' },
  realloc: { ar: 'أعد التوزيع', en: 'Reallocate' },
  reallocAuto: { ar: 'إعادة توزيع حسب الصرف', en: 'Rebalanced by spend' },
  reallocDone: { ar: 'تمت إعادة التوزيع', en: 'Reallocated' },
  payMode: { ar: 'طريقة الدفع', en: 'How the client pays' },
  splitTitle: { ar: 'توزيع على المنصات', en: 'Split across platforms' },
  splitHint: { ar: 'اختياري — حدّد نسبة كل منصة', en: 'Optional — set each platform\'s share' },
  splitEven: { ar: 'بالتساوي', en: 'Even split' },
  splitFill: { ar: 'أكمل الباقي', en: 'Fill the rest' },
  newHint: { ar: 'العميل أو المشروع الجديد يُضاف تلقائيًا للعملاء والمشاريع، ويوصل إشعار لمدير الوكالة لربط الحسابات.', en: 'A new client or project is added to Clients and Projects, and the workspace admin is notified to link the accounts.' },
  newClient: { ar: 'عميل جديد', en: 'New client' },
  pickClient: { ar: 'اختر العميل', en: 'Choose the client' },
  pickProject: { ar: 'اختر المشروع', en: 'Choose the project' },
  addClient: { ar: 'إضافة عميل جديد', en: 'Add a new client' },
  addProject: { ar: 'إضافة مشروع جديد', en: 'Add a new project' },
  searchClient: { ar: 'ابحث باسم العميل', en: 'Search clients' },
  searchProject: { ar: 'ابحث باسم المشروع', en: 'Search projects' },
  noMatch: { ar: 'ما فيه نتائج — أضفه جديدًا', en: 'No match — add it as new' },
  backToList: { ar: 'رجوع للقائمة', en: 'Back to the list' },
  referenceHint: { ar: 'رقم التحويل أو الفاتورة أو رابط الإيميل', en: 'Transfer, invoice no. or email link' },
  newProject: { ar: 'مشروع جديد', en: 'New project' },
  addPlatform: { ar: 'أضف منصة', en: 'Add platform' },
  platform: { ar: 'المنصة', en: 'Platform' },
  planSum: { ar: 'المجموع', en: 'Sum' },
  byPercent: { ar: 'نسبة', en: '%' },
  byAmount: { ar: 'مبلغ', en: 'Amount' },
  fxRate: { ar: 'سعر الدولار', en: 'Dollar rate' },
  fxPegged: { ar: 'مثبّت — من إعدادات المنصة', en: 'Pegged — platform setting' },
  fxPlatform: { ar: 'من إعدادات المنصة', en: 'Platform setting' },
  fxWithheld: { ar: 'بانتظار سعر صرف', en: 'Awaiting exchange rate' },
  periodFirstSpend: { ar: 'من أول إنفاق', en: 'From first spend' },
} as const

export const KIND: Record<'initial' | 'top_up' | 'adjustment' | 'void' | 'reversal' | 'reallocation', { ar: string; en: string }> = {
  initial: { ar: 'ميزانية', en: 'Budget' },
  top_up: { ar: 'إضافة مبلغ', en: 'Amount added' },
  adjustment: { ar: 'تصحيح', en: 'Correction' },
  void: { ar: 'أرشفة', en: 'Archived' },
  reversal: { ar: 'تراجع', en: 'Undo' },
  reallocation: { ar: 'إعادة توزيع', en: 'Reallocation' },
}

export const STATUS: Record<BudgetStatus, { ar: string; en: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  ok: { ar: 'ضمن الميزانية', en: 'On track', tone: 'success' },
  low: { ar: 'قرّبت تخلص', en: 'Running low', tone: 'warning' },
  over: { ar: 'تجاوزت الميزانية', en: 'Over budget', tone: 'danger' },
  incomplete: { ar: 'ناقص سعر صرف', en: 'Missing FX rate', tone: 'warning' },
  no_budget: { ar: 'بدون ميزانية', en: 'No budget', tone: 'neutral' },
  direct: { ar: 'دفع مباشر', en: 'Direct pay', tone: 'neutral' },
  unset: { ar: 'لم يُحدد', en: 'Not set', tone: 'neutral' },
  void: { ar: 'محذوفة', en: 'Deleted', tone: 'neutral' },
  credit: { ar: 'بالأجل', en: 'On credit', tone: 'neutral' },
  credit_near: { ar: 'قرّبت من الحد', en: 'Near limit', tone: 'warning' },
  credit_over: { ar: 'تجاوزت الحد', en: 'Over limit', tone: 'danger' },
}

/** The mode chip on a row: دفع مقدّم / بالأجل, and «موزّعة على المنصات» when the budget has a share per platform. */
export const MODE: Record<PaymentMode | 'planned', { ar: string; en: string }> = {
  direct: { ar: 'دفع مقدّم', en: 'Prepaid' },
  credit: { ar: 'بالأجل', en: 'On credit' },
  planned: { ar: 'موزّعة على المنصات', en: 'Split by platform' },
}

/** One line under each payment choice so finance knows which one to pick. */
export const MODE_HINT: Record<PaymentMode, { ar: string; en: string }> = {
  direct: { ar: 'العميل دفع المبلغ', en: 'The client has paid' },
  credit: { ar: 'يُفوتر لاحقًا', en: 'Invoiced later' },
}

/** The ONE plan chip: «فرق عن الخطة». It states that a platform is off its share, never why; red only when it is over. */
export const PLAN_DIFF: { ar: string; en: string } = { ar: 'فرق عن الخطة', en: 'Off plan' }

export const TONE_BAR: Record<'success' | 'warning' | 'danger' | 'neutral', string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-border-strong',
}

/** Whole riyals with Latin digits, the product's numeral rule. */
export function sar(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  return moneyNumber(n)
}
