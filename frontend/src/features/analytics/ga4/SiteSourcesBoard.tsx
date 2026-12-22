import { useState } from 'react'
import { Eye, EyeOff, Globe, Layers, Link2, Mail, Megaphone, Route, Search, Share2, ShieldCheck } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent, wholeMoney } from '../format'
import { Donut } from '../StoreDonut'
import { StoreStrip } from '../StoreStrips'
import { sourceWord } from '../storeSourceWords'
import { PlatformsVersus, SourceGroups, type Source, type SourceGroup, type Versus } from '../StoreTrailBoard'
import type { MatchPayload, SiteSourceRow } from './matchTypes'

/**
 * SITE-SOURCES-BOARD-001 (Owner 2026-12-22 23:49, «طور صفحة الموقع … مطابقة الإسناد وغيرها خلها في صفحة واحدة لكن اختصرها بنفس مبدأ
 * صفحة المتجر») — the website's own orders read the way the store board reads the store's, so a report that shows the website instead of
 * the store tells the same story in the same shape:
 *
 * - the website's orders in four figures that add up: all, from ads, other sources, indirect (no source);
 * - who brought them: a ring and the same three groups, each with its platforms or sources;
 * - each platform against the website: confirmed, indirect, unconfirmed — never proven, never denied.
 *
 * One board for the analytics website tab and the website tab of a live link and a saved report. Every figure is the server's: a group,
 * a row or a platform's count it did not send is not drawn, and a money figure it withheld reads «—», never a zero. No campaign is named.
 */

/** Which parts that name platforms the board draws: a report draws what its sections sent, the analytics tab what its reader chose. */
export interface SiteShow { platforms?: boolean; versus?: boolean }

const T = (ar: boolean) => (a: string, e: string) => (ar ? a : e)
const money = (v: number | null | undefined, c: string | null) => (v === null || v === undefined || !c ? '—' : wholeMoney(v, c))
const KIND_ICON = { search: Search, social: Share2, referral: Globe, email: Mail, utm: Link2, rest: Layers } as const

function sourceName(r: SiteSourceRow, ar: boolean): string {
  if (r.kind === 'rest') return ar ? 'مصادر أخرى' : 'Other sources'
  const word = sourceWord(r.label ?? r.key, ar)
  if (r.kind === 'search') return ar ? `بحث ${word}` : `${word} search`

  return word
}

