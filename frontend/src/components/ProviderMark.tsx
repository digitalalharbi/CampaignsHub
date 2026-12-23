import { canonicalPlatform } from '@/lib/platforms'
import { PlatformMark, hasPlatformMark } from '@/components/brand/PlatformMark'
import { StoreMark, storeColor, storeKey } from '@/components/brand/StoreMark'
import { providerLabel } from '@/features/campaigns/labels'
import { platformColor } from '@/lib/colors'

/**
 * REPORT-PLATFORM-ICONS-001 — the platform's own logo, the same everywhere a platform is named.
 *
 * Owner, 2026-10-19: «استبدل أسماء المنصات بأيقونات أو شعارات كل منصة، أو أن تكون الأيقونة واسم المنصة معًا».
 * The mark is the official logo the dashboard's platform filter already ships (`PlatformMark`, simple-icons,
 * stored not fetched), set in a small rounded square in the platform's own muted tint so it reads on a
 * light and a dark page. A platform with no logo falls back to its initials, never a blank.
 *
 * Decorative on its own (hidden from assistive technology): a caller that shows the logo WITHOUT the
 * name must go through `ProviderName`, which keeps the name for screen readers and a hover title.
 */
const MARKS: Record<string, { letters: string; tone: string }> = {
  snapchat: { letters: 'Sn', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  tiktok: { letters: 'Tt', tone: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-500/20 dark:text-zinc-200' },
  meta: { letters: 'Me', tone: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300' },
  google: { letters: 'Go', tone: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  x: { letters: 'X', tone: 'bg-neutral-200 text-neutral-900 dark:bg-neutral-500/20 dark:text-neutral-100' },
  linkedin: { letters: 'In', tone: 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300' },
  openai_ads: { letters: 'Ai', tone: 'bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300' },
  // INTEG-PROJECT-LINK-STORES-GA4-001 — the two stores and the measurement property are linked from the same list.
  salla: { letters: 'Sa', tone: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  zid: { letters: 'Zd', tone: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-500/20 dark:text-zinc-200' },
  instagram_profile: { letters: 'Ig', tone: 'bg-pink-100 text-pink-800 dark:bg-pink-500/15 dark:text-pink-300' },
  instagram_marketplace: { letters: 'Im', tone: 'bg-pink-100 text-pink-800 dark:bg-pink-500/15 dark:text-pink-300' },
  facebook_page: { letters: 'Fb', tone: 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300' },
  youtube: { letters: 'Yt', tone: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
  ga4: { letters: 'Wb', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
}

const SAME_BRAND: Record<string, string> = { snapchat_profile: 'snapchat', tiktok_account: 'tiktok', x_profile: 'x', linkedin_page: 'linkedin' }

const FALLBACK = { letters: '··', tone: 'bg-surface-secondary text-text-muted' }

export function ProviderMark({ provider, size = 20, className = '', bare = false }: { provider: string; size?: number; className?: string; bare?: boolean }) {
  // SOCIAL-ACCOUNTS-001 — a profile wears its platform's own logo where the product holds it.
  const key = SAME_BRAND[provider] ?? canonicalPlatform(provider)
  const mark = MARKS[key] ?? FALLBACK

  /*
   * PLATFORM-MARK-OUTLINE-001 — Owner 2026-11-29: the filter's chips («كأنها مفرغة واللوقو احترافي») are the look everywhere.
   * A platform with a logo is its logo in the platform's own colour on the page's surface inside a thin outline — the same
   * in the light and the dark theme. Only a platform with no logo keeps the tinted square and its initials.
   */
  const logo = hasPlatformMark(key)
  // STORE-MARKS-001 — Salla and Zid wear their own marks, in the same outline as the ad platforms'.
  const store = storeKey(key)
  if (store !== null) {
    return bare ? (
      <span aria-hidden data-testid="provider-mark" data-provider={key} data-logo="true" data-bare="true" className={`inline-flex shrink-0 items-center justify-center ${className}`}>
        <StoreMark store={store} size={size} />
      </span>
    ) : (
      <span aria-hidden data-testid="provider-mark" data-provider={key} data-logo="true" style={{ width: size, height: size, color: storeColor(store) }} className={`inline-flex shrink-0 items-center justify-center rounded-md border border-border bg-surface ${className}`}>
        <StoreMark store={store} size={Math.round(size * 0.62)} />
      </span>
    )
  }

  /*
   * PLATFORM-MARK-BARE-001 — Owner 2026-12-01: a mark set inside a frame the caller already draws (a chip, a circle, a
   * filter button) is drawn bare — the logo alone in its colour — so the reader never sees two frames, which in the dark
   * theme read as a shadow. `size` is then the logo's own size.
   */
  if (bare && logo) {
    return (
      <span aria-hidden data-testid="provider-mark" data-provider={key} data-logo="true" data-bare="true" style={{ color: platformColor(key) }} className={`inline-flex shrink-0 items-center justify-center ${className}`}>
        <PlatformMark platform={key} size={size} />
      </span>
    )
  }

  return (
    <span
      aria-hidden
      data-testid="provider-mark"
      data-provider={key}
      data-logo={logo ? 'true' : 'false'}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.46), ...(logo ? { color: platformColor(key) } : {}) }}
      className={`inline-flex shrink-0 items-center justify-center rounded-md font-bold leading-none ${logo ? 'border border-border bg-surface' : mark.tone} ${className}`}
    >
      {logo ? <PlatformMark platform={key} size={Math.round(size * 0.62)} /> : mark.letters}
    </span>
  )
}

/**
 * The platform as a reader meets it in a report: its logo and its name — or the logo alone where the room
 * is tight (`logoOnly`), in which case the name is kept as the accessible name and the hover title, so a
 * reader who cannot see the logo, or does not know the brand, loses nothing.
 */
export function ProviderName({
  provider,
  locale,
  size = 18,
  logoOnly = false,
  bare = false,
  className = '',
}: {
  provider: string
  locale: 'ar' | 'en'
  size?: number
  logoOnly?: boolean
  /** PLATFORM-MARK-BARE-001 — set inside a chip that already draws its own frame. */
  bare?: boolean
  className?: string
}) {
  const name = providerLabel(canonicalPlatform(provider), locale)

  return (
    <span data-testid="provider-name" title={logoOnly ? name : undefined} className={`inline-flex min-w-0 items-center gap-1.5 ${className}`}>
      <ProviderMark provider={provider} size={bare ? Math.round(size * 0.8) : size} bare={bare} />
      <span className={logoOnly ? 'sr-only' : 'truncate'}>{name}</span>
    </span>
  )
}
