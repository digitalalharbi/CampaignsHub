import { Link } from 'react-router-dom'
import { CampaignsHubLogo } from '@/components/brand/CampaignsHubLogo'
import { brand } from '@/lib/brand'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { FooterContact } from './FooterContact'
import { HOME_COPY, type Locale } from './homeCopy'
import { PublicHeader, type PublicAction } from './PublicHeader'

/**
 * SITE-CHROME-001 — Owner 2026-12-03: «اعتمد دائما الهيدر والفوتر موحد في اي صفحة تسويقية».
 *
 * One header and one footer for every public page: the homepage, the policy pages, the services page and the public
 * tools. The homepage's section links point at the homepage from anywhere else (`/#features`), so a reader on a tool
 * page still has the whole site in reach.
 */
export function SiteHeader({ onHome = false, primaryAction }: { onHome?: boolean; primaryAction?: PublicAction }) {
  const { locale } = useUi()
  const c = HOME_COPY[locale as Locale]
  const authed = useAuth((s) => s.status === 'authenticated')
  const at = (anchor: string) => (onHome ? anchor : `/${anchor}`)

  return (
    <PublicHeader
      nav={[
        { href: at('#features'), label: c.nav.features },
        { href: at('#how'), label: c.nav.how },
        { href: at('#services'), label: c.nav.services },
        { href: at('#integrations'), label: c.nav.integrations },
      ]}
      secondaryActions={authed ? [] : [
        { to: '/login', label: c.nav.clientLogin },
        { to: '/requests/new', label: c.nav.request },
        { to: '/login', label: c.nav.login },
      ]}
      primaryAction={primaryAction ?? (authed ? { to: '/app/dashboard', label: c.nav.dashboard } : { to: '/register', label: c.nav.start })}
    />
  )
}

/** The homepage footer, everywhere: identity, tagline, contact, the grouped links and the rights line. */
export function SiteFooter() {
  const { locale } = useUi()
  const c = HOME_COPY[locale as Locale]

  return (
    <footer className="border-t border-border bg-surface" data-testid="site-footer">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_repeat(3,1fr)]">
        <div>
          {/* BRAND-CANONICAL-001 — the footer wears the identity, same as the header above it. */}
          <CampaignsHubLogo locale={locale === 'ar' ? 'ar' : 'en'} variant="compact" size="sm" />
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-text-secondary">{c.footer.tagline}</p>

          <FooterContact locale={locale as Locale} />
        </div>

        {c.footer.groups.map((group) => (
          <div key={group.title}>
            <div className="text-sm font-bold text-text-primary">{group.title}</div>
            <ul className="mt-3 space-y-2">
              {group.links.map((l) => (
                // Keyed by label: «تسجيل الدخول» and «متابعة طلباتي» are two invitations to ONE door, so the route is not unique.
                <li key={l.label}><Link to={l.to} className="text-sm text-text-secondary hover:text-brand-600">{l.label}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-border py-4 text-center text-xs text-text-muted">© {new Date().getFullYear()} {locale === 'ar' ? brand.lockup.nameAr : brand.lockup.nameEn} — {c.footer.rights}</div>
    </footer>
  )
}