export default function SiteSourcesBoard({ data, ar, show = {}, onToggle }: { data: MatchPayload | null | undefined; ar: boolean; show?: SiteShow; onToggle?: (part: keyof SiteShow) => void }) {
  const [active, setActive] = useState<string | null>(null)
  const sources = data?.sources
  if (!data || data.state !== 'ready' || !sources || sources.total.purchases <= 0) return null

  const t = T(ar)
  const cur = data.property?.currency ?? null
  const showPlatforms = show.platforms !== false
  const showVersus = show.versus !== false
  const total = Math.round(sources.total.purchases)
  const group = (k: 'ads' | 'others' | 'unknown') => sources.groups.find((g) => g.key === k)
  const ads = group('ads')
  const others = group('others')
  const unknown = group('unknown')
  const count = (g: typeof ads) => Math.round(g?.purchases ?? 0)
  const share = (g: typeof ads) => percent(total > 0 ? count(g) / total : null, 0)

  const adRows: Source[] = (ads?.rows ?? []).filter((r) => r.purchases > 0).map((r) => {
    if (r.kind === 'other_paid') {
      return { key: 'other_paid', name: t('إعلانات أخرى', 'Other ads'), orders: Math.round(r.purchases), revenue: r.revenue, color: 'var(--success)', icon: <Megaphone size={16} aria-hidden className="text-success" /> }
    }
    const k = canonicalPlatform(r.key)

    return { key: k, name: providerLabel(k, ar ? 'ar' : 'en'), orders: Math.round(r.purchases), revenue: r.revenue, color: platformColor(k), icon: <ProviderMark provider={k} size={18} bare /> }
  })
  const otherRows: Source[] = (others?.rows ?? []).filter((r) => r.purchases > 0).map((r) => {
    const I = KIND_ICON[r.kind as keyof typeof KIND_ICON] ?? Link2

    return { key: `src-${r.key}`, name: sourceName(r, ar), orders: Math.round(r.purchases), revenue: r.revenue, color: 'var(--purple)', icon: <I size={16} aria-hidden className="text-purple" /> }
  })
  const groups: SourceGroup[] = [
    { key: 'ads' as const, label: t('من الإعلانات', 'From ads'), icon: <ShieldCheck size={14} aria-hidden className="text-success" />, color: 'var(--success)', total: count(ads), revenue: ads?.revenue ?? null, before: undefined, rows: showPlatforms ? adRows : [] },
    { key: 'others' as const, label: t('مصادر أخرى', 'Other sources'), icon: <Layers size={14} aria-hidden className="text-purple" />, color: 'var(--purple)', total: count(others), revenue: others?.revenue ?? null, before: undefined, rows: otherRows },
    { key: 'unknown' as const, label: t('غير مباشر', 'Indirect'), icon: <Route size={14} aria-hidden className="text-text-muted" />, color: 'var(--text-secondary)', total: count(unknown), revenue: unknown?.revenue ?? null, before: undefined, rows: [] },
  ].filter((g) => g.total > 0)

  // Each platform the website classed visits to, or that counts orders: the website's count beside the platform's own.
  const versus: Versus[] = (data.platforms ?? [])
    .map((p) => ({ key: canonicalPlatform(p.platform), store: Math.round(p.ga4?.purchases ?? 0), claimed: p.claimed?.conversions == null ? null : Math.round(p.claimed.conversions), revenue: p.ga4?.revenue ?? null }))
    .filter((r) => r.store > 0 || (r.claimed ?? 0) > 0)
    .sort((a, b) => Math.max(b.store, b.claimed ?? 0) - Math.max(a.store, a.claimed ?? 0))
  const hasClaims = versus.some((r) => r.claimed !== null)

  return (
    <section data-testid="site-sources" className="@container flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary"><Route size={15} aria-hidden />{t('مصادر طلبات الموقع', 'Website order sources')}</h3>
        {onToggle && (
          <span role="group" aria-label={t('الأجزاء', 'Parts')} className="flex flex-wrap items-center gap-1.5">
            {([['platforms', t('حسب المنصة', 'By platform'), showPlatforms], ['versus', t('المنصات مقابل الموقع', 'Platforms against the website'), showVersus]] as const).map(([k, label, on]) => (
              <button key={k} type="button" aria-pressed={on} data-testid={`site-sources-toggle-${k}`} onClick={() => onToggle(k)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold ${on ? 'border-border text-text-primary' : 'border-dashed border-border text-text-muted'}`}>
                {on ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />}{label}
              </button>
            ))}
          </span>
        )}
      </div>

      <StoreStrip testId="site-sources-tiers" icon={<Globe size={18} aria-hidden />} cells={[
        { testId: 'site-sources-tier-total', label: t('طلبات الموقع', 'Website orders'), value: num(total), foot: money(sources.total.revenue, cur) },
        { testId: 'site-sources-tier-ads', label: t('من الإعلانات', 'From ads'), value: num(count(ads)), foot: `${share(ads)} · ${money(ads?.revenue, cur)}` },
        { testId: 'site-sources-tier-others', label: t('مصادر أخرى', 'Other sources'), value: num(count(others)), foot: `${share(others)} · ${money(others?.revenue, cur)}` },
        { testId: 'site-sources-tier-unknown', label: t('غير مباشر', 'Indirect'), value: num(count(unknown)), foot: `${share(unknown)} · ${money(unknown?.revenue, cur)}` },
      ]} />

      <section data-testid="site-sources-card" className="min-w-0 rounded-2xl border border-border bg-surface p-4">
        <h3 className="mb-3 truncate text-sm font-extrabold text-text-primary">{t('من وين جت الطلبات', 'Where the orders came from')}</h3>
        <SourceGroups prefix="site-sources" groups={groups} total={total} currency={cur} active={active} onActive={setActive}
          donut={<Donut testId="site-sources-donut" active={active} onActive={setActive} size="h-32 w-32" total={num(total)} totalLabel={t('طلب', 'orders')}
            parts={groups.map((g) => ({ key: g.key, label: g.label, value: g.total, color: g.key === 'unknown' ? 'var(--text-muted)' : g.color }))} />} />
      </section>

      {showVersus && hasClaims && <PlatformsVersus side="site" prefix="site-sources" rows={versus} pool={count(unknown)} currency={cur} ar={ar} />}
    </section>
  )
}
