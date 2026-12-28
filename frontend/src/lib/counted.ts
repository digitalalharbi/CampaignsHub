import type { Locale } from '@/stores/ui'

/**
 * TYPOGRAPHY-PRODUCT-POLISH-001 — «1 accounts available» is a bug with a shrug in front of it.
 *
 * ## Why a module and not a ternary at each site
 *
 * English needs one decision and Arabic needs four, and the Arabic four are the reason this is
 * shared: the noun after a number changes FORM, not just its ending, and it changes on boundaries
 * nobody remembers at the call site — 1 takes the singular, 2 takes the dual, 3–10 take the plural,
 * and 11 upwards take the accusative singular. So «3 حسابات» and «11 حسابًا» are both correct and
 * «3 حسابًا» and «11 حسابات» are both wrong, and a product that writes them inline gets the common
 * case right and the rest wrong for as long as nobody counts.
 *
 * The product's own numeral rule is untouched: the DIGITS stay Latin everywhere
 * (CampaignsHub numeral preference). This is about the word beside them.
 *
 * ## The zero case
 *
 * Zero takes the same form as 11+ in Arabic («0 حسابًا»), which is grammatical and reads like a
 * receipt. Callers with a zero worth saying usually have a better sentence for it — «لم يُربط أي
 * حساب» — and this returns the grammatical form rather than pretending to decide that for them.
 */
export type ArabicForms = {
  /** 1 — حساب */
  one: string
  /** 2 — حسابان */
  two: string
  /** 3–10 — حسابات */
  few: string
  /** 0, 11+ — حسابًا */
  many: string
}

export function countedAr(n: number, forms: ArabicForms): string {
  const abs = Math.abs(Math.trunc(n))
  const hundreds = abs % 100

  if (abs === 1) return `${n} ${forms.one}`
  if (abs === 2) return `${n} ${forms.two}`
  if (hundreds >= 3 && hundreds <= 10) return `${n} ${forms.few}`

  return `${n} ${forms.many}`
}

export function countedEn(n: number, one: string, other: string): string {
  return `${n} ${Math.abs(n) === 1 ? one : other}`
}

/** «3 حسابات» · «1 account» — the phrase this product counts most often. */
export function accounts(n: number, locale: Locale): string {
  return locale === 'ar'
    ? countedAr(n, { one: 'حساب', two: 'حسابان', few: 'حسابات', many: 'حسابًا' })
    : countedEn(n, 'account', 'accounts')
}

/**
 * «3 حسابات إعلانية» · «1 ad account» — the noun AND its adjective, both agreeing with the count.
 *
 * Arabic agreement is not a suffix on the noun alone: «3 حسابات إعلاني» is as wrong as «3 حساب», and
 * it is the form that survives longest in a product, because the noun looks right on its own.
 */
export function adAccounts(n: number, locale: Locale): string {
  if (locale !== 'ar') return countedEn(n, 'ad account', 'ad accounts')

  const abs = Math.abs(Math.trunc(n))
  const hundreds = abs % 100
  const adjective = abs === 1 ? 'إعلاني' : abs === 2 ? 'إعلانيان' : hundreds >= 3 && hundreds <= 10 ? 'إعلانية' : 'إعلانيًا'

  return `${accounts(n, locale)} ${adjective}`
}

/** «3 حسابات مربوطة» · «1 account connected» — the same count, said about bindings. */
export function connectedAccounts(n: number, locale: Locale): string {
  return locale === 'ar'
    ? `${accounts(n, locale)} ${n === 1 ? 'مربوط' : n === 2 ? 'مربوطان' : 'مربوطة'}`
    : `${countedEn(n, 'account', 'accounts')} connected`
}

/** «3 حملات» · «1 campaign» */
export function campaigns(n: number, locale: Locale): string {
  return locale === 'ar'
    ? countedAr(n, { one: 'حملة', two: 'حملتان', few: 'حملات', many: 'حملة' })
    : countedEn(n, 'campaign', 'campaigns')
}

/** «3 مشاريع» · «1 project» */
export function projects(n: number, locale: Locale): string {
  return locale === 'ar'
    ? countedAr(n, { one: 'مشروع', two: 'مشروعان', few: 'مشاريع', many: 'مشروعًا' })
    : countedEn(n, 'project', 'projects')
}

/** «3 عملاء» · «1 client» */
export function clients(n: number, locale: Locale): string {
  return locale === 'ar'
    ? countedAr(n, { one: 'عميل', two: 'عميلان', few: 'عملاء', many: 'عميلًا' })
    : countedEn(n, 'client', 'clients')
}

/**
 * «3 أيام» · «1 day»
 *
 * The window labels are the reason this one exists: «آخر 7 أيام» and «آخر 30 يومًا» are both right
 * and were both written by hand at every call site, so half the product said «آخر 30 أيام».
 */
export function days(n: number, locale: Locale): string {
  return locale === 'ar'
    ? countedAr(n, { one: 'يوم', two: 'يومان', few: 'أيام', many: 'يومًا' })
    : countedEn(n, 'day', 'days')
}

