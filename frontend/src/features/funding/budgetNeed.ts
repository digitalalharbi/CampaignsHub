import { openEnded, type BudgetRow } from './fundingApi'
import { STATUS } from './labels'

/**
 * BUDGETS-CARDS-001 — Owner 2026-12-21: «ابي بكل النظام والاجزاء بنفس المنطق». A budget card says what its state asks of
 * finance, in the state's colour: what happened (the budget box) → what is required. Read from the row's own status, the same
 * rule the server applies; nothing here computes a figure.
 */
export type BudgetNeed = {
  key: 'add' | 'prepare' | 'credit' | 'fx' | 'mode' | 'plan' | 'none'
  tone: string
  ar: string
  en: string
  subAr: string
  subEn: string
}

const DANGER = 'bg-danger'
const WARNING = 'bg-warning'
const SUCCESS = 'bg-success'
const MUTED = 'bg-text-muted'

type Row = Pick<BudgetRow, 'status' | 'payment_mode' | 'spent' | 'remaining' | 'alert_floor' | 'plan_alerts' | 'plan' | 'running' | 'over_running' | 'delivering'>

export function budgetNeed(row: Row): BudgetNeed {
  const st = STATUS[row.status]
  const running = row.over_running === true || row.running === true
  const off = row.plan_alerts > 0 || (row.plan ?? []).some((p) => p.flag !== null)
  // BUDGET-ROW-001 — under the alert floor counts once money has been spent; the board paints such a row red.
  const underFloor = !openEnded(row.payment_mode) && row.spent > 0 && row.remaining !== null && row.remaining < row.alert_floor

  switch (row.status) {
    case 'over':
      return { key: 'add', tone: DANGER, ar: 'أضف ميزانية', en: 'Add a budget', subAr: running ? 'تجاوزت والحملات تصرف' : st.ar, subEn: running ? 'Over, still spending' : st.en }
    case 'no_budget':
      return { key: 'add', tone: WARNING, ar: 'أضف ميزانية', en: 'Add a budget', subAr: 'تصرف بلا ميزانية', subEn: 'Spending with no budget' }
    case 'margin':
      return running
        ? { key: 'add', tone: WARNING, ar: 'أضف ميزانية', en: 'Add a budget', subAr: 'خلصت والحملات تصرف', subEn: 'Used up, still spending' }
        : { key: 'none', tone: MUTED, ar: 'لا شيء الآن', en: 'Nothing now', subAr: st.ar, subEn: st.en }
    case 'low':
      return { key: 'prepare', tone: underFloor ? DANGER : WARNING, ar: 'جهّز ميزانية', en: 'Prepare a budget', subAr: st.ar, subEn: st.en }
    case 'credit_over':
      return { key: 'credit', tone: DANGER, ar: 'راجع حد الأجل', en: 'Review the credit limit', subAr: st.ar, subEn: st.en }
    case 'credit_near':
      return { key: 'credit', tone: WARNING, ar: 'راجع حد الأجل', en: 'Review the credit limit', subAr: st.ar, subEn: st.en }
    case 'incomplete':
      return { key: 'fx', tone: WARNING, ar: 'راجع سعر الصرف', en: 'Review the exchange rate', subAr: st.ar, subEn: st.en }
    case 'unset':
      return { key: 'mode', tone: WARNING, ar: 'حدّد طريقة الدفع', en: 'Set the payment method', subAr: st.ar, subEn: st.en }
    case 'void':
    case 'direct':
      return { key: 'none', tone: MUTED, ar: 'لا شيء الآن', en: 'Nothing now', subAr: st.ar, subEn: st.en }
    default:
      // ok · credit · performance — on track, unless a platform is off its planned share or spend fell under the floor.
      if (underFloor) return { key: 'prepare', tone: DANGER, ar: 'جهّز ميزانية', en: 'Prepare a budget', subAr: STATUS.low.ar, subEn: STATUS.low.en }
      if (off) return { key: 'plan', tone: WARNING, ar: 'راجع توزيع المنصات', en: 'Review the platform split', subAr: 'منصة خارج حصتها', subEn: 'A platform is off its share' }
      return { key: 'none', tone: SUCCESS, ar: 'لا شيء الآن', en: 'Nothing now', subAr: st.ar, subEn: st.en }
  }
}
