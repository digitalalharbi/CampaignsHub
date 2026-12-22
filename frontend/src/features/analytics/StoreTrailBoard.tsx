import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowLeftRight, ArrowUp, CalendarDays, Calculator, CircleHelp, DatabaseZap, Eye, FileSearch, Globe, Hourglass, Layers, Link2, MousePointerClick, Radar, Route, Scale, Settings2, Shield, ShieldAlert, ShieldCheck, Store, Ticket, XCircle } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent, wholeMoney } from './format'
import { Donut } from './StoreDonut'
import { attributionWindow } from '@/features/reports/attributionWindow'
import { days as daysWord } from '@/lib/counted'
import type { StoreTrailPayload, ThreeSourcesPayload, TrailDifference, TrailOther, TrailWindow } from './storeAnalyticsApi'

/**
 * STORE-SOURCE-BOARD-001 (Owner 2026-12-22 16:53–17:04) — «احتاج اعطي مخرجات واضحة للعميل … المصادر الحقيقية والطلبات وليش الفرق …
 * لا تبخل بالبيانات … قلل الابعاد … ووحّدها سوا بالتحليلات او بالتقارير».
 *
 * ONE board for the store's real order sources, drawn by the analytics store tab and by the live and saved reports alike. It takes the
 * place of the boards that each told part of the story (the attribution centre, the sources ring, the source tracking and the match
 * grades): the totals, who brought the orders (a ring beside a ranked list: the ad platforms beside coupons, the merchant's own UTM
 * sources and referring sites), one card per platform (real orders against its claim, the multiple, the gap split by its reasons, the
 * real cost per order and return where the spend is known), one «why the gap» line and one strip of how sure each order is.
 *
 * Outputs only (STORE-TRAIL-EXEC-001): no campaign, ad group, ad or order row is drawn, and a report does not even carry them. An order
 * with no evidence is «بلا دليل», never guessed into a platform. Money only where the server sent it; a null reads «—», never a zero. A
 * change against the window before appears only where the server sent that window.
 */

/** Each platform's spend, where the surface knows it; compared only when it is in the board's currency. */
export interface TrailSpend { currency: string | null; byPlatform: Record<string, number | null> }

const T = (ar: boolean) => (a: string, e: string) => (ar ? a : e)
const money = (v: number | null | undefined, c: string | null) => (v === null || v === undefined || !c ? '—' : wholeMoney(v, c))
const ratioX = (v: number | null) => (v === null || !Number.isFinite(v) ? '—' : `${v.toFixed(v >= 10 ? 1 : 2)}×`)
const div = (a: number | null | undefined, b: number | null | undefined): number | null =>
  a === null || a === undefined || b === null || b === undefined || b <= 0 ? null : a / b

const REASON = {
  measured: { icon: ShieldCheck, color: 'var(--success)' },
  estimated: { icon: Calculator, color: 'var(--info)' },
  unexplained: { icon: CircleHelp, color: 'var(--text-muted)' },
} as const

const SHORT: Record<string, { ar: string; en: string }> = {
  overlap: { ar: 'تداخل منصات', en: 'Platforms overlap' },
  voided: { ar: 'ملغاة أو مسترجعة', en: 'Cancelled or refunded' },
  untraced: { ar: 'بلا أثر تتبع', en: 'No tracking trace' },
  unexplained: { ar: 'تحسبه المنصة لنفسها', en: 'Credited by the platform itself' },
}

/** What platforms count that no order row can measure; named in the tooltip only, never given a number. */
const UNMEASURED = {
  ar: 'فرق لا يفسّره دليل في الطلبات، ويشمل عادةً ما تنسبه المنصة لمشاهدة بلا نقرة أو لنافذة إسناد أطول — المنصات لا ترسلها طلبًا طلبًا',
  en: 'A difference no order evidence explains; it usually includes what a platform credits to a view without a click or to a longer attribution window — platforms do not send these order by order',
}

const OTHER_ICON = { coupon: Ticket, utm: Link2, referral: Globe, rest: Layers } as const

/**
 * STORE-SOURCE-WORDS-001 — a merchant's UTM source or referring site in words a reader knows, never a raw tag («affiliate»,
 * «businesschat», «chatgpt com»). Only words whose meaning is fixed; any other source keeps its own name, a Latin one capitalised.
 */
const SOURCE_WORDS: Record<string, [string, string]> = {
  affiliate: ['التسويق بالعمولة', 'Affiliates'],
  affiliates: ['التسويق بالعمولة', 'Affiliates'],
  referral: ['إحالة من موقع', 'Referral'],
  wishlist: ['قائمة الأمنيات', 'Wishlist'],
  tamara: ['تمارا', 'Tamara'],
  tabby: ['تابي', 'Tabby'],
  businesschat: ['محادثة الأعمال', 'Business chat'],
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
}

export function sourceWord(label: string, ar: boolean): string {
  const key = label.toLowerCase().replace(/^www\./, '').replace(/\.(com|sa|net|org|io)$/, '').replace(/[\s._-]+/g, '')
  const word = SOURCE_WORDS[key]
  if (word) return ar ? word[0] : word[1]

  return /^[a-z]/.test(label) ? label.charAt(0).toUpperCase() + label.slice(1) : label
}

function otherName(o: TrailOther, ar: boolean): string {
  if (o.key === 'coupon') return ar ? 'كوبونات' : 'Coupons'
  if (o.key === 'rest') return ar ? 'مصادر أخرى' : 'Other sources'

  return sourceWord(o.label, ar)
}

/** STORE-ATTRIBUTION-WHY-001 — how one platform counts an order, as a tooltip sentence; on screen it is drawn, never written. */
function windowWords(w: TrailWindow, ar: boolean): string {
  if (w.window === 'platform_setting') return ar ? 'حسب إعداد المنصة' : 'By the platform’s own setting'
  if (w.window === 'conversion_action') return ar ? 'حسب إجراء التحويل في الحساب' : 'By the account’s conversion action'
  return attributionWindow(w.window, ar).text
}

