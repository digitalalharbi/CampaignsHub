import { rating, type ContentScore, type Criterion, type Grade } from './contentScore'

/**
 * CONTENT-CREATIVE-SIDE-001 — Owner 2026-12-02: «جانب إبداعي بنفس المنطق هذا 100%».
 *
 * The creative reading of the scorecard. It computes nothing: every part takes the criterion's own figure, grade and
 * normal band from `scoreContent`, and only names the part of the ad that figure measures and what to do with it. So
 * the ring, the colours and the score are the same in both views, and the two can never disagree.
 */
export interface CreativePart {
  key: Criterion['key']
  /** The part of the ad this criterion measures: the opening, the message, the length … */
  ar: string
  en: string
  /** The action for this grade — keep it, tighten it, change it. Null when the criterion is not graded. */
  action: { ar: string; en: string } | null
  value: number | null
  grade: Grade
  norm: [number, number]
}

const PART: Record<Criterion['key'], { ar: string; en: string }> = {
  hook: { ar: 'الافتتاحية', en: 'Opening' },
  hold: { ar: 'الرسالة', en: 'Message' },
  completion: { ar: 'الطول', en: 'Length' },
  ctr: { ar: 'الدعوة للإجراء', en: 'Call to action' },
  cart_order: { ar: 'العرض', en: 'Offer' },
  roas: { ar: 'المنتج', en: 'Product' },
  click_lead: { ar: 'النموذج', en: 'Form' },
  engagement: { ar: 'التفاعل', en: 'Engagement' },
}

type Line = { ar: string; en: string }

/** One short action per part and grade: strong, within the norm, below it. */
const ACTIONS: Record<Criterion['key'], Record<'good' | 'ok' | 'weak', Line>> = {
  hook: {
    good: { ar: 'البداية تشد', en: 'The opening stops the scroll' },
    ok: { ar: 'البداية مقبولة', en: 'The opening is fair' },
    weak: { ar: 'غيّر أول 3 ثواني', en: 'Change the first 3 seconds' },
  },
  hold: {
    good: { ar: 'الرسالة توصل', en: 'The message lands' },
    ok: { ar: 'الرسالة تتأخر شوي', en: 'The message comes a little late' },
    weak: { ar: 'قدّم العرض قبل ث5', en: 'Show the offer before second 5' },
  },
  completion: {
    good: { ar: 'الطول مناسب', en: 'The length works' },
    ok: { ar: 'الطول مقبول', en: 'The length is fair' },
    weak: { ar: 'قصّره لـ15 ثانية', en: 'Cut it to 15 seconds' },
  },
  ctr: {
    good: { ar: 'الدعوة تقنع', en: 'The call to action convinces' },
    ok: { ar: 'الدعوة تحتاج وضوح', en: 'The call to action needs to be clearer' },
    weak: { ar: 'اكتب الدعوة والسعر على الشاشة', en: 'Put the call to action and price on screen' },
  },
  cart_order: {
    good: { ar: 'العرض يقفل البيع', en: 'The offer closes the sale' },
    ok: { ar: 'العرض مقبول', en: 'The offer is fair' },
    weak: { ar: 'وضّح السعر والشحن', en: 'Make price and shipping clear' },
  },
  roas: {
    good: { ar: 'المنتج يبيع', en: 'The product sells' },
    ok: { ar: 'يبيع بحدود', en: 'It sells, within limits' },
    weak: { ar: 'جرّب منتج أو باقة ثانية', en: 'Try another product or bundle' },
  },
  click_lead: {
    good: { ar: 'النموذج سهل', en: 'The form is easy' },
    ok: { ar: 'النموذج مقبول', en: 'The form is fair' },
    weak: { ar: 'اختصر النموذج ووضّح العرض', en: 'Shorten the form and clarify the offer' },
  },
  engagement: {
    good: { ar: 'المحتوى يحرك تفاعل', en: 'The content draws engagement' },
    ok: { ar: 'تفاعل مقبول', en: 'Fair engagement' },
    weak: { ar: 'أضف سؤال أو موقف يستفز التعليق', en: 'Add a question or a moment that invites comments' },
  },
}

