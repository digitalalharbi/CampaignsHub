/**
 * STORE-SOURCE-WORDS-001 — a merchant's UTM source or referring site in words a reader knows, never a raw tag («affiliate»,
 * «businesschat», «chatgpt com»). Only words whose meaning is fixed; any other source keeps its own name, a Latin one capitalised.
 */
const SOURCE_WORDS: Record<string, [string, string]> = {
  affiliate: ['التسويق بالعمولة', 'Affiliates'],
  coupon: ['كوبون', 'Coupon'],
  coupons: ['كوبونات', 'Coupons'],
  affiliates: ['التسويق بالعمولة', 'Affiliates'],
  referral: ['إحالة من موقع', 'Referral'],
  wishlist: ['قائمة الأمنيات', 'Wishlist'],
  tamara: ['تمارا', 'Tamara'],
  tabby: ['تابي', 'Tabby'],
  businesschat: ['واتساب للأعمال', 'WhatsApp Business'],
  chatgpt: ['ChatGPT', 'ChatGPT'],
  chatgptcom: ['ChatGPT', 'ChatGPT'],
  whatsapp: ['واتساب', 'WhatsApp'],
  instagram: ['إنستقرام', 'Instagram'],
  facebook: ['فيسبوك', 'Facebook'],
  youtube: ['يوتيوب', 'YouTube'],
  email: ['البريد الإلكتروني', 'Email'],
  newsletter: ['النشرة البريدية', 'Newsletter'],
  sms: ['الرسائل النصية', 'SMS'],
  direct: ['دخول مباشر', 'Direct'],
  salla: ['سلة', 'Salla'],
  // SITE-SOURCES-BOARD-001 — the platforms and search engines a website names as a source, in the product's own words.
  snapchat: ['سناب شات', 'Snapchat'],
  google: ['جوجل', 'Google'],
  tiktok: ['تيك توك', 'TikTok'],
  ig: ['إنستقرام', 'Instagram'],
  fb: ['فيسبوك', 'Facebook'],
  twitter: ['إكس', 'X'],
  tco: ['إكس', 'X'],
  linkedin: ['لينكدإن', 'LinkedIn'],
  bing: ['بينق', 'Bing'],
  telegram: ['تيليقرام', 'Telegram'],
}

export function sourceWord(label: string, ar: boolean): string {
  const key = label.toLowerCase().replace(/^www\./, '').replace(/\.(com|sa|net|org|io)$/, '').replace(/[\s._-]+/g, '')
  const word = SOURCE_WORDS[key]
  if (word) return ar ? word[0] : word[1]

  return /^[a-z]/.test(label) ? label.charAt(0).toUpperCase() + label.slice(1) : label
}


/**
 * STORE-SOURCE-WORDS-001 — a campaign name as an order carries it, or null where it is a platform's technical trace (an id, a
 * click-id note such as «Using the CLICKID gad_source provided by google») that names nothing a reader knows.
 */
export function readableCampaign(name: string | null | undefined): string | null {
  const v = (name ?? '').trim()
  if (v === '') return null
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) || /^\d{6,}$/.test(v)) return null
  if (/click\s*id|gad_source|gclid|fbclid|ttclid|sccid/i.test(v)) return null

  return v
}
