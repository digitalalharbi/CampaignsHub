import type { ClientCard } from './api'

export type ClientNeed = { key: 'budget' | 'alerts' | 'budget_low' | 'follow_up' | 'requests' | 'none'; tone: string; ar: string; en: string; subAr: string; subEn: string }

/**
 * CLIENTS-CARDS-001 — what a client needs from the reader now, read from the card's own figures, most pressing first: a budget
 * that is spent, open alerts, a budget running low, a client marked for follow-up, open requests. Nothing else is invented: a
 * client with none of them reads «لا شيء الآن».
 */
export function clientRequired(c: Pick<ClientCard, 'alerts' | 'client_status' | 'open_requests'>, budget: { worst: 'danger' | 'warning' | 'success' } | null): ClientNeed {
  if (budget?.worst === 'danger') return { key: 'budget', tone: 'bg-danger', ar: 'أضف ميزانية', en: 'Add a budget', subAr: 'الميزانية انتهت', subEn: 'The budget is spent' }
  if (c.alerts > 0) return { key: 'alerts', tone: 'bg-warning', ar: 'تابع التنبيهات', en: 'Follow the alerts', subAr: `${c.alerts} تنبيه مفتوح`, subEn: `${c.alerts} open` }
  if (budget?.worst === 'warning') return { key: 'budget_low', tone: 'bg-warning', ar: 'جهّز ميزانية', en: 'Prepare a budget', subAr: 'قربت تخلص', subEn: 'Running low' }
  if (c.client_status === 'needs_attention') return { key: 'follow_up', tone: 'bg-warning', ar: 'تابع العميل', en: 'Follow up', subAr: 'يحتاج متابعة', subEn: 'Needs attention' }
  if (c.open_requests > 0) return { key: 'requests', tone: 'bg-info', ar: 'رد على الطلبات', en: 'Answer the requests', subAr: `${c.open_requests} طلب مفتوح`, subEn: `${c.open_requests} open` }

  return { key: 'none', tone: 'bg-success', ar: 'لا شيء الآن', en: 'Nothing now', subAr: 'يسير كما خُطط', subEn: 'On plan' }
}
