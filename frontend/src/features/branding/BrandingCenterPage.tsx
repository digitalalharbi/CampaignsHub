import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Check, FolderKanban, Globe2, Image as ImageIcon, Link2, Mail, MonitorSmartphone, Palette, Search, Share2 } from 'lucide-react'
import { PageIntro } from '@/components/ui/PageIntro'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'
import { toApiError } from '@/lib/api/client'
import { listClients } from '@/features/clients/api'
import { listProjects } from '@/features/projects/api'
import { LogoUploader, useLogoState } from './LogoUploader'
import { getBrandingSettings, saveBrandingSettings, type BrandingSettings } from './api'

/**
 * BRANDING-EFFECTIVE-001 (Owner 2026-12-25: «يوجد اجزاء يبدو لي انها غير فعالة … طور كل شيء بشكل يوازي بيئة النظام») —
 * the identity page shows only what a reader of the product actually meets, and shows it as it will be met.
 *
 * Read from the code before this was built: a layer (the agency, a client, a project) draws ONE logo — the reports, the
 * client links, the shared-link preview card and the digests all resolve it through `SharedLinkBranding` (report →
 * project → client for the client's mark, the agency's for the agency's) — and the client portal reads one colour, the
 * primary. The six-kind asset grid with light and dark slots, the favicon, the square icon, the e-mail header, the
 * accent / background / text colours, the fonts and the white-label switch were stored and never read by any surface.
 * They are not offered here any more (their stored rows are untouched); making one of them work is a change to the
 * client-facing reports and mails, which waits for the Owner's word.
 *
 * So: the layer is a chip (no list to pick from), the logo is one upload with its inheritance said, the colour is a set
 * of swatches with a custom one, and beside them a live preview of a report header and a portal button.
 */
type Layer = 'tenant' | 'client' | 'project'

const SWATCHES = ['#10B981', '#0EA5E9', '#6366F1', '#8B5CF6', '#EC4899', '#F43F5E', '#F59E0B', '#111827'] as const

export function BrandingCenterPage() {
  const locale = useUi((s) => s.locale)
  const ar = locale === 'ar'
  const canView = useAuth((s) => s.hasPermission('branding.view'))
  const canManage = useAuth((s) => s.hasPermission('branding.manage'))
  const [layer, setLayer] = useState<Layer>('tenant')
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null)

  if (!canView) {
    return (
      <div className="mx-auto w-full max-w-5xl p-4 md:p-6">
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-text-secondary" data-testid="branding-no-permission">
          {ar ? 'لا تملك صلاحية عرض الهوية.' : 'You do not have permission to view the brand identity.'}
        </p>
      </div>
    )
  }

  const layers: Array<{ key: Layer; ar: string; en: string; icon: typeof Globe2 }> = [
    { key: 'tenant', ar: 'الوكالة', en: 'Agency', icon: Globe2 },
    { key: 'client', ar: 'عميل', en: 'A client', icon: Building2 },
    { key: 'project', ar: 'مشروع', en: 'A project', icon: FolderKanban },
  ]
  const ready = layer === 'tenant' || target !== null

  return (
    <div className="flex w-full flex-col gap-4" data-testid="branding-center">
      <PageIntro title={ar ? 'الهوية' : 'Brand identity'} purpose={ar ? 'الشعار واللون كما يظهران في التقارير والروابط والبوابة' : 'The logo and colour as they appear in reports, links and the portal'} />

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label={ar ? 'لمن الهوية' : 'Whose identity'} className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-[13px] border border-border bg-surface-secondary p-1" data-testid="branding-scope">
          {layers.map((l) => (
            <button key={l.key} type="button" role="tab" aria-selected={layer === l.key} data-testid={`branding-scope-${l.key}`}
              onClick={() => { setLayer(l.key); setTarget(null) }}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 py-1.5 text-sm font-semibold transition-colors ${layer === l.key ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}>
              <l.icon size={14} aria-hidden />{ar ? l.ar : l.en}
            </button>
          ))}
        </div>
        {layer !== 'tenant' && target && (
          <button type="button" onClick={() => setTarget(null)} data-testid="branding-target-change"
            className="flex h-9 items-center gap-1.5 rounded-full border border-brand-500 bg-brand-primary-soft px-3 text-sm font-semibold text-text-primary">
            {layer === 'client' ? <Building2 size={14} aria-hidden /> : <FolderKanban size={14} aria-hidden />}
            <span className="max-w-[14rem] truncate">{target.name}</span>
            <span className="text-xs text-text-muted">{ar ? 'تغيير' : 'Change'}</span>
          </button>
        )}
      </div>

      {layer !== 'tenant' && target === null && <TargetChips layer={layer} ar={ar} onPick={setTarget} />}
      {ready && <Board key={`${layer}-${target?.id ?? ''}`} layer={layer} target={target} ar={ar} canManage={canManage} />}
    </div>
  )
}

