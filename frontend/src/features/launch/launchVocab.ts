/**
 * LAUNCH-STEPS-001 — the launcher's words: its sections, and the platforms' codes said as a person reads them.
 */
export type SectionId = 'goal' | 'accounts' | 'info' | 'content' | 'targeting' | 'budget' | 'schedule'

export const SECTIONS: SectionId[] = ['goal', 'accounts', 'info', 'content', 'targeting', 'budget', 'schedule']

/**
 * LAUNCH-FLOW-001 (Owner 2026-12-25 16:00 «افتراضيات التالي التالي حتى الميزانية») — the path «التالي» walks, TikTok's own order:
 * accounts, content, audience, then budget and duration. The details (name, objective per platform, optimisation) and the schedule
 * come filled with defaults and are changed from the summary with «تعديل».
 */
export const FLOW: SectionId[] = ['accounts', 'content', 'targeting', 'budget']

export const SECTION_TITLE: Record<SectionId, [string, string]> = {
  goal: ['هدف الحملة الإعلانية', 'Campaign objective'],
  accounts: ['المنصات والحسابات', 'Platforms & accounts'],
  info: ['معلومات الحملة', 'Campaign details'],
  content: ['المحتوى الإعلاني', 'Ad content'],
  targeting: ['الاستهداف', 'Targeting'],
  budget: ['الميزانية والمدة', 'Budget & duration'],
  schedule: ['الجدول', 'Schedule'],
}

/** The platforms' call-to-action codes, said as a person reads them on the ad. */
export const CTA_LABEL: Record<string, [string, string]> = {
  LEARN_MORE: ['معرفة المزيد', 'Learn more'],
  SHOP_NOW: ['تسوّق الآن', 'Shop now'],
  ORDER_NOW: ['اطلب الآن', 'Order now'],
  SIGN_UP: ['سجّل الآن', 'Sign up'],
  CONTACT_US: ['تواصل معنا', 'Contact us'],
  BOOK_NOW: ['احجز الآن', 'Book now'],
  GET_OFFER: ['احصل على العرض', 'Get offer'],
  SUBSCRIBE: ['اشترك', 'Subscribe'],
  DOWNLOAD: ['تنزيل', 'Download'],
  APPLY_NOW: ['قدّم الآن', 'Apply now'],
  VISIT_STORE: ['زيارة المتجر', 'Visit store'],
}
export const ctaText = (code: string, ar: boolean): string => CTA_LABEL[code]?.[ar ? 0 : 1] ?? code

/** What each platform optimises the ad group for, in words; an unknown code is shown as it is. */
const GOAL_LABEL: Record<string, [string, string]> = {
  OFFSITE_CONVERSIONS: ['التحويلات على الموقع', 'Website conversions'],
  CONVERT: ['التحويل', 'Conversion'],
  PIXEL_PURCHASE: ['الشراء', 'Purchase'],
  PIXEL_SIGNUP: ['التسجيل', 'Sign-up'],
  LANDING_PAGE_VIEWS: ['مشاهدات صفحة الهبوط', 'Landing page views'],
  LINK_CLICKS: ['النقرات على الرابط', 'Link clicks'],
  CLICK: ['النقرات', 'Clicks'],
  SWIPES: ['السحب للأعلى', 'Swipe-ups'],
  LEAD_GENERATION: ['العملاء المحتملون', 'Leads'],
  REACH: ['الوصول', 'Reach'],
  IMPRESSIONS: ['الظهور', 'Impressions'],
  VIDEO_VIEWS: ['مشاهدات الفيديو', 'Video views'],
  THRUPLAY: ['مشاهدة كاملة', 'ThruPlay'],
  CPC: ['تكلفة النقرة', 'Cost per click'],
  CPM: ['تكلفة الألف ظهور', 'Cost per 1,000 impressions'],
}
export const goalText = (code: string, ar: boolean): string => GOAL_LABEL[code]?.[ar ? 0 : 1] ?? code

/** The events a launch strategy optimises for, as the platforms' event names. */
const EVENT_LABEL: Record<string, [string, string]> = {
  Purchase: ['الشراء', 'Purchase'], AddToCart: ['الإضافة للسلة', 'Add to cart'], Lead: ['العميل المحتمل', 'Lead'], PageView: ['مشاهدة الصفحة', 'Page view'],
}
export const eventText = (code: string, ar: boolean): string => EVENT_LABEL[code]?.[ar ? 0 : 1] ?? code

export const COUNTRIES: Array<[string, string, string]> = [
  ['SA', 'السعودية', 'Saudi Arabia'], ['AE', 'الإمارات', 'UAE'], ['KW', 'الكويت', 'Kuwait'], ['QA', 'قطر', 'Qatar'],
  ['BH', 'البحرين', 'Bahrain'], ['OM', 'عُمان', 'Oman'], ['EG', 'مصر', 'Egypt'], ['JO', 'الأردن', 'Jordan'],
]
export const countryText = (code: string, ar: boolean): string => COUNTRIES.find((c) => c[0] === code)?.[ar ? 1 : 2] ?? code

/** Age as TikTok offers it — a whole range or a band — so one choice reads the same on every platform. */
export const AGES: Array<{ id: string; min: number | null; max: number | null; ar: string; en: string }> = [
  { id: 'all', min: null, max: null, ar: 'دون حدود', en: 'No limit' },
  { id: '18+', min: 18, max: 65, ar: '+18', en: '18+' },
  { id: '18-24', min: 18, max: 24, ar: '18–24', en: '18–24' },
  { id: '25-34', min: 25, max: 34, ar: '25–34', en: '25–34' },
  { id: '35-44', min: 35, max: 44, ar: '35–44', en: '35–44' },
  { id: '45-54', min: 45, max: 54, ar: '45–54', en: '45–54' },
  { id: '25-54', min: 25, max: 54, ar: '25–54', en: '25–54' },
  { id: '55+', min: 55, max: 65, ar: '+55', en: '55+' },
]