/**
 * «3 مواد إعلانية» · «1 creative» — the noun AND its adjective, as `adAccounts` does.
 *
 * «مادة» alone is any material; the report is counting the ADS that ran, and the adjective is what
 * says so. Unlike `adAccounts` the adjective moves on only ONE of the four boundaries — the dual —
 * because «إعلانية» serves the singular, the plural and the accusative alike, so the branch is a
 * pair rather than the four-way chain that would look symmetrical and mean nothing.
 */
export function creatives(n: number, locale: Locale): string {
  if (locale !== 'ar') return countedEn(n, 'creative', 'creatives')

  const noun = countedAr(n, { one: 'مادة', two: 'مادتان', few: 'مواد', many: 'مادة' })

  return `${noun} ${Math.abs(Math.trunc(n)) === 2 ? 'إعلانيتان' : 'إعلانية'}`
}

/**
 * «3 ساعات» · «1 hour» — PROJECT-LIST-SURFACE-001.
 *
 * A list says how old a project's data is, and «قبل 3 ساعة» is the hand-written form this module
 * exists to stop. The accusative is «ساعةً» in full pointing and «ساعة» as the product writes it
 * elsewhere, so the `many` form matches the house spelling rather than introducing a second one.
 */
export function hours(n: number, locale: Locale): string {
  return locale === 'ar'
    ? countedAr(n, { one: 'ساعة', two: 'ساعتان', few: 'ساعات', many: 'ساعة' })
    : countedEn(n, 'hour', 'hours')
}

/** «3 أعضاء» · «1 member» — a project's team, counted on its card. */
export function members(n: number, locale: Locale): string {
  return locale === 'ar'
    ? countedAr(n, { one: 'عضو', two: 'عضوان', few: 'أعضاء', many: 'عضوًا' })
    : countedEn(n, 'member', 'members')
}

/**
 * «3 دقائق» · «1 minute» — INTEGRATION-SYNC-VISIBILITY-001.
 *
 * The integrations card counts down to the next scheduled sync, and «بعد 3 دقيقة» is exactly the
 * hand-written form this module exists to stop.
 */
export function minutes(n: number, locale: Locale): string {
  return locale === 'ar'
    ? countedAr(n, { one: 'دقيقة', two: 'دقيقتان', few: 'دقائق', many: 'دقيقة' })
    : countedEn(n, 'minute', 'minutes')
}

/** «3 تقارير» · «1 report» — the reports list's bulk delete (NASEL 2026-10-29). */
export function reports(n: number, locale: Locale): string {
  return locale === 'ar' ? countedAr(n, { one: 'تقرير', two: 'تقريران', few: 'تقارير', many: 'تقريرًا' }) : countedEn(n, 'report', 'reports')
}

/** «36 صفحة» · «1 page» — TEAM-PAGE-ONE-001: how much of the side menu a member's role opens. */
export function pages(n: number, locale: Locale): string {
  return locale === 'ar' ? countedAr(n, { one: 'صفحة', two: 'صفحتان', few: 'صفحات', many: 'صفحة' }) : countedEn(n, 'page', 'pages')
}

/** «4 اشتراكات» · «1 subscription» — TIME-COUNTED-001: the console's subscription counts. */
export function subscriptions(n: number, locale: Locale): string {
  return locale === 'ar' ? countedAr(n, { one: 'اشتراك', two: 'اشتراكان', few: 'اشتراكات', many: 'اشتراكًا' }) : countedEn(n, 'subscription', 'subscriptions')
}

/** «3 مساحات» · «11 مساحة» · «1 workspace» — the console's workspace counts. */
export function workspaces(n: number, locale: Locale): string {
  return locale === 'ar' ? countedAr(n, { one: 'مساحة', two: 'مساحتان', few: 'مساحات', many: 'مساحة' }) : countedEn(n, 'workspace', 'workspaces')
}

/** «21 عضوية» · «1 membership». */
export function memberships(n: number, locale: Locale): string {
  return locale === 'ar' ? countedAr(n, { one: 'عضوية', two: 'عضويتان', few: 'عضويات', many: 'عضوية' }) : countedEn(n, 'membership', 'memberships')
}

/** «3 طلبات مفتوحة» · «1 open request» — the noun and its adjective agree with the count. */
export function openRequests(n: number, locale: Locale): string {
  return locale === 'ar'
    ? countedAr(n, { one: 'طلب مفتوح', two: 'طلبان مفتوحان', few: 'طلبات مفتوحة', many: 'طلبًا مفتوحًا' })
    : countedEn(n, 'open request', 'open requests')
}

/** «3 أشهر» · «1 month» — a commitment's length. */
export function months(n: number, locale: Locale): string {
  return locale === 'ar' ? countedAr(n, { one: 'شهر', two: 'شهران', few: 'أشهر', many: 'شهرًا' }) : countedEn(n, 'month', 'months')
}

/** «3 مقاعد» · «1 seat». */
export function seats(n: number, locale: Locale): string {
  return locale === 'ar' ? countedAr(n, { one: 'مقعد', two: 'مقعدان', few: 'مقاعد', many: 'مقعدًا' }) : countedEn(n, 'seat', 'seats')
}
