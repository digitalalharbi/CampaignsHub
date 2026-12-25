/*
 * REPORT-LINK-REGION-001 / MEMBER-ACTIVITY-001 — a place as a reader says it, from what the server's geo file gives: an ISO country
 * code and the city's English name. Shared by the link views panel and the team's sign-in details.
 */

/**
 * Common cities in Arabic, keyed by the geo file's English name once its marks are taken off («Ad Dir‘īyah» → «ad diriyah»): the file
 * writes Saudi towns in transliteration with macrons and ‘ain, so a plain lookup missed them and the Arabic board read them in English
 * (Production 2026-12-25). Any city not listed keeps its own name.
 */
const CITY_AR_LIST: Array<[string, string]> = [
  ['Riyadh', 'الرياض'], ['Jeddah', 'جدة'], ['Mecca', 'مكة'], ['Makkah', 'مكة'], ['Medina', 'المدينة'], ['Al Madinah', 'المدينة'],
  ['Dammam', 'الدمام'], ['Al Khobar', 'الخبر'], ['Khobar', 'الخبر'], ['Dhahran', 'الظهران'], ['Taif', 'الطائف'], ['Tabuk', 'تبوك'],
  ['Abha', 'أبها'], ['Buraydah', 'بريدة'], ['Buraidah', 'بريدة'], ["Ha'il", 'حائل'], ['Hail', 'حائل'], ['Jizan', 'جازان'],
  ['Jazan', 'جازان'], ['Najran', 'نجران'], ['Al Hofuf', 'الهفوف'], ['Hofuf', 'الهفوف'], ['Khamis Mushait', 'خميس مشيط'],
  ['Khamis Mushayt', 'خميس مشيط'], ['Yanbu', 'ينبع'], ['Jubail', 'الجبيل'], ['Al Jubail', 'الجبيل'], ['Al Kharj', 'الخرج'],
  ['Qatif', 'القطيف'], ['Al Qatif', 'القطيف'], ['Unaizah', 'عنيزة'], ['Unayzah', 'عنيزة'], ['Arar', 'عرعر'], ['Sakakah', 'سكاكا'],
  ['Al Bahah', 'الباحة'], ['Ad Diriyah', 'الدرعية'], ['Diriyah', 'الدرعية'], ['Al Mubarraz', 'المبرز'], ['Ar Rass', 'الرس'],
  ['Az Zulfi', 'الزلفي'], ['Al Majmaah', 'المجمعة'], ['Hafr al Batin', 'حفر الباطن'], ['Hafar Al-Batin', 'حفر الباطن'],
  ['Sayhat', 'سيهات'], ['Ras Tanura', 'رأس تنورة'], ['Bishah', 'بيشة'], ['Sabya', 'صبيا'], ['Abu Arish', 'أبو عريش'],
  ['Ad Dawadimi', 'الدوادمي'], ['Al Qunfudhah', 'القنفذة'], ['Rabigh', 'رابغ'], ['Al Wajh', 'الوجه'], ['Duba', 'ضباء'],
  ['Al Ula', 'العلا'], ['Al Qurayyat', 'القريات'], ['Turayf', 'طريف'], ['Shaqra', 'شقراء'], ['Al Muzahimiyah', 'المزاحمية'],
  ['Al Khafji', 'الخفجي'], ['Al Lith', 'الليث'], ['Baljurashi', 'بلجرشي'], ['Muhayil', 'محايل'], ['Samtah', 'صامطة'],
  ['Dubai', 'دبي'], ['Abu Dhabi', 'أبوظبي'], ['Sharjah', 'الشارقة'], ['Kuwait City', 'الكويت'], ['Doha', 'الدوحة'],
  ['Manama', 'المنامة'], ['Muscat', 'مسقط'], ['Cairo', 'القاهرة'], ['Amman', 'عمّان'],
]

/** «Ad Dir‘īyah», «Ad-Dir'iyah» and «ad diriyah» are one key: marks, apostrophes and hyphens off, lower case, single spaces. */
export function cityKey(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’ʿʾ'`´]/g, '').replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase()
}

const CITY_AR = new Map(CITY_AR_LIST.map(([en, ar]) => [cityKey(en), ar]))

/** «الرياض، السعودية» from a country code and the file's city name; the country is named by the browser in the reader's language. */
/** The browser's long official names, said the way a reader says them. */
const COUNTRY_AR: Record<string, string> = { SA: 'السعودية', AE: 'الإمارات', GB: 'بريطانيا', US: 'أمريكا' }

function countryName(code: string, ar: boolean): string {
  if (ar && COUNTRY_AR[code]) return COUNTRY_AR[code]
  try {
    return new Intl.DisplayNames([ar ? 'ar' : 'en'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

/** «الرياض، السعودية» from a country code and the file's city name; any other country is named by the browser. */
export function placeName(country: string | null, city: string | null, ar: boolean): string {
  if (!country) return ar ? 'غير معروف' : 'Unknown'
  const town = city ? (ar ? CITY_AR.get(cityKey(city)) ?? city : city) : null
  const name = countryName(country, ar)

  return town ? `${town}${ar ? '، ' : ', '}${name}` : name
}
