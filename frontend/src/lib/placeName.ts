/*
 * REPORT-LINK-REGION-001 / MEMBER-ACTIVITY-001 — a place as a reader says it, from what the server's geo file gives: an ISO country
 * code and the city's English name. Shared by the link views panel and the team's sign-in details.
 */

/** Common cities by the name the geo file gives them, in Arabic; any other city keeps its own name. */
const CITY_AR: Record<string, string> = {
  Riyadh: 'الرياض', Jeddah: 'جدة', Mecca: 'مكة', Makkah: 'مكة', Medina: 'المدينة', 'Al Madinah': 'المدينة', Dammam: 'الدمام',
  'Al Khobar': 'الخبر', Khobar: 'الخبر', Dhahran: 'الظهران', Taif: 'الطائف', Tabuk: 'تبوك', Abha: 'أبها', Buraydah: 'بريدة',
  Buraidah: 'بريدة', "Ha'il": 'حائل', Hail: 'حائل', Jizan: 'جازان', Jazan: 'جازان', Najran: 'نجران', 'Al Hofuf': 'الهفوف', Hofuf: 'الهفوف',
  'Khamis Mushait': 'خميس مشيط', Yanbu: 'ينبع', Jubail: 'الجبيل', 'Al Jubail': 'الجبيل', 'Al Kharj': 'الخرج', Qatif: 'القطيف',
  Unaizah: 'عنيزة', Arar: 'عرعر', Sakakah: 'سكاكا', 'Al Bahah': 'الباحة', Dubai: 'دبي', 'Abu Dhabi': 'أبوظبي', Sharjah: 'الشارقة',
  'Kuwait City': 'الكويت', Doha: 'الدوحة', Manama: 'المنامة', Muscat: 'مسقط', Cairo: 'القاهرة', Amman: 'عمّان',
}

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
  const town = city ? (ar ? CITY_AR[city] ?? city : city) : null
  const name = countryName(country, ar)

  return town ? `${town}${ar ? '، ' : ', '}${name}` : name
}