/** The creative verdict for the first weak part, in the scorecard's own order (`ContentScore.weakest`). */
const VERDICT: Record<Criterion['key'], Line> = {
  hook: { ar: 'البداية ما تشد — ابدأ بالمنتج أو السعر من أول ثانية', en: 'The opening does not stop the scroll — open on the product or price' },
  hold: { ar: 'الرسالة متأخرة — قدّم العرض بأول 5 ثواني', en: 'The message comes late — show the offer in the first 5 seconds' },
  completion: { ar: 'المقطع طويل — قصّره لـ15 ثانية', en: 'The video is long — cut it to 15 seconds' },
  ctr: { ar: 'يشوفونه وما يضغطون — اكتب الدعوة والسعر على الشاشة', en: 'Seen, not tapped — put the call to action and price on screen' },
  cart_order: { ar: 'العرض ما يقفل — وضّح السعر والشحن بالمقطع والصفحة', en: 'The offer does not close — make price and shipping clear in the ad and the page' },
  roas: { ar: 'المنتج ما يبيع بهالمحتوى — جرّب باقة ثانية', en: 'The product does not sell with this content — try another bundle' },
  click_lead: { ar: 'يضغطون وما يسجلون — اختصر النموذج ووضّح العرض', en: 'Taps that do not sign up — shorten the form and clarify the offer' },
  engagement: { ar: 'التفاعل ضعيف — أضف سؤال أو موقف يستفز التعليق', en: 'Weak engagement — add a question or a moment that invites comments' },
}

/** The message and the length both weak: the video loses people before the offer and is too long to finish. */
const LATE_AND_LONG: Line = {
  ar: 'الرسالة متأخرة — قدّم العرض بأول 5 ثواني وقصّره لـ15 ثانية',
  en: 'The message comes late — show the offer in the first 5 seconds and cut it to 15 seconds',
}

/** Nothing weak: the same thresholds as `rating`, said as what to do next. */
const STRONG: Record<'outstanding' | 'excellent' | 'good', Line> = {
  outstanding: { ar: 'ممتاز جداً — كرّر نفس الأسلوب', en: 'Outstanding — repeat the same style' },
  excellent: { ar: 'ممتاز — وسّعه', en: 'Excellent — scale it' },
  good: { ar: 'جيد', en: 'Good' },
}

export interface CreativeView {
  parts: CreativePart[]
  /** The ad's timeline coloured by its graded stages; empty when no stage of the video was graded. */
  strip: { key: 'hook' | 'hold' | 'completion' | 'ctr'; ar: string; en: string; grade: Grade }[]
  verdict: Line | null
}

const STRIP: { key: 'hook' | 'hold' | 'completion' | 'ctr'; ar: string; en: string }[] = [
  { key: 'hook', ar: '0–3ث', en: '0–3s' },
  { key: 'hold', ar: 'الرسالة', en: 'Message' },
  { key: 'completion', ar: 'الخاتمة', en: 'Ending' },
  { key: 'ctr', ar: 'الدعوة', en: 'CTA' },
]

export function creativeVerdict(s: ContentScore): Line | null {
  const graded = s.criteria.filter((c) => c.grade !== 'na')
  if (graded.length === 0) return null
  if (s.weakest === null) {
    const r = rating(s).en

    return r === 'Outstanding' ? STRONG.outstanding : r === 'Excellent' ? STRONG.excellent : STRONG.good
  }
  if (s.weakest === 'hold' && s.criteria.some((c) => c.key === 'completion' && c.grade === 'weak')) return LATE_AND_LONG

  return VERDICT[s.weakest]
}

export function creativeView(s: ContentScore): CreativeView {
  const parts: CreativePart[] = s.criteria.map((c) => ({
    key: c.key,
    ...PART[c.key],
    action: c.grade === 'na' ? null : ACTIONS[c.key][c.grade],
    value: c.value,
    grade: c.grade,
    norm: c.norm,
  }))
  const byKey = new Map(s.criteria.map((c) => [c.key, c.grade]))
  const videoGraded = (['hook', 'hold', 'completion'] as const).some((k) => (byKey.get(k) ?? 'na') !== 'na')
  const strip = videoGraded ? STRIP.map((p) => ({ ...p, grade: byKey.get(p.key) ?? ('na' as Grade) })) : []

  return { parts, strip, verdict: creativeVerdict(s) }
}
