import { useEffect, useState } from 'react'
import { useOrgSettings, useUpdateOrgSettings, type OrgGeneral } from '../api'
import { Link } from 'react-router-dom'
import { Building2, CalendarClock, ChevronLeft, ChevronRight, Contact, Globe2 } from 'lucide-react'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { Switch } from '@/components/ui/Switch'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/States'
import { Alert } from '@/components/ui/Alert'
import { ErrorSummary, type FieldError } from '@/components/forms'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'
import { useLogoState } from '@/features/branding/LogoUploader'
import { ChipPicker } from '../access/AreaControls'
import { usePortalPath } from '@/app/portalPath'

/** Server error key → input id, so the ErrorSummary can focus the offending control. */
const GENERAL_FIELD_IDS: Record<string, string> = { name: 'org-name', 'general.logo_url': 'logo', 'general.contact_email': 'cemail' }

/**
 * SETTINGS-ACCOUNT-TYPE-001 — every value `AccountType` can send, labelled.
 *
 * This map was written against a guessed key list and drifted from the enum: it carried `in_house`
 * where PHP says `in_house_team`, and had no entry at all for `self_serve_company`. The select falls
 * back to the raw value, so two of the five options rendered as `in_house_team` and
 * `self_serve_company` — database keys, in a dropdown, on the settings page.
 *
 * The keys are the cases of `backend/app/Domains/Accounts/Enums/AccountType.php`, which the API
 * returns verbatim from `AccountType::values()`. `GeneralTab.test.tsx` asserts this map covers them
 * all, so a case added there fails a test instead of quietly reaching a customer as an identifier.
 */
