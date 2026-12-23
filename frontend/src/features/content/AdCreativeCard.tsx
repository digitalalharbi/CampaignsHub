import { Check, Download, ExternalLink, Megaphone, MousePointerClick, Type, X } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { objectiveLabel, providerLabel } from '@/features/campaigns/labels'
import type { Locale } from '@/stores/ui'
import type { CreativeDetail } from './api'
import { CTA_AR } from './CreativeDetailTabs'
import { Num } from '@/components/ui/Num'

/**
 * CONTENT-AD-CARD-001 (Owner 2026-12-01, «مثل عرض سناب شات: الهيد لاين وCTA والمحتوى وتحميله وتحليل النص … ابعد عن
 * الجانب النصي»). The ad as the platform shows it to its buyer, in one compact card beside the media: where it ran (the
 * platform and the campaign), its headline, its call to action drawn as the button the viewer pressed, its text, where it
 * leads, a download of the asset — and a reading of the copy as five ticks rather than paragraphs.
 *
 * Only what the platform sent is drawn: a headline the platform did not return is left out, never «—».
 * The copy checks read the words the ad carries and nothing else; they say what the text has, not whether it sold.
 */

const CTA_WORDS = ['اطلب', 'احجز', 'اشتر', 'تسوق', 'تسوّق', 'سجل', 'سجّل', 'اكتشف', 'حمّل', 'حمل', 'تواصل', 'زور', 'جرب', 'جرّب', 'shop', 'buy', 'order', 'book', 'sign up', 'learn more', 'download', 'get']
const URGENCY_WORDS = ['الآن', 'الان', 'اليوم', 'محدود', 'آخر فرصة', 'لا تفوت', 'سارع', 'باقي', 'ينتهي', 'now', 'today', 'limited', 'last']
const OFFER_WORDS = ['خصم', 'عرض', 'مجان', 'هدية', 'وفر', 'وفّر', 'ريال', 'ر.س', '%', 'off', 'free', 'sale', 'deal']

function has(text: string, words: string[]): boolean {
  const t = text.toLowerCase()
  return words.some((w) => t.includes(w.toLowerCase()))
}

export interface CopyCheck { key: string; ok: boolean; ar: string; en: string }

/** The copy's reading — pure, so the card and its test read the same five answers. */
export function readCopy(copy: { headline: string | null; body: string | null; cta: string | null }): CopyCheck[] {
  const headline = (copy.headline ?? '').trim()
  const all = [copy.headline, copy.body, copy.cta].filter(Boolean).join(' ')
  if (all.trim() === '') return []
  const checks: CopyCheck[] = []
  if (headline !== '') {
    const n = [...headline].length
    checks.push({ key: 'length', ok: n <= 40, ar: n <= 40 ? `عنوان قصير (${n} حرف)` : `عنوان طويل (${n} حرف)`, en: n <= 40 ? `Short headline (${n} chars)` : `Long headline (${n} chars)` })
  }
  checks.push({ key: 'action', ok: has(all, CTA_WORDS) || (copy.cta ?? '').trim() !== '', ar: 'دعوة لإجراء', en: 'Call to action' })
  checks.push({ key: 'offer', ok: has(all, OFFER_WORDS) || /\d/.test(all), ar: 'رقم أو عرض', en: 'Number or offer' })
  checks.push({ key: 'urgency', ok: has(all, URGENCY_WORDS), ar: 'إحساس بالاستعجال', en: 'Urgency' })
  return checks
}

/** A platform's CTA token («BUY_TICKETS») read as the button's words, never shown raw. */
export function ctaLabel(cta: string, ar: boolean): string {
  const key = cta.trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (ar && CTA_AR[key]) return CTA_AR[key]
  if (!/^[A-Z_]+$/.test(cta.trim())) return cta
  return key.toLowerCase().split('_').filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ')
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url }
}

export function AdCreativeCard({ data, locale, download, embedded = false }: { data: CreativeDetail; locale: Locale; download: string | null; embedded?: boolean }) {
  const ar = locale === 'ar'
  const c = data.creative
  const copy = c.copy ?? { headline: null, body: null, description: null, cta: null }
  const checks = readCopy(copy)
  const destination = c.destination_url

  return (
    <section data-testid="creative-ad-card" className={embedded ? "min-w-0 space-y-2" : "min-w-0 space-y-3 rounded-2xl border border-border bg-surface p-4"}>
      {/* Where it ran: the platform's mark, the campaign, the objective — one line of chips. */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 font-semibold text-text-primary">
          <ProviderMark provider={c.provider} size={14} bare /> {providerLabel(c.provider, locale)}
        </span>
        {c.campaign_name && (
          <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-text-secondary" title={c.campaign_name}>
            <Megaphone size={12} className="shrink-0" aria-hidden /><span dir="auto" className="truncate">{c.campaign_name}</span>
          </span>
        )}
        {c.objective && <span className="rounded-full bg-brand-500/10 px-2.5 py-1 font-semibold text-brand-600">{objectiveLabel(c.objective, locale)}</span>}
      </div>

      {copy.headline && (
        <div>
          <p className="text-[11px] font-semibold text-text-muted">{ar ? 'العنوان' : 'Headline'}</p>
          <p dir="auto" className="text-base font-extrabold leading-snug text-text-primary" data-testid="creative-ad-headline">{copy.headline}</p>
        </div>
      )}
      {copy.body && copy.body !== copy.headline && (
        <p dir="auto" className="line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-text-secondary" data-testid="creative-ad-body">{copy.body}</p>
      )}

      {/* The call to action as the viewer saw it — a button, not a label. */}
      {(copy.cta || destination) && (
        <div className="flex items-center gap-2">
          {copy.cta && (
            <span data-testid="creative-ad-cta" className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-text-primary px-4 text-sm font-bold text-surface">
              <MousePointerClick size={15} aria-hidden /><span dir="auto" className="truncate">{ctaLabel(copy.cta, ar)}</span>
            </span>
          )}
          {destination && (
            <a href={destination} target="_blank" rel="noopener noreferrer" title={destination} data-testid="creative-ad-destination"
              className="inline-flex h-10 min-w-0 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold text-text-secondary hover:bg-surface-hover">
              <ExternalLink size={13} className="shrink-0" aria-hidden /><Num className="truncate">{hostOf(destination)}</Num>
            </a>
          )}
        </div>
      )}

      {download && (
        <a href={download} download target="_blank" rel="noopener noreferrer" data-testid="creative-ad-download"
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-border text-sm font-bold text-brand-600 hover:bg-surface-hover">
          <Download size={16} aria-hidden /> {ar ? 'تحميل الإعلان' : 'Download the ad'}
        </a>
      )}

      {checks.length > 0 && (
        <div data-testid="creative-copy-checks">
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-text-muted"><Type size={12} aria-hidden />{ar ? 'تحليل النص' : 'Copy reading'}</p>
          <div className="flex flex-wrap gap-1.5">
            {checks.map((k) => (
              <span key={k.key} data-testid={`creative-copy-${k.key}`} data-ok={k.ok}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${k.ok ? 'bg-success/10 text-success' : 'bg-surface-secondary text-text-muted'}`}>
                {k.ok ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}{ar ? k.ar : k.en}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