const windowDays = (w: TrailWindow, kind: 'click' | 'view'): number | null => {
  const m = w.window.match(kind === 'click' ? /(\d+)d_click/ : /(\d+)d_view/)
  return m ? Number(m[1]) : null
}

type Mark = { key: string; hint: string; body: ReactNode }

/** A fact as a mark: an icon, a figure or logos, and its full sentence in the tooltip only. */
function MarkChip({ m, tone, testId }: { m: Mark; tone: string; testId: string }) {
  return (
    <li data-testid={testId} title={m.hint} aria-label={m.hint} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold text-text-primary"
      style={{ background: `color-mix(in srgb, ${tone} 10%, transparent)` }}>
      {m.body}
    </li>
  )
}

const Logos = ({ keys }: { keys: string[] }) => (
  <span className="flex items-center -space-x-1 rtl:space-x-reverse" dir="ltr">
    {keys.map((k) => <span key={k} className="grid size-4 place-items-center rounded-full bg-surface ring-1 ring-surface"><ProviderMark provider={k} size={12} bare /></span>)}
  </span>
)

/**
 * STORE-REAL-VS-CLAIMED-001 + STORE-ATTRIBUTION-WHY-001 (Owner 2026-12-22 20:04–20:38, «الطلبات الحقيقية بعد المطابقة وليش الفرق؟ … مطابقة
 * الإسناد … لا تثبت ولا تنفي … لا احتاج اي جانب نصي! … وقلل الابعاد … وحافظ على نفس التنسيق»).
 *
 * What the platforms claim together against every order the store sold, on one scale, the claim split by what can be said of it:
 * proven (the order's own evidence names an ad platform), possible (at most the rest of the store's orders), beyond the store
 * (arithmetic: the store cannot have sold them). Under each, its facts as marks — an icon and a figure or logos, the sentence in the
 * tooltip: the evidence grades; the orders that carry no ad evidence; and only the causes the data says apply (several platforms
 * claiming, a view window, a window longer than the period, cancelled orders a platform still counted). Then how the store and each
 * platform count an order, as marks. No line of text; nothing guessed per platform.
 */