export const GENDERS: Array<{ id: 'all' | 'male' | 'female'; ar: string; en: string }> = [
  { id: 'all', ar: 'الكل', en: 'All' },
  { id: 'male', ar: 'ذكور', en: 'Men' },
  { id: 'female', ar: 'إناث', en: 'Women' },
]

/** Each platform's campaign objective, said the way its own manager says it; an unknown code falls to the shared labels. */
export const OBJECTIVE_LABEL: Record<string, [string, string]> = {
  OUTCOME_SALES: ['المبيعات', 'Sales'], OUTCOME_TRAFFIC: ['الزيارات', 'Traffic'], OUTCOME_LEADS: ['العملاء المحتملون', 'Leads'],
  OUTCOME_AWARENESS: ['الوعي', 'Awareness'], OUTCOME_ENGAGEMENT: ['التفاعل', 'Engagement'], OUTCOME_APP_PROMOTION: ['ترويج التطبيق', 'App promotion'],
  WEB_CONVERSIONS: ['تحويلات موقع الويب', 'Website conversions'], PRODUCT_SALES: ['مبيعات المنتجات', 'Product sales'],
  TRAFFIC: ['الزيارات', 'Traffic'], REACH: ['الوصول', 'Reach'], VIDEO_VIEWS: ['مشاهدات الفيديو', 'Video views'],
  ENGAGEMENT: ['تفاعل المجتمع', 'Community interaction'], LEAD_GENERATION: ['العملاء المحتملون', 'Lead generation'],
  APP_PROMOTION: ['ترويج التطبيق', 'App promotion'], SALES: ['المبيعات', 'Sales'], LEADS: ['العملاء المحتملون', 'Leads'],
  AWARENESS_AND_ENGAGEMENT: ['الوعي والتفاعل', 'Awareness & engagement'], SEARCH: ['البحث', 'Search'],
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const GOAL_NAME: Record<string, string> = { sales: 'Sales', leads: 'Leads', traffic: 'Traffic', awareness: 'Awareness' }

/** The Owner's naming style: the date first as «25Dec 2026», «ــ» between the parts, in English. Read on Riyadh's calendar. */
export const defaultName = (goal: string, now: Date = new Date()): string => {
  const riyadh = new Date(now.getTime() + 3 * 3600_000)
  return `${riyadh.getUTCDate()}${MONTHS[riyadh.getUTCMonth()]} ${riyadh.getUTCFullYear()} ــ ${GOAL_NAME[goal] ?? 'Campaign'}`
}

/** Business goal → each platform's objective, the same map the server's strategy reads (JourneyPlanner::OBJECTIVES). */
export const GOAL_OBJECTIVE: Record<string, Record<string, string[]>> = {
  sales: { meta: ['OUTCOME_SALES'], snapchat: ['SALES'], tiktok: ['WEB_CONVERSIONS', 'PRODUCT_SALES'], google: ['SEARCH'] },
  leads: { meta: ['OUTCOME_LEADS'], snapchat: ['LEADS'], tiktok: ['LEAD_GENERATION'], google: ['SEARCH'] },
  traffic: { meta: ['OUTCOME_TRAFFIC'], snapchat: ['TRAFFIC'], tiktok: ['TRAFFIC'], google: ['SEARCH'] },
  awareness: { meta: ['OUTCOME_AWARENESS'], snapchat: ['AWARENESS_AND_ENGAGEMENT'], tiktok: ['REACH'], google: ['SEARCH'] },
}

/** What an ad group is optimised for by default, in the order a goal prefers them; the first one the platform offers is taken. */
export const GOAL_OPTIMISATION: Record<string, string[]> = {
  sales: ['OFFSITE_CONVERSIONS', 'PIXEL_PURCHASE', 'CONVERT', 'LANDING_PAGE_VIEWS', 'LINK_CLICKS', 'SWIPES', 'CLICK'],
  leads: ['LEAD_GENERATION', 'PIXEL_SIGNUP', 'OFFSITE_CONVERSIONS', 'LINK_CLICKS', 'SWIPES', 'CLICK'],
  traffic: ['LANDING_PAGE_VIEWS', 'LINK_CLICKS', 'SWIPES', 'CLICK'],
  awareness: ['REACH', 'IMPRESSIONS', 'VIDEO_VIEWS', 'CLICK'],
}

/** Daily amounts offered as a tap, by the account's currency; «مخصص» takes any other amount. Suggestions, not a recommendation. */
export const budgetSuggestions = (currency: string | null | undefined): number[] =>
  ['SAR', 'AED', 'QAR'].includes((currency ?? '').toUpperCase()) ? [75, 150, 300, 750] : [20, 40, 80, 200]

/** The run's length as TikTok offers it; a number of days ends the ad group at 23:59 Riyadh on the last day. */
export const DURATIONS = [7, 14, 30]

export const endAfterDays = (days: number, now: Date = new Date()): string => {
  const riyadh = new Date(now.getTime() + 3 * 3600_000 + days * 86_400_000)
  return `${riyadh.toISOString().slice(0, 10)}T23:59:00+03:00`
}
