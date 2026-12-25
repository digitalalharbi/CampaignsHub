import { useMemo, useState } from 'react'
import {
  BarChart3, Check, Copy, Eye, FileText, FolderKanban, Globe2, Image, Lock, Megaphone, MessagesSquare, Minus, Pencil, Plug, Plus,
  RotateCcw, Settings2, Trash2, UserPlus, Users, Wallet, type LucideIcon,
} from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Alert } from '@/components/ui/Alert'
import { Switch } from '@/components/ui/Switch'
import { toApiError } from '@/lib/api/client'
import { useNarrow } from '../useNarrow'
import { levelsOf, useAccessActions, type AccessData, type Category, type Level } from './accessApi'
import { AreaToggles, ChipPicker, LEVEL_LABEL } from './AreaControls'

type Editing = { mode: 'new'; from: string } | { mode: 'edit'; cat: Category }

/** One picture per area, so a row of ten reads at a glance. An area the catalogue adds later falls back to a dot. */
const AREA_ICON: Record<string, LucideIcon> = {
  projects: FolderKanban,
  campaigns: Megaphone,
  content: Image,
  results: BarChart3,
  leads: UserPlus,
  finance: Wallet,
  requests: MessagesSquare,
  integrations: Plug,
  files: FileText,
  team: Settings2,
}

/** One word per area under its picture in the matrix head; the full name is the picture's tooltip. */
const AREA_SHORT: Record<string, { ar: string; en: string }> = {
  projects: { ar: 'المشاريع', en: 'Projects' },
  campaigns: { ar: 'الحملات', en: 'Campaigns' },
  content: { ar: 'المحتوى', en: 'Content' },
  results: { ar: 'التقارير', en: 'Reports' },
  leads: { ar: 'المهتمين', en: 'Leads' },
  finance: { ar: 'المالية', en: 'Finance' },
  requests: { ar: 'الرسائل', en: 'Messages' },
  integrations: { ar: 'التكاملات', en: 'Integrations' },
  files: { ar: 'الملفات', en: 'Files' },
  team: { ar: 'الإعدادات', en: 'Settings' },
}

/** The ready-made role a new one starts from when nothing is picked: the narrowest, so nothing opens by accident. */
const DEFAULT_FROM = 'viewer'

/** Below this card width the matrix becomes one card per role. */
const MATRIX_MIN_PX = 920

/**
 * TEAM-ROLES-NAMED-001 — «الأدوار» (Owner 2026-12-02: «الصلاحيات للفريق معقدة … تسميات الصلاحيات ابي اسمي آلي وأعطيه
 * خصائص أختارها مع وجود افتراضيات مثل الحالية»).
 *
 * One row per role, one column per area: a tick for manage, an eye for view, a dash for hidden. The workspace names
 * every role itself (the ready-made ones too — their routing stays), edits its boxes, and puts a ready-made one back
 * with one press. A role it makes starts from a ready-made one and is told what that one is told.
 */
/**
 * TEAM-ACCESS-TABS-001 — with `onPick`, a role's name is a button: the boxes of the picked role open under the matrix
 * (`RolesPanel`, controlled), with the menu it draws. One editor for a role, reached from the one list of roles.
 */
