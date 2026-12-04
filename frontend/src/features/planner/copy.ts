import type { Confidence, Industry, Level, Objective, Platform, SeasonKey, Warning } from './engine'

type L = { ar: string; en: string }

export const OBJECTIVE_COPY: Record<Objective, L & { plainAr: string; plainEn: string; unitAr: string; unitEn: string; costAr: string; costEn: string }> = {
  awareness: { ar: 'وعي', en: 'Awareness', plainAr: 'ناس تعرفك', plainEn: 'People who know you', unitAr: 'ظهور', unitEn: 'Impressions', costAr: 'تكلفة الألف ظهور', costEn: 'Cost per 1,000 impressions' },
  traffic: { ar: 'زيارات', en: 'Traffic', plainAr: 'زوار لموقعك أو متجرك', plainEn: 'Visitors to your site or store', unitAr: 'نقرة', unitEn: 'Clicks', costAr: 'تكلفة النقرة', costEn: 'Cost per click' },
  leads: { ar: 'عملاء محتملون', en: 'Leads', plainAr: 'ناس تتواصل معك', plainEn: 'People who contact you', unitAr: 'عميل محتمل', unitEn: 'Leads', costAr: 'تكلفة العميل المحتمل', costEn: 'Cost per lead' },
  sales: { ar: 'مبيعات', en: 'Sales', plainAr: 'طلبات ومبيعات', plainEn: 'Orders and sales', unitAr: 'طلب', unitEn: 'Orders', costAr: 'تكلفة الطلب', costEn: 'Cost per order' },
  app_install: { ar: 'تحميل تطبيق', en: 'App installs', plainAr: 'تحميل تطبيقك', plainEn: 'Installs of your app', unitAr: 'تحميل', unitEn: 'Installs', costAr: 'تكلفة التحميل', costEn: 'Cost per install' },
  followers: { ar: 'زيادة متابعين', en: 'Followers', plainAr: 'متابعين لحسابك', plainEn: 'Followers for your account', unitAr: 'متابع', unitEn: 'Followers', costAr: 'تكلفة المتابع', costEn: 'Cost per follower' },
  branches: { ar: 'زيارات الفروع (أوفلاين)', en: 'Branch visits (offline)', plainAr: 'ظهور ونقرات لصفحة هبوط الفروع', plainEn: 'Impressions and clicks to the branches landing page', unitAr: 'زيارة صفحة هبوط', unitEn: 'Landing page visits', costAr: 'تكلفة الزيارة', costEn: 'Cost per visit' },
}

export const INDUSTRY_COPY: Record<Industry, L> = {
  general: { ar: 'متجر إلكتروني', en: 'Online store' },
  food: { ar: 'أغذية وحلويات', en: 'Food & sweets' },
  coffee: { ar: 'قهوة ومحامص', en: 'Coffee & roasters' },
  fashion: { ar: 'أزياء وأقمشة', en: 'Fashion & fabrics' },
  perfume: { ar: 'عطور وتجميل', en: 'Perfume & beauty' },
  real_estate: { ar: 'عقار', en: 'Real estate' },
  education: { ar: 'تعليم ومعارض', en: 'Education & fairs' },
  events: { ar: 'فعاليات وتذاكر', en: 'Events & tickets' },
  charity: { ar: 'جمعيات خيرية', en: 'Charities' },
  apps: { ar: 'تطبيقات', en: 'Apps' },
  b2b: { ar: 'خدمات الشركات', en: 'B2B services' },
}

export const PLATFORM_COPY: Record<Platform, L> = {
  snapchat: { ar: 'سناب', en: 'Snapchat' },
  tiktok: { ar: 'تيك توك', en: 'TikTok' },
  meta: { ar: 'ميتا', en: 'Meta' },
  google: { ar: 'قوقل', en: 'Google' },
  x: { ar: 'إكس', en: 'X' },
  linkedin: { ar: 'لينكدإن', en: 'LinkedIn' },
  openai_ads: { ar: 'شات جي بي تي', en: 'ChatGPT' },
}

export const LEVEL_COPY: Record<Level, L & { riskAr: string; riskEn: string }> = {
  conservative: { ar: 'متحفظ', en: 'Conservative', riskAr: 'مخاطرة منخفضة', riskEn: 'Low risk' },
  expected: { ar: 'متوقع', en: 'Expected', riskAr: 'مخاطرة متوسطة', riskEn: 'Medium risk' },
  ambitious: { ar: 'طموح', en: 'Ambitious', riskAr: 'مخاطرة عالية', riskEn: 'High risk' },
}

