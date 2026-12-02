/**
 * REPORT-AUDIENCE-LABELS-001 — Owner 2026-12-02 (1kcoffee link): «الكتلة للمناطق والاستهداف غير منطقية». The platforms send their own
 * labels verbatim (Meta «Asir Region'», Snapchat «Al - Madinah», TikTok a GeoNames id «103628», «AGE_25_34», «MALE»); a client reads the
 * same place and the same bracket in Arabic, once, whichever platform sent it. An unknown value is shown as sent — never guessed.
 */

type L = 'ar' | 'en'

/** Saudi first-order regions. GeoNames ids (TikTok's location ids) read from geonames.org/SA/administrative-division-saudi-arabia. */
const REGIONS: Array<{ ids: string[]; names: string[]; ar: string; en: string }> = [
  { ids: ['108411'], names: ['riyadh', 'riyad', 'arriyad', 'arriyadh'], ar: 'منطقة الرياض', en: 'Riyadh' },
  { ids: ['104514'], names: ['makkah', 'mecca', 'makkahalmukarramah', 'makka'], ar: 'منطقة مكة المكرمة', en: 'Makkah' },
  { ids: ['109224'], names: ['madinah', 'medina', 'almadinah', 'madina', 'almadinahalmunawwarah'], ar: 'منطقة المدينة المنورة', en: 'Madinah' },
  { ids: ['108241'], names: ['eastern', 'easternprovince', 'ashsharqiyah', 'sharqiyah', 'easternregion'], ar: 'المنطقة الشرقية', en: 'Eastern Province' },
  { ids: ['108933'], names: ['qassim', 'alqassim', 'qasim', 'alqasim'], ar: 'منطقة القصيم', en: 'Qassim' },
  { ids: ['106280'], names: ['hail', 'haail'], ar: 'منطقة حائل', en: 'Hail' },
  { ids: ['101627'], names: ['tabuk', 'tabouk'], ar: 'منطقة تبوك', en: 'Tabuk' },
  { ids: ['109579'], names: ['northernborders', 'alhududashshamaliyah', 'hududashshamaliyah', 'northernborder'], ar: 'منطقة الحدود الشمالية', en: 'Northern Borders' },
  { ids: ['105298'], names: ['jizan', 'jazan', 'gizan'], ar: 'منطقة جازان', en: 'Jazan' },
  { ids: ['103628'], names: ['najran'], ar: 'منطقة نجران', en: 'Najran' },
  { ids: ['109954'], names: ['bahah', 'albahah', 'albaha', 'baha'], ar: 'منطقة الباحة', en: 'Al Bahah' },
  { ids: ['109470'], names: ['jawf', 'aljawf', 'aljouf', 'jouf'], ar: 'منطقة الجوف', en: 'Al Jouf' },
  { ids: ['108179'], names: ['asir', 'aseer', 'assir'], ar: 'منطقة عسير', en: 'Asir' },
]

/** «Asir Region'», «Al - Madinah», «sa/Makkah Province» → «asir», «almadinah», «makkah». */
const squash = (v: string): string =>
  (v.includes('/') ? v.split('/').pop() ?? v : v)
    .toLowerCase()
    .replace(/\b(region|province|governorate|emirate|mintaqat|minṭaqat)\b/g, '')
    .replace(/[^a-z0-9؀-ۿ]+/g, '')

const regionOf = (value: string) => {
  const raw = value.trim()
  const key = squash(raw)
  const bare = key.startsWith('al') ? key.slice(2) : key
  return REGIONS.find((r) => r.ids.includes(raw) || r.names.includes(key) || r.names.includes(bare))
}

const GENDER: Record<string, [string, string]> = {
  male: ['ذكور', 'Male'], m: ['ذكور', 'Male'], men: ['ذكور', 'Male'],
  female: ['إناث', 'Female'], f: ['إناث', 'Female'], women: ['إناث', 'Female'],
  none: ['غير محدد', 'Unknown'], unknown: ['غير محدد', 'Unknown'], other: ['غير محدد', 'Unknown'],
}

const DEVICE: Record<string, [string, string]> = {
  mobile: ['جوال', 'Mobile'], mobile_app: ['تطبيق الجوال', 'Mobile app'], mobile_web: ['متصفح الجوال', 'Mobile web'], iphone: ['آيفون', 'iPhone'],
  ipad: ['آيباد', 'iPad'], android_smartphone: ['أندرويد', 'Android'], android_tablet: ['جهاز أندرويد لوحي', 'Android tablet'], ios: ['iOS', 'iOS'],
  android: ['أندرويد', 'Android'], desktop: ['كمبيوتر', 'Desktop'], tablet: ['جهاز لوحي', 'Tablet'], other: ['أخرى', 'Other'], unknown: ['غير محدد', 'Unknown'],
}