function AttributionMatch({ ar, store, unread, claims, proven, full, partial, others, otherKinds, contested, untraced, days, windows, voided }: {
  ar: boolean; store: number; unread: number; claims: Array<{ key: string; orders: number }>; proven: number; full: number; partial: number; others: number; otherKinds: Array<{ kind: string; orders: number }>; contested: number; untraced: number
  days: number | null; windows: TrailWindow[]; voided: number
}) {
  const t = T(ar)
  const claimed = claims.reduce((a, c) => a + c.orders, 0)
  if (claimed <= 0 || store <= 0) return null
  // STORE-READ-COMPLETE-001 — orders the store says it holds that are not read yet are still the store's: the matching measures
  // against the store's own count, so a part not yet read is never set down to the platforms.
  const whole = store + unread
  const scale = Math.max(whole, claimed)
  const w = (n: number) => `${(Math.max(0, n) / scale) * 100}%`
  const provenShare = Math.min(proven, claimed)
  const possible = Math.max(0, Math.min(claimed, whole) - provenShare)
  const impossible = Math.max(0, claimed - whole)
  const multiple = claimed / whole
  const claimers = claims.filter((c) => c.orders > 0).map((c) => c.key)
  const name = (k: string) => providerLabel(k, ar ? 'ar' : 'en')
  const list = (ks: string[]) => ks.map(name).join(ar ? '، ' : ', ')

  const views = windows.filter((x) => windowDays(x, 'view') !== null).map((x) => canonicalPlatform(x.provider))
  const longest = windows.reduce<number | null>((a, x) => { const d = windowDays(x, 'click'); return d === null ? a : Math.max(a ?? 0, d) }, null)
  const unstated = windows.some((x) => windowDays(x, 'click') === null)
  const reach = longest !== null && days !== null && longest > days ? longest : (days !== null && days < 28 && unstated ? 28 : null)

  const proof: Mark[] = [
    full > 0 && { key: 'full', hint: t('دليل كامل: المنصة والحملة والإعلان من الطلب نفسه', 'Full evidence: platform, campaign and ad from the order itself'), body: <><ShieldCheck size={12} aria-hidden className="text-success" /><Num>{num(full)}</Num></> },
    partial > 0 && { key: 'partial', hint: t('دليل جزئي: المنصة مؤكدة ولم يُعرف الإعلان', 'Partial evidence: the platform is proven, the ad is not known'), body: <><Shield size={12} aria-hidden className="text-info" /><Num>{num(partial)}</Num></> },
  ].filter(Boolean) as Mark[]

  const loc = ar ? 'ar' : 'en'
  const KIND = {
    coupon: { icon: Ticket, ar: 'كوبونات، مثل أكواد المؤثرين والعروض', en: 'Coupons, such as influencer and offer codes' },
    utm: { icon: Link2, ar: 'روابط التاجر، مثل حملات الواتساب والرسائل', en: 'Merchant links, such as WhatsApp and message campaigns' },
    referral: { icon: Globe, ar: 'مواقع محيلة', en: 'Referring sites' },
    rest: { icon: Layers, ar: 'مصادر تسويق أخرى', en: 'Other marketing sources' },
  } as const
  const pool: Mark[] = [
    ...otherKinds.filter((o) => o.orders > 0).map((o) => {
      const K = KIND[o.kind as keyof typeof KIND] ?? KIND.rest
      const I = K.icon

      return { key: `others-${o.kind}`, hint: `${t(K.ar, K.en)} — ${t('تكامل تسويقي، وقد يكون العميل شاف الإعلان قبلها', 'integrated marketing; the shopper may have seen the ad before')}`, body: <><I size={12} aria-hidden className="text-purple" /><Num>{num(o.orders)}</Num></> }
    }),
    untraced > 0 && { key: 'untraced', hint: t('طلبات بلا رابط تتبع: العميل رجع لاحقًا مباشرة أو من بحث، أو رفض ملفات تعريف الارتباط، أو خرج للدفع — كثير منها بدأ من إعلان', 'Orders with no tracking link: the shopper came back later directly or by search, declined cookies or left to pay — many started from an ad'), body: <><Route size={12} aria-hidden className="text-info" /><Num>{num(untraced)}</Num></> },
    unread > 0 && { key: 'unread', hint: t('طلبات يقول المتجر إنها في الأيام المقروءة ولم تصل للمطابقة بعد — تُحسب للمتجر حتى تُقرأ', 'Orders the store says it holds on the days read that have not reached the matching yet — counted for the store until they are read'), body: <><DatabaseZap size={12} aria-hidden className="text-text-muted" /><Num>{num(unread)}</Num></> },
    contested > 0 && { key: 'contested', hint: t('طلبات يحمل دليلها منصتين: العميل وصل من أكثر من إعلان', 'Orders whose evidence names two platforms: the shopper came through more than one ad'), body: <><ArrowLeftRight size={12} aria-hidden className="text-warning" /><Num>{num(contested)}</Num></> },
  ].filter(Boolean) as Mark[]

  const beyond: Mark[] = impossible <= 0 ? [] : [
    claimers.length >= 2 && { key: 'overlap', hint: t(`${list(claimers)}: العميل يشوف إعلانات أكثر من منصة قبل الشراء، وكل منصة شاركت في رحلته تحسب الطلب لها`, `${list(claimers)}: the shopper sees ads on several platforms before buying, and each platform that took part in the journey credits the order`),
      body: <><Layers size={12} aria-hidden className="text-warning" /><Logos keys={claimers} /></> },
    views.length > 0 && { key: 'views', hint: t(`${list(views)}: الإعلان يتكرر على العميل مرات، فتحسب المنصة طلب من شافه ولو لم يضغط عليه`, `${list(views)}: the ad repeats to the shopper, so the platform credits an order from one who saw it even without a click`),
      body: <><Eye size={12} aria-hidden className="text-warning" /><Logos keys={views} /></> },
    reach !== null && days !== null && { key: 'window', hint: t(`رحلة الشراء تمتد حتى ${daysWord(reach, loc)} بعد الإعلان، والفترة ${daysWord(days, loc)}: جزء من الأثر يظهر قبل الفترة أو بعدها`, `The purchase journey runs up to ${daysWord(reach, loc)} after the ad, over a ${daysWord(days, loc)} period: part of the effect lands before or after it`),
      body: (
        <>
          <Hourglass size={12} aria-hidden className="text-warning" />
          <span className="flex w-10 flex-col gap-0.5" dir="ltr" aria-hidden>
            <span className="h-1 rounded-full bg-warning" style={{ width: '100%' }} />
            <span className="h-1 rounded-full bg-text-muted" style={{ width: `${Math.min(100, (days / reach) * 100)}%` }} />
          </span>
          <Num>{`${reach}/${days}`}</Num>
        </>
      ) },
    voided > 0 && { key: 'voided', hint: t('طلبات ألغيت أو أُرجعت في المتجر بعد أن حسبتها المنصة لحظة الدفع', 'Orders cancelled or refunded in the store after a platform counted them at checkout'), body: <><XCircle size={12} aria-hidden className="text-text-muted" /><Num>{num(Math.round(voided))}</Num></> },
  ].filter(Boolean) as Mark[]

  const parts = [
    { key: 'proven', icon: ShieldCheck, color: 'var(--success)', value: provenShare, label: t('أثبته الطلب', 'Proven by the order'), marks: proof,
      hint: t('طلبات يحمل دليلها نفسه رابط الإعلان أو معرّف النقرة، كل طلب مرة واحدة', 'Orders whose own evidence carries the ad link or the click id, each once') },
    { key: 'indirect', icon: Route, color: 'var(--info)', value: possible, label: t('أثر غير مباشر', 'Indirect influence'), marks: pool,
      hint: t('طلبات بلا رابط إعلان: العميل شاف الإعلان وكمّل من طريق ثاني — كوبون مؤثر، رسالة واتساب، رابط التاجر، أو رجع لاحقًا مباشرة. تكامل تسويقي، والإعلان جزء من رحلته', 'Orders with no ad link: the shopper saw the ad and finished another way — an influencer coupon, a WhatsApp message, a merchant link or a later direct return. Integrated marketing, with the ad part of the journey') },
    { key: 'shared', icon: Layers, color: 'var(--warning)', value: impossible, label: t('رحلة مشتركة', 'Shared journey'), marks: beyond,
      hint: t(`العميل يتكرر عليه الإعلان مرات وعلى أكثر من منصة خلال أيام قبل الشراء، فتحسب كل منصة شاركت في رحلته الطلب لها، والمتجر باع ${num(whole)} طلب ويحسب كل طلب مرة واحدة`, `The ad repeats to the shopper, on several platforms, over days before the purchase, so each platform that took part credits the order; the store sold ${num(whole)} orders and counts each once`) },
  ]

  return (
    <div data-testid="store-trail-reality" className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface-secondary/20 p-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-extrabold text-text-primary"><Scale size={13} aria-hidden className="text-brand-600" />{t('مطابقة الإسناد', 'Attribution matching')}</span>
        <span className="flex flex-wrap items-center gap-1.5">
          {days !== null && (
            <span data-testid="store-trail-reality-period" title={t('نوافذ إسناد المنصات تمتد حتى 28 يومًا، فتُقرأ المطابقة على 7–14 يومًا فأكثر', 'Platform attribution windows reach 28 days, so the match is read over 7–14 days or more')}
              className={`tnum inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${days < 7 ? 'bg-warning/10 text-warning' : 'bg-surface-secondary text-text-secondary'}`}>
              <CalendarDays size={11} aria-hidden /><Num>{daysWord(days, loc)}</Num>
              {days < 7 && <span data-testid="store-trail-reality-short" className="sr-only">{t('القراءة الموثوقة 7–14 يومًا فأكثر', 'Read over 7–14 days or more')}</span>}
            </span>
          )}
          <span data-testid="store-trail-reality-multiple" title={t('ما تحسبه المنصات مجتمعة ÷ طلبات المتجر: كم منصة شاركت في الطلب الواحد', 'What the platforms count together ÷ store orders: how many platforms shared each order')}
            className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-extrabold text-text-secondary"><Num>{`${multiple.toFixed(1)}×`}</Num></span>
        </span>
      </div>

      <div className="grid min-w-0 grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 text-[11px]">
        <span className="font-bold text-text-secondary">{t('طلبات المتجر', 'Store orders')}</span>
        <span data-testid="store-trail-reality-store" className="flex h-3.5 min-w-0 overflow-hidden rounded-full bg-surface-secondary" dir="ltr" title={t('كل طلب مرة واحدة', 'Each order once')}>
          <span className="h-full" style={{ width: w(proven), background: 'var(--success)' }} />
          <span className="h-full" style={{ width: w(others), background: 'var(--purple)' }} />
          <span className="h-full" style={{ width: w(Math.max(0, store - proven - others)), background: 'var(--text-muted)', opacity: 0.55 }} />
          {unread > 0 && <span data-testid="store-trail-reality-unread" title={t(`${num(unread)} طلب يقول المتجر إنها له ولم تُقرأ بعد`, `${num(unread)} orders the store says it holds, not read yet`)} className="h-full"
            style={{ width: w(unread), backgroundImage: 'repeating-linear-gradient(135deg, color-mix(in srgb, var(--text-muted) 55%, transparent) 0 3px, transparent 3px 6px)' }} />}
        </span>
        <b className="tnum text-text-primary"><Num>{num(whole)}</Num></b>

        <span className="font-bold text-text-secondary">{t('تحسبه المنصات', 'Platforms count')}</span>
        <span data-testid="store-trail-reality-claims" className="flex h-3.5 min-w-0 overflow-hidden rounded-full bg-surface-secondary" dir="ltr">
          <span title={parts[0].hint} className="h-full" style={{ width: w(provenShare), background: 'var(--success)' }} />
          <span title={parts[1].hint} className="h-full" style={{ width: w(possible), background: 'var(--info)' }} />
          {impossible > 0 && <span title={parts[2].hint} className="h-full border-s-2 border-warning" style={{ width: w(impossible), backgroundImage: 'repeating-linear-gradient(135deg, color-mix(in srgb, var(--warning) 60%, transparent) 0 3px, transparent 3px 6px)' }} />}
        </span>
        <b className="tnum text-warning"><Num>{num(claimed)}</Num></b>
      </div>

      <ul data-testid="store-trail-match" className="grid min-w-0 grid-cols-1 gap-2 @xl:grid-cols-3">
        {parts.map((p) => {
          const I = p.icon

          return (
            <li key={p.key} data-testid={`store-trail-reality-${p.key}`} title={p.hint} className="flex min-w-0 flex-col gap-1.5 rounded-lg border-s-4 bg-surface px-3 py-2" style={{ borderInlineStartColor: p.color }}>
              <span className="flex min-w-0 items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-text-secondary"><I size={12} aria-hidden style={{ color: p.color }} /><span className="truncate">{p.label}</span></span>
                <span className="tnum text-[11px] text-text-muted"><Num>{percent(p.value / claimed, 0)}</Num></span>
              </span>
              <b className="tnum text-lg font-extrabold leading-tight" style={{ color: p.color }}><Num>{num(p.value)}</Num></b>
              {p.marks.length > 0 && (
                <ul className="flex min-w-0 flex-wrap gap-1">
                  {p.marks.map((m) => <MarkChip key={m.key} m={m} tone={p.color} testId={`store-trail-match-${p.key}-${m.key}`} />)}
                </ul>
              )}
            </li>
          )
        })}
      </ul>

      <ul data-testid="store-trail-windows" title={t('كيف يُحسب الطلب', 'How an order is counted')} className="flex min-w-0 flex-wrap items-center gap-1.5">
        <MarkChip testId="store-trail-window-store" tone="var(--success)" m={{ key: 'store', hint: t('المتجر: الطلب مرة واحدة يوم الشراء، والملغي لا يُحسب', 'The store: each order once, on the day of purchase, cancelled orders out'),
          body: <><Store size={12} aria-hidden className="text-success" /><Num>×1</Num></> }} />
        {windows.map((x) => {
          const k = canonicalPlatform(x.provider)
          const click = windowDays(x, 'click')
          const view = windowDays(x, 'view')

          return (
            <MarkChip key={k} testId={`store-trail-window-${k}`} tone="var(--text-muted)" m={{ key: k, hint: `${name(k)}: ${windowWords(x, ar)}`,
              body: (
                <>
                  <ProviderMark provider={k} size={12} bare />
                  {click !== null ? <span className="inline-flex items-center gap-0.5"><MousePointerClick size={11} aria-hidden className="text-text-muted" /><Num>{String(click)}</Num></span> : <Settings2 size={11} aria-hidden className="text-text-muted" />}
                  {view !== null && <span className="inline-flex items-center gap-0.5"><Eye size={11} aria-hidden className="text-text-muted" /><Num>{String(view)}</Num></span>}
                </>
              ) }} />
          )
        })}
      </ul>
    </div>
  )
}

