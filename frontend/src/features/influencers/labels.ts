type Label = { ar: string; en: string; tone: string }

const MUTED = 'bg-surface-secondary text-text-muted'

/** Every status the server can send, in the reader's words. An unknown one is shown as it came. */
export const COLLABORATION_STATUS: Record<string, Label> = {
  draft: { ar: 'مسودة', en: 'Draft', tone: MUTED },
  negotiating: { ar: 'قيد التفاوض', en: 'Negotiating', tone: 'bg-info/15 text-info' },
  awaiting_creator: { ar: 'بانتظار الرد', en: 'Awaiting creator', tone: 'bg-warning/15 text-warning' },
  active: { ar: 'قيد التنفيذ', en: 'Active', tone: 'bg-success/15 text-success' },
  declined: { ar: 'اعتذر المؤثر', en: 'Declined', tone: 'bg-danger/15 text-danger' },
  completed: { ar: 'مكتمل', en: 'Completed', tone: 'bg-brand-primary-soft text-brand-700' },
  cancelled: { ar: 'ملغي', en: 'Cancelled', tone: MUTED },
}

export const DELIVERABLE_STATE: Record<string, Label> = {
  pending: { ar: 'بانتظار التسليم', en: 'Not delivered', tone: 'bg-warning/15 text-warning' },
  submitted: { ar: 'بانتظار الاعتماد', en: 'To review', tone: 'bg-info/15 text-info' },
  approved: { ar: 'تم الاعتماد', en: 'Approved', tone: 'bg-success/15 text-success' },
  rejected: { ar: 'يحتاج تعديلًا', en: 'Needs changes', tone: 'bg-danger/15 text-danger' },
  published: { ar: 'تم النشر', en: 'Published', tone: 'bg-brand-primary-soft text-brand-700' },
  cancelled: { ar: 'ملغى', en: 'Cancelled', tone: MUTED },
}

const TYPES: Record<string, { ar: string; en: string }> = {
  post: { ar: 'منشور', en: 'Post' }, story: { ar: 'ستوري', en: 'Story' }, reel: { ar: 'ريل', en: 'Reel' },
  video: { ar: 'فيديو', en: 'Video' }, review: { ar: 'تقييم', en: 'Review' }, snap: { ar: 'سناب', en: 'Snap' }, live: { ar: 'بث مباشر', en: 'Live' },
}

export const labelOf = (map: Record<string, Label>, key: string, ar: boolean) => {
  const found = map[key]

  return { text: found ? (ar ? found.ar : found.en) : key, tone: found?.tone ?? MUTED }
}

export const deliverableType = (type: string, ar: boolean): string => TYPES[type] ? (ar ? TYPES[type].ar : TYPES[type].en) : type

/** Instagram and Facebook wear their own tile here, not their parent company's mark. */
export const markOf = (platform: string): string => platform === 'instagram' ? 'instagram_profile' : platform === 'facebook' ? 'facebook_page' : platform