const PLACEMENT: Record<string, [string, string]> = {
  feed: ['آخر الأخبار', 'Feed'], story: ['القصص', 'Stories'], stories: ['القصص', 'Stories'], reels: ['ريلز', 'Reels'], instagram_reels: ['ريلز إنستقرام', 'Instagram Reels'],
  instagram_stories: ['قصص إنستقرام', 'Instagram Stories'], instagram_feed: ['إنستقرام', 'Instagram feed'], facebook_feed: ['فيسبوك', 'Facebook feed'],
  explore: ['استكشف', 'Explore'], search: ['البحث', 'Search'], audience_network: ['شبكة الجمهور', 'Audience Network'], messenger: ['ماسنجر', 'Messenger'],
  threads: ['ثريدز', 'Threads'], content: ['المحتوى', 'Content'], camera: ['الكاميرا', 'Camera'], spotlight: ['سبوتلايت', 'Spotlight'], discover: ['اكتشف', 'Discover'],
  user_stories: ['قصص الأصدقاء', 'Friends’ stories'], tiktok: ['تيك توك', 'TikTok'], pangle: ['بانجل', 'Pangle'],
}

/** «AGE_25_34» → «25–34», «AGE_55_100» → «55+», «13-17» stays. */
const ageLabel = (v: string, l: L): string | null => {
  const m = /^(?:age_)?(\d{2})[_-](\d{2,3})$/i.exec(v.trim())
  if (m) return Number(m[2]) >= 65 ? `${m[1]}+` : `${m[1]}–${m[2]}`
  const plus = /^(?:age_)?(\d{2})\+$/i.exec(v.trim())
  if (plus) return `${plus[1]}+`
  if (/^(none|unknown)$/i.test(v.trim())) return l === 'ar' ? 'غير محدد' : 'Unknown'
  return null
}

const titleCase = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())

/** The client's word for one audience value of one dimension. */
export function audienceValueLabel(dimension: string, value: string, l: L): string {
  const v = value.trim()
  if (dimension === 'region' || dimension === 'city' || dimension === 'country') {
    if (dimension === 'country' && /^sa$/i.test(v)) return l === 'ar' ? 'السعودية' : 'Saudi Arabia'
    const r = regionOf(v)
    if (r && dimension !== 'city') return l === 'ar' ? r.ar : r.en
    return v.includes('/') ? v.split('/').pop() ?? v : v
  }
  if (dimension === 'gender') {
    const g = GENDER[v.toLowerCase()]
    return g ? (l === 'ar' ? g[0] : g[1]) : v
  }
  if (dimension === 'age') return ageLabel(v, l) ?? v
  if (dimension === 'device') {
    const d = DEVICE[v.toLowerCase()]
    return d ? (l === 'ar' ? d[0] : d[1]) : titleCase(v)
  }
  if (dimension === 'placement') {
    const p = PLACEMENT[v.toLowerCase()]
    return p ? (l === 'ar' ? p[0] : p[1]) : titleCase(v)
  }
  return v
}

/** A region named in a targeting setting (a name or an id), in the client's words. */
export const targetRegionLabel = (v: unknown, l: L): string => audienceValueLabel('region', String(v), l)

/** REPORT-AUDIENCE-OBJECTIVE-001 — the campaign objective a delivery or a setting came from, named and coloured once. */
export const OBJECTIVE_META: Record<string, { ar: string; en: string; color: string }> = {
  sales: { ar: 'المبيعات', en: 'Sales', color: 'var(--success, #16a34a)' },
  awareness: { ar: 'الوعي', en: 'Awareness', color: 'var(--info, #2563eb)' },
  video: { ar: 'مشاهدات الفيديو', en: 'Video views', color: 'var(--purple, #7c3aed)' },
  traffic: { ar: 'الزيارات', en: 'Traffic', color: 'var(--warning, #d97706)' },
  engagement: { ar: 'التفاعل', en: 'Engagement', color: '#db2777' },
  leads: { ar: 'العملاء المحتملون', en: 'Leads', color: '#0d9488' },
  app: { ar: 'التطبيق', en: 'App', color: '#64748b' },
  unknown: { ar: 'هدف غير محدد', en: 'Objective not set', color: 'var(--text-muted, #94a3b8)' },
}

export const objectiveMeta = (key: string) => OBJECTIVE_META[key] ?? OBJECTIVE_META.unknown
