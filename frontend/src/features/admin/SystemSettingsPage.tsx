import { Activity, Clock, FileText, Globe, Layers, MailCheck, MessageSquareQuote, Plug, ShieldCheck } from 'lucide-react'
import { PublicPagesSettingsPage } from '@/features/settings/PublicPagesSettingsPage'
import { TaxonomyManagerPage } from '@/features/taxonomy/TaxonomyManagerPage'
import { PillTabs } from '@/features/notifications/workspace/ui'
import { InfoTip } from '@/components/fit/InfoTip'
import { useLatestSearchParams } from '@/lib/url/latestSearchParams'
import { AuthCodeSwitchesPanel } from './AuthCodeSwitchesPanel'
import { RegistrationPolicyTab } from './RegistrationPolicyTab'
import { IntegrationsTab, PermissionsTab, ScheduledWorkTab, StatusTab } from './PlatformOpsTabs'
import { PortalNotesTab } from './PortalNotesTab'
import { useUi } from '@/stores/ui'

/**
 * `/admin/settings` — the platform's own settings (ADMIN-001).
 *
 * These surfaces were reachable at `/app/settings/*`, inside the ADVERTISER's workspace, where a tenant administrator
 * could edit them. They are platform-level, so they live here — the `/app` paths redirect rather than disappearing.
 *
 * ONE page with tabs, not a route per option: the structure rule is a maximum of two levels in the rail. The engines
 * behind each tab are the existing ones, mounted here — not reimplemented.
 *
 * ADMIN-SETTINGS-BOARDS-001 (Owner 2026-12-28) — the console's pill tabs instead of an underline row, the open tab in
 * the address (`?section=`, so a link opens it and Back walks the tabs), one title with its sentence behind «i», and no
 * second page header inside a tab. «الخدمات» shows the service definitions themselves instead of a paragraph that sent
 * the reader to another tab.
 */

type TabKey = 'public-site' | 'registration' | 'portals' | 'taxonomies' | 'services' | 'permissions' | 'integrations' | 'status' | 'scheduled'

const TABS: { key: TabKey; ar: string; en: string; icon: typeof Globe }[] = [
  { key: 'public-site', ar: 'الموقع العام', en: 'Public site', icon: Globe },
  // SIGNUP-VERIFY-POLICY-001 — a platform policy, so it lives with the platform's settings rather than on a page of its own.
  { key: 'registration', ar: 'التسجيل والتحقق', en: 'Registration & verification', icon: MailCheck },
  { key: 'portals', ar: 'ملاحظات البوابات', en: 'Portal notes', icon: MessageSquareQuote },
  { key: 'taxonomies', ar: 'التصنيفات', en: 'Taxonomies', icon: Layers },
  { key: 'services', ar: 'الخدمات', en: 'Services', icon: FileText },
  // ADMIN-003 — read surfaces as tabs rather than rail entries.
  { key: 'permissions', ar: 'الصلاحيات العامة', en: 'Permissions', icon: ShieldCheck },
  { key: 'integrations', ar: 'التكاملات', en: 'Integrations', icon: Plug },
  { key: 'status', ar: 'الحالة التشغيلية', en: 'Operational status', icon: Activity },
  // AUTOMATION-FIRST-OPERATIONS-001 — «did the work run», beside «are the services up»: different failures.
  { key: 'scheduled', ar: 'المهام المجدولة', en: 'Scheduled work', icon: Clock },
]

const isTab = (v: string | null): v is TabKey => TABS.some((t) => t.key === v)

export function SystemSettingsPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const [params, setParams] = useLatestSearchParams()
  const asked = params.get('section')
  const tab: TabKey = isTab(asked) ? asked : 'public-site'
  const setTab = (next: TabKey) => setParams((p) => {
    const out = new URLSearchParams(p)
    out.set('section', next)
    return out
  }, { replace: true })

  return (
    <div className="flex w-full flex-col gap-4">
      <header className="flex items-center gap-1">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight text-text-primary">
          {ar ? 'إعدادات النظام' : 'System settings'}
        </h1>
        <InfoTip testid="admin-settings-about"
          label={ar ? 'عن إعدادات النظام' : 'About system settings'}
          text={ar
            ? 'ما يخص المنصة نفسها: الموقع العام والتسجيل والتصنيفات والصلاحيات والتشغيل. إعدادات كل مساحة عمل داخل بوابتها، وإعداداتك الشخصية تحت حسابك.'
            : 'What belongs to the platform itself: the public site, registration, taxonomies, permissions and operations. Each workspace has its own settings in its portal, and yours are under your account.'} />
      </header>

      <PillTabs testid="admin-settings-tab" label={ar ? 'أقسام الإعدادات' : 'Settings sections'} active={tab} onChange={setTab}
        items={TABS.map((t) => ({ key: t.key, label: ar ? t.ar : t.en, icon: t.icon }))} />

      <div role="tabpanel" data-testid={`admin-settings-panel-${tab}`}>
        {tab === 'registration' && <div className="flex flex-col gap-5"><RegistrationPolicyTab /><AuthCodeSwitchesPanel /></div>}
        {tab === 'public-site' && <PublicPagesSettingsPage />}
        {tab === 'portals' && <PortalNotesTab />}
        {tab === 'taxonomies' && <TaxonomyManagerPage />}
        {tab === 'services' && <TaxonomyManagerPage only="request." />}
        {tab === 'permissions' && <PermissionsTab />}
        {tab === 'integrations' && <IntegrationsTab />}
        {tab === 'status' && <StatusTab />}
        {tab === 'scheduled' && <ScheduledWorkTab />}
      </div>
    </div>
  )
}