export const CONFIDENCE_COPY: Record<Confidence, L & { whyAr: string; whyEn: string }> = {
  high: { ar: 'ثقة عالية', en: 'High confidence', whyAr: 'من نتائج المشروع نفسه', whyEn: "From this project's own results" },
  medium: { ar: 'ثقة متوسطة', en: 'Medium confidence', whyAr: 'من حملات فعلية في السعودية', whyEn: 'From real campaigns in Saudi Arabia' },
  low: { ar: 'ثقة منخفضة', en: 'Low confidence', whyAr: 'قيم مبدئية تتأكد بعد الاختبار', whyEn: 'Starting values, confirmed after the test' },
}

export const SEASON_COPY: Record<SeasonKey, L> = {
  ramadan: { ar: 'رمضان', en: 'Ramadan' },
  last_ten: { ar: 'العشر الأواخر', en: 'Last ten nights' },
  eid_fitr: { ar: 'عيد الفطر', en: 'Eid al-Fitr' },
  eid_adha: { ar: 'عيد الأضحى', en: 'Eid al-Adha' },
  white_friday: { ar: 'الجمعة البيضاء', en: 'White Friday' },
  national_day: { ar: 'اليوم الوطني', en: 'National Day' },
  founding_day: { ar: 'يوم التأسيس', en: 'Founding Day' },
  summer: { ar: 'الصيف', en: 'Summer' },
  school: { ar: 'العودة للمدارس', en: 'Back to school' },
}

export const WARNING_COPY: Record<Warning, L> = {
  min_daily: { ar: 'الميزانية اليومية أقل من حد المنصة', en: 'Daily budget below the platform minimum' },
  learning: { ar: 'نتائج قليلة للتعلّم — ركّز المنصات', en: 'Too few results to learn — use fewer platforms' },
  no_cost: { ar: 'المنصة لا تقدم هذا الهدف', en: 'This platform does not offer this objective' },
}

/** Who a result depends on — said up front, so the estimate is never read as a promise. */
export const FACTORS: Record<Objective, { ar: string; en: string; owner: 'client' | 'agency' }[]> = {
  awareness: [
    { ar: 'المحتوى الإعلاني', en: 'Ad content', owner: 'agency' },
    { ar: 'الاستهداف', en: 'Targeting', owner: 'agency' },
    { ar: 'الموسم والمنافسة', en: 'Season & competition', owner: 'client' },
  ],
  traffic: [
    { ar: 'المحتوى الإعلاني', en: 'Ad content', owner: 'agency' },
    { ar: 'الاستهداف', en: 'Targeting', owner: 'agency' },
    { ar: 'سرعة الموقع', en: 'Site speed', owner: 'client' },
  ],
  leads: [
    { ar: 'الاستهداف والمحتوى', en: 'Targeting & content', owner: 'agency' },
    { ar: 'العرض والسعر', en: 'Offer & price', owner: 'client' },
    { ar: 'سرعة الرد على العملاء', en: 'Speed of reply', owner: 'client' },
  ],
  sales: [
    { ar: 'الاستهداف والتحسين', en: 'Targeting & optimisation', owner: 'agency' },
    { ar: 'العرض والسعر', en: 'Offer & price', owner: 'client' },
    { ar: 'جاهزية المتجر والمخزون', en: 'Store & stock readiness', owner: 'client' },
  ],
  app_install: [
    { ar: 'المحتوى الإعلاني', en: 'Ad content', owner: 'agency' },
    { ar: 'صفحة التطبيق في المتجر', en: 'App store page', owner: 'client' },
    { ar: 'تقييم التطبيق', en: 'App rating', owner: 'client' },
  ],
  followers: [
    { ar: 'المحتوى الإعلاني', en: 'Ad content', owner: 'agency' },
    { ar: 'جودة الحساب ومحتواه', en: 'Account quality', owner: 'client' },
    { ar: 'الاستمرارية في النشر', en: 'Posting consistency', owner: 'client' },
  ],
  branches: [
    { ar: 'استهداف مواقع الفروع', en: 'Branch location targeting', owner: 'agency' },
    { ar: 'المحتوى الإعلاني', en: 'Ad content', owner: 'agency' },
    { ar: 'سرعة صفحة الهبوط', en: 'Landing page speed', owner: 'client' },
  ],
}

/** The Owner's note, word for word, under every total and in every export (2026-12-03). */
export const PLAN_NOTE =
  'All figures mentioned in this document are estimates and may increase or decrease depending on the quality of content and proposals submitted, as well as advertising platform rates and the performance-based approach applied in marketing campaigns.'
