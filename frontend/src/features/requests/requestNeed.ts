import type { RequestRow } from './internalApi'

export type RequestNeed = { key: string; tone: string; ar: string; en: string }

const FINAL = new Set(['completed', 'rejected', 'cancelled', 'archived'])
const PAUSED = new Set(['waiting_client', 'on_hold', 'quoted', 'delivered'])

/** The agency's next step on each status of the journey (REQ-JOURNEY-001), in the system's voice. */
const STEP: Record<string, { ar: string; en: string }> = {
  new: { ar: 'راجع الطلب', en: 'Review the request' },
  under_review: { ar: 'أكمل المراجعة', en: 'Finish the review' },
  qualified: { ar: 'أرسل عرض السعر', en: 'Send the quote' },
  quoted: { ar: 'بانتظار موافقة العميل', en: 'Waiting for the client to approve' },
  approved: { ar: 'ابدأ التنفيذ', en: 'Start the work' },
  in_progress: { ar: 'سلّم العمل', en: 'Deliver the work' },
  delivered: { ar: 'بانتظار اعتماد العميل', en: 'Waiting for the client to accept' },
  waiting_client: { ar: 'بانتظار العميل', en: 'Waiting for the client' },
  on_hold: { ar: 'الطلب معلّق', en: 'The request is on hold' },
}

/**
 * REQUESTS-CARDS-001 — what a request needs from the agency now, read from the row's own fields: nothing on a finished one; a
 * person to own it while nobody does; else the next step of its status. A pause (the client's turn, a hold) is grey; a breached
 * SLA turns the step red.
 */
export function requestNeed(r: Pick<RequestRow, 'status' | 'assignee' | 'sla_breached' | 'waiting_on'>): RequestNeed {
  if (FINAL.has(r.status)) return { key: 'none', tone: 'bg-success', ar: 'لا شيء الآن', en: 'Nothing now' }
  const paused = PAUSED.has(r.status) || r.waiting_on === 'client' || r.waiting_on === 'hold'
  if (r.assignee === null && !paused) return { key: 'assign', tone: r.sla_breached ? 'bg-danger' : 'bg-warning', ar: 'أسند الطلب', en: 'Assign the request' }
  const step = STEP[r.status] ?? { ar: 'تابع الطلب', en: 'Follow the request' }
  if (paused) return { key: 'wait', tone: 'bg-text-muted', ...step }

  return { key: 'step', tone: r.sla_breached ? 'bg-danger' : 'bg-info', ...step }
}