/** The window's length in days, both ends counted; null when it cannot be read. */
function daysIn(p: { from: string; to: string } | undefined): number | null {
  if (!p) return null
  const ms = Date.parse(`${p.to}T00:00:00Z`) - Date.parse(`${p.from}T00:00:00Z`)
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) + 1 : null
}

/** A relative change against the window before, as a green or red pill; absent where there is no earlier figure to compare with. */
function Change({ now, before, testId }: { now: number; before: number | null | undefined; testId?: string }) {
  if (before === null || before === undefined || before <= 0) return null
  const c = (now - before) / before
  if (!Number.isFinite(c)) return null
  const up = c >= 0

  return (
    <span data-testid={testId} className={`tnum inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${up ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
      {up ? <ArrowUp size={10} aria-hidden /> : <ArrowDown size={10} aria-hidden />}
      <Num>{percent(Math.abs(c), 0)}</Num>
    </span>
  )
}

function Tile({ testId, label, value, sub, change, tone }: { testId: string; label: string; value: ReactNode; sub?: ReactNode; change?: ReactNode; tone?: string }) {
  return (
    <li data-testid={testId} className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-surface-secondary/30 px-3 py-2">
      <span className="flex min-w-0 items-center justify-between gap-1.5 text-[11px] font-bold text-text-secondary"><span className="truncate">{label}</span>{change}</span>
      <span className="tnum truncate text-lg font-extrabold leading-tight" style={tone ? { color: tone } : undefined}>{value}</span>
      {sub !== undefined && <span className="tnum truncate text-[11px] text-text-muted">{sub}</span>}
    </li>
  )
}

interface Source { key: string; name: string; orders: number; revenue: number | null; color: string; icon: ReactNode; before?: number | null }

function SourceList({ list, total, currency, active, onActive }: { list: Source[]; total: number; currency: string | null; active: string | null; onActive: (k: string | null) => void }) {
  const top = Math.max(1, ...list.map((s) => s.orders))

  return (
    <ul data-testid="store-trail-sources" className="min-w-0 gap-x-6 @5xl:columns-2">
      {list.map((s) => (
        <li key={s.key} data-testid={`store-trail-source-${s.key}`} className="break-inside-avoid">
          <button type="button" onMouseEnter={() => onActive(s.key)} onMouseLeave={() => onActive(null)} onFocus={() => onActive(s.key)} onBlur={() => onActive(null)}
            className={`grid w-full min-w-0 grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-1.5 py-1 text-start transition-opacity ${active && active !== s.key ? 'opacity-40' : ''}`}>
            {s.icon}
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex min-w-0 items-center justify-between gap-2 text-xs">
                <b className="truncate" dir="auto" title={s.name}>{s.name}</b>
                <span className="tnum shrink-0 text-[11px] text-text-muted"><Num>{money(s.revenue, currency)}</Num></span>
              </span>
              <span className="block h-1.5 overflow-hidden rounded-full bg-surface-secondary" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${Math.max(2, (s.orders / top) * 100)}%`, background: s.color }} /></span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <Change now={s.orders} before={s.before} testId={`store-trail-source-${s.key}-change`} />
              <span className="flex flex-col items-end leading-none">
                <b className="tnum text-sm" style={{ color: s.key === 'unknown' ? undefined : s.color }}><Num>{num(s.orders)}</Num></b>
                <span className="tnum text-[10px] text-text-muted"><Num>{percent(total > 0 ? s.orders / total : null, 0)}</Num></span>
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

interface CardFacts { key: string; orders: number; revenue: number | null; confirmed: number; partial: number; diff: TrailDifference | undefined; site: number | null; spend: number | null; claimedRevenue: number | null }

function PlatformCard({ f, total, currency, ar }: { f: CardFacts; total: number; currency: string | null; ar: boolean }) {
  const t = T(ar)
  const color = platformColor(f.key)
  const claimed = f.diff?.claimed ?? null
  const peak = Math.max(1, f.orders, claimed ?? 0)
  const reasons = f.diff && f.diff.gap > 0
    ? [...f.diff.reasons.map((r) => ({ key: r.key as string, kind: r.kind as keyof typeof REASON, value: r.orders, text: ar ? r.ar : r.en })),
      ...(f.diff.unexplained > 0 ? [{ key: 'unexplained', kind: 'unexplained' as const, value: f.diff.unexplained, text: ar ? UNMEASURED.ar : UNMEASURED.en }] : [])]
    : []
  const cpo = div(f.spend, f.orders)
  const roas = div(f.revenue, f.spend)
  const facts = [
    { k: 'revenue', label: t('المبيعات الحقيقية', 'Real sales'), value: money(f.revenue, currency), hint: undefined as string | undefined, show: f.revenue !== null },
    { k: 'spend', label: t('الإنفاق', 'Spend'), value: money(f.spend, currency), hint: undefined, show: f.spend !== null },
    { k: 'cpo', label: t('تكلفة الطلب', 'Cost per order'), value: money(cpo, currency), hint: claimed ? `${t('حسب المنصة', 'Platform says')} ${money(div(f.spend, claimed), currency)}` : undefined, show: cpo !== null },
    { k: 'roas', label: t('العائد الحقيقي', 'Real return'), value: ratioX(roas), hint: f.claimedRevenue !== null ? `${t('حسب المنصة', 'Platform says')} ${ratioX(div(f.claimedRevenue, f.spend))}` : undefined, show: roas !== null },
  ].filter((x) => x.show)
  const sure = f.confirmed + f.partial

  return (
    <li data-testid={`store-trail-platform-${f.key}`} className="flex min-w-0 flex-[1_1_15rem] flex-col gap-2 rounded-xl border border-border bg-surface-secondary/30 p-3">
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-extrabold"><ProviderMark provider={f.key} size={16} bare /><span className="truncate">{providerLabel(f.key, ar ? 'ar' : 'en')}</span></span>
        <span className="tnum rounded-full bg-surface px-1.5 py-0.5 text-[10px] font-bold text-text-secondary"><Num>{percent(total > 0 ? f.orders / total : null, 0)}</Num></span>
      </span>

      <span className="flex min-w-0 items-end justify-between gap-2">
        {f.orders > 0
          ? <b className="tnum text-xl font-extrabold leading-none" style={{ color }}><Num>{num(f.orders)}</Num></b>
          : <span data-testid={`store-trail-platform-${f.key}-untraced`} className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-text-muted">{t('بلا أثر في المتجر', 'No trace in the store')}</span>}
        <span className="flex flex-col items-end gap-0.5 text-[10px] font-bold text-text-secondary">
          {claimed !== null && <span>{t('المنصة تقول', 'Platform says')} <b className="tnum text-text-primary"><Num>{num(claimed)}</Num></b>{claimed > 0 && f.orders > 0 && <span className="tnum"> · <Num>{`${(claimed / f.orders).toFixed(1)}×`}</Num></span>}</span>}
          {f.site !== null && <span data-testid={`store-trail-platform-${f.key}-site`}>{t('الموقع', 'Site')} <b className="tnum text-text-primary"><Num>{num(f.site)}</Num></b></span>}
        </span>
      </span>

      {claimed !== null && (
        <span data-testid={`store-trail-diff-${f.key}`} className="flex flex-col gap-1" title={t('المتجر مقابل ما تقوله المنصة، والفرق مقسوم بأسبابه', 'The store against the platform’s claim, the gap split by its reasons')}>
          <span className="flex h-2 overflow-hidden rounded-full bg-surface" dir="ltr">
            <span className="block h-full" style={{ width: `${(Math.min(f.orders, claimed) / peak) * 100}%`, background: color }} />
            {reasons.map((r) => (
              <span key={r.key} data-testid={`store-trail-reason-${f.key}-${r.key}`} title={`${t((SHORT[r.key] ?? SHORT.unexplained).ar, (SHORT[r.key] ?? SHORT.unexplained).en)} ${num(Math.round(r.value))} · ${r.text}`}
                className="block h-full" style={{ width: `${(r.value / peak) * 100}%`, background: REASON[r.kind].color, opacity: r.kind === 'unexplained' ? 0.45 : 0.85 }} />
            ))}
          </span>
          {reasons.length === 0 && (
            <span className={`text-[10px] font-bold ${f.diff && f.diff.gap < 0 ? 'text-info' : 'text-success'}`}>
              {f.diff && f.diff.gap < 0 ? t('المتجر يؤكد أكثر مما أبلغت', 'The store confirms more than it reported') : t('متطابق', 'In agreement')}
            </span>
          )}
        </span>
      )}

      {facts.length > 0 && (
        <span className="grid grid-cols-2 gap-1.5">
          {facts.map((x, n) => (
            <span key={x.k} data-testid={`store-trail-platform-${f.key}-${x.k}`} title={x.hint} className={`flex min-w-0 flex-col rounded-lg bg-surface px-2 py-1 ${n === facts.length - 1 && facts.length % 2 === 1 ? 'col-span-2' : ''}`}>
              <span className="truncate text-[10px] text-text-muted">{x.label}</span>
              <b className="tnum truncate text-xs"><Num>{x.value}</Num></b>
              {x.hint && <span className="tnum truncate text-[10px] text-text-muted"><Num>{x.hint}</Num></span>}
            </span>
          ))}
        </span>
      )}

      {sure > 0 && (
        <span className="flex items-center gap-1.5" title={t('دليل كامل حتى الإعلان مقابل دليل يسمّي المنصة فقط', 'Evidence down to the ad against evidence naming the platform only')}>
          <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-surface" dir="ltr">
            <span className="block h-full bg-success" style={{ width: `${(f.confirmed / sure) * 100}%` }} />
            <span className="block h-full bg-info" style={{ width: `${(f.partial / sure) * 100}%` }} />
          </span>
          <span className="tnum text-[10px] font-bold text-success"><Num>{percent(f.confirmed / sure, 0)}</Num></span>
        </span>
      )}
    </li>
  )
}

export default function StoreTrailBoard({ data, ar, compare = null, spend = null }: { data: StoreTrailPayload | undefined; ar: boolean; compare?: ThreeSourcesPayload | null; spend?: TrailSpend | null }) {
  const [active, setActive] = useState<string | null>(null)
  if (!data || data.state !== 'ready' || !data.tiers) return null

  const t = T(ar)
  const cur = data.currency
  const prev = data.previous ?? null
  const others = data.others ?? []
  const othersTotal = others.reduce((a, o) => a + o.orders, 0)
  const known = data.tiers.confirmed.orders + data.tiers.partial.orders
  const knownRevenue = data.tiers.confirmed.revenue === null && data.tiers.partial.revenue === null ? null : (data.tiers.confirmed.revenue ?? 0) + (data.tiers.partial.revenue ?? 0)
  const contested = data.tiers.contested.orders
  const unknown = Math.max(0, data.tiers.unknown.orders - othersTotal)
  const othersRevenue = others.reduce((a, o) => a + (o.revenue ?? 0), 0)
  const unknownRevenue = data.tiers.unknown.revenue === null ? null : Math.max(0, data.tiers.unknown.revenue - othersRevenue)
  const tierList = [data.tiers.confirmed, data.tiers.partial, data.tiers.contested, data.tiers.unknown]
  const totalRevenue = tierList.every((x) => x.revenue === null) ? null : tierList.reduce((a, x) => a + (x.revenue ?? 0), 0)
  const claimedTotal = data.differences.reduce((a, d) => a + d.claimed, 0)
  const sameCurrency = !!spend && !!cur && (spend.currency === null || spend.currency === cur)
  const spendOf = (k: string): number | null => (sameCurrency && spend ? spend.byPlatform[k] ?? null : null)
  const prevOf = (k: string) => prev?.platforms.find((p) => canonicalPlatform(p.platform) === k)?.orders ?? null
  const diffOf = (k: string) => data.differences.find((d) => canonicalPlatform(d.platform) === k)
  const rowOf = (k: string) => compare?.rows.find((r) => canonicalPlatform(r.platform) === k)

  // Every platform the store confirms OR that claims orders: a claim with no trace in the store is still a card («بلا أثر»), never hidden.
  const keys = [...new Set([...data.platforms.map((p) => canonicalPlatform(p.platform)), ...data.differences.filter((d) => d.claimed > 0).map((d) => canonicalPlatform(d.platform))])]
  const cards: CardFacts[] = keys.map((k) => {
    const p = data.platforms.find((x) => canonicalPlatform(x.platform) === k)
    const r = rowOf(k)

    return {
      key: k, orders: p?.orders ?? 0, revenue: p?.revenue ?? null, confirmed: p?.confirmed ?? 0, partial: p?.partial ?? 0, diff: diffOf(k),
      site: r?.ga4_measured?.orders ?? null, spend: spendOf(k), claimedRevenue: r?.platform_reported?.revenue ?? null,
    }
  }).sort((a, b) => b.orders - a.orders || (b.diff?.claimed ?? 0) - (a.diff?.claimed ?? 0))

  const adSpend = keys.reduce<number | null>((a, k) => { const s = spendOf(k); return s === null ? a : (a ?? 0) + s }, null)

  const sources: Source[] = [
    ...data.platforms.filter((p) => p.orders > 0).map((p) => {
      const k = canonicalPlatform(p.platform)
      return { key: k, name: providerLabel(k, ar ? 'ar' : 'en'), orders: p.orders, revenue: p.revenue, color: platformColor(k), icon: <ProviderMark provider={k} size={20} bare />, before: prevOf(k) }
    }),
    ...others.map((o) => {
      const I = OTHER_ICON[o.kind as keyof typeof OTHER_ICON] ?? Link2
      return { key: `other-${o.key}`, name: otherName(o, ar), orders: o.orders, revenue: o.revenue, color: 'var(--purple)', icon: <span className="grid h-5 w-5 place-items-center rounded-md bg-surface-secondary text-text-secondary"><I size={12} aria-hidden /></span> }
    }),
    ...(contested > 0 ? [{ key: 'contested', name: t('متعارضة بين منصتين', 'Contested by two platforms'), orders: contested, revenue: data.tiers.contested.revenue, color: 'var(--warning)', icon: <span className="grid h-5 w-5 place-items-center rounded-md bg-surface-secondary text-warning"><ShieldAlert size={12} aria-hidden /></span> }] : []),
    ...(unknown > 0 ? [{ key: 'unknown', name: t('بلا دليل', 'No evidence'), orders: unknown, revenue: unknownRevenue, color: 'var(--text-muted)', icon: <span className="grid h-5 w-5 place-items-center rounded-md bg-surface-secondary text-text-muted"><CircleHelp size={12} aria-hidden /></span>, before: prev?.unknown ?? null }] : []),
  ].sort((a, b) => (a.key === 'unknown' ? 1 : b.key === 'unknown' ? -1 : b.orders - a.orders))


  const strip = [
    { key: 'confirmed', label: t('دليل كامل', 'Full evidence'), hint: t('المنصة والحملة والإعلان مؤكدة من الطلب نفسه', 'Platform, campaign and ad proven by the order itself'), value: data.tiers.confirmed.orders, color: 'var(--success)' },
    { key: 'partial', label: t('دليل جزئي', 'Partial evidence'), hint: t('المنصة مؤكدة ولم يُعرف الإعلان', 'The platform is proven, the ad is not known'), value: data.tiers.partial.orders, color: 'var(--info)' },
    { key: 'contested', label: t('متعارضة', 'Contested'), hint: t('دليلان لمنصتين مختلفتين، لا تُنسب لأيّ منهما', 'Evidence for two platforms; given to neither'), value: contested, color: 'var(--warning)' },
    { key: 'other', label: t('مصدر آخر', 'Other source'), hint: t('كوبون أو رابط UTM من التاجر أو موقع محيل', 'A coupon, a merchant UTM or a referring site'), value: othersTotal, color: 'var(--purple)' },
    { key: 'none', label: t('بلا دليل', 'No evidence'), hint: t('لا دليل في الطلب، ولا يُخمَّن له مصدر', 'No evidence on the order; no source is guessed'), value: unknown, color: 'var(--text-muted)' },
  ].filter((s) => s.value > 0)

  const voided = data.differences.reduce((a, d) => a + d.reasons.filter((r) => r.key === 'voided').reduce((x, r) => x + r.orders, 0), 0)
  // STORE-READ-COMPLETE-001 — what the store says it holds on the days read and the matching has not received yet.
  const unread = data.read ? Math.max(0, data.read.reported - data.read.stored) : 0
  const readRate = data.read && data.read.reported > 0 ? Math.min(1, data.read.stored / data.read.reported) : null

  const realCpo = div(adSpend, known)
  const claimedCpo = div(adSpend, claimedTotal)

  return (
    <section data-testid="store-trail" className="@container flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary"><Route size={15} aria-hidden />{t('مصادر الطلبات الحقيقية', 'Real order sources')}</h3>
        <span className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-text-secondary">
          {data.read && readRate !== null && (
            <span data-testid="store-trail-read" title={t(`المتجر يقول ${num(data.read.reported)} طلب في ${daysWord(data.read.days, 'ar')} مقروءة، ووصل منها للمطابقة ${num(data.read.stored)}`, `The store says ${num(data.read.reported)} orders over ${daysWord(data.read.days, 'en')} read; ${num(data.read.stored)} of them reached the matching`)}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${readRate >= 0.98 ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning'}`}>
              <DatabaseZap size={12} aria-hidden /><Num>{percent(readRate, 0)}</Num>
            </span>
          )}
          {data.sources_read && (
            <span data-testid="store-trail-sources-read" title={t('طلبات قُرئ مصدرها من تفاصيلها في المتجر', 'Orders whose source was read from their details in the store')} className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5">
              <FileSearch size={12} aria-hidden /><Num>{percent(data.sources_read.rate, 0)}</Num>
            </span>
          )}
          {/* Drawn only once the store's tracking code has tied at least one order to a visit: a store without it reads nothing, never «0%». */}
          {data.coverage.tracked > 0 && (
            <span data-testid="store-trail-coverage" title={t('طلبات ربطها كود التتبع بزيارة قبلها', 'Orders the tracking code tied to an earlier visit')} className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5">
              <Radar size={12} aria-hidden /><Num>{percent(data.coverage.rate, 0)}</Num>
            </span>
          )}
        </span>
      </div>

      <ul data-testid="store-trail-tiers" className="grid min-w-0 grid-cols-2 gap-2 @xl:grid-cols-3 @5xl:grid-cols-6">
        <Tile testId="store-trail-tier-total" label={t('طلبات المتجر', 'Store orders')} value={<Num>{num(data.orders)}</Num>} sub={<Num>{money(totalRevenue, cur)}</Num>} change={<Change now={data.orders} before={prev?.orders} testId="store-trail-total-change" />} />
        <Tile testId="store-trail-tier-known" label={t('من الإعلانات', 'From ads')} value={<Num>{num(known)}</Num>} sub={<Num>{`${percent(data.orders > 0 ? known / data.orders : null, 0)} · ${money(knownRevenue, cur)}`}</Num>}
          change={<Change now={known} before={prev ? prev.platforms.reduce((a, p) => a + p.orders, 0) : null} />} tone="var(--success)" />
        <Tile testId="store-trail-tier-others" label={t('مصادر أخرى', 'Other sources')} value={<Num>{num(othersTotal)}</Num>} sub={<Num>{percent(data.orders > 0 ? othersTotal / data.orders : null, 0)}</Num>} change={<Change now={othersTotal} before={prev?.others} />} tone="var(--purple)" />
        <Tile testId="store-trail-tier-unknown" label={t('بلا دليل', 'No evidence')} value={<Num>{num(unknown)}</Num>} sub={<Num>{percent(data.orders > 0 ? unknown / data.orders : null, 0)}</Num>} change={<Change now={unknown} before={prev?.unknown} />} />
        <Tile testId="store-trail-tier-claimed" label={t('تقوله المنصات', 'Platforms claim')} value={<Num>{claimedTotal > 0 ? num(claimedTotal) : '—'}</Num>} sub={claimedTotal > 0 && known > 0 ? <Num>{`${(claimedTotal / known).toFixed(1)}× ${t('ما تثبته الطلبات', 'what the orders prove')}`}</Num> : undefined} tone="var(--warning)" />
        <Tile testId="store-trail-tier-cpo" label={t('تكلفة الطلب الحقيقية', 'Real cost per order')} value={<Num>{money(realCpo, cur)}</Num>} sub={claimedCpo !== null ? <Num>{`${t('حسب المنصات', 'Platforms say')} ${money(claimedCpo, cur)}`}</Num> : undefined} />
      </ul>

      <AttributionMatch ar={ar} store={data.orders} unread={unread} proven={known} full={data.tiers.confirmed.orders} partial={data.tiers.partial.orders} others={othersTotal} otherKinds={Object.values(others.reduce<Record<string, { kind: string; orders: number }>>((a, o) => { const k = o.kind; a[k] = { kind: k, orders: (a[k]?.orders ?? 0) + o.orders }; return a }, {}))} contested={contested} untraced={unknown}
        days={daysIn(data.period)} windows={data.windows ?? []} voided={voided}
        claims={data.differences.filter((d) => d.claimed > 0).map((d) => ({ key: canonicalPlatform(d.platform), orders: d.claimed }))} />

      <div className="grid min-w-0 items-center gap-3 @3xl:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex justify-center">
          <Donut testId="store-trail-donut" active={active} onActive={setActive} size="h-32 w-32" total={num(data.orders)} totalLabel={t('طلب', 'orders')}
            parts={sources.map((s) => ({ key: s.key, label: s.name, value: s.orders, color: s.color }))} />
        </div>
        <SourceList list={sources} total={data.orders} currency={cur} active={active} onActive={setActive} />
      </div>

      {cards.length > 0 && (
        <ul data-testid="store-trail-diffs" className="flex min-w-0 flex-wrap gap-2">
          {cards.map((f) => <PlatformCard key={f.key} f={f} total={data.orders} currency={cur} ar={ar} />)}
        </ul>
      )}

      {strip.length > 0 && (
        <div data-testid="store-trail-confidence" className="flex min-w-0 flex-col gap-1.5">
          <span className="flex h-2 overflow-hidden rounded-full bg-surface-secondary" dir="ltr">
            {strip.map((s) => <span key={s.key} title={s.hint} className="block h-full" style={{ width: `${(s.value / Math.max(1, data.orders)) * 100}%`, background: s.color }} />)}
          </span>
          <ul className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-secondary">
            {strip.map((s) => (
              <li key={s.key} data-testid={`store-trail-confidence-${s.key}`} title={s.hint} className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full" style={{ background: s.color }} aria-hidden />{s.label}
                <b className="tnum text-text-primary"><Num>{num(s.value)}</Num></b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