export const ACCOUNT_LABELS: Record<string, { ar: string; en: string }> = {
  freelancer: { ar: 'مستقل', en: 'Freelancer' },
  agency: { ar: 'وكالة', en: 'Agency' },
  in_house_team: { ar: 'فريق تسويق داخلي', en: 'In-house team' },
  brand: { ar: 'علامة تجارية', en: 'Brand' },
  self_serve_company: { ar: 'شركة تدير حساباتها بنفسها', en: 'Self-serve company' },
}
const NUMBER_LABELS: Record<string, { ar: string; en: string }> = {
  latin: { ar: 'أرقام لاتينية (123)', en: 'Latin digits (123)' },
  grouped: { ar: 'أرقام مفصولة (1,234)', en: 'Grouped digits (1,234)' },
}
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const CURRENCIES = ['SAR', 'AED', 'USD', 'EUR', 'GBP', 'KWD', 'BHD', 'QAR', 'EGP']
const TIMEZONES = ['Asia/Riyadh', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Qatar', 'Africa/Cairo', 'Europe/London', 'UTC']
/** A time zone said as its city (the IANA name stays the value the server stores). */
const ZONE_LABEL: Record<string, { ar: string; en: string }> = {
  'Asia/Riyadh': { ar: 'الرياض', en: 'Riyadh' }, 'Asia/Dubai': { ar: 'دبي', en: 'Dubai' }, 'Asia/Kuwait': { ar: 'الكويت', en: 'Kuwait' },
  'Asia/Qatar': { ar: 'الدوحة', en: 'Doha' }, 'Africa/Cairo': { ar: 'القاهرة', en: 'Cairo' }, 'Europe/London': { ar: 'لندن', en: 'London' }, UTC: { ar: 'UTC', en: 'UTC' },
}

/** How the chosen date format writes 25 December 2026 — the reader sees the choice, not its pattern. */
export function sampleDate(format: string, ar: boolean): string {
  const months = ar ? MONTHS_AR : MONTHS_EN
  switch (format) {
    case 'DD/MM/YYYY': return '25/12/2026'
    case 'MM/DD/YYYY': return '12/25/2026'
    case 'D MMM YYYY': return `25 ${months[11]} 2026`
    default: return '2026-12-25'
  }
}

export function GeneralTab() {
  const ar = useUi((u) => u.locale) === 'ar'
  const canManageBranding = useAuth((a) => a.hasPermission('branding.manage'))
  const { data, isLoading } = useOrgSettings()
  const save = useUpdateOrgSettings()
  const [name, setName] = useState('')
  const [g, setG] = useState<OrgGeneral | null>(null)
  const [saved, setSaved] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const go = usePortalPath()

  useEffect(() => {
    if (data) {
      setName(data.name)
      setG(data.general)
    }
  }, [data])

  if (isLoading || !g) return <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-64" /></div>

  const set = <K extends keyof OrgGeneral>(k: K, v: OrgGeneral[K]) => setG((prev) => (prev ? { ...prev, [k]: v } : prev))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrors({})
    setSaved(false)
    try {
      await save.mutateAsync({ name, general: g })
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch (err) {
      const api = toApiError(err)
      setErrors(api.errors ? Object.fromEntries(Object.entries(api.errors).map(([k, v]) => [k, v[0]])) : {})
    }
  }

  const zones = TIMEZONES.includes(g.timezone) ? TIMEZONES : [g.timezone, ...TIMEZONES]
  const currencies = CURRENCIES.includes(g.default_currency) ? CURRENCIES : [g.default_currency, ...CURRENCIES]

  /*
   * SETTINGS-GENERAL-002 (Owner 2026-12-25: «الاعدادات … بدائية») — three cards: who the workspace is, how to reach it,
   * how it writes figures and dates. Every choice is a chip (no list to pick from); the logo lives in «الهوية», where
   * the reports read it, and this page shows it with a way there instead of a second upload of the same file.
   */
  return (
    <form onSubmit={submit} className="grid gap-3" data-testid="general-settings">
      {save.isError && !Object.keys(errors).length && <Alert severity="danger" title={ar ? 'تعذّر الحفظ' : 'Could not save'}>{ar ? 'تأكد من الصلاحية (settings.manage).' : 'Check that you hold settings.manage.'}</Alert>}
      {Object.keys(errors).length > 0 && (
        <ErrorSummary
          title={ar ? 'صحّح هذه الأخطاء' : 'Please correct the following'}
          errors={Object.entries(errors).map<FieldError>(([k, message]) => ({ field: GENERAL_FIELD_IDS[k] ?? k, message }))}
        />
      )}
      {saved && <Alert severity="positive" title={ar ? 'تم حفظ الإعدادات' : 'Settings saved'} />}

      <Card icon={Building2} title={ar ? 'مساحة العمل' : 'Workspace'} badge={data?.general.demo_mode ? (ar ? 'وضع تجريبي' : 'Demo mode') : undefined}>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Field label={ar ? 'اسم مساحة العمل' : 'Workspace name'} htmlFor="org-name" required error={errors['name']}>
            <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <AgencyMark ar={ar} to={go('/settings/branding')} canManage={canManageBranding} />
          <div className="lg:col-span-2">
            <span className="mb-1.5 block text-sm font-medium text-text-primary">{ar ? 'نوع الحساب' : 'Account type'}</span>
            <ChipPicker testId="general-account-type" label={ar ? 'نوع الحساب' : 'Account type'} value={g.account_type} onChange={(v) => set('account_type', v)}
              options={(data?.options.account_types ?? []).map((v) => ({ value: v, label: ACCOUNT_LABELS[v] ? (ar ? ACCOUNT_LABELS[v].ar : ACCOUNT_LABELS[v].en) : v }))} />
          </div>
        </div>
      </Card>

      <Card icon={Contact} title={ar ? 'التواصل' : 'Contact'}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={ar ? 'بريد التواصل' : 'Contact email'} htmlFor="cemail" error={errors['general.contact_email']}>
            <Input id="cemail" type="email" value={g.contact_email ?? ''} onChange={(e) => set('contact_email', e.target.value || null)} />
          </Field>
          <Field label={ar ? 'هاتف التواصل' : 'Contact phone'} htmlFor="cphone">
            <Input id="cphone" dir="ltr" value={g.contact_phone ?? ''} onChange={(e) => set('contact_phone', e.target.value || null)} />
          </Field>
          <Field label={ar ? 'الدولة' : 'Country'} htmlFor="country" hint={ar ? 'رمز ISO من حرفين' : 'A two-letter ISO code'}>
            <Input id="country" value={g.country} maxLength={2} onChange={(e) => set('country', e.target.value.toUpperCase())} />
          </Field>
        </div>
      </Card>

      <Card icon={Globe2} title={ar ? 'اللغة والعملة والتوقيت' : 'Language, currency and time'}>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="grid min-w-0 gap-3">
            <Row label={ar ? 'اللغة الافتراضية' : 'Default language'}>
              <ChipPicker testId="general-locale" label={ar ? 'اللغة' : 'Language'} value={g.default_locale} onChange={(v) => set('default_locale', v as 'ar' | 'en')}
                options={[{ value: 'ar', label: ar ? 'العربية' : 'Arabic' }, { value: 'en', label: 'English' }]} />
            </Row>
            <Row label={ar ? 'العملة الافتراضية' : 'Default currency'}>
              <ChipPicker testId="general-currency" label={ar ? 'العملة' : 'Currency'} value={g.default_currency} onChange={(v) => set('default_currency', v)} options={currencies.map((c) => ({ value: c, label: c }))} />
            </Row>
            <Row label={ar ? 'المنطقة الزمنية' : 'Time zone'}>
              <ChipPicker testId="general-timezone" label={ar ? 'المنطقة الزمنية' : 'Time zone'} value={g.timezone} onChange={(v) => set('timezone', v)}
                options={zones.map((z) => ({ value: z, label: ZONE_LABEL[z] ? (ar ? ZONE_LABEL[z].ar : ZONE_LABEL[z].en) : z }))} />
            </Row>
            <Row label={ar ? 'تنسيق التاريخ' : 'Date format'}>
              <ChipPicker testId="general-date-format" label={ar ? 'تنسيق التاريخ' : 'Date format'} value={g.date_format} onChange={(v) => set('date_format', v)}
                options={(data?.options.date_formats ?? []).map((v) => ({ value: v, label: sampleDate(v, ar) }))} />
            </Row>
            <Row label={ar ? 'تنسيق الأرقام' : 'Number format'}>
              <ChipPicker testId="general-number-format" label={ar ? 'تنسيق الأرقام' : 'Number format'} value={g.number_format} onChange={(v) => set('number_format', v)}
                options={(data?.options.number_formats ?? []).map((v) => ({ value: v, label: NUMBER_LABELS[v] ? (ar ? NUMBER_LABELS[v].ar : NUMBER_LABELS[v].en) : v }))} />
            </Row>
            <Row label={ar ? 'بداية السنة المالية' : 'Financial year starts'}>
              <ChipPicker testId="general-fiscal-month" label={ar ? 'بداية السنة المالية' : 'Financial year starts'} value={String(g.fiscal_year_start_month)} onChange={(v) => set('fiscal_year_start_month', Number(v))}
                options={(ar ? MONTHS_AR : MONTHS_EN).map((m, i) => ({ value: String(i + 1), label: m }))} />
            </Row>
          </div>
          {/* The choices above, written out: what a report and a page will read. */}
          <aside className="flex h-fit flex-col gap-2 rounded-xl border border-border bg-surface-secondary/40 p-3" data-testid="general-sample">
            <span className="flex items-center gap-1.5 text-xs font-bold text-text-secondary"><CalendarClock size={13} aria-hidden />{ar ? 'كذا تظهر' : 'How it reads'}</span>
            <span className="tnum text-lg font-extrabold text-text-primary" data-testid="general-sample-amount">{g.number_format === 'grouped' ? '12,450' : '12450'} {g.default_currency}</span>
            <span className="tnum text-sm font-semibold text-text-primary" data-testid="general-sample-date">{sampleDate(g.date_format, ar)}</span>
            <span className="text-xs text-text-muted">{ZONE_LABEL[g.timezone] ? (ar ? ZONE_LABEL[g.timezone].ar : ZONE_LABEL[g.timezone].en) : g.timezone} · {ar ? 'السنة تبدأ' : 'Year starts'} {(ar ? MONTHS_AR : MONTHS_EN)[g.fiscal_year_start_month - 1]}</span>
          </aside>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
        <Switch checked={g.demo_mode} onCheckedChange={(v) => set('demo_mode', v)} label={ar ? 'وضع الحساب التجريبي' : 'Demo account mode'} />
        <Button type="submit" disabled={save.isPending}>{save.isPending ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : (ar ? 'حفظ التغييرات' : 'Save changes')}</Button>
      </div>
    </form>
  )
}

function Card({ icon: Icon, title, badge, children }: { icon: typeof Building2; title: string; badge?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-4">
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-text-primary">
        <span className="flex size-7 items-center justify-center rounded-lg bg-brand-primary-soft text-brand-600"><Icon size={15} aria-hidden /></span>
        {title}
        {badge && <span className="rounded-full bg-[var(--warning-background)] px-2 py-0.5 text-xs font-semibold text-warning">{badge}</span>}
      </h2>
      {children}
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1.5 md:grid-cols-[9rem_minmax(0,1fr)] md:items-center">
      <span className="text-sm font-medium text-text-primary">{label}</span>
      {children}
    </div>
  )
}

/** The agency's logo as the reports draw it, and the way to the page that sets it (one upload, in one place). */
function AgencyMark({ ar, to, canManage }: { ar: boolean; to: string; canManage: boolean }) {
  const logo = useLogoState('/branding/logo')
  const Arrow = ar ? ChevronLeft : ChevronRight

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="agency-logo-field">
      <span className="text-sm font-medium text-text-primary">{ar ? 'شعار الوكالة' : 'Agency logo'}</span>
      <Link to={to} data-testid="agency-logo-link" className="flex h-[52px] min-w-0 items-center gap-3 rounded-xl border border-border bg-surface-secondary/40 px-3 hover:bg-surface-hover">
        <span className="flex h-9 w-24 shrink-0 items-center justify-center rounded-lg bg-surface">
          {logo.data?.url ? <img src={logo.data.url} alt="" className="max-h-8 max-w-[5.5rem] object-contain" /> : <span className="text-xs text-text-muted">{ar ? 'بلا شعار' : 'None'}</span>}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary">{canManage ? (ar ? 'غيّره من الهوية' : 'Change it in Identity') : (ar ? 'يُدار من الهوية' : 'Managed in Identity')}</span>
        <Arrow size={16} className="shrink-0 text-text-muted" aria-hidden />
      </Link>
    </div>
  )
}
