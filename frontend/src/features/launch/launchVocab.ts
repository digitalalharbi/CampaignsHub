/**
 * LAUNCH-STEPS-001 — the launcher's words: its sections, and the platforms' codes said as a person reads them.
 */
export type SectionId = 'goal' | 'accounts' | 'info' | 'content' | 'targeting' | 'budget' | 'schedule'

export const SECTIONS: SectionId[] = ['goal', 'accounts', 'info', 'content', 'targeting', 'budget', 'schedule']

export const SECTION_TITLE: Record<SectionId, [string, string]> = {
  goal: ['هدف الحملة الإعلانية', 'Campaign objective'],
  accounts: ['المنصات والحسابات', 'Platforms & accounts'],
  info: ['معلومات الحملة', 'Campaign details'],
  content: ['المحتوى الإعلاني', 'Ad content'],
  targeting: ['الاستهداف', 'Targeting'],
  budget: ['الميزانية', 'Budget'],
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