export function CategoriesPanel({ data, ar, picked = null, onPick }: { data: AccessData; ar: boolean; picked?: string | null; onPick?: (slug: string) => void }) {
  const { deleteCategory, resetCategory } = useAccessActions()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [err, setErr] = useState('')
  const [card, setCard] = useState<HTMLElement | null>(null)
  const narrow = useNarrow(card, MATRIX_MIN_PX)
  const owner = data.me.is_owner
  const nameOf = (slug: string | null | undefined) => {
    const c = data.categories.find((x) => x.slug === slug)
    return c ? (ar ? c.name_ar : c.name_en) : null
  }

  const actions = (c: Category) => owner && (
    <span className="inline-flex shrink-0 items-center">
      <IconButton testId={`category-edit-${c.slug}`} label={ar ? 'تعديل' : 'Edit'} onClick={() => setEditing({ mode: 'edit', cat: c })}><Pencil size={14} /></IconButton>
      {c.kind !== 'owner' && (
        <IconButton testId={`category-duplicate-${c.slug}`} label={ar ? 'نسخ إلى دور جديد' : 'Copy to a new role'} onClick={() => setEditing({ mode: 'new', from: c.slug })}><Copy size={14} /></IconButton>
      )}
      {c.kind !== 'custom' && (c.renamed || c.edited) && (
        <IconButton testId={`category-reset-${c.slug}`} label={ar ? 'استعادة الافتراضي' : 'Back to the default'}
          onClick={() => resetCategory.mutateAsync(c.slug).catch((e) => setErr(toApiError(e).message))}><RotateCcw size={14} /></IconButton>
      )}
      {c.kind === 'custom' && (
        <IconButton testId={`category-delete-${c.slug}`} label={c.members + c.pending > 0 ? (ar ? 'مستخدم — انقل أعضاءه أولًا' : 'In use — move its members first') : (ar ? 'حذف' : 'Delete')}
          danger disabled={c.members + c.pending > 0}
          onClick={() => deleteCategory.mutateAsync(c.slug).catch((e) => setErr(toApiError(e).message))}><Trash2 size={14} /></IconButton>
      )}
    </span>
  )

  const name = (c: Category) => (
    <span className="flex min-w-0 items-center gap-1.5">
      {c.kind === 'owner' && <Lock size={13} className="shrink-0 text-text-muted" aria-label={ar ? 'كل الصلاحيات' : 'Every permission'} />}
      {onPick
        ? <button type="button" onClick={() => onPick(c.slug)} aria-pressed={picked === c.slug} data-testid={`category-pick-${c.slug}`}
            className={`min-w-0 truncate rounded px-1 text-start font-semibold underline-offset-4 hover:underline ${picked === c.slug ? 'text-brand-600' : 'text-text-primary'}`} title={ar ? c.name_ar : c.name_en}>{ar ? c.name_ar : c.name_en}</button>
        : <span className="min-w-0 truncate font-semibold text-text-primary" title={ar ? c.name_ar : c.name_en}>{ar ? c.name_ar : c.name_en}</span>}
      {c.kind === 'custom' && c.based_on && (
        <span className="inline-flex h-5 max-w-[50%] shrink-0 items-center truncate rounded-full bg-surface-secondary px-1.5 text-xs text-text-secondary" data-testid={`category-from-${c.slug}`}
          title={ar ? 'يصله ما يصل هذا الدور من تنبيهات وملخصات' : 'Receives what this role receives'}>
          {nameOf(c.based_on) ?? c.based_on}
        </span>
      )}
      {(c.renamed || c.edited) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" title={ar ? 'معدّل عن الافتراضي' : 'Changed from the default'} data-testid={`category-changed-${c.slug}`} />}
    </span>
  )

  const people = (c: Category) => (
    <span className="tnum relative inline-flex shrink-0 items-center gap-1 text-xs text-text-muted"
      title={ar ? `${c.members} عضو${c.pending > 0 ? ` · ${c.pending} دعوة بانتظار القبول` : ''}` : `${c.members} members${c.pending > 0 ? ` · ${c.pending} pending invitations` : ''}`}>
      <Users size={12} aria-hidden />{c.members.toLocaleString('en-US')}
      {c.pending > 0 && <span className="h-1.5 w-1.5 rounded-full bg-warning" data-testid={`category-pending-${c.slug}`} aria-hidden />}
    </span>
  )

  const clients = (c: Category) => (
    <span className="inline-flex text-text-muted" title={c.all_clients ? (ar ? 'كل العملاء' : 'Every client') : (ar ? 'العملاء المختارون فقط' : 'Chosen clients only')}>
      {c.all_clients ? <Globe2 size={15} className="text-brand-600" aria-label={ar ? 'كل العملاء' : 'Every client'} /> : <Users size={15} aria-label={ar ? 'العملاء المختارون فقط' : 'Chosen clients only'} />}
    </span>
  )

  return (
    <section ref={setCard} data-testid="categories-panel" className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-text-primary">{ar ? 'الأدوار' : 'Roles'} <span className="tnum text-sm font-normal text-text-muted">{data.categories.length.toLocaleString('en-US')}</span></h2>
        <div className="flex items-center gap-3">
          <Legend ar={ar} />
          {owner && <Button size="sm" onClick={() => setEditing({ mode: 'new', from: DEFAULT_FROM })} data-testid="category-new"><Plus size={14} aria-hidden /> {ar ? 'دور جديد' : 'New role'}</Button>}
        </div>
      </div>
      {err && <div className="mb-2"><Alert severity="danger" title={err} /></div>}

      {narrow ? (
        <ul className="grid grid-cols-1 gap-2 [&>li]:min-w-0" data-testid="roles-cards">
          {data.categories.map((c) => (
            <li key={c.slug} data-testid={`category-${c.slug}`} className={`rounded-xl border p-3 ${picked === c.slug ? 'border-brand-500' : 'border-border'}`}>
              <div className="flex items-center justify-between gap-2">
                {name(c)}
                <span className="flex shrink-0 items-center gap-2">{clients(c)}{people(c)}{actions(c)}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {data.areas.map((a) => <Mark key={a.key} level={c.areas[a.key]?.level ?? 'none'} area={a.key} label={ar ? a.ar : a.en} ar={ar} withIcon />)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <table className="w-full table-fixed text-sm" data-testid="roles-matrix">
          <colgroup>
            <col />
            {data.areas.map((a) => <col key={a.key} className="w-14" />)}
            <col className="w-14" />
            <col className="w-14" />
            {owner && <col className="w-24" />}
          </colgroup>
          <thead>
            <tr className="border-b border-border text-text-muted">
              <th className="py-2 text-start text-xs font-semibold">{ar ? 'الدور' : 'Role'}</th>
              {data.areas.map((a) => {
                const Icon = AREA_ICON[a.key]
                return (
                  <th key={a.key} className="px-0.5 py-2 text-center font-medium" title={ar ? a.ar : a.en}>
                    {Icon && <Icon size={15} className="mx-auto" aria-hidden />}
                    <span className="mt-0.5 block truncate text-xs">{AREA_SHORT[a.key] ? (ar ? AREA_SHORT[a.key].ar : AREA_SHORT[a.key].en) : (ar ? a.ar : a.en)}</span>
                  </th>
                )
              })}
              <th className="py-2 text-center font-medium" title={ar ? 'العملاء' : 'Clients'}><Globe2 size={15} className="mx-auto" aria-hidden /><span className="mt-0.5 block text-xs">{ar ? 'العملاء' : 'Clients'}</span></th>
              <th className="py-2 text-center font-medium" title={ar ? 'الأعضاء' : 'Members'}><Users size={15} className="mx-auto" aria-hidden /><span className="mt-0.5 block text-xs">{ar ? 'الأعضاء' : 'Members'}</span></th>
              {owner && <th />}
            </tr>
          </thead>
          <tbody>
            {data.categories.map((c) => (
              <tr key={c.slug} data-testid={`category-${c.slug}`} className={`h-11 border-b border-border last:border-0 ${picked === c.slug ? 'bg-brand-primary-soft/40' : ''}`}>
                <td className="pe-2">{name(c)}</td>
                {data.areas.map((a) => (
                  <td key={a.key} className="text-center"><Mark level={c.areas[a.key]?.level ?? 'none'} area={a.key} label={ar ? a.ar : a.en} ar={ar} /></td>
                ))}
                <td className="text-center">{clients(c)}</td>
                <td className="text-center">{people(c)}</td>
                {owner && <td className="text-end">{actions(c)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && <CategoryEditor editing={editing} data={data} ar={ar} onClose={() => setEditing(null)} />}
    </section>
  )
}

function IconButton({ children, label, onClick, testId, danger = false, disabled = false }: { children: React.ReactNode; label: string; onClick: () => void; testId: string; danger?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} data-testid={testId}
      className={`touch-exempt inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40 ${danger ? 'text-danger' : 'text-text-secondary hover:text-text-primary'}`}>
      {children}
    </button>
  )
}

/** One area of one role: a filled tick for manage, an eye for view, a dash for hidden. */
function Mark({ level, area, label, ar, withIcon = false }: { level: Level; area: string; label: string; ar: boolean; withIcon?: boolean }) {
  const words = `${label}: ${ar ? LEVEL_LABEL[level].ar : LEVEL_LABEL[level].en}`
  const Icon = AREA_ICON[area]
  const look = level === 'manage'
    ? 'bg-success text-white'
    : level === 'view' ? 'bg-brand-600/15 text-brand-600' : 'text-border-strong'

  if (withIcon) {
    return (
      <span role="img" aria-label={words} title={words} data-level={level} data-testid={`area-mark-${area}`}
        className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${level === 'none' ? 'bg-surface-secondary text-border-strong' : look}`}>
        {Icon ? <Icon size={14} aria-hidden /> : level === 'manage' ? <Check size={13} aria-hidden /> : level === 'view' ? <Eye size={13} aria-hidden /> : <Minus size={13} aria-hidden />}
      </span>
    )
  }

  return (
    <span role="img" aria-label={words} title={words} data-level={level} data-testid={`area-mark-${area}`}
      className={`inline-flex h-6 w-6 items-center justify-center rounded-full ${look}`}>
      {level === 'manage' ? <Check size={13} strokeWidth={3} aria-hidden /> : level === 'view' ? <Eye size={13} aria-hidden /> : <Minus size={13} aria-hidden />}
    </span>
  )
}

function Legend({ ar }: { ar: boolean }) {
  return (
    <span className="hidden items-center gap-2.5 text-xs text-text-muted sm:inline-flex" aria-hidden>
      {(['manage', 'view', 'none'] as const).map((lv) => (
        <span key={lv} className="inline-flex items-center gap-1">
          <Mark level={lv} area={`legend-${lv}`} label="" ar={ar} />{ar ? LEVEL_LABEL[lv].ar : LEVEL_LABEL[lv].en}
        </span>
      ))}
    </span>
  )
}

function CategoryEditor({ editing, data, ar, onClose }: { editing: Editing; data: AccessData; ar: boolean; onClose: () => void }) {
  const { createCategory, updateCategory, resetCategory } = useAccessActions()
  const isNew = editing.mode === 'new'
  const editCat = editing.mode === 'edit' ? editing.cat : null
  const ownerRole = editCat?.kind === 'owner'
  const startFrom = isNew ? (data.categories.some((c) => c.slug === editing.from) ? editing.from : '') : ''
  const [from, setFrom] = useState(startFrom)
  const fromCat = editCat ?? data.categories.find((c) => c.slug === from)
  const base = useMemo(() => levelsOf(fromCat?.areas), [fromCat])
  const [levels, setLevels] = useState<Record<string, Level>>(() => levelsOf(fromCat?.areas))
  const [name, setName] = useState(editCat ? (ar ? editCat.name_ar : editCat.name_en) : '')
  const [allClients, setAllClients] = useState(fromCat?.all_clients ?? false)
  const [err, setErr] = useState('')

  const chosen = { ...Object.fromEntries(data.areas.map((a) => [a.key, 'none' as Level])), ...levels }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    try {
      if (isNew) await createCategory.mutateAsync({ name, ...(from ? { from } : {}), areas: chosen, all_clients: allClients })
      else if (ownerRole && editCat) await updateCategory.mutateAsync({ slug: editCat.slug, name })
      else if (editCat) await updateCategory.mutateAsync({ slug: editCat.slug, name, areas: chosen, all_clients: allClients })
      onClose()
    } catch (e2) { setErr(toApiError(e2).message) }
  }

  const reset = async () => {
    if (!editCat) return
    setErr('')
    try { await resetCategory.mutateAsync(editCat.slug); onClose() } catch (e2) { setErr(toApiError(e2).message) }
  }

  return (
    <Modal open onClose={onClose} title={isNew ? (ar ? 'دور جديد' : 'New role') : (ar ? 'تعديل الدور' : 'Edit role')} size="lg">
      <form onSubmit={submit} className="space-y-3" data-testid="category-editor">
        {err && <Alert severity="danger" title={err} />}
        <label className="block text-sm font-bold text-text-primary">
          {ar ? 'الاسم' : 'Name'}
          <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} data-testid="category-name" className="mt-1" />
        </label>
        {isNew && (
          <div>
            <div className="mb-1 text-sm font-bold text-text-primary">{ar ? 'يبدأ من' : 'Starts from'}</div>
            <ChipPicker testId="category-from" label={ar ? 'يبدأ من' : 'Starts from'} value={from}
              onChange={(s) => { setFrom(s); const c = data.categories.find((x) => x.slug === s); setLevels(levelsOf(c?.areas)); setAllClients(c?.all_clients ?? false) }}
              options={data.categories.filter((c) => c.kind !== 'owner').map((c) => ({ value: c.slug, label: ar ? c.name_ar : c.name_en }))} />
          </div>
        )}
        {!ownerRole && (
          <>
            <AreaToggles areas={data.areas} levels={chosen} base={base} grantable={data.me.grantable} ar={ar} onChange={(area, lv) => setLevels((l) => ({ ...l, [area]: lv }))} />
            <Switch checked={allClients} onCheckedChange={setAllClients} disabled={!data.me.all_clients} label={ar ? 'كل العملاء' : 'Every client'} testId="category-all-clients" />
          </>
        )}
        <div className="flex items-center justify-between gap-2">
          {editCat && editCat.kind !== 'custom' && (editCat.renamed || editCat.edited) ? (
            <button type="button" onClick={() => void reset()} data-testid="category-editor-reset"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary">
              <RotateCcw size={14} aria-hidden />{ar ? 'استعادة الافتراضي' : 'Back to the default'}
            </button>
          ) : <span />}
          <Button type="submit" data-testid="category-save">{ar ? 'حفظ' : 'Save'}</Button>
        </div>
      </form>
    </Modal>
  )
}