/** The clients or projects to choose from, as chips with a search — no list box (Owner: no dropdowns). */
function TargetChips({ layer, ar, onPick }: { layer: Exclude<Layer, 'tenant'>; ar: boolean; onPick: (t: { id: string; name: string }) => void }) {
  const [term, setTerm] = useState('')
  const clients = useQuery({ queryKey: ['branding-pick', 'clients'], queryFn: () => listClients({}), enabled: layer === 'client' })
  const projects = useQuery({ queryKey: ['branding-pick', 'projects'], queryFn: () => listProjects(), enabled: layer === 'project' })
  const all = layer === 'client' ? (clients.data?.data ?? []).map((x) => ({ id: x.id, name: x.name })) : (projects.data ?? []).map((x) => ({ id: x.id, name: x.name }))
  const loading = layer === 'client' ? clients.isLoading : projects.isLoading
  const needle = term.trim().toLowerCase()
  const shown = needle === '' ? all : all.filter((x) => x.name.toLowerCase().includes(needle))

  return (
    <section className="rounded-2xl border border-border bg-surface p-3" data-testid="branding-targets">
      <label className="relative mb-2 flex h-9 items-center sm:max-w-xs">
        <Search size={15} className="pointer-events-none absolute start-3 text-text-muted" aria-hidden />
        <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} data-testid="branding-target-search"
          placeholder={layer === 'client' ? (ar ? 'ابحث عن عميل' : 'Find a client') : (ar ? 'ابحث عن مشروع' : 'Find a project')}
          aria-label={ar ? 'بحث' : 'Search'}
          className="h-9 w-full rounded-full border border-border bg-surface ps-9 pe-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none" />
      </label>
      {loading ? <p className="text-xs text-text-muted">{ar ? 'جارٍ التحميل…' : 'Loading…'}</p> : shown.length === 0 ? (
        <p className="text-xs text-text-muted">{ar ? 'لا نتائج' : 'Nothing found'}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {shown.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => onPick(x)} data-testid={`branding-target-${x.id}`}
                className="flex max-w-[16rem] items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-text-secondary hover:border-brand-500 hover:text-text-primary">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-xs font-bold text-text-primary">{x.name.trim().charAt(0)}</span>
                <span className="truncate">{x.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const endpointOf = (layer: Layer, id: string | undefined) =>
  layer === 'tenant' ? '/branding/logo' : layer === 'client' ? `/app/clients/${id}/logo` : `/projects/${id}/logo`

function Board({ layer, target, ar, canManage }: { layer: Layer; target: { id: string; name: string } | null; ar: boolean; canManage: boolean }) {
  const endpoint = endpointOf(layer, target?.id)
  const logo = useLogoState(endpoint)
  const agency = useLogoState('/branding/logo')
  const hasColour = layer !== 'project'
  const settingsScope = layer === 'tenant' ? 'tenant' : 'client'
  const settings = useQuery({
    queryKey: ['branding-settings', settingsScope, target?.id ?? null],
    queryFn: () => getBrandingSettings({ scope: settingsScope, scopeId: target?.id ?? null }),
    enabled: hasColour,
    retry: false,
  })
  const primary = settings.data?.colors?.primary ?? null

  const where: Array<{ icon: typeof Globe2; ar: string; en: string }> = [
    { icon: ImageIcon, ar: 'التقارير وملف PDF', en: 'Reports and the PDF' },
    { icon: Link2, ar: 'روابط العملاء', en: 'Client links' },
    { icon: Share2, ar: 'بطاقة الرابط عند المشاركة', en: 'The link card when shared' },
    { icon: Mail, ar: 'ملخصات البريد', en: 'E-mail digests' },
  ]

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="flex min-w-0 flex-col gap-3">
        <section className="rounded-2xl border border-border bg-surface p-4" data-testid="branding-logo-card">
          <h2 className="mb-1 flex items-center gap-2 text-base font-bold text-text-primary"><ImageIcon size={16} aria-hidden />{ar ? 'الشعار' : 'Logo'}</h2>
          <ul className="mb-3 flex flex-wrap gap-1" data-testid="branding-logo-where" aria-label={ar ? 'يظهر في' : 'Appears in'}>
            {where.map((w) => (
              <li key={w.en} className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary"><w.icon size={11} aria-hidden />{ar ? w.ar : w.en}</li>
            ))}
          </ul>
          <LogoUploader endpoint={endpoint} ar={ar} canEdit={canManage} testId="branding-logo" invalidate={[['logo', '/branding/logo']]} />
        </section>

        {hasColour && (
          <ColourCard key={`${settingsScope}-${target?.id ?? ''}`} ar={ar} canManage={canManage} scope={settingsScope} scopeId={target?.id ?? null}
            settings={settings.data} loading={settings.isLoading} />
        )}
      </div>

      <Preview ar={ar} layer={layer} name={target?.name ?? null} logoUrl={logo.data?.url ?? null} agencyUrl={agency.data?.url ?? null} primary={primary} />
    </div>
  )
}

function ColourCard({ ar, canManage, scope, scopeId, settings, loading }: {
  ar: boolean; canManage: boolean; scope: 'tenant' | 'client'; scopeId: string | null; settings?: BrandingSettings; loading: boolean
}) {
  const qc = useQueryClient()
  const current = settings?.colors?.primary ?? null
  const [custom, setCustom] = useState(current ?? '#10B981')
  const save = useMutation({
    // The colour alone changes: the stored fonts and white-label preference ride along untouched.
    mutationFn: (primary: string) => saveBrandingSettings({
      scope, scopeId,
      colors: { ...(settings?.colors ?? {}), primary },
      fonts: settings?.fonts ?? null,
      white_label: settings?.white_label ?? false,
    }),
    onSuccess: (data) => qc.setQueryData(['branding-settings', scope, scopeId], data),
  })
  const pick = (hex: string) => { setCustom(hex); if (canManage) save.mutate(hex) }

  return (
    <section className="rounded-2xl border border-border bg-surface p-4" data-testid="branding-colour-card">
      <h2 className="mb-1 flex items-center gap-2 text-base font-bold text-text-primary"><Palette size={16} aria-hidden />{ar ? 'لون العلامة' : 'Brand colour'}</h2>
      <p className="mb-3 inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary"><MonitorSmartphone size={11} aria-hidden />{ar ? 'بوابة العميل: الأزرار والتحديد' : 'Client portal: buttons and highlights'}</p>
      {loading ? <p className="text-xs text-text-muted">{ar ? 'جارٍ التحميل…' : 'Loading…'}</p> : (
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={ar ? 'اللون' : 'Colour'}>
          {SWATCHES.map((hex) => {
            const on = current?.toLowerCase() === hex.toLowerCase()
            return (
              <button key={hex} type="button" role="radio" aria-checked={on} disabled={!canManage || save.isPending} onClick={() => pick(hex)}
                data-testid={`branding-swatch-${hex.slice(1)}`} title={hex}
                className={`flex size-9 items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition ${on ? 'ring-2 ring-text-primary' : 'hover:scale-105'} disabled:cursor-not-allowed`}
                style={{ backgroundColor: hex }}>
                {on && <Check size={16} className="text-white" aria-hidden />}
              </button>
            )
          })}
          <label className={`flex h-9 items-center gap-2 rounded-full border border-border px-2 ${canManage ? '' : 'opacity-60'}`}>
            <input type="color" value={custom} disabled={!canManage} onChange={(e) => setCustom(e.target.value)} onBlur={() => { if (canManage && custom.toLowerCase() !== (current ?? '').toLowerCase()) save.mutate(custom) }}
              data-testid="branding-colour-custom" aria-label={ar ? 'لون مخصص' : 'Custom colour'} className="size-6 cursor-pointer rounded-full border-0 bg-transparent p-0" />
            <span className="tnum text-xs font-semibold text-text-secondary" dir="ltr">{(current ?? custom).toUpperCase()}</span>
          </label>
          {save.isSuccess && <span role="status" className="text-xs text-success" data-testid="branding-colour-saved">{ar ? 'حُفظ' : 'Saved'}</span>}
          {save.isError && <span role="alert" className="text-xs text-danger">{toApiError(save.error).message}</span>}
        </div>
      )}
    </section>
  )
}

/** A live preview: the top of a report and of the client portal, in light and dark, with this layer's own logo and colour. */
function Preview({ ar, layer, name, logoUrl, agencyUrl, primary }: { ar: boolean; layer: Layer; name: string | null; logoUrl: string | null; agencyUrl: string | null; primary: string | null }) {
  const accent = primary ?? '#10B981'
  const title = name ?? (ar ? 'اسم العميل' : 'Client name')
  const mark = layer === 'tenant' ? agencyUrl : logoUrl
  const shells = useMemo(() => [
    { key: 'light', bg: '#ffffff', ink: '#0f172a', muted: '#64748b', line: '#e2e8f0' },
    { key: 'dark', bg: '#0b1220', ink: '#f8fafc', muted: '#94a3b8', line: '#1e293b' },
  ], [])

  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-4" data-testid="branding-preview">
      <h2 className="text-base font-bold text-text-primary">{ar ? 'معاينة' : 'Preview'}</h2>
      {shells.map((s) => (
        <div key={s.key} className="overflow-hidden rounded-xl border" style={{ backgroundColor: s.bg, borderColor: s.line }} data-testid={`branding-preview-${s.key}`}>
          <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: s.line }}>
            <span className="flex h-8 w-24 items-center justify-start">
              {mark ? <img src={mark} alt="" className="max-h-8 max-w-24 object-contain" /> : <span className="text-xs" style={{ color: s.muted }}>{ar ? 'بلا شعار' : 'No logo'}</span>}
            </span>
            <span className="ms-auto flex min-w-0 flex-col items-end">
              <span className="max-w-full truncate text-xs font-bold" style={{ color: s.ink }}>{layer === 'tenant' ? (ar ? 'تقرير الأداء' : 'Performance report') : title}</span>
              <span className="text-xs" style={{ color: s.muted }}>{ar ? '1 – 25 ديسمبر' : '1 – 25 Dec'}</span>
            </span>
          </div>
          <div className="flex items-center gap-2 px-3 py-2">
            <span className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: s.line }}><span className="block h-1.5 w-2/3 rounded-full" style={{ backgroundColor: accent }} /></span>
            <span className="rounded-md px-2 py-1 text-xs font-bold text-white" style={{ backgroundColor: accent }}>{ar ? 'زر البوابة' : 'Portal button'}</span>
            {layer !== 'tenant' && agencyUrl && <img src={agencyUrl} alt="" className="max-h-4 max-w-12 object-contain opacity-70" />}
          </div>
        </div>
      ))}
    </section>
  )
}
